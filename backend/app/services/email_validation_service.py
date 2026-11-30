"""Email syntax, DNS/MX, disposable, concatenation anomaly, and company-domain validation service."""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from typing import Callable, Dict, Optional

from ..utils.company_identity import (
    EMAIL_SYNTAX_RE,
    clean_domain_value,
    company_key,
    extract_email_domain,
    format_email_by_pattern,
    is_free_or_placeholder_domain,
    is_suspicious_domain_syntax,
    person_name_parts,
)
from .domain_checker import DomainChecker, domain_checker

logger = logging.getLogger("talentops.email_validation")

VALID_EMAIL_STATUSES = {
    "verified",
    "unverified",
    "invalid",
    "suspicious",
    "domain_mismatch",
}

# Normalize legacy statuses cleanly while never upgrading an unverified/bad address to verified
LEGACY_VERIFIED_STATUSES = {
    "verified",
    "smtp_verified",
    "mx_verified",
    "pattern_verified",
    "catchall_verified",
    "synthesized_mx_verified",
}


@dataclass
class EmailValidationReport:
    email: str
    email_status: str          # verified | unverified | invalid | suspicious | domain_mismatch
    is_deliverable: bool
    email_confidence: int
    mx_valid: bool
    is_disposable: bool
    is_free_provider: bool
    reason: Optional[str] = None
    suggested_email: Optional[str] = None

    def to_dict(self) -> Dict[str, object]:
        return {
            "email": self.email,
            "email_status": self.email_status,
            "is_deliverable": self.is_deliverable,
            "email_confidence": self.email_confidence,
            "mx_valid": self.mx_valid,
            "is_disposable": self.is_disposable,
            "is_free_provider": self.is_free_provider,
            "email_validation_reason": self.reason,
            "suggested_email": self.suggested_email,
        }


def _detect_concatenated_person_or_company_domain(
    email_domain: str,
    local_part: str,
    person_name: Optional[str] = None,
    company_name: Optional[str] = None,
    company_domain: Optional[str] = None,
) -> Optional[str]:
    """Detect domains where local-part/person name or company+com were concatenated (e.g. rayaldenfulfillteamcom.com)."""
    syntax_flag = is_suspicious_domain_syntax(email_domain)
    if syntax_flag:
        return syntax_flag

    sld = email_domain.split(".", 1)[0]
    comp_k = company_key(company_name)
    comp_dom_stem = clean_domain_value(company_domain).split(".", 1)[0] if clean_domain_value(company_domain) else ""

    # If the company key + "com" appears inside the SLD of another domain -> concatenated scraped email
    if comp_k and len(comp_k) >= 4 and f"{comp_k}com" in sld and email_domain != clean_domain_value(company_domain):
        return f"concatenated_company_domain:{email_domain}"
    if comp_dom_stem and len(comp_dom_stem) >= 4 and f"{comp_dom_stem}com" in sld and email_domain != clean_domain_value(company_domain):
        return f"concatenated_company_domain:{email_domain}"

    # Check if person name / local part + company key were jammed into domain
    if person_name and comp_k and len(comp_k) >= 4:
        parts = person_name_parts(person_name)
        first = re.sub(r"[^a-z]", "", parts["first"])
        last = re.sub(r"[^a-z]", "", parts["last"])
        if first and last and (first in sld or last in sld) and comp_k in sld and sld != comp_k:
            return f"concatenated_person_company_domain:{email_domain}"

    local_clean = re.sub(r"[^a-z]", "", local_part.lower())
    if len(local_clean) >= 5 and comp_k and len(comp_k) >= 4 and local_clean in sld and comp_k in sld and sld != comp_k:
        return f"concatenated_local_company_domain:{email_domain}"

    return None


