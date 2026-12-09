"""add cancelled_at to bookings

Revision ID: a3b9c1d2e4f5
Revises: c97fff6c47af
Create Date: 2026-12-09 10:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a3b9c1d2e4f5"
down_revision: str | Sequence[str] | None = "c97fff6c47af"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("bookings", sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True))
    # Las canceladas que ya existen no tienen fecha real de cancelación: se usa la de creación
    # como aproximación, para que cumplan el CHECK que se añade justo después.
    op.execute("UPDATE bookings SET cancelled_at = created_at WHERE status = 'cancelled'")
    # Alembic no detecta CHECK nuevos: se añade a mano, igual que en price.
    op.create_check_constraint(
        op.f("ck_bookings_cancelled_at_matches_status"),
        "bookings",
        "(status = 'cancelled') = (cancelled_at IS NOT NULL)",
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(op.f("ck_bookings_cancelled_at_matches_status"), "bookings", type_="check")
    op.drop_column("bookings", "cancelled_at")
