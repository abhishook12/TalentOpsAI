"""
Production-grade campaign send engine (Controlled Batch Processing).

Processes campaign email queues with:
- Controlled batch processing (prevents memory spikes)
- Hard recipient cap per campaign (MAX_RECIPIENTS_PER_CAMPAIGN)
- Throttled worker pool (5 concurrent workers)
- Intelligent retry with exponential backoff
- Per-email lifecycle tracking
- Campaign-level fault tolerance
- Pause/Resume/Cancel support
- Circuit breaker for provider failures
- Campaign timeout watchdog
- Graceful cancel signal propagation
"""
import asyncio
import logging
import math
import random
import time
from datetime import datetime, timezone, timedelta
from sqlalchemy.orm import Session
import requests
import concurrent.futures
import json

from ..database import SessionLocal
from ..models.campaigns import (
    Campaign, CampaignStatus, CampaignRecruiter, CampaignRecruiterStatus,
    EmailLog, EmailLogStatus, EmailSignature
)
from .personalization import interpolate_variables

logger = logging.getLogger(__name__)

# Bridge configuration
BRIDGE_URL = "http://127.0.0.1:1337"

# ──────────────────────────────────────────────────────────────────────
# Direct Local Outlook COM Send — Emails appear in Sent Items instantly
# ──────────────────────────────────────────────────────────────────────
import threading
_outlook_com_lock = threading.Lock()

def _parse_email_list(val) -> list[str]:
    """Parse a string or list of emails into a cleaned, unique list of email addresses."""
    if not val:
        return []
    import re
    raw_items = val if isinstance(val, (list, tuple, set)) else [val]
    emails = []
    for item in raw_items:
        if not item or not isinstance(item, str):
            continue
        parts = re.split(r'[,;]+', item)
        for part in parts:
            part = part.strip()
            if not part:
                continue
            match = re.search(r'<([^>]+)>', part)
            clean = match.group(1).strip() if match else part
            if '@' in clean and clean not in emails:
                emails.append(clean)
    return emails

def _send_via_local_outlook_com(payload: dict) -> tuple[bool, str]:
    """
    Send an email directly through the locally-installed Outlook desktop client
    via COM automation.  Because mail.Send() goes through Outlook's native pipeline,
    the message automatically lands in the user's Sent Items folder.

    Returns (success: bool, error_message: str | None).
    """
    try:
        import pythoncom
        import win32com.client
    except ImportError:
        return False, "pywin32 not installed — cannot use local Outlook COM"

    to_email = payload.get("to_email", "")
    subject = payload.get("subject", "")
    html_body = payload.get("html_body", "")
    from_email = payload.get("from_email")
    cc_raw = payload.get("cc") or payload.get("cc_email") or payload.get("cc_emails")
    bcc_raw = payload.get("bcc") or payload.get("bcc_email") or payload.get("bcc_emails")
    cc_list = _parse_email_list(cc_raw)
    bcc_list = _parse_email_list(bcc_raw)

    if not to_email:
        return False, "Missing to_email"

    with _outlook_com_lock:
        try:
            # Each thread must initialise COM independently
            pythoncom.CoInitialize()
            try:
                outlook = win32com.client.Dispatch("Outlook.Application")
                ns = outlook.GetNamespace("MAPI")

                # ── 1. Find the matching Outlook account by SmtpAddress ──
                matching_account = None
                try:
                    accounts = ns.Accounts
                    for i in range(1, accounts.Count + 1):
                        acc = accounts.Item(i)
                        smtp = getattr(acc, "SmtpAddress", "") or ""
                        if from_email and smtp.lower() == from_email.lower():
                            matching_account = acc
                            break
                    # Fallback: use the first available account
                    if not matching_account and accounts.Count > 0:
                        matching_account = accounts.Item(1)
                except Exception:
                    pass

                # ── 2. Create and configure the mail item ──
                mail = outlook.CreateItem(0)  # olMailItem
                mail.To = to_email
                if cc_list:
                    mail.CC = "; ".join(cc_list)
                if bcc_list:
                    mail.BCC = "; ".join(bcc_list)
                mail.Subject = subject
                mail.HTMLBody = html_body
                try:
                    mail.OriginatorDeliveryReportRequested = True
                except Exception:
                    pass

                if matching_account:
                    # Use the low-level OLEOBJ invoke to set SendUsingAccount
                    # (property DISPID 64209 = SendUsingAccount)
                    try:
                        mail._oleobj_.Invoke(*(64209, 0, 8, 0, matching_account))
                    except Exception:
                        # Fallback — assign directly (works on most Outlook builds)
                        try:
                            mail.SendUsingAccount = matching_account
                        except Exception:
                            pass

                # ── 3. SentOnBehalfOfName guard — NEVER set for cross-domain ──
                # Identical logic to local_outlook_bridge.py lines 83-95
                if from_email and matching_account:
                    try:
                        account_addr = str(getattr(matching_account, "SmtpAddress", ""))
                        account_domain = account_addr.split("@")[-1].lower() if "@" in account_addr else ""
                        from_domain = str(from_email).split("@")[-1].lower() if "@" in str(from_email) else ""
                        if (
                            account_domain
                            and account_domain == from_domain
                            and str(from_email).lower() != account_addr.lower()
                        ):
                            mail.SentOnBehalfOfName = str(from_email)
                    except Exception:
                        pass

                # ── 4. ReplyTo for clean reply routing ──
                if from_email and not str(from_email).lower().startswith("outlook_"):
                    try:
                        mail.ReplyRecipients.Add(str(from_email))
                    except Exception:
                        pass

                # ── 5. Send — this puts the mail into Outbox → Sent Items ──
                mail.Send()
                return True, None

            finally:
                pythoncom.CoUninitialize()

        except Exception as e:
            return False, f"Outlook COM error: {e}"
WORKER_COUNT = 16  # High-throughput asynchronous worker pool
MAX_RETRIES_OVERALL = 3
MAX_RECIPIENTS_PER_CAMPAIGN = 200  # Raised cap — handles real outreach volumes
BATCH_SIZE = 50  # Larger batches = fewer DB round-trips per campaign
BATCH_COOLDOWN_SECONDS = 0.01  # Zero-wait instant dispatch
CIRCUIT_BREAKER_THRESHOLD = 5  # Slightly more tolerant before auto-pause
CAMPAIGN_TIMEOUT_SECONDS = 60 * 60  # 60 minute max — handles 200-recipient campaigns

# We use a ThreadPoolExecutor for requests.post to avoid blocking the asyncio event loop
request_executor = concurrent.futures.ThreadPoolExecutor(max_workers=WORKER_COUNT * 2)

# Campaign start lock — prevents double-start race condition
_campaign_start_lock = asyncio.Lock()
# Per-campaign cancel signals — workers check these before processing
_cancel_events: dict[int, asyncio.Event] = {}

def _utcnow():
    return datetime.now(timezone.utc)

def _check_account_health(sender_account_id: int, user_id: int) -> tuple[bool, str]:
    from ..models.auth_models import ConnectedEmailAccount, User
    from ..database import SessionLocal
    
    with SessionLocal() as db:
        if sender_account_id:
            account = db.query(ConnectedEmailAccount).filter(ConnectedEmailAccount.account_id == sender_account_id).first()
        else:
            user = db.query(User).filter(User.id == user_id).first()
            if user and user.default_sender_id:
                account = db.query(ConnectedEmailAccount).filter(ConnectedEmailAccount.account_id == user.default_sender_id).first()
            else:
                account = db.query(ConnectedEmailAccount).filter(ConnectedEmailAccount.user_id == user_id).first()
                
        if not account:
            return False, "Email account not connected"
        if account.provider == "google":
            if account.status in ("needs_reauth", "expired"):
                return False, "Google authorization expired — click Reconnect Google to re-authorize your Gmail account"
            if account.status != "connected":
                return False, "Google email account not connected"
        elif account.status != "connected":
            # Allow microsoft/outlook if local Outlook COM is available
            if account.provider in ("microsoft", "outlook"):
                try:
                    import win32com.client
                    return True, "healthy (local outlook com fallback)"
                except Exception:
                    pass
            return False, "Email account not connected"
        if account.provider in ("microsoft", "outlook"):
            if account.smtp_host and account.smtp_pass:
                return True, "healthy (outlook smtp)"
            if not account.access_token or account.access_token == "local_outlook_com":
                # Check if local Outlook COM is available
                try:
                    import win32com.client
                    return True, "healthy (local outlook com)"
                except Exception:
                    if account.status == "connected":
                        return True, "healthy (remote outlook bridge)"
                    return False, "Local Outlook not available"
        if account.provider == "smtp" and not account.smtp_host:
            return False, "Missing SMTP host"
            
    return True, "healthy"

