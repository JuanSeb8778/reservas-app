"""Prueba de concurrencia del tope de citas: dos reservas simultáneas del mismo cliente.

Igual que test_booking_concurrency.py, usa dos conexiones reales con commits de verdad y datos
propios (nombres únicos, fechas en 2030) que se borran al terminar. Llama a los servicios
directamente, sin horario del negocio.
"""

import threading
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import Engine, delete, text
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import Booking, Service, User
from app.services.bookings import BookingLimitError, ensure_booking_quota
from tests.test_booking_concurrency import JOIN_TIMEOUT, wait_until_blocked

NOW = datetime(2030, 1, 1, 12, 0, tzinfo=UTC)
FIRST_DAY = datetime(2030, 2, 1, 14, 0, tzinfo=UTC)


@pytest.fixture
def real_data(engine: Engine):
    """Un usuario con 2 citas futuras confirmadas y realmente guardadas; devuelve los ids."""
    suffix = uuid.uuid4().hex[:8]
    with Session(engine) as session:
        user = User(
            email=f"tope-{suffix}@example.com",
            hashed_password=hash_password("contrasena-segura"),
            full_name="Prueba Tope",
        )
        service = Service(name=f"Tope {suffix}", duration_minutes=30, price=Decimal("10000"))
        session.add_all([user, service])
        session.flush()
        session.add_all(new_booking(user.id, service.id, i) for i in range(2))
        session.commit()
        ids = user.id, service.id

    yield ids

    with Session(engine) as session:
        session.execute(delete(Booking).where(Booking.client_id == ids[0]))
        session.execute(delete(Service).where(Service.id == ids[1]))
        session.execute(delete(User).where(User.id == ids[0]))
        session.commit()


def new_booking(user_id: int, service_id: int, day: int) -> Booking:
    start = FIRST_DAY + timedelta(days=day)
    return Booking(
        client_id=user_id,
        service_id=service_id,
        starts_at=start,
        ends_at=start + timedelta(minutes=30),
        price=Decimal("10000"),
    )


def test_la_segunda_reserva_del_mismo_cliente_espera_y_ve_el_tope(engine: Engine, real_data):
    user_id, service_id = real_data
    result: dict[str, object] = {}

    session_a = Session(engine, expire_on_commit=False)
    conn_b = engine.connect()  # conexión propia: el SET LOCAL no puede filtrarse a otros tests
    session_b = Session(bind=conn_b, expire_on_commit=False)
    thread: threading.Thread | None = None
    try:
        pid_b = session_b.execute(text("SELECT pg_backend_pid()")).scalar_one()
        session_b.execute(text("SET LOCAL lock_timeout = '5s'"))

        # A pasa el control (2 citas < 3), toma el bloqueo del usuario e inserta la tercera sin
        # confirmar todavía.
        ensure_booking_quota(session_a, user_id, now=NOW)
        session_a.add(new_booking(user_id, service_id, 2))
        session_a.flush()

        def check_on_b() -> None:
            try:
                ensure_booking_quota(session_b, user_id, now=NOW)
                result["outcome"] = "allowed"
            except BookingLimitError:
                result["outcome"] = "limit"
            except Exception as exc:  # cualquier otro fallo debe hacer fallar el test
                result["outcome"] = repr(exc)

        thread = threading.Thread(target=check_on_b, daemon=True)
        thread.start()

        assert wait_until_blocked(engine, pid_b), f"B no llegó a esperar un bloqueo: {result}"

        session_a.commit()
        thread.join(timeout=JOIN_TIMEOUT)
        assert not thread.is_alive(), "B sigue bloqueado tras confirmar A"
        assert result == {"outcome": "limit"}
    finally:
        session_a.rollback()
        if thread is not None:
            thread.join(timeout=JOIN_TIMEOUT)
        session_a.close()
        if thread is None or not thread.is_alive():
            session_b.close()
            conn_b.close()

    # Lo guardado de verdad (sesión nueva): las 2 de antes y la de A; B no añadió ninguna.
    with Session(engine) as session:
        count = session.query(Booking).filter(Booking.client_id == user_id).count()
    assert count == 3
