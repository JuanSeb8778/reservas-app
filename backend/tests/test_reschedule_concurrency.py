"""Pruebas de concurrencia de reprogramar: otra operación a la vez sobre la misma cita o hueco.

Igual que test_booking_concurrency.py: dos conexiones reales con commits de verdad y datos
propios (nombres únicos, fechas en 2030) que se borran al terminar. Como pasan por `find_slot`,
hace falta un horario del negocio confirmado: la fixture lo crea para el viernes y lo borra
al terminar (los demás tests esperan que no haya ninguno).

En cada prueba A deja algo sin confirmar, B (en un hilo) intenta su operación y se queda
esperando, y solo entonces A confirma.
"""

import threading
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from typing import Any

import pytest
from sqlalchemy import Engine, delete, select, text
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import Booking, BookingStatus, BusinessHours, Service, User
from app.services.availability import SlotTakenError
from app.services.bookings import (
    RescheduleClosedError,
    cancel_booking,
    reschedule_booking,
)
from tests.test_booking_concurrency import JOIN_TIMEOUT, wait_until_blocked

FRIDAY = 4
NOW = datetime(2030, 1, 1, 12, 0, tzinfo=UTC)
# Viernes 1 de febrero de 2030, 09:00 en Bogotá (la zona por defecto del negocio).
START = datetime(2030, 2, 1, 14, 0, tzinfo=UTC)
LATER = START + timedelta(hours=1)
EVEN_LATER = START + timedelta(hours=2)


@pytest.fixture
def real_data(engine: Engine):
    """Dos clientes, un servicio, una cita confirmada del primero y horario el viernes."""
    suffix = uuid.uuid4().hex[:8]
    with Session(engine) as session:
        users = [
            User(
                email=f"reprogramar-{name}-{suffix}@example.com",
                hashed_password=hash_password("contrasena-segura"),
                full_name=f"Prueba Reprogramar {name}",
            )
            for name in ("a", "b")
        ]
        service = Service(name=f"Reprogramar {suffix}", duration_minutes=30, price=Decimal("10000"))
        session.add_all([*users, service])
        session.flush()
        booking = Booking(
            client_id=users[0].id,
            service_id=service.id,
            starts_at=START,
            ends_at=START + timedelta(minutes=30),
            price=Decimal("10000"),
        )
        session.add_all(
            [booking, BusinessHours(weekday=FRIDAY, opens_at=time(8), closes_at=time(18))]
        )
        session.commit()
        ids = users[0].id, users[1].id, service.id, booking.id

    yield ids

    with Session(engine) as session:
        session.execute(delete(Booking).where(Booking.client_id.in_(ids[:2])))
        session.execute(delete(BusinessHours).where(BusinessHours.weekday == FRIDAY))
        session.execute(delete(Service).where(Service.id == ids[2]))
        session.execute(delete(User).where(User.id.in_(ids[:2])))
        session.commit()


def race(
    engine: Engine,
    hold_on_a: Callable[[Session], None],
    work_on_b: Callable[[Session], Any],
) -> tuple[str, Any]:
    """A deja trabajo sin confirmar, B intenta `work_on_b` y se bloquea, luego A confirma.

    Devuelve ("ok", lo que devolvió B) o ("error", la excepción que lanzó).
    """
    result: list[tuple[str, Any]] = []
    session_a = Session(engine, expire_on_commit=False)
    conn_b = engine.connect()  # conexión propia: el SET LOCAL no puede filtrarse a otros tests
    session_b = Session(bind=conn_b, expire_on_commit=False)
    thread: threading.Thread | None = None
    try:
        # El pid se pide con la propia sesión de B: si la conexión ya tuviera una transacción
        # abierta, la sesión se uniría a ella y su commit no confirmaría nada de verdad.
        pid_b = session_b.execute(text("SELECT pg_backend_pid()")).scalar_one()
        session_b.execute(text("SET LOCAL lock_timeout = '5s'"))
        hold_on_a(session_a)

        def run_on_b() -> None:
            try:
                result.append(("ok", work_on_b(session_b)))
            except Exception as exc:  # se devuelve para que el test decida si era la esperada
                result.append(("error", exc))

        thread = threading.Thread(target=run_on_b, daemon=True)
        thread.start()
        assert wait_until_blocked(engine, pid_b), f"B no llegó a esperar un bloqueo: {result}"

        session_a.commit()
        thread.join(timeout=JOIN_TIMEOUT)
        assert not thread.is_alive(), "B sigue bloqueado tras confirmar A"
        return result[0]
    finally:
        session_a.rollback()
        if thread is not None:
            thread.join(timeout=JOIN_TIMEOUT)
        session_a.close()
        if thread is None or not thread.is_alive():
            session_b.close()
            conn_b.close()


