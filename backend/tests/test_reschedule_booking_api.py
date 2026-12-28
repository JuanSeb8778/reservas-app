"""Tests de POST /api/bookings/{id}/reschedule."""

from datetime import UTC, datetime, time, timedelta
from decimal import Decimal

import pytest

from app.models import BookingStatus, BusinessHours, BusinessSettings, UserRole
from app.services.business_settings import SETTINGS_ID
from tests.conftest import DEFAULT_NOW as NOW
from tests.helpers import auth_headers

THURSDAY = 3
HOUR = timedelta(hours=1)
SECOND = timedelta(seconds=1)
# 09:00 en Bogotá = 14:00 UTC del jueves siguiente.
NINE = datetime(2026, 11, 19, 14, 0, tzinfo=UTC)
TEN = NINE + HOUR
CLOSED_MESSAGE = "Ya no puedes reprogramar esta cita: faltan menos de 2 horas para que empiece."
STARTED_MESSAGE = "Esta cita ya empezó o terminó; no se puede reprogramar."
CANCELLED_MESSAGE = "Esta cita está cancelada; no se puede reprogramar."
TAKEN_MESSAGE = "Esa hora ya está reservada. Elige otra."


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


def reschedule(client, user, booking_id, starts_at):
    return client.post(
        f"/api/bookings/{booking_id}/reschedule",
        json={"starts_at": starts_at.isoformat() if hasattr(starts_at, "isoformat") else starts_at},
        headers=auth_headers(user),
    )


def times(db_session, booking):
    """Las horas guardadas de verdad, no las que tenga en memoria el objeto."""
    db_session.refresh(booking)
    return booking.starts_at, booking.ends_at


def offered(client, service, date):
    response = client.get("/api/availability", params={"service_id": service.id, "date": date})
    return [slot["starts_at"] for slot in response.json()["slots"]]


# --- Acceso -------------------------------------------------------------------------------


def test_sin_sesion_devuelve_401(client):
    response = client.post("/api/bookings/1/reschedule", json={"starts_at": NINE.isoformat()})

    assert response.status_code == 401


def test_un_administrador_recibe_403(client, create_user):
    admin = create_user(email="admin@example.com", role=UserRole.ADMIN)

    assert reschedule(client, admin, 1, NINE).status_code == 403


def test_la_cita_de_otro_da_el_mismo_404_que_una_inexistente_y_no_se_toca(
    client, db_session, business, create_user, user, service, make_booking
):
    other = create_user(email="luis@example.com", full_name="Luis")
    booking = make_booking(other, service, NINE)

    foreign = reschedule(client, user, booking.id, TEN)
    missing = reschedule(client, user, 999_999, TEN)

    assert foreign.status_code == 404
    assert foreign.json() == missing.json() == {"detail": "La cita no existe"}
    assert times(db_session, booking)[0] == NINE


@pytest.mark.parametrize("booking_id", [0, -1, 2_147_483_648])
def test_un_id_fuera_de_rango_devuelve_422(client, user, booking_id):
    assert reschedule(client, user, booking_id, NINE).status_code == 422


def test_una_hora_sin_zona_horaria_devuelve_422(client, business, user, service, make_booking):
    booking = make_booking(user, service, NINE)

    assert reschedule(client, user, booking.id, "2026-11-19T10:00:00").status_code == 422


def test_un_campo_extra_devuelve_422(client, business, user, service, make_booking):
    booking = make_booking(user, service, NINE)

    response = client.post(
        f"/api/bookings/{booking.id}/reschedule",
        json={"starts_at": TEN.isoformat(), "ends_at": TEN.isoformat()},
        headers=auth_headers(user),
    )

    assert response.status_code == 422


# --- Reprogramar --------------------------------------------------------------------------


