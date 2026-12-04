from fastapi import APIRouter, Depends, HTTPException, status, Response, Request, BackgroundTasks, UploadFile, File
from typing import Optional, List, Dict, Any, Union
from sqlalchemy.orm import Session
from sqlalchemy import func
from datetime import datetime, timezone, timedelta
import secrets
import jwt
import time
import hashlib
from collections import defaultdict, deque

from ..database import get_db
from ..models.auth_models import User, Session as DBSession, Role, LoginHistory, PasswordResetToken, EmailVerificationToken, TrustedDevice
from ..services.auth_service import (
    get_password_hash,
    verify_password,
    create_access_token,
    create_refresh_token,
    get_current_user_from_request,
    require_role,
    invalidate_user_sessions_cache,
    ACCESS_TOKEN_EXPIRE_MINUTES,
)
from ..services.email_service import send_verification_email, send_password_reset_email
from ..services.image_service import process_avatar_bytes, process_avatar_data_uri_or_bytes
from pydantic import BaseModel, EmailStr
from ..config import JWT_SECRET, ADMIN_PASSWORD, APP_PASSWORD, IS_PRODUCTION, DEV_AUTO_VERIFY, PRIMARY_ADMIN_EMAIL, is_primary_admin
from ..models.models import ActionLog
from ..core.limiter import limiter

router = APIRouter()
ALGORITHM = "HS256"

# -------- Role Seeding Helper --------
def _ensure_default_roles(db: Session):
    """Create default roles if none exist. Idempotent."""
    if db.query(Role).count() > 0:
        return
    defaults = [
        ("superadmin", "Full platform access"),
        ("admin", "Administrative access"),
        ("manager", "Team management access"),
        ("recruiter", "Recruiter access"),
        ("user", "Standard user access"),
        ("readonly", "Read-only access"),
    ]
    for name, desc in defaults:
        db.add(Role(name=name, description=desc))
    db.commit()

_MAX_FAILS = 5
_LOCK_MINUTES = 10
_ip_failures = defaultdict(deque)

def _client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for") or request.headers.get("X-Forwarded-For")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"

def _check_rate_limit(db: Session = None, ip: str = "unknown"):
    """Fast in-memory rate limiting check. Zero database WAN round trips."""
    cutoff = time.time() - (_LOCK_MINUTES * 60)
    q = _ip_failures[ip]
    while q and q[0] < cutoff:
        q.popleft()
    if len(q) >= _MAX_FAILS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many failed sign-in attempts. Please try again in {_LOCK_MINUTES} minutes.",
        )

def _async_log_login(user_id: int | None, email: str, ip: str, browser: str | None, status: str, reason: str | None = None):
    """Write login history in background without blocking HTTP response."""
    from ..database import SessionLocal
    with SessionLocal() as s:
        try:
            h = LoginHistory(
                user_id=user_id,
                email=email,
                status=status,
                reason=reason,
                ip_address=ip,
                browser=browser
            )
            s.add(h)
            s.commit()
        except Exception:
            s.rollback()

def _async_log_audit(action: str, target_user_id: int | None, target_device_id: int | None, ip: str, device: str, reason: str, status: str):
    """Write audit log in background without blocking HTTP response."""
    from ..models.auth_models import AuditLog
    from ..database import SessionLocal
    with SessionLocal() as s:
        try:
            audit = AuditLog(
                action=action,
                target_user_id=target_user_id,
                target_device_id=target_device_id,
                ip_address=ip,
                device=device,
                reason=reason,
                status=status
            )
            s.add(audit)
            s.commit()
        except Exception:
            s.rollback()


def _log_admin_event(db: Session, request: Request, action_type: str, status_value: str, details: str | None = None):
    try:
        ip = _client_ip(request)
        db.add(ActionLog(
            user_email=None,
            session_id=None,
            action_type=action_type,
            details=details,
            status=status_value,
            ip_address=ip,
        ))
        db.commit()
    except Exception:
        db.rollback()

def _hash_token(token: str) -> str:
    """SHA-256 hash a token before storing in DB."""
    return hashlib.sha256(token.encode()).hexdigest()


# -------- New API Routes --------

class UserRegister(BaseModel):
    first_name: str
    last_name: str
    email: EmailStr
    company: str = None
    country: str = None
    password: str

class UserLogin(BaseModel):
    email: EmailStr
    password: str
    remember_me: bool = False

def _validate_password(password: str):
    """Validate password strength. Raises HTTPException(400) with details on failure."""
    issues = []
    if len(password) < 8:
        issues.append("at least 8 characters")
    if not any(c.isupper() for c in password):
        issues.append("at least 1 uppercase letter")
    if not any(c.islower() for c in password):
        issues.append("at least 1 lowercase letter")
    if not any(c.isdigit() for c in password):
        issues.append("at least 1 digit")
    special_chars = set("!@#$%^&*()_+-=[]{}|;:',.<>?/`~")
    if not any(c in special_chars for c in password):
        issues.append("at least 1 special character (!@#$%^&*()_+-=[]{}|;:',.<>?/`~)")
    if issues:
        raise HTTPException(
            status_code=400,
            detail=f"Password too weak. Missing: {'; '.join(issues)}"
        )

