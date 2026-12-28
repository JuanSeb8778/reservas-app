"""Reservas de citas.

Solo los clientes reservan (un administrador gestiona el negocio, no reserva). La cita queda
siempre a nombre del usuario de la sesión: el cliente nunca envía su propio id.
"""

import datetime as dt
from typing import Annotated

from fastapi import APIRouter, HTTPException, Path, Query, status

from app.api.deps import ClientUser, DbSession, Now
from app.api.errors import CodedError, CodedHTTPException, ErrorCode
from app.api.routes.availability import to_availability_read
from app.api.routes.services import NOT_FOUND
from app.schemas.availability import AvailabilityRead
from app.schemas.booking import (
    BookingCreate,
    BookingRead,
    BookingReschedule,
    BookingScope,
    MyBookingRead,
)
from app.services.availability import (
    DateOutOfRangeError,
    InvalidSlotError,
    SlotTakenError,
    get_day_availability,
)
from app.services.bookings import (
    BookingLimitError,
    CancellationClosedError,
    RescheduleClosedError,
    cancel_booking,
    create_booking,
    get_client_booking,
    list_client_bookings,
    reschedule_booking,
)
from app.services.catalog import get_service

router = APIRouter(prefix="/bookings", tags=["bookings"])

# Misma respuesta para una cita que no existe y para la de otra persona: así no se puede
# averiguar qué ids existen.
BOOKING_NOT_FOUND = "La cita no existe"


# Va antes de cualquier ruta futura con parámetro (/{booking_id}): FastAPI resuelve en orden y
# "/me" se tomaría por un id.
@router.get(
    "/me",
    responses={
        status.HTTP_401_UNAUTHORIZED: {"description": "No autenticado o token inválido"},
        status.HTTP_403_FORBIDDEN: {"description": "Solo para clientes"},
        status.HTTP_422_UNPROCESSABLE_CONTENT: {"description": "Scope inválido"},
    },
)
def list_mine(
    db: DbSession,
    now: Now,
    client: ClientUser,
    scope: Annotated[BookingScope, Query()] = BookingScope.UPCOMING,
) -> list[MyBookingRead]:
    bookings = list_client_bookings(db, client, scope=scope, now=now)
    return [MyBookingRead.model_validate(booking) for booking in bookings]


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={
        status.HTTP_401_UNAUTHORIZED: {"description": "No autenticado o token inválido"},
        status.HTTP_403_FORBIDDEN: {"description": "Solo para clientes"},
        status.HTTP_404_NOT_FOUND: {"description": NOT_FOUND},
        status.HTTP_409_CONFLICT: {
            "model": CodedError,
            "description": "Esa hora ya está reservada (code slot_taken) o el cliente ya tiene "
            "el máximo de citas por venir (code booking_limit_reached)",
        },
        status.HTTP_422_UNPROCESSABLE_CONTENT: {
            "description": "Datos inválidos, hora no disponible, o fecha pasada o demasiado lejana"
        },
    },
)
def create(data: BookingCreate, db: DbSession, now: Now, client: ClientUser) -> BookingRead:
    service = get_service(db, data.service_id)  # un servicio archivado no se puede reservar
    if service is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_FOUND)
    try:
        booking = create_booking(db, client, service, data.starts_at, now=now)
    except (DateOutOfRangeError, InvalidSlotError) as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from None
    except BookingLimitError as exc:
        raise CodedHTTPException(
            status.HTTP_409_CONFLICT, str(exc), ErrorCode.BOOKING_LIMIT_REACHED
        ) from None
    except SlotTakenError as exc:
        raise CodedHTTPException(status.HTTP_409_CONFLICT, str(exc), ErrorCode.SLOT_TAKEN) from None
    return BookingRead.model_validate(booking)


