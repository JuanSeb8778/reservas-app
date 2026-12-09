"""Prueba de concurrencia: dos reservas del mismo hueco a la vez.

No usa `db_session` (que envuelve todo en una transacción que nunca se confirma): hacen falta
dos conexiones reales con commits de verdad. Por eso la fixture crea sus propios datos, con
nombres únicos y fechas en 2030 para no afectar a otros tests, y los borra al terminar.
"""

import threading
import time
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import Engine, delete, text
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import Booking, Service, User
from app.services.availability import SlotTakenError
from app.services.bookings import save_booking

START = datetime(2030, 3, 4, 14, 0, tzinfo=UTC)
# Tiempo máximo que se espera a un hilo: así un fallo no puede colgar toda la suite.
JOIN_TIMEOUT = 10


@pytest.fixture
def real_data(engine: Engine):
    """Un usuario y un servicio realmente guardados; devuelve sus ids."""
    suffix = uuid.uuid4().hex[:8]
    with Session(engine) as session:
        user = User(
            email=f"concurrencia-{suffix}@example.com",
            hashed_password=hash_password("contrasena-segura"),
            full_name="Prueba Concurrencia",
        )
        service = Service(
            name=f"Concurrencia {suffix}", duration_minutes=30, price=Decimal("10000")
        )
        session.add_all([user, service])
        session.commit()
        ids = user.id, service.id

    yield ids

    # Primero las citas: las claves foráneas (RESTRICT) impiden borrar antes al usuario/servicio.
    with Session(engine) as session:
        session.execute(delete(Booking).where(Booking.client_id == ids[0]))
        session.execute(delete(Service).where(Service.id == ids[1]))
        session.execute(delete(User).where(User.id == ids[0]))
        session.commit()


def new_booking(user_id: int, service_id: int) -> Booking:
    return Booking(
        client_id=user_id,
        service_id=service_id,
        starts_at=START,
        ends_at=START + timedelta(minutes=30),
        price=Decimal("20000"),
    )


def wait_until_blocked(engine: Engine, pid: int, timeout: float = 5) -> bool:
    """Espera (con límite) a que la conexión `pid` figure en pg_stat_activity esperando un
    bloqueo: así se prueba que B está de verdad bloqueado y no solo lento."""
    deadline = time.monotonic() + timeout
    with engine.connect() as conn:
        while time.monotonic() < deadline:
            wait_event_type = conn.execute(
                text("SELECT wait_event_type FROM pg_stat_activity WHERE pid = :pid"),
                {"pid": pid},
            ).scalar()
            if wait_event_type == "Lock":
                return True
            time.sleep(0.05)
    return False


def test_la_segunda_reserva_espera_a_la_primera_y_luego_falla(engine: Engine, real_data):
    user_id, service_id = real_data
    result: dict[str, object] = {}

    session_a = Session(engine, expire_on_commit=False)
    # B usa una conexión propia y fija (no del pool compartido): así el SET LOCAL de abajo no
    # puede filtrarse a otros tests.
    conn_b = engine.connect()
    session_b = Session(bind=conn_b, expire_on_commit=False)
    thread: threading.Thread | None = None
    try:
        pid_b = conn_b.execute(text("SELECT pg_backend_pid()")).scalar_one()
        # SET LOCAL vale solo para la transacción actual (la que confirmará save_booking) y
        # evita que B espere eternamente si algo sale mal.
        session_b.execute(text("SET LOCAL lock_timeout = '5s'"))

        # A inserta pero todavía no confirma: su fila ya ocupa el hueco en el índice.
        session_a.add(new_booking(user_id, service_id))
        session_a.flush()

        def book_on_b() -> None:
            try:
                save_booking(session_b, new_booking(user_id, service_id))
                result["outcome"] = "saved"
            except SlotTakenError:
                result["outcome"] = "taken"
            except Exception as exc:  # cualquier otro fallo debe hacer fallar el test
                result["outcome"] = repr(exc)

        thread = threading.Thread(target=book_on_b, daemon=True)
        thread.start()

        assert wait_until_blocked(engine, pid_b), f"B no llegó a esperar un bloqueo: {result}"

        session_a.commit()
        thread.join(timeout=JOIN_TIMEOUT)
        assert not thread.is_alive(), "B sigue bloqueado tras confirmar A"
        assert result == {"outcome": "taken"}
    finally:
        # Primero se termina la transacción de A (si no se confirmó, se deshace) para que B se
        # desbloquee; se espera al hilo y solo entonces se cierra B (nunca desde el hilo
        # principal mientras el hilo aún la usa). Así el borrado de `real_data` no se queda
        # esperando un bloqueo.
        session_a.rollback()
        if thread is not None:
            thread.join(timeout=JOIN_TIMEOUT)
        session_a.close()
        if thread is None or not thread.is_alive():
            session_b.close()
            conn_b.close()

    with Session(engine) as session:
        count = session.query(Booking).filter(Booking.client_id == user_id).count()
    assert count == 1  # solo la de A
