"""Canonical company resolution, aliasing, merging, and email pattern learning service."""
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple

from sqlalchemy import func as sqlfunc, or_, text
from sqlalchemy.orm import Session

from ..models.data_quality_models import CompanyAlias
from ..models.models import Company, CompanyEmailPattern, Recruiter, RepairLog
from ..utils.company_identity import (
    clean_domain_value,
    company_key,
    company_similarity,
    company_stem,
    detect_pattern_from_pairs,
    extract_email_domain,
    is_free_or_placeholder_domain,
    is_plausible_domain_tld,
    is_suspicious_domain_syntax,
)

logger = logging.getLogger("talentops.company_canonical")

FUZZY_COMPANY_MATCH_THRESHOLD = 0.88


def _safe_domain_candidate(domain: Optional[str], website: Optional[str], email: Optional[str]) -> Optional[str]:
    for cand in (domain, website, extract_email_domain(email)):
        if not cand:
            continue
        cleaned = clean_domain_value(cand)
        if not cleaned or is_free_or_placeholder_domain(cleaned):
            continue
        if is_suspicious_domain_syntax(cleaned):
            continue
        return cleaned
    return None


def register_company_alias(
    db: Session,
    company_id: int,
    alias_text: Optional[str],
    source: str = "canonical_resolver",
    confidence: float = 0.95,
) -> Optional[CompanyAlias]:
    """Attach an alias name + normalized_alias to a canonical Company row idempotently."""
    clean_alias = (alias_text or "").strip()
    if not clean_alias or len(clean_alias) < 2:
        return None
    norm_alias = company_key(clean_alias)
    if not norm_alias:
        return None

    existing_cache = db.info.get("_existing_alias_pairs")
    if existing_cache is not None:
        if (company_id, norm_alias) in existing_cache:
            return None
        existing_cache.add((company_id, norm_alias))
    else:
        existing = (
            db.query(CompanyAlias)
            .filter(
                CompanyAlias.company_id == company_id,
                or_(
                    CompanyAlias.normalized_alias == norm_alias,
                    sqlfunc.lower(CompanyAlias.alias_name) == clean_alias.lower(),
                ),
            )
            .first()
        )
        if existing:
            if not existing.alias:
                existing.alias = clean_alias[:255]
            if not existing.normalized_alias:
                existing.normalized_alias = norm_alias[:255]
            return existing

    row = CompanyAlias(
        company_id=company_id,
        company_master_id=None,
        alias_name=clean_alias[:255],
        alias=clean_alias[:255],
        normalized_alias=norm_alias[:255],
        source=source[:100],
        confidence=float(confidence),
    )
    db.add(row)
    if not db.info.get("_batch_defer_flush"):
        db.flush()
    return row