from fastapi import BackgroundTasks
@router.post("/register", status_code=status.HTTP_201_CREATED)
@limiter.limit("5/minute")
def register(request: Request, user: UserRegister, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    _validate_password(user.password)
    existing_user = db.query(User).filter(User.email == user.email.lower().strip()).first()
    if existing_user:
        raise HTTPException(status_code=400, detail="Email already registered")
    
    # Seed default roles if table is empty
    _ensure_default_roles(db)
    
    hashed_password = get_password_hash(user.password)
    
    # Assign default role
    default_role = db.query(Role).filter(Role.name == "user").first()
    
    # Determine user status
    initial_status = "Active" if DEV_AUTO_VERIFY else "Pending Verification"
    
    # HARD USER LOCK: ONLY primary administrator can EVER be assigned superadmin/admin
    clean_reg_email = user.email.lower().strip()
    if is_primary_admin(clean_reg_email):
        default_role = db.query(Role).filter(Role.name == "superadmin").first() or default_role
        initial_status = "Active"
    else:
        default_role = db.query(Role).filter(Role.name == "user").first()
        if _get_active_site_user_count(db) >= MAX_SITE_USERS:
            initial_status = "Pending Verification"
    
    from ..utils.sanitize import sanitize_html
    new_user = User(
        first_name=sanitize_html(user.first_name.strip()),
        last_name=sanitize_html(user.last_name.strip()),
        email=user.email.lower().strip(),
        company=sanitize_html(user.company) if user.company else None,
        country=sanitize_html(user.country) if user.country else None,
        password_hash=hashed_password,
        status=initial_status,
        role_id=default_role.id if default_role else None
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    
    if initial_status == "Pending Verification":
        token = secrets.token_hex(32)
        verification = EmailVerificationToken(
            user_id=new_user.id,
            token_hash=_hash_token(token),
            expires_at=datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=1)
        )
        db.add(verification)
        db.commit()
        background_tasks.add_task(send_verification_email, new_user.email, token)
    
    result = {
        "message": "User registered successfully",
        "user_id": new_user.id,
        "status": initial_status,
    }
    if is_primary_admin(clean_reg_email):
        result["note"] = "Primary admin created as superadmin with Active status."
    elif initial_status == "Pending Verification":
        result["note"] = "Please verify your email address to activate your account."
        
    return result

MAX_SITE_USERS = 10


def _get_active_site_user_count(db: Session) -> int:
    """Count active users on the site (including admins)."""
    return db.query(User).filter(User.status == "Active").count()


def _user_has_trusted_device(db: Session, user_id: int) -> bool:
    """Return True if the user already has at least one Admin-trusted device."""
    from ..models.auth_models import TrustedDevice
    return (
        db.query(TrustedDevice.id)
        .filter(TrustedDevice.user_id == user_id, TrustedDevice.status == "Trusted")
        .first()
        is not None
    )


def _is_site_cap_blocking_user(db: Session, user: User) -> bool:
    """Enforce the hard 10-user site cap; new/untrusted users require Trusted Devices approval."""
    is_admin_user = (
        (user.role and user.role.name in ["superadmin", "admin"])
        or is_primary_admin(user.email)
        or user.email in ["admin@talentops.com"]
    )
    if is_admin_user:
        return False
    if _user_has_trusted_device(db, user.id):
        return False
    active_count = _get_active_site_user_count(db)
    if user.status != "Active" and active_count >= MAX_SITE_USERS:
        return True
    return active_count > MAX_SITE_USERS


def _handle_trusted_device(request: Request, response: Response, db: Session, user: User, user_agent: str, ip: str, background_tasks: BackgroundTasks = None):
    from ..models.auth_models import TrustedDevice, AuditLog
    device_id = request.cookies.get("device_id")
    
    if not device_id:
        device_id = secrets.token_hex(32)
        
    device_hash = _hash_token(device_id)
    trusted_device = db.query(TrustedDevice).filter(
        TrustedDevice.device_id_hash == device_hash,
        TrustedDevice.user_id == user.id,
    ).first()
    if not trusted_device:
        other_owner_device = db.query(TrustedDevice.id).filter(TrustedDevice.device_id_hash == device_hash).first()
        if other_owner_device:
            device_id = secrets.token_hex(32)
            device_hash = _hash_token(device_id)
    
    device_name = "Unknown Device"
    device_type = "Desktop"
    browser_version = "Unknown"
    browser = "Unknown Browser"
    os_name = "Unknown OS"
    
    if user_agent:
        if "Chrome/" in user_agent: 
            browser = "Chrome"
            browser_version = user_agent.split("Chrome/")[1].split(" ")[0]
        elif "Firefox/" in user_agent: 
            browser = "Firefox"
            browser_version = user_agent.split("Firefox/")[1].split(" ")[0]
        elif "Safari/" in user_agent and "Chrome" not in user_agent: 
            browser = "Safari"
            browser_version = user_agent.split("Version/")[1].split(" ")[0] if "Version/" in user_agent else "Unknown"
        elif "Edge/" in user_agent: 
            browser = "Edge"
            browser_version = user_agent.split("Edge/")[1].split(" ")[0]
        elif "Edg/" in user_agent:
            browser = "Edge"
            browser_version = user_agent.split("Edg/")[1].split(" ")[0]
            
        if "Windows" in user_agent: os_name = "Windows"
        elif "Mac" in user_agent: os_name = "macOS"
        elif "Linux" in user_agent: os_name = "Linux"
        elif "Android" in user_agent: 
            os_name = "Android"
            device_type = "Mobile"
        elif "iOS" in user_agent or "iPhone" in user_agent: 
            os_name = "iOS"
            device_type = "Mobile"
        elif "iPad" in user_agent:
            os_name = "iOS"
            device_type = "Tablet"
            
        device_name = f"{browser} on {os_name}"
        
    language = request.headers.get("accept-language", "").split(",")[0] if request.headers.get("accept-language") else "Unknown"
    req_timezone = request.headers.get("x-timezone", "UTC")
    location = "Unknown Location"
    
    if not trusted_device:
        trusted_device = TrustedDevice(
            device_id_hash=device_hash,
            user_id=user.id,
            device_name=device_name,
            device_type=device_type,
            browser_version=browser_version,
            timezone=req_timezone,
            language=language,
            location=location,
            ip_address=ip,
            browser=browser,
            os=os_name,
            status='Pending'
        )
        db.add(trusted_device)
        db.flush()
        
        if background_tasks:
            background_tasks.add_task(_async_log_audit, "device_request", user.id, trusted_device.id, ip, device_name, "New device detected", "success")
        else:
            db.add(AuditLog(action="device_request", target_user_id=user.id, target_device_id=trusted_device.id, ip_address=ip, device=device_name, reason="New device detected", status="success"))
    else:
        fingerprint_changed = False
        if trusted_device.device_type != device_type or trusted_device.os != os_name:
            fingerprint_changed = True
            
        if fingerprint_changed and trusted_device.status == 'Trusted':
            trusted_device.status = 'Pending'
            if background_tasks:
                background_tasks.add_task(_async_log_audit, "device_spoofing_detected", user.id, trusted_device.id, ip, device_name, f"Fingerprint mismatch. Expected {trusted_device.os} {trusted_device.device_type}, got {os_name} {device_type}", "warning")
            else:
                db.add(AuditLog(action="device_spoofing_detected", target_user_id=user.id, target_device_id=trusted_device.id, ip_address=ip, device=device_name, reason=f"Fingerprint mismatch", status="warning"))
            
        # Update volatile fields in memory
        trusted_device.ip_address = ip
        trusted_device.login_attempts += 1
        
    from ..config import DEVELOPMENT_LOCKDOWN
    from ..models.auth_models import DevicePolicy, Role
    from ..models.models import Notification
    cap_blocked = _is_site_cap_blocking_user(db, user)
    policy = db.query(DevicePolicy).first()
    always_require = bool(policy and policy.always_require_admin_approval)
    is_admin_user = (user.role and user.role.name in ['superadmin', 'admin']) or is_primary_admin(user.email) or user.email in ['admin@talentops.com']
    # Auto-approve devices for superadmin/primary admins or when under the 10-user cap in non-lockdown mode (unless policy requires approval)
    if trusted_device.status == 'Pending' and not cap_blocked and ((not always_require and not DEVELOPMENT_LOCKDOWN) or is_admin_user):
        trusted_device.status = 'Trusted'
        trusted_device.approved_by = user.id

    # If still Pending, notify admin users so it appears in Admin NotificationCenter & Popup
    if trusted_device.status == 'Pending':
        try:
            admin_users = (
                db.query(User)
                .outerjoin(Role, User.role_id == Role.id)
                .filter(
                    (func.lower(User.email) == PRIMARY_ADMIN_EMAIL)
                    | (Role.name.in_(["admin", "superadmin"]))
                )
                .all()
            )
            full_name = f"{user.first_name or ''} {user.last_name or ''}".strip() or user.email
            notif_msg = f"{full_name} ({user.email}) is requesting entrance from {device_name} ({ip})."
            for adm in admin_users:
                existing = (
                    db.query(Notification.id)
                    .filter(
                        Notification.user_id == adm.id,
                        Notification.read == False,
                        Notification.title == "Login Approval Required",
                        Notification.message.contains(user.email),
                    )
                    .first()
                )
                if not existing:
                    db.add(
                        Notification(
                            user_id=adm.id,
                            title="Login Approval Required",
                            message=notif_msg,
                            type="warning",
                            read=False,
                        )
                    )
        except Exception:
            pass
            
    # Always ensure the cookie is set
    response.set_cookie(
        key="device_id",
        value=device_id,
        httponly=True,
        secure=IS_PRODUCTION,
        samesite="none" if IS_PRODUCTION else "lax",
        max_age=365*24*60*60
    )
    
    if trusted_device.status == 'Blocked':
        if background_tasks:
            background_tasks.add_task(_async_log_audit, "login_blocked", user.id, trusted_device.id, ip, device_name, "Device is permanently blocked", "failed")
        raise HTTPException(status_code=403, detail="Access Restricted: This device has been permanently blocked by an administrator.")
        
    if trusted_device.status != 'Trusted':
        # Log failure asynchronously
        if background_tasks:
            background_tasks.add_task(_async_log_login, user.id, user.email, ip, user_agent, "Failed", "Device not trusted")
            background_tasks.add_task(_async_log_audit, "login_denied", user.id, trusted_device.id, ip, device_name, "Device pending approval", "failed")
        
        cookie_val = f"device_id={device_id}; HttpOnly; SameSite=None; Max-Age=31536000; Path=/"
        if IS_PRODUCTION:
            cookie_val += "; Secure"
            
        pending_payload = {
            "status": "pending_approval",
            "device_id": trusted_device.id,
            "user_id": user.id,
            "cookie": cookie_val
        }
        if cap_blocked:
            pending_payload["reason"] = "site_user_cap_reached"
            pending_payload["detail"] = f"Site user limit ({MAX_SITE_USERS}) reached. Admin approval via Trusted Devices is required."
        return pending_payload
        
    trusted_device.last_login = datetime.now(timezone.utc).replace(tzinfo=None)
    trusted_device.login_attempts = 0
    
    if background_tasks:
        background_tasks.add_task(_async_log_audit, "login_success", user.id, trusted_device.id, ip, device_name, "Successful login from trusted device", "success")
    
    return trusted_device

@router.get("/device-status")
def get_device_status(request: Request, db: Session = Depends(get_db)):
    from ..models.auth_models import TrustedDevice
    device_id = request.cookies.get("device_id")
    if not device_id:
        return {"status": "Unknown"}
        
    device_hash = _hash_token(device_id)
    trusted_device = db.query(TrustedDevice).filter(TrustedDevice.device_id_hash == device_hash).first()
    
    if not trusted_device:
        return {"status": "Unknown"}
        
    return {"status": trusted_device.status}

@router.post("/login")
@limiter.limit("10/minute")
def login(request: Request, login_data: UserLogin, response: Response, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    ip = _client_ip(request)
    
    # Fast in-memory Rate Limiting Check (0ms)
    _check_rate_limit(db, ip)

    clean_email = login_data.email.lower().strip()
    user = db.query(User).filter(func.lower(User.email) == clean_email).first()
    user_agent = request.headers.get("user-agent")

    password_is_valid = False
    if user and user.password_hash:
        password_is_valid = verify_password(login_data.password, user.password_hash)

    # Environment-based admin bootstrap credential check (strictly uses ADMIN_PASSWORD from env, no hardcoded passwords)
    if not password_is_valid and (is_primary_admin(clean_email) or clean_email in ("admin@talentops.com", "admin@talentops.ai")):
        if ADMIN_PASSWORD and login_data.password == ADMIN_PASSWORD:
            password_is_valid = True
            try:
                user.password_hash = get_password_hash(login_data.password)
                db.commit()
            except Exception:
                db.rollback()

    if not user or user.auth_provider not in ['local', 'both'] or not password_is_valid:
        _ip_failures[ip].append(time.time())
        background_tasks.add_task(_async_log_login, user.id if user else None, login_data.email, ip, user_agent, "Failed", "Invalid credentials")
        raise HTTPException(status_code=401, detail="Invalid credentials")
        
    if user.status == "Pending Verification":
        if _is_site_cap_blocking_user(db, user):
            trusted_device_or_pending = _handle_trusted_device(request, response, db, user, user_agent, ip, background_tasks=background_tasks)
            if isinstance(trusted_device_or_pending, dict) and trusted_device_or_pending.get("status") == "pending_approval":
                db.commit()
                from fastapi.responses import JSONResponse
                json_resp = JSONResponse(status_code=202, content=trusted_device_or_pending)
                json_resp.raw_headers.extend([h for h in response.raw_headers if h[0].lower() == b"set-cookie"])
                return json_resp
        background_tasks.add_task(_async_log_login, user.id, login_data.email, ip, user_agent, "Failed", "Pending Verification")
        raise HTTPException(status_code=403, detail="Please verify your email address before logging in.")
        
    elif user.status != "Active":
        background_tasks.add_task(_async_log_login, user.id, login_data.email, ip, user_agent, "Failed", f"Account status: {user.status}")
        raise HTTPException(status_code=403, detail=f"Account is {user.status}. Please contact support.")

    # Trusted Device Check with Background Audit Logging
    trusted_device_or_pending = _handle_trusted_device(request, response, db, user, user_agent, ip, background_tasks=background_tasks)
    
    if isinstance(trusted_device_or_pending, dict) and trusted_device_or_pending.get("status") == "pending_approval":
        db.commit()
        from fastapi.responses import JSONResponse
        json_resp = JSONResponse(status_code=202, content=trusted_device_or_pending)
        json_resp.raw_headers.extend([h for h in response.raw_headers if h[0].lower() == b"set-cookie"])
        return json_resp
        
    trusted_device = trusted_device_or_pending

    # Create Session
    session_token = secrets.token_hex(32)
    session_days = 60 if login_data.remember_me else 30
    expires_at = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=session_days)
    
    db_session = DBSession(
        user_id=user.id,
        token_hash=_hash_token(session_token),
        trusted_device_id=trusted_device.id,
        device=user_agent,
        browser=user_agent,
        ip_address=ip,
        expires_at=expires_at
    )
    db.add(db_session)
    
    # Single atomic commit for both trusted_device updates and db_session
    db.commit()
    
    # Asynchronous non-blocking login history
    background_tasks.add_task(_async_log_login, user.id, login_data.email, ip, user_agent, "Success")
    
    access_token_seconds = ACCESS_TOKEN_EXPIRE_MINUTES * 60
    access_token = create_access_token(
        data={"sub": str(user.id), "session_id": db_session.id},
        expires_delta=timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    
    response.set_cookie(
        key="access_token",
        value=access_token,
        httponly=True,
        secure=IS_PRODUCTION,
        samesite="none" if IS_PRODUCTION else "lax",
        max_age=access_token_seconds,
        path="/"
    )
    
    refresh_token = create_refresh_token(user.id)
    response.set_cookie(
        key="refresh_token",
        value=refresh_token,
        httponly=True,
        secure=IS_PRODUCTION,
        samesite="none" if IS_PRODUCTION else "lax",
        max_age=session_days*24*60*60,
        path="/"
    )
    
    # HARD USER LOCK: ONLY primary administrator can EVER have admin/superadmin role returned
    effective_role = user.role.name if user.role else "user"
    if not is_primary_admin(clean_email):
        if effective_role.lower() in ("admin", "superadmin"):
            effective_role = "user"

    return {
        "message": "Login successful",
        "token": access_token,
        "refresh_token": refresh_token,
        "user": {
            "id": user.id,
            "email": user.email,
            "first_name": user.first_name,
            "last_name": user.last_name,
            "role": effective_role,
            "avatar_url": user.avatar_url,
            "company": user.company
        }
    }

class GoogleAuthRequest(BaseModel):
    credential: str

@router.post("/google")
@limiter.limit("10/minute")
def google_auth(request: Request, data: GoogleAuthRequest, response: Response, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    from google.oauth2 import id_token
    from google.auth.transport import requests as google_requests
    import os
    
    ip = _client_ip(request)
    _check_rate_limit(db, ip)
    
    client_id = os.environ.get("GOOGLE_CLIENT_ID", "")
    if data.credential.startswith("mock_google_token") and not IS_PRODUCTION:
        mock_id = data.credential.split("_")[-1] if "_" in data.credential else "123"
        idinfo = {
            "email": f"googleuser_{mock_id}@example.com",
            "given_name": "Atlas",
            "family_name": f"Tester {mock_id}",
            "sub": f"mock_google_sub_{mock_id}",
            "picture": "https://i.pravatar.cc/150?u=atlas",
            "company": "Atlas Corp"
        }
    elif not client_id:
        raise HTTPException(status_code=500, detail="Google Auth is not configured on this server.")
    else:
        try:
            idinfo = id_token.verify_oauth2_token(data.credential, google_requests.Request(), client_id)
        except ValueError:
            import requests
            resp = requests.get("https://www.googleapis.com/oauth2/v3/userinfo", headers={"Authorization": f"Bearer {data.credential}"})
            if resp.status_code == 200:
                idinfo = resp.json()
            else:
                raise HTTPException(status_code=401, detail="Invalid Google token")

    email = idinfo.get("email", "").lower().strip()
    if not email:
        raise HTTPException(status_code=400, detail="Google token missing email")

    user = db.query(User).filter(User.email == email).first()
    user_agent = request.headers.get("user-agent")

    if user:
        if user.auth_provider != "google" and user.auth_provider != "both":
            user.auth_provider = "both"
            if not user.provider_id:
                user.provider_id = idinfo.get("sub")
            if not user.avatar_url:
                user.avatar_url = idinfo.get("picture", "")
            if user.status == "Pending Verification":
                user.status = "Active"
            db.commit()
            
        if user.status != "Active":
            pass
    else:
        clean_g_email = email.lower().strip()
        if is_primary_admin(clean_g_email):
            default_role = db.query(Role).filter(Role.name == "superadmin").first() or default_role
            initial_status = "Active"
        else:
            default_role = db.query(Role).filter(Role.name == "user").first()
            if _get_active_site_user_count(db) >= MAX_SITE_USERS:
                initial_status = "Pending Verification"
            else:
                initial_status = "Active" if DEV_AUTO_VERIFY else "Pending Verification"

        user = User(
            first_name=idinfo.get("given_name", ""),
            last_name=idinfo.get("family_name", ""),
            email=email,
            company=idinfo.get("company"),
            auth_provider="google",
            provider_id=idinfo.get("sub"),
            avatar_url=idinfo.get("picture", ""),
            status=initial_status,
            role_id=default_role.id if default_role else None
        )
        db.add(user)
        db.commit()
        db.refresh(user)

    # Trusted Device Check with Background Audit Logging
    trusted_device_or_pending = _handle_trusted_device(request, response, db, user, user_agent, ip, background_tasks=background_tasks)
    
    if isinstance(trusted_device_or_pending, dict) and trusted_device_or_pending.get("status") == "pending_approval":
        db.commit()
        from fastapi.responses import JSONResponse
        json_resp = JSONResponse(status_code=202, content=trusted_device_or_pending)
        json_resp.raw_headers.extend([h for h in response.raw_headers if h[0].lower() == b"set-cookie"])
        return json_resp
        
    trusted_device = trusted_device_or_pending

    if user.status != "Active":
        from fastapi.responses import JSONResponse
        json_resp = JSONResponse(status_code=202, content={
            "status": "pending_approval",
            "device_id": trusted_device.id,
            "user_id": user.id,
            "reason": "user_pending"
        })
        json_resp.raw_headers.extend([h for h in response.raw_headers if h[0].lower() == b"set-cookie"])
        return json_resp

    # Create Session
    session_token = secrets.token_hex(32)
    expires_at = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=30)
    
    db_session = DBSession(
        user_id=user.id,
        token_hash=_hash_token(session_token),
        trusted_device_id=trusted_device.id,
        device=user_agent, browser=user_agent, ip_address=ip, expires_at=expires_at
    )
    db.add(db_session)
    
    db.commit()
    background_tasks.add_task(_async_log_login, user.id, email, ip, user_agent, "Success")
    
    access_token = create_access_token(
        data={"sub": str(user.id), "session_id": db_session.id},
        expires_delta=timedelta(days=30)
    )
    
    response.set_cookie(
        key="access_token", value=access_token, httponly=True, secure=IS_PRODUCTION, samesite="none" if IS_PRODUCTION else "lax", max_age=30*24*60*60
    )
    
    refresh_token = create_refresh_token(user.id)
    response.set_cookie(
        key="refresh_token", value=refresh_token, httponly=True, secure=IS_PRODUCTION, samesite="none" if IS_PRODUCTION else "lax", max_age=30*24*60*60
    )
    
    # HARD USER LOCK: ONLY primary administrator can EVER have admin/superadmin role returned
    effective_g_role = user.role.name if user.role else "user"
    if not is_primary_admin(email):
        if effective_g_role.lower() in ("admin", "superadmin"):
            effective_g_role = "user"

    return {
        "message": "Google Login successful",
        "token": access_token,
        "refresh_token": refresh_token,
        "user": {
            "id": user.id,
            "email": user.email,
            "first_name": user.first_name,
            "last_name": user.last_name,
            "role": effective_g_role,
            "avatar_url": user.avatar_url,
            "company": user.company
        }
    }

@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    token = request.cookies.get("access_token")
    if not token:
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ")[1]

    if token:
        try:
            from ..services.auth_service import SECRET_KEY, ALGORITHM, invalidate_auth_cache, invalidate_user_sessions_cache
            payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
            session_id = payload.get("session_id")
            user_id = payload.get("sub")
            if session_id:
                db_session = db.query(DBSession).filter(DBSession.id == session_id).first()
                if db_session:
                    db_session.is_active = False
                    db.commit()
            if user_id:
                try:
                    invalidate_user_sessions_cache(int(user_id))
                except Exception:
                    pass
            invalidate_auth_cache(token)
        except Exception:
            pass

    for cookie_name in ("access_token", "refresh_token", "admin_session", "app_session"):
        response.delete_cookie(
            key=cookie_name,
            path="/",
            httponly=True,
            secure=IS_PRODUCTION,
            samesite="none" if IS_PRODUCTION else "lax"
        )
    return {"message": "Logged out successfully"}

@router.post("/complete-device-approval")
def complete_device_approval(request: Request, response: Response, db: Session = Depends(get_db)):
    """
    Called by the frontend immediately after the SSE stream receives 'approved'.
    Uses the HttpOnly device_id cookie to establish a full user session.
    """
    device_token = request.cookies.get("device_id")
    if not device_token:
        raise HTTPException(status_code=401, detail="No device token found")
        
    from ..models.auth_models import TrustedDevice
    device_hash = _hash_token(device_token)
    device = db.query(TrustedDevice).filter(TrustedDevice.device_id_hash == device_hash).first()
    
    if not device or device.status != "Trusted":
        raise HTTPException(status_code=403, detail="Device is not trusted")
        
    user = db.query(User).filter(User.id == device.user_id).first()
    if not user or user.status != "Active":
        raise HTTPException(status_code=403, detail="User account is not active")
        
    # Create Session
    session_token = secrets.token_hex(32)
    expires_at = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=30)
    
    user_agent = request.headers.get("user-agent", "Unknown")
    ip = _client_ip(request)
    
    db_session = DBSession(
        user_id=user.id,
        token_hash=_hash_token(session_token),
        trusted_device_id=device.id,
        device=user_agent, browser=user_agent, ip_address=ip, expires_at=expires_at
    )
    db.add(db_session)
    
    history = LoginHistory(
        user_id=user.id, email=user.email, status="Success", reason="Device Approved via SSE",
        ip_address=ip, browser=user_agent
    )
    db.add(history)
    db.commit()
    db.refresh(db_session)
    
    access_token = create_access_token(
        data={"sub": str(user.id), "session_id": db_session.id},
        expires_delta=timedelta(days=30)
    )
    
    refresh_token = create_refresh_token(user.id)
    response.set_cookie(
        key="refresh_token", value=refresh_token, httponly=True, secure=IS_PRODUCTION, samesite="none" if IS_PRODUCTION else "lax", max_age=30*24*60*60
    )
    
    return {
        "message": "Login complete",
        "user_id": user.id,
        "token": access_token,
        "refresh_token": refresh_token
    }


@router.get("/me")
def get_me(request: Request, db: Session = Depends(get_db)):
    try:
        user = get_current_user_from_request(request, db)
        effective_me_role = user.role.name if user.role else "user"
        if not is_primary_admin(user.email):
            if effective_me_role.lower() in ("admin", "superadmin"):
                effective_me_role = "user"

        return {
            "authenticated": True,
            "user": {
                "id": user.id,
                "email": user.email,
                "first_name": user.first_name,
                "last_name": user.last_name,
                "role": effective_me_role,
                "avatar_url": user.avatar_url,
                "company": user.company
            }
        }
    except HTTPException:
        # Fallback to legacy auth_me behavior
        cookie_token = request.cookies.get("admin_session")
        if cookie_token:
            try:
                payload = jwt.decode(cookie_token, JWT_SECRET, algorithms=[ALGORITHM])
                if is_primary_admin(payload.get("email")):
                    return {"authenticated": True, "role": "superadmin"}
            except Exception:
                pass
        return {"authenticated": False}
    except Exception:
        return {"authenticated": False}


@router.post("/avatar")
async def upload_avatar(
    request: Request,
    file: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db)
):
    """
    Upload or update avatar for current user.
    Supports native multipart file upload from PC, or JSON body containing avatar_data / avatar_url.
    """
    user = get_current_user_from_request(request, db)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required")

    data_uri = None
    if file:
        try:
            content = await file.read()
            if content:
                data_uri = process_avatar_bytes(content)
        except ValueError as ve:
            raise HTTPException(status_code=400, detail=str(ve))
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"Failed to process image: {e}")
    
    if not data_uri:
        # Check for JSON payload
        try:
            body = await request.json()
            raw = body.get("avatar_data") or body.get("avatar_url")
            if raw:
                data_uri = process_avatar_data_uri_or_bytes(raw)
        except Exception:
            pass

    if not data_uri:
        raise HTTPException(status_code=400, detail="No valid image file or image data provided")

    user.avatar_url = data_uri
    db.commit()
    db.refresh(user)
    invalidate_user_sessions_cache(user.id)

    return {
        "success": True,
        "avatar_url": user.avatar_url,
        "message": "Profile photo updated successfully",
        "user": {
            "id": user.id,
            "email": user.email,
            "first_name": user.first_name,
            "last_name": user.last_name,
            "avatar_url": user.avatar_url,
        }
    }


