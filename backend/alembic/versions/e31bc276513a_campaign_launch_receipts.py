"""Add durable campaign launch receipts."""
from alembic import op
import sqlalchemy as sa

revision = "e31bc276513a"
down_revision = "44f8fdce07d3"
branch_labels = None
depends_on = None


def upgrade():
    if sa.inspect(op.get_bind()).has_table("campaign_launches"):
        return
    op.create_table("campaign_launches",
        sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("launch_key", sa.String(36), primary_key=True),
        sa.Column("campaign_id", sa.Integer, sa.ForeignKey("campaigns.campaign_id", ondelete="CASCADE"), nullable=False),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("payload", sa.Text),
        sa.Column("state", sa.String(20), nullable=False))
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE campaign_launches ENABLE ROW LEVEL SECURITY")
    op.create_index("ix_campaign_launches_campaign_id", "campaign_launches", ["campaign_id"])
    op.create_index("ix_campaign_launches_state", "campaign_launches", ["state"])


def downgrade():
    op.drop_table("campaign_launches")
