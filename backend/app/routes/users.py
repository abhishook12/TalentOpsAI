from fastapi import APIRouter, Depends, HTTPException, Query, Body, Request, UploadFile, File
from sqlalchemy.orm import Session
from sqlalchemy import text, func
from typing import List, Optional, Dict, Any
import math
from datetime import datetime, timedelta, timezone

from ..database import get_db
from ..models.auth_models import User, Role, Session as DBSession, LoginHistory
from ..services.auth_service import require_role, get_password_hash, log_audit, get_current_user_from_request, invalidate_user_sessions_cache
from ..config import PRIMARY_ADMIN_EMAIL, is_primary_admin
from ..services.image_service import process_avatar_bytes, process_avatar_data_uri_or_bytes

router = APIRouter()

@router.get("/analytics")
def get_user_analytics(
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin", "admin"]))
):
    total_users = db.query(User).count()
    active_users = db.query(User).filter(User.status == "Active").count()
    inactive_users = db.query(User).filter(User.status == "Inactive").count()
    
    seven_days_ago = datetime.now(timezone.utc) - timedelta(days=7)
    new_users = db.query(User).filter(User.created_at >= seven_days_ago).count()
    
    return {
        "total": total_users,
        "active": active_users,
        "inactive": inactive_users,
        "new_last_7_days": new_users
    }

@router.get("")
@router.get("/")
def get_users(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    search: Optional[str] = None,
    role: Optional[str] = None,
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin", "admin"]))
):
    query = db.query(User)
    
    if search:
        search_filter = f"%{search}%"
        query = query.filter(
            (User.email.ilike(search_filter)) | 
            (User.first_name.ilike(search_filter)) | 
            (User.last_name.ilike(search_filter)) |
            (User.company.ilike(search_filter))
        )
        
    if role:
        role_record = db.query(Role).filter(Role.name == role).first()
        if role_record:
            query = query.filter(User.role_id == role_record.id)
            
    if status:
        query = query.filter(User.status == status)
        
    total_count = query.count()
    users = query.order_by(User.created_at.desc()).offset(skip).limit(limit).all()
    
    return {
        "items": [
            {
                "id": u.id,
                "email": u.email,
                "first_name": u.first_name,
                "last_name": u.last_name,
                "company": u.company,
                "country": u.country,
                "role_name": u.role.name if u.role else "user",
                "auth_provider": getattr(u, 'auth_provider', 'local'),
                "status": u.status,
                "avatar_url": u.avatar_url,
                "created_at": u.created_at,
            }
            for u in users
        ],
        "total": total_count,
        "page": math.floor(skip / limit) + 1,
        "pages": math.ceil(total_count / limit) if limit > 0 else 1
    }

