"""
email_verifier.py — Strict 6-Step Email Finder & Verifier.

Finder Pipeline Order:
  1. Clean input
  2. Check MX
  3. Search the company's public pages (+ public web fallback)
  4. Generate patterns (detected pattern first)
  5. Test for catch-all
  6. Verify each candidate via single swappable `verify_mailbox()` function

Exact Result Labels (NEVER 'Verified' unless real mailbox check passed AND domain is not catch-all):
  - "Verified"
  - "Found publicly"
  - "Guess (catch-all)"
  - "Guess (unverified)"
  - "Invalid"
  - "No mail server"

Quota-Safe Design (Rules 8, 9, 11, 13):
  - Zero new Postgres tables, zero background loops, zero Supabase writes.
  - 1-hour in-memory TTL caches for MX, catch-all, and public page lookups.
  - Bulk verify capped at 200 unique emails per request.
"""

from __future__ import annotations

import difflib
import logging
import os
import re
import smtplib
import socket
import time
import urllib.parse
from collections import Counter
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..models.auth_models import User
from ..services.auth_service import get_current_user_from_request
from ..services.email_quality_engine import (
    DISPOSABLE_DOMAINS,
    FREE_EMAIL_DOMAINS,
    ROLE_ACCOUNT_PREFIXES,
    EmailQualityEngine,
)

logger = logging.getLogger("talentops.email_studio")

router = APIRouter(prefix="/api/email-studio", tags=["Email Studio"])

# ── Exact Canonical Labels ───────────────────────────────────────────────────

LABEL_VERIFIED = "Verified"
LABEL_FOUND_PUBLICLY = "Found publicly"
LABEL_GUESS_CATCHALL = "Guess (catch-all)"
LABEL_GUESS_UNVERIFIED = "Guess (unverified)"
LABEL_INVALID = "Invalid"
LABEL_NO_MX = "No mail server"

# Map exact labels to compact keys for frontend styling / filtering
_LABEL_TO_KEY = {
    LABEL_VERIFIED: "verified",
    LABEL_FOUND_PUBLICLY: "found_publicly",
    LABEL_GUESS_CATCHALL: "guess_catch_all",
    LABEL_GUESS_UNVERIFIED: "guess_unverified",
    LABEL_INVALID: "invalid",
    LABEL_NO_MX: "no_mail_server",
}

# ── Constants & 1-Hour In-Memory TTL Caches ──────────────────────────────────

_MX_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_CATCHALL_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_PUBLIC_PAGES_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_VERIFY_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_BLOCKED_MX_CACHE: Dict[str, Tuple[float, str]] = {}
_CACHE_TTL_SEC = 3600.0
_VERIFY_CACHE_TTL_SEC = 86400.0  # 24h per-address cache so we never spend a free credit twice
_MAX_BULK_EMAILS = 200

_POPULAR_DOMAINS = sorted(FREE_EMAIL_DOMAINS | {"proton.me", "ymail.com", "rocketmail.com", "gmx.com"})

_EXACT_DOMAIN_TYPOS = {
    "gmial.com": "gmail.com",
    "gamil.com": "gmail.com",
    "gnail.com": "gmail.com",
    "gmal.com": "gmail.com",
    "gmail.co": "gmail.com",
    "gmail.con": "gmail.com",
    "gmaill.com": "gmail.com",
    "outlok.com": "outlook.com",
    "outllok.com": "outlook.com",
    "outlook.co": "outlook.com",
    "outlook.con": "outlook.com",
    "hotmal.com": "hotmail.com",
    "hotmial.com": "hotmail.com",
    "hotmai.com": "hotmail.com",
    "hotmail.co": "hotmail.com",
    "yaho.com": "yahoo.com",
    "yahooo.com": "yahoo.com",
    "yahho.com": "yahoo.com",
    "yahoo.co": "yahoo.com",
    "iclod.com": "icloud.com",
    "icoud.com": "icloud.com",
    "technovoin.com": "technovion.com",
}

_NAME_NOISE_TOKENS = {
    "jr", "sr", "ii", "iii", "iv", "phd", "mba", "cpa", "pmp", "phr", "sphr",
    "shrm", "shrmcp", "shrmscp", "cdr", "cir", "cssr", "esq", "md", "pe",
    "recruiter", "talent", "acquisition", "manager", "director", "lead", "hr",
}

_PROVIDER_PATTERNS = [
    ("Google Workspace", ("google.com", "googlemail.com", "aspmx.l.google.com")),
    ("Microsoft 365", ("outlook.com", "protection.outlook.com", "office365.com")),
    ("Proofpoint Security", ("pphosted.com", "proofpoint.com")),
    ("Mimecast Security", ("mimecast.com",)),
    ("Zoho Mail", ("zoho.com", "zoho.eu", "zoho.in")),
    ("Yahoo Mail", ("yahoodns.net", "yahoo.com")),
    ("iCloud Mail", ("icloud.com", "me.com")),
    ("Proton Mail", ("protonmail.ch", "proton.me")),
    ("Barracuda Security", ("barracudanetworks.com",)),
    ("Fastmail", ("fastmail.com", "messagingengine.com")),
    ("GoDaddy / Titan", ("secureserver.net", "titan.email")),
]


def _is_cloud_runtime() -> bool:
    return bool(os.getenv("RENDER") or os.getenv("RENDER_SERVICE_ID"))


# ── SINGLE SWAPPABLE VERIFIER BOUNDARY ───────────────────────────────────────

_ENHANCED_CODE_RE = re.compile(r"\b([245]\.\d{1,3}\.\d{1,3})\b")

_POLICY_OR_BLOCK_MARKERS = (
    "spamhaus", "blocked", "block list", "blocklist", "blacklist", "rbl", "dnsbl",
    "service unavailable", "access denied", "denied", "policy", "reputation",
    "client host", "relay", "not permitted", "forbidden", "unauthorized",
    "spam", "abuse", "banned", "restricted", "rate limit", "too many",
    "try again", "greylist", "suspicious", "rejected due to",
)

_MAILBOX_NOT_FOUND_CODES = {"5.1.1", "5.1.2", "5.1.3", "5.1.10", "5.4.1"}

_MAILBOX_NOT_FOUND_PHRASES = (
    "user unknown",
    "no such user",
    "does not exist",
    "doesn't exist",
    "mailbox not found",
    "recipient not found",
    "recipient address rejected",
    "unknown recipient",
    "invalid recipient",
    "no mailbox",
    "account disabled",
    "disabled or discontinued",
    "mailbox unavailable",
    "address not found",
    "unrouteable address",
)


