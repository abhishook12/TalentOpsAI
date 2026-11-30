"""Idempotent schema & index synchronization for PostgreSQL and SQLite."""
from __future__ import annotations

import logging
from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine

logger = logging.getLogger("talentops.schema_sync")


def _ensure_table_columns(conn, dialect: str, table_name: str, existing_cols: set[str], col_defs: dict[str, str]) -> list[str]:
    added = []
    for col, col_type in col_defs.items():
        if col in existing_cols:
            continue
        if dialect == "postgresql":
            conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN IF NOT EXISTS {col} {col_type}"))
        else:
            # Strip PostgreSQL-specific syntax like REFERENCES or ON DELETE cleanly on SQLite if needed
            sqlite_type = col_type.split("REFERENCES")[0].strip()
            conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col} {sqlite_type}"))
        added.append(col)
    return added


def ensure_canonical_schema(db_engine: Engine) -> dict:
    """Create missing tables and columns idempotently on PostgreSQL or SQLite."""
    from ..database import Base
    from ..models import models, data_quality_models  # noqa: F401

    report = {"dialect": db_engine.dialect.name, "added_columns": {}, "indexes_created": []}
    Base.metadata.create_all(bind=db_engine)

    insp = inspect(db_engine)
    dialect = db_engine.dialect.name

    with db_engine.begin() as conn:
        if insp.has_table("companies"):
            cols = {c["name"] for c in insp.get_columns("companies")}
            added = _ensure_table_columns(conn, dialect, "companies", cols, {
                "normalized_key": "VARCHAR(255)",
                "normalized_stem": "VARCHAR(255)",
            })
            if added:
                report["added_columns"]["companies"] = added

        if insp.has_table("company_aliases"):
            cols = {c["name"] for c in insp.get_columns("company_aliases")}
            added = _ensure_table_columns(conn, dialect, "company_aliases", cols, {
                "company_id": "INTEGER REFERENCES companies(company_id) ON DELETE CASCADE",
                "alias": "VARCHAR(255)",
                "normalized_alias": "VARCHAR(255)",
            })
            if added:
                report["added_columns"]["company_aliases"] = added
            if dialect == "postgresql":
                # Allow aliases directly bound to companies.company_id without requiring company_master_id
                conn.execute(text("ALTER TABLE company_aliases ALTER COLUMN company_master_id DROP NOT NULL"))

        if insp.has_table("recruiters"):
            cols = {c["name"] for c in insp.get_columns("recruiters")}
            added = _ensure_table_columns(conn, dialect, "recruiters", cols, {
                "company_name_raw": "VARCHAR(255)",
                "email_domain": "VARCHAR(255)",
                "title_source": "VARCHAR(100)",
                "is_deliverable": "BOOLEAN DEFAULT FALSE",
                "name_inferred": "BOOLEAN DEFAULT FALSE",
                "suggested_email": "VARCHAR(255)",
                "email_validation_reason": "TEXT",
                "merged_from": "TEXT",
            })
            if added:
                report["added_columns"]["recruiters"] = added

    return report


