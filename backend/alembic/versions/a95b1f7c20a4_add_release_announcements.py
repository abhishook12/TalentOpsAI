"""Add deduplicated deployment announcement receipts."""
from alembic import op
import sqlalchemy as sa

revision = "a95b1f7c20a4"
down_revision = "e31bc276513a"
branch_labels = None
depends_on = None


def upgrade():
    if sa.inspect(op.get_bind()).has_table("release_announcements"):
        return
    op.create_table(
        "release_announcements",
        sa.Column("version", sa.String(64), primary_key=True),
        sa.Column("notification_id", sa.Integer, sa.ForeignKey("notifications.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE release_announcements ENABLE ROW LEVEL SECURITY")


def downgrade():
    op.drop_table("release_announcements")