def _classify_smtp_reply(code: Optional[int], raw_text: str) -> Tuple[str, Optional[str], str]:
    """Classify an SMTP RCPT TO reply strictly using enhanced status codes and text.

    Returns (status, enhanced_code, human_detail):
      - "accepted": 250 / 2.1.5
      - "rejected": ONLY when the server clearly says the mailbox does not exist
      - "blocked_or_policy": IP block, Spamhaus, 5.7.x, access denied, policy refusal
      - "temp_error": 4xx / 4.x.x transient deferral
      - "unclear": ambiguous reply (never treat as Invalid!)
    """
    text = (raw_text or "").strip()
    lower = text.lower()
    ec_match = _ENHANCED_CODE_RE.search(text)
    enhanced_code = ec_match.group(1) if ec_match else None

    if code in (250, 251):
        return "accepted", enhanced_code, f"SMTP {code} ({enhanced_code or 'no enhanced code'}): mailbox accepted."

    if (enhanced_code and enhanced_code.startswith("4.7.")) or any(m in lower for m in ("reverse dns", "client host rejected", "ptr record")):
        return (
            "blocked_or_policy",
            enhanced_code,
            f"Mailbox check unavailable — checker host/IP refused — SMTP {code} ({enhanced_code or '4.7.x'}): {text[:160]}",
        )

    if code is not None and 400 <= code < 500 or (enhanced_code and enhanced_code.startswith("4.")):
        return "temp_error", enhanced_code, f"SMTP {code} ({enhanced_code or '4.x.x'}): temporary server error."

    # Check policy / IP block / access denied FIRST so Spamhaus / 5.7.1 is NEVER called Invalid!
    if (enhanced_code and enhanced_code.startswith("5.7.")) or any(m in lower for m in _POLICY_OR_BLOCK_MARKERS):
        return (
            "blocked_or_policy",
            enhanced_code,
            f"Checker blocked or policy refusal — SMTP {code} ({enhanced_code or 'policy'}): {text[:160]}",
        )

    # Clear mailbox-does-not-exist replies ONLY
    if (enhanced_code in _MAILBOX_NOT_FOUND_CODES) or any(p in lower for p in _MAILBOX_NOT_FOUND_PHRASES):
        return (
            "rejected",
            enhanced_code,
            f"Mailbox does not exist — SMTP {code} ({enhanced_code or 'no enhanced code'}): {text[:160]}",
        )

    # Unclear / ambiguous 5xx reply -> never mark Invalid
    return (
        "unclear",
        enhanced_code,
        f"Unclear server reply — SMTP {code} ({enhanced_code or 'no enhanced code'}): {text[:160]}",
    )


def _verify_via_hunter(email: str, timeout: float = 5.0) -> Dict[str, Any]:
    """Optional free-tier Hunter.io Email Verifier API v2 (50/month, NO card required).
    Only runs when HUNTER_API_KEY env var is set. Never charges or fails hard."""
    api_key = (os.getenv("HUNTER_API_KEY") or "").strip()
    if not api_key:
        return {
            "status": "no_api_key",
            "code": None,
            "enhanced_code": None,
            "raw_reply": None,
            "is_catchall": None,
            "detail": "Mailbox check unavailable — no HUNTER_API_KEY configured.",
            "provider_used": "hunter",
        }
    try:
        import requests

        resp = requests.get(
            "https://api.hunter.io/v2/email-verifier",
            params={"email": email, "api_key": api_key},
            timeout=timeout,
        )
        if resp.status_code == 429:
            return {
                "status": "quota_exceeded",
                "code": 429,
                "enhanced_code": None,
                "raw_reply": "Hunter free monthly quota reached",
                "is_catchall": None,
                "detail": "Free monthly verification quota reached — keeping result as Guess (unverified).",
                "provider_used": "hunter",
            }
        if resp.status_code in (401, 403):
            return {
                "status": "no_api_key",
                "code": resp.status_code,
                "enhanced_code": None,
                "raw_reply": "Invalid or unauthorized HUNTER_API_KEY",
                "is_catchall": None,
                "detail": "Mailbox check unavailable — API key rejected.",
                "provider_used": "hunter",
            }
        if resp.status_code != 200:
            return {
                "status": "unclear",
                "code": resp.status_code,
                "enhanced_code": None,
                "raw_reply": resp.text[:160],
                "is_catchall": None,
                "detail": f"Mailbox check unavailable — Hunter returned HTTP {resp.status_code}.",
                "provider_used": "hunter",
            }
        data = (resp.json() or {}).get("data") or {}
        h_status = str(data.get("status") or "").lower()
        accept_all = bool(data.get("accept_all"))
        if h_status == "valid" and not accept_all:
            return {
                "status": "accepted",
                "code": 200,
                "enhanced_code": None,
                "raw_reply": f"hunter:status={h_status},accept_all={accept_all}",
                "is_catchall": False,
                "detail": "Confirmed by Hunter.io free verifier (not catch-all).",
                "provider_used": "hunter",
            }
        if h_status == "accept_all" or accept_all:
            return {
                "status": "catch_all",
                "code": 200,
                "enhanced_code": None,
                "raw_reply": f"hunter:status={h_status},accept_all={accept_all}",
                "is_catchall": True,
                "detail": "Hunter.io reports this domain is catch-all (accept-all).",
                "provider_used": "hunter",
            }
        if h_status == "invalid":
            return {
                "status": "rejected",
                "code": 200,
                "enhanced_code": None,
                "raw_reply": f"hunter:status={h_status}",
                "is_catchall": False,
                "detail": "Hunter.io reports this mailbox does not exist.",
                "provider_used": "hunter",
            }
        return {
            "status": "unclear",
            "code": 200,
            "enhanced_code": None,
            "raw_reply": f"hunter:status={h_status}",
            "is_catchall": None,
            "detail": f"Hunter.io returned '{h_status or 'unknown'}' — could not verify mailbox.",
            "provider_used": "hunter",
        }
    except Exception as exc:
        return {
            "status": "unclear",
            "code": None,
            "enhanced_code": None,
            "raw_reply": str(exc),
            "is_catchall": None,
            "detail": f"Mailbox check unavailable ({type(exc).__name__}).",
            "provider_used": "hunter",
        }


