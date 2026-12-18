"""Tests de POST /api/bookings."""

from datetime import UTC, datetime, time, timedelta
from decimal import Decimal

import pytest
from sqlalchemy.exc import IntegrityError

from app.models import Booking, BookingStatus, BusinessHours, BusinessSettings, Service, UserRole
from app.services.bookings import save_booking
from app.services.business_settings import SETTINGS_ID
from tests.helpers import auth_headers

URL = "/api/bookings"
THURSDAY = 3
# "Ahora": jueves 12 de noviembre de 2026, 10:00 en Bogotá (15:00 UTC).
NOW = datetime(2026, 11, 12, 15, 0, tzinfo=UTC)
# Jueves siguiente: 09:00 en Bogotá = 14:00 UTC.
NINE = datetime(2026, 11, 19, 14, 0, tzinfo=UTC)
NINE_ISO = "2026-11-19T14:00:00Z"


@pytest.fixture
def business(db_session, set_now):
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


def book(client, user, service_id, starts_at):
    return client.post(
        URL, json={"service_id": service_id, "starts_at": starts_at}, headers=auth_headers(user)
    )


# --- Reserva correcta ----------------------------------------------------------------------


def test_reservar_devuelve_201_con_la_cita(client, business, user, service):
    response = book(client, user, service.id, NINE_ISO)

    assert response.status_code == 201
    assert "location" not in response.headers
    body = response.json()
    assert body["service_id"] == service.id
    assert body["starts_at"] == NINE_ISO
    assert body["ends_at"] == "2026-11-19T14:30:00Z"  # lo calcula el servidor
    assert body["status"] == "confirmed"
    assert body["created_at"]
    assert "client_id" not in body


def test_la_cita_queda_a_nombre_del_usuario_de_la_sesion(
    client, db_session, business, user, service
):
    book(client, user, service.id, NINE_ISO)

    booking = db_session.query(Booking).one()
    assert booking.client_id == user.id


def test_un_desfase_distinto_de_utc_se_acepta_y_se_normaliza(client, business, user, service):
    response = book(client, user, service.id, "2026-11-19T09:00:00-05:00")

    assert response.status_code == 201
    assert response.json()["starts_at"] == NINE_ISO


def test_una_cita_contigua_se_puede_reservar(client, business, user, service):
    # Con un servicio de 30 min: 10:00, luego 9:30 (acaba justo cuando empieza la otra) y 10:30
    # (empieza justo cuando acaba).
    assert book(client, user, service.id, "2026-11-19T15:00:00Z").status_code == 201
    assert book(client, user, service.id, "2026-11-19T14:30:00Z").status_code == 201
    assert book(client, user, service.id, "2026-11-19T15:30:00Z").status_code == 201


def test_una_cita_cancelada_no_bloquea_el_hueco(client, business, user, service, make_booking):
    make_booking(user, service, NINE, status=BookingStatus.CANCELLED)

    assert book(client, user, service.id, NINE_ISO).status_code == 201


def test_un_hueco_cerca_de_la_medianoche_local_se_reserva_en_su_dia(
    client, db_session, business, user, service
):
    # 23:15 en Bogotá ya es el viernes en UTC (04:15Z): el día que cuenta es el local.
    db_session.add(BusinessHours(weekday=THURSDAY, opens_at=time(22), closes_at=time(23, 59)))
    db_session.commit()
    late = "2026-11-20T04:15:00Z"

    assert book(client, user, service.id, late).status_code == 201
    # Y ese mismo hueco ya no aparece en la disponibilidad del jueves local.
    availability = client.get(
        "/api/availability", params={"service_id": service.id, "date": "2026-11-19"}
    )
    assert late not in [slot["starts_at"] for slot in availability.json()["slots"]]
    assert book(client, user, service.id, late).status_code == 409


# --- Conflictos ----------------------------------------------------------------------------


