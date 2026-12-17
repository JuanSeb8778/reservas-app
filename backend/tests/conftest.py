"""Fixtures compartidas por todos los tests.

Los tests usan una base de datos propia (`<base de desarrollo>_test`, p. ej. `reservas_test`)
en el mismo servidor de PostgreSQL. En cada ejecución de pytest:

1. Se borra y se vuelve a crear la base de pruebas, para empezar siempre desde cero.
2. Se aplican las migraciones de Alembic (`upgrade head`). Así los tests prueban el mismo
   esquema que producción, incluidas extensiones y restricciones que `create_all` no crea.
3. Cada test corre dentro de una transacción que se deshace al terminar, de modo que lo que
   escribe un test nunca lo ve el siguiente.
"""

import os

# La app exige JWT_SECRET al importarse (ver Settings). Se fija aquí, antes de importar `app`,
# para que los tests no dependan del .env. Si ya existe en el entorno (p. ej. en Docker), se
# respeta. Las variables de entorno tienen prioridad sobre el archivo .env.
os.environ.setdefault("JWT_SECRET", "clave-solo-para-tests-no-usar-en-produccion")

from collections.abc import Callable, Generator
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import pytest
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import URL, Engine, create_engine, make_url, text
from sqlalchemy.orm import Session

from alembic import command
from app.api.deps import get_now
from app.core.config import get_settings
from app.core.security import hash_password
from app.db.session import get_db
from app.main import app
from app.models import Booking, BookingStatus, Service, User, UserRole

# "Ahora" por defecto de los tests de la API: jueves 12 de noviembre de 2026, 10:00 en Bogotá.
DEFAULT_NOW = datetime(2026, 11, 12, 15, 0, tzinfo=UTC)

# Contraseña de los usuarios que crea la fixture `create_user`.
DEFAULT_PASSWORD = "contrasena-segura"

BACKEND_DIR = Path(__file__).resolve().parent.parent


def get_test_database_url() -> URL:
    """Deriva la URL de pruebas de la de desarrollo: mismo servidor, base `<nombre>_test`.

    Derivarla (en vez de configurarla aparte) evita que alguien la apunte por error a la
    base de desarrollo.
    """
    url = make_url(get_settings().database_url)
    return url.set(database=f"{url.database}_test")


def assert_is_test_database(url: URL) -> None:
    """Barrera de seguridad: nunca borramos ni migramos una base que no termine en `_test`."""
    if not url.database or not url.database.endswith("_test"):
        raise RuntimeError(f"Los tests solo pueden usar una base '*_test', no '{url.database}'")


