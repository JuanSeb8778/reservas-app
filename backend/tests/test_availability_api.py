"""Tests de GET /api/availability."""

from datetime import UTC, datetime, time

import pytest

from app.api.deps import get_now
from app.main import app
from app.models import BookingStatus, BusinessHours, BusinessSettings
from app.services.business_settings import SETTINGS_ID

URL = "/api/availability"
THURSDAY = 3
# "Ahora" en los tests: jueves 12 de noviembre de 2026, 10:00 en Bogotá (15:00 UTC).
NOW = datetime(2026, 11, 12, 15, 0, tzinfo=UTC)
TODAY = "2026-11-12"
NEXT_THURSDAY = "2026-11-19"


@pytest.fixture
def set_now(client):
    """Fija la hora actual de la API. Por defecto NOW; se puede cambiar dentro del test."""

    def _set_now(value: datetime) -> None:
        app.dependency_overrides[get_now] = lambda: value

    _set_now(NOW)
    return _set_now  # `client` limpia los overrides al terminar


@pytest.fixture
def business(db_session, set_now):
    """Negocio en Bogotá que abre los jueves de 09:00 a 12:00."""
    db_session.get(BusinessSettings, SETTINGS_ID).timezone = "America/Bogota"
    db_session.add(BusinessHours(weekday=THURSDAY, opens_at=time(9), closes_at=time(12)))
    db_session.commit()


def get(client, service_id, date, **kwargs):
    return client.get(URL, params={"service_id": service_id, "date": date}, **kwargs)


def starts(response) -> list[str]:
    return [slot["starts_at"] for slot in response.json()["slots"]]


# --- Respuesta -----------------------------------------------------------------------------


def test_es_publico_y_devuelve_los_huecos_en_utc(client, business, make_service):
    service = make_service(duration_minutes=30)

    response = get(client, service.id, NEXT_THURSDAY)

    assert response.status_code == 200
    body = response.json()
    assert body["date"] == NEXT_THURSDAY
    assert body["timezone"] == "America/Bogota"
    assert body["service_id"] == service.id
    # 09:00 en Bogotá = 14:00 UTC; el último inicio (11:30) termina justo al cerrar.
    assert body["slots"][0] == {
        "starts_at": "2026-11-19T14:00:00Z",
        "ends_at": "2026-11-19T14:30:00Z",
    }
    assert body["slots"][-1] == {
        "starts_at": "2026-11-19T16:30:00Z",
        "ends_at": "2026-11-19T17:00:00Z",
    }
    assert len(body["slots"]) == 11  # 9:00, 9:15 … 11:30


def test_la_duracion_del_servicio_decide_el_ultimo_inicio(client, business, make_service):
    service = make_service(duration_minutes=90)

    response = get(client, service.id, NEXT_THURSDAY)

    assert starts(response)[-1] == "2026-11-19T15:30:00Z"  # 10:30 → 12:00


def test_un_dia_cerrado_no_tiene_huecos(client, business, make_service):
    response = get(client, make_service().id, "2026-11-20")  # viernes

    assert response.status_code == 200
    assert response.json()["slots"] == []


def test_hoy_solo_se_ofrecen_las_horas_que_aun_no_han_pasado(client, business, make_service):
    response = get(client, make_service(duration_minutes=30).id, TODAY)

    # Son las 10:00: la de las 10:00 ya no se ofrece.
    assert starts(response)[0] == "2026-11-12T15:15:00Z"
    assert len(starts(response)) == 6  # 10:15 … 11:30


def test_los_huecos_siguen_la_zona_del_negocio(client, db_session, business, make_service):
    db_session.get(BusinessSettings, SETTINGS_ID).timezone = "Europe/Madrid"
    db_session.commit()

    response = get(client, make_service().id, NEXT_THURSDAY)

    assert response.json()["timezone"] == "Europe/Madrid"
    assert starts(response)[0] == "2026-11-19T08:00:00Z"  # 09:00 en Madrid (UTC+1)


