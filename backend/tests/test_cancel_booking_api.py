"""Tests de POST /api/bookings/{id}/cancel."""

from datetime import UTC, datetime, time, timedelta

import pytest

from app.models import BookingStatus, BusinessHours, BusinessSettings, UserRole
from tests.conftest import DEFAULT_NOW as NOW
from tests.helpers import auth_headers

THURSDAY = 3
DAY = timedelta(days=1)
HOUR = timedelta(hours=1)
SECOND = timedelta(seconds=1)
CLOSED_MESSAGE = "Ya no puedes cancelar esta cita: faltan menos de 2 horas para que empiece."
STARTED_MESSAGE = "Esta cita ya empezó o terminó; no se puede cancelar."


@pytest.fixture(autouse=True)
def _now(set_now):
    """Todos los tests corren con la hora fijada en NOW."""


@pytest.fixture
def user(create_user):
    return create_user()


@pytest.fixture
def service(make_service):
    return make_service(duration_minutes=30)


def cancel(client, user, booking_id):
    return client.post(f"/api/bookings/{booking_id}/cancel", headers=auth_headers(user))


def mine(client, user, scope):
    response = client.get("/api/bookings/me", params={"scope": scope}, headers=auth_headers(user))
    return [item["id"] for item in response.json()]


# --- Acceso -------------------------------------------------------------------------------


def test_sin_sesion_devuelve_401(client):
    assert client.post("/api/bookings/1/cancel").status_code == 401


def test_un_administrador_recibe_403(client, create_user):
    admin = create_user(email="admin@example.com", role=UserRole.ADMIN)

    assert cancel(client, admin, 1).status_code == 403


def test_un_id_inexistente_devuelve_404(client, user):
    response = cancel(client, user, 999_999)

    assert response.status_code == 404
    assert response.json() == {"detail": "La cita no existe"}


def test_la_cita_de_otro_cliente_da_el_mismo_404_y_no_se_toca(
    client, db_session, create_user, user, service, make_booking
):
    other = create_user(email="luis@example.com", full_name="Luis")
    booking = make_booking(other, service, NOW + DAY)

    response = cancel(client, user, booking.id)

    assert response.status_code == 404
    assert response.json() == cancel(client, user, 999_999).json()
    db_session.refresh(booking)
    assert booking.status == BookingStatus.CONFIRMED
    assert booking.cancelled_at is None


@pytest.mark.parametrize("booking_id", [0, -1, 2_147_483_648])
def test_un_id_fuera_de_rango_devuelve_422(client, user, booking_id):
    assert cancel(client, user, booking_id).status_code == 422


# --- Cancelar -----------------------------------------------------------------------------


def test_cancelar_devuelve_200_con_la_cita_cancelada(client, user, service, make_booking):
    booking = make_booking(user, service, NOW + DAY)

    response = cancel(client, user, booking.id)

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == booking.id
    assert body["status"] == "cancelled"
    assert body["cancelled_at"] == "2026-11-12T15:00:00Z"
    assert body["service"] == {"id": service.id, "name": service.name}
    assert set(body) == {
        "id",
        "starts_at",
        "ends_at",
        "status",
        "price",
        "created_at",
        "cancelled_at",
        "service",
    }


def test_exactamente_2_horas_antes_todavia_se_puede(client, user, service, make_booking):
    booking = make_booking(user, service, NOW + 2 * HOUR)

    assert cancel(client, user, booking.id).status_code == 200


def test_a_menos_de_2_horas_da_409_con_codigo(client, db_session, user, service, make_booking):
    booking = make_booking(user, service, NOW + 2 * HOUR - SECOND)

    response = cancel(client, user, booking.id)

    assert response.status_code == 409
    assert response.json() == {"detail": CLOSED_MESSAGE, "code": "cancellation_closed"}
    db_session.refresh(booking)
    assert booking.status == BookingStatus.CONFIRMED


@pytest.mark.parametrize(
    "starts_at",
    [NOW, NOW - timedelta(minutes=10), NOW - DAY],
    ids=["justo ahora", "en curso", "pasada"],
)
def test_una_cita_que_ya_empezo_da_409(client, user, service, make_booking, starts_at):
    booking = make_booking(user, service, starts_at)

    response = cancel(client, user, booking.id)

    assert response.status_code == 409
    assert response.json() == {"detail": STARTED_MESSAGE, "code": "cancellation_closed"}


def test_cancelar_una_ya_cancelada_es_idempotente(client, user, service, make_booking):
    first_cancel = NOW - DAY
    booking = make_booking(
        user, service, NOW + DAY, status=BookingStatus.CANCELLED, cancelled_at=first_cancel
    )

    response = cancel(client, user, booking.id)

    assert response.status_code == 200
    assert response.json()["cancelled_at"] == "2026-11-11T15:00:00Z"  # no se toca


def test_una_cancelada_dentro_del_plazo_tambien_da_200(client, user, service, make_booking):
    # Se comprueba "ya cancelada" antes que el plazo: repetir la petición nunca da error.
    booking = make_booking(user, service, NOW + HOUR, status=BookingStatus.CANCELLED)

    assert cancel(client, user, booking.id).status_code == 200


def test_tras_cancelar_la_cita_pasa_al_historial(client, user, service, make_booking):
    booking = make_booking(user, service, NOW + DAY)

    cancel(client, user, booking.id)

    assert mine(client, user, "upcoming") == []
    assert mine(client, user, "past") == [booking.id]


def test_tras_cancelar_el_hueco_vuelve_a_ofrecerse(client, db_session, user, service, make_booking):
    db_session.get(BusinessSettings, 1).timezone = "America/Bogota"
    db_session.add(BusinessHours(weekday=THURSDAY, opens_at=time(9), closes_at=time(12)))
    db_session.commit()
    start = datetime(2026, 11, 19, 14, 0, tzinfo=UTC)
    booking = make_booking(user, service, start)
    params = {"service_id": service.id, "date": "2026-11-19"}

    before = client.get("/api/availability", params=params).json()["slots"]
    cancel(client, user, booking.id)
    after = client.get("/api/availability", params=params).json()["slots"]

    assert "2026-11-19T14:00:00Z" not in [slot["starts_at"] for slot in before]
    assert after[0]["starts_at"] == "2026-11-19T14:00:00Z"


def test_la_cancelada_de_otro_cliente_tambien_da_404(
    client, create_user, user, service, make_booking
):
    other = create_user(email="luis@example.com", full_name="Luis")
    booking = make_booking(other, service, NOW + DAY, status=BookingStatus.CANCELLED)

    assert cancel(client, user, booking.id).status_code == 404


def test_una_cancelada_y_ya_pasada_da_200(client, user, service, make_booking):
    # "Ya cancelada" se comprueba antes que "ya empezó".
    booking = make_booking(user, service, NOW - DAY, status=BookingStatus.CANCELLED)

    response = cancel(client, user, booking.id)

    assert response.status_code == 200
    assert response.json()["status"] == "cancelled"
