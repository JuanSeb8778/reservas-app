"""Horarios libres para reservar un servicio en un día.

Dos partes:
- `compute_slots`: el cálculo puro (sin base de datos). Recibe el horario del día, la duración
  y los intervalos ya ocupados, y devuelve los huecos. Es fácil de probar, incluidos los
  cambios de hora.
- `get_day_availability`: lee de la base de datos lo que necesita el cálculo y lo llama.

Todos los instantes que entran y salen son `datetime` con zona (aware) en UTC; el horario del
negocio, en cambio, son horas locales (`time` sin zona) en la zona del negocio.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import NamedTuple
from zoneinfo import ZoneInfo

from sqlalchemy import func, literal_column, select
from sqlalchemy.orm import Session

from app.models import Booking, BusinessHours
from app.services.business_settings import get_business_settings

# Cada cuánto puede empezar una cita, contando desde la apertura de cada tramo (9:00, 9:15…).
# Con un paso igual a la duración del servicio, uno de 45 min solo podría empezar a las 9:00,
# 9:45, 10:30… y se perderían huecos. Si un día hace falta, puede pasar a business_settings.
SLOT_STEP = timedelta(minutes=15)

# Hasta cuántos días por delante (contando desde hoy en la zona del negocio) se puede consultar.
MAX_DAYS_AHEAD = 60


class Interval(NamedTuple):
    """Intervalo semiabierto [start, end): una cita de 9:00 a 9:30 y otra de 9:30 a 10:00 no
    chocan. Es la misma regla que `tstzrange` de PostgreSQL por defecto."""

    start: datetime
    end: datetime


class DateOutOfRangeError(Exception):
    """La fecha pedida ya pasó o está demasiado lejos. El mensaje es para el usuario."""


class InvalidSlotError(Exception):
    """La hora pedida no es un inicio válido para ese servicio. El mensaje es para el usuario."""


class SlotTakenError(Exception):
    """Otra cita confirmada ya ocupa ese hueco. El mensaje es para el usuario."""


@dataclass(frozen=True)
class DayAvailability:
    timezone: str
    slots: list[Interval]


def compute_slots(
    *,
    day: date,
    tz: ZoneInfo,
    ranges: Sequence[tuple[time, time]],
    duration: timedelta,
    busy: Sequence[Interval],
    now: datetime,
    step: timedelta = SLOT_STEP,
) -> list[Interval]:
    """Huecos libres de `day` (fecha local del negocio), ordenados y en UTC.

    Un inicio es válido si:
    - el servicio cabe entero dentro del mismo tramo (no cruza la pausa de un turno partido),
    - no se solapa con ningún intervalo de `busy`,
    - es posterior a `now` (no se ofrecen horas que ya pasaron).
    """
    slots: list[Interval] = []
    for opens_at, closes_at in sorted(ranges):
        close = _closing_instant(day, closes_at, tz)
        # Se avanza en hora de pared (9:00, 9:15…), que es lo que ve el cliente.
        wall = datetime.combine(day, opens_at)
        last = datetime.combine(day, closes_at)
        while wall < last:
            start = _existing_instant(wall, tz)
            if start is not None:
                # El fin se calcula en UTC: la cita dura lo que dura aunque cambie la hora.
                end = start + duration
                if end <= close and start > now and not _overlaps(start, end, busy):
                    slots.append(Interval(start, end))
            wall += step
    return sorted(set(slots))


def get_day_availability(
    db: Session,
    duration: timedelta,
    day: date,
    *,
    now: datetime,
    ignore_booking_id: int | None = None,
) -> DayAvailability:
    """Horarios libres para una cita de `duration` el día `day` (fecha local del negocio).

    `ignore_booking_id` no cuenta esa cita como ocupada (para reprogramarla sobre sí misma)."""
    settings = get_business_settings(db)
    tz = ZoneInfo(settings.timezone)
    _check_day_in_range(day, now, tz)
    busy = _confirmed_busy(db, day, ignore_booking_id=ignore_booking_id)
    slots = _day_slots(db, duration, day, tz, now=now, busy=busy)
    return DayAvailability(timezone=settings.timezone, slots=slots)


def find_slot(
    db: Session,
    duration: timedelta,
    starts_at: datetime,
    *,
    now: datetime,
    ignore_booking_id: int | None = None,
) -> Interval:
    """El hueco de `duration` que empieza exactamente en `starts_at` (UTC), para reservarlo.

    - InvalidSlotError: no es un inicio válido (fuera de la cuadrícula de 15 min, de horario,
      una hora que no existe por el cambio de hora, o que ya pasó).
    - SlotTakenError: sí es válido, pero ya hay una cita confirmada ahí.

    Se hace en dos pasadas (primero sin citas, luego con ellas) para que un hueco ya reservado
    dé 409 (conflicto) y no 422 (petición inválida): son errores distintos para el cliente.
    Esto es solo un aviso temprano; quien garantiza que no haya dos citas solapadas es la
    restricción de exclusión de la base de datos (ver `_commit_or_slot_taken`).
    """
    tz = ZoneInfo(get_business_settings(db).timezone)
    try:
        # La fecha que cuenta es la local del negocio: un hueco a las 23:30 en Bogotá ya es
        # el día siguiente en UTC.
        day = starts_at.astimezone(tz).date()
    except OverflowError:  # año 1 o 9999: no cabe al convertir de zona
        # El mensaje depende de hacia dónde se sale: antes de hoy o demasiado lejos.
        raise DateOutOfRangeError(_PAST_MESSAGE if starts_at < now else _TOO_FAR_MESSAGE) from None
    _check_day_in_range(day, now, tz)

    candidates = _day_slots(db, duration, day, tz, now=now, busy=[])
    slot = next((s for s in candidates if s.start == starts_at), None)
    if slot is None:
        raise InvalidSlotError("Esa hora no está disponible. Elige otra.")
    busy = _confirmed_busy(db, day, ignore_booking_id=ignore_booking_id)
    if _overlaps(slot.start, slot.end, busy):
        raise SlotTakenError("Esa hora ya está reservada. Elige otra.")
    return slot


_PAST_MESSAGE = "Esa fecha ya pasó. Elige hoy o un día posterior."
_TOO_FAR_MESSAGE = f"Solo se puede reservar con hasta {MAX_DAYS_AHEAD} días de antelación."


def _check_day_in_range(day: date, now: datetime, tz: ZoneInfo) -> None:
    today = now.astimezone(tz).date()
    if day < today:
        raise DateOutOfRangeError(_PAST_MESSAGE)
    if day > today + timedelta(days=MAX_DAYS_AHEAD):
        raise DateOutOfRangeError(_TOO_FAR_MESSAGE)


def _day_slots(
    db: Session,
    duration: timedelta,
    day: date,
    tz: ZoneInfo,
    *,
    now: datetime,
    busy: Sequence[Interval],
) -> list[Interval]:
    hours = db.execute(
        select(BusinessHours.opens_at, BusinessHours.closes_at).where(
            BusinessHours.weekday == day.weekday()
        )
    ).all()
    return compute_slots(
        day=day,
        tz=tz,
        ranges=[(row.opens_at, row.closes_at) for row in hours],
        duration=duration,
        busy=busy,
        now=now,
    )


def _confirmed_busy(
    db: Session, day: date, *, ignore_booking_id: int | None = None
) -> list[Interval]:
    """Citas confirmadas que pueden tocar `day` (fecha local del negocio).

    `ignore_booking_id` excluye esa cita (la que se está moviendo no choca consigo misma).

    La ventana es el día en UTC con un día de margen por cada lado: así no hace falta calcular
    la medianoche local (que en algunos cambios de hora ni existe) y `compute_slots` descarta
    luego lo que no se solapa de verdad.
    """
    midnight = datetime.combine(day, time(), tzinfo=UTC)
    low, high = midnight - timedelta(days=1), midnight + timedelta(days=2)
    query = select(Booking.starts_at, Booking.ends_at).where(
        # El estado va como literal SQL y no como parámetro: el índice de la restricción
        # es parcial (WHERE status = 'confirmed') y Postgres solo lo usa si ve ese valor
        # en la consulta; con un parámetro, un plan genérico preparado no podría.
        Booking.status == literal_column("'confirmed'"),
        func.tstzrange(Booking.starts_at, Booking.ends_at).op("&&")(func.tstzrange(low, high)),
    )
    if ignore_booking_id is not None:
        query = query.where(Booking.id != ignore_booking_id)
    rows = db.execute(query).all()
    return [Interval(row.starts_at, row.ends_at) for row in rows]


def _overlaps(start: datetime, end: datetime, busy: Sequence[Interval]) -> bool:
    return any(start < other.end and other.start < end for other in busy)


def _existing_instant(wall: datetime, tz: ZoneInfo) -> datetime | None:
    """La hora local `wall` como instante UTC, o None si ese día no existe.

    - Hora inexistente (al adelantar el reloj, en Nueva York el 8 de marzo de 2026 se salta de
      2:00 a 3:00): ida y vuelta a UTC no devuelve la misma hora de pared → se descarta.
    - Hora repetida (al atrasar el reloj, la 1:30 ocurre dos veces): se usa la primera
      (fold=0, el valor por defecto). Como se avanza en hora de pared, sale una sola vez.
    """
    local = wall.replace(tzinfo=tz)
    instant = local.astimezone(UTC)
    if instant.astimezone(tz).replace(tzinfo=None) != wall:
        return None
    return instant


def _closing_instant(day: date, t: time, tz: ZoneInfo) -> datetime:
    """La hora local de cierre como instante UTC.

    - Hora repetida (al atrasar el reloj): la primera vez, para no alargar el tramo.
    - Hora inexistente (al adelantar el reloj; p. ej. cerrar a las 2:30 el día que se salta de
      2:00 a 3:00): el tramo cierra en el salto, el primer instante cuya hora de pared ya es
      igual o posterior al cierre.
    """
    wall = datetime.combine(day, t)
    first, second = sorted(wall.replace(tzinfo=tz, fold=fold).astimezone(UTC) for fold in (0, 1))
    if _existing_instant(wall, tz) is not None:
        return first
    # El salto está entre las dos interpretaciones: antes de él la hora de pared es menor que
    # el cierre y después es mayor. Se busca por bisección, al segundo.
    while second - first > timedelta(seconds=1):
        middle = first + (second - first) / 2
        if middle.astimezone(tz).replace(tzinfo=None) >= wall:
            second = middle
        else:
            first = middle
    return second.replace(microsecond=0)
