import asyncio, inspect
from uuid import uuid4
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from unittest.mock import AsyncMock
from fastapi import BackgroundTasks, HTTPException

def test_campaign_launch_replay_and_recovery(tmp_path, monkeypatch):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from app.database import Base
    from app.routes import campaigns as routes
    from app.services import send_engine
    from app.models.campaigns import Campaign, CampaignLaunch, CampaignRecruiter
    engine = create_engine("sqlite:///" + str(tmp_path / "queue.db"))
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)
    monkeypatch.setattr(routes, "SessionLocal", factory)
    monkeypatch.setattr(send_engine, "_check_account_health", lambda *args: (True, None))
    send = AsyncMock()
    monkeypatch.setattr(send_engine, "start_campaign", send)
    monkeypatch.setattr(routes, "_enrich_launch_companies", lambda ids: None)
    key = uuid4()
    payload = routes.LaunchCampaignRequest(launch_key=key, name="Test", from_email="sender@example.org",
        subject="Test", body="Hello", recipients=[{"email":"person@gmail.com","name":"Test Person"}], exclude_risky=False)

    def launch(request):
        with factory() as db:
            # Deliberately discard the post-response callback to simulate process loss.
            return asyncio.run(inspect.unwrap(routes.api_launch_campaign)(
                None, request, BackgroundTasks(), db, SimpleNamespace(id=1)))

    with ThreadPoolExecutor(max_workers=2) as pool:
        first, second = list(pool.map(launch, [payload, payload]))
    assert first["campaign_id"] == second["campaign_id"]
    with factory() as db:
        assert db.query(Campaign).count() == db.query(CampaignLaunch).count() == 1
        assert db.query(CampaignLaunch).one().payload and db.query(Campaign).one().status == "queued"
    import pytest
    with pytest.raises(HTTPException) as error:
        launch(payload.model_copy(update={"subject":"Different"}))
    assert error.value.status_code == 409
    asyncio.run(routes.recover_queued_launches())
    asyncio.run(routes.recover_queued_launches())
    send.assert_awaited_once_with(first["campaign_id"])
    with factory() as db:
        assert db.query(CampaignLaunch).one().payload is None
        assert db.query(CampaignLaunch).one().state == "prepared"
        assert db.query(CampaignRecruiter).count() == 1
    assert launch(payload)["campaign_id"] == first["campaign_id"]
    engine.dispose()

