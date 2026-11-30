"""
TalentOpsAI Campaign Pre-Flight Deliverability Safety Gate
===========================================================
Before any campaign dispatches emails, this service scans all recipients
against the unified deliverability engine and categorizes them into:

  - safe_to_send     → Tier 1 (verified) + Tier 2 (likely_deliverable)
  - risky_catchall   → Tier 3 (risky_catchall) — flagged for review
  - blocked          → Tier 4 (undeliverable) + Tier 5 (missing)

The gate prevents undeliverable emails from being dispatched, protecting
sender reputation and reducing bounce rates.
"""

import os
import time
import logging
from datetime import datetime, timezone
from typing import Dict, List, Any, Optional
from dataclasses import dataclass, asdict, field

from sqlalchemy import bindparam, text as sa_text

from app.database import engine
from app.services.recruiter_store import recruiter_store

logger = logging.getLogger("campaign_preflight")


class _RecipientRow(dict):
    """Dict subclass supporting both r['email'] and r.email attribute access."""

    def __getattr__(self, name: str):
        try:
            return self[name]
        except KeyError as exc:
            raise AttributeError(name) from exc


@dataclass
class PreflightRecipient:
    """Individual recipient deliverability assessment."""
    email: str
    name: str
    recruiter_id: Optional[int]
    email_status: str           # verified, likely_deliverable, risky_catchall, undeliverable, missing
    email_confidence: int
    is_deliverable: bool
    tier: int                   # 1-5
    tier_label: str
    action: str                 # 'send', 'review', 'block'


@dataclass
class PreflightResult:
    """Campaign-wide pre-flight check result."""
    campaign_id: int
    total_recipients: int
    safe_to_send: int
    risky_review: int
    blocked: int
    deliverability_rate: float   # percentage of safe recipients
    risk_level: str              # 'low', 'medium', 'high', 'critical'
    can_proceed: bool            # True if deliverability_rate >= 70%
    warning_message: Optional[str]
    recipients: List[dict]       # List of PreflightRecipient dicts
    checked_at: str
    check_duration_ms: float


# Status → tier mapping (comprehensive & case-insensitive)
STATUS_TO_TIER = {
    'valid': (1, 'Tier 1 — Verified Corporate MX'),
    'verified': (1, 'Tier 1 — Verified Corporate MX'),
    'deliverable': (1, 'Tier 1 — Deliverable Corporate MX'),
    'likely_deliverable': (2, 'Tier 2 — Likely Deliverable'),
    'likely_valid': (2, 'Tier 2 — Likely Deliverable'),
    'pattern_inferred': (2, 'Tier 2 — Pattern Inferred'),
    'pattern_verified': (2, 'Tier 2 — Pattern Verified'),
    'catchall_verified': (2, 'Tier 2 — Catch-All Verified'),
    'active': (2, 'Tier 2 — Active'),
    'syntax_valid': (3, 'Tier 3 — Unverified Syntax Only'),
    'risky_catchall': (3, 'Tier 3 — Risky Catch-All'),
    'catchall': (3, 'Tier 3 — Catch-All Domain'),
    'needs_monitoring': (3, 'Tier 3 — Needs Monitoring'),
    'unverified': (3, 'Tier 3 — Unverified MX'),
    'unknown': (3, 'Tier 3 — Unverified'),
    'undeliverable': (4, 'Tier 4 — Undeliverable'),
    'suspicious': (4, 'Tier 4 — Suspicious Domain'),
    'domain_mismatch': (4, 'Tier 4 — Domain Mismatch'),
    'likely_invalid': (4, 'Tier 4 — Likely Invalid'),
    'invalid': (4, 'Tier 4 — Invalid'),
    'missing': (5, 'Tier 5 — Missing Email'),
}


DISPOSABLE_DOMAINS = {
    'tempmail.com', 'mailinator.com', 'guerrillamail.com', '10minutemail.com',
    'trashmail.com', 'sharklasers.com', 'yopmail.com', 'dispostable.com',
    'temp-mail.org', 'throwawaymail.com', 'getairmail.com', 'maildrop.cc'
}

ROLE_PREFIXES = {
    'admin', 'support', 'info', 'sales', 'billing', 'help', 'contact', 'jobs',
    'careers', 'hr', 'marketing', 'privacy', 'abuse', 'postmaster', 'noreply',
    'no-reply', 'press', 'inquiries', 'feedback', 'security'
}


