"""Modelo Booking: una cita que un cliente reserva para un servicio.

- `starts_at` y `ends_at` son instantes (timestamptz, en UTC). `ends_at` lo calcula el servidor
  a partir de la duración del servicio en el momento de reservar y se guarda: si el servicio
  cambia de duración después, las citas ya hechas no se mueven.
- Una cita no se borra: se cancela (status = 'cancelled') y deja de bloquear el hueco.
- Que dos citas confirmadas no se solapen lo garantiza la base de datos con una restricción
  de exclusión. Ver `NO_OVERLAP_CONSTRAINT`.
"""

from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Identity,
    Index,
    Numeric,
    func,
    literal_column,
    text,
)
from sqlalchemy.dialects.postgresql import ExcludeConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.enums import BookingStatus
from app.models.service import Service

# Nombre de la restricción de exclusión; el servicio de reservas lo usa para distinguir "hueco
# ocupado" de cualquier otro error de integridad.
NO_OVERLAP_CONSTRAINT = "ex_bookings_no_overlap"


class Booking(Base):
    __tablename__ = "bookings"
    __table_args__ = (
        # Estricto (>): un rango vacío no se solapa con nada y se colaría por la exclusión.
        CheckConstraint("ends_at > starts_at", name="ends_after_starts"),
        CheckConstraint("price >= 0", name="price_non_negative"),
        # Una cita está cancelada si y solo si tiene fecha de cancelación: el estado y la fecha
        # no pueden contradecirse.
        CheckConstraint(
            "(status = 'cancelled') = (cancelled_at IS NOT NULL)",
            name="cancelled_at_matches_status",
        ),
        # Dos citas confirmadas no pueden solaparse en el tiempo (&&), da igual el servicio ni
        # el cliente: el negocio atiende de una en una. Solo cuentan las confirmadas (where),
        # así una cita cancelada libera el hueco. tstzrange usa '[)' por defecto: 9:00–9:30 y
        # 9:30–10:00 no chocan (a diferencia de business_hours, que usa '[]' a propósito).
        ExcludeConstraint(
            (literal_column("tstzrange(starts_at, ends_at)"), "&&"),
            using="gist",
            where=text("status = 'confirmed'"),
            name=NO_OVERLAP_CONSTRAINT,
        ),
        # Para "Mis citas" (las de un cliente ordenadas por fecha); también cubre la FK.
        Index("ix_bookings_client_id_starts_at", "client_id", "starts_at"),
    )

    id: Mapped[int] = mapped_column(Identity(), primary_key=True)
    # RESTRICT: no se puede borrar un usuario ni un servicio que tengan citas (el historial
    # importa; los servicios se archivan, no se borran).
    client_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    service_id: Mapped[int] = mapped_column(
        ForeignKey("services.id", ondelete="RESTRICT"), index=True
    )
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Mismo modelado que User.role: VARCHAR + CHECK en vez de un ENUM nativo de Postgres.
    status: Mapped[BookingStatus] = mapped_column(
        Enum(
            BookingStatus,
            name="booking_status",
            native_enum=False,
            create_constraint=True,
            length=20,
            values_callable=lambda statuses: [status.value for status in statuses],
        ),
        default=BookingStatus.CONFIRMED,
        server_default=BookingStatus.CONFIRMED.value,
    )
    # Copia del precio del servicio al reservar (mismo tipo que Service.price): el precio que se
    # muestra en una cita antigua debe ser el que se pagó, no el de hoy.
    price: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Cuándo se canceló (NULL mientras esté confirmada); lo exige el CHECK de arriba.
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # lazy="raise": una carga perezosa accidental (N+1) falla en voz alta en vez de ser lenta en
    # silencio. Al listar se carga explícitamente con joinedload.
    service: Mapped[Service] = relationship(lazy="raise")