def ensure_canonical_indexes(db_engine: Engine, include_unique_constraints: bool = False) -> list[str]:
    """Create search, normalization, trigram, and optional partial unique indexes idempotently."""
    created: list[str] = []
    dialect = db_engine.dialect.name
    insp = inspect(db_engine)

    with db_engine.begin() as conn:
        if dialect == "postgresql":
            try:
                conn.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
            except Exception as ex:
                logger.warning("Could not create pg_trgm extension: %s", ex)

        base_indexes = [
            ("idx_companies_normalized_key", "CREATE INDEX IF NOT EXISTS idx_companies_normalized_key ON companies (normalized_key)"),
            ("idx_companies_normalized_stem", "CREATE INDEX IF NOT EXISTS idx_companies_normalized_stem ON companies (normalized_stem)"),
            ("idx_companies_lower_domain", "CREATE INDEX IF NOT EXISTS idx_companies_lower_domain ON companies (LOWER(primary_domain))"),
            ("idx_company_aliases_company_id", "CREATE INDEX IF NOT EXISTS idx_company_aliases_company_id ON company_aliases (company_id)"),
            ("idx_company_aliases_norm", "CREATE INDEX IF NOT EXISTS idx_company_aliases_norm ON company_aliases (normalized_alias)"),
            ("idx_recruiters_email_domain", "CREATE INDEX IF NOT EXISTS idx_recruiters_email_domain ON recruiters (email_domain)"),
            ("idx_recruiters_company_active", "CREATE INDEX IF NOT EXISTS idx_recruiters_company_active ON recruiters (company_id, is_active, merged_into_id)"),
        ]

        if dialect == "postgresql":
            base_indexes.extend([
                ("idx_companies_trgm_canonical", "CREATE INDEX IF NOT EXISTS idx_companies_trgm_canonical ON companies USING gin (canonical_name gin_trgm_ops)"),
                ("idx_companies_trgm_stem", "CREATE INDEX IF NOT EXISTS idx_companies_trgm_stem ON companies USING gin (normalized_stem gin_trgm_ops)"),
                ("idx_company_aliases_trgm_alias", "CREATE INDEX IF NOT EXISTS idx_company_aliases_trgm_alias ON company_aliases USING gin (alias gin_trgm_ops)"),
                ("idx_recruiters_trgm_title", "CREATE INDEX IF NOT EXISTS idx_recruiters_trgm_title ON recruiters USING gin (title gin_trgm_ops)"),
                ("idx_recruiters_trgm_name", "CREATE INDEX IF NOT EXISTS idx_recruiters_trgm_name ON recruiters USING gin (recruiter_name gin_trgm_ops)"),
                ("idx_companies_trgm_name", "CREATE INDEX IF NOT EXISTS idx_companies_trgm_name ON companies USING gin (company_name gin_trgm_ops)"),
            ])

        if include_unique_constraints:
            if dialect == "postgresql":
                base_indexes.extend([
                    (
                        "uq_companies_active_normalized_key",
                        "CREATE UNIQUE INDEX IF NOT EXISTS uq_companies_active_normalized_key ON companies (normalized_key) WHERE merged_into_id IS NULL AND is_active = TRUE AND normalized_key IS NOT NULL AND normalized_key != ''",
                    ),
                    (
                        "uq_companies_active_primary_domain",
                        "CREATE UNIQUE INDEX IF NOT EXISTS uq_companies_active_primary_domain ON companies (LOWER(primary_domain)) WHERE merged_into_id IS NULL AND is_active = TRUE AND primary_domain IS NOT NULL AND primary_domain != ''",
                    ),
                    (
                        "uq_company_aliases_company_norm",
                        "CREATE UNIQUE INDEX IF NOT EXISTS uq_company_aliases_company_norm ON company_aliases (company_id, normalized_alias) WHERE company_id IS NOT NULL AND normalized_alias IS NOT NULL",
                    ),
                ])
            else:
                base_indexes.extend([
                    (
                        "uq_companies_active_normalized_key",
                        "CREATE UNIQUE INDEX IF NOT EXISTS uq_companies_active_normalized_key ON companies (normalized_key) WHERE merged_into_id IS NULL AND is_active = 1 AND normalized_key IS NOT NULL AND normalized_key != ''",
                    ),
                    (
                        "uq_companies_active_primary_domain",
                        "CREATE UNIQUE INDEX IF NOT EXISTS uq_companies_active_primary_domain ON companies (LOWER(primary_domain)) WHERE merged_into_id IS NULL AND is_active = 1 AND primary_domain IS NOT NULL AND primary_domain != ''",
                    ),
                    (
                        "uq_company_aliases_company_norm",
                        "CREATE UNIQUE INDEX IF NOT EXISTS uq_company_aliases_company_norm ON company_aliases (company_id, normalized_alias) WHERE company_id IS NOT NULL AND normalized_alias IS NOT NULL",
                    ),
                ])

        for name, ddl in base_indexes:
            if "company_aliases" in name and not insp.has_table("company_aliases"):
                continue
            try:
                conn.execute(text(ddl))
                created.append(name)
            except Exception as ex:
                logger.warning("Index %s creation warning: %s", name, ex)

    return created