def test_reprogramar_devuelve_200_y_conserva_id_precio_creacion_y_servicio(
    client, db_session, business, user, service, make_booking
):
    booking = make_booking(user, service, NINE, price=Decimal("18000"))
    created_at = booking.created_at

    response = reschedule(client, user, booking.id, TEN)

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == booking.id
    assert body["starts_at"] == "2026-11-19T15:00:00Z"
    assert body["ends_at"] == "2026-11-19T15:30:00Z"
    assert body["status"] == "confirmed"
    assert body["price"] == "18000.00"
    assert body["cancelled_at"] is None
    assert body["service"] == {"id": service.id, "name": service.name}
    db_session.refresh(booking)
    assert booking.created_at == created_at
    assert (booking.starts_at, booking.ends_at) == (TEN, TEN + timedelta(minutes=30))


def test_exactamente_2_horas_antes_todavia_se_puede(client, business, user, service, make_booking):
    booking = make_booking(user, service, NOW + 2 * HOUR)

    assert reschedule(client, user, booking.id, NINE).status_code == 200


def test_a_menos_de_2_horas_da_409_con_codigo(
    client, db_session, business, user, service, make_booking
):
    start = NOW + 2 * HOUR - SECOND
    booking = make_booking(user, service, start)

    response = reschedule(client, user, booking.id, NINE)

    assert response.status_code == 409
    assert response.json() == {"detail": CLOSED_MESSAGE, "code": "reschedule_closed"}
    assert times(db_session, booking)[0] == start


@pytest.mark.parametrize(
    "starts_at, ends_at",
    [
        (NOW, NOW + timedelta(minutes=30)),
        (NOW - timedelta(minutes=10), NOW + timedelta(minutes=20)),
        (NOW - 2 * HOUR, NOW - HOUR),
    ],
    ids=["justo ahora", "en curso", "terminada"],
)
def test_una_cita_que_ya_empezo_da_409(
    client, business, user, service, make_booking, starts_at, ends_at
):
    booking = make_booking(user, service, starts_at, ends_at=ends_at)

    response = reschedule(client, user, booking.id, NINE)

    assert response.status_code == 409
    assert response.json() == {"detail": STARTED_MESSAGE, "code": "reschedule_closed"}


def test_una_cita_cancelada_da_409_y_sigue_cancelada(
    client, db_session, business, user, service, make_booking
):
    booking = make_booking(user, service, NINE, status=BookingStatus.CANCELLED)

    response = reschedule(client, user, booking.id, TEN)

    assert response.status_code == 409
    assert response.json() == {"detail": CANCELLED_MESSAGE, "code": "reschedule_closed"}
    db_session.refresh(booking)
    assert booking.status == BookingStatus.CANCELLED
    assert booking.starts_at == NINE


def test_pedir_la_hora_que_ya_tiene_da_200_sin_cambios_aunque_falte_menos_de_2_horas(
    client, db_session, user, service, make_booking
):
    # Sin horario del negocio: se comprueba antes que el plazo y que el hueco, para que repetir
    # una petición cuya respuesta se perdió nunca falle.
    start = NOW + HOUR
    booking = make_booking(user, service, start)

    response = reschedule(client, user, booking.id, start)

    assert response.status_code == 200
    assert response.json()["starts_at"] == "2026-11-12T16:00:00Z"
    assert times(db_session, booking) == (start, start + timedelta(minutes=30))


def test_moverla_15_minutos_sobre_si_misma_se_puede(
    client, db_session, business, user, service, make_booking
):
    booking = make_booking(user, service, NINE)
    new_start = NINE + timedelta(minutes=15)

    response = reschedule(client, user, booking.id, new_start)

    assert response.status_code == 200
    assert times(db_session, booking)[0] == new_start


def test_solapar_otra_cita_da_409_y_no_cambia_las_horas(
    client, db_session, business, create_user, user, service, make_booking
):
    other = create_user(email="luis@example.com", full_name="Luis")
    make_booking(other, service, TEN)
    booking = make_booking(user, service, NINE)

    response = reschedule(client, user, booking.id, TEN - timedelta(minutes=15))

    assert response.status_code == 409
    assert response.json() == {"detail": TAKEN_MESSAGE, "code": "slot_taken"}
    assert times(db_session, booking) == (NINE, NINE + timedelta(minutes=30))


