from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker


def test_release_notification_is_global_and_idempotent(tmp_path, monkeypatch):
    from app.models.models import Notification, ReleaseAnnouncement
    from app.services import release_notification_service as service

    engine = create_engine("sqlite:///" + str(tmp_path / "release-notifications.db"))
    factory = sessionmaker(bind=engine)
    Notification.__table__.create(engine)
    service.ensure_release_notification_schema(engine)
    monkeypatch.setattr(service, "SessionLocal", factory)

    assert service.publish_release_notification("2912e10") is True
    assert service.publish_release_notification("2912e10") is False

    with factory() as db:
        notices = db.query(Notification).all()
        receipts = db.query(ReleaseAnnouncement).all()
        assert len(notices) == len(receipts) == 1
        assert notices[0].user_id is None
        assert notices[0].type == "update"
        assert notices[0].read is False
        assert receipts[0].version == "2912e10"

    engine.dispose()


def test_unknown_release_does_not_create_notification(tmp_path, monkeypatch):
    from app.models.models import Notification
    from app.services import release_notification_service as service

    engine = create_engine("sqlite:///" + str(tmp_path / "unknown-release.db"))
    factory = sessionmaker(bind=engine)
    Notification.__table__.create(engine)
    monkeypatch.setattr(service, "SessionLocal", factory)

    assert service.publish_release_notification("unknown") is False
    with factory() as db:
        assert db.query(Notification).count() == 0

    engine.dispose()
