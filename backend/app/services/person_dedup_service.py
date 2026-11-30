"""Person deduplication, completeness scoring, name inference, and survivorship merge engine."""
from __future__ import annotations

import json
import logging
import re
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple

from sqlalchemy import inspect as sa_inspect, text
from sqlalchemy.orm import Session

from ..models.models import Company, Recruiter, RecruiterDuplicateReview, RepairLog
from ..utils.company_identity import (
    infer_last_name_from_email,
    person_name_parts,
    person_name_similarity,
)

logger = logging.getLogger("talentops.person_dedup")

AUTO_MERGE_THRESHOLD = 0.90
REVIEW_QUEUE_THRESHOLD = 0.65

GENERIC_TITLES = {
    "", "recruiter", "talent", "staffing", "general talent acquisition",
    "talent & people operations", "staffing professional", "not available",
}

_NON_PERSON_NAME_TOKENS = {
    "specialist", "recruiter", "recruiting", "recruitment", "manager", "coordinator",
    "director", "executive", "associate", "consultant", "advisor", "talent",
    "acquisition", "staffing", "unknown", "confidential", "candidate", "teams",
    "admin", "administration", "support", "hiring", "human", "resources",
    "representative", "agent", "lead", "partner", "team", "desk", "info", "jobs",
}


def _is_placeholder_person_name(name: Optional[str]) -> bool:
    """Return True if a scraped 'name' is actually a role/job/placeholder label rather than a human name."""
    raw = str(name or "").strip()
    if not raw or any(ch.isdigit() for ch in raw):
        return True
    tokens = re.findall(r"[a-z]+", raw.lower())
    if not tokens:
        return True
    return any(t in _NON_PERSON_NAME_TOKENS for t in tokens) and len(tokens) <= 4


def normalize_phone_digits(phone: Any) -> str:
    if not phone:
        return ""
    digits = re.sub(r"\D+", "", str(phone))
    if len(digits) == 11 and digits.startswith("1"):
        digits = digits[1:]
    if len(digits) == 10 and not digits.startswith(("800", "888", "877", "866", "855")):
        return digits
    return ""


def _record_emails(rec: Any) -> List[str]:
    vals: List[str] = []
    seen = set()
    getter = rec.get if isinstance(rec, dict) else lambda k: getattr(rec, k, None)
    for k in ("email", "email2", "email3", "email4"):
        v = str(getter(k) or "").strip().lower()
        if v and "@" in v and not v.endswith(("@noemail.talentops", "@unknown.com", "@missing.local")) and v not in seen:
            seen.add(v)
            vals.append(v)
    alt = getter("alternate_emails")
    if isinstance(alt, str) and alt.strip():
        for part in re.split(r"[,\n;|\"\[\]]+", alt):
            v = part.strip().lower()
            if v and "@" in v and not v.endswith(("@noemail.talentops", "@unknown.com", "@missing.local")) and v not in seen:
                seen.add(v)
                vals.append(v)
    return vals


def _record_phones(rec: Any) -> List[Tuple[str, str]]:
    """Return list of (raw_formatted, digits10) unique phones."""
    out: List[Tuple[str, str]] = []
    seen = set()
    getter = rec.get if isinstance(rec, dict) else lambda k: getattr(rec, k, None)
    for k in ("phone", "phone2", "phone3", "phone4"):
        raw = str(getter(k) or "").strip()
        d = normalize_phone_digits(raw)
        if d and d not in seen:
            seen.add(d)
            out.append((raw, d))
    alt = getter("alternate_phones")
    if isinstance(alt, str) and alt.strip():
        for part in re.split(r"[,\n;|\"\[\]]+", alt):
            raw = part.strip()
            d = normalize_phone_digits(raw)
            if d and d not in seen:
                seen.add(d)
                out.append((raw, d))
    return out


