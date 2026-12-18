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

import psycopg
import pytest
from sqlalchemy import Engine, delete, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import Booking, Service, User
from app.services.availability import SlotTakenError
from app.services.bookings import BOOKING_WRITE_LOCK_KEY, save_booking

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


def new_booking_at(user_id: int, service_id: int, starts_at: datetime) -> Booking:
    return Booking(
        client_id=user_id,
        service_id=service_id,
        starts_at=starts_at,
        ends_at=starts_at + timedelta(minutes=30),
        price=Decimal("20000"),
    )


def new_booking(user_id: int, service_id: int) -> Booking:
    return new_booking_at(user_id, service_id, START)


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
        pid_b = session_b.execute(text("SELECT pg_backend_pid()")).scalar_one()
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


def test_dos_reservas_que_se_bloquean_mutuamente_dan_409_y_no_un_error(engine: Engine, real_data):
    """Red de seguridad: interbloqueo real entre escritores que NO toman el candado de escritura.

    A escribe filas a pelo, sin pasar por `_commit_or_slot_taken` (que toma el candado), así que
    el ciclo todavía puede darse y se comprueba que se traduce a 409.

    Postgres inserta la fila y comprueba la exclusión después, así que dos transacciones que
    toman los mismos huecos en orden contrario se esperan una a otra.

    - A inserta (sin confirmar) el hueco X.
    - B ya tiene (sin confirmar) el hueco Y y, con save_booking, intenta el X: espera a A.
    - A intenta el Y: espera a B. Ciclo. Postgres aborta una de las dos tras `deadlock_timeout`;
      B lo tiene corto (3 s, con margen para CI lenta; sigue por debajo de `lock_timeout` y de
      JOIN_TIMEOUT) y A larguísimo, así la víctima siempre es B.

    Usar dos huecos es solo un montaje para forzar el ciclo de forma determinista: en la app cada
    transacción escribe una única cita, y allí el interbloqueo es el caso de dos peticiones que
    escriben huecos que se solapan a la vez.
    """
    user_id, service_id = real_data
    slot_y = START + timedelta(hours=1)
    result: dict[str, object] = {}

    session_a = Session(engine, expire_on_commit=False)
    conn_b = engine.connect()  # conexión propia: los SET LOCAL no pueden filtrarse a otros tests
    session_b = Session(bind=conn_b, expire_on_commit=False)
    thread: threading.Thread | None = None
    try:
        pid_b = session_b.execute(text("SELECT pg_backend_pid()")).scalar_one()
        # Límites para que un fallo nunca cuelgue la suite (deadlock_timeout necesita superusuario).
        session_a.execute(text("SET LOCAL deadlock_timeout = '30s'"))
        session_a.execute(text("SET LOCAL lock_timeout = '10s'"))
        session_b.execute(text("SET LOCAL deadlock_timeout = '3s'"))
        session_b.execute(text("SET LOCAL lock_timeout = '10s'"))

        # B toma el hueco Y y A el X, sin confirmar ninguno.
        session_b.add(new_booking_at(user_id, service_id, slot_y))
        session_b.flush()
        session_a.add(new_booking_at(user_id, service_id, START))
        session_a.flush()

        def book_on_b() -> None:
            try:
                save_booking(session_b, new_booking_at(user_id, service_id, START))
                result["outcome"] = "saved"
            except SlotTakenError:
                result["outcome"] = "taken"
            except Exception as exc:  # cualquier otro fallo debe hacer fallar el test
                result["outcome"] = repr(exc)

        thread = threading.Thread(target=book_on_b, daemon=True)
        thread.start()
        assert wait_until_blocked(engine, pid_b), f"B no llegó a esperar un bloqueo: {result}"

        # A cierra el ciclo y espera a B hasta que Postgres aborte a B (~3 s).
        session_a.add(new_booking_at(user_id, service_id, slot_y))
        session_a.flush()

        thread.join(timeout=JOIN_TIMEOUT)
        assert not thread.is_alive(), "B sigue bloqueado tras el interbloqueo"
        assert result == {"outcome": "taken"}
    finally:
        session_a.rollback()
        if thread is not None:
            thread.join(timeout=JOIN_TIMEOUT)
        session_a.close()
        if thread is None or not thread.is_alive():
            session_b.close()
            conn_b.close()

    with Session(engine) as session:
        count = session.query(Booking).filter(Booking.client_id == user_id).count()
    assert count == 0  # A hizo rollback y B fue abortada