def test_un_hueco_ya_reservado_da_409(client, business, user, service, make_booking, create_user):
    make_booking(create_user("luis@example.com"), service, NINE)

    response = book(client, user, service.id, NINE_ISO)

    assert response.status_code == 409
    assert response.json() == {
        "detail": "Esa hora ya está reservada. Elige otra.",
        "code": "slot_taken",
    }


def test_un_hueco_parcialmente_ocupado_da_409(client, business, user, make_service, make_booking):
    long_service = make_service("Largo", duration_minutes=60)
    make_booking(user, long_service, NINE)  # 9:00–10:00

    # 9:30–10:00 cae dentro de la cita anterior.
    response = book(client, user, long_service.id, "2026-11-19T14:30:00Z")

    assert response.status_code == 409


def test_enviar_dos_veces_la_misma_peticion_da_409(client, business, user, service):
    assert book(client, user, service.id, NINE_ISO).status_code == 201

    assert book(client, user, service.id, NINE_ISO).status_code == 409


# --- Sesión y permisos ---------------------------------------------------------------------


def test_sin_sesion_da_401(client, business, service):
    response = client.post(URL, json={"service_id": service.id, "starts_at": NINE_ISO})

    assert response.status_code == 401


def test_un_administrador_no_puede_reservar(client, business, service, create_user):
    admin = create_user("admin@example.com", role=UserRole.ADMIN)

    assert book(client, admin, service.id, NINE_ISO).status_code == 403


# --- Servicio ------------------------------------------------------------------------------


def test_un_servicio_que_no_existe_da_404(client, business, user):
    response = book(client, user, 999_999, NINE_ISO)

    assert response.status_code == 404
    assert response.json() == {"detail": "El servicio no existe"}


def test_un_servicio_archivado_da_404(client, business, user, make_service):
    archived = make_service("Antiguo", is_active=False)

    assert book(client, user, archived.id, NINE_ISO).status_code == 404


# --- Horas y fechas inválidas --------------------------------------------------------------


@pytest.mark.parametrize(
    "starts_at",
    [
        "2026-11-19T14:10:00Z",  # fuera de la cuadrícula de 15 min
        "2026-11-19T14:00:30Z",  # con segundos
        "2026-11-19T14:00:00.500000Z",  # con microsegundos
        "2026-11-19T13:45:00Z",  # antes de abrir
        "2026-11-19T17:00:00Z",  # 12:00, ya cerrado
        "2026-11-19T16:45:00Z",  # 11:45: el servicio de 30 min no cabe
        "2026-11-20T14:00:00Z",  # viernes: cerrado
        "2026-11-12T14:00:00Z",  # hoy a las 9:00, ya pasó (son las 10:00)
        "2026-11-12T15:00:00Z",  # hoy a las 10:00 en punto: no es posterior a ahora
        "2026-11-05T14:00:00Z",  # fecha pasada
        "2027-01-14T14:00:00Z",  # más de 60 días
        "9999-12-31T23:59:59Z",  # lejísimos
    ],
)
def test_una_hora_no_reservable_da_422(client, business, user, service, starts_at):
    response = book(client, user, service.id, starts_at)

    assert response.status_code == 422
    assert isinstance(response.json()["detail"], str)


def test_el_422_de_una_fecha_pasada_explica_el_motivo(client, business, user, service):
    response = book(client, user, service.id, "2026-11-05T14:00:00Z")

    assert response.json() == {"detail": "Esa fecha ya pasó. Elige hoy o un día posterior."}


def test_una_fecha_que_desborda_al_cambiar_de_zona_da_422(
    client, db_session, business, user, service
):
    # Año 9999 en una zona adelantada a UTC: la conversión local desborda (no debe ser un 500).
    db_session.get(BusinessSettings, SETTINGS_ID).timezone = "Asia/Tokyo"
    db_session.commit()

    response = book(client, user, service.id, "9999-12-31T23:59:59Z")

    assert response.status_code == 422