def compute_completeness_score(rec: Any) -> int:
    """Unified 0-100 completeness score across DB, Parquet, API, and Backfill."""
    getter = rec.get if isinstance(rec, dict) else lambda k: getattr(rec, k, None)
    score = 0
    name = str(getter("recruiter_name") or "").strip()
    parts = person_name_parts(name)
    if parts["first"] and parts["last"]:
        score += 20
    elif parts["first"]:
        score += 10

    email = str(getter("email") or "").strip().lower()
    email_status = str(getter("email_status") or "").strip().lower()
    if email and "@" in email and not email.endswith(("@noemail.talentops", "@unknown.com", "@missing.local")):
        if email_status in {"verified", "smtp_verified", "mx_verified", "pattern_verified", "catchall_verified"}:
            score += 25
        elif email_status in {"invalid", "suspicious", "domain_mismatch"}:
            score += 5
        else:
            score += 15

    if normalize_phone_digits(getter("phone")) or _record_phones(rec):
        score += 15

    if getter("company_id"):
        score += 15

    title = str(getter("title") or "").strip()
    if title and title.lower() != "not available":
        score += 10

    if getter("state") or getter("location"):
        score += 10

    if getter("linkedin"):
        score += 5

    return min(100, score)


def score_duplicate_pair(a: Any, b: Any, *, assume_same_company: bool = False) -> Tuple[float, List[str]]:
    """Score similarity between two recruiter records sharing company_id or strong identifier.

    Returns (score in 0..1, list of reasons).
    """
    getter_a = a.get if isinstance(a, dict) else lambda k: getattr(a, k, None)
    getter_b = b.get if isinstance(b, dict) else lambda k: getattr(b, k, None)

    reasons: List[str] = []
    score = 0.0

    emails_a = set(_record_emails(a))
    emails_b = set(_record_emails(b))
    if emails_a & emails_b:
        return 1.0, ["same_email"]

    phones_a = {d for _, d in _record_phones(a)}
    phones_b = {d for _, d in _record_phones(b)}
    if phones_a & phones_b:
        return 0.96, ["same_phone"]

    cid_a = getter_a("company_id")
    cid_b = getter_b("company_id")
    same_company = assume_same_company or (cid_a is not None and cid_b is not None and str(cid_a) == str(cid_b))
    if not same_company:
        # Candidate duplicate definition requires shared company unless exact email/phone matched above
        return 0.0, []

    name_a = str(getter_a("recruiter_name") or "").strip()
    name_b = str(getter_b("recruiter_name") or "").strip()
    if _is_placeholder_person_name(name_a) or _is_placeholder_person_name(name_b):
        # Role placeholders (e.g. "Teams Specialist", "Recruiter") only merge via same_email/same_phone above
        return 0.0, []
    pa = person_name_parts(name_a)
    pb = person_name_parts(name_b)

    if not pa["first"] or not pb["first"]:
        return 0.0, []

    if pa["full"] == pb["full"] and pa["last"]:
        return 0.94, ["same_company", "exact_full_name"]

    # Check incomplete name (e.g., "Thomas" + talden@fulfillteam.com vs "Thomas Alden")
    all_e_a = sorted(emails_a)
    all_e_b = sorted(emails_b)
    if pa["first"] == pb["first"]:
        if not pa["last"] and pb["last"] and all_e_a:
            inferred, inf_reason = infer_last_name_from_email(pa["first"], all_e_a[0], [pb["last"]])
            if inferred and inferred.lower() == pb["last"]:
                return 0.92, ["same_company", "first_name_match", f"email_local_surname_match:{inf_reason}"]
        if not pb["last"] and pa["last"] and all_e_b:
            inferred, inf_reason = infer_last_name_from_email(pb["first"], all_e_b[0], [pa["last"]])
            if inferred and inferred.lower() == pa["last"]:
                return 0.92, ["same_company", "first_name_match", f"email_local_surname_match:{inf_reason}"]

    # Same last name + first name prefix / initial match + matching email local-part
    if pa["last"] and pb["last"] and pa["last"] == pb["last"]:
        first_prefix = (pa["first"].startswith(pb["first"][0]) or pb["first"].startswith(pa["first"][0]))
        if pa["first"] == pb["first"]:
            score = max(score, 0.88)
            reasons.extend(["same_company", "same_first_and_last_name"])
        elif first_prefix and (len(pa["first"]) == 1 or len(pb["first"]) == 1 or pa["first"][:3] == pb["first"][:3]):
            local_match = any(
                e.split("@", 1)[0].startswith(pa["first"][0]) and pa["last"] in e.split("@", 1)[0]
                for e in (emails_a | emails_b)
            )
            score = 0.85 if local_match else 0.72
            reasons.extend(["same_company", "same_last_name", "first_initial_or_prefix"])
            if local_match:
                reasons.append("email_local_corroboration")
        return score, reasons

    # Single-name / partial name with high fuzzy similarity within same company
    nsim = person_name_similarity(name_a, name_b)
    if nsim >= 0.86:
        return round(nsim * 0.85, 3), ["same_company", f"fuzzy_name:{nsim:.2f}"]

    if pa["first"] == pb["first"] and (not pa["last"] or not pb["last"]):
        # Same first name only at the same company without email local-part match -> medium confidence review
        return 0.74, ["same_company", "same_first_name_missing_last"]

    return 0.0, []


