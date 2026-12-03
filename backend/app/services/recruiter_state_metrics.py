"""Recruiter quality and US-state distribution measured from one local snapshot."""

import gzip
import json
import logging
import re
import threading
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from ..utils.state_normalizer import ABBR_MAP

logger = logging.getLogger("talentops.analytics.states")
US_CODES_SQL = ", ".join(f"'{code}'" for code in sorted(ABBR_MAP))
DIRECT_SOURCES = {"state_column", "recruiter_state_col", "abbreviation_exact_match",
                  "explicit", "direct", "manual", "manual_entry"}
TEXT_SOURCES = {"recruiter_location", "company_location", "notes", "review_reason",
                "metadata_json", "raw_data", "location_parsed", "location_text_inference"}
DERIVED_SOURCES = {"inferred", "area_code_inference", "colleague_consensus", "canadian_area_code",
                   "nanp_phone_area_code", "corporate_domain_knowledge", "final_updated_sheet_raw_parse"}
DERIVED_PREFIXES = ("company_", "email_domain", "domain_", "enricher:", "location_",
                    "local_workbook_", "companies_state_workbook", "auto_applied_review_queue_")
CACHE_DIR = Path(__file__).resolve().parents[2] / "data" / "archive_shards"


def aggregate_recruiters(connection):
    """Aggregate a DuckDB or SQLite recruiters relation, including rows with no valid code."""
    columns = {col[0] for col in connection.execute("SELECT * FROM recruiters LIMIT 0").description}
    if "state" not in columns:
        raise ValueError("Recruiter snapshot has no state column")
    source = "LOWER(TRIM(state_source))" if "state_source" in columns else "NULL"

    def column(name):
        return name if name in columns else "NULL"

    rows = connection.execute(f"""
        SELECT CASE WHEN UPPER(TRIM(state)) IN ({US_CODES_SQL}) THEN UPPER(TRIM(state)) END AS code,
               {source} AS provenance, COUNT(*),
               COUNT(NULLIF(TRIM({column('email')}), '')), COUNT(NULLIF(TRIM({column('phone')}), '')),
               COUNT({column('company_id')}), COUNT(CASE WHEN {column('needs_review')} THEN 1 END),
               COUNT(CASE WHEN NULLIF(TRIM({column('email')}), '') NOT LIKE '%@missing.local%' THEN 1 END),
               COUNT(CASE WHEN COALESCE({column('is_active')}, TRUE) THEN 1 END),
               COUNT(CASE WHEN {column('completeness_score')} < 50 THEN 1 END)
        FROM recruiters GROUP BY 1, 2
    """).fetchall()

    distribution = Counter()
    breakdown = Counter()
    total = emails = phones = companies = review = contact_emails = active = low_quality = 0
    for code, provenance, count, with_email, with_phone, linked, flagged, contacts, active_rows, low_rows in rows:
        contact_emails += contacts
        total += count
        emails += with_email
        phones += with_phone
        companies += linked
        review += flagged
        active += active_rows
        low_quality += low_rows
        if code is None:
            continue
        distribution[code] += count
        tag = (provenance or "").replace(" ", "_")
        if tag in DIRECT_SOURCES:
            breakdown["explicit"] += count
        elif tag in TEXT_SOURCES or tag in DERIVED_SOURCES or tag.startswith(DERIVED_PREFIXES):
            breakdown["inferred"] += count
            if tag in TEXT_SOURCES:
                breakdown["text"] += count
            elif tag.startswith("company_majority_state"):
                breakdown["majority"] += count
            elif tag == "company_state":
                breakdown["company"] += count
            elif tag.startswith(("email_domain", "domain_")) or tag == "corporate_domain_knowledge":
                breakdown["domain"] += count

    known = sum(distribution.values())
    company_field = "company_id" in columns
    phone_field = "phone" in columns
    email_field = "email" in columns
    review_field = "needs_review" in columns
    active_field = "is_active" in columns
    quality_field = "completeness_score" in columns

    total_companies = None
    if company_field:
        total_companies = connection.execute("""
            SELECT COUNT(DISTINCT TRIM(CAST(company_id AS VARCHAR)))
            FROM recruiters
            WHERE company_id IS NOT NULL
              AND TRIM(CAST(company_id AS VARCHAR)) != ''
              AND LOWER(TRIM(CAST(company_id AS VARCHAR))) NOT IN
                  ('need to fill data', 'unknown', 'n/a', 'na', 'none', 'null', 'missing',
                   'missing.local', 'independent staffing')
              AND LOWER(TRIM(CAST(company_id AS VARCHAR))) NOT LIKE '%is becoming%'
              AND INSTR(CAST(company_id AS VARCHAR), '|') = 0
        """).fetchone()[0]

    def percent(value):
        return round(100 * value / total, 1) if total else 0

    duplicate_groups = None
    if "phone" in columns:
        duplicate_groups = connection.execute("""
            SELECT COUNT(*) FROM (SELECT phone FROM recruiters WHERE NULLIF(TRIM(phone), '') IS NOT NULL
                                  GROUP BY phone HAVING COUNT(*) > 1) AS duplicate_phones
        """).fetchone()[0]
    return {
        "total_recruiters": total, "total_companies": total_companies,
        "active_recruiters": active if active_field else total,
        "inactive_recruiters": total - active if active_field else 0,
        "low_quality_count": low_quality if quality_field else None,
        "with_email_count": emails if email_field else None,
        "with_phone_count": phones if phone_field else None,
        "known_state_count": known, "unknown_state_count": total - known,
        "explicit_state_count": breakdown["explicit"], "inferred_state_count": breakdown["inferred"],
        "unprovenanced_state_count": known - breakdown["explicit"] - breakdown["inferred"],
        "company_state_count": breakdown["company"], "company_majority_state_count": breakdown["majority"],
        "domain_state_count": breakdown["domain"], "text_inferred_state_count": breakdown["text"],
        "states_covered": len(distribution), "state_coverage": percent(known), "missing_state_count": total - known,
        "state_distribution": [{"state": code, "count": count} for code, count in
                               sorted(distribution.items(), key=lambda item: (-item[1], item[0]))],
        "email_coverage": percent(emails) if email_field else None,
        "phone_coverage": percent(phones) if phone_field else None,
        "company_coverage": percent(companies) if company_field else None,
        "needs_review_count": review if review_field else None,
        "needs_review_percent": percent(review) if review_field else None,
        "duplicate_risk_count": duplicate_groups,
        "contact_email_count": contact_emails if email_field else None,
        "missing_email_count": total - emails if email_field else None,
        "missing_phone_count": total - phones if phone_field else None,
        "missing_company_count": total - companies if company_field else None,
        "quality_score": percent(emails * .4 + phones * .2 + companies * .2 + known * .2)
                         if email_field and phone_field and company_field else None,
    }