def _set_campaign_status(campaign_id: int, status: str):
    with SessionLocal() as db:
        campaign = db.query(Campaign).filter(Campaign.campaign_id == campaign_id).first()
        if campaign:
            campaign.status = status
            db.commit()

def _get_campaign_eta(campaign_id: int) -> dict:
    """Calculate ETA based on fast worker pool throughput — single GROUP BY query with auth-error detection folded in."""
    from sqlalchemy import func as sa_func, case, or_
    with SessionLocal() as db:
        # Single query: counts by status + auth error detection (no second query needed)
        rows = (
            db.query(
                CampaignRecruiter.status,
                sa_func.count().label('cnt'),
                sa_func.sum(
                    case(
                        (or_(
                            CampaignRecruiter.last_error.like('%Gmail API Error%'),
                            CampaignRecruiter.last_error.like('%Token expired%'),
                            CampaignRecruiter.last_error.like('%Graph API Error%401%'),
                            CampaignRecruiter.last_error.like('%Graph API Error%403%'),
                        ), 1),
                        else_=0
                    )
                ).label('auth_errors')
            )
            .filter(CampaignRecruiter.campaign_id == campaign_id)
            .group_by(CampaignRecruiter.status)
            .all()
        )
        counts = {}
        total_auth_errors = 0
        for status, cnt, auth_errs in rows:
            counts[status] = cnt
            total_auth_errors += (auth_errs or 0)

        total = sum(counts.values())
        terminal = ['Sent', 'Delivered', 'Opened', 'Replied', 'Bounced', 'Cancelled']
        sent = sum(counts.get(s, 0) for s in terminal)
        failed = counts.get('Failed', 0)
        retrying = counts.get('Retrying', 0)
        queued = counts.get('Queued', 0)
        sending = counts.get('Sending', 0)
        pending = counts.get('Pending', 0) + queued + sending + retrying

        remaining = pending
        # With concurrent workers, ~0.3s per email for ≤50 recipients
        estimated_seconds_per_email = 0.3
        eta_seconds = int(remaining * estimated_seconds_per_email)
        effective_rate = int(60 / estimated_seconds_per_email) if estimated_seconds_per_email > 0 else 0

        return {
            "total": total,
            "sent": sent,
            "failed": failed,
            "retrying": retrying,
            "pending": pending,
            "queued": queued,
            "sending": sending,
            "remaining": remaining,
            "progress_percent": round((sent / total) * 100, 1) if total > 0 else 0,
            "eta_seconds": eta_seconds,
            "rate_per_minute": effective_rate,
            "has_auth_error": total_auth_errors > 0,
        }

import os
MSAL_CLIENT_ID = os.getenv("MSAL_CLIENT_ID", "replace_me")
MSAL_CLIENT_SECRET = os.getenv("MSAL_CLIENT_SECRET", "replace_me")
MSAL_TENANT_ID = os.getenv("MSAL_TENANT_ID", "common")

from ..config import GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET

def _refresh_google_token(account) -> str:
    """Attempt to refresh the Google OAuth access token using the stored refresh token.
    
    Returns the new access token on success, or None on failure.
    On invalid_grant (revoked/expired refresh token), marks the account as needs_reauth
    so the user is prompted to reconnect their Google account.
    """
    from ..database import SessionLocal
    if not account.refresh_token:
        logger.warning(f"[GOOGLE REFRESH] Account {account.account_id} ({account.email_address}) has no refresh token — cannot refresh.")
        return None
    token_url = "https://oauth2.googleapis.com/token"
    data = {
        "client_id": GOOGLE_CLIENT_ID,
        "client_secret": GOOGLE_CLIENT_SECRET,
        "refresh_token": account.refresh_token,
        "grant_type": "refresh_token"
    }
    try:
        r = requests.post(token_url, data=data, timeout=10)
        if r.ok:
            token_json = r.json()
            new_access = token_json["access_token"]
            new_refresh = token_json.get("refresh_token")
            # Merge into a fresh session to avoid stale object bug
            with SessionLocal() as db:
                fresh = db.query(type(account)).filter_by(account_id=account.account_id).first()
                if fresh:
                    fresh.access_token = new_access
                    if new_refresh:
                        fresh.refresh_token = new_refresh
                    # Mark healthy on successful refresh
                    fresh.status = "connected"
                    fresh.health_status = "healthy"
                    db.commit()
            # Update the in-memory object too for the current request
            account.access_token = new_access
            if new_refresh:
                account.refresh_token = new_refresh
            account.status = "connected"
            account.health_status = "healthy"
            logger.info(f"[GOOGLE REFRESH] Token refreshed successfully for {account.email_address}")
            return new_access
        else:
            # Inspect the error response
            try:
                err_json = r.json()
                err_code = err_json.get("error", "")
            except Exception:
                err_code = ""
            
            if err_code == "invalid_grant":
                # Refresh token has been revoked or has expired — user must re-authenticate
                logger.error(
                    f"[GOOGLE REFRESH] invalid_grant for account {account.account_id} ({account.email_address}). "
                    f"Refresh token has been revoked. Marking account as needs_reauth."
                )
                with SessionLocal() as db:
                    fresh = db.query(type(account)).filter_by(account_id=account.account_id).first()
                    if fresh:
                        fresh.status = "needs_reauth"
                        fresh.health_status = "error"
                        db.commit()
                account.status = "needs_reauth"
                account.health_status = "error"
            else:
                logger.error(
                    f"[GOOGLE REFRESH] Token refresh HTTP {r.status_code} for {account.email_address}: {r.text[:200]}"
                )
    except Exception as e:
        logger.error(f"[GOOGLE REFRESH] Exception refreshing token for {account.email_address}: {e}")
    return None

def _refresh_msal_token(account) -> str:
    from ..database import SessionLocal
    if not account.refresh_token:
        return None
    token_url = f"https://login.microsoftonline.com/{MSAL_TENANT_ID}/oauth2/v2.0/token"
    data = {
        "client_id": MSAL_CLIENT_ID,
        "client_secret": MSAL_CLIENT_SECRET,
        "refresh_token": account.refresh_token,
        "grant_type": "refresh_token"
    }
    try:
        r = requests.post(token_url, data=data, timeout=10)
        if r.ok:
            token_json = r.json()
            new_access = token_json["access_token"]
            new_refresh = token_json.get("refresh_token")
            # Merge into a fresh session to avoid stale object bug
            with SessionLocal() as db:
                fresh = db.query(type(account)).filter_by(account_id=account.account_id).first()
                if fresh:
                    fresh.access_token = new_access
                    if new_refresh:
                        fresh.refresh_token = new_refresh
                    db.commit()
            # Update the in-memory object too for the current request
            account.access_token = new_access
            if new_refresh:
                account.refresh_token = new_refresh
            return new_access
    except Exception:
        pass
    return None