def _survivorship_rank(rec: Any) -> Tuple[int, int, int, int, int, int]:
    getter = rec.get if isinstance(rec, dict) else lambda k: getattr(rec, k, None)
    st = str(getter("email_status") or "").lower()
    is_ver = 1 if st == "verified" else 0
    is_not_bad = 1 if st not in {"invalid", "suspicious", "domain_mismatch"} else 0
    has_phone = 1 if normalize_phone_digits(getter("phone")) else 0
    parts = person_name_parts(getter("recruiter_name") or "")
    full_name = 1 if (parts["first"] and parts["last"]) else 0
    comp = compute_completeness_score(rec)
    rid = int(getter("recruiter_id") or 0)
    # Prefer verified email, non-bad email, non-empty phone, full name, higher completeness, larger recent live PG ID or smaller? Tie-break deterministic.
    return (is_ver, is_not_bad, has_phone, full_name, comp, rid)


def _pick_best_title(records: List[Any]) -> Tuple[Optional[str], Optional[str]]:
    candidates: List[Tuple[int, float, str, str]] = []
    for rec in records:
        getter = rec.get if isinstance(rec, dict) else lambda k: getattr(rec, k, None)
        title = str(getter("title") or "").strip()
        if not title or title.lower() in GENERIC_TITLES:
            continue
        is_specific = 1 if title.lower() not in GENERIC_TITLES else 0
        upd = getter("updated_at")
        ts = upd.timestamp() if isinstance(upd, datetime) else 0.0
        src = str(getter("title_source") or getter("data_source") or "merged")
        candidates.append((is_specific, ts, title, src))
    if not candidates:
        for rec in records:
            getter = rec.get if isinstance(rec, dict) else lambda k: getattr(rec, k, None)
            t = str(getter("title") or getter("specialization") or "").strip()
            if t:
                return t[:150], str(getter("title_source") or getter("data_source") or "merged")[:100]
        return None, None
    candidates.sort(key=lambda x: (x[0], x[1]), reverse=True)
    return candidates[0][2][:150], candidates[0][3][:100]