def validate_recruiter_email(
    email: Optional[str],
    *,
    person_name: Optional[str] = None,
    company_name: Optional[str] = None,
    company_domain: Optional[str] = None,
    company_email_pattern: Optional[str] = None,
    existing_status: Optional[str] = None,
    check_mx: bool = True,
    mx_resolver: Optional[Callable[[str], tuple[bool, bool, bool]]] = None,
) -> EmailValidationReport:
    """Validate an email through syntax, concatenation/garbage check, disposable check, MX/DNS check, and company-domain match.

    `mx_resolver`, when supplied, receives `domain` and returns `(domain_exists, has_mx, is_parked)`.
    """
    raw_clean = (email or "").strip().lower()
    expected_dom = clean_domain_value(company_domain)
    pname_clean = (person_name or "").strip()
    is_noise_name = (
        not pname_clean
        or pname_clean.lower().startswith(("candidate ", "candidate(", "unknown ", "recruiter "))
        or bool(re.search(r"[\d()+]{3,}", pname_clean))
    )
    suggested = (
        format_email_by_pattern(pname_clean, expected_dom or "", company_email_pattern or "first.last")
        if not is_noise_name and expected_dom
        else None
    )

    if not raw_clean:
        return EmailValidationReport(
            email="",
            email_status="invalid",
            is_deliverable=False,
            email_confidence=0,
            mx_valid=False,
            is_disposable=False,
            is_free_provider=False,
            reason="missing_email",
            suggested_email=suggested,
        )

    # 1. Syntax check
    if not EMAIL_SYNTAX_RE.match(raw_clean):
        return EmailValidationReport(
            email=raw_clean,
            email_status="invalid",
            is_deliverable=False,
            email_confidence=0,
            mx_valid=False,
            is_disposable=False,
            is_free_provider=False,
            reason="invalid_syntax",
            suggested_email=suggested,
        )

    local_part, email_domain = raw_clean.split("@", 1)
    if email_domain in {"noemail.talentops", "unknown.com", "missing.local", "example.com", "test.com"}:
        return EmailValidationReport(
            email=raw_clean,
            email_status="invalid",
            is_deliverable=False,
            email_confidence=0,
            mx_valid=False,
            is_disposable=False,
            is_free_provider=False,
            reason="placeholder_domain",
            suggested_email=suggested,
        )

    # 2. Concatenation / malformed domain anomaly check
    concat_flag = _detect_concatenated_person_or_company_domain(
        email_domain=email_domain,
        local_part=local_part,
        person_name=person_name,
        company_name=company_name,
        company_domain=expected_dom,
    )
    if concat_flag:
        return EmailValidationReport(
            email=raw_clean,
            email_status="suspicious",
            is_deliverable=False,
            email_confidence=10,
            mx_valid=False,
            is_disposable=False,
            is_free_provider=False,
            reason=concat_flag,
            suggested_email=suggested,
        )

    # 3. Disposable domain check
    is_disposable = email_domain in DomainChecker.DISPOSABLE_DOMAINS
    if is_disposable:
        return EmailValidationReport(
            email=raw_clean,
            email_status="invalid",
            is_deliverable=False,
            email_confidence=0,
            mx_valid=False,
            is_disposable=True,
            is_free_provider=False,
            reason="disposable_domain",
            suggested_email=suggested,
        )

    is_free = is_free_or_placeholder_domain(email_domain)

    # 4. DNS / MX check
    mx_valid = False
    domain_exists = True
    is_parked = False
    if check_mx or mx_resolver is not None:
        if mx_resolver is not None:
            domain_exists, mx_valid, is_parked = mx_resolver(email_domain)
        else:
            dres = domain_checker.check_domain(email_domain)
            domain_exists = dres.exists
            mx_valid = bool(dres.has_mx and not dres.is_parked)
            is_parked = dres.is_parked

        if not domain_exists:
            return EmailValidationReport(
                email=raw_clean,
                email_status="suspicious" if expected_dom else "invalid",
                is_deliverable=False,
                email_confidence=5,
                mx_valid=False,
                is_disposable=False,
                is_free_provider=is_free,
                reason=f"domain_not_found_nxdomain:{email_domain}",
                suggested_email=suggested,
            )
        if not mx_valid or is_parked:
            return EmailValidationReport(
                email=raw_clean,
                email_status="suspicious",
                is_deliverable=False,
                email_confidence=15,
                mx_valid=False,
                is_disposable=False,
                is_free_provider=is_free,
                reason=f"no_mx_record:{email_domain}",
                suggested_email=suggested,
            )

    # 5. Company domain mismatch check (only for corporate non-free emails when company has a real known domain)
    if expected_dom and not is_free:
        same_domain = (email_domain == expected_dom) or email_domain.endswith(f".{expected_dom}")
        if not same_domain:
            return EmailValidationReport(
                email=raw_clean,
                email_status="domain_mismatch",
                is_deliverable=False,
                email_confidence=25,
                mx_valid=mx_valid,
                is_disposable=False,
                is_free_provider=False,
                reason=f"domain_mismatch:email={email_domain},company={expected_dom}",
                suggested_email=suggested,
            )

    # 6. Only mark verified when MX was actually checked and valid (never trust legacy "Deliverable"/"unknown" blindly!)
    if mx_valid:
        return EmailValidationReport(
            email=raw_clean,
            email_status="verified",
            is_deliverable=True,
            email_confidence=92 if not is_free else 80,
            mx_valid=True,
            is_disposable=False,
            is_free_provider=is_free,
            reason="mx_and_company_domain_verified" if expected_dom and not is_free else "mx_verified",
            suggested_email=None,
        )

    # If live DNS wasn't checked in this call, preserve prior real verification ONLY if it was genuinely verified
    prev = (existing_status or "").strip().lower()
    if prev in LEGACY_VERIFIED_STATUSES and not check_mx and mx_resolver is None:
        return EmailValidationReport(
            email=raw_clean,
            email_status="verified",
            is_deliverable=True,
            email_confidence=85,
            mx_valid=True,
            is_disposable=False,
            is_free_provider=is_free,
            reason=f"preserved_{prev}",
            suggested_email=None,
        )

    return EmailValidationReport(
        email=raw_clean,
        email_status="unverified",
        is_deliverable=False,
        email_confidence=45,
        mx_valid=False,
        is_disposable=False,
        is_free_provider=is_free,
        reason="pending_mx_verification",
        suggested_email=None,
    )
