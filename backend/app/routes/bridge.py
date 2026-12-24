from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, Request
from sqlalchemy.orm import Session
from typing import List, Dict, Any
from pydantic import BaseModel
from datetime import datetime, timezone, timedelta
import time
import os
import json
from ..database import get_db
from ..models.auth_models import User, UserBridgeStatus, ConnectedEmailAccount
from ..services.auth_service import get_current_user_from_request, get_optional_current_user
from ..config import IS_PRODUCTION, PRIMARY_ADMIN_EMAIL
from ..models.campaigns import EmailLog, EmailLogStatus, Campaign, CampaignRecruiter, CampaignStatus, CampaignRecruiterStatus

router = APIRouter()

class BridgeResult(BaseModel):
    log_id: int
    success: bool
    error: str = None

class BridgeResultsPayload(BaseModel):
    results: List[BridgeResult]

class AuthBypassPayload(BaseModel):
    email: str
    admin_password: str

@router.post("/auth-bypass")
def bridge_auth_bypass(payload: AuthBypassPayload, request: Request, db: Session = Depends(get_db)):
    """Generate a token for a specific user with admin authorization only."""
    from ..services.auth_service import create_access_token
    from ..config import IS_PRODUCTION, ADMIN_PASSWORD
    client_host = request.client.host if request.client else ""
    if IS_PRODUCTION or client_host not in {"127.0.0.1", "::1", "localhost"}:
        raise HTTPException(status_code=404, detail="Not found")
    if not ADMIN_PASSWORD or payload.admin_password != ADMIN_PASSWORD:
        raise HTTPException(status_code=403, detail="Invalid administrator credentials")
    user = db.query(User).filter(User.email == payload.email).first()
    if not user:
        raise HTTPException(status_code=404, detail=f"No user found with email: {payload.email}")
    
    from datetime import timedelta, timezone
    access_token_expires = timedelta(hours=1)
    access_token = create_access_token(
        data={"sub": str(user.id)}, expires_delta=access_token_expires
    )
    return {"token": access_token}


class HeartbeatPayload(BaseModel):
    uptime_seconds: int = 0
    consecutive_errors: int = 0
    version: str = None
    diagnostics_json: str = None