@router.get("/profile")
def get_current_user_profile(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    """Returns the authenticated profile of the current active session user."""
    return {
        "id": current_user.id,
        "email": current_user.email,
        "first_name": current_user.first_name,
        "last_name": current_user.last_name,
        "company": current_user.company,
        "country": current_user.country,
        "role_name": current_user.role.name if current_user.role else "user",
        "auth_provider": getattr(current_user, 'auth_provider', 'local'),
        "status": current_user.status,
        "avatar_url": current_user.avatar_url,
        "job_title": getattr(current_user, 'job_title', None),
        "department": getattr(current_user, 'department', None),
        "phone": getattr(current_user, 'phone', None),
        "mobile": getattr(current_user, 'mobile', None),
        "work_email": getattr(current_user, 'work_email', None),
        "alt_email": getattr(current_user, 'alt_email', None),
        "timezone": getattr(current_user, 'timezone', None),
        "address": getattr(current_user, 'address', None),
        "linkedin_url": getattr(current_user, 'linkedin_url', None),
        "website": getattr(current_user, 'website', None),
        "default_sender_id": getattr(current_user, 'default_sender_id', None),
        "default_reply_to": getattr(current_user, 'default_reply_to', None),
        "signature_html": getattr(current_user, 'signature_html', None),
        "created_at": current_user.created_at,
    }


@router.get("/{user_id}")
def get_user(
    user_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin", "admin"]))
):
    u = db.query(User).filter(User.id == user_id).first()
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
        
    return {
        "id": u.id,
        "email": u.email,
        "first_name": u.first_name,
        "last_name": u.last_name,
        "company": u.company,
        "country": u.country,
        "role_name": u.role.name if u.role else "user",
        "status": u.status,
        "avatar_url": u.avatar_url,
        "created_at": u.created_at,
    }

@router.post("/")
def create_user(
    user_data: dict = Body(...),
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin", "admin"]))
):
    email = user_data.get("email")
    if not email:
        raise HTTPException(status_code=400, detail="Email is required")
        
    existing = db.query(User).filter(User.email == email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
        
    password = user_data.get("password") or "TempPass123!"
    
    role_name = user_data.get("role_name", "user")
    if role_name.lower() in ("admin", "superadmin") and not is_primary_admin(email):
        role_name = "user"
    role_record = db.query(Role).filter(Role.name == role_name).first()
    if not role_record:
        # fallback
        role_record = db.query(Role).filter(Role.name == "user").first()
        
    new_user = User(
        email=email,
        password_hash=get_password_hash(password),
        first_name=user_data.get("first_name", ""),
        last_name=user_data.get("last_name", ""),
        company=user_data.get("company", ""),
        country=user_data.get("country", ""),
        status=user_data.get("status", "Active"),
        role_id=role_record.id if role_record else None
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    
    log_audit(db, admin.id, f"Created user {new_user.email}", new_value=str(user_data))
    
    return {"status": "success", "user_id": new_user.id}

@router.put("/profile")
def update_profile(
    user_data: dict = Body(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    if "first_name" in user_data:
        current_user.first_name = user_data["first_name"]
    if "last_name" in user_data:
        current_user.last_name = user_data["last_name"]
    if "company" in user_data:
        current_user.company = user_data["company"]
    if "country" in user_data:
        current_user.country = user_data["country"]
        
    db.commit()
    log_audit(db, current_user.id, "Updated own profile", new_value="Updated")
    return {"status": "success"}

@router.put("/profile/password")
def update_password(
    password_data: dict = Body(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    current_pass = password_data.get("current_password")
    new_pass = password_data.get("new_password")
    
    if not current_pass or not new_pass:
        raise HTTPException(status_code=400, detail="Missing passwords")
        
    # Verify current password
    from ..services.auth_service import verify_password, get_password_hash
    if not current_user.password_hash:
        raise HTTPException(status_code=400, detail="Cannot change password for OAuth-only account")
        
    if not verify_password(current_pass, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Incorrect current password")
        
    current_user.password_hash = get_password_hash(new_pass)
    db.commit()
    log_audit(db, current_user.id, "Changed own password")
    return {"status": "success"}

@router.put("/{user_id}")
def update_user(
    user_id: int,
    user_data: dict = Body(...),
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin", "admin"]))
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    if "first_name" in user_data:
        user.first_name = user_data["first_name"]
    if "last_name" in user_data:
        user.last_name = user_data["last_name"]
    if "company" in user_data:
        user.company = user_data["company"]
    if "country" in user_data:
        user.country = user_data["country"]
        
    db.commit()
    log_audit(db, admin.id, f"Updated user {user.email}", new_value=str(user_data))
    return {"status": "success"}

@router.put("/{user_id}/status")
def update_user_status(
    user_id: int,
    status_data: dict = Body(...),
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin", "admin"]))
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    if "status" in status_data:
        user.status = status_data["status"]
        
    if "role_name" in status_data:
        requested_role = status_data["role_name"]
        if requested_role.lower() in ("admin", "superadmin") and not is_primary_admin(user.email):
            raise HTTPException(status_code=403, detail=f"Administrative roles are strictly restricted to the platform owner ({PRIMARY_ADMIN_EMAIL}).")
        role = db.query(Role).filter(Role.name == requested_role).first()
        if not role:
            raise HTTPException(status_code=400, detail="Invalid role")
        user.role_id = role.id
        
    db.commit()
    log_audit(db, admin.id, f"Updated status/role for {user.email}", new_value=str(status_data))
    return {"status": "success", "user_id": user_id}

@router.delete("/{user_id}")
def delete_user(
    user_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin", "admin"]))
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    if is_primary_admin(user.email):
        raise HTTPException(status_code=403, detail="The primary administrator account cannot be deleted.")

    # Soft delete
    user.status = "Deleted"
    # Invalidate sessions and cache
    db.query(DBSession).filter(DBSession.user_id == user_id).update({"is_active": False})
    db.commit()
    invalidate_user_sessions_cache(user_id)
    log_audit(db, admin.id, f"Deleted user {user.email}")
    return {"status": "success"}

@router.post("/{user_id}/force-logout")
def force_logout_user(
    user_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin", "admin"]))
):
    sessions = db.query(DBSession).filter(DBSession.user_id == user_id).all()
    for s in sessions:
        s.is_active = False
    db.commit()
    invalidate_user_sessions_cache(user_id)
    log_audit(db, admin.id, f"Force logged out user {user_id}")
    return {"status": "success", "message": f"Logged out user {user_id}"}

@router.get("/{user_id}/sessions")
def get_user_sessions(
    user_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin", "admin"]))
):
    sessions = db.query(DBSession).filter(DBSession.user_id == user_id).order_by(DBSession.created_at.desc()).limit(20).all()
    return [
        {
            "id": s.id,
            "device": s.device,
            "browser": s.browser,
            "ip_address": s.ip_address,
            "created_at": s.created_at,
            "expires_at": s.expires_at,
            "is_active": s.is_active
        }
        for s in sessions
    ]

@router.get("/{user_id}/login-history")
def get_user_login_history(
    user_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin", "admin"]))
):
    history = db.query(LoginHistory).filter(LoginHistory.user_id == user_id).order_by(LoginHistory.timestamp.desc()).limit(50).all()
    return [
        {
            "id": h.id,
            "status": h.status,
            "reason": h.reason,
            "ip_address": h.ip_address,
            "browser": h.browser,
            "os": h.os,
            "timestamp": h.timestamp
        }
        for h in history
    ]

@router.post("/bulk-action")
def bulk_user_action(
    payload: dict = Body(...),
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin"]))
):
    user_ids = payload.get("user_ids", [])
    action = payload.get("action")
    value = payload.get("value")
    
    if not user_ids or not action:
        raise HTTPException(status_code=400, detail="user_ids and action are required")
        
    users = db.query(User).filter(User.id.in_(user_ids)).all()
    
    count = 0
    for user in users:
        if action == "status":
            user.status = value
            count += 1
        elif action == "role":
            role = db.query(Role).filter(Role.name == value).first()
            if role:
                user.role_id = role.id
                count += 1
        elif action == "delete":
            user.status = "Deleted"
            count += 1
            
    db.commit()
    log_audit(db, admin.id, f"Bulk action {action} on {len(users)} users", new_value=str(value))
    return {"status": "success", "updated": count}


@router.post("/{user_id}/avatar")
async def update_user_avatar(
    user_id: int,
    request: Request,
    file: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin", "admin"]))
):
    """
    Upload or update avatar photo for a specific user.
    Admin endpoint allowing direct photo upload from PC or base64 JSON payload.
    """
    target_user = db.query(User).filter(User.id == user_id).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")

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
        try:
            body = await request.json()
            raw = body.get("avatar_data") or body.get("avatar_url")
            if raw:
                data_uri = process_avatar_data_uri_or_bytes(raw)
        except Exception:
            pass

    if not data_uri:
        raise HTTPException(status_code=400, detail="No valid image file or image data provided")

    target_user.avatar_url = data_uri
    db.commit()
    db.refresh(target_user)
    invalidate_user_sessions_cache(target_user.id)
    log_audit(db, admin.id, f"Updated avatar photo for user {target_user.email} (ID {target_user.id})")

    return {
        "success": True,
        "user_id": target_user.id,
        "avatar_url": target_user.avatar_url,
        "message": "User profile photo updated successfully"
    }


@router.delete("/{user_id}/avatar")
def remove_user_avatar(
    user_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin", "admin"]))
):
    """
    Remove avatar photo for a specific user.
    """
    target_user = db.query(User).filter(User.id == user_id).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")

    target_user.avatar_url = None
    db.commit()
    db.refresh(target_user)
    invalidate_user_sessions_cache(target_user.id)
    log_audit(db, admin.id, f"Removed avatar photo for user {target_user.email} (ID {target_user.id})")

    return {
        "success": True,
        "user_id": target_user.id,
        "avatar_url": None,
        "message": "User profile photo removed successfully"
    }