def merge_pg_recruiters(
    db: Session,
    primary: Recruiter,
    secondaries: List[Recruiter],
    match_reasons: List[str],
    source: str = "person_dedup_service",
    dry_run: bool = False,
) -> Dict[str, Any]:
    """Merge duplicate PG Recruiter rows into `primary`, preserving all emails/phones and merged_from audit trail."""
    sec_ids = [s.recruiter_id for s in secondaries if s.recruiter_id != primary.recruiter_id]
    if not sec_ids:
        return {"primary_id": primary.recruiter_id, "merged_ids": []}

    all_recs = [primary] + [s for s in secondaries if s.recruiter_id != primary.recruiter_id]
    result = {
        "primary_id": primary.recruiter_id,
        "primary_name": primary.recruiter_name,
        "merged_ids": sec_ids,
        "reasons": match_reasons,
    }
    if dry_run:
        return result

    # Survivorship email selection (verified corporate > unverified valid > existing)
    email_ranked: List[Tuple[int, str]] = []
    seen_e = set()
    for rec in all_recs:
        st = str(rec.email_status or "").lower()
        rank = 3 if st == "verified" else (2 if st in {"unverified", "unknown"} else 1)
        for e in _record_emails(rec):
            if e not in seen_e:
                seen_e.add(e)
                r_score = rank if e == (rec.email or "").strip().lower() else max(1, rank - 1)
                email_ranked.append((r_score, e))
    email_ranked.sort(key=lambda x: x[0], reverse=True)
    emails_sorted = [e for _, e in email_ranked]

    phones_list: List[str] = []
    seen_p = set()
    for rec in all_recs:
        for raw_p, d10 in _record_phones(rec):
            if d10 not in seen_p:
                seen_p.add(d10)
                phones_list.append(raw_p)

    # Prefer fuller full name (first + last)
    best_name_rec = max(all_recs, key=lambda r: (1 if person_name_parts(r.recruiter_name)["last"] else 0, len(r.recruiter_name or "")))
    if best_name_rec.recruiter_name and len(best_name_rec.recruiter_name.strip()) > len((primary.recruiter_name or "").strip()):
        primary.recruiter_name = best_name_rec.recruiter_name[:150]
        primary.normalized_recruiter_name = primary.recruiter_name.lower()

    best_title, best_title_src = _pick_best_title(all_recs)
    if best_title:
        primary.title = best_title
        primary.title_source = best_title_src

    defer_flush = bool(db.info.get("_batch_defer_flush"))
    if emails_sorted:
        # Temporarily clear email on secondaries before assigning primary slots (avoid UNIQUE constraint collision on recruiters.email)
        need_email_flush = False
        for s in secondaries:
            if s.recruiter_id != primary.recruiter_id:
                s.raw_email_value = s.raw_email_value or s.email
                if s.email:
                    s.email = None
                    need_email_flush = True
                db.add(s)
        if need_email_flush and (not defer_flush or emails_sorted[0] != (primary.email or "").strip().lower()):
            db.flush()

        primary.email = emails_sorted[0][:150]
        primary.email2 = emails_sorted[1][:150] if len(emails_sorted) > 1 else None
        primary.email3 = emails_sorted[2][:150] if len(emails_sorted) > 2 else None
        primary.email4 = emails_sorted[3][:150] if len(emails_sorted) > 3 else None
        primary.alternate_emails = json.dumps(emails_sorted[4:]) if len(emails_sorted) > 4 else None

    if phones_list:
        primary.phone = phones_list[0][:100]
        primary.phone2 = phones_list[1][:100] if len(phones_list) > 1 else None
        primary.phone3 = phones_list[2][:100] if len(phones_list) > 2 else None
        primary.phone4 = phones_list[3][:100] if len(phones_list) > 3 else None
        primary.alternate_phones = json.dumps(phones_list[4:]) if len(phones_list) > 4 else None

    for field in ("linkedin", "location", "state", "normalized_city", "company_id", "company_name_raw", "specialization"):
        if not getattr(primary, field, None):
            for s in secondaries:
                val = getattr(s, field, None)
                if val:
                    setattr(primary, field, val)
                    break

    # Build merged_from audit trail
    existing_merged = []
    if primary.merged_from:
        try:
            parsed = json.loads(primary.merged_from)
            if isinstance(parsed, list):
                existing_merged = parsed
        except Exception:
            pass

    now_iso = datetime.now(timezone.utc).isoformat()
    for s in secondaries:
        if s.recruiter_id == primary.recruiter_id:
            continue
        existing_merged.append({
            "recruiter_id": s.recruiter_id,
            "recruiter_name": s.recruiter_name,
            "email": s.raw_email_value or s.email,
            "phone": s.phone,
            "title": s.title,
            "company_id": s.company_id,
            "merged_at": now_iso,
            "match_reasons": match_reasons,
            "source": source,
        })
        s.merged_into_id = primary.recruiter_id
        s.is_active = False
        db.add(s)
        db.add(RepairLog(
            entity_type="Recruiter",
            entity_id=primary.recruiter_id,
            field_name="merged_recruiter",
            old_value=json.dumps({"recruiter_id": s.recruiter_id, "recruiter_name": s.recruiter_name, "email": s.raw_email_value or s.email, "title": s.title}),
            new_value=str(primary.recruiter_id),
            confidence=95,
            evidence=json.dumps({"reasons": match_reasons, "source": source}),
            source="PersonDedupService",
        ))

    primary.merged_from = json.dumps(existing_merged)
    primary.completeness_score = compute_completeness_score(primary)
    db.add(primary)

    # Re-point FKs cleanly on the session's active connection (cached per-session table list & FK IDs avoids catalog WAN chatter)
    existing_tables = db.info.get("_existing_tables")
    if existing_tables is None:
        existing_tables = set(sa_inspect(db.connection()).get_table_names())
        db.info["_existing_tables"] = existing_tables
    fk_cache = db.info.get("_recruiter_fk_ids")
    if "campaign_recruiters" in existing_tables and (fk_cache is None or any(sid in fk_cache.get(("campaign_recruiters", "recruiter_id"), ()) for sid in sec_ids)):
        primary_campaigns = {
            r[0] for r in db.execute(text("SELECT campaign_id FROM campaign_recruiters WHERE recruiter_id = :pid"), {"pid": primary.recruiter_id}).fetchall()
        }
        sec_rows = db.execute(
            text(f"SELECT campaign_recruiter_id, campaign_id FROM campaign_recruiters WHERE recruiter_id IN ({','.join(str(int(i)) for i in sec_ids)})")
        ).fetchall()
        for cr_id, camp_id in sec_rows:
            if camp_id in primary_campaigns:
                db.execute(text("DELETE FROM campaign_recruiters WHERE campaign_recruiter_id = :id"), {"id": cr_id})
            else:
                db.execute(text("UPDATE campaign_recruiters SET recruiter_id = :pid WHERE campaign_recruiter_id = :id"), {"pid": primary.recruiter_id, "id": cr_id})
                primary_campaigns.add(camp_id)

    for tbl, col in (
        ("candidates", "recruiter_id"),
        ("enrichment_audit", "recruiter_id"),
        ("recruiter_emails", "recruiter_id"),
        ("recruiter_locations", "recruiter_id"),
        ("recruiter_phones", "recruiter_id"),
        ("submissions", "recruiter_id"),
        ("sentinel_audit_logs", "recruiter_id"),
        ("extension_discovery_events", "recruiter_id"),
        ("resolved_persons", "recruiter_id"),
        ("knowledge_entities", "linked_recruiter_id"),
        ("outlook_feedback_logs", "recruiter_id"),
    ):
        if tbl not in existing_tables:
            continue
        if fk_cache is not None and not any(sid in fk_cache.get((tbl, col), ()) for sid in sec_ids):
            continue
        db.execute(
            text(f"UPDATE {tbl} SET {col} = :pid WHERE {col} IN ({','.join(str(int(i)) for i in sec_ids)})"),
            {"pid": primary.recruiter_id},
        )

    if not defer_flush:
        db.flush()
    return result