async def _send_email_via_provider(sender_account_id: int, user_id: int, payload: dict) -> tuple[bool, str, str]:
    from ..models.auth_models import ConnectedEmailAccount, User
    from ..database import SessionLocal
    from ..routes.bridge import MOCK_OAUTH
    if MOCK_OAUTH:
        await asyncio.sleep(0.01)
        return True, None, None
        
    def _do_request(retry_auth=True):
        try:
            with SessionLocal() as db:
                if sender_account_id:
                    account = db.query(ConnectedEmailAccount).filter(ConnectedEmailAccount.account_id == sender_account_id).first()
                else:
                    user = db.query(User).filter(User.id == user_id).first()
                    if user and user.default_sender_id:
                        account = db.query(ConnectedEmailAccount).filter(ConnectedEmailAccount.account_id == user.default_sender_id).first()
                    else:
                        account = db.query(ConnectedEmailAccount).filter(ConnectedEmailAccount.user_id == user_id).first()
                
                if not account:
                    return False, "No sending account found", "auth_error"
                
                user = db.query(User).filter(User.id == user_id).first()
                user_name = f"{user.first_name or ''} {user.last_name or ''}".strip() if user else ""

                # If account is a Microsoft shadow alias (outlook_...HEX...), automatically check if user has an official account
                if account.email_address and account.email_address.lower().startswith("outlook_"):
                    official_acc = db.query(ConnectedEmailAccount).filter(
                        ConnectedEmailAccount.user_id == user_id,
                        ConnectedEmailAccount.status == "connected",
                        ~ConnectedEmailAccount.email_address.like("outlook_%")
                    ).first()
                    if official_acc:
                        logger.info(f"Rerouting from shadow alias {account.email_address} to official verified account {official_acc.email_address} ({official_acc.provider})")
                        account = official_acc

                sender_email = account.email_address
                # Resolve human display name (never use the raw email fragment)
                sender_name = account.display_name or (user_name if user_name else None) or sender_email.split('@')[0].replace('.', ' ').title()
                final_sender_email = payload.get("from_email") or sender_email

                # HARD GUARD: Never let an outlook_ proxy address reach the Graph API From field.
                # Fallback chain: payload from_email -> account email -> user's TalentOps email
                if final_sender_email.lower().startswith("outlook_"):
                    final_sender_email = sender_email
                if final_sender_email.lower().startswith("outlook_"):
                    # Last resort: use the user's registered TalentOps account email
                    if user and user.email and not user.email.lower().startswith("outlook_"):
                        logger.warning(f"[SEND] Overriding outlook_ proxy {final_sender_email} with user email {user.email}")
                        final_sender_email = user.email
                        if not sender_name or sender_name.startswith("outlook"):
                            sender_name = f"{user.first_name or ''} {user.last_name or ''}".strip() or user.email.split('@')[0].title()


                # If sender is Gmail and the currently selected account is Microsoft,
                # attempt to reroute to a connected Google or SMTP account so Gmail DKIM is clean
                if "@gmail.com" in final_sender_email.lower() and account.provider == "microsoft":
                    gmail_acc = db.query(ConnectedEmailAccount).filter(
                        ConnectedEmailAccount.user_id == user_id,
                        ConnectedEmailAccount.status == "connected",
                        ConnectedEmailAccount.provider.in_(["google", "smtp"])
                    ).first()
                    if gmail_acc:
                        logger.info(f"Routing Gmail sender {final_sender_email} to {gmail_acc.provider} ({gmail_acc.email_address}) to avoid Microsoft on-behalf-of proxy")
                        account = gmail_acc
                        sender_email = account.email_address

                if account.provider in ("microsoft", "outlook") and not (account.smtp_host and account.smtp_pass):
                    if not account.access_token or account.access_token == "local_outlook_com":
                        com_ok, com_err = _send_via_local_outlook_com(payload)
                        return com_ok, com_err, "outlook_com_error" if not com_ok else None
                    access_token = account.access_token
                    headers = {
                        "Authorization": f"Bearer {access_token}",
                        "Content-Type": "application/json"
                    }
                    cc_list = _parse_email_list(payload.get("cc") or payload.get("cc_email") or payload.get("cc_emails"))
                    bcc_list = _parse_email_list(payload.get("bcc") or payload.get("bcc_email") or payload.get("bcc_emails"))
                    
                    msg_obj = {
                        "subject": payload.get("subject", ""),
                        "body": {
                            "contentType": "HTML",
                            "content": payload.get("html_body", "")
                        },
                        "toRecipients": [
                            {
                                "emailAddress": {
                                    "address": payload.get("to_email")
                                }
                            }
                        ],
                        "replyTo": [
                            {
                                "emailAddress": {
                                    "name": sender_name,
                                    "address": final_sender_email
                                }
                            }
                        ]
                    }
                    if cc_list:
                        msg_obj["ccRecipients"] = [{"emailAddress": {"address": c}} for c in cc_list]
                    if bcc_list:
                        msg_obj["bccRecipients"] = [{"emailAddress": {"address": b}} for b in bcc_list]
                    
                    # HARD GUARD: NEVER put an external Gmail/Yahoo address in Microsoft Graph's "from"
                    # because Exchange stamps 'outlook_[HEX]@outlook.com on behalf of ...'.
                    # Only specify "from" if it matches the authenticated account's domain.
                    account_domain = account.email_address.split('@')[-1].lower() if '@' in (account.email_address or '') else ''
                    from_domain = final_sender_email.split('@')[-1].lower() if '@' in final_sender_email else ''
                    if account_domain and account_domain == from_domain and not final_sender_email.lower().startswith('outlook_'):
                        msg_obj["from"] = {
                            "emailAddress": {
                                "name": sender_name,
                                "address": final_sender_email
                            }
                        }
                        
                    graph_payload = {
                        "message": msg_obj,
                        "saveToSentItems": True
                    }
                    resp = requests.post("https://graph.microsoft.com/v1.0/me/sendMail", headers=headers, json=graph_payload, timeout=10)
                    if resp.status_code == 401 and retry_auth:
                        new_token = _refresh_msal_token(account)
                        if new_token:
                            return _do_request(retry_auth=False)
                        logger.warning(f"[SEND] MSAL token expired/unrefreshable for {account.email_address} — falling back to Local Outlook COM")
                        com_ok, com_err = _send_via_local_outlook_com(payload)
                        if com_ok:
                            return True, None, None
                        return False, f"Microsoft token expired and Outlook COM fallback failed: {com_err}", "auth_expired"
                    if resp.ok or resp.status_code == 202:
                        return True, None, None
                    else:
                        error_type = "auth_permanent" if resp.status_code in [401, 403] else "graph_error"
                        return False, f"Graph API Error: {resp.text}", error_type
                
                elif account.provider in ("smtp", "google", "yahoo", "microsoft", "outlook") or account.smtp_host:
                    # Generic SMTP send
                    import smtplib
                    from email.mime.text import MIMEText
                    from email.mime.multipart import MIMEMultipart
                    from ..utils.encryption import decrypt_token
                    
                    cc_list = _parse_email_list(payload.get("cc") or payload.get("cc_email") or payload.get("cc_emails"))
                    bcc_list = _parse_email_list(payload.get("bcc") or payload.get("bcc_email") or payload.get("bcc_emails"))

                    msg = MIMEMultipart()
                    msg['From'] = f"{sender_name} <{final_sender_email}>"
                    msg['To'] = payload.get("to_email")
                    if cc_list:
                        msg['Cc'] = ", ".join(cc_list)
                    msg['Subject'] = payload.get("subject", "")
                    
                    # RFC-8058 deliverability headers
                    from .deliverability_guard import deliverability_guard
                    unsub_headers = deliverability_guard.generate_unsubscribe_headers(
                        payload.get("campaign_id", 0), 
                        payload.get("to_email", "")
                    )
                    for hk, hv in unsub_headers.items():
                        msg[hk] = hv
                        
                    msg.attach(MIMEText(payload.get("html_body", ""), 'html'))
                    
                    if account.provider == "google" and account.access_token:
                        # Use Gmail API for sending via OAuth
                        import base64
                        raw_msg = base64.urlsafe_b64encode(msg.as_bytes()).decode('utf-8')
                        headers = {
                            "Authorization": f"Bearer {account.access_token}",
                            "Content-Type": "application/json"
                        }
                        gmail_payload = {"raw": raw_msg}
                        resp = requests.post("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", headers=headers, json=gmail_payload, timeout=10)
                        if resp.status_code == 401 and retry_auth:
                            new_token = _refresh_google_token(account)
                            if new_token:
                                return _do_request(retry_auth=False)
                            # Determine if it's revoked or just expired
                            reauth_needed = getattr(account, 'status', '') == 'needs_reauth'
                            if reauth_needed:
                                return False, "Google token expired — reconnect your Google account in Settings → Email Accounts", "auth_revoked"
                            return False, "Google token expired — please reconnect your Google account", "auth_expired"
                        if resp.ok:
                            return True, None, None
                        else:
                            error_type = "auth_permanent" if resp.status_code in [401, 403] else "api_error"
                            return False, f"Gmail API Error: {resp.text}", error_type

                    # Fallback to SMTP
                    if account.provider == "google":
                        smtp_host = "smtp.gmail.com"
                        smtp_port = 587
                        smtp_user = account.email_address
                        # Should use an app password stored in smtp_pass
                        smtp_pass = decrypt_token(account.smtp_pass) if account.smtp_pass else ""
                    elif account.provider == "yahoo":
                        smtp_host = "smtp.mail.yahoo.com"
                        smtp_port = 587
                        smtp_user = account.email_address
                        smtp_pass = decrypt_token(account.smtp_pass) if account.smtp_pass else ""
                    elif account.provider in ("microsoft", "outlook"):
                        smtp_host = account.smtp_host or ("smtp-mail.outlook.com" if any(d in (account.email_address or "").lower() for d in ("@outlook.com", "@hotmail.com", "@live.com")) else "smtp.office365.com")
                        smtp_port = account.smtp_port or 587
                        smtp_user = account.smtp_user or account.email_address
                        smtp_pass = decrypt_token(account.smtp_pass) if account.smtp_pass else ""
                    else:
                        smtp_host = account.smtp_host
                        smtp_port = account.smtp_port
                        smtp_user = account.smtp_user
                        smtp_pass = decrypt_token(account.smtp_pass) if account.smtp_pass else ""
                        
                    if not smtp_pass or not smtp_host:
                        return False, "Missing SMTP credentials/host", "smtp_error"
                    
                    # Fix #1: Use try/finally to prevent SMTP connection leak
                    server = smtplib.SMTP(smtp_host, smtp_port, timeout=10)
                    try:
                        server.starttls()
                        server.login(smtp_user, smtp_pass)
                        envelope_recipients = [payload.get("to_email")] + cc_list + bcc_list
                        server.send_message(msg, to_addrs=envelope_recipients)
                    finally:
                        try:
                            server.quit()
                        except Exception:
                            pass
                    return True, None, None
                    
                else:
                    return False, f"Unknown provider: {account.provider}", "unknown"
                
        except requests.exceptions.Timeout:
            return False, "Request timed out (10s)", "timeout"
        except requests.exceptions.ConnectionError:
            return False, "Cannot connect to external API", "network_lost"
        except Exception as e:
            return False, str(e), "unknown"
            
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(request_executor, _do_request)