def test_una_hora_contigua_a_otra_cita_se_puede(
    client, business, create_user, user, service, make_booking
):
    other = create_user(email="luis@example.com", full_name="Luis")
    make_booking(other, service, TEN)
    booking = make_booking(user, service, NINE)

    # De 9:30 a 10:00 en Bogotá: termina justo cuando empieza la otra.
    assert reschedule(client, user, booking.id, NINE + timedelta(minutes=30)).status_code == 200


@pytest.mark.parametrize(
    "starts_at",
    [
        "2026-11-19T14:07:00Z",  # fuera de la cuadrícula de 15 min
        "2026-11-19T20:00:00Z",  # 15:00 en Bogotá: fuera de horario
        "2026-11-12T14:00:00Z",  # hoy, pero ya pasó
        "2026-11-11T14:00:00Z",  # ayer
        "2027-02-04T14:00:00Z",  # más de 60 días
    ],
    ids=["fuera de cuadrícula", "fuera de horario", "ya pasó hoy", "ayer", "muy lejos"],
)
def test_una_hora_no_valida_da_422_y_no_cambia_las_horas(
    client, db_session, business, user, service, make_booking, starts_at
):
    booking = make_booking(user, service, NINE)

    response = reschedule(client, user, booking.id, starts_at)

    assert response.status_code == 422
    assert times(db_session, booking)[0] == NINE


def test_funciona_con_el_servicio_archivado(
    client, db_session, business, user, service, make_booking
):
    booking = make_booking(user, service, NINE)
    service.is_active = False
    db_session.commit()

    response = reschedule(client, user, booking.id, TEN)

    assert response.status_code == 200
    assert response.json()["service"]["name"] == service.name


def test_conserva_su_duracion_y_su_precio_aunque_el_servicio_cambie(
    client, db_session, business, user, service, make_booking
):
    booking = make_booking(user, service, NINE)  # 30 min, 20000
    service.duration_minutes = 90
    service.price = Decimal("99000")
    db_session.commit()

    response = reschedule(client, user, booking.id, TEN)

    assert response.status_code == 200
    body = response.json()
    assert body["ends_at"] == "2026-11-19T15:30:00Z"  # 30 min, no 90
    assert body["price"] == "20000.00"


def test_con_3_citas_por_venir_tambien_se_puede(client, business, user, service, make_booking):
    make_booking(user, service, NINE + timedelta(days=7))
    make_booking(user, service, NINE + timedelta(days=14))
    booking = make_booking(user, service, NINE)

    # Mover no cambia cuántas citas por venir tiene: el tope no aplica.
    assert reschedule(client, user, booking.id, TEN).status_code == 200


def test_el_hueco_viejo_se_libera_y_el_nuevo_se_ocupa(
    client, business, user, service, make_booking
):
    booking = make_booking(user, service, NINE)
    assert "2026-11-19T14:00:00Z" not in offered(client, service, "2026-11-19")

    reschedule(client, user, booking.id, TEN)

    after = offered(client, service, "2026-11-19")
    assert "2026-11-19T14:00:00Z" in after
    assert "2026-11-19T15:00:00Z" not in after


def test_un_solape_que_la_comprobacion_previa_no_vio_da_409(
    client, db_session, business, create_user, user, service, make_booking, monkeypatch
):
    # Simula la carrera: find_slot cree que el hueco está libre y es la restricción de la base
    # de datos la que lo impide. Se parchea donde se busca: en availability.
    other = create_user(email="luis@example.com", full_name="Luis")
    make_booking(other, service, TEN)
    booking = make_booking(user, service, NINE)
    monkeypatch.setattr("app.services.availability._confirmed_busy", lambda db, day, **kw: [])

    response = reschedule(client, user, booking.id, TEN)

    assert response.status_code == 409
    assert response.json() == {"detail": TAKEN_MESSAGE, "code": "slot_taken"}
    assert times(db_session, booking) == (NINE, NINE + timedelta(minutes=30))
