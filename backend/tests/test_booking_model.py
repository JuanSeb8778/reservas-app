"""Tests del modelo Booking y de las restricciones que impone la base de datos, sobre todo la
de exclusión que impide dos citas confirmadas solapadas."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.exc import IntegrityError

from app.models import Booking, BookingStatus
from app.models.booking import NO_OVERLAP_CONSTRAINT

START = datetime(2030, 1, 7, 14, 0, tzinfo=UTC)
HALF_HOUR = timedelta(minutes=30)


@pytest.fixture
def setup(create_user, make_service):
    return create_user(), make_service()


def add(
    db_session,
    client,
    service,
    starts_at,
    *,
    ends_at=None,
    status=BookingStatus.CONFIRMED,
    cancelled_at=...,
):
    if cancelled_at is ...:  # por defecto, coherente con el estado (lo exige el CHECK)
        cancelled_at = START if status == BookingStatus.CANCELLED else None
    booking = Booking(
        client_id=client.id,
        service_id=service.id,
        starts_at=starts_at,
        ends_at=ends_at or starts_at + HALF_HOUR,
        price=service.price,
        status=status,
        cancelled_at=cancelled_at,
    )
    db_session.add(booking)
    db_session.flush()
    return booking


def test_una_cita_se_guarda_confirmada_por_defecto(db_session, setup):
    client, service = setup

    booking = add(db_session, client, service, START)
    db_session.refresh(booking)

    assert booking.status == BookingStatus.CONFIRMED
    assert booking.created_at is not None


@pytest.mark.parametrize(
    "offset",
    [timedelta(0), timedelta(minutes=10), timedelta(minutes=-10), timedelta(minutes=-29)],
)
def test_dos_citas_confirmadas_solapadas_dan_error(db_session, setup, offset):
    client, service = setup
    add(db_session, client, service, START)

    with pytest.raises(IntegrityError, match=NO_OVERLAP_CONSTRAINT):
        add(db_session, client, service, START + offset)


def test_una_cita_dentro_de_otra_mas_larga_tambien_choca(db_session, setup):
    client, service = setup
    add(db_session, client, service, START, ends_at=START + timedelta(hours=2))

    with pytest.raises(IntegrityError, match=NO_OVERLAP_CONSTRAINT):
        add(db_session, client, service, START + timedelta(minutes=30))


def test_el_solape_cuenta_aunque_cambien_el_cliente_y_el_servicio(
    db_session, setup, create_user, make_service
):
    client, service = setup
    add(db_session, client, service, START)

    with pytest.raises(IntegrityError, match=NO_OVERLAP_CONSTRAINT):
        add(db_session, create_user("luis@example.com"), make_service("Barba"), START)


def test_citas_contiguas_no_chocan(db_session, setup):
    client, service = setup
    add(db_session, client, service, START)

    add(db_session, client, service, START + HALF_HOUR)  # empieza justo cuando acaba la otra
    add(db_session, client, service, START - HALF_HOUR)  # y acaba justo cuando empieza la otra


def test_una_cita_cancelada_no_bloquea_el_hueco(db_session, setup):
    client, service = setup
    add(db_session, client, service, START, status=BookingStatus.CANCELLED)

    add(db_session, client, service, START)  # el hueco quedó libre
    add(db_session, client, service, START, status=BookingStatus.CANCELLED)  # y se pueden repetir


@pytest.mark.parametrize(
    ("status", "cancelled_at"),
    [(BookingStatus.CANCELLED, None), (BookingStatus.CONFIRMED, START)],
)
def test_cancelled_at_debe_coincidir_con_el_estado(db_session, setup, status, cancelled_at):
    client, service = setup

    with pytest.raises(IntegrityError, match="ck_bookings_cancelled_at_matches_status"):
        add(db_session, client, service, START, status=status, cancelled_at=cancelled_at)


@pytest.mark.parametrize("delta", [timedelta(0), timedelta(minutes=-30)])
def test_el_fin_debe_ser_posterior_al_inicio(db_session, setup, delta):
    client, service = setup

    with pytest.raises(IntegrityError, match="ck_bookings_ends_after_starts"):
        add(db_session, client, service, START, ends_at=START + delta)


def test_un_servicio_con_citas_no_se_puede_borrar(db_session, setup):
    client, service = setup
    add(db_session, client, service, START)

    with pytest.raises(IntegrityError, match="fk_bookings_service_id_services"):
        db_session.delete(service)
        db_session.flush()
