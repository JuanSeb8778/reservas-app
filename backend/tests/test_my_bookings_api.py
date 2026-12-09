"""Tests de GET /api/bookings/me."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import event

from app.models import BookingStatus, UserRole
from tests.conftest import DEFAULT_NOW as NOW
from tests.helpers import auth_headers

URL = "/api/bookings/me"
DAY = timedelta(days=1)


@pytest.fixture(autouse=True)
def _now(set_now):
    """Todos los tests corren con la hora fijada en NOW."""


@pytest.fixture
def user(create_user):
    return create_user()


@pytest.fixture
def service(make_service):
    return make_service(duration_minutes=30)


def get(client, user, scope=None):
    params = {} if scope is None else {"scope": scope}
    return client.get(URL, params=params, headers=auth_headers(user))


def ids(response):
    return [item["id"] for item in response.json()]


# --- Acceso -----------------------------------------------------------------------------------


def test_sin_sesion_devuelve_401(client):
    assert client.get(URL).status_code == 401


def test_un_administrador_recibe_403(client, create_user):
    admin = create_user(email="admin@example.com", role=UserRole.ADMIN)

    assert get(client, admin).status_code == 403


def test_scope_invalido_devuelve_422(client, user):
    assert get(client, user, "foo").status_code == 422


# --- Aislamiento --------------------------------------------------------------------------------


def test_cada_cliente_solo_ve_sus_citas(client, create_user, service, make_booking):
    ana = create_user()
    luis = create_user(email="luis@example.com", full_name="Luis")
    ana_next = make_booking(ana, service, NOW + DAY)
    ana_past = make_booking(ana, service, NOW - DAY)
    luis_next = make_booking(luis, service, NOW + 2 * DAY)
    luis_past = make_booking(luis, service, NOW - 2 * DAY)

    assert ids(get(client, ana, "upcoming")) == [ana_next.id]
    assert ids(get(client, ana, "past")) == [ana_past.id]
    assert ids(get(client, luis, "upcoming")) == [luis_next.id]
    assert ids(get(client, luis, "past")) == [luis_past.id]


def test_un_cliente_sin_citas_recibe_lista_vacia(client, user):
    assert get(client, user, "upcoming").json() == []
    assert get(client, user, "past").json() == []


def test_la_respuesta_no_incluye_client_id(client, user, service, make_booking):
    make_booking(user, service, NOW + DAY)

    item = get(client, user).json()[0]

    assert "client_id" not in item
    assert item["service"].keys() == {"id", "name"}


# --- Próximas e historial ----------------------------------------------------------------------


def test_por_defecto_es_upcoming(client, user, service, make_booking):
    upcoming = make_booking(user, service, NOW + DAY)
    make_booking(user, service, NOW - DAY)

    assert ids(get(client, user)) == [upcoming.id]


def test_una_cita_en_curso_sigue_siendo_proxima(client, user, service, make_booking):
    in_progress = make_booking(user, service, NOW - timedelta(minutes=10))  # termina en 20 min

    assert ids(get(client, user, "upcoming")) == [in_progress.id]
    assert ids(get(client, user, "past")) == []


def test_si_termina_justo_ahora_ya_es_historial(client, user, service, make_booking):
    ended = make_booking(user, service, NOW - timedelta(minutes=30))  # ends_at == NOW

    assert ids(get(client, user, "upcoming")) == []
    assert ids(get(client, user, "past")) == [ended.id]


def test_proximas_van_de_la_mas_cercana_a_la_mas_lejana(client, user, make_service, make_booking):
    service = make_service()
    late = make_booking(user, service, NOW + 3 * DAY)
    soon = make_booking(user, service, NOW + DAY)
    middle = make_booking(user, service, NOW + 2 * DAY)

    assert ids(get(client, user, "upcoming")) == [soon.id, middle.id, late.id]


def test_historial_va_de_la_mas_reciente_a_la_mas_antigua(client, user, service, make_booking):
    oldest = make_booking(user, service, NOW - 3 * DAY)
    newest = make_booking(user, service, NOW - DAY)
    middle = make_booking(user, service, NOW - 2 * DAY)

    assert ids(get(client, user, "past")) == [newest.id, middle.id, oldest.id]


def test_una_cancelada_futura_va_al_historial(client, user, service, make_booking):
    cancelled = make_booking(user, service, NOW + DAY, status=BookingStatus.CANCELLED)

    assert ids(get(client, user, "upcoming")) == []
    past = get(client, user, "past").json()
    assert [item["id"] for item in past] == [cancelled.id]
    assert past[0]["status"] == "cancelled"


# --- Contenido ---------------------------------------------------------------------------------


def test_una_cita_de_un_servicio_archivado_conserva_su_nombre(
    client, user, make_service, make_booking
):
    archived = make_service("Barba", is_active=False)
    make_booking(user, archived, NOW + DAY)

    item = get(client, user).json()[0]

    assert item["service"] == {"id": archived.id, "name": "Barba"}


def test_el_precio_es_el_de_la_cita_y_va_como_texto(client, user, service, make_booking):
    make_booking(user, service, NOW + DAY, price=Decimal("18000"))
    service.price = Decimal("99000")  # el servicio sube de precio después

    assert get(client, user).json()[0]["price"] == "18000.00"


def test_las_horas_terminan_en_z(client, user, service, make_booking):
    make_booking(user, service, datetime(2026, 11, 19, 14, 0, tzinfo=UTC))

    item = get(client, user).json()[0]

    assert item["starts_at"] == "2026-11-19T14:00:00Z"
    assert item["ends_at"] == "2026-11-19T14:30:00Z"
    assert item["created_at"].endswith("Z")


# --- Límite y rendimiento ---------------------------------------------------------------------


def test_el_historial_se_limita_a_las_50_mas_recientes(client, user, service, make_booking):
    created = [make_booking(user, service, NOW - (n + 1) * DAY) for n in range(51)]

    result = ids(get(client, user, "past"))

    assert len(result) == 50
    assert result == [booking.id for booking in created[:50]]  # la más antigua queda fuera


def test_no_hay_una_consulta_por_cita(client, db_session, user, make_service, make_booking):
    statements: list[str] = []

    def count(conn, cursor, statement, *args):
        statements.append(statement)

    created = 0

    def count_for(n_bookings: int) -> int:
        nonlocal created
        for _ in range(n_bookings):
            created += 1
            # Un servicio distinto por cita: con uno solo, una carga perezosa lo encontraría
            # ya en memoria y el test no detectaría el N+1.
            service = make_service(f"Servicio {created}")
            make_booking(user, service, NOW + created * DAY)
        # Sin objetos en la sesión: cada petición debe cargar todo desde la base de datos.
        db_session.expunge_all()
        statements.clear()
        event.listen(db_session.get_bind(), "before_cursor_execute", count)
        try:
            assert len(get(client, user).json()) == created
        finally:
            event.remove(db_session.get_bind(), "before_cursor_execute", count)
        return len(statements)

    with_one = count_for(1)
    with_five = count_for(4)  # ahora hay 5 en total

    # Usuario de la sesión + una sola consulta de citas con el servicio unido (joinedload).
    assert with_one == with_five == 2
