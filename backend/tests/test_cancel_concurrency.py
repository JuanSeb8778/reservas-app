"""Prueba de concurrencia: dos cancelaciones de la misma cita a la vez.

Igual que test_booking_concurrency.py: dos conexiones reales con commits de verdad y datos
propios (nombres únicos, fechas en 2030) que se borran al terminar.
"""

import threading
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import Engine, delete, select, text
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import Booking, BookingStatus, Service, User
from app.services.bookings import cancel_booking
from tests.test_booking_concurrency import JOIN_TIMEOUT, wait_until_blocked

NOW = datetime(2030, 1, 1, 12, 0, tzinfo=UTC)
START = datetime(2030, 2, 1, 14, 0, tzinfo=UTC)
# La hora de B es distinta a propósito: así `cancelled_at == NOW` prueba que B no tocó la de A.
NOW_B = NOW + timedelta(minutes=1)


@pytest.fixture
def real_data(engine: Engine):
    """Un usuario con una cita futura confirmada, realmente guardada; devuelve sus ids."""
    suffix = uuid.uuid4().hex[:8]
    with Session(engine) as session:
        user = User(
            email=f"cancelar-{suffix}@example.com",
            hashed_password=hash_password("contrasena-segura"),
            full_name="Prueba Cancelar",
        )
        service = Service(name=f"Cancelar {suffix}", duration_minutes=30, price=Decimal("10000"))
        session.add_all([user, service])
        session.flush()
        booking = Booking(
            client_id=user.id,
            service_id=service.id,
            starts_at=START,
            ends_at=START + timedelta(minutes=30),
            price=Decimal("10000"),
        )
        session.add(booking)
        session.commit()
        ids = user.id, service.id, booking.id

    yield ids

    with Session(engine) as session:
        session.execute(delete(Booking).where(Booking.client_id == ids[0]))
        session.execute(delete(Service).where(Service.id == ids[1]))
        session.execute(delete(User).where(User.id == ids[0]))
        session.commit()


def test_la_segunda_cancelacion_espera_y_es_idempotente(engine: Engine, real_data):
    user_id, _service_id, booking_id = real_data
    result: dict[str, object] = {}

    session_a = Session(engine, expire_on_commit=False)
    conn_b = engine.connect()  # conexión propia: el SET LOCAL no puede filtrarse a otros tests
    session_b = Session(bind=conn_b, expire_on_commit=False)
    thread: threading.Thread | None = None
    try:
        pid_b = session_b.execute(text("SELECT pg_backend_pid()")).scalar_one()
        session_b.execute(text("SET LOCAL lock_timeout = '5s'"))

        # A bloquea la cita y la cancela, pero todavía no confirma.
        booking_a = session_a.scalars(
            select(Booking).where(Booking.id == booking_id).with_for_update()
        ).one()
        booking_a.status = BookingStatus.CANCELLED
        booking_a.cancelled_at = NOW
        session_a.flush()

        def cancel_on_b() -> None:
            try:
                booking = cancel_booking(session_b, booking_id, now=NOW_B, owner_id=user_id)
                assert booking is not None
                result["outcome"] = (booking.status, booking.cancelled_at, booking.service.name)
            except Exception as exc:  # cualquier otro fallo debe hacer fallar el test
                result["outcome"] = repr(exc)

        thread = threading.Thread(target=cancel_on_b, daemon=True)
        thread.start()

        assert wait_until_blocked(engine, pid_b), f"B no llegó a esperar un bloqueo: {result}"

        session_a.commit()
        thread.join(timeout=JOIN_TIMEOUT)
        assert not thread.is_alive(), "B sigue bloqueado tras confirmar A"
        status, cancelled_at, service_name = result["outcome"]  # type: ignore[misc]
        assert status == BookingStatus.CANCELLED
        assert cancelled_at == NOW  # la de A: B no la tocó
        assert service_name.startswith("Cancelar ")  # el servicio sigue cargado
    finally:
        session_a.rollback()
        if thread is not None:
            thread.join(timeout=JOIN_TIMEOUT)
        session_a.close()
        if thread is None or not thread.is_alive():
            session_b.close()
            conn_b.close()

    # Lo guardado de verdad (sesión nueva): la cancelación de A, intacta tras la de B.
    with Session(engine) as session:
        stored = session.get_one(Booking, booking_id)
    assert stored.status == BookingStatus.CANCELLED
    assert stored.cancelled_at == NOW