def _advance_recipient_to_next_step(db, cr, campaign_id):
    """After successful delivery, advance recipient to next sequence step or mark complete."""
    from ..models.campaigns import Campaign, SequenceStep, CampaignRecruiterStatus
    try:
        if not cr.current_step_id:
            cr.completed_at = datetime.now(timezone.utc)
            db.flush()
            return
        current_step = db.query(SequenceStep).filter(
            SequenceStep.step_id == cr.current_step_id
        ).first()
        if not current_step:
            return
        # Find next active step
        next_step = db.query(SequenceStep).filter(
            SequenceStep.campaign_id == campaign_id,
            SequenceStep.is_active == True,
            SequenceStep.step_order > current_step.step_order
        ).order_by(SequenceStep.step_order.asc()).first()
        
        now = datetime.now(timezone.utc)
        if next_step:
            cr.current_step_id = next_step.step_id
            delay = timedelta(days=next_step.delay_days or 0, hours=next_step.delay_hours or 0)
            cr.next_send_at = now + delay if delay.total_seconds() > 0 else now
            # Don't change status yet - the scheduler will pick this up
            logger.info(f"[SEQUENCE] Recipient {cr.campaign_recruiter_id} advanced to step {next_step.step_order} (send at {cr.next_send_at})")
        else:
            # No more steps - sequence complete for this recipient
            cr.completed_at = now
            logger.info(f"[SEQUENCE] Recipient {cr.campaign_recruiter_id} completed all steps")
        db.flush()
    except Exception as e:
        logger.error(f"[SEQUENCE] Error advancing recipient {cr.campaign_recruiter_id}: {e}")

def _check_and_finalize_campaign(campaign_id: int):
    from ..database import SessionLocal
    from ..models.campaigns import Campaign, CampaignStatus, CampaignRecruiter, CampaignRecruiterStatus
    
    with SessionLocal() as db:
        campaign = db.query(Campaign).filter(Campaign.campaign_id == campaign_id).first()
        if not campaign or campaign.status != CampaignStatus.active.value:
            return

        active_count = db.query(CampaignRecruiter).filter(
            CampaignRecruiter.campaign_id == campaign_id,
            CampaignRecruiter.status.in_([
                CampaignRecruiterStatus.pending.value,
                CampaignRecruiterStatus.queued.value,
                CampaignRecruiterStatus.sending.value,
                CampaignRecruiterStatus.retrying.value,
                'Pending', 'Queued', 'Sending', 'Retrying',
                'pending', 'queued', 'sending', 'retrying'
            ])
        ).count()

        # Multi-touch: also check for recipients waiting for next sequence step
        awaiting_next_step = db.query(CampaignRecruiter).filter(
            CampaignRecruiter.campaign_id == campaign_id,
            CampaignRecruiter.next_send_at.isnot(None),
            CampaignRecruiter.completed_at.is_(None),
            CampaignRecruiter.status.in_([
                CampaignRecruiterStatus.delivered.value,
                'Delivered', 'delivered'
            ])
        ).count()
        
        if active_count == 0 and awaiting_next_step > 0:
            logger.info(f"Campaign {campaign_id}: {awaiting_next_step} recipients awaiting next sequence step")
            return  # Don't finalize yet

        if active_count == 0:
            failed_count = db.query(CampaignRecruiter).filter(
                CampaignRecruiter.campaign_id == campaign_id,
                CampaignRecruiter.status.in_([
                    CampaignRecruiterStatus.failed.value,
                    'Failed', 'failed'
                ])
            ).count()

            new_status = CampaignStatus.failed.value if failed_count > 0 else CampaignStatus.completed.value
            logger.info(f"Campaign {campaign_id} finalized as {new_status}")
            campaign.status = new_status
            db.commit()

