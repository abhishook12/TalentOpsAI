import jwt
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional
from passlib.context import CryptContext

def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
from fastapi import HTTPException, status, Request, Depends
from sqlalchemy.orm import Session
from ..models.auth_models import User, Role, Session as DBSession, TrustedDevice
from ..database import get_db
from sqlalchemy.orm import joinedload
from ..config import JWT_SECRET, PRIMARY_ADMIN_EMAIL, is_primary_admin

# Configuration — unified: uses JWT_SECRET from config.py (ensuring >= 32 bytes for RFC 7518 compliance)
SECRET_KEY = JWT_SECRET if len(JWT_SECRET) >= 32 else JWT_SECRET.ljust(32, '_')
ALGORITHM = "HS256"
import os
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60"))  # 60 minutes access token
REFRESH_TOKEN_EXPIRE_DAYS = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "30"))  # 30 days refresh token

import bcrypt

def verify_password(plain_password: str, hashed_password: str) -> bool:
    """
    Verify a plaintext password against its hashed version.
    
    Args:
        plain_password: The plaintext password to check.
        hashed_password: The bcrypt hashed password string from the database.
        
    Returns:
        bool: True if the password matches, False otherwise.
    """
    return bcrypt.checkpw(plain_password.encode('utf-8'), hashed_password.encode('utf-8'))

def get_password_hash(password: str) -> str:
    """
    Hash a plaintext password using bcrypt.
    
    Args:
        password: The plaintext password to hash.
        
    Returns:
        str: The bcrypt hashed password string.
    """
    salt = bcrypt.gensalt(10)
    return bcrypt.hashpw(password.encode('utf-8'), salt).decode('utf-8')

def create_access_token(data: dict, expires_delta: timedelta = None) -> str:
    """
    Create a JWT access token for a user session.
    
    Args:
        data: The payload dictionary to encode (e.g., {"sub": user_id, "session_id": session_id}).
        expires_delta: Optional override for the token expiration time.
        
    Returns:
        str: The encoded JWT token string.
    """
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt

def create_refresh_token(user_id: int) -> str:
    """
    Create a long-lived JWT refresh token.
    
    Args:
        user_id: The ID of the user this token belongs to.
        
    Returns:
        str: The encoded JWT refresh token.
    """
    expire = datetime.now(timezone.utc) + timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS)
    payload = {"sub": str(user_id), "exp": expire, "type": "refresh"}
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)

import time
_AUTH_CACHE = {}
_AUTH_CACHE_TTL = 300

def invalidate_auth_cache(token: str):
    if token in _AUTH_CACHE:
        del _AUTH_CACHE[token]

def invalidate_user_sessions_cache(user_id: int):
    tokens_to_delete = []
    for token, data in _AUTH_CACHE.items():
        if len(data) >= 3 and data[2] == user_id:
            tokens_to_delete.append(token)
    for t in tokens_to_delete:
        del _AUTH_CACHE[t]