def test_una_cabecera_de_autorizacion_no_cambia_nada(client, business, make_service):
    # El endpoint no mira la sesión: un token caducado no da 401.
    headers = {"Authorization": "Bearer token-caducado"}

    response = get(client, make_service().id, NEXT_THURSDAY, headers=headers)

    assert response.status_code == 200


# --- Servicio ------------------------------------------------------------------------------


def test_un_servicio_que_no_existe_da_404(client, business):
    response = get(client, 999_999, NEXT_THURSDAY)

    assert response.status_code == 404
    assert response.json() == {"detail": "El servicio no existe"}


def test_un_servicio_archivado_no_se_puede_reservar(client, business, make_service):
    service = make_service(is_active=False)

    assert get(client, service.id, NEXT_THURSDAY).status_code == 404


# --- Fechas --------------------------------------------------------------------------------


def test_una_fecha_pasada_da_422(client, business, make_service):
    response = get(client, make_service().id, "2026-11-11")

    assert response.status_code == 422
    assert response.json() == {"detail": "Esa fecha ya pasó. Elige hoy o un día posterior."}


def test_se_puede_consultar_hasta_60_dias_por_delante(client, business, make_service):
    service = make_service()

    assert get(client, service.id, "2027-01-11").status_code == 200  # hoy + 60
    response = get(client, service.id, "2027-01-12")  # hoy + 61
    assert response.status_code == 422
    assert "60 días" in response.json()["detail"]


def test_hoy_se_calcula_en_la_zona_del_negocio(client, business, make_service, set_now):
    # 03:00 UTC del 13 de noviembre = 22:00 del 12 en Bogotá: para el negocio aún es día 12.
    set_now(datetime(2026, 11, 13, 3, 0, tzinfo=UTC))

    response = get(client, make_service().id, TODAY)

    assert response.status_code == 200
    assert response.json()["slots"] == []  # ya cerró


# --- Parámetros inválidos ------------------------------------------------------------------


@pytest.mark.parametrize(
    "params",
    [
        {"date": NEXT_THURSDAY},  # falta service_id
        {"service_id": "1"},  # falta date
        {"service_id": "1", "date": "2026-13-45"},
        {"service_id": "1", "date": "mañana"},
        {"service_id": "1", "date": "2026-11-19T10:00:00"},
        {"service_id": "0", "date": NEXT_THURSDAY},
        {"service_id": "2147483648", "date": NEXT_THURSDAY},  # mayor que INTEGER
        {"service_id": "abc", "date": NEXT_THURSDAY},
    ],
)
def test_parametros_invalidos_dan_422(client, business, params):
    assert client.get(URL, params=params).status_code == 422


# --- Citas ya reservadas -------------------------------------------------------------------


def test_un_hueco_con_cita_confirmada_no_se_ofrece(
    client, business, make_service, create_user, make_booking
):
    service = make_service(duration_minutes=30)
    start = datetime(2026, 11, 19, 14, 0, tzinfo=UTC)
    make_booking(create_user(), service, start)

    response = get(client, service.id, NEXT_THURSDAY)

    # La cita ocupa 9:00–9:30: desaparecen 9:00 y 9:15 (este último acabaría a las 9:45).
    assert starts(response)[:2] == ["2026-11-19T14:30:00Z", "2026-11-19T14:45:00Z"]
    assert len(starts(response)) == 9


def test_un_hueco_con_cita_cancelada_sigue_ofreciendose(
    client, business, make_service, create_user, make_booking
):
    service = make_service(duration_minutes=30)
    start = datetime(2026, 11, 19, 14, 0, tzinfo=UTC)
    make_booking(create_user(), service, start, status=BookingStatus.CANCELLED)

    response = get(client, service.id, NEXT_THURSDAY)

    assert starts(response)[0] == "2026-11-19T14:00:00Z"
    assert len(starts(response)) == 11
