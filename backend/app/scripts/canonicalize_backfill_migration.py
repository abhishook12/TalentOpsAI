"""
Idempotent canonicalization, person deduplication, and email validation backfill migration.

Runs against BOTH PostgreSQL master tables (`companies`, `company_aliases`, `recruiters`,
`recruiter_duplicate_reviews`) AND the hybrid analytical store (`recruiters_full.parquet`).

Usage:
  python -m app.scripts.canonicalize_backfill_migration --dry-run
  python -m app.scripts.canonicalize_backfill_migration --apply
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
import logging
import os
from pathlib import Path
import re
import shutil
import sys
import time
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

import duckdb
import pyarrow as pa
import pyarrow.parquet as pq
from sqlalchemy import func as sqlfunc, inspect as sa_inspect, text as sa_text

BACKEND_ROOT = Path(__file__).resolve().parents[2]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.database import SessionLocal, engine
from app.models.data_quality_models import CompanyAlias
from app.models.models import Company, CompanyEmailPattern, Recruiter, RecruiterDuplicateReview
from app.services.company_canonical_service import (
    _domain_polluted_by_legal_suffix,
    merge_company_group,
    pick_surviving_company,
)
from app.services.email_validation_service import EmailValidationReport, validate_recruiter_email
from app.services.person_dedup_service import (
    absorb_dict_duplicate_into_dict,
    absorb_dict_duplicate_into_pg,
    compute_completeness_score,
    find_and_dedup_company_recruiters,
    queue_duplicate_review,
    score_duplicate_pair,
)
from app.services.schema_sync import ensure_canonical_indexes, ensure_canonical_schema
from app.utils.company_identity import (
    SUBDOMAIN_NOISE_PREFIXES,
    clean_domain_value,
    company_key,
    company_similarity,
    company_stem,
    detect_pattern_from_pairs,
    extract_email_domain,
    infer_last_name_from_email,
        is_free_or_placeholder_domain,
    is_plausible_domain_tld,
    is_suspicious_domain_syntax,
    person_name_parts,
    registered_domain_apex,
    strip_subdomain_noise,
    trigram_similarity,
)

logger = logging.getLogger("canonicalize_backfill")

DEFAULT_PARQUET_PATH = BACKEND_ROOT / "data" / "recruiters_full.parquet"
BACKUP_DIR = BACKEND_ROOT / "data" / "backups"

_PLATFORM_NOISE_COMPANIES = {
    "linkedin", "indeed", "glassdoor", "google", "facebook", "twitter", "x",
    "unknown", "unknown company", "none", "null", "n/a", "na", "self-employed", "freelance",
}
_FREE_OR_SUBDOMAIN_NOISE = _PLATFORM_NOISE_COMPANIES | SUBDOMAIN_NOISE_PREFIXES | {"yahoo", "gmail", "hotmail", "outlook", "icloud", "protonmail", "aol"}


def _build_mx_resolver(
    domains: Iterable[str],
    max_workers: int = 120,
) -> Callable[[str], Optional[Tuple[bool, bool, bool]]]:
    """Pre-resolve unique non-free domains (with 12h disk cache) and return `(domain_exists, has_mx, is_parked)`."""
    cache: Dict[str, Optional[Tuple[bool, bool, bool]]] = {}
    unique_all = sorted({
        d.strip().lower()
        for d in domains
        if d and "." in d and not is_free_or_placeholder_domain(d) and not is_suspicious_domain_syntax(d) and is_plausible_domain_tld(d)
    })
    if not unique_all:
        return lambda _dom: None

    mx_cache_file = BACKUP_DIR / ".mx_probe_cache.json"
    now_ts = time.time()
    if mx_cache_file.exists():
        try:
            payload = json.loads(mx_cache_file.read_text(encoding="utf-8"))
            if isinstance(payload, dict) and (now_ts - float(payload.get("ts", 0))) < 12 * 3600:
                saved = payload.get("domains") or {}
                for k, v in saved.items():
                    if isinstance(v, list) and len(v) == 3:
                        cache[k] = (bool(v[0]), bool(v[1]), bool(v[2]))
        except Exception:
            pass

    unique = [d for d in unique_all if d not in cache]
    if not unique:
        logger.info("Loaded all %d corporate domains from 12h MX cache.", len(unique_all))
        return lambda dom: cache.get(str(dom or "").strip().lower())

    try:
        import dns.resolver  # type: ignore

        def _probe_one(dom: str) -> Tuple[str, Optional[Tuple[bool, bool, bool]]]:
            resolver = dns.resolver.Resolver(configure=True)
            resolver.lifetime = 1.2
            resolver.timeout = 0.8
            try:
                answers = resolver.resolve(dom, "MX")
                has_mx = any(str(r.exchange).rstrip(".") not in ("", ".") for r in answers)
                return dom, (True, has_mx, False)
            except dns.resolver.NXDOMAIN:
                return dom, (False, False, False)
            except dns.resolver.NoAnswer:
                # Confirm whether domain exists via A record before concluding no MX
                try:
                    resolver.resolve(dom, "A")
                    return dom, (True, False, False)
                except dns.resolver.NXDOMAIN:
                    return dom, (False, False, False)
                except Exception:
                    return dom, (True, False, False)
            except dns.resolver.NoNameservers:
                return dom, (False, False, False)
            except Exception:
                # Timeout / transient failure -> return None so we don't falsely mark valid domains suspicious
                return dom, None

        logger.info("Pre-resolving DNS/MX across %d unique corporate domains (%d cached)...", len(unique), len(cache))
        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            for idx, (dom, res_tuple) in enumerate(pool.map(_probe_one, unique), 1):
                cache[dom] = res_tuple
                if idx % 5000 == 0:
                    logger.info("  DNS/MX checked %d / %d domains", idx, len(unique))
                    print(f"  [dns] probed {idx} / {len(unique)} corporate domains...", flush=True)
        try:
            BACKUP_DIR.mkdir(parents=True, exist_ok=True)
            mx_cache_file.write_text(
                json.dumps({"ts": now_ts, "domains": {k: list(v) for k, v in cache.items() if v is not None}}),
                encoding="utf-8",
            )
        except Exception:
            pass
    except Exception:
        return lambda _dom: None

    return lambda dom: cache.get(str(dom or "").strip().lower())


def _preload_fk_id_sets(db, pairs: List[Tuple[str, str]]) -> Dict[Tuple[str, str], set]:
    """Load distinct non-null FK IDs once per table so merge loops skip untouched tables."""
    conn = db.connection()
    existing = db.info.get("_existing_tables")
    if existing is None:
        existing = set(sa_inspect(conn).get_table_names())
        db.info["_existing_tables"] = existing
    out: Dict[Tuple[str, str], set] = {}
    for tbl, col in pairs:
        if tbl not in existing:
            continue
        rows = db.execute(sa_text(f"SELECT DISTINCT {col} FROM {tbl} WHERE {col} IS NOT NULL")).fetchall()
        out[(tbl, col)] = {int(r[0]) for r in rows if r[0] is not None}
    return out


def _pg_bulk_update_companies(db, updates: List[Tuple[int, str, Optional[str], str, str, str, Optional[str], Optional[str]]], chunk_size: int = 800) -> None:
    if not updates:
        return
    stmt = sa_text("""
        UPDATE companies AS c
        SET company_name = u.cn,
            canonical_name = u.can,
            normalized_company_name = u.ncn,
            normalized_key = u.nk,
            normalized_stem = u.ns,
            primary_domain = u.pd,
            website = u.wb
        FROM UNNEST(
            CAST(:cids AS INTEGER[]),
            CAST(:cns AS VARCHAR[]),
            CAST(:cans AS VARCHAR[]),
            CAST(:ncns AS VARCHAR[]),
            CAST(:nks AS VARCHAR[]),
            CAST(:nss AS VARCHAR[]),
            CAST(:pds AS VARCHAR[]),
            CAST(:wbs AS VARCHAR[])
        ) AS u(cid, cn, can, ncn, nk, ns, pd, wb)
        WHERE c.company_id = u.cid
    """)
    for i in range(0, len(updates), chunk_size):
        ch = updates[i : i + chunk_size]
        db.execute(stmt, {
            "cids": [x[0] for x in ch],
            "cns": [x[1] for x in ch],
            "cans": [x[2] for x in ch],
            "ncns": [x[3] for x in ch],
            "nks": [x[4] for x in ch],
            "nss": [x[5] for x in ch],
            "pds": [x[6] for x in ch],
            "wbs": [x[7] for x in ch],
        })


def _pg_bulk_update_recruiter_links(db, updates: List[Tuple[int, Optional[int], Optional[str]]], chunk_size: int = 1000) -> None:
    if not updates:
        return
    stmt = sa_text("""
        UPDATE recruiters AS r
        SET company_id = COALESCE(u.cid, r.company_id),
            email_domain = COALESCE(u.edom, r.email_domain)
        FROM UNNEST(
            CAST(:rids AS INTEGER[]),
            CAST(:cids AS INTEGER[]),
            CAST(:edoms AS VARCHAR[])
        ) AS u(rid, cid, edom)
        WHERE r.recruiter_id = u.rid
    """)
    for i in range(0, len(updates), chunk_size):
        ch = updates[i : i + chunk_size]
        db.execute(stmt, {
            "rids": [x[0] for x in ch],
            "cids": [x[1] for x in ch],
            "edoms": [x[2] for x in ch],
        })


def _pg_bulk_update_recruiter_validation(db, updates: List[Tuple[int, str, int, bool, Optional[str], Optional[str], Optional[str], int]], chunk_size: int = 800) -> None:
    if not updates:
        return
    stmt = sa_text("""
        UPDATE recruiters AS r
        SET email_status = u.est,
            email_confidence = u.econf,
            is_deliverable = u.isdel,
            suggested_email = u.sugg,
            email_validation_reason = u.reas,
            email_domain = COALESCE(u.edom, r.email_domain),
            completeness_score = u.comp
        FROM UNNEST(
            CAST(:rids AS INTEGER[]),
            CAST(:ests AS VARCHAR[]),
            CAST(:econfs AS INTEGER[]),
            CAST(:isdels AS BOOLEAN[]),
            CAST(:suggs AS VARCHAR[]),
            CAST(:reass AS TEXT[]),
            CAST(:edoms AS VARCHAR[]),
            CAST(:comps AS INTEGER[])
        ) AS u(rid, est, econf, isdel, sugg, reas, edom, comp)
        WHERE r.recruiter_id = u.rid
    """)
    for i in range(0, len(updates), chunk_size):
        ch = updates[i : i + chunk_size]
        db.execute(stmt, {
            "rids": [x[0] for x in ch],
            "ests": [x[1] for x in ch],
            "econfs": [x[2] for x in ch],
            "isdels": [x[3] for x in ch],
            "suggs": [x[4] for x in ch],
            "reass": [x[5] for x in ch],
            "edoms": [x[6] for x in ch],
            "comps": [x[7] for x in ch],
        })


def _person_bucket_keys(rec_obj: Any) -> List[str]:
    """Build tight blocking keys so common first names (e.g. John/Michael) never create quadratic buckets."""
    from app.services.person_dedup_service import _record_emails, _record_phones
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
    elif p["first"] and len(p["first"]) >= 2:
        keys.append(f"fn:{p['first']}")
    if p["first"] and len(p["first"]) >= 2:
        # Allow single-name records (e.g. "Thomas") to find full-name records with the same first name
        keys.append(f"fn_exact:{p['first']}") if not p["last"] else None
    return keys


def _person_index_keys(rec_obj: Any) -> List[str]:
    """Keys indexed for existing survivors (includes fn_exact so single-word names can match them)."""
    keys = _person_bucket_keys(rec_obj)
    nm = rec_obj.get("recruiter_name") if isinstance(rec_obj, dict) else getattr(rec_obj, "recruiter_name", None)
    p = person_name_parts(nm)
    if p["first"] and len(p["first"]) >= 2 and p["last"]:
        keys.append(f"fn_exact:{p['first']}")
    return keys


def _split_clean_text(val: Any) -> Optional[str]:
    if val is None:
        return None
    s = str(val).strip()
    if not s or s.lower() in ("nan", "none", "null", "nat"):
        return None
    return s


def _normalize_pg_company_record(comp: Company, observed_domains_by_cid: Dict[int, str], dry_run: bool) -> bool:
    """Fix normalized_key, normalized_stem, subdomain-noise names, legal-suffix polluted domain, and invalid/free domains."""
    changed = False
    cand_canon = _split_clean_text(comp.canonical_name)
    cand_name = _split_clean_text(comp.company_name)
    # Recover real company_name if previous backfill overwrote canonical_name with a free/subdomain noise token (e.g. Mail, Yahoo)
    if cand_canon and cand_name and company_key(cand_canon) in _FREE_OR_SUBDOMAIN_NOISE and company_key(cand_name) not in _FREE_OR_SUBDOMAIN_NOISE:
        raw_name = cand_name
        if not dry_run:
            comp.canonical_name = cand_name[:255]
        changed = True
    else:
        raw_name = cand_canon or cand_name or ""
    if not raw_name:
        return False

    cur_dom = clean_domain_value(comp.primary_domain)
    if cur_dom and (is_free_or_placeholder_domain(cur_dom) or not is_plausible_domain_tld(cur_dom)):
        cur_dom = None

    # Recover apex domain and real name for subdomain-split artifacts (e.g. 'Us' + 'us.ibm.com', 'Corp' + 'corp.vengreso.com', 'Mail' + 'mail.peraton.com')
    raw_k_pre = company_key(raw_name)
    if cur_dom and raw_k_pre in SUBDOMAIN_NOISE_PREFIXES:
        stripped = strip_subdomain_noise(cur_dom)
        if stripped and stripped != cur_dom:
            cur_dom = stripped
            apex_brand = stripped.split(".", 1)[0].replace("-", " ").title()
            if apex_brand and len(apex_brand) >= 2:
                raw_name = apex_brand
                if not dry_run:
                    comp.canonical_name = apex_brand[:255]
                    comp.company_name = apex_brand[:255]
                changed = True

    c_stem = company_stem(raw_name) or raw_name.lower().strip()
    c_key = company_key(raw_name) or re.sub(r"[^a-z0-9]", "", raw_name.lower())
    if comp.normalized_stem != c_stem[:255]:
        if not dry_run:
            comp.normalized_stem = c_stem[:255]
        changed = True
    if comp.normalized_key != c_key[:255]:
        if not dry_run:
            comp.normalized_key = c_key[:255]
        changed = True
    if comp.normalized_company_name != c_key[:255]:
        if not dry_run:
            comp.normalized_company_name = c_key[:255]
        changed = True

    observed_dom = clean_domain_value(observed_domains_by_cid.get(comp.company_id))
    if observed_dom and not is_plausible_domain_tld(observed_dom):
        observed_dom = None

    # Clear polluted auto-guessed domains where legal suffix or '.com' got fused into domain
    # (e.g. fulfillteaminc.com -> fulfillteam.com, inceedcom.com -> inceed.com, visionairepartnerscom.com -> visionairepartners.com)
    full_no_space = re.sub(r"[^a-z0-9]", "", raw_name.lower())
    if cur_dom and "." in cur_dom:
        dom_label, dom_tld = cur_dom.split(".", 1)
        tld_root = dom_tld.split(".", 1)[0]
        obs_label = observed_dom.split(".", 1)[0] if observed_dom and "." in observed_dom else ""
        safe_obs = observed_dom if (observed_dom and not is_free_or_placeholder_domain(observed_dom) and not is_suspicious_domain_syntax(observed_dom)) else None
        if is_suspicious_domain_syntax(cur_dom):
            cur_dom = safe_obs
        elif c_key:
            if full_no_space != c_key and dom_label == full_no_space and safe_obs and obs_label == c_key:
                cur_dom = safe_obs
            elif tld_root in ("com", "net", "org") and len(dom_label) >= 7 and (
                (len(c_key) >= 4 and not c_key.endswith(tld_root) and dom_label == f"{c_key}{tld_root}")
                or (full_no_space and dom_label == f"{full_no_space}{tld_root}" and obs_label != dom_label)
                or (obs_label and dom_label == f"{obs_label}{tld_root}")
            ):
                cur_dom = safe_obs

    if not cur_dom and observed_dom and not is_free_or_placeholder_domain(observed_dom):
        # Only auto-assign missing primary_domain from email domain when stem matches domain SLD (prevent single noisy email polluting brand)
        obs_sld = observed_dom.split(".", 1)[0]
        if c_key and obs_sld and (obs_sld in c_key or c_key in obs_sld or trigram_similarity(c_key, obs_sld) >= 0.40):
            cur_dom = observed_dom

    if comp.primary_domain != cur_dom:
        if not dry_run:
            comp.primary_domain = cur_dom
            if cur_dom and (not comp.website or full_no_space in (comp.website or "").lower() and c_key != full_no_space):
                comp.website = f"https://www.{cur_dom}"
        changed = True

    return changed


def _cluster_duplicate_companies(companies: List[Company]) -> List[List[Company]]:
    """Group active canonical companies by normalized_key, compatible domain, and high fuzzy similarity."""
    parent: Dict[int, int] = {c.company_id: c.company_id for c in companies}
    by_id: Dict[int, Company] = {c.company_id: c for c in companies}

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def _sld(dom: Optional[str]) -> str:
        apex = registered_domain_apex(dom) or ""
        return apex.split(".", 1)[0] if "." in apex else apex

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra == rb:
            return
        ca, cb = by_id[ra], by_id[rb]
        da, db_dom = clean_domain_value(ca.primary_domain), clean_domain_value(cb.primary_domain)
        # Guard: NEVER merge two companies whose domains are both valid, plausible TLDs, non-polluted, and distinct brands/apexes
        if (
            da
            and db_dom
            and is_plausible_domain_tld(da)
            and is_plausible_domain_tld(db_dom)
            and not _domain_polluted_by_legal_suffix(ca)
            and not _domain_polluted_by_legal_suffix(cb)
        ):
            apex_a, apex_b = registered_domain_apex(da), registered_domain_apex(db_dom)
            if apex_a != apex_b:
                if _sld(da) != _sld(db_dom):
                    return
                ka, kb = ca.normalized_key or company_key(ca.company_name), cb.normalized_key or company_key(cb.company_name)
                if ka != kb:
                    return
        if ra < rb:
            parent[rb] = ra
        else:
            parent[ra] = rb

    # 1. Cluster exact normalized_key matches
    by_key: Dict[str, List[int]] = defaultdict(list)
    by_domain: Dict[str, List[int]] = defaultdict(list)
    by_prefix: Dict[str, List[int]] = defaultdict(list)
    for c in companies:
        k = c.normalized_key or company_key(c.canonical_name or c.company_name)
        if k and k not in _FREE_OR_SUBDOMAIN_NOISE:
            by_key[k].append(c.company_id)
            if len(k) >= 6:
                by_prefix[k[:5]].append(c.company_id)
        d = clean_domain_value(c.primary_domain)
        if d and not is_free_or_placeholder_domain(d) and is_plausible_domain_tld(d):
            by_domain[registered_domain_apex(d) or d].append(c.company_id)

    for cids in by_key.values():
        if len(cids) > 1:
            base = cids[0]
            for other in cids[1:]:
                union(base, other)

    for cids in by_domain.values():
        if len(cids) > 1:
            base = cids[0]
            base_c = by_id[base]
            base_nm = base_c.canonical_name or base_c.company_name or ""
            base_k = base_c.normalized_key or company_key(base_nm)
            base_dom_sld = (clean_domain_value(base_c.primary_domain) or "").split(".", 1)[0]
            for other in cids[1:]:
                oc = by_id[other]
                o_nm = oc.canonical_name or oc.company_name or ""
                o_k = oc.normalized_key or company_key(o_nm)
                # Guard: never merge via domain alone when two names are unrelated real companies (e.g. Hays + Alltel)
                if base_k and o_k and base_k != o_k:
                    sim = company_similarity(base_nm, o_nm)
                    if sim < 0.45 and base_dom_sld not in o_k and o_k not in base_dom_sld and base_dom_sld not in base_k and base_k not in base_dom_sld:
                        continue
                union(base, other)

    # 2. High-threshold fuzzy matches (>= 0.92 with trigram >= 0.60) within shared 5-char prefix bucket
    for bucket in by_prefix.values():
        if len(bucket) < 2 or len(bucket) > 40:
            continue
        for i in range(len(bucket)):
            ca = by_id[bucket[i]]
            for j in range(i + 1, len(bucket)):
                cb = by_id[bucket[j]]
                if find(ca.company_id) == find(cb.company_id):
                    continue
                na = ca.canonical_name or ca.company_name or ""
                nb = cb.canonical_name or cb.company_name or ""
                ka = ca.normalized_key or company_key(na)
                kb = cb.normalized_key or company_key(nb)
                sim = company_similarity(na, nb)
                tri = trigram_similarity(ka, kb)
                if sim >= 0.92 and tri >= 0.60:
                    union(ca.company_id, cb.company_id)

    groups: Dict[int, List[Company]] = defaultdict(list)
    for c in companies:
        groups[find(c.company_id)].append(c)
    return [grp for grp in groups.values() if len(grp) > 1]


def _backup_parquet(parquet_path: Path) -> Optional[Path]:
    if not parquet_path.exists():
        return None
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    bak_path = BACKUP_DIR / f"{parquet_path.stem}_pre_canon_{ts}.parquet"
    shutil.copy2(str(parquet_path), str(bak_path))
    return bak_path


_CORE_PQ_COLS = [
    "recruiter_id", "recruiter_name", "normalized_recruiter_name",
    "email", "email2", "email3", "email4", "alternate_emails",
    "phone", "phone2", "phone3", "phone4", "alternate_phones",
    "title", "specialization", "company_id", "canonical_company_id",
    "company_name", "company_name_raw", "linkedin", "location", "state",
    "email_domain", "email_status", "email_confidence", "is_deliverable",
    "deliverability_status", "completeness_score", "quality_score", "trust_score",
    "is_active", "data_source", "title_source", "name_inferred",
    "suggested_email", "email_validation_reason", "merged_from", "merged_into_id",
]


def _load_parquet_rows(parquet_path: Path) -> Tuple[List[Dict[str, Any]], List[str]]:
    """Load only lightweight core columns cleanly via columnar PyArrow for fast 450k-row processing."""
    if not parquet_path.exists():
        return [], []
    schema = pq.read_schema(str(parquet_path))
    all_col_names = list(schema.names)
    present_core = [c for c in _CORE_PQ_COLS if c in schema.names]
    table = pq.read_table(str(parquet_path), columns=present_core)
    num_rows = table.num_rows
    col_data = table.to_pydict()
    cols_list = list(col_data.keys()) + ["_orig_idx"]
    col_iters = [col_data[c] for c in col_data.keys()]
    rows = [dict(zip(cols_list, vals)) for vals in zip(*col_iters, range(num_rows))]
    return rows, all_col_names


def _write_parquet_atomic(
    parquet_path: Path,
    rows: List[Dict[str, Any]],
    base_cols: List[str],
    source_parquet_path: Optional[Path] = None,
) -> None:
    """Apply canonicalized column updates onto an immutable Parquet snapshot with strict row-ID verification."""
    if not rows:
        return
    src_file = source_parquet_path if (source_parquet_path and Path(source_parquet_path).exists()) else parquet_path
    base_table = pq.read_table(str(src_file))
    kept_indices = [r["_orig_idx"] for r in rows if "_orig_idx" in r]
    if len(kept_indices) != len(rows):
        raise RuntimeError(f"Parquet index alignment mismatch: kept_indices={len(kept_indices)} != rows={len(rows)}")
    out_table = base_table.take(kept_indices)

    # Hard row-identity alignment guard: prevent any column shift against untouched fields (title, created_at, etc.)
    if "recruiter_id" in out_table.column_names:
        out_rids = out_table["recruiter_id"].to_pylist()
        expected_rids = [r.get("recruiter_id") for r in rows]
        if out_rids != expected_rids:
            raise RuntimeError("Parquet row-identity verification failed before atomic swap (recruiter_id mismatch)")

    extra_cols = [
        "company_name",
        "company_name_raw",
        "canonical_company_id",
        "email_domain",
        "title_source",
        "name_inferred",
        "suggested_email",
        "email_validation_reason",
        "merged_from",
        "merged_into_id",
        "deliverability_status",
    ]
    mutable_cols = list(dict.fromkeys([
        "recruiter_name", "email", "email2", "email3", "email4", "alternate_emails",
        "phone", "phone2", "phone3", "phone4", "alternate_phones",
        "company_id", "canonical_company_id", "company_name", "company_name_raw",
        "email_domain", "title_source", "name_inferred",
        "email_status", "email_confidence", "is_deliverable", "deliverability_status",
        "suggested_email", "email_validation_reason", "completeness_score",
        "merged_from", "merged_into_id",
    ] + extra_cols))

    bool_cols = {"is_active", "is_deliverable", "email_generated", "needs_review", "name_inferred"}
    int_cols = {"recruiter_id", "email_confidence", "completeness_score", "quality_score", "trust_score", "seniority_score", "merged_into_id"}

    existing_names = set(out_table.column_names)
    for col in mutable_cols:
        if col not in existing_names and not any(col in r for r in rows):
            continue
        vals = []
        if col in bool_cols:
            for r in rows:
                v = r.get(col)
                vals.append(bool(v) if v is not None else False)
            arr = pa.array(vals, type=pa.bool_())
        elif col in int_cols:
            for r in rows:
                v = r.get(col)
                if v is None or v == "":
                    vals.append(None)
                else:
                    try:
                        vals.append(int(v))
                    except Exception:
                        vals.append(None)
            arr = pa.array(vals, type=pa.int64())
        else:
            for r in rows:
                v = r.get(col)
                vals.append(None if v is None else str(v))
            arr = pa.array(vals, type=pa.string())

        if col in existing_names:
            col_idx = out_table.column_names.index(col)
            out_table = out_table.set_column(col_idx, col, arr)
        else:
            out_table = out_table.append_column(col, arr)
            existing_names.add(col)

    from app.services.parquet_writer import safe_replace_parquet
    tmp_path = parquet_path.with_suffix(".parquet.tmp")
    pq.write_table(out_table, str(tmp_path), compression="snappy")
    safe_replace_parquet(str(tmp_path), str(parquet_path))


def run_migration(
    *,
    dry_run: bool = True,
    apply: bool = False,
    skip_mx: bool = False,
    parquet_path: Optional[Path] = None,
    db_session=None,
    mx_resolver: Optional[Callable[[str], Optional[List[str]]]] = None,
) -> Dict[str, Any]:
    """
    Execute idempotent canonicalization across PostgreSQL + Parquet.
    Safe to run multiple times; returns structured audit counts.
    """
    if apply:
        dry_run = False

    pq_file = Path(parquet_path) if parquet_path is not None else DEFAULT_PARQUET_PATH
    owns_session = db_session is None
    db = db_session if db_session is not None else SessionLocal()

    summary: Dict[str, Any] = {
        "mode": "DRY_RUN" if dry_run else "APPLY",
        "companies_before": 0,
        "companies_after": 0,
        "companies_merged": 0,
        "company_clusters_merged": 0,
        "aliases_registered": 0,
        "people_pg_before": 0,
        "people_parquet_before": 0,
        "people_parquet_dup_ids_removed": 0,
        "people_merged_pg": 0,
        "people_merged_cross_store": 0,
        "people_merged_parquet": 0,
        "people_unlinked_linked": 0,
        "people_names_inferred": 0,
        "queued_duplicate_reviews": 0,
        "email_counts": {
            "verified": 0,
            "unverified": 0,
            "invalid": 0,
            "suspicious": 0,
            "domain_mismatch": 0,
            "missing": 0,
        },
        "flagged_email_samples": [],
        "backup_path": None,
        "sample_merged_companies": [],
        "sample_merged_people": [],
    }

    try:
        import time as _t
        t_start = _t.time()
        print("[migration] Ensuring canonical schema...", flush=True)
        bind = db.get_bind()
        ensure_canonical_schema(bind)
        if not dry_run:
            ensure_canonical_indexes(bind, include_unique_constraints=False)
        print(f"[migration] Schema ready in {_t.time()-t_start:.1f}s. Loading Parquet...", flush=True)

        # Create immutable snapshot FIRST so _load_parquet_rows and _write_parquet_atomic read the exact same byte file
        bak_path: Optional[Path] = None
        if not dry_run and pq_file.exists():
            bak_path = _backup_parquet(pq_file)
            summary["backup_path"] = str(bak_path) if bak_path else None
        source_pq = bak_path if (bak_path and bak_path.exists()) else pq_file

        # Load Parquet from immutable snapshot so observed company domains inform company cleanup
        pq_rows, pq_cols = _load_parquet_rows(source_pq)
        summary["people_parquet_before"] = len(pq_rows)
        print(f"[migration] Loaded {len(pq_rows)} Parquet rows in {_t.time()-t_start:.1f}s.", flush=True)

        # ── Step 0: Collect observed corporate email domains per PG company_id ──
        domain_votes: Dict[int, Dict[str, int]] = defaultdict(lambda: defaultdict(int))
        all_pg_recruiters = db.query(Recruiter).filter(
            Recruiter.merged_into_id.is_(None),
            Recruiter.is_active == True,  # noqa: E712
        ).all()
        summary["people_pg_before"] = len(all_pg_recruiters)
        print(f"[migration] Phase 0: Loaded {len(all_pg_recruiters)} active PG recruiters ({_t.time()-t_start:.1f}s).", flush=True)

        for r in all_pg_recruiters:
            if r.company_id and r.email and "@" in r.email:
                d = extract_email_domain(r.email)
                if d and not is_free_or_placeholder_domain(d) and not is_suspicious_domain_syntax(d) and is_plausible_domain_tld(d):
                    domain_votes[r.company_id][d] += 1

        for row in pq_rows:
            cid_raw = row.get("canonical_company_id") or row.get("company_id")
            em = row.get("email")
            if cid_raw is not None and em and "@" in str(em):
                try:
                    cid_i = int(float(cid_raw))
                    d = extract_email_domain(str(em))
                    if d and not is_free_or_placeholder_domain(d) and not is_suspicious_domain_syntax(d) and is_plausible_domain_tld(d):
                        domain_votes[cid_i][d] += 1
                except (ValueError, TypeError):
                    pass

        observed_domains_by_cid: Dict[int, str] = {
            cid: max(counts.items(), key=lambda kv: kv[1])[0]
            for cid, counts in domain_votes.items()
            if counts
        }

        # Pre-compute DNS/MX BEFORE opening any PG write transaction (prevents WAN locks/idle timeout)
        if mx_resolver is not None:
            effective_mx = mx_resolver
        elif skip_mx:
            effective_mx = None
        else:
            all_domains = set()
            for r in all_pg_recruiters:
                d = extract_email_domain(r.email or "")
                if d:
                    all_domains.add(d)
            for row in pq_rows:
                d = extract_email_domain(str(row.get("email") or ""))
                if d:
                    all_domains.add(d)
            print(f"[migration] Phase 0b: Probing DNS/MX for {len(all_domains)} unique raw domains before DB writes...", flush=True)
            effective_mx = _build_mx_resolver(all_domains)
            print(f"[migration] Phase 0b complete ({_t.time()-t_start:.1f}s).", flush=True)

        logger.info("Phase 0: Found %d active PG recruiters, %d Parquet rows.", len(all_pg_recruiters), len(pq_rows))

        # ── Step 1: Normalize & Merge Canonical PG Companies ──
        is_pg_bulk = (bind.dialect.name == "postgresql") and not dry_run
        db.info["_existing_tables"] = set(sa_inspect(db.connection()).get_table_names())
        if not dry_run:
            # Ensure legacy merged company rows stay inactive so partial unique indexes succeed cleanly
            db.query(Company).filter(
                Company.merged_into_id.isnot(None),
                Company.is_active == True,  # noqa: E712
            ).update({Company.is_active: False}, synchronize_session=False)

        active_companies = db.query(Company).filter(
            Company.merged_into_id.is_(None),
            Company.is_active == True,  # noqa: E712
        ).all()
        summary["companies_before"] = len(active_companies)

        # Bulk-load existing company_aliases once to avoid 44k individual SELECTs over WAN
        existing_alias_pairs = {
            (row[0], row[1])
            for row in db.query(CompanyAlias.company_id, CompanyAlias.normalized_alias)
            .filter(CompanyAlias.company_id.isnot(None))
            .all()
        }
        db.info["_existing_alias_pairs"] = existing_alias_pairs
        db.info["_cids_with_aliases"] = {cid for cid, _ in existing_alias_pairs if cid is not None}

        new_alias_objs: List[CompanyAlias] = []
        pg_comp_updates = []
        for comp in active_companies:
            was_changed = _normalize_pg_company_record(comp, observed_domains_by_cid, dry_run=dry_run)
            # Only register alias row when canonical_name differs from company_name (merged variants are registered during merge_company_group)
            alias_txt = comp.canonical_name or comp.company_name
            alias_norm = company_key(alias_txt)
            raw_norm = company_key(comp.company_name)
            if (
                not dry_run
                and comp.canonical_name
                and comp.company_name
                and comp.canonical_name.strip().lower() != comp.company_name.strip().lower()
                and alias_norm
                and raw_norm
                and (comp.company_id, raw_norm) not in existing_alias_pairs
            ):
                existing_alias_pairs.add((comp.company_id, raw_norm))
                new_alias_objs.append(
                    CompanyAlias(
                        company_master_id=None,
                        company_id=comp.company_id,
                        alias=comp.company_name[:255],
                        alias_name=comp.company_name[:255],
                        normalized_alias=raw_norm[:255],
                        source="backfill_canonical",
                        confidence=1.0,
                    )
                )
            if is_pg_bulk:
                if was_changed:
                    pg_comp_updates.append((
                        int(comp.company_id),
                        (comp.company_name or "")[:255],
                        comp.canonical_name[:255] if comp.canonical_name else None,
                        (comp.normalized_company_name or "")[:255],
                        (comp.normalized_key or "")[:255],
                        (comp.normalized_stem or "")[:255],
                        comp.primary_domain[:255] if comp.primary_domain else None,
                        comp.website[:255] if comp.website else None,
                    ))
                db.expunge(comp)

        if is_pg_bulk and pg_comp_updates:
            print(f"[migration] Phase 1a: Bulk-normalizing {len(pg_comp_updates)} PG companies via UNNEST...", flush=True)
            _pg_bulk_update_companies(db, pg_comp_updates)
        if not dry_run and new_alias_objs:
            db.add_all(new_alias_objs)
            db.flush()
        elif not dry_run:
            db.flush()

        # Recruiter counts to guide survivorship
        rec_counts: Dict[int, int] = defaultdict(int)
        for cid_val, cnt in db.query(Recruiter.company_id, sqlfunc.count(Recruiter.recruiter_id)).filter(
            Recruiter.company_id.isnot(None),
            Recruiter.merged_into_id.is_(None),
        ).group_by(Recruiter.company_id).all():
            rec_counts[cid_val] = cnt

        clusters = _cluster_duplicate_companies(active_companies)
        summary["company_clusters_merged"] = len(clusters)
        print(f"[migration] Phase 1: Found {len(clusters)} duplicate company clusters ({_t.time()-t_start:.1f}s).", flush=True)

        cid_redirect: Dict[int, int] = {}
        # Seed existing already-merged redirects so Parquet picks them up too
        for old_cid, target_cid in db.query(Company.company_id, Company.merged_into_id).filter(
            Company.merged_into_id.isnot(None)
        ).all():
            cid_redirect[old_cid] = target_cid

        if not dry_run and clusters:
            db.info["_company_fk_ids"] = _preload_fk_id_sets(db, [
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
            ])
            db.info["_merged_targets_set"] = set(cid_redirect.values())
            db.info["_batch_defer_flush"] = True

        for idx_c, grp in enumerate(clusters, 1):
            survivor = pick_surviving_company(grp, recruiter_counts=rec_counts)
            dups = [c for c in grp if c.company_id != survivor.company_id]
            res = merge_company_group(db, survivor, dups, source="canonicalize_backfill", dry_run=dry_run)
            summary["companies_merged"] += len(dups)
            summary["aliases_registered"] += len(dups)
            for d in dups:
                cid_redirect[d.company_id] = survivor.company_id
            if len(summary["sample_merged_companies"]) < 15:
                summary["sample_merged_companies"].append({
                    "survivor_id": survivor.company_id,
                    "survivor_name": survivor.canonical_name or survivor.company_name,
                    "merged_names": res.get("merged_names", []),
                })
            if not dry_run and idx_c % 150 == 0:
                db.flush()
                print(f"[migration]   Merged {idx_c}/{len(clusters)} company clusters ({_t.time()-t_start:.1f}s)", flush=True)

        if not dry_run:
            db.info["_batch_defer_flush"] = False
            db.flush()
            if owns_session:
                db.commit()

        # Resolve final multi-hop redirect map
        for k in list(cid_redirect.keys()):
            seen = {k}
            cur = cid_redirect[k]
            while cur in cid_redirect and cur not in seen and len(seen) < 10:
                seen.add(cur)
                cur = cid_redirect[cur]
            cid_redirect[k] = cur

        # Resolve effective canonical company domains in memory (works identically for dry_run & apply)
        eff_comp_domain: Dict[int, Optional[str]] = {}
        eff_comp_pattern: Dict[int, Optional[str]] = {}
        eff_comp_key: Dict[int, str] = {}
        for comp in active_companies:
            cid = comp.company_id
            dom = clean_domain_value(comp.primary_domain)
            if dom and (is_free_or_placeholder_domain(dom) or not is_plausible_domain_tld(dom)):
                dom = None
            raw_nm = _split_clean_text(comp.canonical_name) or _split_clean_text(comp.company_name) or ""
            if dom and company_key(raw_nm) in SUBDOMAIN_NOISE_PREFIXES:
                stripped = strip_subdomain_noise(dom)
                if stripped and stripped != dom:
                    dom = stripped
                    raw_nm = stripped.split(".", 1)[0].replace("-", " ").title()
            ck = company_key(raw_nm) or re.sub(r"[^a-z0-9]", "", raw_nm.lower())
            eff_comp_key[cid] = ck
            obs_dom = clean_domain_value(observed_domains_by_cid.get(cid))
            if obs_dom and not is_plausible_domain_tld(obs_dom):
                obs_dom = None
            full_ns = re.sub(r"[^a-z0-9]", "", raw_nm.lower())
            if dom and "." in dom:
                d_lbl, d_tld = dom.split(".", 1)
                t_root = d_tld.split(".", 1)[0]
                obs_lbl = obs_dom.split(".", 1)[0] if obs_dom and "." in obs_dom else ""
                safe_obs = obs_dom if (obs_dom and not is_free_or_placeholder_domain(obs_dom) and not is_suspicious_domain_syntax(obs_dom)) else None
                if is_suspicious_domain_syntax(dom):
                    dom = safe_obs
                elif ck:
                    if full_ns != ck and d_lbl == full_ns and safe_obs and obs_lbl == ck:
                        dom = safe_obs
                    elif t_root in ("com", "net", "org") and len(d_lbl) >= 7 and (
                        (len(ck) >= 4 and not ck.endswith(t_root) and d_lbl == f"{ck}{t_root}")
                        or (full_ns and d_lbl == f"{full_ns}{t_root}" and obs_lbl != d_lbl)
                        or (obs_lbl and d_lbl == f"{obs_lbl}{t_root}")
                    ):
                        dom = safe_obs
            if not dom and obs_dom and not is_free_or_placeholder_domain(obs_dom):
                dom = obs_dom
            eff_comp_domain[cid] = dom
            eff_comp_pattern[cid] = comp.email_pattern

        for grp in clusters:
            survivor = pick_surviving_company(grp, recruiter_counts=rec_counts)
            for d in grp:
                if not eff_comp_domain.get(survivor.company_id) and eff_comp_domain.get(d.company_id):
                    eff_comp_domain[survivor.company_id] = eff_comp_domain[d.company_id]
                if not eff_comp_pattern.get(survivor.company_id) and eff_comp_pattern.get(d.company_id):
                    eff_comp_pattern[survivor.company_id] = eff_comp_pattern[d.company_id]

        # Build canonical company indexes in memory without re-downloading 44k companies
        canonical_companies = [c for c in active_companies if c.company_id not in cid_redirect]
        summary["companies_after"] = len(canonical_companies)

        comp_by_id: Dict[int, Company] = {c.company_id: c for c in canonical_companies}
        comp_by_key: Dict[str, Company] = {}
        comp_by_domain: Dict[str, Company] = {}
        for c in canonical_companies:
            ck = eff_comp_key.get(c.company_id) or c.normalized_key or company_key(c.canonical_name or c.company_name)
            if ck and ck not in _FREE_OR_SUBDOMAIN_NOISE and ck not in comp_by_key:
                comp_by_key[ck] = c
            cd = eff_comp_domain.get(c.company_id) or clean_domain_value(c.primary_domain)
            if cd and not is_free_or_placeholder_domain(cd) and cd not in comp_by_domain:
                comp_by_domain[cd] = c
                apex_cd = registered_domain_apex(cd)
                if apex_cd and apex_cd not in comp_by_domain:
                    comp_by_domain[apex_cd] = c

        # Reuse preloaded aliases from Step 1 (skipping generic noise tokens)
        for cid_al, norm_al in existing_alias_pairs:
            target_cid = cid_redirect.get(cid_al, cid_al)
            if target_cid in comp_by_id and norm_al and norm_al not in _FREE_OR_SUBDOMAIN_NOISE and norm_al not in comp_by_key:
                comp_by_key[norm_al] = comp_by_id[target_cid]

        # ── Step 2: Re-link Unlinked PG Recruiters + Deduplicate PG People ──
        print(f"[migration] Phase 2: Re-linking and deduplicating {len(all_pg_recruiters)} PG recruiters ({_t.time()-t_start:.1f}s)...", flush=True)
        effective_cid_map: Dict[int, Optional[int]] = {}
        pg_link_updates = []
        for r in all_pg_recruiters:
            orig_cid = r.company_id
            orig_edom = r.email_domain
            resolved_c: Optional[Company] = None
            if r.company_id:
                mapped_cid = cid_redirect.get(r.company_id, r.company_id)
                if mapped_cid != r.company_id:
                    if not dry_run:
                        r.company_id = mapped_cid
                    summary["people_unlinked_linked"] += 1
                resolved_c = comp_by_id.get(mapped_cid)
            if not resolved_c and r.email and "@" in r.email:
                edom = extract_email_domain(r.email)
                resolved_c = comp_by_domain.get(edom or "") or comp_by_domain.get(registered_domain_apex(edom) or "")
                if resolved_c:
                    if not dry_run:
                        r.company_id = resolved_c.company_id
                    summary["people_unlinked_linked"] += 1
            if not resolved_c and getattr(r, "company_name_raw", None):
                rkey = company_key(r.company_name_raw)
                if rkey and rkey in comp_by_key:
                    resolved_c = comp_by_key[rkey]
                    if not dry_run:
                        r.company_id = resolved_c.company_id
                    summary["people_unlinked_linked"] += 1
            effective_cid_map[r.recruiter_id] = resolved_c.company_id if resolved_c else r.company_id
            new_edom = extract_email_domain(r.email) if (r.email and "@" in r.email) else orig_edom
            if not dry_run and new_edom and new_edom != orig_edom:
                r.email_domain = new_edom
            if is_pg_bulk:
                if r.company_id != orig_cid or r.email_domain != orig_edom:
                    pg_link_updates.append((int(r.recruiter_id), r.company_id, r.email_domain[:255] if r.email_domain else None))
                db.expunge(r)

        if is_pg_bulk and pg_link_updates:
            print(f"[migration] Phase 2a: Bulk-updating {len(pg_link_updates)} PG recruiter links via UNNEST...", flush=True)
            _pg_bulk_update_recruiter_links(db, pg_link_updates)
        elif not dry_run:
            db.flush()

        # Deduplicate PG people grouped by EFFECTIVE canonical company_id
        pg_by_cid: Dict[int, List[Recruiter]] = defaultdict(list)
        for r in all_pg_recruiters:
            eff_c = effective_cid_map.get(r.recruiter_id)
            if eff_c:
                pg_by_cid[eff_c].append(r)

        if not dry_run:
            db.info["_recruiter_fk_ids"] = _preload_fk_id_sets(db, [
                ("campaign_recruiters", "recruiter_id"),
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
            ])
            db.info["_known_pg_emails"] = {r.email.strip().lower() for r in all_pg_recruiters if r.email}
            db.info["_pending_dup_review_pairs"] = {
                (int(row[0]), int(row[1]) if row[1] is not None else None)
                for row in db.query(
                    RecruiterDuplicateReview.primary_recruiter_id,
                    RecruiterDuplicateReview.duplicate_recruiter_id,
                ).filter(RecruiterDuplicateReview.status == "PENDING").all()
            }
            db.info["_batch_defer_flush"] = True

        dry_merged_pg_ids: set = set()
        for idx_g, (cid_val, group_list) in enumerate(pg_by_cid.items(), 1):
            if len(group_list) < 2:
                continue
            dedup_out = find_and_dedup_company_recruiters(db, cid_val, dry_run=dry_run, preloaded_recs=group_list)
            summary["people_merged_pg"] += sum(len(m.get("merged_ids", [])) for m in dedup_out.get("merges", []))
            for m in dedup_out.get("merges", []):
                dry_merged_pg_ids.update(m.get("merged_ids", []))
            summary["queued_duplicate_reviews"] += len(dedup_out.get("queued_reviews", []))
            summary["people_names_inferred"] += len(dedup_out.get("inferred_names", []))
            for m in dedup_out.get("merges", []):
                if len(summary["sample_merged_people"]) < 20:
                    summary["sample_merged_people"].append(m)
            if not dry_run and idx_g % 400 == 0:
                db.flush()

        if not dry_run:
            db.info["_batch_defer_flush"] = False
            db.flush()
            if owns_session:
                db.commit()

        # ── Step 3: Clean & Re-link Parquet Rows + Deduplicate Same-ID & Same-Company People ──
        deduped_id_map: Dict[Any, Dict[str, Any]] = {}
        for row in pq_rows:
            rid = row.get("recruiter_id")
            if rid is None:
                continue
            if rid not in deduped_id_map:
                deduped_id_map[rid] = row
            else:
                summary["people_parquet_dup_ids_removed"] += 1
                if not dry_run:
                    absorb_dict_duplicate_into_dict(deduped_id_map[rid], row, ["duplicate_recruiter_id"])
                else:
                    if compute_completeness_score(row) > compute_completeness_score(deduped_id_map[rid]):
                        deduped_id_map[rid] = row

        cleaned_pq = list(deduped_id_map.values())

        for row in cleaned_pq:
            raw_cid = row.get("company_id")
            raw_cname = row.get("company_name") or row.get("company_name_raw")
            if raw_cid is not None and not str(raw_cid).strip().lstrip("-").isdigit() and not raw_cname:
                raw_cname = str(raw_cid).strip()
            row.setdefault("company_name_raw", raw_cname)

            resolved_comp: Optional[Company] = None
            if raw_cid is not None and str(raw_cid).strip().lstrip("-").isdigit():
                num_cid = int(float(raw_cid))
                canon_cid = cid_redirect.get(num_cid, num_cid)
                resolved_comp = comp_by_id.get(canon_cid)
            if not resolved_comp and row.get("email") and "@" in str(row["email"]):
                edom = extract_email_domain(str(row["email"]))
                resolved_comp = comp_by_domain.get(edom or "") or comp_by_domain.get(registered_domain_apex(edom) or "")
            if not resolved_comp and raw_cname:
                ckey = company_key(str(raw_cname))
                if ckey and ckey in comp_by_key:
                    resolved_comp = comp_by_key[ckey]

            if resolved_comp:
                if row.get("canonical_company_id") != str(resolved_comp.company_id) or str(raw_cid) != str(resolved_comp.company_id):
                    summary["people_unlinked_linked"] += 1
                row["canonical_company_id"] = str(resolved_comp.company_id)
                row["company_id"] = str(resolved_comp.company_id)
                row["company_name"] = resolved_comp.canonical_name or resolved_comp.company_name
            em = row.get("email")
            if em and "@" in str(em):
                row["email_domain"] = extract_email_domain(str(em))
            if row.get("title") and not row.get("title_source"):
                row["title_source"] = row.get("data_source") or "legacy_parquet"

        # Active PG people grouped in memory without redundant PG roundtrip
        active_pg_all = [
            r for r in all_pg_recruiters
            if r.merged_into_id is None and r.recruiter_id not in dry_merged_pg_ids
        ]
        pg_by_rid = {r.recruiter_id: r for r in active_pg_all}
        pg_by_cid = defaultdict(list)
        for r in active_pg_all:
            eff_c = effective_cid_map.get(r.recruiter_id, r.company_id)
            if eff_c:
                pg_by_cid[eff_c].append(r)

        # Index PG recruiters per company by blocking keys for O(N) cross-store lookup
        pg_buckets_by_cid: Dict[int, Dict[str, List[Recruiter]]] = {}
        pg_single_name_by_cid: Dict[int, Dict[str, List[Recruiter]]] = {}
        for cid_k, grp_pg in pg_by_cid.items():
            bmap: Dict[str, List[Recruiter]] = defaultdict(list)
            smap: Dict[str, List[Recruiter]] = defaultdict(list)
            for pg_r in grp_pg:
                for bk in _person_index_keys(pg_r):
                    bmap[bk].append(pg_r)
                p_pg = person_name_parts(pg_r.recruiter_name)
                if p_pg["first"] and not p_pg["last"]:
                    smap[p_pg["first"]].append(pg_r)
            pg_buckets_by_cid[cid_k] = bmap
            if smap:
                pg_single_name_by_cid[cid_k] = smap

        logger.info("Phase 3: Deduplicating and linking %d unique Parquet rows...", len(cleaned_pq))
        # Group Parquet-only rows (excluding rows that mirror an active PG recruiter_id) by canonical company_id
        if not dry_run:
            db.info["_batch_defer_flush"] = True
        pq_kept_rows: List[Dict[str, Any]] = []
        pq_by_cid: Dict[int, List[Dict[str, Any]]] = defaultdict(list)
        cross_absorb_cnt = 0
        for row in cleaned_pq:
            rid_int = None
            try:
                rid_int = int(row.get("recruiter_id"))
            except (TypeError, ValueError):
                pass
            if rid_int is not None and rid_int in pg_by_rid:
                # Mirror canonical PG survivor fields onto the Parquet copy cleanly
                pg_rec = pg_by_rid[rid_int]
                if not dry_run:
                    row["recruiter_name"] = pg_rec.recruiter_name
                    row["email"] = pg_rec.email
                    row["email2"] = pg_rec.email2
                    row["email3"] = pg_rec.email3
                    row["email4"] = pg_rec.email4
                    row["alternate_emails"] = pg_rec.alternate_emails
                    row["phone"] = pg_rec.phone
                    row["phone2"] = pg_rec.phone2
                    row["phone3"] = pg_rec.phone3
                    row["phone4"] = pg_rec.phone4
                    row["alternate_phones"] = pg_rec.alternate_phones
                    row["merged_from"] = getattr(pg_rec, "merged_from", None)
                    row["name_inferred"] = bool(getattr(pg_rec, "name_inferred", False))
                    if pg_rec.company_id:
                        row["company_id"] = str(pg_rec.company_id)
                        row["canonical_company_id"] = str(pg_rec.company_id)
                        if pg_rec.company_id in comp_by_id:
                            row["company_name"] = comp_by_id[pg_rec.company_id].canonical_name or comp_by_id[pg_rec.company_id].company_name
                pq_kept_rows.append(row)
                continue

            canon_cid_i = None
            try:
                if row.get("canonical_company_id"):
                    canon_cid_i = int(float(row["canonical_company_id"]))
            except (TypeError, ValueError):
                pass

            if canon_cid_i is not None and canon_cid_i in pg_by_cid:
                bmap = pg_buckets_by_cid[canon_cid_i]
                cand_pgs: Dict[int, Recruiter] = {}
                for bk in _person_bucket_keys(row):
                    for pg_r in bmap.get(bk, ()):
                        cand_pgs[pg_r.recruiter_id] = pg_r
                smap = pg_single_name_by_cid.get(canon_cid_i)
                if smap:
                    p_row = person_name_parts(row.get("recruiter_name"))
                    if p_row["first"] and p_row["first"] in smap:
                        for pg_r in smap[p_row["first"]]:
                            cand_pgs[pg_r.recruiter_id] = pg_r
                best_pg = None
                best_sc = 0.0
                best_rs: List[str] = []
                for pg_r in list(cand_pgs.values())[:60]:
                    sc, rs = score_duplicate_pair(pg_r, row, assume_same_company=True)
                    if sc > best_sc:
                        best_sc = sc
                        best_pg = pg_r
                        best_rs = rs
                if best_pg and best_sc >= 0.90:
                    summary["people_merged_cross_store"] += 1
                    if len(summary["sample_merged_people"]) < 20:
                        summary["sample_merged_people"].append({
                            "primary_id": best_pg.recruiter_id,
                            "primary_name": best_pg.recruiter_name,
                            "absorbed_parquet_id": rid_int,
                            "absorbed_name": row.get("recruiter_name"),
                            "reasons": best_rs,
                        })
                    if not dry_run:
                        absorb_dict_duplicate_into_pg(db, best_pg, row, best_rs, source="cross_store_backfill")
                        cross_absorb_cnt += 1
                        if cross_absorb_cnt % 400 == 0:
                            db.flush()
                    continue
                if best_pg and 0.70 <= best_sc < 0.90:
                    summary["queued_duplicate_reviews"] += 1
                    if not dry_run:
                        queue_duplicate_review(db, best_pg.recruiter_id, row, best_sc, best_rs, company_id=canon_cid_i)

            if canon_cid_i is not None:
                pq_by_cid[canon_cid_i].append(row)
            else:
                pq_kept_rows.append(row)

        logger.info("Phase 3b: Running O(N) intra-company Parquet dedup across %d company groups...", len(pq_by_cid))
        # Intra-company Parquet-only dedup + last-name inference
        for cid_val, grp_rows in pq_by_cid.items():
            if len(grp_rows) == 1:
                pq_kept_rows.append(grp_rows[0])
                continue
            grp_rows.sort(key=lambda r: (1 if person_name_parts(r.get("recruiter_name"))["last"] else 0, compute_completeness_score(r)), reverse=True)
            survivors: List[Dict[str, Any]] = []
            surv_buckets: Dict[str, List[int]] = defaultdict(list)
            for cand in grp_rows:
                merged_into_existing = False
                cand_keys = _person_bucket_keys(cand)
                cand_idxs = sorted({idx for bk in cand_keys for idx in surv_buckets.get(bk, ())})[:60]
                for idx in cand_idxs:
                    surv = survivors[idx]
                    sc, rs = score_duplicate_pair(surv, cand, assume_same_company=True)
                    if sc >= 0.90:
                        summary["people_merged_parquet"] += 1
                        if len(summary["sample_merged_people"]) < 20:
                            summary["sample_merged_people"].append({
                                "primary_id": surv.get("recruiter_id"),
                                "primary_name": surv.get("recruiter_name"),
                                "absorbed_parquet_id": cand.get("recruiter_id"),
                                "absorbed_name": cand.get("recruiter_name"),
                                "reasons": rs,
                            })
                        if not dry_run:
                            absorb_dict_duplicate_into_dict(surv, cand, rs)
                            for nk in _person_index_keys(surv):
                                if idx not in surv_buckets[nk]:
                                    surv_buckets[nk].append(idx)
                        merged_into_existing = True
                        break
                if not merged_into_existing:
                    new_idx = len(survivors)
                    survivors.append(cand)
                    for bk in _person_index_keys(cand):
                        surv_buckets[bk].append(new_idx)
            pq_kept_rows.extend(survivors)

        logger.info("Phase 3c: Kept %d Parquet rows; inferring missing last names and validating emails...", len(pq_kept_rows))
        # Last-name inference across Parquet rows within each company
        peer_lasts_by_cid: Dict[int, List[str]] = defaultdict(list)
        for r in active_pg_all:
            if r.company_id and r.recruiter_name and len(r.recruiter_name.split()) >= 2:
                peer_lasts_by_cid[r.company_id].append(r.recruiter_name.split()[-1])
        for row in pq_kept_rows:
            cid_s = row.get("canonical_company_id")
            if cid_s and str(cid_s).isdigit() and row.get("recruiter_name") and len(str(row["recruiter_name"]).split()) >= 2:
                peer_lasts_by_cid[int(cid_s)].append(str(row["recruiter_name"]).split()[-1])
        for row in pq_kept_rows:
            name_s = str(row.get("recruiter_name") or "").strip()
            em_s = str(row.get("email") or "").strip()
            cid_s = row.get("canonical_company_id")
            parts = person_name_parts(name_s)
            if parts["first"] and not parts["last"] and em_s and "@" in em_s:
                peers = set(peer_lasts_by_cid.get(int(cid_s), [])) if (cid_s and str(cid_s).isdigit()) else None
                inferred_last, _reason = infer_last_name_from_email(parts["first"], em_s, peer_last_names=peers)
                if inferred_last:
                    new_full = f"{parts['first'].capitalize()} {inferred_last}"
                    summary["people_names_inferred"] += 1
                    if not dry_run:
                        row["recruiter_name"] = new_full
                        row["name_inferred"] = True

        # ── Step 4: Learn Company Patterns (in-memory batch) + Validate All Emails (PG + Parquet) ──
        existing_patterns = set()
        if not dry_run:
            existing_patterns = {
                (p.company_id, (p.domain or "").lower(), p.pattern)
                for p in db.query(CompanyEmailPattern.company_id, CompanyEmailPattern.domain, CompanyEmailPattern.pattern)
                .filter(CompanyEmailPattern.company_id.isnot(None))
                .all()
            }
        new_pattern_objs: List[CompanyEmailPattern] = []
        pg_pattern_updates: List[Tuple[int, str]] = []
        for c in canonical_companies:
            dom = eff_comp_domain.get(c.company_id) or clean_domain_value(c.primary_domain) or clean_domain_value(c.website)
            if not dom:
                continue
            pairs: List[Tuple[str, str]] = []
            for pg_r in pg_by_cid.get(c.company_id, []):
                st = (pg_r.email_status or "").lower()
                if st not in {"invalid", "suspicious", "domain_mismatch"} and pg_r.recruiter_name and pg_r.email and pg_r.email.lower().endswith(f"@{dom}"):
                    pairs.append((pg_r.recruiter_name, pg_r.email))
            for row in pq_by_cid.get(c.company_id, []):
                em_v = str(row.get("email") or "")
                nm_v = str(row.get("recruiter_name") or "")
                st_v = str(row.get("email_status") or "").lower()
                if st_v not in {"invalid", "suspicious", "domain_mismatch"} and nm_v and em_v.lower().endswith(f"@{dom}"):
                    pairs.append((nm_v, em_v))
            if not pairs:
                continue
            pat = detect_pattern_from_pairs(pairs, domain=dom)
            if pat:
                eff_comp_pattern[c.company_id] = pat
                if not dry_run:
                    if c.email_pattern != pat:
                        c.email_pattern = pat
                        if is_pg_bulk:
                            pg_pattern_updates.append((int(c.company_id), pat[:100]))
                    if (c.company_id, dom.lower(), pat) not in existing_patterns:
                        existing_patterns.add((c.company_id, dom.lower(), pat))
                        new_pattern_objs.append(
                            CompanyEmailPattern(
                                company_id=c.company_id,
                                domain=dom.lower(),
                                pattern=pat,
                                verified_example_count=len(pairs),
                                confidence_score=min(99, 70 + len(pairs) * 5),
                                active=True,
                                last_verified_at=datetime.now(timezone.utc),
                            )
                        )
        if is_pg_bulk and pg_pattern_updates:
            pat_stmt = sa_text("""
                UPDATE companies AS c
                SET email_pattern = u.pat
                FROM UNNEST(CAST(:cids AS INTEGER[]), CAST(:pats AS VARCHAR[])) AS u(cid, pat)
                WHERE c.company_id = u.cid
            """)
            for i in range(0, len(pg_pattern_updates), 1000):
                ch = pg_pattern_updates[i : i + 1000]
                db.execute(pat_stmt, {"cids": [x[0] for x in ch], "pats": [x[1] for x in ch]})
        if not dry_run and new_pattern_objs:
            db.add_all(new_pattern_objs)
            db.flush()

        # Validate using pre-computed MX resolver (`effective_mx` from Step 0b)
        def _apply_validation(em: Optional[str], pname: Optional[str], comp: Optional[Company], raw_comp_name: Optional[str], cur_status: Optional[str]) -> EmailValidationReport:
            dom = extract_email_domain(em or "") if em else ""
            mx_res_val = effective_mx(dom) if (effective_mx is not None and dom) else None
            use_resolver = (lambda _d, _v=mx_res_val: _v) if mx_res_val is not None else None
            return validate_recruiter_email(
                em,
                person_name=pname,
                company_name=(comp.canonical_name or comp.company_name) if comp else raw_comp_name,
                company_domain=(eff_comp_domain.get(comp.company_id) or comp.primary_domain) if comp else None,
                company_email_pattern=(eff_comp_pattern.get(comp.company_id) or comp.email_pattern) if comp else None,
                existing_status=cur_status,
                check_mx=use_resolver is not None,
                mx_resolver=use_resolver,
            )

        print(f"[migration] Phase 4: Validating emails across {len(active_pg_all)} PG + {len(pq_kept_rows)} Parquet rows ({_t.time()-t_start:.1f}s)...", flush=True)
        if not dry_run:
            db.info["_batch_defer_flush"] = False
            if is_pg_bulk:
                # Commit any Step 3 cross-store merges before bulk validation UNNEST update
                db.flush()
                if owns_session:
                    db.commit()
        # Validate PG records
        validated_pg_ids = set()
        pg_val_updates = []
        for r in active_pg_all:
            eff_c = effective_cid_map.get(r.recruiter_id, r.company_id)
            comp_obj = comp_by_id.get(eff_c) if eff_c else None
            rep = _apply_validation(r.email, r.recruiter_name, comp_obj, getattr(r, "company_name_raw", None), r.email_status)
            validated_pg_ids.add(r.recruiter_id)
            bucket = rep.email_status if rep.email_status in summary["email_counts"] else "unverified"
            summary["email_counts"][bucket] += 1
            if rep.email_status in ("invalid", "suspicious", "domain_mismatch") and len(summary["flagged_email_samples"]) < 25:
                summary["flagged_email_samples"].append({
                    "recruiter_id": r.recruiter_id,
                    "name": r.recruiter_name,
                    "email": r.email,
                    "status": rep.email_status,
                    "reason": rep.reason,
                    "suggested_email": rep.suggested_email,
                })
            if not dry_run:
                edom_v = extract_email_domain(r.email or "")
                if is_pg_bulk:
                    if r in db:
                        db.expunge(r)
                r.email_status = rep.email_status
                r.email_confidence = rep.email_confidence
                r.is_deliverable = rep.is_deliverable
                r.suggested_email = rep.suggested_email
                r.email_validation_reason = rep.reason
                r.email_domain = edom_v
                r.completeness_score = compute_completeness_score(r)
                if is_pg_bulk:
                    pg_val_updates.append((
                        int(r.recruiter_id),
                        (rep.email_status or "unverified")[:50],
                        int(rep.email_confidence or 0),
                        bool(rep.is_deliverable),
                        rep.suggested_email[:255] if rep.suggested_email else None,
                        rep.reason,
                        edom_v[:255] if edom_v else None,
                        int(r.completeness_score or 0),
                    ))
        if is_pg_bulk and pg_val_updates:
            print(f"[migration] Phase 4a: Bulk-updating {len(pg_val_updates)} PG recruiter validations via UNNEST...", flush=True)
            _pg_bulk_update_recruiter_validation(db, pg_val_updates)

        # Validate Parquet records
        for row in pq_kept_rows:
            cid_s = row.get("canonical_company_id")
            comp_obj = comp_by_id.get(int(cid_s)) if (cid_s and str(cid_s).isdigit()) else None
            rep = _apply_validation(
                row.get("email"),
                row.get("recruiter_name"),
                comp_obj,
                row.get("company_name_raw") or row.get("company_name"),
                row.get("email_status"),
            )
            rid_i = None
            try:
                rid_i = int(row.get("recruiter_id"))
            except (TypeError, ValueError):
                pass
            if rid_i not in validated_pg_ids:
                bucket = rep.email_status if rep.email_status in summary["email_counts"] else "unverified"
                summary["email_counts"][bucket] += 1
                if rep.email_status in ("invalid", "suspicious", "domain_mismatch") and len(summary["flagged_email_samples"]) < 25:
                    summary["flagged_email_samples"].append({
                        "recruiter_id": row.get("recruiter_id"),
                        "name": row.get("recruiter_name"),
                        "email": row.get("email"),
                        "status": rep.email_status,
                        "reason": rep.reason,
                        "suggested_email": rep.suggested_email,
                    })
            if not dry_run:
                row["email_status"] = rep.email_status
                row["email_confidence"] = rep.email_confidence
                row["is_deliverable"] = rep.is_deliverable
                row["deliverability_status"] = "verified" if rep.is_deliverable else rep.email_status
                row["suggested_email"] = rep.suggested_email
                row["email_validation_reason"] = rep.reason
                row["email_domain"] = extract_email_domain(str(row.get("email") or ""))
                row["completeness_score"] = compute_completeness_score(row)

        if dry_run:
            db.rollback()
        else:
            db.commit()
            if pq_file.exists():
                _write_parquet_atomic(pq_file, pq_kept_rows, pq_cols, source_parquet_path=source_pq)
            ensure_canonical_indexes(bind, include_unique_constraints=True)
            try:
                from app.services.recruiter_store import recruiter_store
                from app.routes.analytics import analytics_cache
                recruiter_store.reload()
                analytics_cache.clear()
            except Exception:
                pass

        return summary
    finally:
        if owns_session:
            db.close()


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
    parser = argparse.ArgumentParser(description="Canonicalize companies, dedupe people, and validate emails.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--dry-run", action="store_true", help="Inspect and report changes without mutating DB or Parquet.")
    group.add_argument("--apply", action="store_true", help="Backup Parquet, apply canonicalization & dedup, and commit.")
    parser.add_argument("--skip-mx", action="store_true", help="Skip live DNS MX lookups (fast offline validation).")
    parser.add_argument("--parquet-path", type=str, default=None, help="Override path to recruiters_full.parquet.")
    args = parser.parse_args()

    res = run_migration(
        dry_run=args.dry_run,
        apply=args.apply,
        skip_mx=args.skip_mx,
        parquet_path=Path(args.parquet_path) if args.parquet_path else None,
    )
    print(json.dumps(res, indent=2, default=str))


if __name__ == "__main__":
    main()