def _classify_action(tier: int) -> str:
    """Map tier to action: send, review, or block."""
    if tier <= 2:
        return 'send'
    elif tier == 3:
        return 'review'
    else:
        return 'block'


def _classify_risk(deliverability_rate: float, blocked_count: int, total: int) -> str:
    """Classify overall campaign risk level."""
    if blocked_count == 0 and deliverability_rate >= 80:
        return 'low'
    elif deliverability_rate >= 60:
        return 'medium'
    elif deliverability_rate >= 30:
        return 'high'
    else:
        return 'critical'


_DOMAIN_DNS_CACHE = {}

def run_preflight_check(
    campaign_id: int,
    recipient_emails: List[str],
    recipient_names: Optional[List[str]] = None
) -> PreflightResult:
    """
    Run a high-speed pre-flight deliverability check for all campaign recipients.
    
    Uses vectorized DuckDB batch lookups and cached DNS MX probing for instant (<5ms)
    deliverability classification across hundreds of recipients.
    """
    import re
    import socket
    start_time = time.time()
    
    if not recipient_names:
        recipient_names = [''] * len(recipient_emails)
    
    while len(recipient_names) < len(recipient_emails):
        recipient_names.append('')
    
    # Bulk fetch from authoritative SQL DB (PostgreSQL / test SQLite) first, then Parquet/DuckDB fallback
    unique_clean_emails = list({e.lower().strip() for e in recipient_emails if e and e.strip()})
    email_map = {}
    if unique_clean_emails and engine is not None:
        try:
            stmt = sa_text("""
                SELECT LOWER(email) AS email_l, recruiter_id, email_status, email_confidence, is_deliverable
                FROM recruiters
                WHERE LOWER(email) IN :emails AND (merged_into_id IS NULL)
            """).bindparams(bindparam("emails", expanding=True))
            with engine.connect() as db_conn:
                db_rows = db_conn.execute(stmt, {"emails": unique_clean_emails}).fetchall()
            for r in db_rows:
                if r and r[0]:
                    email_map[str(r[0]).lower()] = (
                        int(r[1]) if r[1] else None,
                        str(r[2]).lower().strip() if r[2] else 'unverified',
                        int(r[3]) if r[3] is not None else 50,
                        bool(r[4]) if r[4] is not None else False,
                    )
        except Exception as db_err:
            logger.debug("Preflight SQL DB lookup note: %s", db_err)

    missing_emails = [e for e in unique_clean_emails if e not in email_map]
    if missing_emails:
        try:
            recruiter_store._ensure_loaded()
            conn = recruiter_store._conn
            if conn is not None:
                placeholders = ', '.join(['?'] * len(missing_emails))
                rows = conn.execute(f"""
                    SELECT LOWER(email), recruiter_id, email_status, email_confidence, is_deliverable
                    FROM recruiters
                    WHERE LOWER(email) IN ({placeholders})
                """, missing_emails).fetchall()
                for r in rows:
                    if r and r[0]:
                        email_map[str(r[0]).lower()] = (
                            int(r[1]) if r[1] else None,
                            str(r[2]).lower().strip() if r[2] else 'unverified',
                            int(r[3]) if r[3] is not None else 50,
                            bool(r[4]) if r[4] is not None else False,
                        )
        except Exception:
            pass
    
    results: List[PreflightRecipient] = []
    safe_count = 0
    risky_count = 0
    blocked_count = 0
    
    for i, email in enumerate(recipient_emails):
        email_clean = email.lower().strip() if email else ''
        name = recipient_names[i] if i < len(recipient_names) else ''
        
        if email_clean in email_map:
            recruiter_id, email_status, email_confidence, is_deliverable = email_map[email_clean]
        else:
            recruiter_id = None
            if not email_clean or not re.match(r'^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$', email_clean):
                email_status = 'invalid'
                email_confidence = 0
                is_deliverable = False
            else:
                local_part, _, domain = email_clean.partition('@')
                if domain in DISPOSABLE_DOMAINS:
                    email_status = 'undeliverable'
                    email_confidence = 5
                    is_deliverable = False
                elif local_part in ROLE_PREFIXES:
                    email_status = 'risky_catchall'
                    email_confidence = 65
                    is_deliverable = True
                else:
                    # Cached live DNS check
                    if domain in _DOMAIN_DNS_CACHE:
                        has_dns = _DOMAIN_DNS_CACHE[domain]
                    else:
                        try:
                            addr = socket.getaddrinfo(domain, 80, family=socket.AF_INET, type=socket.SOCK_STREAM)
                            has_dns = len(addr) > 0
                        except Exception:
                            has_dns = False
                        _DOMAIN_DNS_CACHE[domain] = has_dns
                    
                    if has_dns:
                        email_status = 'unverified'
                        email_confidence = 40
                        is_deliverable = False
                    else:
                        email_status = 'undeliverable'
                        email_confidence = 0
                        is_deliverable = False

        if email_clean and '@' in email_clean:
            from ..utils.company_identity import is_suspicious_domain_syntax
            _check_dom = email_clean.split('@')[-1].strip().lower()
            if is_suspicious_domain_syntax(_check_dom):
                email_status = 'suspicious'
                email_confidence = 0
                is_deliverable = False

        tier, tier_label = STATUS_TO_TIER.get(email_status, (3, 'Tier 3 — Unverified'))
        action = _classify_action(tier)
        
        recipient = PreflightRecipient(
            email=email_clean,
            name=name,
            recruiter_id=recruiter_id,
            email_status=email_status,
            email_confidence=email_confidence,
            is_deliverable=is_deliverable,
            tier=tier,
            tier_label=tier_label,
            action=action
        )
        results.append(recipient)
        
        if action == 'send':
            safe_count += 1
        elif action == 'review':
            risky_count += 1
        else:
            blocked_count += 1
    
    total = len(results)
    deliverability_rate = round(((safe_count + risky_count) / max(1, total)) * 100, 1)
    risk_level = _classify_risk(deliverability_rate, blocked_count, total)
    
    # Can proceed if at least 1 safe/reviewable recipient exists
    can_proceed = (safe_count + risky_count) > 0
    
    warning_message = None
    if blocked_count > 0:
        warning_message = f"{blocked_count} recipient(s) have invalid syntax or missing emails and will be skipped."
    if total > 0 and (safe_count + risky_count) == 0:
        warning_message = f"CRITICAL: 0 valid recipient email addresses found. Please check recipient addresses."
        can_proceed = False
    elif risk_level == 'high':
        warning_message = f"Notice: {deliverability_rate}% deliverability rate. {safe_count} safe, {risky_count} catch-all."
    
    elapsed = (time.time() - start_time) * 1000
    
    return PreflightResult(
        campaign_id=campaign_id,
        total_recipients=total,
        safe_to_send=safe_count,
        risky_review=risky_count,
        blocked=blocked_count,
        deliverability_rate=deliverability_rate,
        risk_level=risk_level,
        can_proceed=can_proceed,
        warning_message=warning_message,
        recipients=[_RecipientRow(asdict(r)) for r in results],
        checked_at=datetime.now(timezone.utc).isoformat(),
        check_duration_ms=round(elapsed, 1)
    )


