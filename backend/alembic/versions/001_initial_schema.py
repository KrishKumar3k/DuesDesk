"""Initial schema with all 20 tables and RLS policies.

Revision ID: 001_initial_schema
Revises:
Create Date: 2026-11-28
"""

from pathlib import Path

from alembic import op
import sqlalchemy as sa

from app.db.models import Base

revision = "001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind)

    if bind.dialect.name == "postgresql":
        rls_path = Path(__file__).resolve().parents[2] / "app" / "db" / "rls.sql"
        if rls_path.exists():
            op.execute(sa.text(rls_path.read_text(encoding="utf-8")))


def downgrade() -> None:
    bind = op.get_bind()
    Base.metadata.drop_all(bind=bind)