def find_existing_canonical_company(
    db: Session,
    raw_company_name: Optional[str] = None,
    email: Optional[str] = None,
    website: Optional[str] = None,
    primary_domain: Optional[str] = None,
) -> Tuple[Optional[Company], str]:
    """Match incoming company by:
    (1) primary_domain
    (2) normalized_key / company_stem
    (3) company_aliases.normalized_alias
    (4) fuzzy similarity >= 0.88
    Returns (Company | None, match_reason).
    """
    dom = _safe_domain_candidate(primary_domain, website, email)
    raw_clean = (raw_company_name or "").strip()
    key = company_key(raw_clean)
    stem = company_stem(raw_clean)

    # 1. Match by primary_domain (highest precision)
    if dom:
        by_dom = (
            db.query(Company)
            .filter(
                Company.merged_into_id.is_(None),
                Company.is_active == True,  # noqa: E712
                sqlfunc.lower(Company.primary_domain) == dom.lower(),
            )
            .order_by(Company.company_id.asc())
            .first()
        )
        if by_dom:
            return by_dom, f"primary_domain:{dom}"

    # 2. Match by normalized_key or stem
    if key:
        by_key = (
            db.query(Company)
            .filter(
                Company.merged_into_id.is_(None),
                Company.is_active == True,  # noqa: E712
                or_(
                    Company.normalized_key == key,
                    Company.normalized_company_name == key,
                    Company.normalized_stem == stem,
                ),
            )
            .order_by(Company.company_id.asc())
            .first()
        )
        if by_key:
            return by_key, f"normalized_key:{key}"

    # 3. Match through company_aliases
    if key:
        alias_hit = (
            db.query(Company)
            .join(CompanyAlias, CompanyAlias.company_id == Company.company_id)
            .filter(
                Company.merged_into_id.is_(None),
                Company.is_active == True,  # noqa: E712
                CompanyAlias.normalized_alias == key,
            )
            .order_by(Company.company_id.asc())
            .first()
        )
        if alias_hit:
            return alias_hit, f"company_alias:{key}"

    # 4. Bounded fuzzy similarity lookup (>= 0.88) using prefix/token candidates
    if key and len(key) >= 4:
        prefix = key[:4]
        suffix = key[-4:]
        candidates = (
            db.query(Company)
            .filter(
                Company.merged_into_id.is_(None),
                Company.is_active == True,  # noqa: E712
                or_(
                    Company.normalized_key.ilike(f"{prefix}%"),
                    Company.normalized_key.ilike(f"%{suffix}"),
                    Company.company_name.ilike(f"{raw_clean[:4]}%"),
                ),
            )
            .limit(120)
            .all()
        )
        best_comp: Optional[Company] = None
        best_score = 0.0
        for cand in candidates:
            score = company_similarity(raw_clean, cand.canonical_name or cand.company_name)
            if score >= FUZZY_COMPANY_MATCH_THRESHOLD and score > best_score:
                # Never merge two entities with conflicting verified non-empty domains
                if dom and cand.primary_domain and clean_domain_value(cand.primary_domain) not in (None, dom):
                    continue
                best_score = score
                best_comp = cand
        if best_comp:
            return best_comp, f"fuzzy_similarity:{best_score:.2f}"

    return None, "no_match"


def resolve_or_create_company(
    db: Session,
    raw_company_name: Optional[str] = None,
    email: Optional[str] = None,
    website: Optional[str] = None,
    primary_domain: Optional[str] = None,
    location: Optional[str] = None,
    industry: Optional[str] = None,
    state: Optional[str] = None,
    data_source: str = "manual",
    user_id: Optional[int] = None,
    auto_commit: bool = False,
) -> Tuple[Optional[Company], str]:
    """Always resolve an incoming company/domain to ONE canonical Company row."""
    matched, reason = find_existing_canonical_company(
        db,
        raw_company_name=raw_company_name,
        email=email,
        website=website,
        primary_domain=primary_domain,
    )
    dom = _safe_domain_candidate(primary_domain, website, email)
    raw_clean = (raw_company_name or "").strip()

    if matched:
        changed = False
        if raw_clean and company_key(raw_clean) != matched.normalized_key:
            register_company_alias(db, matched.company_id, raw_clean, source=data_source, confidence=0.92)
        elif raw_clean and raw_clean.lower() != (matched.company_name or "").lower():
            register_company_alias(db, matched.company_id, raw_clean, source=data_source, confidence=0.98)

        if dom and not matched.primary_domain:
            matched.primary_domain = dom
            if not matched.website:
                matched.website = f"https://{dom}"
            changed = True
        if location and not matched.location:
            matched.location = location[:150]
            changed = True
        if state and not matched.state:
            matched.state = state[:2].upper()
            changed = True
        if industry and not matched.industry:
            matched.industry = industry[:100]
            changed = True
        if changed:
            db.add(matched)
        db.flush()
        if auto_commit:
            db.commit()
        return matched, reason

    if not raw_clean and not dom:
        return None, "insufficient_company_data"

    display_name = raw_clean or dom.split(".", 1)[0].replace("-", " ").title()
    stem = company_stem(display_name) or display_name.lower()
    key = company_key(display_name) or "".join(ch for ch in display_name.lower() if ch.isalnum())

    # Canonical display prefers clean title without messy trailing dots if reasonable
    canonical_display = display_name[:255]
    new_comp = Company(
        user_id=user_id,
        company_name=canonical_display,
        canonical_name=canonical_display,
        normalized_company_name=key[:255],
        normalized_key=key[:255],
        normalized_stem=stem[:255],
        primary_domain=dom[:255] if dom else None,
        website=(f"https://{dom}" if dom else None),
        location=location[:150] if location else None,
        state=state[:2].upper() if state else None,
        industry=industry[:100] if industry else None,
        is_active=True,
        data_source=data_source[:100],
    )
    db.add(new_comp)
    db.flush()

    if raw_clean:
        register_company_alias(db, new_comp.company_id, raw_clean, source=data_source, confidence=1.0)
    if stem and stem != raw_clean.lower():
        register_company_alias(db, new_comp.company_id, stem.title(), source="normalized_stem", confidence=0.95)

    if auto_commit:
        db.commit()
    return new_comp, "created_new"