def test_un_error_operativo_que_no_es_interbloqueo_no_se_disfraza_de_409(engine: Engine, real_data):
    user_id, service_id = real_data

    session_a = Session(engine, expire_on_commit=False)
    conn_b = engine.connect()
    session_b = Session(bind=conn_b, expire_on_commit=False)
    try:
        # B espera como mucho 0,2 s el hueco que A tiene sin confirmar: Postgres cancela la
        # espera con LockNotAvailable (un OperationalError), que no es un hueco ocupado.
        session_b.execute(text("SET LOCAL lock_timeout = '200ms'"))
        session_a.add(new_booking(user_id, service_id))
        session_a.flush()

        with pytest.raises(OperationalError) as caught:
            save_booking(session_b, new_booking(user_id, service_id))

        assert isinstance(caught.value.orig, psycopg.errors.LockNotAvailable)
    finally:
        session_a.rollback()
        session_a.close()
        session_b.close()
        conn_b.close()


def wait_until_blocked_on_advisory_lock(engine: Engine, pid: int, timeout: float = 5) -> bool:
    """Espera (con límite) a que `pid` esté esperando un candado de aviso (advisory) en concreto,
    y no otro bloqueo cualquiera."""
    deadline = time.monotonic() + timeout
    with engine.connect() as conn:
        while time.monotonic() < deadline:
            waiting = conn.execute(
                text(
                    "SELECT count(*) FROM pg_locks "
                    "WHERE pid = :pid AND locktype = 'advisory' AND NOT granted"
                ),
                {"pid": pid},
            ).scalar_one()
            if waiting:
                return True
            time.sleep(0.05)
    return False


def count_deadlocks(engine: Engine) -> int:
    with engine.connect() as conn:
        conn.execute(text("SELECT pg_stat_clear_snapshot()"))
        return conn.execute(
            text("SELECT deadlocks FROM pg_stat_database WHERE datname = current_database()")
        ).scalar_one()


def test_el_candado_de_escritura_hace_esperar_a_la_segunda_reserva_sin_interbloqueo(
    engine: Engine, real_data
):
    user_id, service_id = real_data
    result: dict[str, object] = {}
    deadlocks_before = count_deadlocks(engine)

    session_a = Session(engine, expire_on_commit=False)
    conn_b = engine.connect()
    session_b = Session(bind=conn_b, expire_on_commit=False)
    thread: threading.Thread | None = None
    try:
        pid_b = session_b.execute(text("SELECT pg_backend_pid()")).scalar_one()
        session_b.execute(text("SET LOCAL lock_timeout = '5s'"))

        # A hace lo mismo que la app: toma el candado y deja la cita sin confirmar.
        session_a.execute(
            text("SELECT pg_advisory_xact_lock(:key)"), {"key": BOOKING_WRITE_LOCK_KEY}
        )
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

        # B espera el candado (antes de escribir su fila), no la fila de A.
        assert wait_until_blocked_on_advisory_lock(engine, pid_b), (
            f"B no esperó el candado de escritura: {result}"
        )

        started = time.monotonic()
        session_a.commit()
        thread.join(timeout=JOIN_TIMEOUT)
        assert not thread.is_alive(), "B sigue bloqueado tras confirmar A"
        assert result == {"outcome": "taken"}
        assert time.monotonic() - started < 1  # rápido: sin esperar a ningún deadlock_timeout
    finally:
        session_a.rollback()
        if thread is not None:
            thread.join(timeout=JOIN_TIMEOUT)
        session_a.close()
        if thread is None or not thread.is_alive():
            session_b.close()
            conn_b.close()

    assert count_deadlocks(engine) == deadlocks_before
