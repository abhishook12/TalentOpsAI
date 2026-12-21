import json
import re
import logging
from ..services.sync_layer import sync_manager
from fastapi import APIRouter, Depends, HTTPException, Query, Response, Request
from ..core.limiter import limiter
from sqlalchemy.orm import Session, joinedload, contains_eager, selectinload
from sqlalchemy import text
from pydantic import BaseModel
from typing import Any, List, Optional
from ..database import get_db
from ..services.auth_service import get_current_user_from_request
from ..models.auth_models import User
from ..services.auth_service import require_role
from ..config import is_primary_admin
from ..models.models import Recruiter, Company

logger = logging.getLogger("talentops")

from ..utils.state_mapper import normalize_state, extract_state_detailed
from ..utils.state_recovery import infer_state_from_sources
from ..utils.filters import apply_state_filter, apply_company_filter
from ..utils.logo_domains import select_logo_domain
from ..utils.phone_normalizer import format_us_phone
from ..utils.normalizer import normalize_text, extract_domain
from .analytics import analytics_cache
router = APIRouter()

EMAIL_PATTERN = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
PHONE_PATTERN = re.compile(r"\+?\d[\d\s().-]{7,}\d")

class RecruiterCreate(BaseModel):
    recruiter_name: str
    email: str
    phone: Optional[str] = None
    email2: Optional[str] = None
    phone2: Optional[str] = None
    email3: Optional[str] = None
    phone3: Optional[str] = None
    email4: Optional[str] = None
    phone4: Optional[str] = None
    linkedin: Optional[str] = None
    title: Optional[str] = None
    specialization: Optional[str] = None
    notes: Optional[str] = None
    company_id: Optional[int] = None
    company_name: Optional[str] = None
    location: Optional[str] = None
    is_active: Optional[bool] = True
    needs_review: Optional[bool] = False
    review_reason: Optional[str] = None

class RecruiterUpdate(BaseModel):
    recruiter_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    email2: Optional[str] = None
    phone2: Optional[str] = None
    email3: Optional[str] = None
    phone3: Optional[str] = None
    email4: Optional[str] = None
    phone4: Optional[str] = None
    linkedin: Optional[str] = None
    title: Optional[str] = None
    specialization: Optional[str] = None
    notes: Optional[str] = None
    company_id: Optional[int] = None
    company_name: Optional[str] = None
    location: Optional[str] = None
    is_active: Optional[bool] = None

class RecruiterBatchUpdate(BaseModel):
    ids: List[int]
    recruiter_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    email2: Optional[str] = None
    phone2: Optional[str] = None
    email3: Optional[str] = None
    phone3: Optional[str] = None
    email4: Optional[str] = None
    phone4: Optional[str] = None
    linkedin: Optional[str] = None
    specialization: Optional[str] = None
    notes: Optional[str] = None
    company_id: Optional[int] = None
    location: Optional[str] = None
    is_active: Optional[bool] = None


def _parse_json_blob(value):
    if not value:
        return None
    if isinstance(value, (dict, list)):
        return value
    try:
        return json.loads(value)
    except Exception:
        return None


def _split_loose_values(value):
    if not value or value == "0.0" or value == 0 or value == 0.0:
        return []
    if isinstance(value, (list, tuple, set)):
        values = []
        for item in value:
            values.extend(_split_loose_values(item))
        return values
    text = str(value).strip()
    if not text or text.lower() in ("0.0", "0", "none", "null", "nan", "[]"):
        return []
    if text.startswith("[") and text.endswith("]"):
        try:
            parsed = json.loads(text)
            if isinstance(parsed, (list, tuple, set)):
                return _split_loose_values(parsed)
        except Exception:
            pass
    return [part.strip().strip("'\"[]") for part in re.split(r"[,\n;|]+", text) if part.strip().strip("'\"[]") and part.strip().strip("'\"[]").lower() not in ("0.0", "0", "none", "null", "nan")]


def _collect_text_values(value):
    if value is None:
        return []
    if isinstance(value, list):
        values = []
        for item in value:
            values.extend(_collect_text_values(item))
        return values
    if isinstance(value, dict):
        values = []
        for item in value.values():
            values.extend(_collect_text_values(item))
        return values
    text = str(value).strip()
    return [text] if text else []


def _dedupe_values(values, normalizer):
    seen = set()
    deduped = []
    for value in values:
        normalized = normalizer(value)
        if not normalized or normalized in seen:
            continue
        seen.add(normalized)
        deduped.append(value)
    return deduped


def _normalize_email(value):
    if not value:
        return ""
    clean = str(value).strip().strip("'\"[]()<>,;").lower()
    if clean.endswith("@noemail.talentops") or clean.endswith("@unknown.com"):
        return ""
    return clean if "@" in clean else ""


def _normalize_phone(value):
    if not value:
        return ""
    clean = str(value).strip().strip("'\"[]()<>,;")
    digits = re.sub(r"\D", "", clean)
    if len(digits) >= 10:
        return digits[-10:]
    return digits if len(digits) >= 7 else ""


def _search_quality_tier(record):
    score = record.get("completeness_score")
    if score is None or (isinstance(score, float) and score != score):
        completeness = 0
    else:
        try:
            completeness = int(score)
        except (ValueError, TypeError):
            completeness = 0
            
    if record.get("needs_review"):
        return "needs_review"
    if completeness >= 80:
        return "high"
    if completeness >= 50:
        return "medium"
    return "low"


def _match_reason_for_row(row, query: str, normalized_query: str, query_digits: str, query_domain: str) -> str:
    normalized_recruiter_name = str(row.get("normalized_recruiter_name") or "")
    normalized_company_name = str(row.get("normalized_company_name") or "")
    if normalized_query and normalized_recruiter_name == normalized_query:
        return "recruiter_name_exact"
    if normalized_query and normalized_company_name == normalized_query:
        return "company_exact"

    emails = [row.get("email"), row.get("email2"), row.get("email3"), row.get("email4"), row.get("alternate_emails")]
    if any(_normalize_email(value) == query.lower() for value in emails if value):
        return "email_exact"

    phones = [row.get("phone"), row.get("phone2"), row.get("phone3"), row.get("phone4"), row.get("alternate_phones")]
    if query_digits and any(re.sub(r"\D+", "", _normalize_phone(value)) == query_digits for value in phones if value):
        return "phone_exact"

    if query_domain and (
        any(extract_domain(value) == query_domain for value in emails if value)
        or extract_domain(row.get("website") or "") == query_domain
        or extract_domain(row.get("email_pattern") or "") == query_domain
    ):
        return "domain_exact"

    recruiter_name = str(row.get("recruiter_name") or "").lower()
    company_name = str(row.get("company_name") or "").lower()
    q_lower = query.lower()
    if recruiter_name.startswith(q_lower):
        return "recruiter_name_prefix"
    if company_name.startswith(q_lower):
        return "company_prefix"
    if q_lower in recruiter_name:
        return "recruiter_name_fuzzy"
    if q_lower in company_name:
        return "company_fuzzy"
    return "metadata_fuzzy"