def verify_mailbox(
    email: str,
    mx_host: Optional[str] = None,
    timeout: float = 4.0,
    bypass_cache: bool = False,
) -> Dict[str, Any]:
    """Single swappable mailbox verification function (FREE-ONLY by default).

    Provider controlled by EMAIL_VERIFIER_PROVIDER env var:
      - "smtp" (default): free direct SMTP RCPT TO check (stops probing any MX host whose IP is blocked)
      - "hunter": optional free Hunter.io API (50/month, no credit card, requires HUNTER_API_KEY)

    Results are cached per email for 24h so the same address is never checked twice.
    """
    clean_addr = (email or "").strip().lower()
    provider = (os.getenv("EMAIL_VERIFIER_PROVIDER") or "smtp").strip().lower()
    cache_key = f"{provider}|{clean_addr}"
    now = time.time()

    if not bypass_cache and clean_addr:
        cached = _VERIFY_CACHE.get(cache_key)
        if cached and (now - cached[0]) < _VERIFY_CACHE_TTL_SEC:
            out = dict(cached[1])
            out["cached"] = True
            return out

    if provider == "hunter":
        result = _verify_via_hunter(clean_addr, timeout=max(timeout, 5.0))
        if not bypass_cache and clean_addr and result.get("status") not in ("no_api_key",):
            _VERIFY_CACHE[cache_key] = (now, result)
        return dict(result)

    if provider == "smtp":
        if _is_cloud_runtime():
            return {
                "status": "skipped_cloud",
                "code": None,
                "enhanced_code": None,
                "raw_reply": None,
                "detail": "Mailbox check unavailable — cloud host blocks outbound Port 25.",
                "provider_used": "smtp",
            }
        if not mx_host:
            return {
                "status": "skipped_no_mx",
                "code": None,
                "enhanced_code": None,
                "raw_reply": None,
                "detail": "No active mail server (MX) available to check.",
                "provider_used": "smtp",
            }
        # Stop probing immediately if our IP was already blocked by this mail server
        blocked_entry = _BLOCKED_MX_CACHE.get(mx_host.lower())
        if not bypass_cache and blocked_entry and (now - blocked_entry[0]) < _CACHE_TTL_SEC:
            return {
                "status": "blocked_or_policy",
                "code": None,
                "enhanced_code": None,
                "raw_reply": blocked_entry[1],
                "detail": "Mailbox check unavailable — our IP is blocked by this mail server.",
                "provider_used": "smtp",
            }
        # Never use a fake .local sender or borrow another company's domain
        verify_from = (os.getenv("SMTP_VERIFY_FROM") or "").strip()
        verify_domain = verify_from.split("@", 1)[1].lower() if "@" in verify_from else ""
        if not verify_from or not verify_domain or "." not in verify_domain or verify_domain.endswith((".local", ".test", ".invalid")):
            return {
                "status": "skipped_no_sender",
                "code": None,
                "enhanced_code": None,
                "raw_reply": None,
                "detail": "Mailbox check unavailable — no real SMTP_VERIFY_FROM sender domain configured.",
                "provider_used": "smtp",
            }
        verify_helo = (os.getenv("SMTP_VERIFY_HELO") or verify_domain).strip()
        try:
            server = smtplib.SMTP(timeout=timeout)
            server.connect(mx_host, 25)
            server.helo(verify_helo)
            server.mail(verify_from)
            code, msg = server.rcpt(clean_addr)
            try:
                server.quit()
            except Exception:
                pass
            raw_text = msg.decode("utf-8", errors="ignore") if isinstance(msg, bytes) else str(msg)
            status, enhanced_code, detail = _classify_smtp_reply(code, raw_text)
            if status == "blocked_or_policy":
                _BLOCKED_MX_CACHE[mx_host.lower()] = (now, raw_text)
                detail = f"Mailbox check unavailable — {detail}"
            result = {
                "status": status,
                "code": code,
                "enhanced_code": enhanced_code,
                "raw_reply": raw_text,
                "detail": detail,
                "provider_used": "smtp",
            }
            if not bypass_cache and clean_addr:
                _VERIFY_CACHE[cache_key] = (now, result)
            return dict(result)
        except (socket.timeout, TimeoutError, smtplib.SMTPServerDisconnected) as exc:
            return {
                "status": "blocked_or_timeout",
                "code": None,
                "enhanced_code": None,
                "raw_reply": str(exc),
                "detail": f"Mailbox check unavailable — {mx_host} timed out or closed connection.",
                "provider_used": "smtp",
            }
        except OSError as exc:
            return {
                "status": "blocked_or_timeout",
                "code": None,
                "enhanced_code": None,
                "raw_reply": str(exc),
                "detail": f"Mailbox check unavailable on Port 25 ({type(exc).__name__}).",
                "provider_used": "smtp",
            }
        except Exception as exc:
            return {
                "status": "unclear",
                "code": None,
                "enhanced_code": None,
                "raw_reply": str(exc),
                "detail": f"Mailbox check unavailable ({type(exc).__name__}).",
                "provider_used": "smtp",
            }

    # Placeholder hook for swapping in another free verification API later
    return {
        "status": "unknown",
        "code": None,
        "enhanced_code": None,
        "raw_reply": None,
        "detail": f"Mailbox check unavailable — verifier provider '{provider}' is not configured.",
        "provider_used": provider,
    }


# ── Step 1: Clean Input Helpers ──────────────────────────────────────────────

def _clean_domain(raw: str) -> str:
    d = (raw or "").strip().lower()
    d = re.sub(r"^https?://", "", d)
    d = d.split("/")[0].split("?")[0].split("#")[0]
    d = d.split("@")[-1] if "@" in d else d
    if d.startswith("www."):
        d = d[4:]
    return d.strip(" .")


def _clean_name_part(raw: str) -> str:
    return re.sub(r"[^a-zA-Z0-9]", "", (raw or "").strip().lower())


def _split_person_name(full_name: str) -> Tuple[str, str]:
    raw = re.sub(r"\([^)]*\)", " ", str(full_name or ""))
    raw = re.sub(r"[,/|·•\-]+", " ", raw)
    tokens = []
    for tok in re.split(r"\s+", raw.strip()):
        c = _clean_name_part(tok)
        if not c or c in _NAME_NOISE_TOKENS or any(ch.isdigit() for ch in c):
            continue
        tokens.append(c)
    if len(tokens) < 2:
        return "", ""
    return tokens[0], tokens[-1]


def _detect_typo(local_part: str, domain: str) -> Optional[str]:
    if not domain:
        return None
    if domain in _EXACT_DOMAIN_TYPOS:
        return f"{local_part}@{_EXACT_DOMAIN_TYPOS[domain]}"
    if domain not in FREE_EMAIL_DOMAINS:
        matches = difflib.get_close_matches(domain, _POPULAR_DOMAINS, n=1, cutoff=0.84)
        if matches and matches[0] != domain:
            return f"{local_part}@{matches[0]}"
    return None


def _suggest_domain_typo_with_mx(domain: str) -> Optional[str]:
    swaps = [
        ("soultion", "solution"), ("soluton", "solution"), ("solutin", "solution"),
        ("recuit", "recruit"), ("recrut", "recruit"), ("stafing", "staffing"),
        ("technolgy", "technology"), ("technolgies", "technologies"),
        ("consulitng", "consulting"), ("consutling", "consulting"),
        ("managment", "management"), ("goup", "group"), ("grpou", "group"),
        ("talnet", "talent"), ("taelnt", "talent"),
    ]
    for bad, good in swaps:
        if bad in domain:
            candidate = domain.replace(bad, good, 1)
            if candidate != domain and _lookup_mx(candidate).get("has_mx"):
                return candidate
    return None


# ── Step 2: Check MX ─────────────────────────────────────────────────────────

def _identify_provider(mx_hosts: List[str]) -> str:
    joined = " ".join(h.lower() for h in mx_hosts)
    for label, markers in _PROVIDER_PATTERNS:
        if any(m in joined for m in markers):
            return label
    return "Custom Mail Server" if mx_hosts else "None"


def _lookup_mx(domain: str) -> Dict[str, Any]:
    now = time.time()
    cached = _MX_CACHE.get(domain)
    if cached and (now - cached[0]) < _CACHE_TTL_SEC:
        data = dict(cached[1])
        data["cached"] = True
        return data

    mx_records: List[str] = []
    has_mx = False
    error: Optional[str] = None
    try:
        import dns.resolver  # type: ignore

        resolver = dns.resolver.Resolver()
        resolver.timeout = 2.5
        resolver.lifetime = 3.5
        answers = resolver.resolve(domain, "MX")
        pairs = sorted(((r.preference, str(r.exchange).rstrip(".")) for r in answers), key=lambda x: x[0])
        mx_records = [host for _, host in pairs if host]
        has_mx = len(mx_records) > 0
    except Exception as exc:
        try:
            socket.setdefaulttimeout(2.0)
            socket.getaddrinfo(domain, None)
            error = "no_mx_record"
        except Exception:
            error = f"dns_error:{type(exc).__name__}"

    result = {
        "domain": domain,
        "has_mx": has_mx,
        "mx_records": mx_records[:6],
        "provider": _identify_provider(mx_records),
        "error": error,
        "cached": False,
    }
    _MX_CACHE[domain] = (now, result)
    return dict(result)