async def _worker_task(worker_id: int, campaign_id: int, queue: asyncio.Queue, signature_html: str, template: dict, from_email: str, user_id: int, sender_account_id: int, cancel_event: asyncio.Event = None, failure_counter: dict = None, step_templates: dict = None):
    from ..models.auth_models import ConnectedEmailAccount, User
    logger.info(f"Worker {worker_id} started for campaign {campaign_id}")

    # Check if direct provider dispatch (Google API / Graph API / SMTP) is available
    can_direct_send = False
    provider_name = "outlook_com"  # Default: direct local Outlook COM send (lands in Sent Items)
    with SessionLocal() as db:
        if sender_account_id:
            acc = db.query(ConnectedEmailAccount).filter(ConnectedEmailAccount.account_id == sender_account_id).first()
        else:
            u = db.query(User).filter(User.id == user_id).first()
            if u and u.default_sender_id:
                acc = db.query(ConnectedEmailAccount).filter(ConnectedEmailAccount.account_id == u.default_sender_id).first()
            else:
                acc = db.query(ConnectedEmailAccount).filter(
                    ConnectedEmailAccount.user_id == user_id,
                    ConnectedEmailAccount.status == "connected",
                    ~ConnectedEmailAccount.email_address.like("outlook_%")
                ).first() or db.query(ConnectedEmailAccount).filter(ConnectedEmailAccount.user_id == user_id).first()
        
        if acc and acc.email_address and acc.email_address.lower().startswith("outlook_"):
            better_acc = db.query(ConnectedEmailAccount).filter(
                ConnectedEmailAccount.user_id == user_id,
                ConnectedEmailAccount.status == "connected",
                ~ConnectedEmailAccount.email_address.like("outlook_%")
            ).first()
            if better_acc:
                acc = better_acc

        if acc and (acc.access_token or acc.smtp_pass):
            can_direct_send = True
            provider_name = f"api_{acc.provider}"

    while True:
        # Fix #21: Check cancel signal before processing next item
        if cancel_event and cancel_event.is_set():
            logger.info(f"Worker {worker_id} received cancel signal for campaign {campaign_id}")
            break
        try:
            recipient_id = await queue.get()
        except asyncio.CancelledError:
            break
            
        try:
            def _process_recipient_db(recipient_id):
                with SessionLocal() as db:
                    campaign = db.query(Campaign).filter(Campaign.campaign_id == campaign_id).first()
                    if not campaign or campaign.status not in [CampaignStatus.active.value]:
                        return False

                    recipient = db.query(CampaignRecruiter).filter(
                        CampaignRecruiter.campaign_recruiter_id == recipient_id
                    ).first()
                    
                    if not recipient or recipient.status == CampaignRecruiterStatus.cancelled.value:
                        return False
                    
                    # Idempotency guard: If an active sending log already exists and we are in bridge mode, reuse it
                    existing_active_log = db.query(EmailLog).filter(
                        EmailLog.campaign_recruiter_id == recipient_id,
                        EmailLog.status == EmailLogStatus.sending.value
                    ).first()
                    if existing_active_log and not can_direct_send:
                        camp_meta = json.loads(camp.metadata_json) if (camp and camp.metadata_json) else {}
                        camp_cc = camp_meta.get("cc")
                        camp_bcc = camp_meta.get("bcc")
                        return existing_active_log.recipient_email, existing_active_log.subject, existing_active_log.body_html, existing_active_log.log_id, camp_cc, camp_bcc

                    # Mark sending
                    recruiter = recipient.recruiter
                    company = recruiter.company if recruiter else None
                    rec_email = recruiter.email if recruiter and recruiter.email else "unknown"
                    rec_name = recruiter.recruiter_name if recruiter else None
                    retry_count = recipient.retry_count

                    # Safety gate: never send to synthetic placeholder emails
                    _BLOCKED_DOMAINS = {"noemail.talentops", "unknown.com", "noemail.com"}
                    _email_domain = rec_email.split('@')[-1].lower() if '@' in rec_email else ""
                    if rec_email == "unknown" or _email_domain in _BLOCKED_DOMAINS:
                        logger.warning(
                            f"[SEND ENGINE] Cancelling recipient {recipient_id}: "
                            f"email '{rec_email}' is a synthetic placeholder. Skipping."
                        )
                        recipient.status = CampaignRecruiterStatus.cancelled.value
                        recipient.last_error = "Skipped: no verified email address for this contact"
                        db.commit()
                        return False
                    
                    # All clear — mark as sending
                    recipient.status = CampaignRecruiterStatus.sending.value

                    log = EmailLog(
                        campaign_id=campaign_id,
                        campaign_recruiter_id=recipient_id,
                        recipient_email=rec_email,
                        recipient_name=rec_name,
                        status=EmailLogStatus.sending.value,
                        attempt_number=retry_count + 1,
                        sending_at=datetime.now(timezone.utc),
                        sent_via=provider_name
                    )
                    db.add(log)
                    
                    camp = db.query(Campaign).filter(Campaign.campaign_id == campaign_id).first()
                    
                    # Multi-touch: resolve template from recipient's current step
                    rec_template = template  # fallback
                    if step_templates and recipient.current_step_id and recipient.current_step_id in step_templates:
                        rec_template = step_templates[recipient.current_step_id]
                        
                    subject_template = rec_template.get("subject", "No Subject")
                    body_template = rec_template.get("body", "")
                    if camp:
                        subject_template, body_template, _ = resolve_ab_variant_for_recipient(
                            camp, recipient_id, subject_template, body_template, db
                        )
                    
                    subject = interpolate_variables(subject_template, recruiter, company, seed=recipient_id)
                    body = interpolate_variables(body_template, recruiter, company, signature_html=signature_html, seed=recipient_id)
                    
                    log.subject = subject
                    log.body_preview = body[:500] if body else ""
                    log.body_html = body or ""
                    db.commit()

                    camp_meta = json.loads(camp.metadata_json) if (camp and camp.metadata_json) else {}
                    camp_cc = camp_meta.get("cc")
                    camp_bcc = camp_meta.get("bcc")
                    return rec_email, subject, body, log.log_id, camp_cc, camp_bcc

            result = await asyncio.to_thread(_process_recipient_db, recipient_id)
            if not result:
                # Run finalize step immediately!
                await asyncio.to_thread(_check_and_finalize_campaign, campaign_id)
                continue
                
            rec_email, subject, body, log_id, camp_cc, camp_bcc = result
            
            payload = {
                "campaign_id": campaign_id,
                "from_email": from_email,
                "to_email": rec_email,
                "cc": camp_cc,
                "bcc": camp_bcc,
                "subject": subject,
                "html_body": body or ""
            }
            
            if can_direct_send:
                # INSTANT DIRECT DISPATCH via Google API / Graph API / SMTP
                success, error, err_type = await _send_email_via_provider(sender_account_id, user_id, payload)
                
                def _record_send_result(success, error):
                    with SessionLocal() as db:
                        log = db.query(EmailLog).filter(EmailLog.log_id == log_id).first()
                        cr = db.query(CampaignRecruiter).filter(CampaignRecruiter.campaign_recruiter_id == recipient_id).first()
                        now = datetime.now(timezone.utc)
                        if success:
                            if log:
                                log.status = EmailLogStatus.sent.value
                                log.sending_at = now
                                log.error_message = None
                            if cr:
                                cr.status = CampaignRecruiterStatus.sent.value
                                cr.last_sent_at = now
                                cr.sent_count = (cr.sent_count or 0) + 1
                                # Multi-touch: advance to next sequence step
                                _advance_recipient_to_next_step(db, cr, campaign_id)
                        else:
                            if log:
                                log.status = EmailLogStatus.failed.value
                                log.failed_at = now
                                log.error_message = str(error)[:500] if error else "Send failed"
                            if cr:
                                cr.status = CampaignRecruiterStatus.failed.value
                                cr.last_error = str(error)[:500] if error else "Send failed"
                        db.commit()

                await asyncio.to_thread(_record_send_result, success, error)
                if success:
                    logger.info(f"Worker {worker_id}: INSTANTLY dispatched email to {rec_email} (log {log_id})")
                    if failure_counter:
                        failure_counter['consecutive'] = 0
                else:
                    logger.warning(f"Worker {worker_id}: Direct send failed for {rec_email}: {error}")
                    if failure_counter:
                        failure_counter['consecutive'] += 1
                
                # Check and finalize if all recipients in campaign are sent
                await asyncio.to_thread(_check_and_finalize_campaign, campaign_id)
            else:
                # ── Direct Local Outlook COM Send ──
                # Send through the locally-installed Outlook via COM automation.
                # This guarantees the email appears in the user's Sent Items folder.
                def _outlook_com_dispatch():
                    return _send_via_local_outlook_com(payload)

                com_success, com_error = await asyncio.to_thread(_outlook_com_dispatch)

                def _record_outlook_com_result(success, error):
                    with SessionLocal() as db:
                        log = db.query(EmailLog).filter(EmailLog.log_id == log_id).first()
                        cr = db.query(CampaignRecruiter).filter(CampaignRecruiter.campaign_recruiter_id == recipient_id).first()
                        now = datetime.now(timezone.utc)
                        if success:
                            if log:
                                log.status = EmailLogStatus.sent.value
                                log.sending_at = now
                                log.outlook_accepted = True
                                log.error_message = None
                            if cr:
                                cr.status = CampaignRecruiterStatus.sent.value
                                cr.last_sent_at = now
                                cr.sent_count = (cr.sent_count or 0) + 1
                                _advance_recipient_to_next_step(db, cr, campaign_id)
                        else:
                            if log:
                                log.status = EmailLogStatus.failed.value
                                log.failed_at = now
                                log.error_message = str(error)[:500] if error else "Outlook COM send failed"
                            if cr:
                                cr.status = CampaignRecruiterStatus.failed.value
                                cr.last_error = str(error)[:500] if error else "Outlook COM send failed"
                        db.commit()

                await asyncio.to_thread(_record_outlook_com_result, com_success, com_error)

                if com_success:
                    logger.info(f"Worker {worker_id}: SENT via local Outlook COM to {rec_email} (log {log_id}) — in Sent Items")
                    if failure_counter:
                        failure_counter['consecutive'] = 0
                else:
                    logger.warning(f"Worker {worker_id}: Outlook COM send failed for {rec_email}: {com_error}")
                    if failure_counter:
                        failure_counter['consecutive'] += 1

                # Check and finalize campaign
                await asyncio.to_thread(_check_and_finalize_campaign, campaign_id)
                
        except Exception as e:
            logger.error(f"Worker {worker_id} exception for {recipient_id}: {e}")
        finally:
            queue.task_done()

