"""add price to bookings

Revision ID: c97fff6c47af
Revises: f538abdffd47
Create Date: 2026-12-08 17:14:57.207628

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c97fff6c47af"
down_revision: str | Sequence[str] | None = "f538abdffd47"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    # Se añade nullable, se rellena con el precio actual del servicio y solo entonces pasa a NOT
    # NULL: así la migración funciona aunque ya haya citas (a mano; Alembic generaba la columna
    # directamente NOT NULL, que fallaría con filas existentes).
    op.add_column("bookings", sa.Column("price", sa.Numeric(precision=10, scale=2), nullable=True))
    op.execute("UPDATE bookings b SET price = s.price FROM services s WHERE s.id = b.service_id")
    op.alter_column("bookings", "price", nullable=False)
    # Alembic no detecta CHECK nuevos: se añade a mano, igual que en services.
    op.create_check_constraint(op.f("ck_bookings_price_non_negative"), "bookings", "price >= 0")


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(op.f("ck_bookings_price_non_negative"), "bookings", type_="check")
    op.drop_column("bookings", "price")