def test_el_ano_1_en_una_zona_atrasada_da_el_mensaje_de_fecha_pasada(
    client, business, user, service
):
    # 0001-01-01T00:00Z en Bogotá (UTC-5) cae en el año 0: no cabe, y es del pasado.
    response = book(client, user, service.id, "0001-01-01T00:00:00Z")

    assert response.status_code == 422
    assert response.json() == {"detail": "Esa fecha ya pasó. Elige hoy o un día posterior."}


def test_un_solape_que_la_comprobacion_previa_no_vio_da_409(
    client, business, user, service, make_booking, create_user, monkeypatch
):
    # Simula la carrera: find_slot cree que el hueco está libre y es la restricción de la base
    # de datos (error 23P01) la que lo impide. Se parchea donde se busca: en availability.
    make_booking(create_user("luis@example.com"), service, NINE)
    monkeypatch.setattr("app.services.availability._confirmed_busy", lambda db, day, **kwargs: [])

    response = book(client, user, service.id, NINE_ISO)

    assert response.status_code == 409
    assert response.json() == {
        "detail": "Esa hora ya está reservada. Elige otra.",
        "code": "slot_taken",
    }


def test_un_error_de_integridad_que_no_es_solape_no_se_disfraza_de_409(db_session, user, service):
    # Un servicio que no existe rompe la clave foránea: debe seguir siendo un error, no un
    # SlotTakenError. Y la sesión queda utilizable (save_booking hace rollback).
    booking = Booking(
        client_id=user.id,
        service_id=999_999,
        starts_at=NINE,
        ends_at=NINE + timedelta(minutes=30),
        price=service.price,
    )

    with pytest.raises(IntegrityError, match="fk_bookings_service_id_services"):
        save_booking(db_session, booking)

    assert db_session.get(Service, service.id) is not None


@pytest.mark.parametrize(
    "payload",
    [
        {"service_id": 1, "starts_at": "2026-11-19T14:00:00"},  # sin zona horaria
        {"service_id": 1, "starts_at": "mañana"},
        # Desfases extremos: al pasar a UTC el año se sale de rango (no debe ser un 500).
        {"service_id": 1, "starts_at": "9999-12-31T23:59:59-12:00"},
        {"service_id": 1, "starts_at": "0001-01-01T00:00:00+14:00"},
        {"service_id": 1, "starts_at": "9999-12-31T23:00:00-05:00"},
        {"service_id": 1, "starts_at": "0001-01-01T00:00:00+05:00"},
        {"service_id": 1},
        {"starts_at": NINE_ISO},
        {"service_id": 0, "starts_at": NINE_ISO},
        {"service_id": 2_147_483_648, "starts_at": NINE_ISO},  # mayor que INTEGER
        {"service_id": "abc", "starts_at": NINE_ISO},
        {"service_id": 1, "starts_at": NINE_ISO, "client_id": 5},  # campo no permitido
        {"service_id": 1, "starts_at": NINE_ISO, "ends_at": NINE_ISO},
    ],
)
def test_un_cuerpo_invalido_da_422(client, business, user, payload):
    response = client.post(URL, json=payload, headers=auth_headers(user))

    assert response.status_code == 422


# --- Disponibilidad ------------------------------------------------------------------------


def slots_of(client, service_id):
    response = client.get(
        "/api/availability", params={"service_id": service_id, "date": "2026-11-19"}
    )
    return [slot["starts_at"] for slot in response.json()["slots"]]


def test_un_hueco_reservado_desaparece_de_la_disponibilidad(client, business, user, service):
    assert NINE_ISO in slots_of(client, service.id)

    book(client, user, service.id, NINE_ISO)

    assert NINE_ISO not in slots_of(client, service.id)
    assert "2026-11-19T14:30:00Z" in slots_of(client, service.id)


def test_un_hueco_cancelado_vuelve_a_aparecer(client, business, user, service, make_booking):
    make_booking(user, service, NINE, status=BookingStatus.CANCELLED)

    assert NINE_ISO in slots_of(client, service.id)