def recreate_database(url: URL) -> None:
    """Borra (si existe) y crea la base de pruebas.

    `CREATE DATABASE` no puede ejecutarse dentro de una transacción, por eso esta conexión
    usa AUTOCOMMIT y se conecta a la base de mantenimiento `postgres`.
    """
    assert_is_test_database(url)
    admin_engine = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    # El nombre de una base no se puede pasar como parámetro; se entrecomilla con
    # quote_identifier y ya se validó arriba.
    name = admin_engine.dialect.identifier_preparer.quote_identifier(url.database)
    with admin_engine.connect() as conn:
        # WITH (FORCE) cierra conexiones que hayan quedado abiertas de una ejecución anterior.
        conn.execute(text(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)"))
        conn.execute(text(f"CREATE DATABASE {name}"))
    admin_engine.dispose()


@pytest.fixture(scope="session")
def engine() -> Generator[Engine]:
    """Engine de la base de pruebas, recreada y migrada una vez por ejecución de pytest."""
    url = get_test_database_url()
    try:
        recreate_database(url)
    except RuntimeError as exc:
        pytest.exit(str(exc), returncode=1)

    test_engine = create_engine(url)
    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    with test_engine.begin() as conn:
        # env.py usa esta conexión en lugar de la URL de desarrollo.
        alembic_cfg.attributes["connection"] = conn
        command.upgrade(alembic_cfg, "head")

    yield test_engine
    test_engine.dispose()


@pytest.fixture
def db_session(engine: Engine) -> Generator[Session]:
    """Sesión dentro de una transacción externa que se deshace al terminar el test.

    join_transaction_mode="create_savepoint": si el código de la app hace `commit()` o
    `rollback()`, solo afecta a un SAVEPOINT; la transacción externa sigue abierta y se
    revierte al final. Las demás opciones son iguales que en `SessionLocal`.
    """
    connection = engine.connect()
    transaction = connection.begin()
    session = Session(
        bind=connection,
        join_transaction_mode="create_savepoint",
        autoflush=False,
        expire_on_commit=False,
    )
    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()


@pytest.fixture
def client(db_session: Session) -> Generator[TestClient]:
    """Cliente HTTP de pruebas cuyas peticiones usan `db_session` en lugar de la base real."""

    def override_get_db() -> Generator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        # Aunque el test falle, el siguiente no debe heredar el override.
        app.dependency_overrides.clear()


@pytest.fixture
def set_now(client: TestClient) -> Callable[[datetime], None]:
    """Fija la hora actual de la API. Por defecto DEFAULT_NOW; se puede cambiar dentro del test."""

    def _set_now(value: datetime) -> None:
        app.dependency_overrides[get_now] = lambda: value

    _set_now(DEFAULT_NOW)
    return _set_now  # `client` limpia los overrides al terminar


@pytest.fixture
def create_user(db_session: Session) -> Callable[..., User]:
    """Fábrica de usuarios ya guardados (con la contraseña hasheada de verdad).

    Uso: `create_user()`, `create_user(email="luis@example.com", role=UserRole.ADMIN)`.
    """

    def _create_user(
        email: str = "ana@example.com",
        password: str = DEFAULT_PASSWORD,
        full_name: str = "Ana Pérez",
        role: UserRole = UserRole.CLIENT,
    ) -> User:
        user = User(
            email=email, hashed_password=hash_password(password), full_name=full_name, role=role
        )
        db_session.add(user)
        # commit (no flush), por la misma razón que en `make_service`: el usuario "ya existía"
        # antes de la petición y no debe perderse si la API hace rollback (p. ej. tras un 409).
        db_session.commit()
        return user

    return _create_user


@pytest.fixture
def make_service(db_session: Session) -> Callable[..., Service]:
    """Fábrica de servicios ya guardados. Uso: `make_service("Barba", duration_minutes=45)`."""

    def _make_service(name: str = "Corte", *, is_active: bool = True, **extra) -> Service:
        service = Service(
            name=name,
            duration_minutes=extra.get("duration_minutes", 30),
            price=extra.get("price", Decimal("20000")),
            description=extra.get("description"),
            is_active=is_active,
        )
        db_session.add(service)
        # commit (no flush): el servicio "ya existía" antes de la petición. Si la API hace
        # rollback (p. ej. tras un 409) no debe llevárselo. Con join_transaction_mode=
        # "create_savepoint" (ver db_session) todo se deshace igualmente al acabar el test.
        db_session.commit()
        return service

    return _make_service


@pytest.fixture
def make_booking(db_session: Session) -> Callable[..., Booking]:
    """Fábrica de citas ya guardadas, para preparar lo que "ya estaba reservado".

    Uso: `make_booking(client, service, starts_at)`. Si no se da `ends_at`, dura lo que el
    servicio y cuesta lo que el servicio. `status=BookingStatus.CANCELLED` crea una cancelada.
    """

    def _make_booking(
        client: User,
        service: Service,
        starts_at: datetime,
        *,
        ends_at: datetime | None = None,
        status: BookingStatus = BookingStatus.CONFIRMED,
        price: Decimal | None = None,
        cancelled_at: datetime | None = None,
    ) -> Booking:
        booking = Booking(
            client_id=client.id,
            service_id=service.id,
            starts_at=starts_at,
            ends_at=ends_at or starts_at + timedelta(minutes=service.duration_minutes),
            status=status,
            price=service.price if price is None else price,
            # El CHECK exige fecha de cancelación si y solo si está cancelada.
            cancelled_at=(
                (cancelled_at or DEFAULT_NOW) if status == BookingStatus.CANCELLED else None
            ),
        )
        db_session.add(booking)
        db_session.commit()  # commit por la misma razón que en `make_service`
        # expire_on_commit=False deja en memoria lo que se pasó (p. ej. Decimal("18000")); se
        # relee para que el objeto devuelto tenga lo que de verdad guardó la base de datos.
        db_session.refresh(booking)
        return booking

    return _make_booking