def queue_duplicate_review(
    db: Session,
    primary_recruiter_id: int,
    duplicate_record: Any,
    match_score: float,
    reasons: List[str],
    company_id: Optional[int] = None,
) -> Optional[RecruiterDuplicateReview]:
    """Enqueue medium-confidence duplicate pair for manual side-by-side review."""
    getter = duplicate_record.get if isinstance(duplicate_record, dict) else lambda k: getattr(duplicate_record, k, None)
    dup_id = getter("recruiter_id")

    pending_cache = db.info.get("_pending_dup_review_pairs")
    if pending_cache is not None:
        pair_key = (primary_recruiter_id, dup_id)
        if pair_key in pending_cache:
            return None
        pending_cache.add(pair_key)
    else:
        existing = (
            db.query(RecruiterDuplicateReview)
            .filter(
                RecruiterDuplicateReview.primary_recruiter_id == primary_recruiter_id,
                RecruiterDuplicateReview.duplicate_recruiter_id == dup_id,
                RecruiterDuplicateReview.status == "PENDING",
            )
            .first()
        )
        if existing:
            return existing

    snapshot = {
        "recruiter_id": dup_id,
        "recruiter_name": getter("recruiter_name"),
        "email": getter("email"),
        "phone": getter("phone"),
        "title": getter("title"),
        "company_id": getter("company_id"),
        "location": getter("location"),
        "state": getter("state"),
        "email_status": getter("email_status"),
        "completeness_score": getter("completeness_score"),
        "data_source": getter("data_source"),
    }
    rev = RecruiterDuplicateReview(
        primary_recruiter_id=primary_recruiter_id,
        duplicate_recruiter_id=dup_id,
        duplicate_snapshot_json=json.dumps(snapshot, default=str),
        company_id=company_id or (int(getter("company_id")) if str(getter("company_id") or "").isdigit() else None),
        match_score=round(float(match_score), 3),
        match_reasons_json=json.dumps(reasons),
        status="PENDING",
    )
    db.add(rev)
    if not db.info.get("_batch_defer_flush"):
        db.flush()
    return rev