@router.post(
    "/{booking_id}/cancel",
    responses={
        status.HTTP_401_UNAUTHORIZED: {"description": "No autenticado o token inválido"},
        status.HTTP_403_FORBIDDEN: {"description": "Solo para clientes"},
        status.HTTP_404_NOT_FOUND: {"description": BOOKING_NOT_FOUND + " o no es del usuario"},
        status.HTTP_409_CONFLICT: {
            "model": CodedError,
            "description": "Faltan menos de 2 horas o la cita ya empezó (code cancellation_closed)",
        },
        status.HTTP_422_UNPROCESSABLE_CONTENT: {"description": "Id inválido"},
    },
)
def cancel(
    booking_id: Annotated[int, Path(ge=1, le=2_147_483_647)],
    db: DbSession,
    now: Now,
    client: ClientUser,
) -> MyBookingRead:
    """Cancela una cita propia. Cancelar una ya cancelada responde 200 sin cambiar nada."""
    try:
        booking = cancel_booking(db, booking_id, now=now, owner_id=client.id)
    except CancellationClosedError as exc:
        raise CodedHTTPException(
            status.HTTP_409_CONFLICT, str(exc), ErrorCode.CANCELLATION_CLOSED
        ) from None
    if booking is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, BOOKING_NOT_FOUND)
    return MyBookingRead.model_validate(booking)


@router.get(
    "/{booking_id}/availability",
    responses={
        status.HTTP_401_UNAUTHORIZED: {"description": "No autenticado o token inválido"},
        status.HTTP_403_FORBIDDEN: {"description": "Solo para clientes"},
        status.HTTP_404_NOT_FOUND: {"description": BOOKING_NOT_FOUND + " o no es del usuario"},
        status.HTTP_422_UNPROCESSABLE_CONTENT: {
            "description": "Id o fecha inválidos, o fecha pasada o demasiado lejana"
        },
    },
)
def read_availability(
    booking_id: Annotated[int, Path(ge=1, le=2_147_483_647)],
    db: DbSession,
    now: Now,
    client: ClientUser,
    # El parámetro se llama `date` en la URL; en Python, `day`, para no tapar el tipo `date`.
    day: Annotated[dt.date, Query(alias="date", description="Día local del negocio (AAAA-MM-DD)")],
) -> AvailabilityRead:
    """Huecos para mover una cita propia: la cita no cuenta como ocupada y se usa su duración.

    No comprueba el plazo ni el estado: eso lo decide `POST .../reschedule`.
    """
    booking = get_client_booking(db, booking_id, owner_id=client.id)
    if booking is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, BOOKING_NOT_FOUND)
    try:
        availability = get_day_availability(
            db,
            # La duración guardada en la cita, no la actual del servicio (que pudo cambiar).
            booking.ends_at - booking.starts_at,
            day,
            now=now,
            ignore_booking_id=booking.id,
        )
    except DateOutOfRangeError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from None
    return to_availability_read(day, booking.service_id, availability)


@router.post(
    "/{booking_id}/reschedule",
    responses={
        status.HTTP_401_UNAUTHORIZED: {"description": "No autenticado o token inválido"},
        status.HTTP_403_FORBIDDEN: {"description": "Solo para clientes"},
        status.HTTP_404_NOT_FOUND: {"description": BOOKING_NOT_FOUND + " o no es del usuario"},
        status.HTTP_409_CONFLICT: {
            "model": CodedError,
            "description": "Cancelada, ya empezó o faltan menos de 2 horas (code "
            "reschedule_closed), o la nueva hora ya está reservada (code slot_taken)",
        },
        status.HTTP_422_UNPROCESSABLE_CONTENT: {
            "description": "Datos inválidos, hora no disponible, o fecha pasada o demasiado lejana"
        },
    },
)
def reschedule(
    booking_id: Annotated[int, Path(ge=1, le=2_147_483_647)],
    data: BookingReschedule,
    db: DbSession,
    now: Now,
    client: ClientUser,
) -> MyBookingRead:
    """Mueve una cita propia a otra hora. Pedir la hora que ya tiene responde 200 sin cambios."""
    try:
        booking = reschedule_booking(db, booking_id, data.starts_at, now=now, owner_id=client.id)
    except (DateOutOfRangeError, InvalidSlotError) as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from None
    except RescheduleClosedError as exc:
        raise CodedHTTPException(
            status.HTTP_409_CONFLICT, str(exc), ErrorCode.RESCHEDULE_CLOSED
        ) from None
    except SlotTakenError as exc:
        raise CodedHTTPException(status.HTTP_409_CONFLICT, str(exc), ErrorCode.SLOT_TAKEN) from None
    if booking is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, BOOKING_NOT_FOUND)
    return MyBookingRead.model_validate(booking)