# ── Step 3: Search the Company's Public Pages (+ Public Web) ─────────────────

def _search_company_public_pages(domain: str, first_name: str = "", last_name: str = "") -> Dict[str, Any]:
    """Crawls the company's own public pages (/, /contact, /contact-us, /about, /team)
    plus an optional free public web search for published @domain email addresses."""
    cache_key = f"{domain.lower()}|{first_name.lower()}|{last_name.lower()}"
    now = time.time()
    cached = _PUBLIC_PAGES_CACHE.get(cache_key)
    if cached and (now - cached[0]) < _CACHE_TTL_SEC:
        return dict(cached[1])

    import concurrent.futures
    import requests

    public_emails: Dict[str, Dict[str, str]] = {}
    pages_checked: List[str] = []
    email_re = re.compile(rf"[a-zA-Z0-9._%+-]+@{re.escape(domain)}\b", re.IGNORECASE)
    headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) TalentOpsAI/1.0"}

    def _fetch_company_page(path: str) -> Tuple[Optional[str], Dict[str, Dict[str, str]]]:
        url = f"https://{domain}{path}"
        found_local: Dict[str, Dict[str, str]] = {}
        try:
            resp = requests.get(url, headers=headers, timeout=2.5, allow_redirects=True)
            if resp.status_code != 200 or not resp.text:
                return None, found_local
            text = re.sub(r"<[^>]+>", " ", resp.text)
            for match in email_re.findall(text):
                addr = match.lower().strip(" .;,")
                if addr not in found_local:
                    found_local[addr] = {
                        "url": resp.url or url,
                        "title": f"{domain}{path}",
                        "source_type": "company_page",
                    }
            return url, found_local
        except Exception:
            return None, found_local

    def _fetch_web_search() -> Dict[str, Dict[str, str]]:
        found_local: Dict[str, Dict[str, str]] = {}
        if not (first_name and last_name):
            return found_local
        query = f'"{first_name} {last_name}" "@{domain}"'
        try:
            resp = requests.post(
                "https://html.duckduckgo.com/html/",
                data={"q": query},
                headers=headers,
                timeout=3.5,
            )
            if resp.status_code == 200 and resp.text:
                link_re = re.compile(r'class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>', re.IGNORECASE | re.DOTALL)
                blocks = re.split(r'class="result\s+results_links', resp.text)
                for block in blocks[1:12]:
                    plain = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", block))
                    matches = email_re.findall(plain)
                    if not matches:
                        continue
                    lm = link_re.search(block)
                    raw_url = lm.group(1) if lm else ""
                    if "uddg=" in raw_url:
                        parsed = urllib.parse.parse_qs(urllib.parse.urlparse(raw_url).query)
                        if parsed.get("uddg"):
                            raw_url = parsed["uddg"][0]
                    title = re.sub(r"<[^>]+>", "", lm.group(2)).strip() if lm else domain
                    for match in matches:
                        addr = match.lower().strip(" .;,")
                        if addr not in found_local:
                            found_local[addr] = {
                                "url": raw_url if raw_url.startswith("http") else "",
                                "title": title[:100],
                                "source_type": "public_web",
                            }
        except Exception as exc:
            logger.debug("Public web search skipped: %s", exc)
        return found_local

    # Run all 4 company pages + public web search IN PARALLEL
    paths = ["/", "/contact", "/contact-us", "/about"]
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        page_futures = [pool.submit(_fetch_company_page, p) for p in paths]
        web_future = pool.submit(_fetch_web_search) if (first_name and last_name) else None

        for fut in concurrent.futures.as_completed(page_futures):
            try:
                checked_url, found_local = fut.result()
                if checked_url:
                    pages_checked.append(checked_url)
                for addr, meta in found_local.items():
                    if addr not in public_emails:
                        public_emails[addr] = meta
            except Exception:
                continue

        if web_future is not None:
            try:
                for addr, meta in web_future.result().items():
                    if addr not in public_emails:
                        public_emails[addr] = meta
            except Exception:
                pass

    out = {
        "pages_checked": pages_checked,
        "found": public_emails,
        "count": len(public_emails),
    }
    _PUBLIC_PAGES_CACHE[cache_key] = (now, out)
    return dict(out)


# ── Step 4: Detect Patterns & Generate Candidates ────────────────────────────

def _detect_pattern_from_person(full_name: str, email: str) -> Optional[str]:
    if not full_name or not email or "@" not in email:
        return None
    first, last = _split_person_name(full_name)
    if not first or not last:
        return None
    local = email.split("@", 1)[0].strip().lower()
    mapping = {
        f"{first}.{last}": "first.last",
        f"{first}{last}": "firstlast",
        f"{first}_{last}": "first_last",
        f"{first}-{last}": "first-last",
        f"{first[0]}{last}": "flast",
        f"{first[0]}.{last}": "f.last",
        f"{first[0]}_{last}": "f_last",
        f"{first}{last[0]}": "firstl",
        f"{first}.{last[0]}": "first.l",
        f"{first}_{last[0]}": "first_l",
        f"{first}": "first",
        f"{last}": "last",
        f"{last}.{first}": "last.first",
        f"{last}_{first}": "last_first",
        f"{last}{first[0]}": "lastf",
        f"{last}.{first[0]}": "last.f",
    }
    return mapping.get(local)


def _generate_candidate_emails(
    first: str,
    last: str,
    domain: str,
    preferred_pattern: Optional[str] = None,
    pattern_order: Optional[List[str]] = None,
) -> List[Tuple[str, str]]:
    template_map = {
        "first.last": f"{first}.{last}@{domain}",
        "flast": f"{first[0]}{last}@{domain}",
        "first": f"{first}@{domain}",
        "first_last": f"{first}_{last}@{domain}",
        "first-last": f"{first}-{last}@{domain}",
        "firstlast": f"{first}{last}@{domain}",
        "f.last": f"{first[0]}.{last}@{domain}",
        "f_last": f"{first[0]}_{last}@{domain}",
        "firstl": f"{first}{last[0]}@{domain}",
        "first.l": f"{first}.{last[0]}@{domain}",
        "last.first": f"{last}.{first}@{domain}",
        "lastf": f"{last}{first[0]}@{domain}",
        "last": f"{last}@{domain}",
    }
    default_order = [
        "first.last", "flast", "first", "first_last",
        "firstlast", "f.last", "firstl", "first.l", "last.first",
    ]
    ordered_keys: List[str] = []
    if preferred_pattern and preferred_pattern in template_map:
        ordered_keys.append(preferred_pattern)
    if pattern_order:
        for k in pattern_order:
            if k in template_map and k not in ordered_keys:
                ordered_keys.append(k)
    for k in default_order:
        if k not in ordered_keys:
            ordered_keys.append(k)

    seen = set()
    out: List[Tuple[str, str]] = []
    for pat in ordered_keys:
        addr = template_map[pat]
        if addr not in seen:
            seen.add(addr)
            out.append((pat, addr))
    return out