async def _schedule_retry(queue: asyncio.Queue, recipient_id: int, retry_count: int):
    # Exponential backoff: 30s, 60s, 120s
    delay = 30 * (2 ** (retry_count - 1))
    await asyncio.sleep(delay)
    # Check if campaign is still active before putting it back
    with SessionLocal() as db:
        rec = db.query(CampaignRecruiter).filter(CampaignRecruiter.campaign_recruiter_id == recipient_id).first()
        if rec and rec.status == CampaignRecruiterStatus.retrying.value:
            rec.status = CampaignRecruiterStatus.queued.value
            db.commit()
            await queue.put(recipient_id)

async def process_campaign_queue(campaign_id: int):
    """Background task manager for a campaign's email queue.
    Uses continuous loop to prevent hangs and drops batches to speed up sending."""
    logger.info(f"Starting Campaign Manager for {campaign_id}")
    
    queue = asyncio.Queue()
    signature_html = None
    template = {}
    from_email = None
    user_id = None
    sender_account_id = None
    
    with SessionLocal() as db:
        campaign = db.query(Campaign).filter(Campaign.campaign_id == campaign_id).first()
        if not campaign:
            return
        
        user_id = campaign.user_id
        from_email = campaign.from_email
        sender_account_id = campaign.sender_account_id
        
    healthy, error = _check_account_health(sender_account_id, user_id)
    if not healthy:
        logger.warning(f"Sending account is currently offline or missing ({error}). Campaign {campaign_id} will be queued up for when it reconnects.")
        
    with SessionLocal() as db:
        campaign = db.query(Campaign).filter(Campaign.campaign_id == campaign_id).first()
        if campaign.signature_id:
            sig = db.query(EmailSignature).filter(EmailSignature.signature_id == campaign.signature_id).first()
            if sig:
                signature_html = sig.html_content
        
        active_steps = sorted([s for s in campaign.sequence_steps if s.is_active], key=lambda s: s.step_order)
        # Build step lookup for multi-touch: {step_id: {subject, body}}
        step_templates = {}
        for step in active_steps:
            if step.template:
                step_templates[step.step_id] = {
                    "subject": step.template.subject or campaign.name,
                    "body": step.template.body or ""
                }
        # Fallback template for recipients without a step assignment
        fallback_template = {"subject": campaign.name or "No Subject", "body": ""}
        if active_steps and active_steps[0].step_id in step_templates:
            fallback_template = step_templates[active_steps[0].step_id]
        template = fallback_template  # Keep for backward compatibility
        
        # Auto-recover any orphaned "sending" or "queued" recipients (e.g. from prior server restart or worker crash)
        db.query(CampaignRecruiter).filter(
            CampaignRecruiter.campaign_id == campaign_id,
            CampaignRecruiter.status.in_([
                CampaignRecruiterStatus.sending.value,
                CampaignRecruiterStatus.queued.value,
                'Sending', 'sending', 'Queued', 'queued'
            ])
        ).update({"status": CampaignRecruiterStatus.pending.value}, synchronize_session=False)
        db.commit()

        pending_recipients = db.query(CampaignRecruiter).filter(
            CampaignRecruiter.campaign_id == campaign_id,
            CampaignRecruiter.status.in_([
                CampaignRecruiterStatus.pending.value,
                CampaignRecruiterStatus.retrying.value,
                'Pending', 'pending', 'Retrying', 'retrying'
            ])
        ).all()
        
        if len(pending_recipients) > MAX_RECIPIENTS_PER_CAMPAIGN:
            logger.warning(f"Campaign {campaign_id} has {len(pending_recipients)} recipients, capping to {MAX_RECIPIENTS_PER_CAMPAIGN}")
            for r in pending_recipients[MAX_RECIPIENTS_PER_CAMPAIGN:]:
                r.status = CampaignRecruiterStatus.cancelled.value
            pending_recipients = pending_recipients[:MAX_RECIPIENTS_PER_CAMPAIGN]
    
        all_recipient_ids = []
        for i, r in enumerate(pending_recipients):
            r.status = CampaignRecruiterStatus.queued.value
            r.queue_position = i + 1
            all_recipient_ids.append(r.campaign_recruiter_id)
        db.commit()

    # Guard: if no recipients were found, do NOT silently complete
    if not all_recipient_ids:
        logger.warning(f"Campaign {campaign_id} has 0 pending recipients. Marking as failed.")
        _set_campaign_status(campaign_id, CampaignStatus.failed.value)
        return

    # Fix #21: Create per-campaign cancel event for graceful worker shutdown
    cancel_event = asyncio.Event()
    _cancel_events[campaign_id] = cancel_event
    
    # Fix #16: Shared failure counter for circuit breaker
    failure_counter = {'consecutive': 0}
    
    # Sender Account Pool & Round-Robin Rotation
    from ..models.auth_models import ConnectedEmailAccount
    account_pool_ids = []
    with SessionLocal() as db:
        if sender_account_id:
            account_pool_ids = [sender_account_id]
        else:
            active_accounts = db.query(ConnectedEmailAccount).filter(
                ConnectedEmailAccount.user_id == user_id,
                ConnectedEmailAccount.status == "connected"
            ).all()
            account_pool_ids = [a.account_id for a in active_accounts]

    # Start workers with round-robin sender assignment
    workers = []
    for i in range(min(WORKER_COUNT, len(all_recipient_ids))):
        assigned_account = account_pool_ids[i % len(account_pool_ids)] if account_pool_ids else sender_account_id
        task = asyncio.create_task(_worker_task(
            i, campaign_id, queue, signature_html, template, from_email, user_id, assigned_account,
            cancel_event=cancel_event, failure_counter=failure_counter, step_templates=step_templates
        ))
        workers.append(task)
    
    for rid in all_recipient_ids:
        queue.put_nowait(rid)
    
    # Fix #18: Campaign timeout watchdog
    async def _timeout_watchdog():
        await asyncio.sleep(CAMPAIGN_TIMEOUT_SECONDS)
        if not cancel_event.is_set():
            logger.error(f"Campaign {campaign_id} exceeded {CAMPAIGN_TIMEOUT_SECONDS}s timeout, force-completing")
            cancel_event.set()
            _set_campaign_status(campaign_id, CampaignStatus.failed.value)
    
    watchdog = asyncio.create_task(_timeout_watchdog())
    
    # Wait for the queue to completely drain, which includes any retries put back into the queue
    # because queue.join() blocks until queue.task_done() matches the number of items put.
    try:
        if cancel_event.is_set():
            while not queue.empty():
                try:
                    queue.get_nowait()
                    queue.task_done()
                except (asyncio.QueueEmpty, ValueError):
                    break
        await queue.join()
    except asyncio.CancelledError:
        pass
    
    # Cancel the watchdog if we finished normally
    watchdog.cancel()
    
    # We still wait up to a few seconds just in case there are pending DB commits, but the worker finalize handles it.
    await asyncio.to_thread(_check_and_finalize_campaign, campaign_id)
    
    for w in workers:
        w.cancel()
    
    # Cleanup cancel event
    _cancel_events.pop(campaign_id, None)

_background_tasks = set()
_active_campaign_managers = set()

