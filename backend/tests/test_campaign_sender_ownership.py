"""Tenant boundaries across campaign preflight and dispatch, without network or Outlook."""
import asyncio
from types import SimpleNamespace
from unittest.mock import Mock

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker


def test_campaign_sender_ownership(tmp_path, monkeypatch):
    from app import database
    from app.models.auth_models import ConnectedEmailAccount, User
    from app.routes import bridge
    from app.services import send_engine

    engine = create_engine("sqlite:///" + str(tmp_path / "sender-ownership.db"))
    factory = sessionmaker(bind=engine)
    User.__table__.create(engine)
    ConnectedEmailAccount.__table__.create(engine)
    monkeypatch.setattr(database, "SessionLocal", factory)
    monkeypatch.setattr(bridge, "MOCK_OAUTH", False)
    deliver = Mock(return_value=(True, None))
    monkeypatch.setattr(send_engine, "_send_via_local_outlook_com", deliver)

    with factory.begin() as db:
        db.add_all([
            User(id=1, email="owner@example.invalid", first_name="One", last_name="Test", default_sender_id=2),
            User(id=2, email="other@example.invalid", first_name="Two", last_name="Test"),
            ConnectedEmailAccount(account_id=1, user_id=1, provider="outlook", status="connected",
                                  email_address="owner@example.invalid", access_token="local_outlook_com"),
            ConnectedEmailAccount(account_id=2, user_id=2, provider="outlook", status="connected",
                                  email_address="other@example.invalid", access_token="local_outlook_com"),
        ])

    payload = {"from_email": "other@example.invalid", "to_email": "recipient@example.invalid"}
    for foreign_selection in (2, None):
        assert not send_engine._check_account_health(foreign_selection, 1)[0]
        success, _, reason = asyncio.run(send_engine._send_email_via_provider(foreign_selection, 1, payload))
        assert not success and reason == "auth_error"
    deliver.assert_not_called()
    assert send_engine._check_account_health(1, 1)[0]
    assert asyncio.run(send_engine._send_email_via_provider(1, 1, payload))[0]
    deliver.assert_called_once_with({**payload, "from_email": "owner@example.invalid"})
    engine.dispose()


def test_local_outlook_requires_matching_mailbox(monkeypatch):
    import sys
    from app.services import send_engine

    accounts = SimpleNamespace(Count=1, Item=lambda i: SimpleNamespace(SmtpAddress="other@example.invalid"))
    outlook = Mock()
    outlook.GetNamespace.return_value.Accounts = accounts
    client = SimpleNamespace(Dispatch=lambda _: outlook)
    monkeypatch.setitem(sys.modules, "pythoncom", SimpleNamespace(CoInitialize=lambda: None, CoUninitialize=lambda: None))
    monkeypatch.setitem(sys.modules, "win32com", SimpleNamespace(client=client))
    monkeypatch.setitem(sys.modules, "win32com.client", client)
    success, _ = send_engine._send_via_local_outlook_com(
        {"from_email": "owner@example.invalid", "to_email": "recipient@example.invalid"})
    assert not success
    outlook.CreateItem.assert_not_called()