def find_and_dedup_company_recruiters(
    db: Session,
    company_id: int,
    dry_run: bool = False,
    preloaded_recs: Optional[List[Recruiter]] = None,
) -> Dict[str, Any]:
    """Run deduplication & unambiguous last-name inference across all active PG recruiters in a company."""
    if preloaded_recs is not None:
        recs = sorted(preloaded_recs, key=lambda r: r.recruiter_id or 0)
    else:
        recs = (
            db.query(Recruiter)
            .filter(
                Recruiter.company_id == company_id,
                Recruiter.merged_into_id.is_(None),
                Recruiter.is_active == True,  # noqa: E712
            )
            .order_by(Recruiter.recruiter_id.asc())
            .all()
        )
    if not recs:
        return {"merges": [], "queued_reviews": [], "inferred_names": []}

    # Collect known verified surnames at this company for unambiguous local-part inference
    peer_surnames = {
        person_name_parts(r.recruiter_name)["last"].capitalize()
        for r in recs
        if person_name_parts(r.recruiter_name)["last"]
    }
    inferred_names = []
    for r in recs:
        parts = person_name_parts(r.recruiter_name)
        if parts["first"] and not parts["last"] and r.email:
            inferred_last, reason = infer_last_name_from_email(parts["first"], r.email, peer_surnames)
            if inferred_last:
                new_full = f"{parts['first'].capitalize()} {inferred_last}"
                inferred_names.append({"recruiter_id": r.recruiter_id, "old_name": r.recruiter_name, "new_name": new_full, "reason": reason})
                if not dry_run:
                    r.recruiter_name = new_full[:150]
                    r.normalized_recruiter_name = new_full.lower()[:150]
                    r.name_inferred = True
                    db.add(r)

    merges = []
    queued = []
    absorbed_ids = set()

    # Build hash buckets for O(N) candidate pair generation on large staffing agencies
    def _candidate_keys(rec_obj, index_mode: bool = False) -> List[str]:
        keys: List[str] = []
        for em in _record_emails(rec_obj):
            keys.append(f"em:{em}")
        for _, d10 in _record_phones(rec_obj):
            keys.append(f"ph:{d10}")
        li = str(rec_obj.get("linkedin") if isinstance(rec_obj, dict) else getattr(rec_obj, "linkedin", "") or "").strip().lower().rstrip("/")
        if "linkedin.com/in/" in li:
            keys.append(f"li:{li.split('linkedin.com/in/', 1)[-1].split('?', 1)[0]}")
        nm = rec_obj.get("recruiter_name") if isinstance(rec_obj, dict) else getattr(rec_obj, "recruiter_name", None)
        p = person_name_parts(nm)
        if p["last"] and len(p["last"]) >= 2:
            keys.append(f"ln:{p['last'][:3]}")
            if index_mode and p["first"] and len(p["first"]) >= 2:
                keys.append(f"fn_exact:{p['first']}")
        elif p["first"] and len(p["first"]) >= 2:
            keys.append(f"fn_exact:{p['first']}")
        return keys

    if len(recs) > 40:
        buckets: Dict[str, List[int]] = defaultdict(list)
        for idx, rec_item in enumerate(recs):
            for k in _candidate_keys(rec_item, index_mode=True):
                buckets[k].append(idx)
    else:
        buckets = {}

    for i in range(len(recs)):
        ra = recs[i]
        if ra.recruiter_id in absorbed_ids:
            continue
        group = [ra]
        group_reasons: List[str] = []
        if len(recs) > 40:
            cand_indices = sorted({
                j for k in _candidate_keys(ra, index_mode=(not person_name_parts(ra.recruiter_name)["last"])) for j in buckets.get(k, ()) if j > i
            })[:60]
        else:
            cand_indices = range(i + 1, len(recs))

        for j in cand_indices:
            rb = recs[j]
            if rb.recruiter_id in absorbed_ids:
                continue
            sc, reasons = score_duplicate_pair(ra, rb, assume_same_company=True)
            if sc >= AUTO_MERGE_THRESHOLD:
                group.append(rb)
                group_reasons.extend(reasons)
                absorbed_ids.add(rb.recruiter_id)
            elif sc >= REVIEW_QUEUE_THRESHOLD:
                queued.append({"primary_id": ra.recruiter_id, "duplicate_id": rb.recruiter_id, "score": sc, "reasons": reasons})
                if not dry_run:
                    queue_duplicate_review(db, ra.recruiter_id, rb, sc, reasons, company_id=company_id)

        if len(group) > 1:
            primary = max(group, key=_survivorship_rank)
            secondaries = [r for r in group if r.recruiter_id != primary.recruiter_id]
            res = merge_pg_recruiters(db, primary, secondaries, sorted(set(group_reasons)), dry_run=dry_run)
            merges.append(res)

    return {"merges": merges, "queued_reviews": queued, "inferred_names": inferred_names}