def _domain_polluted_by_legal_suffix(company: Company) -> bool:
    """Detect domains falsely generated by gluing legal suffixes or '.com' onto the company stem (e.g. fulfillteaminc.com, inceedcom.com)."""
    dom = clean_domain_value(company.primary_domain)
    if not dom or "." not in dom:
        return False
    stem_dom, tld = dom.split(".", 1)
    key = company_key(company.canonical_name or company.company_name)
    if not key or stem_dom == key:
        return False
    raw_compact = "".join(ch for ch in (company.company_name or "").lower() if ch.isalnum())
    if raw_compact != key and stem_dom == raw_compact and len(key) >= 4:
        return True
    # Catch concatenated '.com.com' / '.net.com' scraped domains like inceedcom.com / celiainccom.com
    tld_root = tld.split(".", 1)[0]
    if tld_root in ("com", "net", "org") and len(key) >= 4 and not key.endswith(tld_root):
        if stem_dom == f"{key}{tld_root}" or (raw_compact and stem_dom == f"{raw_compact}{tld_root}"):
            return True
    return False


def pick_surviving_company(companies: List[Company], recruiter_counts: Optional[Dict[int, int]] = None) -> Company:
    """Deterministically choose the best canonical surviving company from a duplicate group."""
    counts = recruiter_counts or {}

    def score_company(c: Company) -> Tuple[int, int, int, int, int, int]:
        dom = clean_domain_value(c.primary_domain)
        has_plausible = 1 if (dom and is_plausible_domain_tld(dom) and not _domain_polluted_by_legal_suffix(c)) else 0
        has_good_dom = 1 if (dom and not _domain_polluted_by_legal_suffix(c)) else 0
        has_pattern = 1 if c.email_pattern else 0
        rec_cnt = counts.get(c.company_id, 0)
        completeness = sum(1 for v in (c.website, c.location, c.state, c.industry, c.linkedin_url, c.logo_url) if v)
        return (has_plausible, has_good_dom, has_pattern, rec_cnt, completeness, -int(c.company_id or 0))

    return max(companies, key=score_company)