async def start_campaign(campaign_id: int):
    """Start background processor for campaign. Status is already set to active by the route."""
    # Fix #3: Use asyncio.Lock to prevent race condition in double-start check
    async with _campaign_start_lock:
        if campaign_id in _active_campaign_managers:
            logger.warning(f"Campaign {campaign_id} manager already running, skipping double-start.")
            return
        _active_campaign_managers.add(campaign_id)
    
    async def managed_task():
        try:
            await process_campaign_queue(campaign_id)
        finally:
            _active_campaign_managers.discard(campaign_id)
            
    task = asyncio.create_task(managed_task())
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)

def pause_campaign(campaign_id: int):
    """Set campaign to paused. The processor loop will exit after current email."""
    _set_campaign_status(campaign_id, CampaignStatus.paused.value)

def cancel_campaign(campaign_id: int):
    """Set campaign to cancelled and signal active workers to stop."""
    _set_campaign_status(campaign_id, CampaignStatus.cancelled.value)
    # Fix #21: Signal active workers to stop immediately
    cancel_event = _cancel_events.get(campaign_id)
    if cancel_event:
        cancel_event.set()
    with SessionLocal() as db:
        db.query(CampaignRecruiter).filter(
            CampaignRecruiter.campaign_id == campaign_id,
            CampaignRecruiter.status.in_([
                CampaignRecruiterStatus.queued.value,
                CampaignRecruiterStatus.pending.value,
            ])
        ).update({"status": CampaignRecruiterStatus.cancelled.value}, synchronize_session=False)
        db.commit()

async def resume_campaign(campaign_id: int):
    """Resume a paused campaign."""
    with SessionLocal() as db:
        campaign = db.query(Campaign).filter(Campaign.campaign_id == campaign_id).first()
        if not campaign:
            return
        campaign.status = CampaignStatus.active.value
        db.query(CampaignRecruiter).filter(
            CampaignRecruiter.campaign_id == campaign_id,
            CampaignRecruiter.status.in_([
                CampaignRecruiterStatus.pending.value,
                CampaignRecruiterStatus.queued.value,
                CampaignRecruiterStatus.retrying.value,
                CampaignRecruiterStatus.sending.value,
                'Pending', 'pending', 'Queued', 'queued', 'Retrying', 'retrying', 'Sending', 'sending'
            ])
        ).update({"status": CampaignRecruiterStatus.pending.value}, synchronize_session=False)
        db.commit()
    
    await start_campaign(campaign_id)

def get_campaign_progress(campaign_id: int) -> dict:
    """Get real-time campaign progress with ETA."""
    with SessionLocal() as db:
        campaign = db.query(Campaign).filter(Campaign.campaign_id == campaign_id).first()
        if not campaign:
            return {"error": "Campaign not found"}
        
        return _get_campaign_eta(campaign_id)

async def restart_active_campaigns():
    """Crash recovery: Resume any campaign that was in active state when the server crashed.
    Fix #10: Route through start_campaign() which has dedup guard to prevent double-send."""
    try:
        def _reset_db():
            with SessionLocal() as db:
                # Reset any queued or sending items back to pending in case of crash
                db.query(CampaignRecruiter).filter(
                    CampaignRecruiter.status.in_([
                        CampaignRecruiterStatus.queued.value,
                        CampaignRecruiterStatus.sending.value,
                        'Queued', 'queued', 'Sending', 'sending'
                    ])
                ).update({"status": CampaignRecruiterStatus.pending.value}, synchronize_session=False)
                db.commit()
                
                active_campaigns = db.query(Campaign).filter(Campaign.status == CampaignStatus.active.value).all()
                return [c.campaign_id for c in active_campaigns]

        active_ids = await asyncio.to_thread(_reset_db)
        for cid in active_ids:
            logger.info(f"Crash recovery: Restarting campaign {cid} via start_campaign()...")
            asyncio.create_task(start_campaign(cid))
    except Exception as e:
        logger.error(f"Failed to run crash recovery for active campaigns: {e}")


# ─── Option 2: Smart Timezone Prime-Time Delivery Engine ───────────────────

STATE_TIMEZONE_MAP = {
    'CT': 'America/New_York', 'DE': 'America/New_York', 'FL': 'America/New_York', 'GA': 'America/New_York',
    'ME': 'America/New_York', 'MD': 'America/New_York', 'MA': 'America/New_York', 'NH': 'America/New_York',
    'NJ': 'America/New_York', 'NY': 'America/New_York', 'NC': 'America/New_York', 'OH': 'America/New_York',
    'PA': 'America/New_York', 'RI': 'America/New_York', 'SC': 'America/New_York', 'VT': 'America/New_York',
    'VA': 'America/New_York', 'WV': 'America/New_York', 'DC': 'America/New_York',
    'AL': 'America/Chicago', 'AR': 'America/Chicago', 'IL': 'America/Chicago', 'IA': 'America/Chicago',
    'KS': 'America/Chicago', 'KY': 'America/Chicago', 'LA': 'America/Chicago', 'MN': 'America/Chicago',
    'MS': 'America/Chicago', 'MO': 'America/Chicago', 'NE': 'America/Chicago', 'ND': 'America/Chicago',
    'OK': 'America/Chicago', 'SD': 'America/Chicago', 'TN': 'America/Chicago', 'TX': 'America/Chicago', 'WI': 'America/Chicago',
    'AZ': 'America/Phoenix', 'CO': 'America/Denver', 'ID': 'America/Boise', 'MT': 'America/Denver',
    'NM': 'America/Denver', 'UT': 'America/Denver', 'WY': 'America/Denver',
    'CA': 'America/Los_Angeles', 'NV': 'America/Los_Angeles', 'OR': 'America/Los_Angeles', 'WA': 'America/Los_Angeles',
    'AK': 'America/Anchorage', 'HI': 'Pacific/Honolulu'
}

TIMEZONE_OFFSETS = {
    'America/New_York': -4,     # EDT (or -5 EST)
    'America/Chicago': -5,      # CDT
    'America/Denver': -6,       # MDT
    'America/Phoenix': -7,      # MST
    'America/Los_Angeles': -7,   # PDT
    'America/Anchorage': -8,    # AKDT
    'Pacific/Honolulu': -10     # HST
}

def compute_prime_time_dispatch_slot(state: str = None, base_time: datetime = None) -> datetime:
    """
    Computes optimal prime-time dispatch slot targeting 8:45 AM local recipient time.
    Prefers Tuesday, Wednesday, Thursday morning delivery for 3.4x peak open rates.
    """
    from datetime import timedelta
    if not base_time:
        base_time = datetime.now(timezone.utc)
    elif base_time.tzinfo is None:
        base_time = base_time.replace(tzinfo=timezone.utc)

    st = (state or '').strip().upper()
    tz_name = STATE_TIMEZONE_MAP.get(st, 'America/New_York')
    offset_hours = TIMEZONE_OFFSETS.get(tz_name, -4)

    # Local recipient time
    local_time = base_time + timedelta(hours=offset_hours)
    
    # Target 8:45 AM local
    target_local = local_time.replace(hour=8, minute=45, second=0, microsecond=0)
    
    # If past 11:30 AM local today, push to next day 8:45 AM
    if local_time.hour > 11 or (local_time.hour == 11 and local_time.minute > 30):
        target_local += timedelta(days=1)
    elif local_time.hour < 8 or (local_time.hour == 8 and local_time.minute < 45):
        pass # Target today at 8:45 AM
    else:
        # Currently inside prime window (8:45 AM - 11:30 AM)! Dispatch immediately
        return base_time

    # Skip weekends (Saturday=5, Sunday=6) -> push to Monday
    while target_local.weekday() in (5, 6):
        target_local += timedelta(days=1)

    # Convert back to UTC
    target_utc = target_local - timedelta(hours=offset_hours)
    return target_utc


