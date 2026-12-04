import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, text


def resolve_database_url():
    env_url = os.getenv("DATABASE_URL")
    if env_url:
        return env_url

    env_path = Path(__file__).resolve().parents[1] / ".env"
    if env_path.exists():
        load_dotenv(env_path, override=False)
        env_url = os.getenv("DATABASE_URL")
        if env_url:
            return env_url

    return None

def create_performance_indexes():
    db_url = resolve_database_url()
    if not db_url:
        print("DATABASE_URL not found in environment or backend/.env")
        return

    if db_url.startswith("postgresql://"):
        db_url = db_url.replace("postgresql://", "postgresql+psycopg://", 1)

    print("Connecting to DB to install performance indexes...")
    engine = create_engine(db_url)
    
    with engine.begin() as conn:
        # 1. Enable pg_trgm extension for fast string matching
        print("Enabling pg_trgm extension...")
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
        
        # 2. Standard location and specialization indexes
        print("Creating location and specialization indexes...")
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_location ON recruiters (location)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_companies_location ON companies (location)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_specialization ON recruiters (specialization)"))
        
        # 3. Trigram GIN indexes for fast fuzzy searching / ILIKE matching
        print("Creating GIN trigram indexes for name and company search...")
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_trgm_name ON recruiters USING gin (recruiter_name gin_trgm_ops)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_companies_trgm_name ON companies USING gin (company_name gin_trgm_ops)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_trgm_spec ON recruiters USING gin (specialization gin_trgm_ops)"))
        
        # 4. Indexes for filtering and sorting
        print("Creating indexes for filtering and sorting...")
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_is_active ON recruiters (is_active)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_created_at ON recruiters (created_at DESC NULLS LAST)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_state ON recruiters (state)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_company_id ON recruiters (company_id)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_completeness_score ON recruiters (completeness_score DESC NULLS LAST)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_data_source ON recruiters (data_source)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_updated_at ON recruiters (updated_at DESC NULLS LAST)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_page_visits_visited_at ON page_visits (visited_at DESC)"))

        # 5. Campaign engine hot paths: SSE progress GROUP BY, bridge task polling, timeout sweep
        print("Creating campaign engine indexes...")
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_campaign_recruiters_campaign_status ON campaign_recruiters (campaign_id, status)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_email_logs_campaign_log ON email_logs (campaign_id, log_id)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_email_logs_bridge_pending ON email_logs (status, sent_via, sending_at)"))

        # 6. Critical performance & functional lookup indexes
        print("Creating functional email and review status indexes...")
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_lower_email ON recruiters (LOWER(email))"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_needs_review ON recruiters (needs_review)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_email_status ON recruiters (email_status)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_email_domain ON recruiters (email_domain)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_norm_name ON recruiters (normalized_recruiter_name)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_trgm_title ON recruiters USING gin (title gin_trgm_ops)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_companies_normalized_key ON companies (normalized_key)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_companies_normalized_stem ON companies (normalized_stem)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_companies_lower_domain ON companies (LOWER(primary_domain))"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_companies_trgm_canonical ON companies USING gin (canonical_name gin_trgm_ops)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_companies_trgm_stem ON companies USING gin (normalized_stem gin_trgm_ops)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_company_aliases_company_id ON company_aliases (company_id)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_company_aliases_norm ON company_aliases (normalized_alias)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_company_aliases_trgm_alias ON company_aliases USING gin (alias gin_trgm_ops)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_recruiters_source_job_id ON recruiters (source_job_id)"))

        # 7. Data Quality & Identity Resolution 2.0 Composite Indexes
        print("Creating Data Quality 2.0 composite indexes...")
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_audit_entity_time ON data_change_audits (entity_type, entity_id, created_at)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_contact_hist_person_time ON person_contact_history (person_identity_id, created_at)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_field_obs_entity_time ON field_observations (entity_type, entity_id, observed_at)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_dissimilarity_pair ON dissimilarity_blocklist (entity_type, entity_a_id, entity_b_id)"))
        # 8. Scout Telemetry, Device & Staging Performance Indexes
        print("Creating Scout telemetry and staging indexes...")
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_extension_devices_owner ON extension_devices (owner_user_id)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_extension_devices_last_seen ON extension_devices (last_seen_at DESC NULLS LAST)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_extension_heartbeats_owner ON extension_heartbeats (owner_user_id)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_extension_sub_logs_owner ON extension_submission_logs (owner_user_id)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_ext_disc_events_owner ON extension_discovery_events (owner_user_id)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_ext_disc_events_action ON extension_discovery_events (db_action)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_disc_staging_owner ON discovery_staging (owner_user_id)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_resolved_persons_owner ON resolved_persons (owner_user_id)"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS idx_scout_inst_user ON scout_installations (user_id)"))

        print("All indexes created successfully!")

if __name__ == "__main__":
    create_performance_indexes()