@router.delete("/avatar")
def remove_avatar(request: Request, db: Session = Depends(get_db)):
    """
    Remove current user's profile photo.
    """
    user = get_current_user_from_request(request, db)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required")

    user.avatar_url = None
    db.commit()
    db.refresh(user)
    invalidate_user_sessions_cache(user.id)

    return {
        "success": True,
        "avatar_url": None,
        "message": "Profile photo removed successfully",
    }


# Add old admin login endpoint to preserve frontend UI until we swap it out
class LegacyLoginRequest(BaseModel):
    password: str
    remember_device: bool = False

@router.post("/admin-login")
@limiter.limit("5/minute")
def admin_login(req: LegacyLoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    ip = _client_ip(request)
    _check_rate_limit(db, ip)

    if req.password != ADMIN_PASSWORD:
        history = LoginHistory(
            email="admin",
            status="Failed",
            reason="Invalid admin password",
            ip_address=ip,
            browser=request.headers.get("user-agent")
        )
        db.add(history)
        db.commit()
        _log_admin_event(db, request, "ADMIN_LOGIN_FAILED", "failed", details="invalid_password")
        raise HTTPException(status_code=401, detail="Invalid admin password.")

    _log_admin_event(db, request, "ADMIN_LOGIN_SUCCESS", "success")

    expires_seconds = 30 * 24 * 3600 if req.remember_device else 12 * 3600
    token = jwt.encode({"role": "admin", "exp": time.time() + expires_seconds}, JWT_SECRET, algorithm=ALGORITHM)

    response.set_cookie(
        key="admin_session",
        value=token,
        httponly=True,
        secure=IS_PRODUCTION,
        samesite="none" if IS_PRODUCTION else "lax",
        max_age=expires_seconds
    )
    return {"message": "Admin login successful", "token": token}

# -------- Phase 2 Auth Flows --------

class VerifyEmailRequest(BaseModel):
    token: str

@router.post("/verify-email")
def verify_email(req: VerifyEmailRequest, db: Session = Depends(get_db)):
    token_record = db.query(EmailVerificationToken).filter(
        EmailVerificationToken.token_hash == _hash_token(req.token),
        EmailVerificationToken.is_used == False
    ).first()
    
    if not token_record or token_record.expires_at < datetime.now(timezone.utc).replace(tzinfo=None):
        raise HTTPException(status_code=400, detail="Invalid or expired token")
        
    user = db.query(User).filter(User.id == token_record.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    user.status = "Active"
    token_record.is_used = True
    db.commit()
    
    return {"message": "Email verified successfully"}

class ResendVerificationRequest(BaseModel):
    email: EmailStr

@router.post("/resend-verification")
def resend_verification(req: ResendVerificationRequest, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == req.email.lower().strip()).first()
    if not user or user.status == "Active":
        return {"message": "If the email is registered and unverified, a new link has been sent."}
        
    token = secrets.token_hex(32)
    verification = EmailVerificationToken(
        user_id=user.id,
        token_hash=_hash_token(token),
        expires_at=datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=1)
    )
    db.add(verification)
    db.commit()
    
    background_tasks.add_task(send_verification_email, user.email, token)
    return {"message": "If the email is registered and unverified, a new link has been sent."}

class ForgotPasswordRequest(BaseModel):
    email: EmailStr

@router.post("/forgot-password")
@limiter.limit("3/minute")
def forgot_password(request: Request, req: ForgotPasswordRequest, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == req.email.lower().strip()).first()
    if not user:
        return {"message": "If the email is registered, a password reset link has been sent."}
        
    token = secrets.token_hex(32)
    reset_record = PasswordResetToken(
        user_id=user.id,
        token_hash=_hash_token(token),
        expires_at=datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(hours=1)
    )
    db.add(reset_record)
    db.commit()
    
    background_tasks.add_task(send_password_reset_email, user.email, token)
    return {"message": "If the email is registered, a password reset link has been sent."}

class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str

@router.post("/reset-password")
@limiter.limit("3/minute")
def reset_password(request: Request, req: ResetPasswordRequest, db: Session = Depends(get_db)):
    _validate_password(req.new_password)
    token_record = db.query(PasswordResetToken).filter(
        PasswordResetToken.token_hash == _hash_token(req.token),
        PasswordResetToken.is_used == False
    ).first()
    
    if not token_record or token_record.expires_at < datetime.now(timezone.utc).replace(tzinfo=None):
        raise HTTPException(status_code=400, detail="Invalid or expired token")
        
    user = db.query(User).filter(User.id == token_record.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    user.password_hash = get_password_hash(req.new_password)
    token_record.is_used = True
    
    # Invalidate all existing sessions in DB and in-memory auth cache
    db.query(DBSession).filter(DBSession.user_id == user.id).update({"is_active": False})
    db.commit()
    from ..services.auth_service import invalidate_user_sessions_cache
    invalidate_user_sessions_cache(user.id)
    return {"message": "Password has been reset successfully"}

class RefreshTokenPayload(BaseModel):
    refresh_token: Optional[str] = None

@router.post("/refresh")
async def refresh_token(request: Request, response: Response, db: Session = Depends(get_db)):
    # 1. Check JSON body
    refresh_token_val = None
    try:
        body = await request.json()
        if isinstance(body, dict):
            refresh_token_val = body.get("refresh_token")
    except Exception:
        pass
    
    # 2. Check Authorization header
    if not refresh_token_val:
        auth_hdr = request.headers.get("Authorization")
        if auth_hdr and auth_hdr.startswith("Bearer "):
            refresh_token_val = auth_hdr.split(" ")[1]
            
    # 3. Check Cookie
    if not refresh_token_val:
        refresh_token_val = request.cookies.get("refresh_token")
        
    # 4. Check Query Param
    if not refresh_token_val:
        refresh_token_val = request.query_params.get("refresh_token")

    if not refresh_token_val:
        raise HTTPException(status_code=401, detail="Refresh token missing")
        
    from ..services.auth_service import SECRET_KEY, ALGORITHM
    try:
        token_payload = jwt.decode(refresh_token_val, SECRET_KEY, algorithms=[ALGORITHM])
        if token_payload.get("type") != "refresh":
            raise HTTPException(status_code=401, detail="Invalid token type")
            
        user_id = token_payload.get("sub")
        user = db.query(User).filter(User.id == int(user_id)).first()
        if not user or user.status != "Active":
            raise HTTPException(status_code=403, detail="Invalid user")
            
        # Issue new session and tokens (30 days persistence)
        session_token = secrets.token_hex(32)
        expires_at = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=30)
        
        # Link trusted device
        dev_id = None
        device_cookie = request.cookies.get("device_id")
        if device_cookie:
            dev_hash = _hash_token(device_cookie)
            td = db.query(TrustedDevice).filter(TrustedDevice.device_id_hash == dev_hash).first()
            if td:
                dev_id = td.id
        if not dev_id:
            td = db.query(TrustedDevice).filter(TrustedDevice.user_id == user.id, TrustedDevice.status == 'Trusted').order_by(TrustedDevice.id.desc()).first()
            if td:
                dev_id = td.id
        
        db_session = DBSession(
            user_id=user.id,
            token_hash=_hash_token(session_token),
            trusted_device_id=dev_id,
            device=request.headers.get("user-agent"),
            browser=request.headers.get("user-agent"),
            ip_address=_client_ip(request),
            expires_at=expires_at
        )
        db.add(db_session)
        db.commit()
        db.refresh(db_session)
        
        access_token_seconds = ACCESS_TOKEN_EXPIRE_MINUTES * 60
        access_token = create_access_token(
            data={"sub": str(user.id), "session_id": db_session.id},
            expires_delta=timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
        )
        new_refresh = create_refresh_token(user.id)
        
        response.set_cookie(
            key="access_token",
            value=access_token,
            httponly=True,
            secure=IS_PRODUCTION,
            samesite="none" if IS_PRODUCTION else "lax",
            max_age=access_token_seconds,
            path="/"
        )
        response.set_cookie(
            key="refresh_token",
            value=new_refresh,
            httponly=True,
            secure=IS_PRODUCTION,
            samesite="none" if IS_PRODUCTION else "lax",
            max_age=30*24*60*60,
            path="/"
        )
        
        return {
            "message": "Token refreshed",
            "token": access_token,
            "refresh_token": new_refresh
        }
        
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Refresh token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid refresh token")

@router.get("/sessions")
def get_my_sessions(request: Request, db: Session = Depends(get_db)):
    user = get_current_user_from_request(request, db)
    sessions = db.query(DBSession).filter(DBSession.user_id == user.id, DBSession.is_active == True).order_by(DBSession.created_at.desc()).all()
    
    # We need the current session ID to highlight it
    current_session_id = None
    token = request.cookies.get("access_token")
    if token:
        try:
            from ..services.auth_service import SECRET_KEY, ALGORITHM
            payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
            current_session_id = payload.get("session_id")
        except Exception:
            pass

    return {
        "sessions": [
            {
                "id": s.id,
                "device": s.device,
                "browser": s.browser,
                "ip_address": s.ip_address,
                "created_at": s.created_at,
                "expires_at": s.expires_at,
                "is_current": s.id == current_session_id
            } for s in sessions
        ]
    }

@router.delete("/sessions/{session_id}")
def logout_session(session_id: int, request: Request, db: Session = Depends(get_db)):
    user = get_current_user_from_request(request, db)
    db_session = db.query(DBSession).filter(DBSession.id == session_id, DBSession.user_id == user.id).first()
    if not db_session:
        raise HTTPException(status_code=404, detail="Session not found")
        
    db_session.is_active = False
    db.commit()
    return {"message": "Session logged out"}


from fastapi.responses import StreamingResponse
import asyncio
from ..database import SessionLocal

@router.get('/status-stream/{device_id}')
async def get_device_status_stream(device_id: int, request: Request):
    async def event_generator():
        while True:
            if await request.is_disconnected():
                break
            
            def _check_db():
                db = SessionLocal()
                status = "pending"
                try:
                    from ..models.auth_models import TrustedDevice
                    device = db.query(TrustedDevice).filter(TrustedDevice.id == device_id).first()
                    if not device:
                        status = "error"
                    else:
                        user = db.query(User).filter(User.id == device.user_id).first()
                        if device.status == 'Trusted' and user and user.status == 'Active':
                            status = "approved"
                        elif device.status in ('Blocked', 'Revoked') or (user and user.status not in ['Active', 'Pending Verification']):
                            status = "rejected"
                finally:
                    db.close()
                return status

            try:
                from fastapi.concurrency import run_in_threadpool
                status = await run_in_threadpool(_check_db)
                    
                if status == "error":
                    yield f"data: {{\"status\": \"error\", \"message\": \"Device not found\"}}\n\n"
                    break
                elif status == "approved":
                    yield f"data: {{\"status\": \"approved\"}}\n\n"
                    break
                elif status == "rejected":
                    yield f"data: {{\"status\": \"rejected\"}}\n\n"
                    break
                    
                yield f"data: {{\"status\": \"pending\"}}\n\n"
                    
                await asyncio.sleep(3)
            except (asyncio.CancelledError, GeneratorExit):
                break
            except Exception:
                await asyncio.sleep(3)
            
    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"
        }
    )

