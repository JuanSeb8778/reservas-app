"""Esquemas de las reservas."""

from datetime import UTC, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import AfterValidator, AwareDatetime, BaseModel, ConfigDict, Field

from app.models.enums import BookingScope, BookingStatus


# AwareDatetime rechaza fechas sin zona horaria (422): "10:00" sin zona es ambiguo. Se acepta
# cualquier desfase ("-05:00") y se normaliza a UTC, que es como se comparan y se guardan.
def _to_utc(value: datetime) -> datetime:
    try:
        return value.astimezone(UTC)
    except OverflowError:
        # Con desfases extremos ("9999-12-31T23:59:59-12:00") el año se sale de rango. Pydantic
        # solo convierte ValueError en 422; un OverflowError acabaría en un 500.
        raise ValueError("Fecha fuera de rango") from None


UtcDatetime = Annotated[AwareDatetime, AfterValidator(_to_utc)]


__all__ = [
    "BookingCreate",
    "BookingRead",
    "BookingReschedule",
    "BookingScope",
    "BookingServiceRead",
    "MyBookingRead",
]


class BookingCreate(BaseModel):
    """Lo que envía el cliente: qué servicio y a qué hora empieza. La hora de fin la calcula
    el servidor con la duración del servicio; el cliente nunca la decide."""

    # extra="forbid": un campo desconocido (p. ej. client_id o ends_at) es un error, no se
    # ignora en silencio.
    model_config = ConfigDict(extra="forbid")

    # Mismo tope que el id de servicio en las rutas: una columna INTEGER no admite más.
    service_id: Annotated[int, Field(ge=1, le=2_147_483_647)]
    starts_at: UtcDatetime


class BookingReschedule(BaseModel):
    """Lo que envía el cliente al reprogramar: la nueva hora de inicio. La de fin la calcula el
    servidor con la duración que ya tenía la cita."""

    model_config = ConfigDict(extra="forbid")

    starts_at: UtcDatetime


class BookingRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    service_id: int
    # En UTC pase lo que pase con la zona de la conexión, igual que los huecos de disponibilidad.
    starts_at: UtcDatetime
    ends_at: UtcDatetime
    status: BookingStatus
    # Se envía como texto ("25000.00"), igual que el precio del servicio.
    price: Decimal
    created_at: UtcDatetime
    cancelled_at: UtcDatetime | None


class BookingServiceRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class MyBookingRead(BaseModel):
    """Una cita en "Mis citas". Sin client_id (siempre es la del usuario de la sesión) y con el
    nombre del servicio para no obligar al frontend a pedir el catálogo."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    starts_at: UtcDatetime
    ends_at: UtcDatetime
    status: BookingStatus
    price: Decimal
    created_at: UtcDatetime
    cancelled_at: UtcDatetime | None
    service: BookingServiceRead