def test_una_cita_larga_quita_todos_los_huecos_que_toca(client, business, user, make_service):
    long_service = make_service("Largo", duration_minutes=60)
    short_service = make_service("Corto", duration_minutes=30)
    book(client, user, long_service.id, NINE_ISO)  # 9:00–10:00

    slots = slots_of(client, short_service.id)

    assert slots[0] == "2026-11-19T15:00:00Z"  # el primer hueco libre es a las 10:00
    assert NINE + timedelta(minutes=45) not in [datetime.fromisoformat(s) for s in slots]


def test_la_cita_guarda_el_precio_del_servicio_al_reservar(
    client, db_session, business, user, service
):
    service.price = Decimal("20000")
    db_session.commit()

    response = book(client, user, service.id, NINE_ISO)
    service.price = Decimal("35000")  # el servicio sube de precio después
    db_session.commit()

    db_session.expire_all()  # que la comprobación lea la base de datos, no la memoria
    assert response.json()["price"] == "20000.00"
    assert db_session.query(Booking).one().price == Decimal("20000.00")


# --- Tope de citas por venir ----------------------------------------------------------------

DAY = timedelta(days=1)
LIMIT_MESSAGE = (
    "Ya tienes 3 citas por venir, el máximo por persona. Para apartar otra, cancela una de ellas."
)
NINE_THIRTY_ISO = "2026-11-19T14:30:00Z"


def seed_upcoming(make_booking, user, service, count):
    return [make_booking(user, service, NOW + (i + 1) * DAY) for i in range(count)]


def test_la_tercera_cita_se_acepta_y_la_cuarta_da_409(
    client, db_session, business, user, service, make_booking
):
    seed_upcoming(make_booking, user, service, 2)

    assert book(client, user, service.id, NINE_ISO).status_code == 201
    response = book(client, user, service.id, NINE_THIRTY_ISO)

    assert response.status_code == 409
    assert response.json() == {"detail": LIMIT_MESSAGE, "code": "booking_limit_reached"}
    assert db_session.query(Booking).count() == 3  # la cuarta no se insertó


def test_no_cuentan_canceladas_terminadas_ni_las_de_otros(
    client, business, user, service, create_user, make_booking
):
    other = create_user(email="luis@example.com", full_name="Luis")
    make_booking(user, service, NOW + DAY, status=BookingStatus.CANCELLED)
    make_booking(user, service, NOW - DAY)  # ya terminó
    make_booking(user, service, NOW - timedelta(minutes=30))  # termina justo ahora (ends_at == now)
    for i in range(3):
        make_booking(other, service, NOW + (i + 2) * DAY)

    assert book(client, user, service.id, NINE_ISO).status_code == 201


def test_una_cita_en_curso_cuenta(client, business, user, service, make_booking):
    make_booking(user, service, NOW - timedelta(minutes=10))  # en curso
    seed_upcoming(make_booking, user, service, 2)

    response = book(client, user, service.id, NINE_ISO)

    assert response.status_code == 409
    assert response.json()["code"] == "booking_limit_reached"


def test_cancelar_una_permite_reservar_otra_vez(client, business, user, service, make_booking):
    bookings = seed_upcoming(make_booking, user, service, 3)
    assert book(client, user, service.id, NINE_ISO).status_code == 409

    cancel = client.post(f"/api/bookings/{bookings[0].id}/cancel", headers=auth_headers(user))

    assert cancel.status_code == 200
    assert book(client, user, service.id, NINE_ISO).status_code == 201


def test_en_el_tope_gana_el_mensaje_del_tope_sobre_un_hueco_ocupado(
    client, business, user, service, create_user, make_booking
):
    seed_upcoming(make_booking, user, service, 3)
    make_booking(create_user(email="luis@example.com", full_name="Luis"), service, NINE)

    response = book(client, user, service.id, NINE_ISO)

    assert response.status_code == 409
    assert response.json()["code"] == "booking_limit_reached"
