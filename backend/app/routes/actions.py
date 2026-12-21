from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session
from typing import Any, Dict, Optional
from datetime import datetime, timezone
import json

from ..database import get_db
from ..models.models import ActionLog
from ..models.auth_models import User
from ..models.campaigns import Campaign
from ..services.auth_service import get_optional_current_user, require_role

router = APIRouter()


class ActionLogPayload(BaseModel):
    action_type: str
    details: Optional[Dict[str, Any]] = None
    status: str = "success"


@router.post("/log")
def log_action(payload: ActionLogPayload, request: Request, db: Session = Depends(get_db), current_user = Depends(get_optional_current_user)):
    action_type = (payload.action_type or "").strip()
    if not action_type or len(action_type) > 100:
        raise HTTPException(status_code=400, detail="Invalid action_type")
    if payload.status not in ("success", "failed", "warning"):
        raise HTTPException(status_code=400, detail="Invalid status")

    user_email = current_user.email if current_user else request.headers.get("X-User-Email", "Anonymous")
    session_id = request.headers.get("X-Session-ID")
    ip_address = request.client.host if request.client else None

    details_json = None
    if payload.details is not None:
        try:
            details_json = json.dumps(payload.details)[:5000]
        except Exception:
            raise HTTPException(status_code=400, detail="details must be JSON-serializable")

    db.add(
        ActionLog(
            user_email=user_email,
            session_id=session_id,
            action_type=action_type,
            details=details_json,
            status=payload.status,
            ip_address=ip_address,
        )
    )
    
    from ..utils.visitor_tracking import upsert_visitor_session
    upsert_visitor_session(
        db=db,
        session_id=session_id,
        ip_address=ip_address,
        user_agent_str=request.headers.get("user-agent", "")[:300],
        user_email=user_email,
        is_action=True,
        is_error=(payload.status == "failed")
    )
    
    db.commit()
    return {"ok": True}


@router.get("/team-report")
def get_team_reveal_report(
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin", "admin"])),
):
    """Lightweight on-demand admin report: reveals & campaigns per team member (0 background load)."""
    today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0).replace(tzinfo=None)

    reveal_rows = (
        db.query(
            ActionLog.user_email,
            func.count(ActionLog.id).label("reveals_total"),
            func.max(ActionLog.created_at).label("last_reveal_at"),
        )
        .filter(ActionLog.action_type == "contact_reveal")
        .group_by(ActionLog.user_email)
        .limit(200)
        .all()
    )

    today_rows = (
        db.query(
            ActionLog.user_email,
            func.count(ActionLog.id).label("reveals_today"),
        )
        .filter(ActionLog.action_type == "contact_reveal", ActionLog.created_at >= today_start)
        .group_by(ActionLog.user_email)
        .limit(200)
        .all()
    )
    today_map = {r.user_email or "Unknown": int(r.reveals_today or 0) for r in today_rows}

    camp_rows = (
        db.query(
            User.email,
            func.count(Campaign.campaign_id).label("campaigns_count"),
        )
        .join(Campaign, Campaign.user_id == User.id)
        .group_by(User.email)
        .limit(200)
        .all()
    )
    camp_map = {r.email or "Unknown": int(r.campaigns_count or 0) for r in camp_rows}

    merged = {}
    for r in reveal_rows:
        email = r.user_email or "Unknown"
        merged[email] = {
            "user_email": email,
            "reveals_today": today_map.get(email, 0),
            "reveals_total": int(r.reveals_total or 0),
            "campaigns_count": camp_map.get(email, 0),
            "last_reveal_at": r.last_reveal_at.isoformat() if r.last_reveal_at else None,
        }

    for email, count in camp_map.items():
        if email not in merged:
            merged[email] = {
                "user_email": email,
                "reveals_today": today_map.get(email, 0),
                "reveals_total": 0,
                "campaigns_count": count,
                "last_reveal_at": None,
            }

    users_list = sorted(
        merged.values(),
        key=lambda u: (u["reveals_today"], u["reveals_total"], u["campaigns_count"]),
        reverse=True,
    )

    return {
        "ok": True,
        "users": users_list,
        "totals": {
            "reveals_today": sum(u["reveals_today"] for u in users_list),
            "reveals_total": sum(u["reveals_total"] for u in users_list),
            "campaigns_count": sum(u["campaigns_count"] for u in users_list),
        },
    }

