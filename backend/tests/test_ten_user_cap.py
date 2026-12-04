import os
import sys
from pathlib import Path

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
os.environ.setdefault("DEV_AUTO_VERIFY", "true")
os.environ.setdefault("DEVELOPMENT_LOCKDOWN", "false")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-local-unit-tests-only")

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.models.auth_models import Role, Session as DBSession, TrustedDevice, User
from app.routes import admin_devices, auth
from app.services.auth_service import get_password_hash


def _build_test_client():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    app = FastAPI()
    app.include_router(auth.router, prefix="/auth")
    app.include_router(admin_devices.router, prefix="/admin/devices")

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    return TestClient(app), TestingSessionLocal


def _seed_ten_active_users(SessionLocal):
    db = SessionLocal()
    try:
        admin_role = Role(name="superadmin", description="Super Admin")
        user_role = Role(name="user", description="Standard User")
        db.add_all([admin_role, user_role])
        db.commit()
        db.refresh(admin_role)
        db.refresh(user_role)

        pw_hash = get_password_hash("StrongPass!123")
        admin = User(
            first_name="Admin",
            last_name="Master",
            email="abhishekjadon824@gmail.com",
            password_hash=pw_hash,
            status="Active",
            role_id=admin_role.id,
        )
        db.add(admin)
        for i in range(1, 10):
            db.add(
                User(
                    first_name=f"User{i}",
                    last_name="Test",
                    email=f"user{i}@example.com",
                    password_hash=pw_hash,
                    status="Active",
                    role_id=user_role.id,
                )
            )
        db.commit()
        return admin.id
    finally:
        db.close()


def test_ten_user_hard_cap_and_trusted_device_override(monkeypatch):
    monkeypatch.setattr(auth, "DEV_AUTO_VERIFY", True)
    monkeypatch.setattr(auth, "_async_log_login", lambda *args, **kwargs: None)
    monkeypatch.setattr(auth, "_async_log_audit", lambda *args, **kwargs: None)

    client, SessionLocal = _build_test_client()
    _seed_ten_active_users(SessionLocal)

    # 1. Existing user within the 10-user cap can log in normally
    r_existing = client.post(
        "/auth/login",
        json={"email": "user1@example.com", "password": "StrongPass!123"},
    )
    assert r_existing.status_code == 200, r_existing.text
    assert "access_token" in r_existing.cookies

    # 2. Admin can log in normally
    r_admin = client.post(
        "/auth/login",
        json={"email": "abhishekjadon824@gmail.com", "password": "StrongPass!123"},
    )
    assert r_admin.status_code == 200, r_admin.text
    admin_cookies = dict(r_admin.cookies)

    # 3. 11th user registers -> forced into Pending Verification even with DEV_AUTO_VERIFY=True
    r_reg = client.post(
        "/auth/register",
        json={
            "first_name": "Eleventh",
            "last_name": "User",
            "email": "user11@example.com",
            "password": "StrongPass!123",
        },
    )
    assert r_reg.status_code == 201, r_reg.text
    assert r_reg.json()["status"] == "Pending Verification"

    # 4. 11th user attempts to log in -> blocked with 202 pending_approval & Pending device created
    r_blocked = client.post(
        "/auth/login",
        json={"email": "user11@example.com", "password": "StrongPass!123"},
    )
    assert r_blocked.status_code == 202, r_blocked.text
    body = r_blocked.json()
    assert body["status"] == "pending_approval"
    assert body["reason"] == "site_user_cap_reached"
    assert "access_token" not in r_blocked.cookies
    user11_device_id = body["device_id"]
    user11_cookies = dict(r_blocked.cookies)
    assert "device_id" in user11_cookies

    # 5. Admin approves the 11th user's device via /admin/devices/{id}/status
    r_approve = client.put(
        f"/admin/devices/{user11_device_id}/status",
        json={"status": "Trusted"},
        cookies=admin_cookies,
    )
    assert r_approve.status_code == 200, r_approve.text

    # 6. Now 11th user can log in from that approved Trusted device
    r_allowed = client.post(
        "/auth/login",
        json={"email": "user11@example.com", "password": "StrongPass!123"},
        cookies=user11_cookies,
    )
    assert r_allowed.status_code == 200, r_allowed.text
    assert "access_token" in r_allowed.cookies


def test_terminate_all_non_admin_sessions_preserves_admin(monkeypatch):
    monkeypatch.setattr(auth, "DEV_AUTO_VERIFY", True)
    monkeypatch.setattr(auth, "_async_log_login", lambda *args, **kwargs: None)
    monkeypatch.setattr(auth, "_async_log_audit", lambda *args, **kwargs: None)

    client, SessionLocal = _build_test_client()
    _seed_ten_active_users(SessionLocal)

    # Admin logs in -> active admin session
    r_admin = client.post(
        "/auth/login",
        json={"email": "abhishekjadon824@gmail.com", "password": "StrongPass!123"},
    )
    assert r_admin.status_code == 200, r_admin.text
    admin_cookies = dict(r_admin.cookies)

    # Two regular users log in -> active non-admin sessions
    for idx in (1, 2):
        r_u = client.post(
            "/auth/login",
            json={"email": f"user{idx}@example.com", "password": "StrongPass!123"},
        )
        assert r_u.status_code == 200, r_u.text

    db = SessionLocal()
    try:
        assert db.query(DBSession).filter(DBSession.is_active == True).count() == 3
    finally:
        db.close()

    # Admin terminates all non-admin sessions
    r_term = client.delete("/admin/devices/sessions/all", cookies=admin_cookies)
    assert r_term.status_code == 200, r_term.text
    assert r_term.json()["terminated_count"] == 2

    # Only Admin's session remains active
    db = SessionLocal()
    try:
        active_sessions = db.query(DBSession).filter(DBSession.is_active == True).all()
        assert len(active_sessions) == 1
        admin_user = db.query(User).filter(User.email == "abhishekjadon824@gmail.com").first()
        assert active_sessions[0].user_id == admin_user.id
    finally:
        db.close()

