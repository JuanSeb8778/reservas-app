"""Reglas para crear, cancelar y reprogramar reservas."""

from datetime import datetime, timedelta

import psycopg
from sqlalchemy import ColumnElement, func, select, text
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
# Hasta cuánto antes del inicio puede cancelar o reprogramar el cliente. Exactamente 2 h todavía se
# permite.
CHANGE_CUTOFF = timedelta(hours=2)

# Clave del candado de Postgres que turna las escrituras de citas. El negocio atiende de una en
# una, así que serializarlas no cuesta nada. Se suelta solo al confirmar o deshacer. Con varios
# profesionales (tabla `staff`) pasaría a ser un candado por profesional.
BOOKING_WRITE_LOCK_KEY = 7_203_001


class BookingLimitError(Exception):
    """El cliente ya tiene el máximo de citas por venir."""


class CancellationClosedError(Exception):
    """Ya no se puede cancelar la cita (muy cerca del inicio, o ya empezó o terminó)."""


class RescheduleClosedError(Exception):
    """No se puede reprogramar la cita (cancelada, ya empezó o muy cerca del inicio)."""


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

    Antes de confirmar toma `BOOKING_WRITE_LOCK_KEY`: las escrituras que pueden chocar con la
    restricción de exclusión se turnan y así no hay interbloqueos entre ellas.

    La comprobación de find_slot no basta: dos peticiones a la vez pueden ver el hueco libre.
    La restricción de exclusión de la base de datos decide, y aquí se traduce su fallo. Hay dos
    formas de perder la carrera:
    - La segunda espera a que la primera termine y entonces falla (ExclusionViolation).
    - Postgres escribe la fila y comprueba la exclusión después: dos peticiones que escriben a
      la vez huecos que se solapan podrían esperarse mutuamente (DeadlockDetected). El candado
      lo evita; la traducción queda como red de seguridad para escritores que no lo tomen.
      No se reintenta: la otra petición casi seguro tomó el hueco.

    Orden de bloqueos (sin ciclos): crear tiene la fila del usuario y luego el candado;
    reprogramar, la fila de la cita y luego el candado; cancelar no toma el candado (su UPDATE
    deja de ser `confirmed`, no se comprueba la exclusión). Quien tiene el candado solo necesita
    KEY SHARE de usuario y servicio (compatible con lo anterior) y su propia fila de cita.
    """
    try:
        # no_autoflush: con autoflush activo, este SELECT escribiría antes el INSERT/UPDATE
        # pendiente y el candado llegaría tarde. (La sesión de la app lo tiene desactivado.)
        with db.no_autoflush:
            db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": BOOKING_WRITE_LOCK_KEY})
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
    cutoff: timedelta = CHANGE_CUTOFF,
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
    booking = _get_locked_booking(db, booking_id, owner_id=owner_id)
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


def _get_locked_booking(db: Session, booking_id: int, *, owner_id: int | None) -> Booking | None:
    """Lee la cita (con su servicio) bloqueando solo su fila hasta el commit o rollback.

    Cancelar y reprogramar la usan: dos operaciones sobre la misma cita se turnan y la segunda
    ve lo que dejó la primera. Debe ser la primera lectura de la cita en la sesión: si ya
    estuviera cargada, la consulta no actualizaría sus datos y se decidiría con valores viejos.
    """
    query = (
        select(Booking)
        .options(joinedload(Booking.service, innerjoin=True))
        .where(Booking.id == booking_id)
        # Bloquea la cita (no el servicio del join).
        .with_for_update(of=Booking)
    )
    if owner_id is not None:
        query = query.where(Booking.client_id == owner_id)
    return db.scalars(query).unique().one_or_none()


def reschedule_booking(
    db: Session,
    booking_id: int,
    starts_at: datetime,
    *,
    now: datetime,
    owner_id: int,
    cutoff: timedelta = CHANGE_CUTOFF,
) -> Booking | None:
    """Mueve la cita `booking_id` de `owner_id` a `starts_at` (UTC); None si no existe o es ajena.

    Es la misma fila: conserva id, precio, fecha de creación y servicio, y dura lo que duraba
    al reservar (no lo que dura hoy el servicio). Orden de las comprobaciones:
    cancelada → RescheduleClosedError; misma hora que ya tiene → se devuelve tal cual (antes
    del plazo y del hueco, para que repetir una petición cuya respuesta se perdió nunca falle);
    ya empezó o faltan menos de `cutoff` para la hora ACTUAL → RescheduleClosedError; y luego
    DateOutOfRangeError / InvalidSlotError / SlotTakenError como al reservar (ver `find_slot`).

    No bloquea al usuario ni comprueba el tope de citas: mover una cita no cambia cuántas por
    venir tiene el cliente.
    """
    booking = _get_locked_booking(db, booking_id, owner_id=owner_id)
    if booking is None:
        return None
    if booking.status == BookingStatus.CANCELLED:
        db.rollback()
        raise RescheduleClosedError("Esta cita está cancelada; no se puede reprogramar.")
    if booking.starts_at == starts_at:
        # commit y no rollback, por la misma razón que en `_cancel`: conserva `service` cargado.
        db.commit()
        return booking
    if booking.starts_at <= now:
        db.rollback()
        raise RescheduleClosedError("Esta cita ya empezó o terminó; no se puede reprogramar.")
    if booking.starts_at - now < cutoff:
        db.rollback()
        raise RescheduleClosedError(
            "Ya no puedes reprogramar esta cita: faltan menos de 2 horas para que empiece."
        )
    try:
        # Se busca antes de asignar: así, si falla, la cita sigue intacta. La cita no choca
        # consigo misma (ignore_booking_id): moverla 15 min es válido.
        slot = find_slot(
            db,
            booking.ends_at - booking.starts_at,
            starts_at,
            now=now,
            ignore_booking_id=booking.id,
        )
    except (DateOutOfRangeError, InvalidSlotError, SlotTakenError):
        db.rollback()
        raise
    booking.starts_at = slot.start
    booking.ends_at = slot.end
    # Sin refresh: ya tiene los valores nuevos, y uno completo dejaría `service` sin cargar
    # (lazy="raise"). Si otra reserva ganó el hueco justo ahora, lanza SlotTakenError.
    _commit_or_slot_taken(db)
    return booking