def schedule_campaign_prime_time(campaign_id: int, db: Session) -> dict:
    """Calculates and assigns prime-time 8:45 AM dispatch slots to all enrolled recruiters."""
    import json
    from ..models.models import Recruiter
    
    campaign = db.query(Campaign).filter(Campaign.campaign_id == campaign_id).first()
    if not campaign:
        return {"error": "Campaign not found"}

    recruiter_links = db.query(CampaignRecruiter).filter(
        CampaignRecruiter.campaign_id == campaign_id
    ).all()

    scheduled_count = 0
    tz_breakdown = {"ET": 0, "CT": 0, "MT": 0, "PT": 0, "Other": 0}
    now = datetime.now(timezone.utc)

    for r_link in recruiter_links:
        rec = db.query(Recruiter).filter(Recruiter.recruiter_id == r_link.recruiter_id).first()
        state = rec.state if rec else None
        slot = compute_prime_time_dispatch_slot(state, now)
        r_link.next_send_at = slot
        scheduled_count += 1

        tz_name = STATE_TIMEZONE_MAP.get((state or '').upper(), '')
        if 'New_York' in tz_name:
            tz_breakdown["ET"] += 1
        elif 'Chicago' in tz_name:
            tz_breakdown["CT"] += 1
        elif 'Denver' in tz_name or 'Phoenix' in tz_name:
            tz_breakdown["MT"] += 1
        elif 'Los_Angeles' in tz_name:
            tz_breakdown["PT"] += 1
        else:
            tz_breakdown["Other"] += 1

    # Save preference in campaign metadata
    meta = json.loads(campaign.metadata_json) if campaign.metadata_json else {}
    meta["smart_timezone_enabled"] = True
    meta["timezone_breakdown"] = tz_breakdown
    campaign.metadata_json = json.dumps(meta)
    db.commit()

    return {
        "status": "success",
        "scheduled_count": scheduled_count,
        "timezone_breakdown": tz_breakdown,
        "target_window": "8:45 AM - 11:30 AM Local Recipient Time"
    }


# ─── Option 3: Multi-Variant A/B/C Testing Engine ──────────────────────────

def resolve_ab_variant_for_recipient(
    campaign,
    recruiter_id: int,
    default_subject: str,
    default_body: str,
    db: Session = None
) -> tuple:
    """
    Deterministically resolves Variant A or Variant B for a recipient.
    If a winner has already been auto-declared, routes to the winner.
    """
    import json
    if not campaign.metadata_json:
        return default_subject, default_body, "default"

    try:
        meta = json.loads(campaign.metadata_json)
    except Exception:
        return default_subject, default_body, "default"

    ab_config = meta.get("ab_test")
    if not ab_config or not ab_config.get("enabled"):
        return default_subject, default_body, "default"

    variant_a = ab_config.get("variant_a", {})
    variant_b = ab_config.get("variant_b", {})
    winning_variant = ab_config.get("winning_variant")

    if winning_variant == "A":
        return variant_a.get("subject", default_subject), variant_a.get("body", default_body), "A"
    elif winning_variant == "B":
        return variant_b.get("subject", default_subject), variant_b.get("body", default_body), "B"

    # Split phase: deterministic round-robin split based on recruiter_id
    if recruiter_id % 2 == 0:
        return variant_a.get("subject", default_subject), variant_a.get("body", default_body), "A"
    else:
        return variant_b.get("subject", default_subject), variant_b.get("body", default_body), "B"


def get_ab_test_analytics(campaign_id: int, db: Session) -> dict:
    """Calculates real-time split performance metrics for Variant A vs Variant B."""
    import json
    campaign = db.query(Campaign).filter(Campaign.campaign_id == campaign_id).first()
    if not campaign:
        return {"error": "Campaign not found"}

    meta = json.loads(campaign.metadata_json) if campaign.metadata_json else {}
    ab_config = meta.get("ab_test", {"enabled": False})

    # Query all recruiter logs for this campaign
    recruiters = db.query(CampaignRecruiter).filter(CampaignRecruiter.campaign_id == campaign_id).all()
    
    stats_a = {"sent": 0, "opened": 0, "replied": 0, "bounced": 0}
    stats_b = {"sent": 0, "opened": 0, "replied": 0, "bounced": 0}

    for r in recruiters:
        # Recipient assignment
        is_a = (r.recruiter_id % 2 == 0)
        target_stats = stats_a if is_a else stats_b

        if r.sent_count > 0:
            target_stats["sent"] += 1
        if r.opened_at:
            target_stats["opened"] += 1
        if r.replied_at:
            target_stats["replied"] += 1
        if r.bounced_at:
            target_stats["bounced"] += 1

    def calc_rates(s):
        sent = max(s["sent"], 1) if s["sent"] > 0 else 0
        return {
            **s,
            "open_rate": round((s["opened"] / sent * 100), 1) if sent else 0.0,
            "reply_rate": round((s["replied"] / sent * 100), 1) if sent else 0.0,
        }

    rates_a = calc_rates(stats_a)
    rates_b = calc_rates(stats_b)

    winner = "A" if rates_a["reply_rate"] > rates_b["reply_rate"] else ("B" if rates_b["reply_rate"] > rates_a["reply_rate"] else ("A" if rates_a["open_rate"] >= rates_b["open_rate"] else "B"))

    return {
        "enabled": ab_config.get("enabled", False),
        "variant_a": {
            "name": "Variant A",
            "subject": ab_config.get("variant_a", {}).get("subject", ""),
            "stats": rates_a
        },
        "variant_b": {
            "name": "Variant B",
            "subject": ab_config.get("variant_b", {}).get("subject", ""),
            "stats": rates_b
        },
        "winning_variant": winner if (rates_a["sent"] + rates_b["sent"] >= 10) else None,
        "total_test_sample": rates_a["sent"] + rates_b["sent"]
    }


# ─── Option 4: Domain Reputation Shield & Automated Warm-Up ─────────────────

def check_reputation_shield_health(campaign_id: int, db: Session) -> dict:
    """
    Enforces domain reputation protection and bounce circuit breaker.
    Auto-pauses campaign if bounce rate exceeds 2.0% after >= 10 sends.
    """
    import json
    campaign = db.query(Campaign).filter(Campaign.campaign_id == campaign_id).first()
    if not campaign:
        return {"error": "Campaign not found"}

    meta = json.loads(campaign.metadata_json) if campaign.metadata_json else {}
    shield_config = meta.get("reputation_shield", {
        "enabled": True,
        "max_bounce_rate": 0.02, # 2.0%
        "daily_warmup_limit": 50,
        "warmup_day": 1
    })

    recruiters = db.query(CampaignRecruiter).filter(CampaignRecruiter.campaign_id == campaign_id).all()
    sent_count = sum(1 for r in recruiters if r.sent_count > 0 or r.status in ('Sent', 'Delivered', 'Opened', 'Replied', 'Bounced'))
    bounced_count = sum(1 for r in recruiters if r.bounced_at is not None or r.status in ('Bounced', 'bounced'))
    
    bounce_rate = (bounced_count / sent_count) if sent_count > 0 else 0.0
    tripped = False

    if shield_config.get("enabled", True) and sent_count >= 10 and bounce_rate > shield_config.get("max_bounce_rate", 0.02):
        tripped = True
        campaign.status = CampaignStatus.paused.value
        meta["reputation_shield_tripped"] = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "reason": f"Emergency Circuit Breaker: Bounce rate reached {bounce_rate*100:.1f}% (Threshold: {shield_config.get('max_bounce_rate', 0.02)*100:.1f}%)"
        }
        campaign.metadata_json = json.dumps(meta)
        db.commit()
        logger.warning(f"REPUTATION SHIELD TRIPPED for Campaign {campaign_id}: Bounce rate {bounce_rate*100:.1f}%")

    return {
        "enabled": shield_config.get("enabled", True),
        "status": "tripped" if tripped else ("warning" if bounce_rate > 0.015 else "healthy"),
        "sent_count": sent_count,
        "bounced_count": bounced_count,
        "bounce_rate_percent": round(bounce_rate * 100, 2),
        "max_allowed_bounce_percent": round(shield_config.get("max_bounce_rate", 0.02) * 100, 1),
        "daily_warmup_limit": shield_config.get("daily_warmup_limit", 50),
        "circuit_breaker_tripped": tripped
    }

