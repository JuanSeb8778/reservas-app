"""Reglas para crear y cancelar reservas."""

from datetime import datetime, timedelta

import psycopg
from sqlalchemy import ColumnElement, func, select
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session, joinedload

from app.models import Booking, BookingScope, BookingStatus, Service, User
from app.models.booking import NO_OVERLAP_CONSTRAINT
from app.services.availability import (
    DateOutOfRangeError,
    InvalidSlotError,
    SlotTakenError,
    find_slot,
)

# Tope de citas que devuelve "Mis citas": evita respuestas sin límite.
MAX_RESULTS = 50

# Citas "por venir" (confirmadas y sin terminar) que puede tener a la vez cada cliente.
MAX_UPCOMING_PER_CLIENT = 3
# Hasta cuánto antes del inicio puede cancelar el cliente. Exactamente 2 h todavía se permite.
CANCELLATION_CUTOFF = timedelta(hours=2)


class BookingLimitError(Exception):
    """El cliente ya tiene el máximo de citas por venir."""


class CancellationClosedError(Exception):
    """Ya no se puede cancelar la cita (muy cerca del inicio, o ya empezó o terminó)."""


def _upcoming_filter(now: datetime) -> ColumnElement[bool]:
    """Qué es una cita "por venir": confirmada y que aún no ha terminado (una en curso cuenta)."""
    return (Booking.status == BookingStatus.CONFIRMED) & (Booking.ends_at > now)


def ensure_booking_quota(db: Session, client_id: int, *, now: datetime) -> None:
    """Lanza BookingLimitError si el cliente ya tiene MAX_UPCOMING_PER_CLIENT citas por venir.

    Bloquea la fila del usuario (FOR NO KEY UPDATE) antes de contar: dos reservas simultáneas
    del mismo cliente se turnan y la segunda ve la cita de la primera. Sin ese bloqueo, ambas
    contarían 2 y las dos pasarían a 4. Solo se serializan las reservas del mismo cliente.
    La cuenta va en una consulta aparte porque FOR UPDATE no se puede combinar con count().

    Orden de bloqueos (para evitar interbloqueos): primero la fila del usuario, luego las de
    citas. El bloqueo se libera con el commit o rollback de `save_booking`; entre medias nada
    confirma. Si lanza BookingLimitError se hace rollback aquí mismo para soltarlo ya.

    Supone el aislamiento por defecto de PostgreSQL (READ COMMITTED): cada consulta ve lo
    confirmado hasta ese momento, así la cuenta incluye la cita que la otra reserva acaba de
    confirmar. Con REPEATABLE READ la cuenta usaría una foto antigua y no bastaría.
    """
    db.execute(select(User.id).where(User.id == client_id).with_for_update(key_share=True))
    upcoming = db.scalar(
        select(func.count())
        .select_from(Booking)
        .where(Booking.client_id == client_id, _upcoming_filter(now))
    )
    if upcoming is not None and upcoming >= MAX_UPCOMING_PER_CLIENT:
        db.rollback()  # suelta el bloqueo de la fila del usuario antes de responder
        raise BookingLimitError(
            f"Ya tienes {MAX_UPCOMING_PER_CLIENT} citas por venir, el máximo por persona. "
            "Para apartar otra, cancela una de ellas."
        )


def create_booking(
    db: Session, client: User, service: Service, starts_at: datetime, *, now: datetime
) -> Booking:
    """Reserva `service` para `client` a la hora `starts_at` (UTC).

    Lanza BookingLimitError, DateOutOfRangeError, InvalidSlotError o SlotTakenError (ver
    `find_slot`). El tope se comprueba primero: si ya no puede reservar más, ese es el motivo
    que debe ver, no que la hora sea inválida u ocupada.
    """
    # IMPORTANTE: entre ensure_booking_quota y save_booking nada puede hacer commit ni rollback:
    # el bloqueo de la fila del usuario debe durar hasta que la cita nueva esté insertada.
    ensure_booking_quota(db, client.id, now=now)
    try:
        slot = find_slot(db, timedelta(minutes=service.duration_minutes), starts_at, now=now)
    except (DateOutOfRangeError, InvalidSlotError, SlotTakenError):
        db.rollback()  # no se va a insertar nada: se suelta el bloqueo
        raise
    # La hora de fin sale del hueco (inicio + duración del servicio), no de la petición.
    booking = Booking(
        client_id=client.id,
        service_id=service.id,
        starts_at=slot.start,
        ends_at=slot.end,
        # Se copia el precio de hoy: si el servicio cambia de precio, esta cita conserva el suyo.
        price=service.price,
    )
    return save_booking(db, booking)


def save_booking(db: Session, booking: Booking) -> Booking:
    db.add(booking)
    _commit_or_slot_taken(db)
    db.refresh(booking)  # created_at lo pone la base de datos
    return booking


