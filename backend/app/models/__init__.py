"""Modelos de la base de datos.

Importa cada modelo nuevo en este archivo para que Alembic lo detecte al generar migraciones.
"""

from app.db.base import Base  # noqa: F401
from app.models.booking import Booking  # noqa: F401
from app.models.business_hours import BusinessHours  # noqa: F401
from app.models.business_settings import BusinessSettings  # noqa: F401
from app.models.enums import BookingScope, BookingStatus, UserRole  # noqa: F401
from app.models.service import Service  # noqa: F401
from app.models.user import User  # noqa: F401