def lock_booking(session: Session, booking_id: int) -> Booking:
    return session.scalars(select(Booking).where(Booking.id == booking_id).with_for_update()).one()


def stored(engine: Engine, booking_id: int) -> Booking:
    with Session(engine) as session:
        return session.get_one(Booking, booking_id)


def test_cancelar_sin_confirmar_y_luego_reprogramar_espera_y_la_encuentra_cancelada(
    engine: Engine, real_data
):
    user_id, _, _, booking_id = real_data

    def cancel_on_a(session: Session) -> None:
        booking = lock_booking(session, booking_id)
        booking.status = BookingStatus.CANCELLED
        booking.cancelled_at = NOW
        session.flush()

    outcome, value = race(
        engine,
        cancel_on_a,
        lambda s: reschedule_booking(s, booking_id, LATER, now=NOW, owner_id=user_id),
    )

    assert outcome == "error"
    assert isinstance(value, RescheduleClosedError)
    booking = stored(engine, booking_id)
    assert booking.status == BookingStatus.CANCELLED
    assert booking.starts_at == START  # B no la movió


def test_reprogramar_sin_confirmar_y_luego_cancelar_espera_y_cancela_la_hora_nueva(
    engine: Engine, real_data
):
    user_id, _, _, booking_id = real_data

    def move_on_a(session: Session) -> None:
        booking = lock_booking(session, booking_id)
        booking.starts_at = LATER
        booking.ends_at = LATER + timedelta(minutes=30)
        session.flush()

    outcome, value = race(
        engine,
        move_on_a,
        lambda s: cancel_booking(s, booking_id, now=NOW, owner_id=user_id),
    )

    assert outcome == "ok"
    assert value.status == BookingStatus.CANCELLED
    assert value.starts_at == LATER  # B leyó la fila ya movida, no la anterior
    booking = stored(engine, booking_id)
    assert booking.status == BookingStatus.CANCELLED
    assert booking.starts_at == LATER  # canceló la hora nueva, no la que leyó antes


def test_reprogramar_tras_otra_reprogramacion_sin_confirmar_ve_la_hora_nueva(
    engine: Engine, real_data
):
    user_id, _, _, booking_id = real_data
    soon = NOW + timedelta(hours=1)  # dentro del plazo de 2 h

    def move_on_a(session: Session) -> None:
        booking = lock_booking(session, booking_id)
        booking.starts_at = soon
        booking.ends_at = soon + timedelta(minutes=30)
        session.flush()

    outcome, value = race(
        engine,
        move_on_a,
        lambda s: reschedule_booking(s, booking_id, EVEN_LATER, now=NOW, owner_id=user_id),
    )

    # Sin el bloqueo de la fila, B decidiría con la hora vieja (muy lejana, dentro de plazo) y
    # pisaría la de A. Con él, B espera, ve que la cita ya está a menos de 2 h y se rechaza.
    assert outcome == "error"
    assert isinstance(value, RescheduleClosedError)
    booking = stored(engine, booking_id)
    assert (booking.starts_at, booking.ends_at) == (soon, soon + timedelta(minutes=30))


def test_el_hueco_que_otro_cliente_ocupa_sin_confirmar_da_hueco_ocupado(engine: Engine, real_data):
    user_id, other_id, service_id, booking_id = real_data

    def take_slot_on_a(session: Session) -> None:
        session.add(
            Booking(
                client_id=other_id,
                service_id=service_id,
                starts_at=LATER,
                ends_at=LATER + timedelta(minutes=30),
                price=Decimal("10000"),
            )
        )
        session.flush()

    # find_slot de B no ve la fila sin confirmar de A: es la restricción de la base de datos
    # la que espera a A y, al confirmar este, falla.
    outcome, value = race(
        engine,
        take_slot_on_a,
        lambda s: reschedule_booking(s, booking_id, LATER, now=NOW, owner_id=user_id),
    )

    assert outcome == "error"
    assert isinstance(value, SlotTakenError)
    booking = stored(engine, booking_id)
    assert (booking.starts_at, booking.ends_at) == (START, START + timedelta(minutes=30))
