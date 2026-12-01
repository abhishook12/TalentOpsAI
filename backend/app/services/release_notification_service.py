"""Publish one global notification for each backend version that starts successfully."""
import logging

from sqlalchemy import DDL, event, text
from sqlalchemy.exc import IntegrityError

from ..database import SessionLocal
from ..models.models import Notification, ReleaseAnnouncement

logger = logging.getLogger("talentops.release_notifications")


event.listen(
    ReleaseAnnouncement.__table__,
    "after_create",
    DDL("ALTER TABLE release_announcements ENABLE ROW LEVEL SECURITY").execute_if(dialect="postgresql"),
)


def ensure_release_notification_schema(engine) -> None:
    """Create the idempotency receipt before the application starts serving traffic."""
    with engine.begin() as connection:
        if connection.dialect.name == "postgresql":
            connection.execute(text("SELECT pg_advisory_xact_lock(1381420103)"))
        ReleaseAnnouncement.__table__.create(connection, checkfirst=True)


def publish_release_notification(version: str) -> bool:
    """Create the global release notice once, even when a process restarts or races another worker."""
    version = (version or "").strip()
    if not version or version == "unknown":
        logger.warning("Release notification skipped because the deployed version is unavailable.")
        return False

    with SessionLocal() as db:
        if db.get(ReleaseAnnouncement, version):
            return False

        notice = Notification(
            title="TalentOps update deployed",
            message=f"Version {version} is live. Refresh TalentOps to use the latest improvements.",
            type="update",
            user_id=None,
            read=False,
        )
        db.add(notice)
        db.flush()
        db.add(ReleaseAnnouncement(version=version, notification_id=notice.id))
        try:
            db.commit()
            logger.info("Published global notification for release %s.", version)
            return True
        except IntegrityError:
            db.rollback()
            return False