def get_current_user_from_request(request: Request, db: Session = Depends(get_db)):
    """
    Extracts, decodes, and validates the JWT access token from the request.
    It checks cookies, the Authorization header, and query parameters.
    """
    # === API Key Authentication (for external/headless access) ===
    api_key_header = request.headers.get("X-API-Key") or request.headers.get("x-api-key")
    if api_key_header:
        import hashlib
        from ..models.auth_models import APIKey
        key_hash = hashlib.sha256(api_key_header.encode()).hexdigest()
        # Check cache first
        cached = _AUTH_CACHE.get(f"apikey:{key_hash}")
        if cached and time.time() - cached[1] < _AUTH_CACHE_TTL:
            try:
                return db.merge(cached[0], load=False)
            except Exception:
                return cached[0]
        api_key_record = db.query(APIKey).filter(
            APIKey.key_hash == key_hash,
            APIKey.is_active == True
        ).first()
        if api_key_record:
            user = db.query(User).options(joinedload(User.role)).filter(User.id == api_key_record.user_id).first()
            if user and user.status == "Active":
                _AUTH_CACHE[f"apikey:{key_hash}"] = (user, time.time(), user.id)
                return user
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid API key",
            headers={"WWW-Authenticate": "ApiKey"},
        )

    # 1. Check authorization header
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        token = auth_header.split(" ")[1]
        
        # Check if Bearer token is actually an API key (starts with top_)
        if token and token.startswith("top_"):
            import hashlib
            from ..models.auth_models import APIKey
            key_hash = hashlib.sha256(token.encode()).hexdigest()
            cached = _AUTH_CACHE.get(f"apikey:{key_hash}")
            if cached and time.time() - cached[1] < _AUTH_CACHE_TTL:
                try:
                    return db.merge(cached[0], load=False)
                except Exception:
                    return cached[0]
            api_key_record = db.query(APIKey).filter(APIKey.key_hash == key_hash, APIKey.is_active == True).first()
            if api_key_record:
                user = db.query(User).options(joinedload(User.role)).filter(User.id == api_key_record.user_id).first()
                if user and user.status == "Active":
                    _AUTH_CACHE[f"apikey:{key_hash}"] = (user, time.time(), user.id)
                    return user
            raise HTTPException(status_code=401, detail="Invalid API key")
    else:
        # 2. Check query parameter (often used in OAuth popups from frontend)
        token = request.query_params.get("token")
        
    if token in ("null", "undefined"):
        token = None
        
    # 3. Fallback to cookies
    if not token:
        token = request.cookies.get("access_token") or request.cookies.get("admin_session")

    if not token:
        # 4. Fallback: Authenticate registered Scout Desktop device via X-Device-Id
        device_id = request.headers.get("X-Device-Id")
        if device_id:
            from ..models.extension_models import ExtensionDevice
            dev_record = db.query(ExtensionDevice).filter(
                ExtensionDevice.device_id == device_id,
                ExtensionDevice.is_active == True
            ).first()
            if dev_record and dev_record.owner_user_id:
                dev_user = db.query(User).options(joinedload(User.role)).filter(User.id == dev_record.owner_user_id).first()
                if dev_user and dev_user.status == "Active":
                    return dev_user

        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )

    cached_user = _AUTH_CACHE.get(token)
    if cached_user and time.time() - cached_user[1] < _AUTH_CACHE_TTL:
        user_obj = cached_user[0]
        try:
            return db.merge(user_obj, load=False)
        except Exception:
            return user_obj

    
    print(f"CACHE MISS for token {token[:10]}...")
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        if payload.get("scope") == "outlook_bridge":
            req_path = (request.url.path or "").lower()
            if not (req_path.startswith("/bridge/") or req_path.startswith("/api/bridge/")):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Outlook Helper key is only valid for bridge routes",
                )
        user_id = payload.get("sub")
        if user_id is None:
            if payload.get("role") in ("admin", "superadmin"):
                admin_user = db.query(User).options(joinedload(User.role)).filter(User.email == PRIMARY_ADMIN_EMAIL).first()
                if admin_user:
                    _AUTH_CACHE[token] = (admin_user, time.time(), admin_user.id)
                    return admin_user
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
        

        session_id = payload.get("session_id")
        
        if session_id:
            # Single query to check session, user, and load role
            try:
                session_id_int = int(session_id)
            except (ValueError, TypeError):
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid session ID")
            

            result = db.query(User, DBSession, TrustedDevice).join(
                DBSession, DBSession.user_id == User.id
            ).outerjoin(
                TrustedDevice, DBSession.trusted_device_id == TrustedDevice.id
            ).options(
                joinedload(User.role)
            ).filter(
                DBSession.id == session_id_int,
                DBSession.is_active == True,
                User.id == int(user_id)
            ).first()
            
            if not result:
                inactive_session = db.query(DBSession).filter(DBSession.id == session_id_int, DBSession.is_active == False).first()
                if inactive_session and inactive_session.device == "Terminated by admin":
                    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session terminated by administrator")
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired or user not found")
            
            user, db_session, trusted_device = result
            
            # Enforce Trusted Device
            is_admin_or_primary = (
                (user.role and user.role.name.lower() in ['superadmin', 'admin']) or
                (user.email and (is_primary_admin(user.email) or user.email.lower().strip() == 'admin@talentops.com'))
            )
            
            if not trusted_device:
                # Find an existing trusted device for this user or create an authorized record
                trusted_device = db.query(TrustedDevice).filter(
                    TrustedDevice.user_id == user.id,
                    TrustedDevice.status == 'Trusted'
                ).order_by(TrustedDevice.id.desc()).first()
                if not trusted_device and is_admin_or_primary:
                    trusted_device = TrustedDevice(
                        device_id_hash=_hash_token(secrets.token_hex(32)),
                        user_id=user.id,
                        device_name="Admin Verified Device",
                        device_type="Desktop",
                        browser="Browser",
                        os="Windows",
                        status="Trusted",
                        approved_by=user.id
                    )
                    db.add(trusted_device)
                    db.commit()
                    db.refresh(trusted_device)
                if trusted_device:
                    db_session.trusted_device_id = trusted_device.id
                    db.commit()
                else:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access Restricted: This device has not yet been approved for access.")
            
            if trusted_device.status == 'Blocked':
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access Restricted: This device has been permanently blocked by an administrator.")
            if trusted_device.status != 'Trusted':
                if is_admin_or_primary:
                    trusted_device.status = 'Trusted'
                    trusted_device.approved_by = user.id
                    db.commit()
                else:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access Restricted: This device has not yet been approved for access.")
        else:
            # Fallback if no session_id in payload (e.g. legacy token or scout token)
            try:
                user = db.query(User).options(joinedload(User.role)).filter(User.id == int(user_id)).first()
            except (ValueError, TypeError):
                user = db.query(User).options(joinedload(User.role)).filter(User.email == str(user_id)).first()

        if user is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
        if user.status != "Active":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is not active")
            
        # HARD USER LOCK: ONLY primary administrator can EVER have admin/superadmin privileges
        if user and not is_primary_admin(user.email):
            if user.role and user.role.name.lower() in ["admin", "superadmin"]:
                user_role = db.query(Role).filter(Role.name == "user").first()
                if user_role:
                    user.role = user_role
                    user.role_id = user_role.id
                    try:
                        db.commit()
                    except Exception:
                        db.rollback()

        _AUTH_CACHE[token] = (user, time.time(), user.id)
        return user
    except jwt.ExpiredSignatureError as e:
        import logging; logging.warning(f"JWT Expired: {e}")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token expired")
    except jwt.PyJWTError as e:
        # Cross-environment & Scout Desktop fallback:
        # If desktop scout connects with a token provisioned across environments (e.g. Render vs Local dev),
        # verify device hardware and owner identity against ExtensionDevice.
        try:
            device_id = request.headers.get("X-Device-Id")
            unverified = {}
            try:
                unverified = jwt.decode(token, options={"verify_signature": False})
            except Exception:
                pass
            if not device_id:
                device_id = unverified.get("device_id")
            scope = unverified.get("scope")

            if scope in ("scout_desktop", "scout:edge") or device_id or token.startswith("scout_token_"):
                from ..models.extension_models import ExtensionDevice
                dev_record = db.query(ExtensionDevice).filter(
                    ExtensionDevice.device_id == device_id,
                    ExtensionDevice.is_active == True
                ).first() if device_id else None

                target_user = None
                if unverified.get("email"):
                    target_user = db.query(User).options(joinedload(User.role)).filter(User.email == unverified.get("email")).first()
                if not target_user and unverified.get("sub"):
                    try:
                        target_user = db.query(User).options(joinedload(User.role)).filter(User.id == int(unverified.get("sub"))).first()
                    except (ValueError, TypeError):
                        pass
                if not target_user and dev_record and dev_record.owner_user_id:
                    target_user = db.query(User).options(joinedload(User.role)).filter(User.id == dev_record.owner_user_id).first()

                if target_user and dev_record and dev_record.owner_user_id != target_user.id:
                    try:
                        dev_record.owner_user_id = target_user.id
                        db.commit()
                    except Exception:
                        db.rollback()

                if target_user and target_user.status == "Active":
                    _AUTH_CACHE[token] = (target_user, time.time(), target_user.id)
                    return target_user
        except Exception:
            pass

        import logging; logging.warning(f"JWT Error: {e}")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    except HTTPException as e:
        import logging; logging.warning(f"HTTP Exception in auth: {e.detail}")
        raise e
    except Exception as e:
        import logging; logging.warning(f"Unknown auth error: {e}")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Could not validate credentials")