def _query_domain_contacts_from_store(
    domain: str,
    limit: int = 50,
    sample_limit: int = 400,
    exclude_email: Optional[str] = None,
    exclude_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Read-only lookup in local DuckDB/Parquet recruiter_store. Zero Postgres/Supabase cost."""
    try:
        from ..services.recruiter_store import recruiter_store

        if not getattr(recruiter_store, "_loaded", False):
            if _is_cloud_runtime():
                return {"loaded": False, "total": 0, "contacts": [], "known_emails": set(), "pattern": None, "pattern_counts": {}, "pattern_order": []}
            recruiter_store._ensure_loaded()

        if not getattr(recruiter_store, "_loaded", False) or recruiter_store._conn is None:
            return {"loaded": False, "total": 0, "contacts": [], "known_emails": set(), "pattern": None, "pattern_counts": {}, "pattern_order": []}

        con = recruiter_store._conn.cursor()
        like_pat = f"%@{domain.lower()}"
        excl_email = (exclude_email or "").strip().lower()
        excl_first, excl_last = _split_person_name(exclude_name or "") if exclude_name else ("", "")

        total_row = con.execute(
            "SELECT COUNT(*) FROM recruiters WHERE LOWER(COALESCE(email, '')) LIKE ?",
            [like_pat],
        ).fetchone()
        total = int(total_row[0] or 0) if total_row else 0

        # Remove every row matching excl_email (under ANY name) BEFORE counting pattern votes
        if excl_email:
            email_rows = con.execute(
                "SELECT DISTINCT LOWER(TRIM(email)) FROM recruiters WHERE LOWER(COALESCE(email, '')) LIKE ? AND LOWER(TRIM(email)) != ?",
                [like_pat, excl_email],
            ).fetchall()
        else:
            email_rows = con.execute(
                "SELECT DISTINCT LOWER(TRIM(email)) FROM recruiters WHERE LOWER(COALESCE(email, '')) LIKE ?",
                [like_pat],
            ).fetchall()
        known_emails = {str(er[0]).strip().lower() for er in email_rows if er and er[0]}

        rows = con.execute(
            """
            SELECT recruiter_name, email, title, company_id, email_status
            FROM recruiters
            WHERE LOWER(COALESCE(email, '')) LIKE ?
              AND recruiter_name IS NOT NULL
              AND TRIM(recruiter_name) LIKE '% %'
            ORDER BY CASE WHEN LOWER(COALESCE(email_status, '')) IN ('verified', 'valid', 'deliverable') THEN 0 ELSE 1 END
            LIMIT ?
            """,
            [like_pat, max(limit, sample_limit)],
        ).fetchall()

        contacts: List[Dict[str, Any]] = []
        pattern_counter: Counter[str] = Counter()
        for r in rows:
            name = str(r[0] or "").strip()
            addr = str(r[1] or "").strip().lower()
            if not addr or "@" not in addr:
                continue
            # Exclude target record under ANY name when blind testing
            if excl_email and addr == excl_email:
                known_emails.discard(addr)
                continue
            if excl_first and excl_last:
                nf, nl = _split_person_name(name)
                if nf == excl_first and nl == excl_last:
                    known_emails.discard(addr)
                    continue
            if addr.split("@", 1)[0] in ROLE_ACCOUNT_PREFIXES:
                continue
            title = str(r[2] or "").strip()
            company = str(r[3] or "").strip()
            estatus = str(r[4] or "unknown").strip().lower()
            pat = _detect_pattern_from_person(name, addr)
            if pat:
                pattern_counter[pat] += 2 if estatus in ("verified", "valid", "deliverable") else 1
            if len(contacts) < limit:
                contacts.append({
                    "name": name or "Unknown",
                    "email": addr,
                    "title": title,
                    "company": company,
                    "status": estatus,
                    "pattern": pat,
                })

        ranked = [p for p, _ in pattern_counter.most_common(8)]
        return {
            "loaded": True,
            "total": total,
            "contacts": contacts,
            "known_emails": known_emails,
            "pattern": ranked[0] if ranked else None,
            "pattern_counts": dict(pattern_counter.most_common(6)),
            "pattern_order": ranked,
        }
    except Exception as exc:
        logger.debug("recruiter_store domain lookup skipped: %s", exc)
        return {"loaded": False, "total": 0, "contacts": [], "known_emails": set(), "pattern": None, "pattern_counts": {}, "pattern_order": []}


def _lookup_exact_email_in_store(email: str) -> Optional[Dict[str, Any]]:
    try:
        from ..services.recruiter_store import recruiter_store

        if not getattr(recruiter_store, "_loaded", False) or recruiter_store._conn is None:
            return None
        con = recruiter_store._conn.cursor()
        row = con.execute(
            "SELECT recruiter_name, title, company_id, email_status FROM recruiters WHERE LOWER(COALESCE(email, '')) = ? LIMIT 1",
            [email.lower()],
        ).fetchone()
        if not row:
            return None
        return {
            "name": str(row[0] or "").strip(),
            "title": str(row[1] or "").strip(),
            "company": str(row[2] or "").strip(),
            "status": str(row[3] or "known").strip().lower(),
        }
    except Exception:
        return None


# ── Step 5: Test for Catch-All ───────────────────────────────────────────────

def _test_catchall(domain: str, mx_host: Optional[str]) -> Dict[str, Any]:
    """Tests whether the domain accepts a guaranteed-fake random email via `verify_mailbox()`.
    If the fake address is refused due to policy/IP block, timeout, or unclear reply,
    catch-all status is STRICTLY Unknown (None), NEVER 'not catch-all'."""
    if not mx_host:
        return {
            "is_catchall": None,
            "status": "no_mx",
            "enhanced_code": None,
            "raw_reply": None,
            "reason": "No mail server to test for catch-all.",
        }
    now = time.time()
    cached = _CATCHALL_CACHE.get(domain)
    if cached and (now - cached[0]) < _CACHE_TTL_SEC:
        return dict(cached[1])

    fake_addr = f"talentops_zxq99nonexistent_{int(now) % 100000}@{domain}"
    probe = verify_mailbox(fake_addr, mx_host=mx_host)
    st = probe["status"]
    if st == "accepted":
        result = {
            "is_catchall": True,
            "status": "catch_all",
            "enhanced_code": probe.get("enhanced_code"),
            "raw_reply": probe.get("raw_reply"),
            "reason": f"Server accepted a fake test address ({fake_addr}) — domain is catch-all.",
        }
    elif st == "rejected":
        result = {
            "is_catchall": False,
            "status": "strict",
            "enhanced_code": probe.get("enhanced_code"),
            "raw_reply": probe.get("raw_reply"),
            "reason": f"Server clearly rejected fake test address as nonexistent — domain is NOT catch-all. ({probe['detail']})",
        }
    else:
        result = {
            "is_catchall": None,
            "status": "unknown",
            "probe_status": st,
            "enhanced_code": probe.get("enhanced_code"),
            "raw_reply": probe.get("raw_reply"),
            "reason": f"Catch-all status is Unknown — fake test address was not definitively accepted or rejected. ({probe['detail']})",
        }
    _CATCHALL_CACHE[domain] = (now, result)
    return dict(result)


# ── Step 6: Label Classifier (Strict Rules — NEVER fake Verified) ────────────

def _classify_result(
    syntax_valid: bool,
    is_disposable: bool,
    has_mx: bool,
    is_catchall: Optional[bool],
    mailbox_status: str,
    mailbox_detail: str,
    found_publicly_info: Optional[Dict[str, str]] = None,
    in_database: bool = False,
    suggestion: Optional[str] = None,
) -> Tuple[str, int, str]:
    """Returns exact (label, score, plain_english_reason).
    NEVER returns 'Verified' unless mailbox_status == 'accepted' AND is_catchall is False."""
    if not syntax_valid:
        return LABEL_INVALID, 0, "Email format is invalid."
    if is_disposable:
        return LABEL_INVALID, 5, "Disposable / throwaway email domain."
    if not has_mx:
        extra = f" Did you mean {suggestion}?" if suggestion else ""
        return LABEL_NO_MX, 0, f"Domain has no active mail server (MX).{extra}"
    if mailbox_status == "rejected":
        return LABEL_INVALID, 5, f"Rejected by mail server: {mailbox_detail}"
    if mailbox_status == "accepted" and is_catchall is False:
        return LABEL_VERIFIED, 98, f"Real mailbox check passed and domain is not catch-all. {mailbox_detail}"
    if found_publicly_info:
        src = found_publicly_info.get("title") or found_publicly_info.get("url") or "company public page"
        if is_catchall is True:
            return LABEL_FOUND_PUBLICLY, 85, f"Found publicly on {src} (note: domain is catch-all so mailbox cannot be individually pinged)."
        return LABEL_FOUND_PUBLICLY, 90, f"Found publicly on {src}."
    if is_catchall is True:
        return LABEL_GUESS_CATCHALL, (62 if in_database else 45), "Domain is catch-all — it accepts every address, so this mailbox cannot be proven without sending."
    if suggestion:
        return LABEL_GUESS_UNVERIFIED, 20, f"Possible typo detected — did you mean {suggestion}?"
    if in_database:
        return LABEL_GUESS_UNVERIFIED, 78, f"Exists in your TalentOps database, but mailbox could not be verified live ({mailbox_detail})."
    return LABEL_GUESS_UNVERIFIED, 35, f"Not verified live ({mailbox_detail})."


def _evaluate_single_email(
    raw_email: str,
    full_name: Optional[str] = None,
    run_smtp: bool = True,
    catchall_override: Optional[Dict[str, Any]] = None,
    public_info: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    clean_email = (raw_email or "").strip().lower()
    qe = EmailQualityEngine.evaluate(email=clean_email, person_name=full_name, skip_live_dns=True)

    if not qe.syntax_valid:
        label, score, reason = _classify_result(
            syntax_valid=False, is_disposable=False, has_mx=False,
            is_catchall=None, mailbox_status="skipped", mailbox_detail="Invalid syntax.",
        )
        return {
            "email": clean_email,
            "label": label,
            "verdict": _LABEL_TO_KEY[label],
            "score": score,
            "reason": reason,
            "reasons": [reason],
            "suggestion": None,
            "provider": "None",
            "mx_records": [],
            "checks": {"syntax": False, "domain": False, "mx": False, "disposable": False, "role_account": False, "free_provider": False, "typo_free": True, "known_in_db": False, "catch_all": None, "smtp": "skipped", "smtp_detail": "Invalid syntax."},
            "known_contact": None,
            "web_evidence": None,
        }

    local_part, domain = clean_email.split("@", 1)
    suggestion = _detect_typo(local_part, domain)
    mx_info = _lookup_mx(domain)
    has_mx = bool(mx_info["has_mx"])
    mx_records = mx_info["mx_records"]
    mx_host = mx_records[0] if mx_records else None
    provider = mx_info["provider"]
    if not has_mx and not suggestion:
        fixed_domain = _suggest_domain_typo_with_mx(domain)
        if fixed_domain:
            suggestion = f"{local_part}@{fixed_domain}"

    is_disposable = domain in DISPOSABLE_DOMAINS
    is_free = domain in FREE_EMAIL_DOMAINS
    is_role = local_part in ROLE_ACCOUNT_PREFIXES
    known_contact = _lookup_exact_email_in_store(clean_email)

    # Catch-all test then mailbox verify via single swappable `verify_mailbox()`
    is_catchall: Optional[bool] = None
    mb_res: Dict[str, Any] = {
        "status": "skipped",
        "code": None,
        "enhanced_code": None,
        "raw_reply": None,
        "detail": "Live mailbox check not requested.",
        "provider_used": "none",
    }
    if has_mx and not is_disposable and run_smtp:
        ca = catchall_override if catchall_override is not None else _test_catchall(domain, mx_host)
        is_catchall = ca.get("is_catchall")
        if is_catchall is True:
            mb_res = {
                "status": "catch_all",
                "code": None,
                "enhanced_code": ca.get("enhanced_code"),
                "raw_reply": ca.get("raw_reply"),
                "detail": ca.get("reason", "Catch-all domain."),
                "provider_used": "smtp",
            }
        elif is_catchall is None:
            # Checker is blocked / policy refused / no real sender / timed out / cloud mode -> do NOT re-ping!
            mb_res = {
                "status": ca.get("probe_status") or ca.get("status") or "unknown",
                "code": None,
                "enhanced_code": ca.get("enhanced_code"),
                "raw_reply": ca.get("raw_reply"),
                "detail": ca.get("reason", "Mailbox check unavailable."),
                "provider_used": "smtp",
            }
        else:
            mb_res = verify_mailbox(clean_email, mx_host=mx_host)

    label, score, reason = _classify_result(
        syntax_valid=True,
        is_disposable=is_disposable,
        has_mx=has_mx,
        is_catchall=is_catchall,
        mailbox_status=mb_res["status"],
        mailbox_detail=mb_res["detail"],
        found_publicly_info=public_info,
        in_database=(known_contact is not None),
        suggestion=suggestion,
    )

    return {
        "email": clean_email,
        "label": label,
        "verdict": _LABEL_TO_KEY[label],
        "score": score,
        "reason": reason,
        "reasons": [reason],
        "suggestion": suggestion,
        "provider": provider,
        "mx_records": mx_records,
        "checks": {
            "syntax": True,
            "domain": bool(qe.domain_valid),
            "mx": has_mx,
            "disposable": is_disposable,
            "role_account": is_role,
            "free_provider": is_free,
            "typo_free": suggestion is None,
            "known_in_db": known_contact is not None,
            "catch_all": is_catchall,
            "smtp": mb_res["status"],
            "smtp_code": mb_res.get("code"),
            "enhanced_code": mb_res.get("enhanced_code"),
            "raw_reply": mb_res.get("raw_reply"),
            "smtp_detail": mb_res["detail"],
            "verifier_provider": mb_res.get("provider_used", "smtp"),
        },
        "known_contact": known_contact,
        "web_evidence": public_info,
    }


# ── Request Models ───────────────────────────────────────────────────────────

class SingleVerifyRequest(BaseModel):
    email: str = Field(..., max_length=254)
    full_name: Optional[str] = Field(None, max_length=120)
    run_smtp: bool = Field(True)


class FindEmailRequest(BaseModel):
    first_name: str = Field(..., max_length=80)
    last_name: str = Field(..., max_length=80)
    domain: str = Field(..., max_length=200)
    run_smtp: bool = Field(True)
    blind_test: bool = Field(False, description="Exclude the test person from DB and bypass caches.")
    exclude_email: Optional[str] = Field(None, max_length=254, description="Optional email to exclude during blind test.")


class DomainSearchRequest(BaseModel):
    domain: str = Field(..., max_length=200)
    limit: int = Field(50, ge=1, le=50)


class BulkVerifyRequest(BaseModel):
    emails: List[str] = Field(..., max_length=500)


# ── Routes ───────────────────────────────────────────────────────────────────

@router.post("/verify")
def verify_single_email(
    payload: SingleVerifyRequest,
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    return {
        "success": True,
        "cloud_mode": _is_cloud_runtime(),
        "result": _evaluate_single_email(
            payload.email,
            full_name=payload.full_name,
            run_smtp=payload.run_smtp,
        ),
    }


@router.post("/find")
def find_person_email(
    payload: FindEmailRequest,
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    pipeline_steps: List[Dict[str, str]] = []

    # ── STEP 1: Clean input ──────────────────────────────────────────────────
    first, last = _split_person_name(f"{payload.first_name} {payload.last_name}")
    domain = _clean_domain(payload.domain)
    if not first or not last or not domain or "." not in domain:
        raise HTTPException(status_code=400, detail="Please enter first name, last name, and a valid company website.")
    pipeline_steps.append({"step": "1. Clean input", "status": "done", "detail": f"{first.title()} {last.title()} @ {domain}"})

    # ── STEP 2: Check MX ─────────────────────────────────────────────────────
    mx_info = _lookup_mx(domain)
    has_mx = bool(mx_info["has_mx"])
    mx_host = mx_info["mx_records"][0] if mx_info["mx_records"] else None
    provider = mx_info["provider"]
    if not has_mx:
        typo_dom = _suggest_domain_typo_with_mx(domain)
        reason = f"Domain '{domain}' has no active mail server (MX)." + (f" Did you mean {typo_dom}?" if typo_dom else "")
        pipeline_steps.append({"step": "2. Check MX", "status": "failed", "detail": reason})
        guess = f"{first}.{last}@{domain}"
        no_mx_row = {
            "email": guess,
            "pattern": "first.last",
            "label": LABEL_NO_MX,
            "verdict": _LABEL_TO_KEY[LABEL_NO_MX],
            "score": 0,
            "source": "MX check failed",
            "reason": reason,
            "reasons": [reason],
            "suggestion": f"{first}.{last}@{typo_dom}" if typo_dom else None,
            "provider": "None",
            "mx_records": [],
            "web_evidence": None,
        }
        return {
            "success": True,
            "cloud_mode": _is_cloud_runtime(),
            "query": {"first_name": first.title(), "last_name": last.title(), "domain": domain},
            "provider": "None",
            "has_mx": False,
            "is_catchall": None,
            "detected_pattern": None,
            "pattern_sample_size": 0,
            "web_matches_found": 0,
            "pipeline_steps": pipeline_steps,
            "best_match": no_mx_row,
            "candidates": [no_mx_row],
        }
    pipeline_steps.append({"step": "2. Check MX", "status": "done", "detail": f"Active ({provider}: {mx_host})"})

    # ── STEP 3: Search the company's public pages (+ public web) ─────────────
    pub_info = _search_company_public_pages(domain, first_name=first, last_name=last)
    public_emails: Dict[str, Dict[str, str]] = pub_info.get("found") or {}
    pipeline_steps.append({
        "step": "3. Search public pages",
        "status": "done",
        "detail": f"Checked {len(pub_info.get('pages_checked', []))} page(s) + web; found {len(public_emails)} public email(s).",
    })

    # ── STEP 4: Generate patterns (detected pattern first) ───────────────────
    domain_data = _query_domain_contacts_from_store(
        domain,
        limit=25,
        sample_limit=400,
        exclude_email=payload.exclude_email if payload.blind_test else None,
        exclude_name=f"{first} {last}" if payload.blind_test else None,
    )
    preferred_pattern = domain_data.get("pattern")
    pattern_order = domain_data.get("pattern_order") or []
    known_domain_emails = domain_data.get("known_emails") or set()
    pattern_counts = domain_data.get("pattern_counts") or {}
    total_samples = sum(pattern_counts.values()) or 0

    candidates_raw = _generate_candidate_emails(first, last, domain, preferred_pattern=preferred_pattern, pattern_order=pattern_order)

    # Put any exact matching public email for this person at the very front
    person_public_emails: Dict[str, Dict[str, str]] = {}
    for paddr, pmeta in public_emails.items():
        local_p = paddr.split("@", 1)[0]
        if first in local_p or last in local_p or paddr in {a for _, a in candidates_raw}:
            person_public_emails[paddr] = pmeta

    candidate_pairs: List[Tuple[str, str]] = []
    seen_addrs = set()
    for paddr in person_public_emails:
        candidate_pairs.append(("public_page", paddr))
        seen_addrs.add(paddr)
    for pat, addr in candidates_raw:
        if addr not in seen_addrs:
            candidate_pairs.append((pat, addr))
            seen_addrs.add(addr)

    pipeline_steps.append({
        "step": "4. Generate patterns",
        "status": "done",
        "detail": (f"Detected pattern '{preferred_pattern}' ({total_samples} sample(s))" if preferred_pattern else "No prior company pattern — using standard order")
        + f"; {len(candidate_pairs)} candidate(s).",
    })

    # ── STEP 5: Test for catch-all ───────────────────────────────────────────
    active_provider = (os.getenv("EMAIL_VERIFIER_PROVIDER") or "smtp").strip().lower()
    if active_provider == "hunter":
        # Free Hunter quota protection: skip synthetic catch-all probe (Hunter checks accept_all itself!)
        ca_info = {"is_catchall": None, "status": "provider_handles", "reason": "Skipped fake catch-all probe to save free Hunter quota (Hunter returns accept_all directly)."}
    elif payload.run_smtp:
        ca_info = _test_catchall(domain, mx_host)
    else:
        ca_info = {"is_catchall": None, "status": "skipped", "reason": "Catch-all test skipped."}
    is_catchall = ca_info.get("is_catchall")
    pipeline_steps.append({
        "step": "5. Test for catch-all",
        "status": "done" if is_catchall is not None else "warning",
        "detail": ca_info["reason"],
    })

    # ── STEP 6: Verify candidates (free API checks TOP candidate only!) ──────
    results: List[Dict[str, Any]] = []
    full_lower = f"{first} {last}"
    candidates_to_check = candidate_pairs[:10]

    for idx, (pat_label, addr) in enumerate(candidates_to_check):
        pub_meta = person_public_emails.get(addr)
        in_db = addr.lower() in known_domain_emails
        true_pat = _detect_pattern_from_person(full_lower, addr) or pat_label
        pat_votes = int(pattern_counts.get(true_pat, 0) or 0)

        # Free quota protection: when using an optional API (like Hunter 50/mo), check ONLY the top candidate!
        should_verify_this_row = payload.run_smtp and (idx == 0 if active_provider == "hunter" else True)
        if should_verify_this_row:
            ev = _evaluate_single_email(
                addr,
                full_name=full_lower,
                run_smtp=True,
                catchall_override=None if active_provider == "hunter" else ca_info,
                public_info=pub_meta,
            )
            if payload.blind_test:
                ev["checks"]["known_in_db"] = False
                ev["known_contact"] = None
        else:
            ev = _evaluate_single_email(
                addr,
                full_name=full_lower,
                run_smtp=False,
                catchall_override=ca_info,
                public_info=pub_meta,
            )
            ev["checks"]["smtp_detail"] = "Skipped to conserve free monthly API quota (only top candidate checked)."

        if ev["label"] == LABEL_GUESS_UNVERIFIED:
            if in_db and preferred_pattern and true_pat == preferred_pattern:
                ev["source"] = f"Database + pattern ({preferred_pattern}: {pat_votes}/{total_samples})"
                ev["score"] = 84
                ev["reason"] = f"Matches your TalentOps database and company pattern '{preferred_pattern}' ({pat_votes}/{total_samples} weighted colleagues). Mailbox not verified live: {ev['checks']['smtp_detail']}"
            elif in_db:
                ev["source"] = "TalentOps Database (seen email)"
                ev["score"] = 78
                ev["reason"] = f"Seen in your TalentOps database. Mailbox not verified live: {ev['checks']['smtp_detail']}"
            elif preferred_pattern and true_pat == preferred_pattern:
                ev["source"] = f"Company pattern ({preferred_pattern}: {pat_votes}/{total_samples})"
                ev["score"] = 70
                ev["reason"] = f"Matches company pattern '{preferred_pattern}' ({pat_votes}/{total_samples} weighted colleagues). Mailbox not verified live: {ev['checks']['smtp_detail']}"
            elif pat_votes > 0:
                ev["source"] = f"Secondary pattern ({true_pat}: {pat_votes}/{total_samples})"
                ev["score"] = 40
                ev["reason"] = f"Seen in {pat_votes}/{total_samples} weighted colleagues. Mailbox not verified live: {ev['checks']['smtp_detail']}"
            else:
                ev["source"] = "Unverified pattern guess"
                ev["score"] = max(10, 26 - len(results) * 2)
                ev["reason"] = f"Unverified guess (0 matching colleagues). Mailbox not verified live: {ev['checks']['smtp_detail']}"
        elif ev["label"] == LABEL_FOUND_PUBLICLY:
            ev["source"] = f"Public page / web ({pub_meta.get('title') or domain})" if pub_meta else "Public page"
        elif ev["label"] == LABEL_VERIFIED:
            ev["source"] = f"Verified via {ev['checks'].get('verifier_provider', 'smtp')}"
        elif ev["label"] == LABEL_GUESS_CATCHALL:
            ev["source"] = "Catch-all domain"
            if in_db:
                ev["score"] = 62
                ev["reason"] = "Seen in your database, but domain is catch-all — accepts every address so mailbox cannot be proven."
            elif preferred_pattern and true_pat == preferred_pattern:
                ev["score"] = 55
                ev["reason"] = f"Matches company pattern '{preferred_pattern}', but domain is catch-all — accepts every address."
        else:
            ev["source"] = ev["label"]

        ev["pattern"] = true_pat
        ev["pattern_votes"] = pat_votes
        ev["reasons"] = [ev["reason"]]
        results.append(ev)

    # Sort: Verified > Found publicly > Guess (catch-all) / DB / pattern > Unverified > Invalid > No mail server
    label_rank = {
        LABEL_VERIFIED: 0,
        LABEL_FOUND_PUBLICLY: 1,
        LABEL_GUESS_CATCHALL: 2,
        LABEL_GUESS_UNVERIFIED: 3,
        LABEL_INVALID: 4,
        LABEL_NO_MX: 5,
    }
    results.sort(key=lambda r: (label_rank.get(r["label"], 9), -r["score"]))
    verified_cnt = sum(1 for r in results if r["label"] == LABEL_VERIFIED)
    pipeline_steps.append({
        "step": "6. Verify",
        "status": "done",
        "detail": f"Checked {len(results)} candidate(s) — {verified_cnt} Verified, {len(person_public_emails)} Found publicly.",
    })

    return {
        "success": True,
        "cloud_mode": _is_cloud_runtime(),
        "query": {"first_name": first.title(), "last_name": last.title(), "domain": domain},
        "provider": provider,
        "has_mx": True,
        "is_catchall": is_catchall,
        "detected_pattern": preferred_pattern,
        "pattern_sample_size": total_samples,
        "web_matches_found": len(person_public_emails),
        "pipeline_steps": pipeline_steps,
        "best_match": results[0] if results else None,
        "candidates": results[:10],
    }


@router.post("/domain-search")
def search_domain_emails(
    payload: DomainSearchRequest,
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    domain = _clean_domain(payload.domain)
    if not domain or "." not in domain:
        raise HTTPException(status_code=400, detail="Please enter a valid company domain (example: stripe.com).")

    mx_info = _lookup_mx(domain)
    domain_data = _query_domain_contacts_from_store(domain, limit=payload.limit)

    return {
        "success": True,
        "domain": domain,
        "has_mx": mx_info["has_mx"],
        "provider": mx_info["provider"],
        "mx_records": mx_info["mx_records"],
        "detected_pattern": domain_data.get("pattern"),
        "pattern_counts": domain_data.get("pattern_counts", {}),
        "total_contacts": domain_data.get("total", 0),
        "contacts": domain_data.get("contacts", []),
        "store_loaded": domain_data.get("loaded", False),
    }


@router.post("/bulk-verify")
def bulk_verify_emails(
    payload: BulkVerifyRequest,
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    seen = set()
    cleaned: List[str] = []
    duplicates_removed = 0
    for raw in payload.emails:
        e = (raw or "").strip().lower()
        if not e:
            continue
        if e in seen:
            duplicates_removed += 1
            continue
        seen.add(e)
        cleaned.append(e)
        if len(cleaned) >= _MAX_BULK_EMAILS:
            break

    if not cleaned:
        raise HTTPException(status_code=400, detail="Please paste at least one email address.")

    results: List[Dict[str, Any]] = []
    counts = {
        "verified": 0,
        "found_publicly": 0,
        "guess_catch_all": 0,
        "guess_unverified": 0,
        "invalid": 0,
        "no_mail_server": 0,
        "role_accounts": 0,
        "disposable": 0,
    }
    for email in cleaned:
        ev = _evaluate_single_email(email, run_smtp=False)
        results.append(ev)
        v = ev["verdict"]
        counts[v] = counts.get(v, 0) + 1
        if ev["checks"].get("role_account"):
            counts["role_accounts"] += 1
        if ev["checks"].get("disposable"):
            counts["disposable"] += 1

    total = len(results)
    bounce_risk_pct = round(((counts["invalid"] + counts["no_mail_server"] + counts["guess_catch_all"] * 0.35) / total) * 100, 1) if total else 0.0

    return {
        "success": True,
        "truncated_to_limit": len(payload.emails) > _MAX_BULK_EMAILS,
        "max_limit": _MAX_BULK_EMAILS,
        "summary": {
            "total": total,
            "duplicates_removed": duplicates_removed,
            "bounce_risk_pct": bounce_risk_pct,
            "valid": counts["verified"],
            "risky": counts["guess_catch_all"] + counts["guess_unverified"],
            "invalid": counts["invalid"] + counts["no_mail_server"],
            **counts,
        },
        "results": results,
    }