def _recruiter_shards(directory):
    # The offline cache names all five export types by manifest ID and hash.
    # Identify master recruiter exports by their schema, never by their position.
    paths = []
    for path in directory.glob("*.jsonl.gz"):
        if not re.fullmatch(r"\d+_[a-f0-9]{16}\.jsonl\.gz", path.name):
            continue
        with gzip.open(path, "rt", encoding="utf-8") as source:
            first = source.readline()
        if first and {"recruiter_id", "recruiter_name", "state"} <= json.loads(first).keys():
            paths.append(str(path))
    return paths


def read_local_metrics(parquet_path, cache_dir):
    import duckdb

    with duckdb.connect(config={"autoinstall_known_extensions": "false"}) as conn:
        try:
            from .archive_shard_sync import sync_recruiter_shards_from_storage
            sync_recruiter_shards_from_storage(Path(cache_dir))
        except Exception as sync_err:
            logger.debug("Metrics archive shard sync note: %s", sync_err)

        paths = _recruiter_shards(cache_dir)
        if paths:
            # Overlapping exports can contain a previous version of the same recruiter.
            # Read only the reporting fields and prefer the highest numeric manifest ID.
            conn.execute("""
                CREATE TEMP TABLE recruiters AS
                SELECT * EXCLUDE (filename) FROM read_json(?, format='newline_delimited', filename=true,
                    columns={recruiter_id:'BIGINT', state:'VARCHAR', state_source:'VARCHAR',
                             email:'VARCHAR', phone:'VARCHAR', company_id:'VARCHAR', needs_review:'BOOLEAN',
                             is_active:'BOOLEAN', completeness_score:'DOUBLE'})
                WHERE CASE WHEN recruiter_id IS NULL THEN error('Missing recruiter ID in local shard') ELSE true END
                QUALIFY ROW_NUMBER() OVER (
                    PARTITION BY recruiter_id
                    ORDER BY CAST(regexp_extract(filename, '([0-9]+)_[a-f0-9]{16}[.]jsonl[.]gz$',
                                                 1) AS BIGINT) DESC
                ) = 1
            """, [paths])
            return {**aggregate_recruiters(conn), "data_source": "local_archive"}

        if parquet_path.is_file():
            try:
                conn.read_parquet(str(parquet_path)).create_view("recruiters")
                return {**aggregate_recruiters(conn), "data_source": "parquet"}
            except (duckdb.Error, ValueError) as exc:
                logger.warning("Local recruiter Parquet is unreadable: %s", exc)
                conn.execute("DROP VIEW IF EXISTS recruiters")

        raise FileNotFoundError("No local recruiter snapshot is available")


def _measure():
    from .recruiter_store import _find_parquet_file

    try:
        return read_local_metrics(Path(_find_parquet_file()), CACHE_DIR)
    except Exception as exc:
        from ..database import engine
        if engine.dialect.name != "sqlite":
            raise
        logger.warning("Using configured local SQLite recruiter source: %s", exc)
        raw = engine.raw_connection()
        try:
            return {**aggregate_recruiters(raw), "data_source": "sqlite"}
        finally:
            raw.close()


_lock = threading.Lock()
_snapshot = None
_next_check = 0.0


def get_recruiter_metrics():
    global _snapshot, _next_check
    with _lock:
        if _snapshot is None or time.monotonic() >= _next_check:
            try:
                _snapshot = {**_measure(), "is_stale": False, "generated_at": datetime.now(timezone.utc).isoformat()}
            except Exception as exc:
                logger.warning("US state analytics unavailable: %s", exc)
                if _snapshot and _snapshot.get("state_distribution") is not None:
                    _snapshot = {**_snapshot, "is_stale": True}
                else:
                    _snapshot = {"data_source": "unavailable", "is_stale": False, "state_distribution": None, "generated_at": None}
            _next_check = time.monotonic() + 60
        return _snapshot


def invalidate_recruiter_metrics():
    global _next_check
    with _lock:
        _next_check = 0.0
