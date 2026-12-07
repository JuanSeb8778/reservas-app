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

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import BusinessHours, Service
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
    db: Session, service: Service, day: date, *, now: datetime
) -> DayAvailability:
    """Horarios libres de `service` el día `day` (fecha local del negocio)."""
    settings = get_business_settings(db)
    tz = ZoneInfo(settings.timezone)

    today = now.astimezone(tz).date()
    if day < today:
        raise DateOutOfRangeError("Esa fecha ya pasó. Elige hoy o un día posterior.")
    if day > today + timedelta(days=MAX_DAYS_AHEAD):
        raise DateOutOfRangeError(
            f"Solo se puede reservar con hasta {MAX_DAYS_AHEAD} días de antelación."
        )

    hours = db.execute(
        select(BusinessHours.opens_at, BusinessHours.closes_at).where(
            BusinessHours.weekday == day.weekday()
        )
    ).all()
    slots = compute_slots(
        day=day,
        tz=tz,
        ranges=[(row.opens_at, row.closes_at) for row in hours],
        duration=timedelta(minutes=service.duration_minutes),
        # Todavía no hay reservas: cuando exista el modelo Booking, aquí se pasarán las citas
        # confirmadas que se solapan con el día.
        busy=[],
        now=now,
    )
    return DayAvailability(timezone=settings.timezone, slots=slots)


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
