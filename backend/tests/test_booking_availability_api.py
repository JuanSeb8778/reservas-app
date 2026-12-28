"""Tests de GET /api/bookings/{id}/availability."""

from datetime import UTC, datetime, time, timedelta

import pytest

from app.models import BookingStatus, BusinessHours, BusinessSettings, UserRole
from app.services.business_settings import SETTINGS_ID
from tests.helpers import auth_headers

THURSDAY = 3
NEXT_THURSDAY = "2026-11-19"
# 09:00 en Bogotá = 14:00 UTC del jueves siguiente.
NINE = datetime(2026, 11, 19, 14, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def _now(set_now):
    """Todos los tests corren con la hora fijada en NOW."""


@pytest.fixture
def business(db_session):
    """Negocio en Bogotá que abre los jueves de 09:00 a 12:00."""
    db_session.get(BusinessSettings, SETTINGS_ID).timezone = "America/Bogota"
    db_session.add(BusinessHours(weekday=THURSDAY, opens_at=time(9), closes_at=time(12)))
    db_session.commit()


@pytest.fixture
def user(create_user):
    return create_user()


@pytest.fixture
def service(make_service):
    return make_service(duration_minutes=30)


def get(client, user, booking_id, date=NEXT_THURSDAY):
    return client.get(
        f"/api/bookings/{booking_id}/availability",
        params={"date": date},
        headers=auth_headers(user),
    )


def starts(response) -> list[str]:
    return [slot["starts_at"] for slot in response.json()["slots"]]


# --- Acceso -------------------------------------------------------------------------------


def test_sin_sesion_devuelve_401(client):
    response = client.get("/api/bookings/1/availability", params={"date": NEXT_THURSDAY})

    assert response.status_code == 401


def test_un_administrador_recibe_403(client, create_user):
    admin = create_user(email="admin@example.com", role=UserRole.ADMIN)

    assert get(client, admin, 1).status_code == 403


def test_la_cita_de_otro_da_el_mismo_404_que_una_inexistente(
    client, business, create_user, user, service, make_booking
):
    other = create_user(email="luis@example.com", full_name="Luis")
    booking = make_booking(other, service, NINE)

    foreign = get(client, user, booking.id)
    missing = get(client, user, 999_999)

    assert foreign.status_code == 404
    assert foreign.json() == missing.json() == {"detail": "La cita no existe"}


@pytest.mark.parametrize("booking_id", [0, -1, 2_147_483_648])
def test_un_id_fuera_de_rango_devuelve_422(client, user, booking_id):
    assert get(client, user, booking_id).status_code == 422


@pytest.mark.parametrize("date", ["", "no-es-fecha", "2026-13-01"])
def test_una_fecha_invalida_devuelve_422(client, business, user, service, make_booking, date):
    booking = make_booking(user, service, NINE)

    assert get(client, user, booking.id, date).status_code == 422


@pytest.mark.parametrize(
    "date, detail",
    [
        ("2026-11-11", "Esa fecha ya pasó. Elige hoy o un día posterior."),
        ("2027-01-12", "Solo se puede reservar con hasta 60 días de antelación."),
    ],
    ids=["pasada", "demasiado lejos"],
)
def test_una_fecha_fuera_de_rango_devuelve_422_con_texto(
    client, business, user, service, make_booking, date, detail
):
    booking = make_booking(user, service, NINE)

    response = get(client, user, booking.id, date)

    assert response.status_code == 422
    assert response.json() == {"detail": detail}


# --- Huecos -------------------------------------------------------------------------------


def test_ofrece_su_propio_hueco_y_los_que_se_solapan_con_el(
    client, business, user, service, make_booking
):
    booking = make_booking(user, service, NINE)

    response = get(client, user, booking.id)

    assert response.status_code == 200
    body = response.json()
    assert body["date"] == NEXT_THURSDAY
    assert body["timezone"] == "America/Bogota"
    assert body["service_id"] == service.id
    # Sin ignorar la cita, 14:00 y 14:15 estarían ocupadas por ella misma.
    assert {"2026-11-19T14:00:00Z", "2026-11-19T14:15:00Z"} <= set(starts(response))


def test_las_demas_citas_siguen_ocupadas(
    client, business, create_user, user, service, make_booking
):
    other = create_user(email="luis@example.com", full_name="Luis")
    booking = make_booking(user, service, NINE)
    make_booking(other, service, NINE + timedelta(hours=1))  # 10:00 en Bogotá

    response = get(client, user, booking.id)

    offered = starts(response)
    assert "2026-11-19T14:00:00Z" in offered
    # 14:45 llegaría hasta las 15:15 y chocaría con la de las 15:00; 15:00 y 15:15 también.
    assert not {"2026-11-19T14:45:00Z", "2026-11-19T15:00:00Z", "2026-11-19T15:15:00Z"} & set(
        offered
    )
    assert "2026-11-19T15:30:00Z" in offered


def test_funciona_con_el_servicio_archivado(
    client, db_session, business, user, service, make_booking
):
    booking = make_booking(user, service, NINE)
    service.is_active = False
    db_session.commit()

    response = get(client, user, booking.id)

    assert response.status_code == 200
    assert response.json()["service_id"] == service.id
    assert "2026-11-19T14:00:00Z" in starts(response)


def test_usa_la_duracion_guardada_en_la_cita_y_no_la_actual_del_servicio(
    client, db_session, business, user, service, make_booking
):
    booking = make_booking(user, service, NINE)  # dura 30 min
    service.duration_minutes = 90
    db_session.commit()

    slots = get(client, user, booking.id).json()["slots"]

    assert slots[-1] == {"starts_at": "2026-11-19T16:30:00Z", "ends_at": "2026-11-19T17:00:00Z"}
    assert all(
        datetime.fromisoformat(s["ends_at"]) - datetime.fromisoformat(s["starts_at"])
        == timedelta(minutes=30)
        for s in slots
    )


def test_una_cita_cancelada_tambien_recibe_sus_huecos(
    client, business, user, service, make_booking
):
    # El plazo y el estado los decide el POST de reprogramar, no esta consulta.
    booking = make_booking(user, service, NINE, status=BookingStatus.CANCELLED)

    response = get(client, user, booking.id)

    assert response.status_code == 200
    assert "2026-11-19T14:00:00Z" in starts(response)