def merge_company_group(
    db: Session,
    survivor: Company,
    duplicates: List[Company],
    source: str = "canonical_migration",
    dry_run: bool = False,
) -> Dict[str, Any]:
    """Merge duplicate Company rows into `survivor`, re-pointing all FKs and recording aliases + RepairLog."""
    dup_ids = [d.company_id for d in duplicates if d.company_id != survivor.company_id]
    if not dup_ids:
        return {"survivor_id": survivor.company_id, "merged_ids": [], "repointed": {}}

    summary = {
        "survivor_id": survivor.company_id,
        "survivor_name": survivor.canonical_name or survivor.company_name,
        "merged_ids": dup_ids,
        "merged_names": [d.company_name for d in duplicates if d.company_id != survivor.company_id],
        "repointed": {},
    }
    if dry_run:
        return summary

    # Enrich survivor from duplicates before marking duplicates merged
    if _domain_polluted_by_legal_suffix(survivor) or (survivor.primary_domain and not is_plausible_domain_tld(survivor.primary_domain)):
        survivor.primary_domain = None
    for d in duplicates:
        if d.company_id == survivor.company_id:
            continue
        d_dom = clean_domain_value(d.primary_domain)
        if not survivor.primary_domain and d_dom and is_plausible_domain_tld(d_dom) and not _domain_polluted_by_legal_suffix(d):
            survivor.primary_domain = d_dom
            survivor.website = f"https://{survivor.primary_domain}"
        if not survivor.website and d.website and not _domain_polluted_by_legal_suffix(d):
            survivor.website = d.website
        if not survivor.location and d.location:
            survivor.location = d.location
        if not survivor.state and d.state:
            survivor.state = d.state
        if not survivor.industry and d.industry:
            survivor.industry = d.industry
        if not survivor.linkedin_url and d.linkedin_url:
            survivor.linkedin_url = d.linkedin_url
        if not survivor.email_pattern and d.email_pattern:
            survivor.email_pattern = d.email_pattern
        if not survivor.logo_url and d.logo_url:
            survivor.logo_url = d.logo_url

    key = company_key(survivor.canonical_name or survivor.company_name)
    stem = company_stem(survivor.canonical_name or survivor.company_name)
    survivor.normalized_key = key[:255] if key else survivor.normalized_key
    survivor.normalized_stem = stem[:255] if stem else survivor.normalized_stem
    survivor.normalized_company_name = survivor.normalized_key
    db.add(survivor)
    defer_flush = bool(db.info.get("_batch_defer_flush"))
    if not defer_flush:
        db.flush()

    # Register survivor & duplicate names as aliases on survivor
    register_company_alias(db, survivor.company_id, survivor.company_name, source=source, confidence=1.0)
    for d in duplicates:
        if d.company_id == survivor.company_id:
            continue
        register_company_alias(db, survivor.company_id, d.company_name, source=source, confidence=0.95)
        if d.canonical_name and d.canonical_name != d.company_name:
            register_company_alias(db, survivor.company_id, d.canonical_name, source=source, confidence=0.95)

    # Re-point existing company_aliases from duplicates -> survivor (avoiding duplicate normalized_alias conflicts)
    alias_cids_cache = db.info.get("_cids_with_aliases")
    if alias_cids_cache is None or any(did in alias_cids_cache for did in dup_ids):
        existing_norm_aliases = {
            row[0]
            for row in db.query(CompanyAlias.normalized_alias)
            .filter(CompanyAlias.company_id == survivor.company_id, CompanyAlias.normalized_alias.isnot(None))
            .all()
        }
        dup_aliases = db.query(CompanyAlias).filter(CompanyAlias.company_id.in_(dup_ids)).all()
        for al in dup_aliases:
            na = al.normalized_alias or company_key(al.alias or al.alias_name)
            if na and na in existing_norm_aliases:
                db.delete(al)
            else:
                al.company_id = survivor.company_id
                al.normalized_alias = na
                if na:
                    existing_norm_aliases.add(na)
                db.add(al)

    # Re-point all FK references safely across PostgreSQL/SQLite tables
    fk_tables_and_cols = [
        ("recruiters", "company_id"),
        ("recruiters", "canonical_company_id"),
        ("recruiters", "historical_company_id"),
        ("submissions", "company_id"),
        ("company_email_patterns", "company_id"),
        ("recruiter_phones", "company_id"),
        ("recruiter_locations", "company_id"),
        ("domain_intelligence", "company_id"),
        ("knowledge_entities", "linked_company_id"),
        ("recruiter_duplicate_reviews", "company_id"),
    ]
    from sqlalchemy import inspect as sa_inspect
    conn = db.connection()
    existing_tables = db.info.get("_existing_tables")
    if existing_tables is None:
        existing_tables = set(sa_inspect(conn).get_table_names())
        db.info["_existing_tables"] = existing_tables
    fk_cache = db.info.get("_company_fk_ids")
    is_pg = conn.dialect.name == "postgresql"
    for tbl, col in fk_tables_and_cols:
        if tbl not in existing_tables:
            continue
        if fk_cache is not None and not any(did in fk_cache.get((tbl, col), ()) for did in dup_ids):
            continue
        res = db.execute(
            text(f"UPDATE {tbl} SET {col} = :surv WHERE {col} = ANY(:dups)")
            if is_pg
            else text(f"UPDATE {tbl} SET {col} = :surv WHERE {col} IN ({','.join(str(int(i)) for i in dup_ids)})"),
            {"surv": survivor.company_id, "dups": dup_ids} if is_pg else {"surv": survivor.company_id},
        )
        if res.rowcount:
            summary["repointed"][f"{tbl}.{col}"] = res.rowcount

    # Mark duplicates merged cleanly (audit preserved, never dropped raw)
    for d in duplicates:
        if d.company_id == survivor.company_id:
            continue
        d.merged_into_id = survivor.company_id
        d.canonical_id = survivor.company_id
        d.is_active = False
        db.add(d)
        db.add(RepairLog(
            entity_type="Company",
            entity_id=survivor.company_id,
            field_name="merged_company",
            old_value=json.dumps({"company_id": d.company_id, "company_name": d.company_name, "primary_domain": d.primary_domain}),
            new_value=str(survivor.company_id),
            confidence=100,
            evidence=json.dumps({"reason": "canonical_company_dedup", "source": source}),
            source="CompanyCanonicalService",
        ))

    # Cascade previously merged companies pointing to a duplicate to point directly to final survivor
    merged_targets = db.info.get("_merged_targets_set")
    if merged_targets is None or any(did in merged_targets for did in dup_ids):
        db.query(Company).filter(Company.merged_into_id.in_(dup_ids)).update(
            {Company.merged_into_id: survivor.company_id, Company.canonical_id: survivor.company_id},
            synchronize_session=False,
        )
    if not defer_flush:
        db.flush()
    return summary