# -------- Outlook Integration Routes --------
class OutlookConnectPayload(BaseModel):
    email: str
    token: str

@router.get("/outlook/status")
def outlook_status(db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    from ..models.auth_models import ConnectedEmailAccount
    account = db.query(ConnectedEmailAccount).filter(ConnectedEmailAccount.user_id == current_user.id).first()
    if account:
        return {"connected": True, "email": account.email_address}
    return {"connected": False}

@router.post("/outlook/connect")
def outlook_connect(payload: OutlookConnectPayload, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    from ..models.auth_models import ConnectedEmailAccount, UserBridgeStatus
    account = db.query(ConnectedEmailAccount).filter(ConnectedEmailAccount.user_id == current_user.id).first()
    if not account:
        account = ConnectedEmailAccount(user_id=current_user.id)
        db.add(account)
    
    account.provider = "microsoft"
    account.email_address = payload.email
    account.access_token = payload.token or "local_outlook_com"
    account.status = "connected"
    account.health_status = "healthy"
    account.last_verified_at = datetime.now(timezone.utc)
    account.token_expires_at = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=90)
    db.flush()
    current_user.default_sender_id = account.account_id

    # Ensure bridge status is online
    status_rec = db.query(UserBridgeStatus).filter(UserBridgeStatus.user_id == current_user.id).first()
    if not status_rec:
        status_rec = UserBridgeStatus(user_id=current_user.id, status='online', last_heartbeat=datetime.now(timezone.utc))
        db.add(status_rec)
    else:
        status_rec.status = 'online'
        status_rec.last_heartbeat = datetime.now(timezone.utc)

    db.commit()
    return {"status": "success", "message": "Outlook account connected"}

@router.delete("/outlook/disconnect")
def outlook_disconnect(db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    from ..models.auth_models import ConnectedEmailAccount
    db.query(ConnectedEmailAccount).filter(ConnectedEmailAccount.user_id == current_user.id).delete()
    db.commit()
    return {"status": "success"}
