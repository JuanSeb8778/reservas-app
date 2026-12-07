"""Esquemas de la disponibilidad (horarios libres de un servicio en un día)."""

from datetime import date

from pydantic import AwareDatetime, BaseModel


class Slot(BaseModel):
    """Un hueco libre. Las horas van en UTC ("2026-11-12T14:00:00Z"): el frontend las muestra
    en la zona del negocio (`timezone`) y `starts_at` es lo que se enviará para reservar."""

    starts_at: AwareDatetime
    ends_at: AwareDatetime


class AvailabilityRead(BaseModel):
    date: date
    timezone: str
    service_id: int
    slots: list[Slot]