def learn_company_email_pattern(
    db: Session,
    company_id: int,
    extra_pairs: Optional[Iterable[Tuple[str, str]]] = None,
) -> Optional[str]:
    """Learn and persist dominant corporate email pattern for a company from verified/valid colleagues."""
    company = db.query(Company).filter(Company.company_id == company_id).first()
    if not company:
        return None
    dom = clean_domain_value(company.primary_domain) or clean_domain_value(company.website)
    if not dom:
        return None

    rows = (
        db.query(Recruiter.recruiter_name, Recruiter.email, Recruiter.email_status)
        .filter(
            Recruiter.company_id == company_id,
            Recruiter.merged_into_id.is_(None),
            Recruiter.is_active == True,  # noqa: E712
            Recruiter.email.isnot(None),
        )
        .all()
    )
    pairs: List[Tuple[str, str]] = []
    for name, email, status in rows:
        st = (status or "").lower()
        if st in {"invalid", "suspicious", "domain_mismatch"}:
            continue
        if name and email and "@" in email and email.lower().endswith(f"@{dom}"):
            pairs.append((name, email))
    if extra_pairs:
        pairs.extend(extra_pairs)

    pattern = detect_pattern_from_pairs(pairs, domain=dom)
    if not pattern:
        return company.email_pattern

    company.email_pattern = pattern
    db.add(company)

    existing_pat = (
        db.query(CompanyEmailPattern)
        .filter(
            CompanyEmailPattern.company_id == company_id,
            sqlfunc.lower(CompanyEmailPattern.domain) == dom.lower(),
            CompanyEmailPattern.pattern == pattern,
        )
        .first()
    )
    if existing_pat:
        existing_pat.verified_example_count = max(existing_pat.verified_example_count or 0, len(pairs))
        existing_pat.confidence_score = min(99, 70 + len(pairs) * 5)
        existing_pat.last_verified_at = datetime.now(timezone.utc)
        existing_pat.active = True
        db.add(existing_pat)
    else:
        db.add(CompanyEmailPattern(
            company_id=company_id,
            domain=dom,
            pattern=pattern,
            verified_example_count=len(pairs),
            confidence_score=min(99, 70 + len(pairs) * 5),
            active=True,
            last_verified_at=datetime.now(timezone.utc),
        ))
    db.flush()
    return pattern