def _commit_or_slot_taken(db: Session) -> None:
    """Confirma la transacción; si el hueco lo ganó otra, hace rollback y lanza SlotTakenError.

    La comprobación de find_slot no basta: dos peticiones a la vez pueden ver el hueco libre.
    La restricción de exclusión de la base de datos decide, y aquí se traduce su fallo. Hay dos
    formas de perder la carrera:
    - La segunda espera a que la primera termine y entonces falla (ExclusionViolation).
    - Postgres inserta la fila y comprueba la exclusión después, así que dos transacciones que
      toman los mismos huecos en orden contrario pueden esperarse una a otra: Postgres aborta
      una (DeadlockDetected). No se reintenta: la otra transacción casi seguro tomó el hueco.
    """
    try:
        db.commit()
    except (IntegrityError, OperationalError) as exc:
        db.rollback()
        # Solo estos dos errores son un "hueco ocupado"; una FK o un CHECK roto, o una conexión
        # caída, es un fallo nuestro y debe seguir siendo un 500, no disfrazarse de 409.
        orig = exc.orig
        if (
            isinstance(orig, psycopg.errors.ExclusionViolation)
            and orig.diag.constraint_name == NO_OVERLAP_CONSTRAINT
        ) or isinstance(orig, psycopg.errors.DeadlockDetected):
            raise SlotTakenError("Esa hora ya está reservada. Elige otra.") from exc
        raise


def list_client_bookings(
    db: Session, client: User, *, scope: BookingScope, now: datetime, limit: int = MAX_RESULTS
) -> list[Booking]:
    """Citas de `client`, siempre solo las suyas, en `scope` ("upcoming" o "past").

    - upcoming: confirmadas que aún no han terminado (una en curso sigue siendo próxima),
      de la más cercana a la más lejana.
    - past: las que ya terminaron y todas las canceladas (aunque sean futuras: una cancelada
      no es una cita por venir), de la más reciente a la más antigua.
    """
    query = (
        select(Booking)
        .options(joinedload(Booking.service))  # el nombre del servicio, sin una consulta por cita
        .where(Booking.client_id == client.id)
    )
    if scope == BookingScope.UPCOMING:
        query = query.where(_upcoming_filter(now)).order_by(
            Booking.starts_at.asc(), Booking.id.asc()
        )
    else:
        query = query.where(
            (Booking.ends_at <= now) | (Booking.status == BookingStatus.CANCELLED)
        ).order_by(Booking.starts_at.desc(), Booking.id.desc())
    return list(db.scalars(query.limit(limit)))


def get_client_booking(db: Session, booking_id: int, *, owner_id: int) -> Booking | None:
    """La cita `booking_id` si es de `owner_id`; None si no existe o es de otra persona.

    Sin bloqueo: solo para leer. Quien modifica la cita la lee de nuevo con bloqueo."""
    return db.scalar(select(Booking).where(Booking.id == booking_id, Booking.client_id == owner_id))


def cancel_booking(
    db: Session,
    booking_id: int,
    *,
    now: datetime,
    owner_id: int,
    cutoff: timedelta = CANCELLATION_CUTOFF,
) -> Booking | None:
    """Cancela la cita `booking_id` de `owner_id`; None si no existe o es de otra persona.

    Es idempotente: si ya estaba cancelada se devuelve tal cual, sin tocar `cancelled_at`. Se
    comprueba antes que el plazo para que repetir la petición nunca dé error.
    Lanza CancellationClosedError si faltan menos de `cutoff` para el inicio o ya empezó.
    """
    return _cancel(db, booking_id, now=now, owner_id=owner_id, cutoff=cutoff)


def _cancel(
    db: Session, booking_id: int, *, now: datetime, owner_id: int | None, cutoff: timedelta
) -> Booking | None:
    """Lógica común. `owner_id=None` (sin filtro de dueño) es solo para un futuro uso del
    administrador: hoy nada lo llama y la función pública exige siempre un dueño."""
    query = (
        select(Booking)
        .options(joinedload(Booking.service, innerjoin=True))
        .where(Booking.id == booking_id)
        # Bloquea la cita (no el servicio del join): dos cancelaciones a la vez se turnan.
        .with_for_update(of=Booking)
    )
    if owner_id is not None:
        query = query.where(Booking.client_id == owner_id)
    booking = db.scalars(query).unique().one_or_none()
    if booking is None:
        return None
    if booking.status == BookingStatus.CANCELLED:
        # commit y no rollback: no hay nada que guardar, pero el rollback caducaría `booking`
        # (y su servicio, lazy="raise") y la respuesta no se podría construir. El commit suelta
        # el bloqueo y deja los datos cargados (la sesión usa expire_on_commit=False).
        db.commit()
        return booking
    if booking.starts_at <= now:
        db.rollback()
        raise CancellationClosedError("Esta cita ya empezó o terminó; no se puede cancelar.")
    if booking.starts_at - now < cutoff:
        db.rollback()
        raise CancellationClosedError(
            "Ya no puedes cancelar esta cita: faltan menos de 2 horas para que empiece."
        )
    booking.status = BookingStatus.CANCELLED
    booking.cancelled_at = now
    db.commit()
    # Solo se releen las columnas que cambiaron: un refresh completo dejaría sin cargar `service`
    # (lazy="raise") y el esquema de respuesta fallaría al leerlo.
    db.refresh(booking, ["status", "cancelled_at"])
    return booking
