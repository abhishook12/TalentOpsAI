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
from app.models.auth_models import AuditLog, DevicePolicy, Role, TrustedDevice, User
from app.models.models import Notification
from app.routes import admin_devices, auth, notifications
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
    app.include_router(notifications.router)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    return TestClient(app), TestingSessionLocal


def _seed_users_and_policy(SessionLocal):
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
            auth_provider="local",
            status="Active",
            role_id=admin_role.id,
        )
        regular = User(
            first_name="Jane",
            last_name="Recruiter",
            email="jane.recruiter@example.com",
            company="Acme Staffing",
            password_hash=pw_hash,
            auth_provider="local",
            status="Active",
            role_id=user_role.id,
        )
        pending_user = User(
            first_name="Bob",
            last_name="Candidate",
            email="bob.visitor@example.com",
            company="Beta Corp",
            password_hash=pw_hash,
            auth_provider="local",
            status="Active",
            role_id=user_role.id,
        )
        policy = DevicePolicy(always_require_admin_approval=True, notify_admins_pending=True)
        db.add_all([admin, regular, pending_user, policy])
        db.commit()
        return admin.id, regular.id, pending_user.id
    finally:
        db.close()


def test_non_admin_cannot_access_pending_approvals_or_decide():
    client, SessionLocal = _build_test_client()
    admin_id, regular_id, _ = _seed_users_and_policy(SessionLocal)

    # First allow regular user's device directly so they can log in
    db = SessionLocal()
    try:
        policy = db.query(DevicePolicy).first()
        policy.always_require_admin_approval = False
        db.commit()
    finally:
        db.close()

    login_res = client.post(
        "/auth/login",
        json={"email": "jane.recruiter@example.com", "password": "StrongPass!123"},
        headers={"User-Agent": "Mozilla/5.0 Chrome/131.0 Windows"},
    )
    assert login_res.status_code == 200
    user_token = login_res.json()["token"]
    headers = {"Authorization": f"Bearer {user_token}"}

    assert client.get("/admin/devices/pending-approvals", headers=headers).status_code == 403
    assert client.post("/admin/devices/1/decision", json={"decision": "allow"}, headers=headers).status_code == 403


def test_login_triggers_admin_approval_and_allow_deny_flow():
    client, SessionLocal = _build_test_client()
    admin_id, _, _ = _seed_users_and_policy(SessionLocal)

    # 1. Admin logs in (auto-approved because primary admin)
    admin_login = client.post(
        "/auth/login",
        json={"email": "abhishekjadon824@gmail.com", "password": "StrongPass!123"},
        headers={"User-Agent": "Mozilla/5.0 Chrome/131.0 Windows"},
    )
    assert admin_login.status_code == 200
    admin_token = admin_login.json()["token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    # 2. Regular user tries to log in -> held as pending_approval
    user_login = client.post(
        "/auth/login",
        json={"email": "bob.visitor@example.com", "password": "StrongPass!123"},
        headers={"User-Agent": "Mozilla/5.0 Chrome/131.0 Windows"},
    )
    assert user_login.status_code == 202
    body = user_login.json()
    assert body["status"] == "pending_approval"
    device_id = body["device_id"]

    # 3. Admin sees the user's credentials & device info in pending-approvals
    pending_res = client.get("/admin/devices/pending-approvals", headers=admin_headers)
    assert pending_res.status_code == 200
    pending_data = pending_res.json()
    assert pending_data["count"] == 1
    item = pending_data["pending"][0]
    assert item["device_id"] == device_id
    assert item["user_email"] == "bob.visitor@example.com"
    assert item["full_name"] == "Bob Candidate"
    assert item["company"] == "Beta Corp"
    assert item["credential_verified"] is True
    assert item["auth_provider"] == "local"
    assert "Chrome" in item["device_name"]

    # 4. Admin-only notification was created (not global broadcast)
    db = SessionLocal()
    try:
        notifs = db.query(Notification).filter(Notification.title == "Login Approval Required").all()
        assert len(notifs) == 1
        assert notifs[0].user_id == admin_id
        assert "bob.visitor@example.com" in notifs[0].message
    finally:
        db.close()

    # 5. Admin clicks ALLOW
    allow_res = client.post(
        f"/admin/devices/{device_id}/decision",
        json={"decision": "allow"},
        headers=admin_headers,
    )
    assert allow_res.status_code == 200
    assert allow_res.json()["status"] == "Trusted"

    # Pending list is now empty
    assert client.get("/admin/devices/pending-approvals", headers=admin_headers).json()["count"] == 0

    # 6. Test DENY flow for another login attempt
    jane_login = client.post(
        "/auth/login",
        json={"email": "jane.recruiter@example.com", "password": "StrongPass!123"},
        headers={"User-Agent": "Mozilla/5.0 Firefox/130.0 Windows"},
    )
    assert jane_login.status_code == 202
    jane_device_id = jane_login.json()["device_id"]

    deny_res = client.post(
        f"/admin/devices/{jane_device_id}/decision",
        json={"decision": "deny"},
        headers=admin_headers,
    )
    assert deny_res.status_code == 200
    assert deny_res.json()["status"] == "Blocked"

    # Audit log recorded both decisions
    db = SessionLocal()
    try:
        actions = [
            a.action
            for a in db.query(AuditLog)
            .filter(AuditLog.action.like("admin_login_decision_%"))
            .all()
        ]
        assert "admin_login_decision_allow" in actions
        assert "admin_login_decision_deny" in actions
    finally:
        db.close()
