"""Reglas para crear reservas."""

from datetime import datetime

import psycopg
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Booking, Service, User
from app.models.booking import NO_OVERLAP_CONSTRAINT
from app.services.availability import SlotTakenError, find_slot


def create_booking(
    db: Session, client: User, service: Service, starts_at: datetime, *, now: datetime
) -> Booking:
    """Reserva `service` para `client` a la hora `starts_at` (UTC).

    Lanza DateOutOfRangeError, InvalidSlotError o SlotTakenError (ver `find_slot`).
    """
    slot = find_slot(db, service, starts_at, now=now)
    # La hora de fin sale del hueco (inicio + duración del servicio), no de la petición.
    booking = Booking(
        client_id=client.id, service_id=service.id, starts_at=slot.start, ends_at=slot.end
    )
    return save_booking(db, booking)


def save_booking(db: Session, booking: Booking) -> Booking:
    # La comprobación de find_slot no basta: dos peticiones a la vez pueden ver el hueco libre.
    # La restricción de exclusión de la base de datos decide (la segunda espera a que la
    # primera termine y entonces falla) y aquí se traduce su error a SlotTakenError.
    db.add(booking)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        # Solo ese error es un "hueco ocupado"; una FK o un CHECK roto es un fallo nuestro y
        # debe seguir siendo un 500, no disfrazarse de 409.
        orig = exc.orig
        if (
            isinstance(orig, psycopg.errors.ExclusionViolation)
            and orig.diag.constraint_name == NO_OVERLAP_CONSTRAINT
        ):
            raise SlotTakenError("Esa hora ya está reservada. Elige otra.") from exc
        raise
    db.refresh(booking)  # created_at lo pone la base de datos
    return booking