def absorb_dict_duplicate_into_pg(
    db: Session,
    primary: Recruiter,
    dup_dict: Dict[str, Any],
    match_reasons: List[str],
    source: str = "cross_store_dedup",
    dry_run: bool = False,
) -> Dict[str, Any]:
    """Absorb a Parquet-only (dict) duplicate recruiter record into an existing PostgreSQL Recruiter."""
    dup_id = dup_dict.get("recruiter_id")
    res = {
        "primary_id": primary.recruiter_id,
        "primary_name": primary.recruiter_name,
        "absorbed_parquet_id": dup_id,
        "absorbed_name": dup_dict.get("recruiter_name"),
        "absorbed_email": dup_dict.get("email"),
        "reasons": match_reasons,
    }
    if dry_run:
        return res

    # Merge emails non-destructively (verified corporate email stays primary)
    existing_emails = _record_emails(primary)
    incoming_emails = _record_emails(dup_dict)
    merged_emails = list(existing_emails)
    for em in incoming_emails:
        if em not in merged_emails:
            merged_emails.append(em)

    if merged_emails:
        # Never overwrite primary.email with an address held by another row unless primary.email is empty and collision-free
        if not primary.email:
            cand_email = merged_emails[0][:150]
            known_emails = db.info.get("_known_pg_emails")
            if known_emails is not None:
                has_collision = cand_email.lower() in known_emails
            else:
                has_collision = bool(
                    db.query(Recruiter.recruiter_id)
                    .filter(sqlfunc.lower(Recruiter.email) == cand_email.lower(), Recruiter.recruiter_id != primary.recruiter_id)
                    .first()
                )
            if not has_collision:
                primary.email = cand_email
                if known_emails is not None:
                    known_emails.add(cand_email.lower())
                rem_emails = merged_emails[1:]
            else:
                rem_emails = merged_emails
        else:
            rem_emails = [e for e in merged_emails if e.lower() != primary.email.strip().lower()]
        primary.email2 = rem_emails[0][:150] if len(rem_emails) > 0 else None
        primary.email3 = rem_emails[1][:150] if len(rem_emails) > 1 else None
        primary.email4 = rem_emails[2][:150] if len(rem_emails) > 2 else None
        primary.alternate_emails = json.dumps(rem_emails[3:]) if len(rem_emails) > 3 else None

    # Merge phones non-destructively
    existing_phones = _record_phones(primary)
    seen_p = {d for _, d in existing_phones}
    phones_list = [raw for raw, _ in existing_phones]
    for raw_p, d10 in _record_phones(dup_dict):
        if d10 not in seen_p:
            seen_p.add(d10)
            phones_list.append(raw_p)
    if phones_list:
        primary.phone = phones_list[0][:100]
        primary.phone2 = phones_list[1][:100] if len(phones_list) > 1 else None
        primary.phone3 = phones_list[2][:100] if len(phones_list) > 2 else None
        primary.phone4 = phones_list[3][:100] if len(phones_list) > 3 else None
        primary.alternate_phones = json.dumps(phones_list[4:]) if len(phones_list) > 4 else None

    # Fuller name & more specific title survivorship
    dup_name = str(dup_dict.get("recruiter_name") or "").strip()
    if dup_name and len(person_name_parts(dup_name)["last"]) > 0 and not person_name_parts(primary.recruiter_name)["last"]:
        primary.recruiter_name = dup_name[:150]
        primary.normalized_recruiter_name = dup_name.lower()[:150]

    best_title, best_src = _pick_best_title([primary, dup_dict])
    if best_title:
        primary.title = best_title
        primary.title_source = best_src

    for field in ("linkedin", "location", "state", "normalized_city", "company_name_raw"):
        if not getattr(primary, field, None) and dup_dict.get(field):
            setattr(primary, field, str(dup_dict[field])[:255])

    existing_merged = []
    if primary.merged_from:
        try:
            parsed = json.loads(primary.merged_from)
            if isinstance(parsed, list):
                existing_merged = parsed
        except Exception:
            pass
    if not any(m.get("recruiter_id") == dup_id for m in existing_merged if isinstance(m, dict)):
        existing_merged.append({
            "recruiter_id": dup_id,
            "recruiter_name": dup_dict.get("recruiter_name"),
            "email": dup_dict.get("email"),
            "phone": dup_dict.get("phone"),
            "title": dup_dict.get("title"),
            "company_id": dup_dict.get("company_id"),
            "merged_at": datetime.now(timezone.utc).isoformat(),
            "match_reasons": match_reasons,
            "source": source,
        })
        primary.merged_from = json.dumps(existing_merged)

    primary.completeness_score = compute_completeness_score(primary)
    db.add(primary)
    db.add(RepairLog(
        entity_type="Recruiter",
        entity_id=primary.recruiter_id,
        field_name="merged_recruiter_parquet",
        old_value=json.dumps({"recruiter_id": dup_id, "recruiter_name": dup_dict.get("recruiter_name"), "email": dup_dict.get("email")}),
        new_value=str(primary.recruiter_id),
        confidence=95,
        evidence=json.dumps({"reasons": match_reasons, "source": source}),
        source="PersonDedupService",
    ))
    if not db.info.get("_batch_defer_flush"):
        db.flush()
    return res


