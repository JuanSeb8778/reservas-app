"""Horarios libres para reservar.

Es público, como los servicios y el horario: se puede elegir servicio, día y hora antes de
iniciar sesión, y la sesión se pide al confirmar la reserva. No revela quién tiene cita.
"""

import datetime as dt
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status

from app.api.deps import DbSession, Now
from app.api.routes.services import NOT_FOUND
from app.schemas.availability import AvailabilityRead, Slot
from app.services.availability import DateOutOfRangeError, DayAvailability, get_day_availability
from app.services.catalog import get_service

router = APIRouter(prefix="/availability", tags=["availability"])


@router.get(
    "",
    responses={
        status.HTTP_404_NOT_FOUND: {"description": NOT_FOUND},
        status.HTTP_422_UNPROCESSABLE_CONTENT: {
            "description": "Parámetros inválidos, o fecha pasada o demasiado lejana"
        },
    },
)
def read_availability(
    db: DbSession,
    now: Now,
    # Mismo tope que ServiceId en services.py: un id mayor que INTEGER daría un 500.
    service_id: Annotated[int, Query(ge=1, le=2_147_483_647, description="Id del servicio")],
    # El parámetro se llama `date` en la URL; en Python, `day`, para no tapar el tipo `date`.
    day: Annotated[dt.date, Query(alias="date", description="Día local del negocio (AAAA-MM-DD)")],
) -> AvailabilityRead:
    service = get_service(db, service_id)  # un servicio archivado no se puede reservar
    if service is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_FOUND)
    try:
        availability = get_day_availability(
            db, timedelta(minutes=service.duration_minutes), day, now=now
        )
    except DateOutOfRangeError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from None
    return to_availability_read(day, service.id, availability)


def to_availability_read(
    day: dt.date, service_id: int, availability: DayAvailability
) -> AvailabilityRead:
    """Arma la respuesta; la comparte la ruta de un servicio y la de una cita existente."""
    return AvailabilityRead(
        date=day,
        timezone=availability.timezone,
        service_id=service_id,
        slots=[Slot(starts_at=s.start, ends_at=s.end) for s in availability.slots],
    )