@router.post("/heartbeat")
def bridge_heartbeat(payload: HeartbeatPayload = None, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    """Register that the bridge is alive and store diagnostics."""
    try:
        status_record = db.query(UserBridgeStatus).filter(UserBridgeStatus.user_id == current_user.id).first()
        if not status_record:
            status_record = UserBridgeStatus(user_id=current_user.id)
            db.add(status_record)
        
        status_record.status = "online"
        status_record.last_heartbeat = datetime.now(timezone.utc)
        if payload:
            status_record.uptime_seconds = payload.uptime_seconds
            status_record.consecutive_errors = payload.consecutive_errors
            if payload.version:
                status_record.version = payload.version
            if payload.diagnostics_json:
                status_record.diagnostics_json = payload.diagnostics_json
            
        db.commit()
        return {"status": "ok"}
    except Exception as e:
        return {"status": "error", "detail": str(e)}

@router.get("/status")
def get_bridge_status(db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    # Find any active connected account
    outlook_account = db.query(ConnectedEmailAccount).filter(
        ConnectedEmailAccount.user_id == current_user.id,
        ConnectedEmailAccount.status == "connected"
    ).first() or db.query(ConnectedEmailAccount).filter(
        ConnectedEmailAccount.user_id == current_user.id
    ).first()
    connected_email = outlook_account.email_address if outlook_account and outlook_account.status == "connected" else None

    # Auto-synchronize UserBridgeStatus to 'online' if user has a connected account
    status_record = db.query(UserBridgeStatus).filter(UserBridgeStatus.user_id == current_user.id).first()
    if outlook_account and outlook_account.status == "connected":
        if not status_record:
            status_record = UserBridgeStatus(user_id=current_user.id, status='online', last_heartbeat=datetime.now(timezone.utc))
            db.add(status_record)
            db.commit()
            db.refresh(status_record)
        elif status_record.status != 'online':
            status_record.status = 'online'
            status_record.last_heartbeat = datetime.now(timezone.utc)
            db.commit()
            db.refresh(status_record)
    
    # Calculate queue statistics
    from ..models.campaigns import Campaign, EmailLog, EmailLogStatus
    
    # Pending: sending via outlook_bridge and not yet accepted
    pending = db.query(EmailLog).join(Campaign, EmailLog.campaign_id == Campaign.campaign_id).filter(
        Campaign.user_id == current_user.id, 
        EmailLog.sent_via == "outlook_bridge",
        EmailLog.outlook_accepted == None
    ).count()
    
    # Sent: delivered via outlook_bridge
    sent = db.query(EmailLog).join(Campaign, EmailLog.campaign_id == Campaign.campaign_id).filter(
        Campaign.user_id == current_user.id, 
        EmailLog.sent_via == "outlook_bridge",
        EmailLog.status == EmailLogStatus.delivered.value
    ).count()
    
    # Failed: failed via outlook_bridge
    failed = db.query(EmailLog).join(Campaign, EmailLog.campaign_id == Campaign.campaign_id).filter(
        Campaign.user_id == current_user.id, 
        EmailLog.sent_via == "outlook_bridge",
        EmailLog.status == EmailLogStatus.failed.value
    ).count()

    stats = {
        "pending": pending,
        "sent": sent,
        "failed": failed
    }

    if not status_record:
        return {"status": "offline", "message": "Bridge not configured", "connected_email": connected_email, "stats": stats}
    
    # Removed auto-offline timeout logic to maintain persistent connection
    
    return {
        "status": status_record.status,
        "last_heartbeat": status_record.last_heartbeat.isoformat() if status_record.last_heartbeat else None,
        "uptime_seconds": status_record.uptime_seconds,
        "last_successful_email_at": status_record.last_successful_email_at.isoformat() if status_record.last_successful_email_at else None,
        "consecutive_errors": status_record.consecutive_errors,
        "version": status_record.version,
        "diagnostics_json": status_record.diagnostics_json,
        "connected_email": outlook_account.email_address if outlook_account else current_user.email,
        "stats": stats
    }


from ..models.auth_models import User, UserBridgeStatus
from ..models.campaigns import EmailLog, EmailLogStatus, CampaignRecruiter, CampaignRecruiterStatus, Campaign, CampaignStatus
from datetime import datetime

def _utcnow():
    return datetime.now(timezone.utc)

@router.post("/results")
def post_bridge_results(payload: BridgeResultsPayload, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    """Receive results from the bridge."""
    campaign_ids_to_check = set()
    for res in payload.results:
        log = db.query(EmailLog).join(Campaign).filter(Campaign.user_id == current_user.id, EmailLog.log_id == res.log_id).first()
        if log:
            campaign_ids_to_check.add(log.campaign_id)
            log.body_html = None  # Free the full-body payload once terminal (Supabase 500MB free tier)
            recipient = db.query(CampaignRecruiter).join(Campaign).filter(Campaign.user_id == current_user.id, CampaignRecruiter.campaign_recruiter_id == log.campaign_recruiter_id).first()
            if res.success:
                log.outlook_accepted = True
                log.status = EmailLogStatus.delivered.value
                log.delivered_at = datetime.now(timezone.utc)
                if recipient:
                    recipient.status = CampaignRecruiterStatus.sent.value
                    recipient.last_sent_at = datetime.now(timezone.utc)
                    recipient.sent_count += 1
                
                try:
                    from ..services.mailintel_engine import process_delivery_event
                    process_delivery_event(db, log.recipient_email, 'delivered', log.campaign_id)
                except Exception as e:
                    print("MAILINTEL Delivery Error:", e)

                # Update bridge status
                status_record = db.query(UserBridgeStatus).filter(UserBridgeStatus.user_id == current_user.id).first()
                if status_record:
                    status_record.last_successful_email_at = datetime.now(timezone.utc)
                    status_record.consecutive_errors = 0
            else:
                log.outlook_accepted = False
                log.status = EmailLogStatus.failed.value
                log.error_message = res.error
                log.failed_at = datetime.now(timezone.utc)
                if recipient:
                    recipient.retry_count += 1
                    recipient.last_error = res.error
                    if recipient.retry_count >= recipient.max_retries:
                        recipient.status = CampaignRecruiterStatus.failed.value
                        try:
                            from ..services.mailintel_engine import process_delivery_event
                            process_delivery_event(db, log.recipient_email, 'hard_bounce', log.campaign_id, res.error)
                        except Exception as e:
                            print("MAILINTEL Bounce Error:", e)
                    else:
                        recipient.status = CampaignRecruiterStatus.retrying.value
                        try:
                            from ..services.mailintel_engine import process_delivery_event
                            process_delivery_event(db, log.recipient_email, 'soft_bounce', log.campaign_id, res.error)
                        except Exception as e:
                            print("MAILINTEL Bounce Error:", e)
    db.commit()
    
    # (Import moved to module level)
    for cid in campaign_ids_to_check:
        non_terminal = db.query(CampaignRecruiter).filter(
            CampaignRecruiter.campaign_id == cid,
            ~CampaignRecruiter.status.in_([
                CampaignRecruiterStatus.sent.value,
                CampaignRecruiterStatus.failed.value,
                CampaignRecruiterStatus.cancelled.value,
                CampaignRecruiterStatus.delivered.value,
                CampaignRecruiterStatus.opened.value,
                CampaignRecruiterStatus.replied.value,
                CampaignRecruiterStatus.bounced.value
            ])
        ).count()
        if non_terminal == 0:
            campaign = db.query(Campaign).filter(Campaign.user_id == current_user.id, Campaign.campaign_id == cid).first()
            if campaign and campaign.status in [CampaignStatus.active.value, "active", "sending"]:
                campaign.status = CampaignStatus.completed.value
    db.commit()

    return {"status": "ok"}


from fastapi.responses import RedirectResponse, HTMLResponse
import urllib.parse
import jwt
from datetime import datetime, timedelta
from ..services.auth_service import SECRET_KEY, ALGORITHM

MOCK_OAUTH = os.getenv("MOCK_OAUTH", "False").lower() in ("true", "1", "yes")

def _get_msal_config():
    """Read Microsoft OAuth settings dynamically so .env updates and import order never leave 'replace_me'."""
    cid = (os.getenv("MSAL_CLIENT_ID") or "").strip()
    csec = (os.getenv("MSAL_CLIENT_SECRET") or "").strip()
    tid = (os.getenv("MSAL_TENANT_ID") or "common").strip() or "common"
    if not cid or cid == "replace_me":
        try:
            from dotenv import load_dotenv
            env_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".env"))
            if os.path.exists(env_path):
                load_dotenv(env_path, override=False)
                cid = (os.getenv("MSAL_CLIENT_ID") or "").strip()
                csec = (os.getenv("MSAL_CLIENT_SECRET") or "").strip()
                tid = (os.getenv("MSAL_TENANT_ID") or "common").strip() or "common"
        except Exception:
            pass
    return cid, csec, tid

def _get_msal_redirect_uri(request=None):
    """Auto-detect the correct redirect URI based on request origin or env var."""
    explicit = os.getenv("MSAL_REDIRECT_URI")
    if explicit:
        return explicit
    # Auto-detect from request
    if request:
        scheme = request.headers.get("x-forwarded-proto", request.url.scheme)
        host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
        return f"{scheme}://{host}/bridge/oauth/callback"
    return "http://localhost:8000/bridge/oauth/callback"

@router.get('/oauth/login')
def bridge_oauth_login(request: Request, redirect_uri: str = '/profile?bridge=connected', popup: str = 'false',
                       current_user: User = Depends(get_optional_current_user), db: Session = Depends(get_db)):
    """Initiate Microsoft OAuth. Accepts token via ?token= query param (popup flow) or Authorization header."""
    # If session auth failed, try to extract user_id directly from the raw JWT token param or bypass token
    user_id = None
    if current_user:
        user_id = current_user.id
    else:
        raw_token = request.query_params.get("token", "")
        if raw_token and raw_token not in ("null", "undefined", ""):
            if raw_token == "legacy_admin_bypass_token":
                if IS_PRODUCTION:
                    raise HTTPException(status_code=403, detail="Legacy bypass token is strictly disabled in production")
                admin_user = db.query(User).filter(User.email == PRIMARY_ADMIN_EMAIL).first()
                if admin_user:
                    user_id = admin_user.id
            else:
                try:
                    # Decode without DB lookup — we only need user_id to build state
                    payload = jwt.decode(raw_token, SECRET_KEY, algorithms=[ALGORITHM])
                    user_id = payload.get("sub") or payload.get("user_id")
                    if user_id:
                        user_id = int(user_id)
                except Exception:
                    pass

    if not user_id:
        return HTMLResponse(content="""
        <html><head><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#1a1a2e;color:#fff}
        div{max-width:440px;text-align:center;padding:40px}.icon{font-size:48px;margin-bottom:16px}h2{color:#ff6b6b;margin-bottom:8px}
        p{color:#a0a0b0;line-height:1.6;font-size:14px}button{margin-top:20px;padding:10px 24px;background:#0078D4;color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:14px}</style></head>
        <body><div><div class="icon">🔒</div><h2>Session Required</h2>
        <p>Please log into TalentOps first, then try connecting your Outlook account again.</p>
        <button onclick="window.close()">Close Window</button></div></body></html>
        """, status_code=401)

    msal_redirect = _get_msal_redirect_uri(request)
    # Generate secure state token
    state_payload = {
        "user_id": user_id,
        "redirect_uri": redirect_uri,
        "popup": popup,
        "exp": datetime.now(timezone.utc) + timedelta(minutes=15)
    }
    state = jwt.encode(state_payload, SECRET_KEY, algorithm=ALGORITHM)
    
    if MOCK_OAUTH:
        # Mock redirect directly to callback with a fake auth code
        return RedirectResponse(url=f'/bridge/oauth/callback?code=mock_auth_code_123&state={state}')

    msal_client_id, msal_client_secret, msal_tenant_id = _get_msal_config()
    if not msal_client_id or msal_client_id == "replace_me" or not msal_client_secret or msal_client_secret == "replace_me":
        return HTMLResponse(content="""
        <html><head><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#1a1a2e;color:#fff}
        div{max-width:460px;text-align:center;padding:40px}.icon{font-size:48px;margin-bottom:16px}h2{color:#ff6b6b;margin-bottom:8px}
        p{color:#a0a0b0;line-height:1.6;font-size:14px}button{margin-top:20px;padding:10px 24px;background:#0078D4;color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:14px}</style></head>
        <body><div><div class="icon">⚙️</div><h2>Outlook OAuth Not Configured</h2>
        <p>Microsoft Outlook OAuth credentials (MSAL_CLIENT_ID and MSAL_CLIENT_SECRET) are not configured on this server. Please add them in your server environment variables, or use Local Desktop Outlook.</p>
        <button onclick="window.close()">Close Window</button></div></body></html>
        """, status_code=503)

    msal_url = f"https://login.microsoftonline.com/{msal_tenant_id}/oauth2/v2.0/authorize?client_id={msal_client_id}&response_type=code&redirect_uri={urllib.parse.quote(msal_redirect)}&scope=Mail.Send%20Mail.ReadWrite%20offline_access%20User.Read&prompt=consent&state={state}"
    return RedirectResponse(url=msal_url)

@router.get('/oauth/callback')
def bridge_oauth_callback(request: Request, code: str = None, state: str = None, error: str = None, error_description: str = None, db: Session = Depends(get_db)):
    """Handle Microsoft OAuth callback after user authorizes."""
    if error:
        # Show a proper error page with details from Microsoft
        desc = error_description or error
        return HTMLResponse(content=f"""
        <html><head><style>body{{font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#1a1a2e;color:#fff}}div{{max-width:480px;text-align:center;padding:40px}}.icon{{font-size:48px;margin-bottom:16px}}h2{{color:#ff6b6b;margin-bottom:8px}}p{{color:#a0a0b0;line-height:1.6;font-size:14px}}button{{margin-top:20px;padding:10px 24px;background:#0078D4;color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:14px}}</style></head>
        <body><div><div class="icon">⚠️</div><h2>Connection Failed</h2><p>{desc}</p><button onclick="window.close()">Close Window</button></div></body></html>
        """, status_code=400)
    if not code or not state:
        return HTMLResponse(content="<html><body><h2>Missing OAuth Parameters</h2></body></html>", status_code=400)
        
    try:
        payload = jwt.decode(state, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = payload.get("user_id")
        redirect_uri = payload.get("redirect_uri", "/profile?bridge=connected")
        popup = payload.get("popup", "false")
    except Exception as e:
        return HTMLResponse(content="<html><body><h2>Invalid State Token</h2></body></html>", status_code=400)

    import requests
    
    # 1. Exchange code for tokens
    access_token = "mock_access_token_abc123"
    refresh_token = "mock_refresh_token_xyz890"
    user_record = db.query(User).filter(User.id == user_id).first()
    connected_email = user_record.email if user_record else f"user_{user_id}@outlook.com"
    
    if not MOCK_OAUTH:
        msal_client_id, msal_client_secret, msal_tenant_id = _get_msal_config()
        msal_redirect = _get_msal_redirect_uri(request)
        token_url = f"https://login.microsoftonline.com/{msal_tenant_id}/oauth2/v2.0/token"
        token_data = {
            "client_id": msal_client_id,
            "client_secret": msal_client_secret,
            "code": code,
            "redirect_uri": msal_redirect,
            "grant_type": "authorization_code"
        }
        try:
            r = requests.post(token_url, data=token_data)
            r.raise_for_status()
            token_json = r.json()
            access_token = token_json["access_token"]
            refresh_token = token_json.get("refresh_token")
            
            # Fetch user email
            headers = {"Authorization": f"Bearer {access_token}"}
            me_r = requests.get("https://graph.microsoft.com/v1.0/me", headers=headers)
            me_r.raise_for_status()
            me_data = me_r.json()
            
            # Personal MS accounts return proxy addresses like outlook_7A059DD98AD2C46D@outlook.com
            # Try multiple fields in priority order to find the real email
            candidate = me_data.get("mail") or ""
            upn = me_data.get("userPrincipalName") or ""
            other_mails = me_data.get("otherMails") or []
            
            if candidate and not candidate.startswith("outlook_"):
                connected_email = candidate
            elif other_mails and not other_mails[0].startswith("outlook_"):
                connected_email = other_mails[0]
            elif upn and not upn.startswith("outlook_"):
                connected_email = upn
            else:
                # All Graph fields are proxy addresses — use the user's registered TalentOps email
                user = db.query(User).filter(User.id == user_id).first()
                connected_email = user.email if user else (candidate or upn)
        except requests.exceptions.ConnectionError:
            return HTMLResponse(content=f"""
            <html><head><style>body{{font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#1a1a2e;color:#fff}}div{{max-width:480px;text-align:center;padding:40px}}.icon{{font-size:48px;margin-bottom:16px}}h2{{color:#ff6b6b;margin-bottom:8px}}p{{color:#a0a0b0;line-height:1.6;font-size:14px}}button{{margin-top:20px;padding:10px 24px;background:#0078D4;color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:14px}}</style></head>
            <body><div><div class="icon">🌐</div><h2>Network Error</h2><p>Could not reach Microsoft servers. Please check your internet connection and try again.</p><button onclick="window.close()">Close Window</button></div></body></html>
            """, status_code=502)
        except Exception as e:
            error_msg = str(e)
            # Parse common Microsoft errors for user-friendly messages
            if "AADSTS50011" in error_msg:
                friendly = "The redirect URL does not match the one configured in Azure. Contact your administrator."
            elif "AADSTS700016" in error_msg:
                friendly = "The application is not registered in Azure AD. Contact your administrator."
            elif "AADSTS65001" in error_msg:
                friendly = "Your organization's admin needs to grant consent for TalentOps to access Outlook."
            elif "AADSTS7000218" in error_msg:
                friendly = "The request must include a client_secret. The Azure app may need reconfiguration."
            else:
                friendly = error_msg
            return HTMLResponse(content=f"""
            <html><head><style>body{{font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#1a1a2e;color:#fff}}div{{max-width:480px;text-align:center;padding:40px}}.icon{{font-size:48px;margin-bottom:16px}}h2{{color:#ff6b6b;margin-bottom:8px}}p{{color:#a0a0b0;line-height:1.6;font-size:14px}}pre{{background:#0d0d1a;padding:12px;border-radius:8px;font-size:11px;overflow-x:auto;text-align:left;color:#888;margin-top:12px}}button{{margin-top:20px;padding:10px 24px;background:#0078D4;color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:14px}}</style></head>
            <body><div><div class="icon">⚠️</div><h2>Token Exchange Failed</h2><p>{friendly}</p><button onclick="window.close()">Close Window</button></div></body></html>
            """, status_code=400)
    else:
        user = db.query(User).filter(User.id == user_id).first()
    # 3. Upsert ConnectedEmailAccount — migrate any existing outlook_ proxy record too
    user = db.query(User).filter(User.id == user_id).first()
    display_name = me_data.get("displayName") if 'me_data' in locals() else None
    if not display_name and user:
        display_name = f"{user.first_name or ''} {user.last_name or ''}".strip() or None

    # Find existing record — check by real email first, then by any microsoft proxy for this user
    outlook_account = db.query(ConnectedEmailAccount).filter(
        ConnectedEmailAccount.user_id == user_id,
        ConnectedEmailAccount.provider == "microsoft",
        ConnectedEmailAccount.email_address == connected_email
    ).first()

    if not outlook_account:
        # Check if there's a proxy/shadow alias record to MIGRATE instead of creating a new one
        proxy_account = db.query(ConnectedEmailAccount).filter(
            ConnectedEmailAccount.user_id == user_id,
            ConnectedEmailAccount.provider == "microsoft",
            ConnectedEmailAccount.email_address.like("outlook_%")
        ).first()
        if proxy_account:
            # Migrate the proxy record in-place: update email to the real address
            logger.info(f"[OAUTH] Migrating shadow alias {proxy_account.email_address} -> {connected_email}")
            proxy_account.email_address = connected_email
            outlook_account = proxy_account
        else:
            # Brand new account
            outlook_account = ConnectedEmailAccount(user_id=user_id, provider="microsoft", email_address=connected_email)
            db.add(outlook_account)

    # Purge any REMAINING orphaned outlook_ proxy records (e.g. duplicates from earlier bugs)
    orphans = db.query(ConnectedEmailAccount).filter(
        ConnectedEmailAccount.user_id == user_id,
        ConnectedEmailAccount.provider == "microsoft",
        ConnectedEmailAccount.email_address.like("outlook_%"),
        ConnectedEmailAccount.email_address != connected_email
    ).all()
    for orphan in orphans:
        logger.info(f"[OAUTH] Deleting orphaned proxy account {orphan.email_address}")
        # If user's default was pointing to this orphan, clear it so we can reassign below
        if user and user.default_sender_id == orphan.account_id:
            user.default_sender_id = None
        db.delete(orphan)

    outlook_account.email_address = connected_email
    outlook_account.display_name = display_name or outlook_account.display_name
    outlook_account.access_token = access_token
    outlook_account.refresh_token = refresh_token
    outlook_account.status = "connected"
    outlook_account.last_synced_at = datetime.now(timezone.utc)
    db.flush()

    # Always promote the real-email account as the user's default sender
    if user:
        user.default_sender_id = outlook_account.account_id
    
    # 4. Upsert UserBridgeStatus (mark online immediately since server IS the bridge now)
    status_record = db.query(UserBridgeStatus).filter(UserBridgeStatus.user_id == user_id).first()
    if not status_record:
        status_record = UserBridgeStatus(user_id=user_id)
        db.add(status_record)
    
    status_record.status = 'online'
    status_record.last_heartbeat = datetime.now(timezone.utc)
    try:
        db.commit()
    except Exception as e:
        db.rollback()
        import traceback
        err_str = traceback.format_exc()
        return HTMLResponse(content=f"<html><body><h2>Database Error in Bridge</h2><pre>{err_str}</pre></body></html>", status_code=500)
    
    if popup == 'true':
        return HTMLResponse(content="<html><script>window.opener.postMessage('oauth_success', '*'); window.close();</script><body style='font-family:sans-serif;text-align:center;padding:50px;'><h2>Connection Successful!</h2><p>This window will close automatically.</p></body></html>")
        
    # Redirect back to frontend profile
    return RedirectResponse(url=redirect_uri)


@router.post("/heal-proxy-accounts")
def heal_proxy_accounts(db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    """
    Auto-heal outlook_ proxy email addresses stored in ConnectedEmailAccount.
    Re-fetches the real email from Microsoft Graph /me using the stored access token.
    Call this once after reconnecting — also runs automatically on each OAuth callback.
    """
    import requests as req_lib
    proxy_accounts = db.query(ConnectedEmailAccount).filter(
        ConnectedEmailAccount.user_id == current_user.id,
        ConnectedEmailAccount.provider == "microsoft",
        ConnectedEmailAccount.email_address.like("outlook_%")
    ).all()

    if not proxy_accounts:
        return {"status": "ok", "message": "No proxy accounts found — already clean", "healed": 0}

    healed = []
    for acct in proxy_accounts:
        if not acct.access_token:
            continue
        try:
            headers = {"Authorization": f"Bearer {acct.access_token}"}
            me_resp = req_lib.get("https://graph.microsoft.com/v1.0/me", headers=headers, timeout=8)
            if me_resp.status_code == 401:
                # Token expired — skip, user will re-auth
                continue
            me_resp.raise_for_status()
            me_data = me_resp.json()

            candidate = me_data.get("mail") or ""
            upn = me_data.get("userPrincipalName") or ""
            other_mails = me_data.get("otherMails") or []

            real_email = None
            if candidate and not candidate.lower().startswith("outlook_"):
                real_email = candidate
            elif other_mails and not other_mails[0].lower().startswith("outlook_"):
                real_email = other_mails[0]
            elif upn and not upn.lower().startswith("outlook_"):
                real_email = upn
            else:
                # Fall back to TalentOps account email
                real_email = current_user.email

            if real_email and real_email != acct.email_address:
                old_addr = acct.email_address
                acct.email_address = real_email
                display_name = me_data.get("displayName")
                if display_name:
                    acct.display_name = display_name
                # Update default_sender_id if pointing to this record
                if current_user.default_sender_id == acct.account_id:
                    pass  # already pointing to right account_id, just email updated
                healed.append({"old": old_addr, "new": real_email})

        except Exception as e:
            logger.warning(f"[HEAL] Failed to heal account {acct.account_id}: {e}")
            continue

    # Promote real-email account as default if user's default is still a proxy
    user_default = db.query(ConnectedEmailAccount).filter(
        ConnectedEmailAccount.account_id == current_user.default_sender_id
    ).first() if current_user.default_sender_id else None
    if not user_default or user_default.email_address.lower().startswith("outlook_"):
        clean_acc = db.query(ConnectedEmailAccount).filter(
            ConnectedEmailAccount.user_id == current_user.id,
            ConnectedEmailAccount.status == "connected",
            ~ConnectedEmailAccount.email_address.like("outlook_%")
        ).first()
        if clean_acc:
            current_user.default_sender_id = clean_acc.account_id

    db.commit()
    return {"status": "ok", "healed": len(healed), "details": healed}




# ---------------------------------------------------------
# GOOGLE OAUTH
# ---------------------------------------------------------
def _get_google_config():
    """Read Google OAuth settings dynamically so .env updates and import order never leave empty values."""
    cid = (os.getenv("GOOGLE_CLIENT_ID") or "").strip()
    csec = (os.getenv("GOOGLE_CLIENT_SECRET") or "").strip()
    if not cid or not csec:
        try:
            from dotenv import load_dotenv
            env_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".env"))
            if os.path.exists(env_path):
                load_dotenv(env_path, override=False)
                cid = (os.getenv("GOOGLE_CLIENT_ID") or "").strip()
                csec = (os.getenv("GOOGLE_CLIENT_SECRET") or "").strip()
        except Exception:
            pass
    return cid, csec

def _get_google_redirect_uri(request=None):
    """Auto-detect the correct redirect URI based on request origin or env var."""
    explicit = os.getenv("GOOGLE_REDIRECT_URI")
    if explicit:
        return explicit
    if request:
        scheme = request.headers.get("x-forwarded-proto", request.url.scheme)
        host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
        return f"{scheme}://{host}/bridge/google/callback"
    return "http://localhost:8000/bridge/google/callback"

@router.get("/google/login")
def bridge_google_login(request: Request, redirect_uri: str = "/settings?tab=api", popup: str = "false",
                        current_user: User = Depends(get_optional_current_user), db: Session = Depends(get_db)):
    """Initiate Google OAuth. Accepts token via ?token= query param (popup flow) or Authorization header."""
    # If session auth failed, try to extract user_id directly from the raw JWT token param or bypass token
    user_id = None
    if current_user:
        user_id = current_user.id
    else:
        raw_token = request.query_params.get("token", "")
        if raw_token and raw_token not in ("null", "undefined", ""):
            if raw_token == "legacy_admin_bypass_token":
                if IS_PRODUCTION:
                    raise HTTPException(status_code=403, detail="Legacy bypass token is strictly disabled in production")
                admin_user = db.query(User).filter(User.email == PRIMARY_ADMIN_EMAIL).first()
                if admin_user:
                    user_id = admin_user.id
            else:
                try:
                    payload_raw = jwt.decode(raw_token, SECRET_KEY, algorithms=[ALGORITHM])
                    user_id = payload_raw.get("sub") or payload_raw.get("user_id")
                    if user_id:
                        user_id = int(user_id)
                except Exception:
                    pass

    if not user_id:
        return HTMLResponse(content="""
        <html><head><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#1a1a2e;color:#fff}
        div{max-width:440px;text-align:center;padding:40px}.icon{font-size:48px;margin-bottom:16px}h2{color:#ff6b6b;margin-bottom:8px}
        p{color:#a0a0b0;line-height:1.6;font-size:14px}button{margin-top:20px;padding:10px 24px;background:#ea4335;color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:14px}</style></head>
        <body><div><div class="icon">🔒</div><h2>Session Required</h2>
        <p>Please log into TalentOps first, then try connecting your Gmail account again.</p>
        <button onclick="window.close()">Close Window</button></div></body></html>
        """, status_code=401)

    state_payload = {
        "user_id": user_id,
        "redirect_uri": redirect_uri,
        "popup": popup,
        "exp": datetime.now(timezone.utc) + timedelta(minutes=15)
    }
    state = jwt.encode(state_payload, SECRET_KEY, algorithm=ALGORITHM)
    
    if MOCK_OAUTH:
        return RedirectResponse(url=f'/bridge/google/callback?code=mock_google_code&state={state}')

    google_client_id, google_client_secret = _get_google_config()
    if not google_client_id or google_client_id == "replace_me" or not google_client_secret or google_client_secret == "replace_me":
        return HTMLResponse(content="""
        <html><head><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#1a1a2e;color:#fff}
        div{max-width:460px;text-align:center;padding:40px}.icon{font-size:48px;margin-bottom:16px}h2{color:#ff6b6b;margin-bottom:8px}
        p{color:#a0a0b0;line-height:1.6;font-size:14px}button{margin-top:20px;padding:10px 24px;background:#ea4335;color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:14px}</style></head>
        <body><div><div class="icon">⚙️</div><h2>Gmail OAuth Not Configured</h2>
        <p>Google Gmail OAuth credentials (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET) are not configured on this server. Please add them in your server environment variables.</p>
        <button onclick="window.close()">Close Window</button></div></body></html>
        """, status_code=503)

    google_redirect = _get_google_redirect_uri(request)
    # Request gmail.send for sending, plus standard email/profile
    scope = urllib.parse.quote("https://www.googleapis.com/auth/gmail.send email profile")
    google_url = (
        "https://accounts.google.com/o/oauth2/v2/auth?"
        f"client_id={google_client_id}&"
        "response_type=code&"
        f"redirect_uri={urllib.parse.quote(google_redirect)}&"
        f"scope={scope}&"
        "access_type=offline&"
        "prompt=consent&"
        f"state={state}"
    )
    return RedirectResponse(url=google_url)


@router.get('/google/callback')
def bridge_google_callback(request: Request, code: str = None, state: str = None, error: str = None, db: Session = Depends(get_db)):
    if error:
        return HTMLResponse(content=f"<html><body><h2>Google OAuth Error</h2><p>{error}</p></body></html>", status_code=400)
    if not code or not state:
        return HTMLResponse(content="<html><body><h2>Missing OAuth Parameters</h2></body></html>", status_code=400)
        
    try:
        payload = jwt.decode(state, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = payload.get("user_id")
        redirect_uri = payload.get("redirect_uri", "/settings?tab=api")
        popup = payload.get("popup", "false")
    except Exception as e:
        return HTMLResponse(content="<html><body><h2>Invalid State Token</h2></body></html>", status_code=400)

    import requests
    
    access_token = "mock_google_access"
    refresh_token = "mock_google_refresh"
    connected_email = f"user_{user_id}@gmail.com"
    
    if not MOCK_OAUTH:
        google_client_id, google_client_secret = _get_google_config()
        token_url = "https://oauth2.googleapis.com/token"
        google_redirect = _get_google_redirect_uri(request)
        token_data = {
            "client_id": google_client_id,
            "client_secret": google_client_secret,
            "code": code,
            "redirect_uri": google_redirect,
            "grant_type": "authorization_code"
        }
        try:
            r = requests.post(token_url, data=token_data)
            r.raise_for_status()
            token_json = r.json()
            access_token = token_json["access_token"]
            refresh_token = token_json.get("refresh_token") # Note: only present if access_type=offline and prompt=consent
            
            # Fetch user email and name
            headers = {"Authorization": f"Bearer {access_token}"}
            me_r = requests.get("https://www.googleapis.com/oauth2/v3/userinfo", headers=headers)
            me_r.raise_for_status()
            user_info = me_r.json()
            connected_email = user_info.get("email")
            display_name = user_info.get("name")
        except Exception as e:
            return HTMLResponse(content=f"<html><body><h2>Failed to acquire Google tokens</h2><p>{str(e)}</p></body></html>", status_code=400)
    else:
        user = db.query(User).filter(User.id == user_id).first()
        display_name = f"{user.first_name or ''} {user.last_name or ''}".strip() if user else None
        if user:
            connected_email = user.email

    # 3. Upsert ConnectedEmailAccount
    user = db.query(User).filter(User.id == user_id).first()
    if not display_name and user:
        display_name = f"{user.first_name or ''} {user.last_name or ''}".strip() or None

    account = db.query(ConnectedEmailAccount).filter(
        ConnectedEmailAccount.user_id == user_id, 
        ConnectedEmailAccount.provider == "google",
        ConnectedEmailAccount.email_address == connected_email
    ).first()
    if not account:
        account = ConnectedEmailAccount(user_id=user_id, provider="google", email_address=connected_email)
        db.add(account)
    
    account.email_address = connected_email
    account.display_name = display_name or account.display_name
    account.access_token = access_token
    # Don't overwrite refresh_token with None if Google didn't return one on this login
    if refresh_token:
        account.refresh_token = refresh_token
    account.status = "connected"
    account.health_status = "healthy"
    account.last_synced_at = datetime.now(timezone.utc)
    db.flush()

    # Automatically set this verified Google account as the user's primary default sender
    if user:
        user.default_sender_id = account.account_id
    
    db.commit()
    
    if popup == 'true':
        return HTMLResponse(content="<html><script>window.opener.postMessage('oauth_success', '*'); window.close();</script><body style='font-family:sans-serif;text-align:center;padding:50px;'><h2>Connection Successful!</h2><p>This window will close automatically.</p></body></html>")
        
    return RedirectResponse(url=redirect_uri)

@router.get("/tasks")
def get_bridge_tasks(db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    """Fetch pending emails for the bridge with an atomic 60s lease lock to prevent duplicate sends."""
    now = datetime.now(timezone.utc)
    lease_cutoff = now - timedelta(seconds=60)

    logs = db.query(EmailLog).join(Campaign, EmailLog.campaign_id == Campaign.campaign_id).filter(
        Campaign.user_id == current_user.id,
        EmailLog.status == EmailLogStatus.sending.value,
        EmailLog.sent_via == "outlook_bridge",
        EmailLog.outlook_accepted.is_(None),
        (EmailLog.sending_at.is_(None)) | (EmailLog.sending_at < lease_cutoff)
    ).order_by(EmailLog.log_id.asc()).limit(200).all()

    tasks = []
    for log in logs:
        # Reset the lease clock at bridge dispatch
        log.sending_at = now
        tasks.append({
            "log_id": log.log_id,
            "to_email": log.recipient_email,
            "subject": log.subject,
            "html_body": log.body_html or log.body_preview,
        })
    db.commit()
    return {"tasks": tasks}

@router.get("/download-helper")
def download_outlook_helper(request: Request, current_user: User = Depends(get_current_user_from_request)):
    """Stream a tiny personalized Outlook Helper zip with a 7-day scoped bridge token (no plaintext password)."""
    import io
    import zipfile
    from fastapi.responses import StreamingResponse
    from ..services.auth_service import create_access_token

    # Strictly scoped to /bridge/* routes only; valid for 7 days.
    bridge_token = create_access_token(
        data={"sub": str(current_user.id), "scope": "outlook_bridge"},
        expires_delta=timedelta(days=7),
    )

    explicit_api = (os.getenv("PUBLIC_API_URL") or "").strip().rstrip("/")
    if explicit_api:
        api_url = explicit_api
    elif IS_PRODUCTION:
        api_url = "https://talentopsai-1.onrender.com"
    else:
        scheme = request.headers.get("x-forwarded-proto", request.url.scheme)
        host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
        api_url = f"{scheme}://{host}"

    scripts_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "scripts"))
    bridge_py_path = os.path.join(scripts_dir, "local_outlook_bridge.py")
    server_py_path = os.path.join(scripts_dir, "outlook_local_server.py")

    if not os.path.exists(bridge_py_path) or not os.path.exists(server_py_path):
        raise HTTPException(status_code=500, detail="Outlook helper scripts not found on server")

    bat_content = (
        "@echo off\r\n"
        'cd /d "%~dp0"\r\n'
        "title TalentOps - Local Outlook Bridge\r\n"
        "echo ====================================================================\r\n"
        "echo   TalentOps Local Outlook Bridge\r\n"
        "echo   - Uses YOUR logged-in Outlook Classic on this PC\r\n"
        "echo   - NO Outlook email password needed\r\n"
        "echo   - Auto-connects using your personal helper key\r\n"
        "echo ====================================================================\r\n"
        "echo.\r\n"
        'set "PY_EXE="\r\n'
        'py -3 -c "import sys" >nul 2>nul && set "PY_EXE=py"\r\n'
        'if not defined PY_EXE (\r\n'
        '    python -c "import sys" >nul 2>nul && set "PY_EXE=python"\r\n'
        ')\r\n'
        'if not defined PY_EXE if exist "%LOCALAPPDATA%\\Programs\\Python\\Python313\\python.exe" set "PY_EXE=%LOCALAPPDATA%\\Programs\\Python\\Python313\\python.exe"\r\n'
        'if not defined PY_EXE if exist "%LOCALAPPDATA%\\Programs\\Python\\Python312\\python.exe" set "PY_EXE=%LOCALAPPDATA%\\Programs\\Python\\Python312\\python.exe"\r\n'
        'if not defined PY_EXE if exist "%LOCALAPPDATA%\\Programs\\Python\\Python311\\python.exe" set "PY_EXE=%LOCALAPPDATA%\\Programs\\Python\\Python311\\python.exe"\r\n'
        'if not defined PY_EXE (\r\n'
        "    echo Python is not installed on this PC yet.\r\n"
        "    echo Downloading and installing Python - no admin needed, please wait 1 min...\r\n"
        '    powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $p = Join-Path $env:TEMP \'talentops_py_setup.exe\'; Invoke-WebRequest -Uri \'https://www.python.org/ftp/python/3.12.8/python-3.12.8-amd64.exe\' -OutFile $p -UseBasicParsing; Start-Process -FilePath $p -ArgumentList \'/quiet InstallAllUsers=0 PrependPath=1 Include_pip=1 Include_test=0\' -Wait; Remove-Item $p -ErrorAction SilentlyContinue"\r\n'
        '    if exist "%LOCALAPPDATA%\\Programs\\Python\\Python312\\python.exe" set "PY_EXE=%LOCALAPPDATA%\\Programs\\Python\\Python312\\python.exe"\r\n'
        ')\r\n'
        'if not defined PY_EXE (\r\n'
        "    echo.\r\n"
        "    echo Could not install Python automatically.\r\n"
        "    echo Please install Python from https://www.python.org/downloads/ and check Add python.exe to PATH.\r\n"
        "    echo.\r\n"
        "    pause\r\n"
        "    exit /b 1\r\n"
        ')\r\n'
        'if /I "%PY_EXE%"=="py" (\r\n'
        '    py -3 -c "import win32com.client, requests, uvicorn, fastapi" 2>nul\r\n'
        '    if errorlevel 1 (\r\n'
        "        echo Installing small helper packages - no admin needed...\r\n"
        "        py -3 -m pip install --user pywin32 requests uvicorn fastapi\r\n"
        "        echo.\r\n"
        "    )\r\n"
        f'    py -3 -u "%~dp0local_outlook_bridge.py" --api-url {api_url}\r\n'
        ') else (\r\n'
        '    "%PY_EXE%" -c "import win32com.client, requests, uvicorn, fastapi" 2>nul\r\n'
        '    if errorlevel 1 (\r\n'
        "        echo Installing small helper packages - no admin needed...\r\n"
        '        "%PY_EXE%" -m pip install --user pywin32 requests uvicorn fastapi\r\n'
        "        echo.\r\n"
        "    )\r\n"
        f'    "%PY_EXE%" -u "%~dp0local_outlook_bridge.py" --api-url {api_url}\r\n'
        ')\r\n'
        "echo.\r\n"
        "pause\r\n"
    )

    config_content = json.dumps(
        {
            "email": current_user.email,
            "token": bridge_token,
            "api_url": api_url,
        },
        indent=2,
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.write(bridge_py_path, arcname="local_outlook_bridge.py")
        zf.write(server_py_path, arcname="outlook_local_server.py")
        zf.writestr("start_outlook_bridge.bat", bat_content)
        zf.writestr(".bridge_config.json", config_content)
    buf.seek(0)

    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={
            "Content-Disposition": 'attachment; filename="TalentOps_Outlook_Bridge.zip"',
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        },
    )


@router.post('/disconnect')
def bridge_disconnect(db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    outlook_account = db.query(ConnectedEmailAccount).filter(ConnectedEmailAccount.user_id == current_user.id).first()
    if outlook_account:
        outlook_account.status = "disconnected"
        outlook_account.access_token = None
        outlook_account.refresh_token = None
        
    status_record = db.query(UserBridgeStatus).filter(UserBridgeStatus.user_id == current_user.id).first()
    if status_record:
        status_record.status = 'offline'
        
    db.commit()
    return {'status': 'ok'}