def absorb_dict_duplicate_into_dict(
    primary: Dict[str, Any],
    dup: Dict[str, Any],
    match_reasons: List[str],
    source: str = "parquet_dedup",
) -> Dict[str, Any]:
    """Merge a duplicate Parquet record dict into the surviving Parquet record dict cleanly."""
    merged_emails = list(_record_emails(primary))
    for em in _record_emails(dup):
        if em not in merged_emails:
            merged_emails.append(em)
    if merged_emails:
        primary["email"] = merged_emails[0]
        primary["email2"] = merged_emails[1] if len(merged_emails) > 1 else None
        primary["email3"] = merged_emails[2] if len(merged_emails) > 2 else None
        primary["email4"] = merged_emails[3] if len(merged_emails) > 3 else None
        primary["alternate_emails"] = json.dumps(merged_emails[4:]) if len(merged_emails) > 4 else None

    seen_p = set()
    phones_list = []
    for rec in (primary, dup):
        for raw_p, d10 in _record_phones(rec):
            if d10 not in seen_p:
                seen_p.add(d10)
                phones_list.append(raw_p)
    if phones_list:
        primary["phone"] = phones_list[0]
        primary["phone2"] = phones_list[1] if len(phones_list) > 1 else None
        primary["phone3"] = phones_list[2] if len(phones_list) > 2 else None
        primary["phone4"] = phones_list[3] if len(phones_list) > 3 else None
        primary["alternate_phones"] = json.dumps(phones_list[4:]) if len(phones_list) > 4 else None

    if not person_name_parts(primary.get("recruiter_name"))["last"] and person_name_parts(dup.get("recruiter_name"))["last"]:
        primary["recruiter_name"] = dup.get("recruiter_name")
        primary["normalized_recruiter_name"] = str(primary["recruiter_name"]).lower()

    best_title, _ = _pick_best_title([primary, dup])
    if best_title:
        primary["title"] = best_title

    for field in ("linkedin", "location", "state", "normalized_city", "company_id", "canonical_company_id"):
        if not primary.get(field) and dup.get(field):
            primary[field] = dup[field]

    existing_merged = []
    if primary.get("merged_from"):
        try:
            parsed = json.loads(primary["merged_from"])
            if isinstance(parsed, list):
                existing_merged = parsed
        except Exception:
            pass
    existing_merged.append({
        "recruiter_id": dup.get("recruiter_id"),
        "recruiter_name": dup.get("recruiter_name"),
        "email": dup.get("email"),
        "phone": dup.get("phone"),
        "merged_at": datetime.now(timezone.utc).isoformat(),
        "match_reasons": match_reasons,
        "source": source,
    })
    primary["merged_from"] = json.dumps(existing_merged)
    primary["completeness_score"] = compute_completeness_score(primary)
    return primary
