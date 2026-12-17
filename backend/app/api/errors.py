"""Códigos de error estables para que el frontend distinga casos que comparten estado HTTP.

Un 409 puede ser "hueco ocupado", "tope de citas", "ya no se puede cancelar" o "ya no se puede
reprogramar", y cada uno pide una reacción distinta en la interfaz. Se podría comparar el texto,
pero el texto es para personas y puede cambiar; el código es el contrato. `detail` sigue siendo
un texto.
"""

from enum import StrEnum

from fastapi import HTTPException
from pydantic import BaseModel


class ErrorCode(StrEnum):
    SLOT_TAKEN = "slot_taken"
    BOOKING_LIMIT_REACHED = "booking_limit_reached"
    CANCELLATION_CLOSED = "cancellation_closed"
    RESCHEDULE_CLOSED = "reschedule_closed"


class CodedHTTPException(HTTPException):
    """HTTPException con un código de error; el manejador de main.py lo añade a la respuesta."""

    def __init__(self, status_code: int, detail: str, code: ErrorCode) -> None:
        super().__init__(status_code=status_code, detail=detail)
        self.code = code


class CodedError(BaseModel):
    """Cuerpo de un error con código; solo sirve para documentarlo en OpenAPI."""

    detail: str
    code: ErrorCode
