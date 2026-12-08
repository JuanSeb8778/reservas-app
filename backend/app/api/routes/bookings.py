"""Reservas de citas.

Solo los clientes reservan (un administrador gestiona el negocio, no reserva). La cita queda
siempre a nombre del usuario de la sesión: el cliente nunca envía su propio id.
"""

from fastapi import APIRouter, HTTPException, status

from app.api.deps import ClientUser, DbSession, Now
from app.api.routes.services import NOT_FOUND
from app.schemas.booking import BookingCreate, BookingRead
from app.services.availability import DateOutOfRangeError, InvalidSlotError, SlotTakenError
from app.services.bookings import create_booking
from app.services.catalog import get_service

router = APIRouter(prefix="/bookings", tags=["bookings"])


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={
        status.HTTP_401_UNAUTHORIZED: {"description": "No autenticado o token inválido"},
        status.HTTP_403_FORBIDDEN: {"description": "Solo para clientes"},
        status.HTTP_404_NOT_FOUND: {"description": NOT_FOUND},
        status.HTTP_409_CONFLICT: {"description": "Esa hora ya está reservada"},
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
    except SlotTakenError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from None
    return BookingRead.model_validate(booking)