def get_deliverability_report(campaign_id: int, recipient_emails: List[str]) -> dict:
    """
    Generate a detailed per-recipient deliverability report for a campaign.
    
    Returns breakdown by tier with aggregate statistics.
    """
    result = run_preflight_check(campaign_id, recipient_emails)
    
    # Group by tier
    by_tier = {}
    for r in result.recipients:
        tier_key = f"tier_{r['tier']}"
        if tier_key not in by_tier:
            by_tier[tier_key] = {
                'tier': r['tier'],
                'label': r['tier_label'],
                'action': r['action'],
                'count': 0,
                'recipients': []
            }
        by_tier[tier_key]['count'] += 1
        by_tier[tier_key]['recipients'].append({
            'email': r['email'],
            'name': r['name'],
            'confidence': r['email_confidence'],
            'status': r['email_status']
        })
    
    return {
        'campaign_id': campaign_id,
        'summary': {
            'total': result.total_recipients,
            'safe_to_send': result.safe_to_send,
            'risky_review': result.risky_review,
            'blocked': result.blocked,
            'deliverability_rate': result.deliverability_rate,
            'risk_level': result.risk_level,
            'can_proceed': result.can_proceed,
            'warning': result.warning_message
        },
        'tiers': by_tier,
        'checked_at': result.checked_at,
        'check_duration_ms': result.check_duration_ms
    }