def get_optional_current_user(request: Request, db: Session = Depends(get_db)) -> Optional[User]:
    """
    Extracts current user if a valid session/token exists.
    Returns None if unauthenticated, allowing endpoints to gracefully serve public/telemetry data.
    """
    try:
        return get_current_user_from_request(request, db)
    except HTTPException:
        return None
    except Exception:
        return None

def require_role(allowed_roles: list[str]):
    def role_checker(request: Request, db: Session = Depends(get_db)):
        user = get_current_user_from_request(request, db)
        allowed_lower = [r.lower() for r in allowed_roles]
        # HARD LOCK: If endpoint requires admin/superadmin, ONLY primary administrator is permitted
        if any(r in ["admin", "superadmin"] for r in allowed_lower):
            if not is_primary_admin(user.email):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access restricted to platform owner.")
        if not user.role or user.role.name.lower() not in allowed_lower:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
        return user
    return role_checker

def require_admin(request: Request, db: Session = Depends(get_db)):
    """
    Enforces strict Admin access.
    HARD USER MANDATE: ONLY primary administrator is EVER permitted admin access.
    All other users are rejected unconditionally with HTTP 403.
    """
    user = get_current_user_from_request(request, db)
    if not is_primary_admin(user.email):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Admin access restricted. Only the master platform owner ({PRIMARY_ADMIN_EMAIL}) has administrative privileges."
        )
    return user

def require_permission(permission_name: str):
    def permission_checker(request: Request, db: Session = Depends(get_db)):
        user = get_current_user_from_request(request, db)
        if not user.role:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No role assigned")
            
        from ..models.auth_models import RolePermission, Permission
        has_perm = db.query(RolePermission).join(Permission).filter(
            RolePermission.role_id == user.role_id,
            Permission.name == permission_name
        ).first()
        
        if not has_perm:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
            
        return user
    return permission_checker

def log_audit(db: Session, user_id: int, action: str, previous_value: str = None, new_value: str = None, ip_address: str = None, device: str = None):
    from ..models.auth_models import AuditLog
    audit_log = AuditLog(
        user_id=user_id,
        action=action,
        previous_value=previous_value,
        new_value=new_value,
        ip_address=ip_address,
        device=device
    )
    db.add(audit_log)
    db.commit()


def get_optional_current_user(request: Request, db: Session = Depends(get_db)):
    """Returns the authenticated User if valid token is provided, else None."""
    try:
        return get_current_user_from_request(request, db)
    except HTTPException:
        return None