def _refine_search_score(row, query: str, normalized_query: str, query_digits: str, query_domain: str) -> int:
    score = int(row.get("relevance_score") or 0)
    normalized_recruiter_name = str(row.get("normalized_recruiter_name") or "")
    normalized_company_name = str(row.get("normalized_company_name") or "")
    q_lower = query.lower()

    if normalized_query:
        if normalized_recruiter_name == normalized_query:
            score += 120
        elif normalized_recruiter_name.startswith(normalized_query):
            score += 45
        if normalized_company_name == normalized_query:
            score += 90
        elif normalized_company_name.startswith(normalized_query):
            score += 30

    if query_domain:
        email_values = [row.get("email"), row.get("email2"), row.get("email3"), row.get("email4"), row.get("alternate_emails")]
        if any(extract_domain(value) == query_domain for value in email_values if value):
            score += 140
        if extract_domain(row.get("website") or "") == query_domain or extract_domain(row.get("email_pattern") or "") == query_domain:
            score += 110

    if query_digits:
        phone_values = [row.get("phone"), row.get("phone2"), row.get("phone3"), row.get("phone4"), row.get("alternate_phones")]
        if any(re.sub(r"\D+", "", _normalize_phone(value)) == query_digits for value in phone_values if value):
            score += 120

    location = str(row.get("location") or "").lower()
    state = str(row.get("state") or row.get("company_state") or "").lower()
    if q_lower and q_lower in location:
        score += 28
    if q_lower and q_lower == state:
        score += 36

    completeness = int(row.get("completeness_score") or 0)
    score += min(completeness // 4, 25)
    if row.get("is_active"):
        score += 8
    if row.get("needs_review"):
        score -= 20
    if row.get("location_confidence") == "high":
        score += 8
    elif row.get("location_confidence") == "manual_review":
        score -= 8
    if row.get("state_source") in {"company_state", "email_domain_company", "location_workbook"}:
        score += 6

    return score


def _extract_emails_from_text(values):
    matches = []
    for value in values:
        matches.extend(EMAIL_PATTERN.findall(str(value)))
    return _dedupe_values(matches, _normalize_email)


def _extract_phones_from_text(values):
    matches = []
    for value in values:
        for match in PHONE_PATTERN.findall(str(value)):
            digits = _normalize_phone(match)
            if len(re.sub(r"\D+", "", digits)) < 10:
                continue
            matches.append(digits)
    return _dedupe_values(matches, lambda item: re.sub(r"\D+", "", _normalize_phone(item)))


def _get_rec_val(record, key, default=None):
    if isinstance(record, dict):
        return record.get(key, default)
    return getattr(record, key, default)

def _collect_all_contacts(record):
    raw = _parse_json_blob(_get_rec_val(record, "raw_data")) or {}
    metadata = _parse_json_blob(_get_rec_val(record, "metadata_json")) or {}
    source_texts = _collect_text_values(raw) + _collect_text_values(metadata)

    direct_emails = [
        _get_rec_val(record, "email"),
        _get_rec_val(record, "email2"),
        _get_rec_val(record, "email3"),
        _get_rec_val(record, "email4"),
    ]
    direct_phones = [
        _get_rec_val(record, "phone"),
        _get_rec_val(record, "phone2"),
        _get_rec_val(record, "phone3"),
        _get_rec_val(record, "phone4"),
    ]

    metadata_emails = (
        _split_loose_values(_get_rec_val(record, "alternate_emails"))
        + _split_loose_values(metadata.get("all_emails"))
        + _split_loose_values(metadata.get("extra_emails"))
    )
    metadata_phones = (
        _split_loose_values(_get_rec_val(record, "alternate_phones"))
        + _split_loose_values(metadata.get("all_phones"))
        + _split_loose_values(metadata.get("extra_phones"))
    )

    all_emails = _dedupe_values(
        [str(value).strip().strip("'\"[]()<>,;") for value in direct_emails + metadata_emails + _extract_emails_from_text(source_texts) if value and str(value).strip().strip("'\"[]()<>,;")],
        _normalize_email,
    )
    all_phones = _dedupe_values(
        [str(value).strip().strip("'\"[]()<>,;") for value in direct_phones + metadata_phones + _extract_phones_from_text(source_texts) if value and str(value).strip().strip("'\"[]()<>,;") and len(re.sub(r"\D+", "", str(value))) >= 7 and str(value).strip() not in ("0.0", "0", "nan", "null", "None")],
        lambda item: re.sub(r"\D+", "", _normalize_phone(item)),
    )
    return all_emails, all_phones

_DELIVERABLE_EMAIL_STATUSES = {
    "verified", "valid", "smtp_verified", "mx_verified",
    "deliverable", "catchall_verified", "pattern_verified",
    "likely_deliverable", "likely_valid", "pattern_inferred",
}


def _derive_is_deliverable(email: Optional[str], status_val: Optional[str], stored_flag: Any = None) -> bool:
    if not email or "@" not in str(email):
        return False
    low_status = str(status_val or "").strip().lower()
    if low_status in ("invalid", "suspicious", "domain_mismatch", "bounced", "undeliverable", "rejected", "missing", "unverified", "unknown", "syntax_valid", "risky_catchall"):
        return False
    if low_status in _DELIVERABLE_EMAIL_STATUSES:
        return True
    return bool(stored_flag) if stored_flag is not None and low_status else False


def _canonical_company_payload(comp_obj, raw_company_id=None, raw_company_name=None, email_val=None, fallback_loc=None, fallback_state=None):
    c_name = None
    if comp_obj and getattr(comp_obj, "canonical_name", None):
        c_name = comp_obj.canonical_name
    elif comp_obj and getattr(comp_obj, "company_name", None):
        c_name = comp_obj.company_name
    elif raw_company_name and str(raw_company_name) not in ("Unknown Company", "None", "null"):
        c_name = str(raw_company_name)

    c_dom = getattr(comp_obj, "primary_domain", None) if comp_obj else None
    if not c_dom and email_val and "@" in str(email_val):
        d_part = str(email_val).split("@")[-1].strip().lower()
        if d_part not in ("gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "aol.com", "icloud.com", "comcast.net", "sbcglobal.net", "missing.local"):
            c_dom = d_part
    if c_dom:
        c_dom = re.sub(r"[^\w.-]+", "", str(c_dom).lower().split(";")[0].split(",")[0].split("(")[0].strip())
        m_dom = re.search(r'([a-z0-9\-]+(?:\.[a-z0-9\-]+)*\.[a-z]{2,12})', c_dom)
        if m_dom:
            c_dom = m_dom.group(1)

    c_logo = getattr(comp_obj, "logo_url", None) if comp_obj else None
    if c_logo:
        c_logo = re.sub(r"['\"]", "", str(c_logo).strip())
        if not c_logo.startswith("http") or "'" in c_logo or '"' in c_logo:
            c_logo = None
    if not c_logo and c_dom:
        c_logo = f"https://www.google.com/s2/favicons?domain={c_dom}&sz=128"

    cid = getattr(comp_obj, "company_id", None) if comp_obj else raw_company_id
    company_payload = {
        "company_id": cid,
        "company_name": c_name or "Company",
        "canonical_name": c_name or "Company",
        "primary_domain": c_dom,
        "logo_url": c_logo,
        "website": (getattr(comp_obj, "website", None) if comp_obj else None) or (f"https://www.{c_dom}" if c_dom else None),
        "email_pattern": getattr(comp_obj, "email_pattern", None) if comp_obj else None,
        "location": (getattr(comp_obj, "location", None) if comp_obj else None) or fallback_loc,
        "state": (getattr(comp_obj, "state", None) if comp_obj else None) or fallback_state,
    } if (c_name or c_dom or cid is not None) else None
    return c_name, c_dom, c_logo, company_payload


def normalize_recruiter_dict(row: dict, comp_obj=None) -> dict:
    """Single source of truth serializer for dict-backed (Parquet/hybrid) recruiter records."""
    all_emails, all_phones = _collect_all_contacts(row)
    all_emails = [e for e in all_emails if e and not e.endswith("@noemail.talentops") and not e.endswith("@unknown.com") and not e.endswith("@missing.local")]
    raw_em = row.get("email")
    email_val = raw_em if not (raw_em and (str(raw_em).endswith("@noemail.talentops") or str(raw_em).endswith("@unknown.com") or str(raw_em).endswith("@missing.local"))) else (all_emails[0] if all_emails else None)

    c_name, c_dom, c_logo, company_payload = _canonical_company_payload(
        comp_obj,
        raw_company_id=row.get("canonical_company_id") or row.get("company_id"),
        raw_company_name=row.get("company_name") or row.get("company_name_raw"),
        email_val=email_val,
        fallback_loc=row.get("location"),
        fallback_state=row.get("state"),
    )

    email_status = row.get("email_status") or ("missing" if not email_val else "unverified")
    is_deliv = _derive_is_deliverable(email_val, email_status, row.get("is_deliverable"))
    canon_title = row.get("title") or row.get("specialization")
    comp_score = row.get("completeness_score")
    if comp_score is None:
        try:
            from ..services.person_dedup_service import compute_completeness_score
            comp_score = compute_completeness_score(row)
        except Exception:
            comp_score = 0

    meta = _parse_json_blob(row.get("metadata_json")) or {}
    return {
        "recruiter_id": row.get("recruiter_id"),
        "recruiter_name": row.get("recruiter_name"),
        "email": email_val,
        "phone": row.get("phone"),
        "email2": row.get("email2"),
        "phone2": row.get("phone2"),
        "email3": row.get("email3"),
        "phone3": row.get("phone3"),
        "email4": row.get("email4"),
        "phone4": row.get("phone4"),
        "alternate_emails": row.get("alternate_emails"),
        "alternate_phones": row.get("alternate_phones"),
        "all_emails": row.get("all_emails") or all_emails,
        "all_phones": row.get("all_phones") or all_phones,
        "linkedin": row.get("linkedin"),
        "title": canon_title,
        "specialization": row.get("specialization") or canon_title,
        "title_source": row.get("title_source") or row.get("data_source"),
        "notes": row.get("notes"),
        "company_id": (comp_obj.company_id if comp_obj else None) or row.get("canonical_company_id") or row.get("company_id"),
        "company_name": c_name,
        "company_name_raw": row.get("company_name_raw") or row.get("company_name"),
        "company_domain": c_dom,
        "logo_url": c_logo,
        "company": company_payload,
        "location": row.get("location") or (comp_obj.location if comp_obj else None),
        "state": row.get("state") or (comp_obj.state if comp_obj else None),
        "normalized_city": row.get("normalized_city"),
        "quality_score": row.get("quality_score") or 0,
        "completeness_score": comp_score,
        "needs_review": bool(row.get("needs_review", False)),
        "review_reason": row.get("review_reason"),
        "location_confidence": row.get("location_confidence"),
        "state_source": row.get("state_source"),
        "state_confidence": row.get("state_confidence"),
        "state_reason": row.get("state_reason"),
        "email_status": email_status,
        "email_confidence": row.get("email_confidence") or 0,
        "email_generated": bool(row.get("email_generated", False)),
        "email_domain": row.get("email_domain") or (str(email_val).split("@")[-1].lower() if email_val and "@" in str(email_val) else None),
        "is_deliverable": is_deliv,
        "suggested_email": row.get("suggested_email"),
        "email_validation_reason": row.get("email_validation_reason"),
        "name_inferred": bool(row.get("name_inferred", False)),
        "merged_from": row.get("merged_from"),
        "merged_into_id": row.get("merged_into_id"),
        "raw_email_value": row.get("raw_email_value"),
        "repair_reason": row.get("repair_reason"),
        "last_scan_at": str(row.get("last_scan_at")) if row.get("last_scan_at") else None,
        "is_active": row.get("is_active", True),
        "data_source": row.get("data_source"),
        "source_job_id": row.get("source_job_id"),
        "created_at": str(row.get("created_at")) if row.get("created_at") else None,
        "updated_at": str(row.get("updated_at")) if row.get("updated_at") else None,
        "skills": row.get("skills") if row.get("skills") is not None else (meta.get("skills", []) if isinstance(meta, dict) else []),
        "experience_history": row.get("experience_history") if row.get("experience_history") is not None else (meta.get("experience_history", []) if isinstance(meta, dict) else []),
        "education": row.get("education") if row.get("education") is not None else (meta.get("education") if isinstance(meta, dict) else None),
        "about_summary": row.get("about_summary") if row.get("about_summary") is not None else (meta.get("about_summary") if isinstance(meta, dict) else None),
        "is_open_to_work": bool(row.get("is_open_to_work") or (meta.get("is_open_to_work") if isinstance(meta, dict) else False)),
        "is_hiring": bool(row.get("is_hiring") or (meta.get("is_hiring") if isinstance(meta, dict) else False)),
        "pronouns": row.get("pronouns") or (meta.get("pronouns") if isinstance(meta, dict) else None),
        "structured_emails": row.get("structured_emails") or [],
        "structured_phones": row.get("structured_phones") or [],
        "structured_locations": row.get("structured_locations") or [],
    }


def serialize_recruiter(r):
    all_emails, all_phones = _collect_all_contacts(r)
    all_emails = [e for e in all_emails if e and not e.endswith("@noemail.talentops") and not e.endswith("@unknown.com") and not e.endswith("@missing.local")]
    email_val = r.email if not (r.email and (r.email.endswith("@noemail.talentops") or r.email.endswith("@unknown.com") or r.email.endswith("@missing.local"))) else (all_emails[0] if all_emails else None)

    comp_obj = r.__dict__.get("company") if hasattr(r, "__dict__") else None
    if comp_obj is None and hasattr(r, "company"):
        try:
            comp_obj = r.company
        except Exception:
            pass
    c_name, c_dom, c_logo, company_payload = _canonical_company_payload(
        comp_obj,
        raw_company_id=r.company_id,
        raw_company_name=getattr(r, "company_name_raw", None) or getattr(r, "company_name", None),
        email_val=email_val,
        fallback_loc=r.location,
        fallback_state=r.state,
    )

    # Safe relationship resolution without triggering expensive N+1 lazy WAN queries
    se_list = (r.__dict__.get("structured_emails") or []) if hasattr(r, "__dict__") else getattr(r, "structured_emails", [])
    sp_list = (r.__dict__.get("structured_phones") or []) if hasattr(r, "__dict__") else getattr(r, "structured_phones", [])
    sl_list = (r.__dict__.get("structured_locations") or []) if hasattr(r, "__dict__") else getattr(r, "structured_locations", [])

    email_status = getattr(r, "email_status", None) or ("missing" if not email_val else "unverified")
    is_deliv = _derive_is_deliverable(email_val, email_status, getattr(r, "is_deliverable", None))
    canon_title = getattr(r, "title", None) or r.specialization
    comp_score = getattr(r, "completeness_score", None)
    if comp_score is None:
        try:
            from ..services.person_dedup_service import compute_completeness_score
            comp_score = compute_completeness_score(r)
        except Exception:
            comp_score = 0

    return {
        "recruiter_id": r.recruiter_id,
        "recruiter_name": r.recruiter_name,
        "email": email_val,
        "phone": r.phone,
        "email2": r.email2,
        "phone2": r.phone2,
        "email3": r.email3,
        "phone3": r.phone3,
        "email4": r.email4,
        "phone4": r.phone4,
        "alternate_emails": getattr(r, "alternate_emails", None),
        "alternate_phones": getattr(r, "alternate_phones", None),
        "all_emails": all_emails,
        "all_phones": all_phones,
        "linkedin": r.linkedin,
        "title": canon_title,
        "specialization": r.specialization or getattr(r, "title", None),
        "notes": r.notes,
        "metadata_json": r.__dict__.get("metadata_json") if hasattr(r, "__dict__") else r.get("metadata_json"),
        "raw_data": r.__dict__.get("raw_data") if hasattr(r, "__dict__") else r.get("raw_data"),
        "company_id": r.company_id,
        "company_name": c_name,
        "company_domain": c_dom,
        "logo_url": c_logo,
        "company": company_payload,
        "location": r.location if r.location else (comp_obj.location if comp_obj else None),
        "state": r.state,
        "normalized_city": getattr(r, "normalized_city", None),
        "quality_score": getattr(r, "quality_score", 0) or 0,
        "completeness_score": comp_score,
        "needs_review": getattr(r, "needs_review", False),
        "review_reason": getattr(r, "review_reason", None),
        "location_confidence": getattr(r, "location_confidence", "high"),
        "state_source": getattr(r, "state_source", None),
        "state_confidence": getattr(r, "state_confidence", None),
        "state_reason": getattr(r, "state_reason", None),
        "email_status": email_status,
        "email_confidence": getattr(r, "email_confidence", 0) or 0,
        "email_generated": getattr(r, "email_generated", False),
        "raw_email_value": getattr(r, "raw_email_value", None),
        "repair_reason": getattr(r, "repair_reason", None),
        "last_scan_at": str(r.last_scan_at) if getattr(r, "last_scan_at", None) else None,
        "is_active": r.is_active,
        "data_source": getattr(r, "data_source", None),
        "source_job_id": getattr(r, "source_job_id", None),
        "created_at": str(r.created_at) if getattr(r, "created_at", None) else None,
        
        # Deep Profile & Extraction Fields Unpacked
        "skills": (json.loads(r.metadata_json).get("skills", []) if getattr(r, "metadata_json", None) and isinstance(r.metadata_json, str) and r.metadata_json.startswith("{") else []),
        "experience_history": (json.loads(r.metadata_json).get("experience_history", []) if getattr(r, "metadata_json", None) and isinstance(r.metadata_json, str) and r.metadata_json.startswith("{") else []),
        "education": (json.loads(r.metadata_json).get("education") if getattr(r, "metadata_json", None) and isinstance(r.metadata_json, str) and r.metadata_json.startswith("{") else None),
        "about_summary": (json.loads(r.metadata_json).get("about_summary") if getattr(r, "metadata_json", None) and isinstance(r.metadata_json, str) and r.metadata_json.startswith("{") else None),
        "is_open_to_work": bool(json.loads(r.metadata_json).get("is_open_to_work") if getattr(r, "metadata_json", None) and isinstance(r.metadata_json, str) and r.metadata_json.startswith("{") else False),
        "is_hiring": bool(json.loads(r.metadata_json).get("is_hiring") if getattr(r, "metadata_json", None) and isinstance(r.metadata_json, str) and r.metadata_json.startswith("{") else False),
        "pronouns": (json.loads(r.metadata_json).get("pronouns") if getattr(r, "metadata_json", None) and isinstance(r.metadata_json, str) and r.metadata_json.startswith("{") else None),
        
        "structured_emails": [{
            "id": e.id, "email": e.email, "email_type": e.email_type, "status": e.status, 
            "confidence_score": e.confidence_score, "is_primary": e.is_primary, "source": e.source
        } for e in se_list if hasattr(e, "email")],
        "structured_phones": [{
            "id": p.id, "phone_number": p.phone_number, "phone_type": p.phone_type,
            "is_primary": p.is_primary, "belongs_to_person": p.belongs_to_person, "source": p.source
        } for p in sp_list if hasattr(p, "phone_number")],
        "structured_locations": [{
            "id": l.id, "city": l.city, "state": l.state, "location_type": l.location_type,
            "is_fallback": l.is_fallback, "source": l.source
        } for l in sl_list if hasattr(l, "city")],

        # ── Canonical / enriched fields (single source of truth) ──────────────
        "title_source": getattr(r, "title_source", None) or getattr(r, "data_source", None),
        "name_inferred": bool(getattr(r, "name_inferred", False)),
        "company_name_raw": getattr(r, "company_name_raw", None),
        "email_domain": getattr(r, "email_domain", None) or (str(email_val).split("@")[-1].lower() if email_val and "@" in str(email_val) else None),
        "is_deliverable": is_deliv,
        "suggested_email": getattr(r, "suggested_email", None),
        "email_validation_reason": getattr(r, "email_validation_reason", None),
        "merged_from": getattr(r, "merged_from", None),
        "merged_into_id": getattr(r, "merged_into_id", None),
        "updated_at": str(r.updated_at) if getattr(r, "updated_at", None) else None,
    }


def _update_state_metadata(r, db: Session) -> None:
    company = db.query(Company).filter(Company.company_id == r.company_id).first() if r.company_id else None
    state_result = infer_state_from_sources(
        [
            ("recruiter_location", r.location),
            ("company_state", company.state if company else None),
            ("company_location", company.location if company else None),
            ("notes", r.notes),
            ("review_reason", r.review_reason),
            ("metadata_json", r.metadata_json),
            ("raw_data", r.raw_data),
        ]
    )
    if state_result:
        r.state = state_result["state"]
        r.state_source = state_result["state_source"]
        r.state_confidence = state_result["state_confidence"]
        r.state_reason = state_result["state_reason"]

        # Also infer normalized city if available
        if r.location and not getattr(r, "normalized_city", None):
            c_parts = [p.strip() for p in r.location.split(",") if p.strip()]
            if c_parts:
                r.normalized_city = c_parts[0].lower()

        # Propagate state to linked company if company lacks state
        if company and not company.state and r.state:
            company.state = r.state
            if not company.location and r.location:
                company.location = r.location
            db.add(company)

        if state_result.get("evidence"):
            meta = {}
            if r.metadata_json:
                try:
                    meta = json.loads(r.metadata_json) if isinstance(r.metadata_json, str) else dict(r.metadata_json)
                except Exception:
                    meta = {"raw_metadata": str(r.metadata_json)}
            meta["state_recovery"] = {
                "source": r.state_source,
                "confidence": r.state_confidence,
                "reason": r.state_reason,
                "evidence": state_result.get("evidence"),
            }
            r.metadata_json = json.dumps(meta, default=str)
        return

    r.state = None
    r.state_source = None
    r.state_confidence = None
    r.state_reason = None

def apply_recruiter_update(r, update_data: dict, db: Session):
    if "email" in update_data and update_data["email"] and update_data["email"] != r.email:
        existing = db.query(Recruiter).filter(Recruiter.email == update_data["email"],
            Recruiter.recruiter_id != r.recruiter_id
        ).first()
        if existing:
            raise HTTPException(status_code=400, detail="Email already exists")

        # Re-validate on email change
        try:
            from ..services.email_validation_service import validate_recruiter_email as _vr_upd
            _comp = db.query(Company).filter(Company.company_id == r.company_id).first() if r.company_id else None
            _vrep = _vr_upd(
                update_data["email"],
                person_name=r.recruiter_name,
                company_domain=_comp.primary_domain if _comp else None,
                check_mx=False,
            )
            update_data.setdefault("email_status", _vrep.email_status)
            update_data.setdefault("email_confidence", _vrep.email_confidence)
            update_data.setdefault("is_deliverable", _vrep.is_deliverable)
            update_data["email_validation_reason"] = _vrep.reason
            update_data["suggested_email"] = _vrep.suggested_email
            update_data["email_domain"] = update_data["email"].split("@")[-1] if "@" in update_data["email"] else None
        except Exception:
            pass

    # Re-resolve company when company name changes
    if "company_name" in update_data:
        raw_cname = update_data.pop("company_name", None)
        if raw_cname and not update_data.get("company_id"):
            try:
                from ..services.company_canonical_service import resolve_or_create_company as _rc
                _comp_new, _ = _rc(db, raw_company_name=raw_cname, email=update_data.get("email") or r.email)
                if _comp_new:
                    update_data["company_id"] = _comp_new.company_id
                    update_data.setdefault("company_name_raw", raw_cname)
            except Exception:
                pass
        elif raw_cname:
            update_data.setdefault("company_name_raw", raw_cname)

    for phone_field in ("phone", "phone2", "phone3", "phone4"):
        if phone_field in update_data:
            update_data[phone_field] = format_us_phone(update_data[phone_field]) if update_data[phone_field] else None

    for key, value in update_data.items():
        if hasattr(r, key):
            setattr(r, key, value)

    if any(field in update_data for field in ("location", "company_id", "notes", "metadata_json", "raw_data", "review_reason")):
        _update_state_metadata(r, db)

    try:
        from ..services.person_dedup_service import compute_completeness_score as _ccs_u
        r.completeness_score = _ccs_u(r)
    except Exception:
        pass

    return r

from ..services.recruiter_store import recruiter_store
import threading
import time as _time
from types import SimpleNamespace

_company_idx_lock = threading.Lock()
_company_idx_cache: dict = {"ts": 0.0, "data": None}


def _get_company_search_index(db: Session):
    """Build or return a 5-minute in-memory index of active companies and aliases for instant search."""
    if db.get_bind().dialect.name != "postgresql":
        return None
    now = _time.monotonic()
    cached = _company_idx_cache.get("data")
    if cached is not None and (now - _company_idx_cache.get("ts", 0.0)) < 300.0:
        return cached
    with _company_idx_lock:
        now = _time.monotonic()
        cached = _company_idx_cache.get("data")
        if cached is not None and (now - _company_idx_cache.get("ts", 0.0)) < 300.0:
            return cached
        from ..models.data_quality_models import CompanyAlias
        rows = db.query(
            Company.company_id,
            Company.company_name,
            Company.canonical_name,
            Company.primary_domain,
            Company.website,
            Company.logo_url,
            Company.normalized_key,
            Company.normalized_stem,
            Company.company_size,
            Company.company_type,
            Company.industry,
            Company.merged_into_id,
            Company.is_active,
        ).all()
        by_id = {}
        active_list = []
        for r in rows:
            obj = SimpleNamespace(
                company_id=r[0],
                company_name=r[1],
                canonical_name=r[2],
                primary_domain=r[3],
                website=r[4],
                logo_url=r[5],
                normalized_key=r[6],
                normalized_stem=r[7],
                company_size=r[8],
                company_type=r[9],
                industry=r[10],
                merged_into_id=r[11],
                is_active=r[12],
            )
            by_id[obj.company_id] = obj
            if obj.merged_into_id is None and obj.is_active:
                active_list.append(obj)
        al_rows = db.query(CompanyAlias.company_id, CompanyAlias.alias, CompanyAlias.normalized_alias).filter(
            CompanyAlias.company_id.isnot(None)
        ).all()
        aliases_by_cid = {}
        for cid, al_txt, norm_al in al_rows:
            if al_txt:
                aliases_by_cid.setdefault(cid, []).append((al_txt, (norm_al or "").lower()))
        idx = {"by_id": by_id, "active": active_list, "aliases_by_cid": aliases_by_cid}
        _company_idx_cache["data"] = idx
        _company_idx_cache["ts"] = now
        return idx


# --- Smart Ranked Search ---
@router.get("/search")
@limiter.limit("60/minute")
def search_recruiters(
    request: Request,
    response: Response,
    q: str = Query(..., min_length=1, description="Search query"),
    company: Optional[str] = Query(None, description="Filter by company"),
    location: Optional[str] = Query(None, description="Filter by location"),
    specialization: Optional[str] = Query(None, description="Filter by specialization"),
    seniority_level: Optional[str] = Query(None, description="Filter by seniority level"),
    offset: int = Query(0, ge=0, description="Pagination offset"),
    limit: int = Query(50, ge=1, le=200),
    fast: bool = Query(False, description="Skip remote DB merge when local cache already has enough matches"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    from sqlalchemy import or_, func as sqlfunc
    from ..models.data_quality_models import CompanyAlias
    from ..utils.company_identity import (
        clean_domain_value,
        company_key,
        company_similarity,
        company_stem,
        is_free_or_placeholder_domain,
        person_name_similarity,
        search_match_detailed,
    )

    q_str = (q if isinstance(q, str) else str(q)).strip()
    comp_str = company if isinstance(company, str) and company.strip() else None
    loc_str = location if isinstance(location, str) and location.strip() else None
    spec_str = specialization if isinstance(specialization, str) and specialization.strip() else None
    sen_str = seniority_level if isinstance(seniority_level, str) and seniority_level.strip() else None
    lim_int = limit if isinstance(limit, int) else 50
    off_int = offset if isinstance(offset, int) and offset >= 0 else 0
    fetch_window = max(off_int + lim_int + 30, 120) if lim_int <= 100 else max(off_int + lim_int + 50, 200)

    data_version = recruiter_store.data_version
    cache_key = f"rec_search_v2_{data_version}_{q_str.lower()}_{comp_str or ''}_{loc_str or ''}_{spec_str or ''}_{sen_str or ''}_{fetch_window}"
    cached_full = analytics_cache.get(cache_key)
    if cached_full is not None:
        response.headers["X-Total-Count"] = str(len(cached_full))
        return cached_full[off_int : off_int + lim_int]

    q_lower = q_str.lower()
    q_like = f"%{q_lower}%"
    is_at_domain = q_lower.startswith("@") and "." in q_lower[1:] and " " not in q_lower
    is_email_q = ("@" in q_lower and not is_at_domain and "." in q_lower.split("@")[-1] and " " not in q_lower)
    q_dom = None
    if is_at_domain or is_email_q:
        cand_d = clean_domain_value(q_lower.split("@")[-1])
        if cand_d and not is_free_or_placeholder_domain(cand_d):
            q_dom = cand_d
    elif "." in q_lower and " " not in q_lower:
        cand_d = clean_domain_value(q_lower)
        if cand_d and not is_free_or_placeholder_domain(cand_d):
            q_dom = cand_d

    q_key = company_key(q_str) if not is_email_q else ""
    q_stem = company_stem(q_str) if not is_email_q else ""

    # ── 1. Canonical Company & Alias Resolution (PG / SQLite) ─────────────
    matched_companies = []
    matched_cids: List[int] = []
    all_cid_strs: List[str] = []
    extra_company_names: List[str] = []
    extra_domains: set = set()
    if q_dom:
        extra_domains.add(q_dom)

    try:
        comp_idx = _get_company_search_index(db)
        if comp_idx is not None:
            # Ultra-fast in-memory company + alias resolution (< 3ms)
            aliases_by_cid = comp_idx["aliases_by_cid"]
            for c_obj in comp_idx["active"]:
                cname_l = (c_obj.company_name or "").lower()
                canon_l = (c_obj.canonical_name or "").lower()
                dom_l = (c_obj.primary_domain or "").lower()
                web_l = (c_obj.website or "").lower()
                hit = False
                if q_dom and (dom_l == q_dom or q_dom in web_l):
                    hit = True
                elif q_key and c_obj.normalized_key == q_key:
                    hit = True
                elif q_stem and c_obj.normalized_stem == q_stem:
                    hit = True
                elif not is_email_q and len(q_str) >= 2 and (q_lower in cname_l or q_lower in canon_l):
                    hit = True
                elif not is_email_q and len(q_str) >= 3:
                    for al_txt, norm_al in aliases_by_cid.get(c_obj.company_id, ()):
                        if (q_key and norm_al == q_key) or q_lower in al_txt.lower():
                            hit = True
                            break
                if hit:
                    matched_companies.append(c_obj)
                    if len(matched_companies) >= 120:
                        break
        else:
            comp_filters = []
            if q_dom:
                comp_filters.append(sqlfunc.lower(Company.primary_domain) == q_dom)
                comp_filters.append(Company.website.ilike(f"%{q_dom}%"))
            if q_key:
                comp_filters.append(Company.normalized_key == q_key)
            if q_stem:
                comp_filters.append(Company.normalized_stem == q_stem)
            if not is_email_q and len(q_str) >= 3:
                comp_filters.append(Company.company_name.ilike(q_like))
                comp_filters.append(Company.canonical_name.ilike(q_like))

        if comp_idx is None:
            if comp_filters:
                matched_companies = (
                    db.query(Company)
                    .filter(
                        Company.merged_into_id.is_(None),
                        Company.is_active == True,  # noqa: E712
                        or_(*comp_filters),
                    )
                    .limit(120)
                    .all()
                )
            if not matched_companies and not is_email_q and len(q_str) >= 3:
                alias_cid_rows = db.query(CompanyAlias.company_id).filter(
                    CompanyAlias.company_id.isnot(None),
                    or_(
                        CompanyAlias.normalized_alias == q_key,
                        CompanyAlias.alias.ilike(q_like),
                    ),
                ).limit(30).all()
                alias_cids_list = [r[0] for r in alias_cid_rows if r[0] is not None]
                if alias_cids_list:
                    matched_companies = (
                        db.query(Company)
                        .filter(
                            Company.merged_into_id.is_(None),
                            Company.is_active == True,  # noqa: E712
                            Company.company_id.in_(alias_cids_list),
                        )
                        .limit(30)
                        .all()
                    )
            if not matched_companies and db.get_bind().dialect.name == "postgresql" and not is_email_q and len(q_str) >= 3:
                sim_filters = [sqlfunc.similarity(sqlfunc.coalesce(Company.canonical_name, Company.company_name), q_str) >= 0.35]
                if q_key:
                    sim_filters.append(sqlfunc.similarity(Company.normalized_key, q_key) >= 0.40)
                matched_companies = (
                    db.query(Company)
                    .filter(
                        Company.merged_into_id.is_(None),
                        Company.is_active == True,  # noqa: E712
                        or_(*sim_filters),
                    )
                    .limit(60)
                    .all()
                )

        if q_key and len(q_key) >= 4 and len(matched_companies) < 15:
            seen_mc = {c.company_id for c in matched_companies}
            fuzzy_q = db.query(Company).filter(
                Company.merged_into_id.is_(None),
                Company.is_active == True,  # noqa: E712
            )
            if len(q_key) >= 6:
                fuzzy_q = fuzzy_q.filter(
                    or_(
                        Company.normalized_key.ilike(f"{q_key[:3]}%"),
                        Company.normalized_key.ilike(f"%{q_key[-3:]}"),
                        Company.company_name.ilike(f"{q_str[:3]}%"),
                    )
                )
            for cand in fuzzy_q.limit(250).all():
                if cand.company_id in seen_mc:
                    continue
                if company_similarity(q_str, cand.canonical_name or cand.company_name) >= 0.78:
                    matched_companies.append(cand)
                    seen_mc.add(cand.company_id)

        if matched_companies:
            matched_cids = [c.company_id for c in matched_companies]
            id_set = {str(cid) for cid in matched_cids}
            merged_children = db.query(Company.company_id).filter(Company.merged_into_id.in_(matched_cids)).all()
            for (child_cid,) in merged_children:
                id_set.add(str(child_cid))
            all_cid_strs = sorted(id_set)

            name_set = set()
            for c in matched_companies:
                if c.company_name:
                    name_set.add(c.company_name)
                if c.canonical_name:
                    name_set.add(c.canonical_name)
                if c.primary_domain and not is_free_or_placeholder_domain(c.primary_domain):
                    cdom = clean_domain_value(c.primary_domain)
                    if cdom:
                        extra_domains.add(cdom)
            alias_rows = db.query(CompanyAlias).filter(CompanyAlias.company_id.in_(matched_cids)).all()
            for al in alias_rows:
                if al.alias:
                    name_set.add(al.alias)
            extra_company_names = sorted(name_set)
    except Exception as comp_res_err:
        logger.debug("Canonical company resolution note during search: %s", comp_res_err)

    comp_filter_key = company_key(comp_str) if comp_str else None
    comp_filter_dom = clean_domain_value(comp_str.lstrip("@")) if comp_str and "." in comp_str else None
    comp_filter_cids: List[int] = []
    if comp_str:
        try:
            cf_clauses = [Company.company_name.ilike(f"%{comp_str}%")]
            if comp_filter_key:
                cf_clauses.append(Company.normalized_key == comp_filter_key)
                cf_clauses.append(
                    Company.company_id.in_(
                        db.query(CompanyAlias.company_id).filter(
                            CompanyAlias.company_id.isnot(None),
                            CompanyAlias.normalized_alias == comp_filter_key,
                        )
                    )
                )
            if comp_filter_dom:
                cf_clauses.append(sqlfunc.lower(Company.primary_domain) == comp_filter_dom)
            comp_filter_cids = [
                c.company_id
                for c in db.query(Company).filter(Company.merged_into_id.is_(None), or_(*cf_clauses)).limit(50).all()
            ]
        except Exception:
            pass

    # ── 2. Hybrid DuckDB / Parquet Search ──────────────────────────────────
    results = []
    try:
        results = recruiter_store.search(
            q=q_str,
            company=comp_str,
            location=loc_str,
            specialization=spec_str,
            seniority_level=sen_str,
            limit=fetch_window,
            extra_company_ids=all_cid_strs or None,
            extra_company_names=extra_company_names or None,
            extra_domains=sorted(extra_domains) if extra_domains else None,
        )
    except Exception as e:
        logger.warning("RecruiterStore search exception: %s. Trying reload...", e)
        try:
            recruiter_store.reload()
            results = recruiter_store.search(
                q=q_str,
                company=comp_str,
                location=loc_str,
                specialization=spec_str,
                seniority_level=sen_str,
                limit=fetch_window,
                extra_company_ids=all_cid_strs or None,
                extra_company_names=extra_company_names or None,
                extra_domains=sorted(extra_domains) if extra_domains else None,
            )
        except Exception as e2:
            logger.error("RecruiterStore fallback search also failed: %s", e2)
            results = []

    fast_mode = isinstance(fast, bool) and fast
    # ── 3. Live PostgreSQL / SQLite Canonical Search & Merge ───────────────
    if not (fast_mode and len(results) >= lim_int):
        try:
            match_clauses = [
                Recruiter.recruiter_name.ilike(q_like),
                Recruiter.email.ilike(q_like),
                Recruiter.email2.ilike(q_like),
                Recruiter.title.ilike(q_like),
            ]
            if comp_idx is None:
                match_clauses.extend([
                    Recruiter.linkedin.ilike(q_like),
                    Company.company_name.ilike(q_like),
                    Company.canonical_name.ilike(q_like),
                ])
            if matched_cids:
                match_clauses.append(Recruiter.company_id.in_(matched_cids))
            for dom_val in extra_domains:
                match_clauses.append(sqlfunc.lower(Recruiter.email_domain) == dom_val)
                match_clauses.append(Recruiter.email.ilike(f"%@{dom_val}"))
                match_clauses.append(Recruiter.email2.ilike(f"%@{dom_val}"))

            # Avoid full-table pg_trgm similarity seq scans when DuckDB/ILIKE already found matches
            if db.get_bind().dialect.name == "postgresql" and len(results) < 5:
                match_clauses.append(sqlfunc.similarity(Recruiter.recruiter_name, q_str) >= 0.35)
                match_clauses.append(sqlfunc.similarity(sqlfunc.coalesce(Company.canonical_name, Company.company_name), q_str) >= 0.35)

            pg_query = (
                db.query(Recruiter)
                .outerjoin(Company, Recruiter.company_id == Company.company_id)
                .options(joinedload(Recruiter.company))
                .filter(
                    Recruiter.merged_into_id.is_(None),
                    Recruiter.is_active == True,  # noqa: E712
                    or_(*match_clauses),
                )
            )
            if comp_str:
                c_filt = [Company.company_name.ilike(f"%{comp_str}%")]
                if comp_filter_cids:
                    c_filt.append(Recruiter.company_id.in_(comp_filter_cids))
                if comp_filter_dom:
                    c_filt.append(sqlfunc.lower(Recruiter.email_domain) == comp_filter_dom)
                    c_filt.append(Recruiter.email.ilike(f"%@{comp_filter_dom}"))
                pg_query = pg_query.filter(or_(*c_filt))
            if loc_str:
                pg_query = pg_query.filter(Recruiter.location.ilike(f"%{loc_str}%"))
            if spec_str:
                pg_query = pg_query.filter(
                    or_(
                        Recruiter.specialization.ilike(f"%{spec_str}%"),
                        Recruiter.taxonomy_category.ilike(f"%{spec_str}%"),
                        Recruiter.title.ilike(f"%{spec_str}%")
                    )
                )
            if sen_str:
                from ..utils.title_normalizer import normalize_seniority_query_param, SENIORITY_LEGACY_MAP
                gran = normalize_seniority_query_param(sen_str)
                leg = SENIORITY_LEGACY_MAP.get(gran, sen_str)
                pg_query = pg_query.filter(
                    or_(
                        Recruiter.metadata_json.ilike(f'%"seniority_level": "{leg}"%'),
                        Recruiter.metadata_json.ilike(f'%"granular_seniority": "{gran}"%'),
                        Recruiter.title.ilike(f'%{sen_str}%')
                    )
                )

            pg_limit = min(fetch_window, max(lim_int, 50)) if len(results) >= lim_int else fetch_window
            pg_recs = pg_query.limit(pg_limit).all()
            pg_rec_ids = {r.recruiter_id for r in pg_recs}

            if db.get_bind().dialect.name != "postgresql" and not is_email_q and not is_at_domain and len(q_str) >= 3:
                cand_q = db.query(Recruiter).options(joinedload(Recruiter.company)).filter(
                    Recruiter.merged_into_id.is_(None),
                    Recruiter.is_active == True,  # noqa: E712
                )
                if comp_filter_cids:
                    cand_q = cand_q.filter(Recruiter.company_id.in_(comp_filter_cids))
                for cand_r in cand_q.limit(400).all():
                    if cand_r.recruiter_id not in pg_rec_ids and person_name_similarity(q_str, cand_r.recruiter_name) >= 0.80:
                        pg_recs.append(cand_r)
                        pg_rec_ids.add(cand_r.recruiter_id)

            parquet_int_ids = []
            for x in results:
                rid = x.get("recruiter_id")
                if rid is not None:
                    try:
                        parquet_int_ids.append(int(rid))
                    except (ValueError, TypeError):
                        pass
            merged_away_ids = set()
            if parquet_int_ids:
                merged_away_rows = db.query(Recruiter.recruiter_id).filter(
                    Recruiter.recruiter_id.in_(parquet_int_ids),
                    or_(Recruiter.merged_into_id.isnot(None), Recruiter.is_active == False),  # noqa: E712
                ).all()
                merged_away_ids = {rid for (rid,) in merged_away_rows}

            if merged_away_ids or pg_rec_ids:
                results = [
                    x for x in results
                    if x.get("recruiter_id") not in merged_away_ids and x.get("recruiter_id") not in pg_rec_ids
                ]

            for r in reversed(pg_recs):
                rec_dict = serialize_recruiter(r)
                rec_dict["relevance_score"] = 300
                results.insert(0, rec_dict)
        except Exception as e:
            logger.warning("Error searching live PostgreSQL records: %s", e)

    # ── 4. Resolve Canonical Companies & Aliases Batch ────────────────────
    comp_ids_set = set()
    for r in results:
        val = r.get("company_id")
        if val is not None:
            try:
                num = float(val)
                if num.is_integer() and -2147483648 <= int(num) <= 2147483647:
                    comp_ids_set.add(int(num))
            except (TypeError, ValueError):
                pass

    companies_dict: dict = {}
    company_aliases_map: dict = {}
    if comp_ids_set:
        try:
            comp_idx = _get_company_search_index(db)
            if comp_idx is not None:
                by_id = comp_idx["by_id"]
                aliases_by_cid = comp_idx["aliases_by_cid"]
                for cid_k in comp_ids_set:
                    c_obj = by_id.get(cid_k)
                    if c_obj:
                        target_c = by_id.get(c_obj.merged_into_id) if c_obj.merged_into_id else c_obj
                        final_c = target_c or c_obj
                        companies_dict[cid_k] = final_c
                        al_list = [al_txt for al_txt, _ in aliases_by_cid.get(final_c.company_id, ())]
                        if al_list:
                            company_aliases_map[final_c.company_id] = al_list
            else:
                comps = db.query(Company).filter(Company.company_id.in_(list(comp_ids_set))).all()
                redirect_ids = {c.merged_into_id for c in comps if c.merged_into_id is not None} - comp_ids_set
                if redirect_ids:
                    comps.extend(db.query(Company).filter(Company.company_id.in_(list(redirect_ids))).all())
                by_id = {c.company_id: c for c in comps}
                for cid_k, c_obj in by_id.items():
                    target_c = by_id.get(c_obj.merged_into_id) if c_obj.merged_into_id else c_obj
                    companies_dict[cid_k] = target_c or c_obj

                canon_cids = list({c.company_id for c in companies_dict.values()})
                if canon_cids:
                    al_rows = db.query(CompanyAlias).filter(CompanyAlias.company_id.in_(canon_cids)).all()
                    for al in al_rows:
                        if al.alias:
                            company_aliases_map.setdefault(al.company_id, []).append(al.alias)
        except Exception:
            pass

    formatted = []
    for row in results:
        cid_val = row.get("company_id")
        comp = None
        if cid_val is not None:
            try:
                comp = companies_dict.get(int(float(cid_val)))
            except (ValueError, TypeError):
                comp = companies_dict.get(cid_val)

        canon_rec = normalize_recruiter_dict(row, comp_obj=comp) if (comp is not None or not row.get("company")) else row

        r_sen = row.get("seniority_level")
        r_gran = row.get("granular_seniority")
        r_score = row.get("seniority_score")
        r_dom = row.get("domain_specialization")

        if not r_gran or not r_dom or not r_score:
            from ..utils.title_normalizer import classify_title
            raw_title = canon_rec.get("title") or ""
            if raw_title:
                classified = classify_title(raw_title)
                if not r_sen or r_sen == "Specialist":
                    r_sen = classified["legacy_seniority"]
                if not r_gran:
                    r_gran = classified["seniority_level"]
                if not r_score:
                    r_score = classified["seniority_score"]
                if not r_dom:
                    r_dom = classified["domain_specialization"]

        canon_rec["relevance_score"] = int(row.get("relevance_score", 0) or 0)
        canon_rec["seniority_level"] = r_sen or "Specialist"
        canon_rec["granular_seniority"] = r_gran or "MID"
        canon_rec["seniority_score"] = r_score or 2
        canon_rec["domain_specialization"] = r_dom or "OPERATIONS_GENERAL"
        canon_rec["timezone"] = row.get("timezone", "America/New_York")
        canon_rec["timezone_code"] = row.get("timezone_code", "ET")
        canon_rec["company_scale"] = row.get("company_scale", "Enterprise")
        canon_rec["quality_tier"] = _search_quality_tier(canon_rec)
        formatted.append(canon_rec)

    # ── 5. Strict Deduplication + Match Explanation + Unified Ranking ──────
    seen_ids = set()
    final_results = []
    for rec in formatted:
        person_id = rec.get("recruiter_id")
        if person_id is not None:
            if person_id in seen_ids:
                continue
            seen_ids.add(person_id)
        cid_key = None
        if rec.get("company_id") is not None:
            try:
                cid_key = int(float(rec["company_id"]))
            except (ValueError, TypeError):
                pass
        aliases = company_aliases_map.get(cid_key) if cid_key is not None else None
        tier, fields, explanation = search_match_detailed(rec, q_str, company_aliases=aliases)
        rec["match_tier"] = tier
        rec["matched_fields"] = fields
        rec["match_explanation"] = explanation
        final_results.append(rec)

    def _rank_key(rec):
        tier_rank = {"EXACT": 0, "STRONG": 1, "FUZZY": 2}.get(rec.get("match_tier"), 3)
        fields = rec.get("matched_fields") or []
        if is_email_q or is_at_domain:
            spec_rank = 0 if ("EMAIL" in fields or "DOMAIN" in fields) else (1 if "COMPANY" in fields else 2)
        else:
            spec_rank = 0 if ("COMPANY" in fields or "NAME" in fields or "EMAIL" in fields) else 1
        comp_score = int(rec.get("completeness_score") or 0)
        return (tier_rank, spec_rank, -comp_score, -int(rec.get("relevance_score") or 0), str(rec.get("recruiter_name") or "").lower())

    final_results.sort(key=_rank_key)

    if len(final_results) < 3 and (comp_str or (q_str and len(q_str) >= 3)):
        try:
            from ..services.web_harvest_engine import web_harvest_engine
            target_co = comp_str or q_str
            if not any(target_co.lower().startswith(p) for p in ("senior", "junior", "lead", "director", "vp", "recruiter")):
                web_harvest_engine.enqueue_priority_target(
                    company_name=target_co,
                    source="user_search_demand"
                )
        except Exception:
            pass

    analytics_cache.set(cache_key, final_results, ttl=180)
    response.headers["X-Total-Count"] = str(len(final_results))
    return final_results[off_int : off_int + lim_int]

from sqlalchemy.orm import load_only
from ..services.recruiter_store import METRO_HUBS

@router.get("/metro-hubs")
def get_metro_hubs(current_user: User = Depends(get_current_user_from_request)):
    """Return available metropolitan hiring clusters."""
    return [
        {"id": k, "name": v["name"], "states": v["states"], "top_cities": v["cities"][:4]}
        for k, v in METRO_HUBS.items()
    ]

@router.get("")
@router.get("/")
def get_recruiters(
    response: Response,
    page: int = 1,
    limit: int = Query(default=50, ge=1, le=100),
    search: Optional[str] = None,
    state: Optional[str] = None,
    state_status: Optional[str] = None,
    city: Optional[str] = None,
    company: Optional[str] = None,
    company_id: Optional[int] = None,
    company_key: Optional[str] = None,
    title: Optional[str] = None,
    specialization_sector: Optional[str] = None,
    seniority_level: Optional[str] = None,
    timezone_code: Optional[str] = None,
    company_scale: Optional[str] = None,
    metro_hub: Optional[str] = None,
    is_deliverable: Optional[bool] = None,
    has_phone: Optional[bool] = None,
    missing_email: Optional[bool] = None,
    is_active: Optional[bool] = None,
    min_completeness: Optional[int] = None,
    needs_review: Optional[bool] = None,
    email_inference_status: Optional[str] = None,
    source_job_id: Optional[str] = None,
    data_source: Optional[str] = None,
    date_filter: Optional[str] = None,
    sort_by: Optional[str] = "created_at",
    sort_desc: Optional[bool] = True,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    # Cache ALL recruiter list queries aggressively
    data_version = recruiter_store.data_version
    cache_key = f"rec_list_duckdb_{data_version}_{page}_{limit}_{search or ''}_{state or ''}_{city or ''}_{metro_hub or ''}_{company_id or ''}_{company_key or ''}_{company or ''}_{title or ''}_{sort_by}_{sort_desc}_{needs_review}_{has_phone}_{is_active}_{is_deliverable}_{specialization_sector or ''}_{seniority_level or ''}_{timezone_code or ''}_{company_scale or ''}_{data_source or ''}_{date_filter or ''}"
    cached = analytics_cache.get(cache_key)
    if cached is not None:
        response.headers["X-Total-Count"] = str(len(cached))
        return cached

    # DuckDB handles all filtering, pagination, and sorting directly from Parquet
    results, total_count = recruiter_store.list_recruiters(
        page=page,
        limit=limit,
        search=search,
        state=state,
        city=city,
        metro_hub=metro_hub,
        company_id=company_id,
        company_key=company_key,
        company_name=company,
        specialization=title,
        specialization_sector=specialization_sector,
        seniority_level=seniority_level,
        timezone_code=timezone_code,
        company_scale=company_scale,
        is_deliverable=is_deliverable,
        has_phone=has_phone,
        is_active=is_active,
        needs_review=needs_review,
        email_status=email_inference_status,
        data_source=data_source,
        date_filter=date_filter,
        sort_by=sort_by,
        sort_desc=sort_desc
    )
    
    # ── Canonical snapshot only ─────────────────────────────────────
    # The listing total must reconcile with Dashboard/Analytics and Directory.
    # PostgreSQL is an operational source, not an additive catalogue here.
    try:
        from sqlalchemy import or_, and_, func as sqlfunc
        pg_query = None
        
        # Build strict scope filters so extension recruiters NEVER leak into unrelated companies or states
        eff_company = company_key or company
        # Never build the operational company index for catalogue reads.
        pg_idx = None
        pg_filters = []
        skip_pg_merge = True
        if pg_idx is None:
            pass  # Global search across all recruiters without company restriction
        elif company_id is not None:
            if company_id in pg_idx["counts_all"]:
                pg_filters.append(Recruiter.company_id == company_id)
            else:
                skip_pg_merge = True
        elif eff_company:
            if str(eff_company).isdigit():
                cid_int = int(eff_company)
                if cid_int in pg_idx["counts_all"]:
                    pg_filters.append(Recruiter.company_id == cid_int)
                else:
                    skip_pg_merge = True
            else:
                eff_low = eff_company.lower().strip()
                exact_cid = pg_idx["by_name_lower"].get(eff_low)
                if exact_cid is not None:
                    matched_cids = [exact_cid]
                else:
                    matched_cids = [cid for cname, cid in pg_idx["by_name_lower"].items() if eff_low in cname][:50]
                if matched_cids:
                    pg_filters.append(Recruiter.company_id.in_(matched_cids))
                else:
                    skip_pg_merge = True

        if not skip_pg_merge and state and state.upper() != "ALL":
            st_up = state.strip().upper()
            pg_filters.append(or_(
                Recruiter.state == st_up,
                Recruiter.location.ilike(f"%{st_up}%"),
                Recruiter.location.ilike(f"%{state}%")
            ))

        # Check if this company exists in PostgreSQL and DuckDB has 0 records for it
        if not skip_pg_merge and (company_id is not None or eff_company) and total_count == 0:
            pg_count = db.query(sqlfunc.count(Recruiter.recruiter_id)).filter(and_(Recruiter.is_active == True, Recruiter.merged_into_id.is_(None), *pg_filters)).scalar() or 0
            if pg_count > 0:
                total_count = pg_count
                offset_val = (page - 1) * limit
                pg_query = db.query(Recruiter).options(joinedload(Recruiter.company)).filter(and_(Recruiter.is_active == True, Recruiter.merged_into_id.is_(None), *pg_filters)).order_by(Recruiter.recruiter_id.desc()).offset(offset_val).limit(limit)
                pg_recs = pg_query.all()
                results = []
                for r in pg_recs:
                    results.append(serialize_recruiter(r))
        elif not skip_pg_merge and search:
            q_like = f"%{str(search).strip().lower()}%"
            search_filter = or_(
                Recruiter.recruiter_name.ilike(q_like),
                Recruiter.email.ilike(q_like),
                Recruiter.title.ilike(q_like),
                Recruiter.linkedin.ilike(q_like),
                Company.company_name.ilike(q_like),
                Company.canonical_name.ilike(q_like)
            )
            pg_query = db.query(Recruiter).join(Recruiter.company, isouter=True).options(joinedload(Recruiter.company)).filter(and_(Recruiter.merged_into_id.is_(None), search_filter, *pg_filters)).limit(limit)
            if pg_query:
                pg_recs = pg_query.all()
                for r in reversed(pg_recs):
                    rec_dict = serialize_recruiter(r)
                    if not any(str(x.get("recruiter_id")) == str(r.recruiter_id) for x in results):
                        results.insert(0, rec_dict)
                        total_count += 1
        elif not skip_pg_merge and page == 1:
            source_filter = or_(
                Recruiter.data_source.in_(['extension', 'extension_staged', 'visual_capture', 'parquet_canonical', 'manual', 'scout', 'staging_batch_intelligence', 'postgresql_roster', 'teams', 'universal_funnel:teams_uia_background', 'universal_funnel:teams_extractor']),
                Recruiter.data_source.ilike('%teams%'),
                Recruiter.data_source == None
            )
            if data_source:
                if data_source.lower() == "teams":
                    pg_filters.append(Recruiter.data_source.ilike('%teams%'))
                else:
                    pg_filters.append(Recruiter.data_source == data_source)
            if date_filter:
                from datetime import datetime as dt_cls, timezone as tz_cls, timedelta as td_cls
                now_u = dt_cls.now(tz_cls.utc)
                df = date_filter.lower().strip()
                if df in ("today", "24h", "1d"):
                    cutoff = now_u - td_cls(hours=24)
                    pg_filters.append(Recruiter.created_at >= cutoff)
                elif df in ("3d", "3days"):
                    cutoff = now_u - td_cls(days=3)
                    pg_filters.append(Recruiter.created_at >= cutoff)
                elif df in ("7d", "week", "7days"):
                    cutoff = now_u - td_cls(days=7)
                    pg_filters.append(Recruiter.created_at >= cutoff)
                elif df in ("30d", "month", "30days"):
                    cutoff = now_u - td_cls(days=30)
                    pg_filters.append(Recruiter.created_at >= cutoff)
            pg_query = db.query(Recruiter).options(joinedload(Recruiter.company)).filter(and_(Recruiter.merged_into_id.is_(None), source_filter, *pg_filters)).order_by(Recruiter.recruiter_id.desc()).limit(50)
            if pg_query:
                pg_recs = pg_query.all()
                for r in reversed(pg_recs):
                    rec_dict = serialize_recruiter(r)
                    if not any(str(x.get("recruiter_id")) == str(r.recruiter_id) for x in results):
                        results.insert(0, rec_dict)
                        total_count += 1
    except Exception as e:
        logger.warning("Error merging live PostgreSQL recruiters: %s", e)

    for item in results:
        if isinstance(item, dict):
            if not item.get("all_phones"):
                _, all_p = _collect_all_contacts(item)
                item["all_phones"] = all_p
            if not item.get("all_emails"):
                all_e, _ = _collect_all_contacts(item)
                item["all_emails"] = [e for e in all_e if e and not e.endswith("@noemail.talentops") and not e.endswith("@unknown.com")]
    response.headers["X-Total-Count"] = str(total_count)
    
    import math
    total_pages = math.ceil(total_count / limit) if limit else 1
    
    # We need company details, so we'll fetch them from PostgreSQL for the results
    # Active Parquet imports can store company names in company_id. Only pass
    # actual integer IDs to PostgreSQL; string keys remain valid and are used
    # directly as the recruiter company name below.
    companies_dict = {}
    missing_cids = []
    for value in {r.get('company_id') for r in results if r.get('company_id') is not None}:
        try:
            numeric_value = float(value)
            if numeric_value.is_integer():
                val_int = int(numeric_value)
                if -2147483648 <= val_int <= 2147483647:
                    c_cached = (pg_idx["by_id"].get(val_int) if pg_idx else None) or analytics_cache.get(f"comp_obj_{val_int}")
                    if c_cached:
                        companies_dict[val_int] = c_cached
                        companies_dict[value] = c_cached
                        companies_dict[str(val_int)] = c_cached
                        companies_dict[float(val_int)] = c_cached
                    else:
                        missing_cids.append(val_int)
        except (TypeError, ValueError):
            continue

    # Do not fetch missing metadata from the operational database during a
    # catalogue read. Names/logos are inferred below from the snapshot's email
    # domain, keeping this response fast and population-consistent.
    
    def _basic_company(company_row):
        return {
            "company_id": company_row.company_id,
            "company_name": company_row.company_name,
            "canonical_name": getattr(company_row, "canonical_name", None) or company_row.company_name,
            "location": company_row.location,
            "state": company_row.state,
            "website": company_row.website,
            "primary_domain": getattr(company_row, "primary_domain", None),
            "logo_url": getattr(company_row, "logo_url", None),
            "email_pattern": company_row.email_pattern
        } if company_row else None
    from .analytics import DOMAIN_DISPLAY_NAMES
    
    free_domains = {'gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'aol.com', 'icloud.com', 'live.com', 'msn.com', 'comcast.net', 'att.net', 'sbcglobal.net', 'verizon.net', 'me.com', 'mail.com', 'protonmail.com', 'ymail.com', 'cox.net', 'charter.net', 'earthlink.net', 'talentops.ai'}
    
    formatted_results = []
    for r in results:
        cid_raw = r.get('company_id')
        comp = companies_dict.get(cid_raw)
        if not comp and cid_raw is not None:
            try:
                cid_int = int(float(str(cid_raw).strip()))
                comp = companies_dict.get(cid_int)
            except (ValueError, TypeError):
                pass
        
        pg_logo = select_logo_domain(comp.website, comp.email_pattern) if comp else None
        rec_domain = None
        email_val = r.get('email')
        if email_val and '@' in email_val:
            d = email_val.split('@')[-1].lower()
            if d not in free_domains:
                rec_domain = d
        
        raw_key = str(r.get('company_id')) if r.get('company_id') is not None else None
        store_domain = recruiter_store.get_company_domain(raw_key) if raw_key else None
        company_domain = rec_domain or pg_logo or store_domain

        if comp and comp.company_name and comp.company_name.lower() not in ("unknown company", "none", ""):
            c_name = comp.company_name
        elif company_domain and company_domain in DOMAIN_DISPLAY_NAMES:
            c_name = DOMAIN_DISPLAY_NAMES[company_domain]
        elif company_domain:
            c_name = company_domain.split('.')[0].replace('-', ' ').title()
        elif raw_key and not raw_key.isdigit():
            c_name = raw_key
        else:
            c_name = "Unknown Company" if raw_key and raw_key.isdigit() else (raw_key or "Unknown Company")

        # Sanitize company display name against notification noise or self-referential names
        if c_name:
            c_name = re.sub(r'^\(\d+\)\s*', '', c_name).strip()
            rec_n = (r.get('recruiter_name') or '').strip().lower()
            if rec_n and c_name.lower() == rec_n:
                c_name = "Independent / Self-Employed"
            elif any(noise in c_name.lower() for noise in ('ask gemini', 'chatgpt', '(2) feed', 'new tab', 'outlook')):
                c_name = "Independent / Self-Employed"

        company_obj = _basic_company(comp)
        if not company_obj and (c_name or company_domain):
            company_obj = {
                "company_id": r.get('company_id'),
                "company_name": c_name,
                "canonical_name": c_name,
                "location": r.get('location'),
                "state": r.get('state'),
                "website": f"https://{company_domain}" if company_domain else None,
                "primary_domain": company_domain,
                "logo_url": (comp.logo_url if comp and comp.logo_url else None) or r.get("logo_url") or (f"https://logos.hunter.io/{company_domain}" if company_domain else None),
                "email_pattern": None
            }

        formatted_results.append({
            "recruiter_id": r.get("recruiter_id"),
            "recruiter_name": r.get("recruiter_name"),
            "email": r.get("email"),
            "phone": r.get("phone"),
            "email2": r.get("email2"),
            "phone2": r.get("phone2"),
            "email3": r.get("email3"),
            "phone3": r.get("phone3"),
            "email4": r.get("email4"),
            "phone4": r.get("phone4"),
            "alternate_emails": r.get("alternate_emails"),
            "alternate_phones": r.get("alternate_phones"),
            "all_emails": (
                r.get("all_emails") if r.get("all_emails") else (
                    [e for e in _collect_all_contacts(r)[0] if e and not e.endswith("@noemail.talentops") and not e.endswith("@unknown.com")]
                )
            ),
            "all_phones": (
                r.get("all_phones") if r.get("all_phones") else _collect_all_contacts(r)[1]
            ),
            "linkedin": r.get("linkedin"),
            "title": r.get("title") or r.get("specialization"),
            "specialization": r.get("specialization") or r.get("title"),
            "notes": r.get("notes"),
            "company_id": r.get("company_id"),
            "company_name": c_name,
            "company_domain": company_domain,
            "logo_url": (comp.logo_url if comp and comp.logo_url else None) or r.get("logo_url") or (f"https://logos.hunter.io/{company_domain}" if company_domain else None),
            "company": company_obj,
            "location": r.get("location") or (comp.location if comp else None),
            "state": r.get("state"),
            "normalized_city": r.get("normalized_city"),
            "completeness_score": r.get("completeness_score", 0),
            "quality_score": r.get("quality_score", 0),
            "trust_score": r.get("trust_score", 95),
            "seniority_level": r.get("seniority_level", "Specialist"),
            "timezone": r.get("timezone", "America/New_York"),
            "timezone_code": r.get("timezone_code", "ET"),
            "company_scale": r.get("company_scale", "Boutique"),
            "is_deliverable": _derive_is_deliverable(r.get("email"), r.get("email_status"), r.get("is_deliverable")),
            "deliverability_status": r.get("deliverability_status") or ("valid_mx" if _derive_is_deliverable(r.get("email"), r.get("email_status"), r.get("is_deliverable")) else (r.get("email_status") or "unverified")),
            "needs_review": r.get("needs_review", False),
            "review_reason": r.get("review_reason"),
            "location_confidence": r.get("location_confidence"),
            "company_confidence": r.get("company_confidence", 0),
            "company_reasoning": r.get("company_reasoning"),
            "email_status": r.get("email_status") or ("missing" if not r.get("email") else "unverified"),
            "title_source": r.get("title_source") or r.get("data_source"),
            "name_inferred": bool(r.get("name_inferred", False)),
            "suggested_email": r.get("suggested_email"),
            "email_validation_reason": r.get("email_validation_reason"),
            "updated_at": str(r.get("updated_at")) if r.get("updated_at") else None,
            "email_confidence": r.get("email_confidence", 0),
            "email_generated": r.get("email_generated", False),
            "raw_email_value": r.get("raw_email_value"),
            "repair_reason": r.get("repair_reason"),
            "state_source": r.get("state_source"),
            "state_confidence": r.get("state_confidence"),
            "state_reason": r.get("state_reason"),
            "last_scan_at": str(r.get("last_scan_at")) if r.get("last_scan_at") else None,
            "is_active": r.get("is_active", True),
            "data_source": r.get("data_source"),
            "source_job_id": r.get("source_job_id"),
            "created_at": str(r.get("created_at")) if r.get("created_at") else None,
            "structured_emails": [],
            "structured_phones": [],
            "structured_locations": [],
        })

    ret_data = {
        "total_count": total_count,
        "page": page,
        "total_pages": total_pages,
        "results": formatted_results,
        "items": formatted_results,
    }
    cache_ttl = 120 if (page == 1 and not search) else 180
    analytics_cache.set(cache_key, ret_data, ttl=cache_ttl)
    return ret_data

import csv
from io import StringIO
from fastapi.responses import StreamingResponse

@router.get("/export")
@limiter.limit("10/minute")
def export_recruiters(
    request: Request,
    search: Optional[str] = None,
    state: Optional[str] = None,
    state_status: Optional[str] = None,
    city: Optional[str] = None,
    company: Optional[str] = None,
    company_id: Optional[int] = None,
    title: Optional[str] = None,
    has_phone: Optional[bool] = None,
    missing_email: Optional[bool] = None,
    is_active: Optional[bool] = None,
    min_completeness: Optional[int] = None,
    needs_review: Optional[bool] = None,
    source_job_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    from sqlalchemy.orm import contains_eager
    query = db.query(Recruiter).join(Recruiter.company, isouter=True)\
              .filter()\
              .options(
                  contains_eager(Recruiter.company),
                  selectinload(Recruiter.structured_emails),
                  selectinload(Recruiter.structured_phones),
                  selectinload(Recruiter.structured_locations)
              )
    
    from ..utils.normalizer import normalize_text
    
    if search:
        clean_search = normalize_text(search)
        query = query.filter(
            Recruiter.normalized_recruiter_name.ilike(f"%{clean_search}%") |
            Recruiter.email.ilike(f"%{search}%") |
            Recruiter.specialization.ilike(f"%{search}%") |
            Company.normalized_company_name.ilike(f"%{clean_search}%") |
            Recruiter.location.ilike(f"%{search}%") |
            Company.location.ilike(f"%{search}%")
        )
    
    if state:
        query = apply_state_filter(query, state)
    if state_status:
        from sqlalchemy import or_, and_
        if state_status == 'known':
            query = query.filter(
                or_(
                    and_(Recruiter.state != None, Recruiter.state != ''),
                    and_(Company.state != None, Company.state != '')
                )
            )
        elif state_status == 'unknown':
            query = query.filter(
                or_(Recruiter.state == None, Recruiter.state == ''),
                or_(Company.state == None, Company.state == '')
            )
    if city:
        query = query.filter(Recruiter.normalized_city.ilike(f"%{city}%"))
    if company_id is not None:
        query = query.filter(Recruiter.company_id == company_id)
    elif company:
        query = apply_company_filter(query, company)
    if title:
        query = query.filter(Recruiter.specialization.ilike(f"%{title}%"))
    if has_phone is True:
        query = query.filter(Recruiter.phone.isnot(None), Recruiter.phone != "")
    elif has_phone is False:
        query = query.filter((Recruiter.phone.is_(None)) | (Recruiter.phone == ""))
    if missing_email is True:
        query = query.filter((Recruiter.email.is_(None)) | (Recruiter.email == ""))
    elif missing_email is False:
        query = query.filter(Recruiter.email.isnot(None), Recruiter.email != "")
    if is_active is not None:
        query = query.filter(Recruiter.is_active == is_active)
    if min_completeness is not None:
        query = query.filter(Recruiter.completeness_score >= min_completeness)
    if needs_review is not None:
        query = query.filter(Recruiter.needs_review == needs_review)
    if source_job_id:
        query = query.filter(Recruiter.source_job_id == source_job_id)

    # Prevent bandwidth explosion by limiting exports
    recruiters = query.limit(10000).all()

    output = StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Name", "Email", "Company", "Phone Number", "Designation"
    ])
    
    for r in recruiters:
        # Resolve best email
        email_val = r.email or ""
        if not email_val and hasattr(r, 'structured_emails') and r.structured_emails:
            for e in r.structured_emails:
                if e.email:
                    email_val = e.email
                    break
                    
        # Resolve best phone
        phone_val = r.phone or ""
        if not phone_val and hasattr(r, 'structured_phones') and r.structured_phones:
            for p in r.structured_phones:
                if p.phone_number:
                    phone_val = p.phone_number
                    break

        # Resolve company
        company_val = (r.company.company_name if r.company else "") or getattr(r, 'company_name', '') or ""

        # Resolve designation
        designation_val = r.title or r.specialization or getattr(r, 'position', '') or ""

        def _safe_csv(val):
            s = str(val or "")
            if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
                return "'" + s
            return s

        writer.writerow([
            _safe_csv(r.recruiter_name),
            _safe_csv(email_val),
            _safe_csv(company_val),
            _safe_csv(phone_val),
            _safe_csv(designation_val)
        ])

    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=recruiters_export.csv"}
    )


@router.get("/system/reload-store")
@router.post("/system/reload-store")
def reload_recruiter_store(current_user: User = Depends(get_current_user_from_request)):
    recruiter_store.reload()
    analytics_cache.clear()
    return {"status": "success", "data_version": recruiter_store.data_version, "record_count": recruiter_store._record_count}

# ── Duplicate Review Endpoints ────────────────────────────────────────────────

@router.get("/duplicates/review")
def list_duplicate_reviews(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    status: str = Query("PENDING"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
):
    """List candidate duplicate review pairs ordered by match score descending."""
    from ..models.models import RecruiterDuplicateReview
    status_norm = str(status or "PENDING").strip().upper()
    q_rev = db.query(RecruiterDuplicateReview)
    if status_norm != "ALL":
        q_rev = q_rev.filter(RecruiterDuplicateReview.status == status_norm)
    total = q_rev.count()
    rows = (
        q_rev.order_by(RecruiterDuplicateReview.match_score.desc(), RecruiterDuplicateReview.id.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )
    items = []
    for row in rows:
        primary = db.query(Recruiter).options(joinedload(Recruiter.company)).filter(
            Recruiter.recruiter_id == row.primary_recruiter_id
        ).first()
        dup_data = None
        if row.duplicate_recruiter_id:
            dup_pg = db.query(Recruiter).options(joinedload(Recruiter.company)).filter(
                Recruiter.recruiter_id == row.duplicate_recruiter_id
            ).first()
            if dup_pg:
                dup_data = serialize_recruiter(dup_pg)
            else:
                pq = recruiter_store.get_by_id(row.duplicate_recruiter_id)
                if pq:
                    dup_data = normalize_recruiter_dict(pq, comp_obj=primary.company if primary else None)
        if not dup_data and row.duplicate_snapshot_json:
            try:
                snap = json.loads(row.duplicate_snapshot_json)
                if isinstance(snap, dict):
                    dup_data = normalize_recruiter_dict(snap, comp_obj=primary.company if primary else None)
            except Exception:
                dup_data = {}
        reasons = []
        if row.match_reasons_json:
            try:
                parsed_r = json.loads(row.match_reasons_json)
                reasons = parsed_r if isinstance(parsed_r, list) else [str(parsed_r)]
            except Exception:
                reasons = [str(row.match_reasons_json)]
        items.append({
            "review_id": row.id,
            "primary_recruiter_id": row.primary_recruiter_id,
            "duplicate_recruiter_id": row.duplicate_recruiter_id,
            "primary": serialize_recruiter(primary) if primary else None,
            "duplicate": dup_data or {},
            "match_score": float(row.match_score) if row.match_score is not None else 0.0,
            "match_reasons": reasons,
            "status": row.status,
            "company_id": row.company_id,
            "created_at": str(row.created_at) if row.created_at else None,
        })
    return {"total": total, "skip": skip, "limit": limit, "items": items}


@router.post("/duplicates/review/{review_id}/merge")
def merge_duplicate_review(
    review_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin", "admin"])),
):
    """Merge the duplicate into the primary recruiter record."""
    from datetime import datetime, timezone
    from ..models.models import RecruiterDuplicateReview
    from ..services.person_dedup_service import merge_pg_recruiters, absorb_dict_duplicate_into_pg
    row = db.query(RecruiterDuplicateReview).filter(RecruiterDuplicateReview.id == review_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Review not found")
    if row.status != "PENDING":
        return {"status": row.status.lower(), "message": "Already resolved"}

    primary = db.query(Recruiter).filter(Recruiter.recruiter_id == row.primary_recruiter_id).first()
    if not primary:
        raise HTTPException(status_code=404, detail="Primary recruiter not found")
    if primary.merged_into_id:
        primary = db.query(Recruiter).filter(Recruiter.recruiter_id == primary.merged_into_id).first() or primary

    dup_data = {}
    if row.duplicate_snapshot_json:
        try:
            dup_data = json.loads(row.duplicate_snapshot_json)
        except Exception:
            pass
    if row.duplicate_recruiter_id and "recruiter_id" not in dup_data:
        dup_data["recruiter_id"] = row.duplicate_recruiter_id

    reasons = ["manual_merge"]
    if row.match_reasons_json:
        try:
            parsed = json.loads(row.match_reasons_json)
            reasons = parsed if isinstance(parsed, list) else [str(parsed)]
        except Exception:
            reasons = [str(row.match_reasons_json)]

    dup_id = row.duplicate_recruiter_id or dup_data.get("recruiter_id")
    if dup_id:
        dup_pg = db.query(Recruiter).filter(
            Recruiter.recruiter_id == int(dup_id),
            Recruiter.recruiter_id != primary.recruiter_id,
        ).first()
        if dup_pg:
            merge_pg_recruiters(db, primary=primary, secondaries=[dup_pg], match_reasons=reasons, source="manual_review_merge")
        else:
            absorb_dict_duplicate_into_pg(db, primary=primary, dup_dict=dup_data, match_reasons=reasons, source="manual_review_merge")
    else:
        absorb_dict_duplicate_into_pg(db, primary=primary, dup_dict=dup_data, match_reasons=reasons, source="manual_review_merge")

    row.status = "MERGED"
    row.resolved_by = getattr(admin, "email", None) or "admin"
    row.resolved_at = datetime.now(timezone.utc)
    db.commit()
    analytics_cache.clear()
    sync_manager.request_sync()
    return {"status": "merged", "primary_recruiter_id": primary.recruiter_id}


@router.post("/duplicates/review/{review_id}/dismiss")
def dismiss_duplicate_review(
    review_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_role(["superadmin", "admin"])),
):
    """Dismiss (mark as not duplicate) a review pair."""
    from datetime import datetime, timezone
    from ..models.models import RecruiterDuplicateReview
    row = db.query(RecruiterDuplicateReview).filter(RecruiterDuplicateReview.id == review_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Review not found")
    row.status = "DISMISSED"
    row.resolved_by = getattr(admin, "email", None) or "admin"
    row.resolved_at = datetime.now(timezone.utc)
    db.commit()
    return {"status": "dismissed", "review_id": review_id}


@router.get("/{recruiter_id}")
def get_recruiter(recruiter_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    r = db.query(Recruiter).options(joinedload(Recruiter.company)).filter(Recruiter.recruiter_id == recruiter_id).first()
    if r:
        # Follow merge redirect chain so details panel always reads the canonical survivor
        seen_hop = {r.recruiter_id}
        while getattr(r, "merged_into_id", None) and r.merged_into_id not in seen_hop and len(seen_hop) < 6:
            seen_hop.add(r.merged_into_id)
            nxt = db.query(Recruiter).options(joinedload(Recruiter.company)).filter(
                Recruiter.recruiter_id == r.merged_into_id
            ).first()
            if not nxt:
                break
            r = nxt
        return serialize_recruiter(r)
    
    # Fallback: recruiter may exist in Parquet store but not in PostgreSQL
    parquet_record = recruiter_store.get_by_id(recruiter_id)
    if parquet_record:
        comp_obj = None
        cid_raw = parquet_record.get("canonical_company_id") or parquet_record.get("company_id")
        if cid_raw is not None:
            try:
                cid_num = int(float(cid_raw))
                comp_obj = db.query(Company).filter(Company.company_id == cid_num).first()
                if comp_obj and comp_obj.merged_into_id:
                    comp_obj = db.query(Company).filter(Company.company_id == comp_obj.merged_into_id).first() or comp_obj
            except (ValueError, TypeError):
                pass
        return normalize_recruiter_dict(parquet_record, comp_obj=comp_obj)
    
    raise HTTPException(status_code=404, detail="Recruiter not found")

@router.post("/{recruiter_id}/email/approve")
def approve_email(recruiter_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    r = db.query(Recruiter).options(joinedload(Recruiter.company)).filter(Recruiter.recruiter_id == recruiter_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Recruiter not found")
    
    # Approve means the email is verified
    r.email_status = "verified"
    r.email_confidence = 100
    r.is_deliverable = True
    r.email_validation_reason = "Manually approved by user"
    r.repair_reason = "Manually approved by user"
    
    db.commit()
    
    sync_manager.request_sync()
    db.refresh(r)
    return serialize_recruiter(r)

@router.post("/{recruiter_id}/email/reject")
def reject_email(recruiter_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    r = db.query(Recruiter).options(joinedload(Recruiter.company)).filter(Recruiter.recruiter_id == recruiter_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Recruiter not found")
    
    # Reject means revert to raw_email_value and set status to unknown or rejected
    if getattr(r, "raw_email_value", None):
        r.email = r.raw_email_value
    else:
        r.email = None
        
    r.email_status = "rejected"
    r.email_confidence = 0
    r.is_deliverable = False
    r.email_validation_reason = "Manually rejected by user"
    r.repair_reason = "Manually rejected by user"
    
    db.commit()
    
    sync_manager.request_sync()
    db.refresh(r)
    return serialize_recruiter(r)

@router.post("/", status_code=201)
def create_recruiter(data: RecruiterCreate, db: Session = Depends(get_db), admin: User = Depends(require_role(["superadmin", "admin"]))):
    current_user = admin
    existing = db.query(Recruiter).filter(Recruiter.email == data.email, Recruiter.merged_into_id.is_(None)).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already exists")
        
    r_data = data.dict()
    for phone_field in ("phone", "phone2", "phone3", "phone4"):
        if r_data.get(phone_field):
            r_data[phone_field] = format_us_phone(r_data[phone_field])
    state = normalize_state(r_data.get('location'))
    state_source = "recruiter_location" if state else None
    state_confidence = "high" if state else None
    state_reason = None
    if not state and r_data.get('company_id'):
        company = db.query(Company).filter(Company.company_id == r_data['company_id']).first()
        if company and company.location:
            state, state_reason = extract_state_detailed(company.location)
            if state:
                state_source = "company_location"
                state_confidence = "high"
    if state and not state_reason and r_data.get('location'):
        _, state_reason = extract_state_detailed(r_data.get('location'))

    # Canonical: resolve company (including email-domain linking) + validate email
    _raw_company_name = r_data.pop("company_name", None)
    if not r_data.get("company_id") and (_raw_company_name or r_data.get("email")):
        try:
            from ..services.company_canonical_service import resolve_or_create_company as _rc_c
            _comp_resolved, _ = _rc_c(db, raw_company_name=_raw_company_name, email=r_data.get("email"), data_source="manual_create")
            if _comp_resolved:
                r_data["company_id"] = _comp_resolved.company_id
        except Exception:
            pass
    if not r_data.get("company_name_raw") and _raw_company_name:
        r_data["company_name_raw"] = _raw_company_name
    if r_data.get("email") and "@" in r_data["email"]:
        r_data["email_domain"] = r_data["email"].split("@")[-1].strip().lower()
    if not r_data.get("title_source") and (r_data.get("title") or r_data.get("specialization")):
        r_data["title_source"] = "manual_create"

    _comp_obj = db.query(Company).filter(Company.company_id == r_data.get("company_id")).first() if r_data.get("company_id") else None

    # Unambiguous missing last-name inference from email & company peers
    if r_data.get("recruiter_name") and len(str(r_data["recruiter_name"]).split()) == 1 and r_data.get("email"):
        try:
            from ..utils.company_identity import infer_last_name_from_email, person_name_parts
            peer_lasts = set()
            if _comp_obj:
                peers = db.query(Recruiter.recruiter_name).filter(
                    Recruiter.company_id == _comp_obj.company_id,
                    Recruiter.merged_into_id.is_(None),
                ).limit(100).all()
                for (pn,) in peers:
                    p_parts = person_name_parts(pn)
                    if p_parts["last"]:
                        peer_lasts.add(p_parts["last"].capitalize())
            n_parts = person_name_parts(r_data["recruiter_name"])
            inferred_last, _reason = infer_last_name_from_email(n_parts["first"], r_data["email"], peer_lasts or None)
            if inferred_last:
                r_data["recruiter_name"] = f"{n_parts['first'].capitalize()} {inferred_last}"
                r_data["name_inferred"] = True
        except Exception:
            pass

    _email_for_validate = r_data.get("email")
    if _email_for_validate:
        try:
            from ..services.email_validation_service import validate_recruiter_email as _vr_c
            _vrep_c = _vr_c(
                _email_for_validate,
                person_name=r_data.get("recruiter_name"),
                company_name=_comp_obj.canonical_name if _comp_obj else _raw_company_name,
                company_domain=_comp_obj.primary_domain if _comp_obj else None,
                company_email_pattern=_comp_obj.email_pattern if _comp_obj else None,
                check_mx=False,
            )
            r_data.setdefault("email_status", _vrep_c.email_status)
            r_data.setdefault("email_confidence", _vrep_c.email_confidence)
            r_data["is_deliverable"] = _vrep_c.is_deliverable
            r_data["suggested_email"] = _vrep_c.suggested_email
            r_data["email_validation_reason"] = _vrep_c.reason
        except Exception:
            pass

    # Check same-company duplicate person before inserting a second row
    if r_data.get("company_id"):
        try:
            from ..services.person_dedup_service import (
                score_duplicate_pair,
                absorb_dict_duplicate_into_pg,
                queue_duplicate_review,
            )
            company_peers = db.query(Recruiter).options(joinedload(Recruiter.company)).filter(
                Recruiter.company_id == r_data["company_id"],
                Recruiter.merged_into_id.is_(None),
                Recruiter.is_active == True,  # noqa: E712
            ).all()
            best_peer = None
            best_score = 0.0
            best_reasons: List[str] = []
            for peer in company_peers:
                sc, rs = score_duplicate_pair(peer, r_data)
                if sc > best_score:
                    best_score = sc
                    best_peer = peer
                    best_reasons = rs
            if best_peer and best_score >= 0.90:
                absorb_dict_duplicate_into_pg(db, primary=best_peer, dup_dict=r_data, match_reasons=best_reasons, source="create_recruiter_dedup")
                db.commit()
                sync_manager.request_sync()
                db.refresh(best_peer)
                return serialize_recruiter(best_peer)
            r = Recruiter(user_id=current_user.id, **r_data, state=state, state_source=state_source, state_confidence=state_confidence, state_reason=state_reason)
            from ..services.person_dedup_service import compute_completeness_score as _ccs_c
            r.completeness_score = _ccs_c(r)
            db.add(r)
            db.flush()
            if best_peer and 0.70 <= best_score < 0.90:
                queue_duplicate_review(db, best_peer.recruiter_id, r, best_score, best_reasons, company_id=r.company_id)
            db.commit()
            sync_manager.request_sync()
            db.refresh(r)
            return serialize_recruiter(r)
        except Exception:
            pass

    r = Recruiter(user_id=current_user.id, **r_data, state=state, state_source=state_source, state_confidence=state_confidence, state_reason=state_reason)

    # Compute completeness score
    try:
        from ..services.person_dedup_service import compute_completeness_score as _ccs_c
        r.completeness_score = _ccs_c(r)
    except Exception:
        pass

    db.add(r)
    db.commit()
    sync_manager.request_sync()
    db.refresh(r)
    return serialize_recruiter(r)

@router.put("/{recruiter_id}")
def update_recruiter(recruiter_id: int, data: RecruiterUpdate, db: Session = Depends(get_db), admin: User = Depends(require_role(["superadmin", "admin"]))):

    is_admin = is_primary_admin(admin.email) or (admin.role and admin.role.name.lower() in ("admin", "superadmin"))
    if not is_admin:
        raise HTTPException(status_code=403, detail="Read-only access: Cannot modify global recruiter database")
    r = db.query(Recruiter).options(joinedload(Recruiter.company)).filter(Recruiter.recruiter_id == recruiter_id).first()
    if not r:
        parquet_rec = recruiter_store.get_by_id(recruiter_id)
        if parquet_rec:
            cid = parquet_rec.get("company_id")
            num_cid = None
            if cid is not None:
                try:
                    num_cid = int(cid)
                except (ValueError, TypeError):
                    pass
            r = Recruiter(
                recruiter_id=recruiter_id,
                recruiter_name=parquet_rec.get("recruiter_name"),
                email=parquet_rec.get("email"),
                phone=parquet_rec.get("phone"),
                title=parquet_rec.get("title") or parquet_rec.get("specialization"),
                company_id=num_cid,
                location=parquet_rec.get("location"),
                state=parquet_rec.get("state"),
                linkedin=parquet_rec.get("linkedin"),
                notes=parquet_rec.get("notes"),
                is_active=parquet_rec.get("is_active", True)
            )
            db.add(r)
            db.flush()
        else:
            raise HTTPException(status_code=404, detail="Recruiter not found")
        
    update_data = data.dict(exclude_unset=True)
    apply_recruiter_update(r, update_data, db)
        
    db.commit()
        
    sync_manager.request_sync()
    db.refresh(r)
    return serialize_recruiter(r)

@router.delete("/{recruiter_id}")
def delete_recruiter(recruiter_id: int, db: Session = Depends(get_db), admin: User = Depends(require_role(["superadmin", "admin"]))):

    is_admin = is_primary_admin(admin.email) or (admin.role and admin.role.name.lower() in ("admin", "superadmin"))
    if not is_admin:
        raise HTTPException(status_code=403, detail="Read-only access: Cannot modify global recruiter database")
    r = db.query(Recruiter).options(joinedload(Recruiter.company)).filter(Recruiter.recruiter_id == recruiter_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Recruiter not found")
    db.delete(r)
    db.commit()
    sync_manager.request_sync()
    return {"message": "Recruiter deleted"}

@router.post("/batch-delete")
def batch_delete_recruiters(payload: dict, db: Session = Depends(get_db), admin: User = Depends(require_role(["superadmin", "admin"]))):
    ids = [int(i) for i in payload.get("ids", []) if str(i).strip()]
    if not ids:
        raise HTTPException(status_code=400, detail="No recruiter ids supplied")
    deleted = db.query(Recruiter).filter(Recruiter.recruiter_id.in_(ids)).delete(synchronize_session=False)
    db.commit()
    sync_manager.request_sync()
    return {"message": "Recruiters deleted", "deleted_count": deleted}

@router.post("/batch-update")
def batch_update_recruiters(payload: RecruiterBatchUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    ids = [int(i) for i in payload.ids if str(i).strip()]
    if not ids:
        raise HTTPException(status_code=400, detail="No recruiter ids supplied")

    update_data = payload.dict(exclude_unset=True, exclude={"ids"})
    if not update_data:
        raise HTTPException(status_code=400, detail="No updates supplied")

    recruiters = db.query(Recruiter).filter(Recruiter.recruiter_id.in_(ids)).all()
    if not recruiters:
        raise HTTPException(status_code=404, detail="No recruiters found")

    updated = 0
    for recruiter in recruiters:
        apply_recruiter_update(recruiter, update_data, db)
        updated += 1
    db.commit()
    sync_manager.request_sync()
    return {"message": "Recruiters updated", "updated_count": updated}




@router.post("/{recruiter_id}/report")
def report_recruiter(recruiter_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    from sqlalchemy import text
    try:
        res = db.execute(
            text("UPDATE recruiters SET report_count = report_count + 1 WHERE recruiter_id = :id RETURNING report_count"),
            {"id": recruiter_id}
        ).fetchone()
        if not res:
            raise HTTPException(status_code=404, detail="Recruiter not found")
        count = res[0]
        if count >= 3:
            db.execute(
                text("UPDATE recruiters SET needs_review = true, review_reason = 'Flagged by users 3 times', is_active = false WHERE recruiter_id = :id"),
                {"id": recruiter_id}
            )
        db.commit()
        sync_manager.request_sync()
        return {"message": "Report logged successfully", "report_count": count}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))

from ..services.scraper import auto_enhance_recruiter_data

@router.post("/{recruiter_id}/enhance")
def enhance_recruiter(recruiter_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    recruiter = db.query(Recruiter).filter(Recruiter.recruiter_id == recruiter_id).first()
    if not recruiter:
        raise HTTPException(status_code=404, detail="Recruiter not found")
        
    company_name = None
    company_domain = None
    if recruiter.company_id:
        company = db.query(Company).filter(Company.company_id == recruiter.company_id).first()
        if company:
            company_name = company.company_name
            if company.website:
                company_domain = company.website.replace("https://", "").replace("http://", "").replace("www.", "").split('/')[0]
                
    result = auto_enhance_recruiter_data(recruiter.recruiter_name, company_name, company_domain)
    
    from ..services.scraper import is_human_name
    if is_human_name(recruiter.recruiter_name, company_name) and not result.get('email') and company_domain and recruiter.company_id and " " in recruiter.recruiter_name:
        first = recruiter.recruiter_name.split(' ')[0].lower()
        last = recruiter.recruiter_name.split(' ')[-1].lower()
        
        # 1. Use cached pattern if available
        if company and company.email_pattern:
            fmt = company.email_pattern
            if fmt == "{first}.{last}":
                result['email'] = f"{first}.{last}@{company_domain}"
            elif fmt == "{f}{last}":
                result['email'] = f"{first[0]}{last}@{company_domain}"
            elif fmt == "{first}{l}":
                result['email'] = f"{first}{last[0]}@{company_domain}"
            elif fmt == "{first}_{last}":
                result['email'] = f"{first}_{last}@{company_domain}"
            elif fmt == "{first}":
                result['email'] = f"{first}@{company_domain}"
            elif fmt == "{last}":
                result['email'] = f"{last}@{company_domain}"
        else:
            # 2. Derive pattern from peers if not cached
            peers = db.query(Recruiter).filter(Recruiter.company_id == recruiter.company_id,
                Recruiter.email.notlike('%@missing.local'),
                Recruiter.email.notlike('%@talentops.ai'),
                Recruiter.email != None,
                Recruiter.recruiter_name.like('% %')
            ).limit(10).all()
            
            for peer in peers:
                parts = peer.recruiter_name.split(' ')
                if len(parts) >= 2:
                    p_first = parts[0].lower()
                    p_last = parts[-1].lower()
                    e_local = peer.email.split('@')[0].lower()
                    
                    format_found = None
                    if e_local == f"{p_first}.{p_last}":
                        format_found = "{first}.{last}"
                        result['email'] = f"{first}.{last}@{company_domain}"
                    elif e_local == f"{p_first[0]}{p_last}":
                        format_found = "{f}{last}"
                        result['email'] = f"{first[0]}{last}@{company_domain}"
                    elif e_local == f"{p_first}{p_last[0]}":
                        format_found = "{first}{l}"
                        result['email'] = f"{first}{last[0]}@{company_domain}"
                    elif e_local == f"{p_first}_{p_last}":
                        format_found = "{first}_{last}"
                        result['email'] = f"{first}_{last}@{company_domain}"
                    elif e_local == f"{p_first}":
                        format_found = "{first}"
                        result['email'] = f"{first}@{company_domain}"
                    elif e_local == f"{p_last}":
                        format_found = "{last}"
                        result['email'] = f"{last}@{company_domain}"
                    
                    if format_found and company:
                        company.email_pattern = format_found
                        break

    updated = []
    if result.get('email') and (not recruiter.email or recruiter.email.endswith('@missing.local')):
        recruiter.email = result['email']
        updated.append("email")
    if result.get('phone') and not recruiter.phone:
        recruiter.phone = result['phone']
        updated.append("phone")
    if result.get('location'):
        state_abbr = result['location']
        if not recruiter.location or not recruiter.state:
            from ..utils.state_mapper import ABBR_TO_NAME
            full_state = ABBR_TO_NAME.get(state_abbr, state_abbr)
            recruiter.location = full_state
            recruiter.state = state_abbr
            recruiter.state_source = "ddg_enhancement"
            recruiter.state_confidence = "medium"
            updated.append("location")
        
    if updated:
        from sqlalchemy.sql import func
        recruiter.last_scan_at = func.now()
        db.commit()
        sync_manager.request_sync()
        return {"message": f"Successfully enhanced {', '.join(updated)}!", "data": result}
    else:
        # Update last_scan_at using raw SQL to prevent SQLAlchemy onupdate trigger from modifying updated_at
        from sqlalchemy import text
        db.execute(
            text("UPDATE recruiters SET last_scan_at = NOW() WHERE recruiter_id = :rid"),
            {"rid": recruiter.recruiter_id}
        )
        db.commit()
        sync_manager.request_sync()
        return {"message": "No new verified data found.", "data": result}

from pydantic import BaseModel
class ChromeExtensionPayload(BaseModel):
    recruiter_name: str
    title: str | None = None
    location: str | None = None
    company_name: str | None = None
    linkedin_url: str | None = None
    source: str | None = None
    scraped_at: str | None = None
    tags: list[str] | None = None

import uuid
import json
from ..utils.state_mapper import extract_state_detailed
from ..utils.normalizer import normalize_text
from ..utils.location_validator import is_location_north_america

@router.post("/extension", status_code=201)
def extension_webhook(data: ChromeExtensionPayload, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    # Check location filter
    if data.location and not is_location_north_america(data.location):
        return {"message": "Ignored - location outside North America", "saved": False}

    # 1. Resolve Company — use canonical service to prevent duplicates
    company_id = None
    if data.company_name:
        try:
            from ..services.company_canonical_service import resolve_or_create_company as _rc_ext
            _comp_ext, _ = _rc_ext(db, raw_company_name=data.company_name, email=None, data_source="chrome_extension")
            if _comp_ext:
                company_id = _comp_ext.company_id
        except Exception:
            norm_comp = normalize_text(data.company_name)
            company = db.query(Company).filter(Company.normalized_company_name == norm_comp).first()
            if company:
                company_id = company.company_id
            else:
                new_comp = Company(
                    company_name=data.company_name,
                    normalized_company_name=norm_comp,
                    is_active=True,
                    data_source="chrome_extension"
                )
                db.add(new_comp)
                db.flush()
                company_id = new_comp.company_id
            
    # 2. Extract state from location if available
    state = None
    state_source = None
    state_confidence = None
    state_reason = None
    if data.location:
        state, state_reason = extract_state_detailed(data.location)
        if state:
            state_source = "extension_location"
            state_confidence = "high"

    # 3. Create placeholder email
    email = f"linkedin_{uuid.uuid4().hex[:8]}@missing.local"

    # 4. Create Recruiter
    new_rec = Recruiter(user_id=current_user.id, 
        recruiter_name=data.recruiter_name[:150] if data.recruiter_name else "",
        normalized_recruiter_name=normalize_text(data.recruiter_name)[:150] if data.recruiter_name else "",
        email=email[:150] if email else "",
        title=data.title[:150] if data.title else None,
        title_source="chrome_extension" if data.title else None,
        company_id=company_id,
        company_name_raw=data.company_name,
        location=data.location[:255] if data.location else None,
        state=state[:2] if state else None,
        state_source=state_source[:150] if state_source else None,
        state_confidence=state_confidence[:50] if state_confidence else None,
        state_reason=state_reason,
        linkedin=data.linkedin_url[:255] if data.linkedin_url else None,
        data_source=(data.source or "chrome_extension")[:100],
        tags=data.tags,
        is_active=True,
        email_status="missing",
        is_deliverable=False,
    )
    db.add(new_rec)
    db.commit()
    sync_manager.request_sync()
    db.refresh(new_rec)
    
    return {
        "status": "success",
        "recruiter_id": new_rec.recruiter_id,
        "message": "Candidate clipped from LinkedIn successfully"
    }


@router.post("/{recruiter_id}/auto-fix-email")
def api_auto_fix_recruiter_email(
    recruiter_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    """Autonomously heals, typo-fixes, or synthesizes a valid corporate email for a recruiter."""
    from ..services.email_healer import email_healer

    result = email_healer.repair_recruiter_email(recruiter_id)
    if not result.get('success'):
        raise HTTPException(status_code=400, detail=result.get('message', 'Failed to heal email'))

    # Update in Postgres if row exists
    pg_rec = db.query(Recruiter).filter(Recruiter.recruiter_id == recruiter_id).first()
    return result


class ExportRecruitersPayload(BaseModel):
    recruiter_ids: Optional[List[int]] = None
    search: Optional[str] = None
    state: Optional[str] = None
    city: Optional[str] = None
    company: Optional[str] = None
    company_key: Optional[str] = None
    specialization: Optional[str] = None
    has_phone: Optional[bool] = None
    limit: Optional[int] = 10000


@router.get("/{recruiter_id}/colleagues")
def get_recruiter_colleagues(
    recruiter_id: int,
    limit: int = 15,
    current_user: User = Depends(get_current_user_from_request)
):
    """Retrieve peer recruiters at the same company for Colleague Graph."""
    rec = recruiter_store.get_by_id(recruiter_id)
    if not rec:
        raise HTTPException(status_code=404, detail="Recruiter not found")
        
    company_key = rec.get("company_id")
    if not company_key:
        return {"colleagues": [], "company": None}
        
    from app.services.enrichment_service import get_company_colleagues
    colleagues = get_company_colleagues(company_key=company_key, exclude_id=recruiter_id, limit=limit)
    return {
        "company": company_key,
        "total_colleagues": len(colleagues),
        "colleagues": colleagues
    }


@router.post("/export")
@limiter.limit("10/minute")
def export_recruiters_endpoint(
    request: Request,
    payload: ExportRecruitersPayload,
    current_user: User = Depends(get_current_user_from_request)
):
    """Stream matching recruiters directly as downloadable CSV."""
    csv_content = recruiter_store.export_recruiters_csv(
        search=payload.search,
        state=payload.state,
        company_key=payload.company_key or payload.company,
        specialization=payload.specialization,
        has_phone=payload.has_phone,
        recruiter_ids=payload.recruiter_ids,
        limit=min(payload.limit or 10000, 50000)
    )
    return Response(
        content=csv_content,
        media_type="text/csv",
        headers={
            "Content-Disposition": "attachment; filename=talentops_recruiters_export.csv",
            "Access-Control-Expose-Headers": "Content-Disposition"
        }
    )


class RecruiterStatusNotesPayload(BaseModel):
    status: Optional[str] = None
    notes: Optional[str] = None


_ALLOWED_CONTACT_STATUSES = {"New", "Contacted", "Replied", "Do Not Contact"}


@router.patch("/{recruiter_id}/status-notes")
def update_recruiter_status_notes(
    recruiter_id: int,
    payload: RecruiterStatusNotesPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
):
    """Lightweight update reusing existing recruiters.tags and recruiters.notes (no new tables)."""
    rec = db.query(Recruiter).filter(Recruiter.recruiter_id == recruiter_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Recruiter not found")

    if payload.status is not None:
        clean_status = payload.status.strip()
        if clean_status and clean_status not in _ALLOWED_CONTACT_STATUSES:
            raise HTTPException(status_code=400, detail="Invalid status value")
        existing_tags = [t.strip() for t in (rec.tags or "").split(",") if t.strip()]
        filtered = [t for t in existing_tags if not t.startswith("status:")]
        if clean_status:
            filtered.insert(0, f"status:{clean_status}")
        rec.tags = ", ".join(filtered)[:250]

    if payload.notes is not None:
        rec.notes = payload.notes.strip()[:500]

    db.commit()
    return {
        "ok": True,
        "recruiter_id": rec.recruiter_id,
        "tags": rec.tags or "",
        "notes": rec.notes or "",
    }

