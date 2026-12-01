from datetime import timezone
import datetime
from sqlalchemy import Column, Integer, String, Boolean, Numeric, Date, Text, ForeignKey, TIMESTAMP, JSON, DateTime, UniqueConstraint, event
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from ..database import Base

class VisitorSession(Base):
    __tablename__ = "visitor_sessions"
    session_id          = Column(String(64), primary_key=True, index=True)
    user_email          = Column(String(150), nullable=True, index=True)
    ip_address          = Column(String(60), nullable=True)
    city                = Column(String(100), nullable=True)
    country             = Column(String(100), nullable=True)
    browser             = Column(String(100), nullable=True)
    os                  = Column(String(100), nullable=True)
    device              = Column(String(100), nullable=True)
    started_at          = Column(TIMESTAMP, server_default=func.now(), index=True)
    ended_at            = Column(TIMESTAMP, server_default=func.now())
    last_activity       = Column(TIMESTAMP, server_default=func.now())
    session_score       = Column(String(50), nullable=True)
    total_page_views    = Column(Integer, default=0)
    total_actions       = Column(Integer, default=0)
    total_searches      = Column(Integer, default=0)
    total_clicks        = Column(Integer, default=0)
    total_errors        = Column(Integer, default=0)
    idle_time_seconds   = Column(Integer, default=0)
    
    anonymous_id        = Column(String(64), index=True, nullable=True)
    screen_size         = Column(String(50), nullable=True)
    timezone            = Column(String(100), nullable=True)
    referrer            = Column(String(500), nullable=True)
    user_agent          = Column(String(300), nullable=True)
    current_page        = Column(String(255), nullable=True)
    previous_page       = Column(String(255), nullable=True)
    status              = Column(String(20), default="Active") # Active, Idle, Ended

class PageVisit(Base):
    __tablename__ = "page_visits"
    id            = Column(Integer, primary_key=True, index=True)
    page          = Column(String(100), nullable=False)    # e.g. "Dashboard"
    path          = Column(String(100), nullable=False)    # e.g. "/"
    user_email    = Column(String(150), nullable=True, index=True)     # logged-in user email
    session_id    = Column(String(64),  nullable=True, index=True)     # browser session UUID
    time_on_page  = Column(Integer,     nullable=True)     # seconds spent on previous page
    user_agent    = Column(String(300), nullable=True)     # browser UA string
    ip_address    = Column(String(60),  nullable=True)     # client IP from request
    visited_at    = Column(TIMESTAMP, server_default=func.now(), index=True)

class ActionLog(Base):
    __tablename__ = "action_logs"
    id             = Column(Integer, primary_key=True, index=True)
    user_email     = Column(String(150), nullable=True)
    session_id     = Column(String(64), nullable=True, index=True)
    action_type    = Column(String(100), nullable=False)
    details        = Column(Text, nullable=True)
    status         = Column(String(50), default="success") # success, failed
    ip_address     = Column(String(60), nullable=True)
    created_at     = Column(TIMESTAMP, server_default=func.now(), index=True)

class RepairLog(Base):
    __tablename__ = "repair_logs"
    id            = Column(Integer, primary_key=True, index=True)
    entity_type   = Column(String(50), nullable=False, index=True) # "Recruiter" or "Company"
    entity_id     = Column(Integer, nullable=False, index=True)
    field_name    = Column(String(100), nullable=False)
    old_value     = Column(Text, nullable=True)
    new_value     = Column(Text, nullable=True)
    confidence    = Column(Integer, default=100)
    evidence      = Column(Text, nullable=True)
    source        = Column(String(100), nullable=True) # e.g. "DomainIntelligence", "DeduplicationEngine"
    created_at    = Column(TIMESTAMP, server_default=func.now(), index=True)


class Company(Base):
    __tablename__ = "companies"
    company_id   = Column(Integer, primary_key=True, index=True)
    user_id      = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), nullable=True, index=True)
    company_name = Column(String(255), nullable=False, index=True)
    normalized_company_name = Column(String(255), index=True, nullable=True)
    normalized_key = Column(String(255), index=True, nullable=True)
    normalized_stem = Column(String(255), index=True, nullable=True)
    industry     = Column(String(100))
    location     = Column(String(150))
    state        = Column(String(2), index=True)
    website      = Column(String(255))
    primary_domain = Column(String(255), index=True, nullable=True)
    canonical_name = Column(String(255), nullable=True)
    logo_url       = Column(String(500), nullable=True)
    logo_source    = Column(String(100), nullable=True)
    identity_confidence = Column(Integer, default=0)
    verification_status = Column(String(50), default="unverified")
    last_verified_at = Column(TIMESTAMP, nullable=True)
    linkedin_url = Column(String(255), nullable=True)
    email_pattern= Column(String(150))
    notes        = Column(Text)
    is_active    = Column(Boolean, default=True, index=True)
    is_tracked   = Column(Boolean, default=False, index=True)
    data_source  = Column(String(100), default="manual")
    trust_score  = Column(Integer, default=100)
    source_job_id = Column(String(36), index=True, nullable=True)
    raw_data     = Column(Text, nullable=True)     # Original uploaded row (JSON string)
    metadata_json= Column(Text, nullable=True)     # Extra dynamic attributes (JSON string)
    tags         = Column(Text, nullable=True)     # Comma-separated tags or JSON list
    created_at   = Column(TIMESTAMP, server_default=func.now(), index=True)
    updated_at   = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now(), index=True)
    
    completeness_score = Column(Integer, default=0)
    quality_flags = Column(Text, default="[]") # JSON list
    merged_into_id = Column(Integer, ForeignKey("companies.company_id", ondelete="SET NULL"), nullable=True, index=True)
    canonical_id = Column(Integer, ForeignKey("companies.company_id", ondelete="SET NULL"), nullable=True, index=True)

    recruiters   = relationship("Recruiter", foreign_keys="[Recruiter.company_id]", back_populates="company")
    submissions  = relationship("Submission", back_populates="company")
    email_patterns = relationship("CompanyEmailPattern", backref="company", cascade="all, delete-orphan")
    phones         = relationship("RecruiterPhone", backref="company_ref", cascade="all, delete-orphan")
    locations      = relationship("RecruiterLocation", backref="company_ref", cascade="all, delete-orphan")


@event.listens_for(Company, "before_insert")
def auto_populate_company_logo(mapper, connection, target):
    """Populate clean domain metadata and favicon fallback without corrupting suffixes into domains."""
    from ..utils.company_identity import clean_domain_value, company_key

    dom = clean_domain_value(target.primary_domain) or clean_domain_value(target.website)
    if dom:
        target.primary_domain = dom
        if not target.website:
            target.website = f"https://{dom}"
    else:
        # Clear accidental free-mail/invalid domain values placed in primary_domain
        if target.primary_domain and clean_domain_value(target.primary_domain) is None:
            target.primary_domain = None

    if not target.logo_url or str(target.logo_url).strip() == "":
        fallback_dom = dom
        if not fallback_dom and target.company_name:
            c_key = company_key(target.company_name)
            if len(c_key) >= 3 and not c_key.isdigit():
                fallback_dom = f"{c_key}.com"
        if fallback_dom:
            target.logo_url = f"https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=http://{fallback_dom}&size=128"
            if not target.logo_source:
                target.logo_source = "auto_system_listener"



class Vendor(Base):
    __tablename__ = "vendors"
    vendor_id    = Column(Integer, primary_key=True, index=True)
    user_id      = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), nullable=True, index=True)
    vendor_name  = Column(String(255), nullable=False)
    contact_name = Column(String(150))
    phone        = Column(String(30))
    location     = Column(String(150))
    created_at   = Column(TIMESTAMP, server_default=func.now())
    updated_at   = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())
    submissions  = relationship("Submission", back_populates="vendor")


class Recruiter(Base):
    __tablename__ = "recruiters"
    recruiter_id     = Column(Integer, primary_key=True, index=True)
    user_id          = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), nullable=True, index=True)
    recruiter_name   = Column(String(150), nullable=False)
    normalized_recruiter_name = Column(String(150), nullable=True)
    email            = Column(String(150), unique=True, nullable=True)
    phone            = Column(String(100))
    email2           = Column(String(150))          # secondary / personal email
    phone2           = Column(String(100))           # secondary phone
    email3           = Column(String(150))
    phone3           = Column(String(100))
    email4           = Column(String(150))
    phone4           = Column(String(100))
    alternate_emails = Column(Text)                 # CSV of extra emails
    alternate_phones = Column(Text)                 # CSV of extra phones
    linkedin         = Column(String(255))
    specialization   = Column(String(150))
    title            = Column(String(150))
    title_source     = Column(String(100), nullable=True)
    notes            = Column(Text)                 # any extra info from messages etc.
    review_reason    = Column(Text)                 # Why it needs review
    company_id       = Column(Integer, ForeignKey("companies.company_id", ondelete="SET NULL"), nullable=True, index=True)
    company_name_raw = Column(String(255), nullable=True)
    location         = Column(String(255))
    state            = Column(String(2), index=True) # Normalized state
    normalized_city  = Column(String(150))
    location_confidence = Column(String(20), default="high") # high, low, manual_review
    state_source     = Column(String(150), nullable=True)
    state_confidence = Column(String(50), nullable=True)
    state_reason     = Column(Text, nullable=True)
    last_scan_at     = Column(TIMESTAMP, nullable=True)
    completeness_score = Column(Integer, default=0)
    needs_review     = Column(Boolean, default=False)
    is_active        = Column(Boolean, default=True)
    taxonomy_category = Column(String(100), nullable=True)
    report_count     = Column(Integer, default=0)
    data_source      = Column(String(100), default="manual")
    trust_score      = Column(Integer, default=100)
    source_job_id    = Column(String(36), nullable=True)
    raw_data         = Column(Text, nullable=True)     # Original uploaded row (JSON string)
    metadata_json    = Column(Text, nullable=True)     # Extra dynamic attributes (JSON string)
    tags             = Column(Text, nullable=True)     # Comma-separated tags or JSON list
    created_at       = Column(TIMESTAMP, server_default=func.now(), index=True)
    updated_at       = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())
    quality_flags    = Column(Text, default="[]") # JSON list
    merged_into_id   = Column(Integer, ForeignKey("recruiters.recruiter_id", ondelete="SET NULL"), nullable=True, index=True)


    # --- SENTINEL TRACKING COLUMNS ---
    quality_score    = Column(Integer, default=0)
    missing_fields   = Column(Text, default="{}") # JSON representation
    sentinel_status  = Column(String(50), default="Pending") # Pending, Analyzing, Repairing, Verifying, Completed
    last_verified_at = Column(TIMESTAMP, nullable=True)

    email_status     = Column(String(50), default="unverified")
    is_deliverable   = Column(Boolean, default=False)
    email_confidence = Column(Integer, default=0)
    email_domain     = Column(String(255), nullable=True, index=True)
    email_source     = Column(String(100), nullable=True)
    email_pattern_id = Column(Integer, nullable=True)
    email_generated  = Column(Boolean, default=False)
    email_verified_at = Column(TIMESTAMP, nullable=True)
    email_last_checked_at = Column(TIMESTAMP, nullable=True)
    suggested_email  = Column(String(255), nullable=True)
    email_validation_reason = Column(Text, nullable=True)
    name_inferred    = Column(Boolean, default=False)
    merged_from      = Column(Text, nullable=True)     # JSON audit trail of merged records
    canonical_company_id = Column(Integer, ForeignKey("companies.company_id", ondelete="SET NULL"), nullable=True)
    historical_company_id = Column(Integer, ForeignKey("companies.company_id", ondelete="SET NULL"), nullable=True)
    company_domain_id = Column(Integer, nullable=True)
    company_confidence = Column(Integer, default=0)
    company_reasoning = Column(Text, nullable=True)
    raw_email_value  = Column(String(255), nullable=True)
    repair_reason    = Column(Text, nullable=True)
    is_priority_contact = Column(Boolean, default=False, index=True)
    priority_tier    = Column(String(50), default='STANDARD', index=True)
    campaign_sent_count = Column(Integer, default=0)
    last_campaign_at = Column(TIMESTAMP, nullable=True)
    linkedin_search_url = Column(Text, nullable=True)
    company          = relationship("Company", foreign_keys=[company_id], back_populates="recruiters")
    canonical_company= relationship("Company", foreign_keys=[canonical_company_id])
    historical_company= relationship("Company", foreign_keys=[historical_company_id])
    candidates       = relationship("Candidate", back_populates="recruiter")
    submissions      = relationship("Submission", back_populates="recruiter")
    structured_emails = relationship("RecruiterEmail", backref="recruiter", cascade="all, delete-orphan")
    structured_phones = relationship("RecruiterPhone", backref="recruiter", cascade="all, delete-orphan")
    structured_locations = relationship("RecruiterLocation", backref="recruiter", cascade="all, delete-orphan")
    audits            = relationship("EnrichmentAudit", backref="recruiter", cascade="all, delete-orphan")


class DomainIntelligence(Base):
    __tablename__ = "domain_intelligence"
    domain = Column(String(255), primary_key=True, index=True)
    company_name = Column(String(255), nullable=True)
    company_id = Column(Integer, ForeignKey("companies.company_id", ondelete="SET NULL"), nullable=True)
    is_personal = Column(Boolean, default=False)
    is_staffing_agency = Column(Boolean, default=False)
    website = Column(String(255), nullable=True)
    industry = Column(String(100), nullable=True)
    logo_url = Column(String(500), nullable=True)
    confidence_score = Column(Integer, default=0)
    evidence = Column(Text, nullable=True)
    created_at = Column(TIMESTAMP, server_default=func.now())
    updated_at = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())


class CompanyEmailPattern(Base):
    __tablename__ = "company_email_patterns"
    id = Column(Integer, primary_key=True, index=True)
    company_id = Column(Integer, ForeignKey("companies.company_id", ondelete="CASCADE"), nullable=False, index=True)
    domain = Column(String(255), nullable=False, index=True)
    pattern = Column(String(150), nullable=False)
    verified_example_count = Column(Integer, default=0)
    match_percentage = Column(Numeric(5, 2))
    confidence_score = Column(Integer, default=0)
    active = Column(Boolean, default=True)
    last_verified_at = Column(TIMESTAMP, nullable=True)
    created_at = Column(TIMESTAMP, server_default=func.now())
    updated_at = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())

class RecruiterEmail(Base):
    __tablename__ = "recruiter_emails"
    id = Column(Integer, primary_key=True, index=True)
    recruiter_id = Column(Integer, ForeignKey("recruiters.recruiter_id", ondelete="CASCADE"), nullable=False, index=True)
    email = Column(String(150), nullable=False, unique=True)
    email_type = Column(String(50), default="personal") # personal, work
    status = Column(String(50), default="unknown")      # verified, likely_valid, needs_monitoring, suspicious, invalid, unknown
    confidence_score = Column(Integer, default=0)
    source = Column(String(150))
    company_domain_id = Column(Integer, nullable=True)
    pattern_id = Column(Integer, ForeignKey("company_email_patterns.id", ondelete="SET NULL"), nullable=True)
    is_generated = Column(Boolean, default=False)
    is_primary = Column(Boolean, default=False)
    verified_at = Column(TIMESTAMP, nullable=True)
    last_checked_at = Column(TIMESTAMP, nullable=True)
    created_at = Column(TIMESTAMP, server_default=func.now())
    updated_at = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())
    
    mailintel = relationship("MailIntelTracking", back_populates="email", uselist=False, cascade="all, delete-orphan")

class MailIntelTracking(Base):
    __tablename__ = "mailintel_tracking"
    email_id = Column(Integer, ForeignKey("recruiter_emails.id", ondelete="CASCADE"), primary_key=True)
    last_campaign_id = Column(Integer, nullable=True)
    last_delivery_at = Column(TIMESTAMP, nullable=True)
    last_reply_at = Column(TIMESTAMP, nullable=True)
    last_bounce_at = Column(TIMESTAMP, nullable=True)
    hard_bounce_count = Column(Integer, default=0)
    soft_bounce_count = Column(Integer, default=0)
    flag_reason = Column(Text, nullable=True)
    created_at = Column(TIMESTAMP, server_default=func.now())
    updated_at = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())

    email = relationship("RecruiterEmail", back_populates="mailintel")

class MailIntelEvidence(Base):
    __tablename__ = "mailintel_evidence"
    id = Column(Integer, primary_key=True, index=True)
    email_id = Column(Integer, nullable=False, index=True)
    timestamp = Column(TIMESTAMP, server_default=func.now())
    method = Column(String(100), nullable=False)
    evidence_json = Column(JSON, nullable=True)
    confidence_delta = Column(Integer, default=0)
    final_confidence = Column(Integer, default=0)
    duration_ms = Column(Integer, default=0)
    verification_version = Column(Integer, default=1)

class DomainReputation(Base):
    __tablename__ = "domain_reputation"
    domain = Column(String(255), primary_key=True, index=True)
    total_sent = Column(Integer, default=0)
    total_delivered = Column(Integer, default=0)
    total_bounced = Column(Integer, default=0)
    total_replied = Column(Integer, default=0)
    reputation_score = Column(Numeric(5, 2), default=0)
    created_at = Column(TIMESTAMP, server_default=func.now())
    updated_at = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())

class RecruiterPhone(Base):
    __tablename__ = "recruiter_phones"
    id = Column(Integer, primary_key=True, index=True)
    recruiter_id = Column(Integer, ForeignKey("recruiters.recruiter_id", ondelete="CASCADE"), nullable=True, index=True)
    company_id = Column(Integer, ForeignKey("companies.company_id", ondelete="CASCADE"), nullable=True, index=True)
    phone_number = Column(String(50), nullable=False)
    raw_phone = Column(String(100))
    phone_type = Column(String(50))   # personal_mobile, direct_work, alternate_work, company_main, company_branch, toll_free, fax, unknown
    extension = Column(String(20))
    country_code = Column(String(10))
    belongs_to_person = Column(Boolean, default=True)
    source = Column(String(150))
    confidence_score = Column(Integer, default=0)
    is_verified = Column(Boolean, default=False)
    is_primary = Column(Boolean, default=False)
    last_checked_at = Column(TIMESTAMP, nullable=True)
    created_at = Column(TIMESTAMP, server_default=func.now())
    updated_at = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())

class RecruiterLocation(Base):
    __tablename__ = "recruiter_locations"
    id = Column(Integer, primary_key=True, index=True)
    recruiter_id = Column(Integer, ForeignKey("recruiters.recruiter_id", ondelete="CASCADE"), nullable=True, index=True)
    company_id = Column(Integer, ForeignKey("companies.company_id", ondelete="CASCADE"), nullable=True, index=True)
    city = Column(String(150))
    state = Column(String(50))
    country = Column(String(100))
    location_type = Column(String(50)) # person, office, company_headquarters, company_branch, company_fallback
    source = Column(String(150))
    confidence_score = Column(Integer, default=0)
    is_verified = Column(Boolean, default=False)
    is_fallback = Column(Boolean, default=False)
    last_checked_at = Column(TIMESTAMP, nullable=True)
    created_at = Column(TIMESTAMP, server_default=func.now())
    updated_at = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())

class EnrichmentAudit(Base):
    __tablename__ = "enrichment_audit"
    id = Column(Integer, primary_key=True, index=True)
    recruiter_id = Column(Integer, ForeignKey("recruiters.recruiter_id", ondelete="CASCADE"), nullable=True, index=True)
    enrichment_type = Column(String(50)) # email, phone, location, merge
    original_value = Column(Text, nullable=True)
    proposed_value = Column(Text, nullable=True)
    final_value = Column(Text, nullable=True)
    source = Column(String(150))
    confidence_score = Column(Integer, default=0)
    action = Column(String(100))
    reason = Column(Text)
    run_id = Column(String(100), index=True)
    created_at = Column(TIMESTAMP, server_default=func.now())


class EnrichmentRun(Base):
    """Tracks each enrichment execution with checkpoint/resume support."""
    __tablename__ = "enrichment_runs"
    run_id             = Column(String(100), primary_key=True)
    mode               = Column(String(20), nullable=False)        # DRY_RUN or APPLY
    status             = Column(String(30), nullable=False)        # PLANNED, RUNNING, INSPECTION_COMPLETE, etc.
    started_at         = Column(TIMESTAMP, nullable=False, server_default=func.now())
    completed_at       = Column(TIMESTAMP, nullable=True)
    resumed_at         = Column(TIMESTAMP, nullable=True)
    total_recruiters   = Column(Integer, nullable=True)
    total_eligible     = Column(Integer, nullable=True)
    inspected_count    = Column(Integer, default=0)
    applied_update_count = Column(Integer, default=0)
    pending_update_count = Column(Integer, default=0)
    rejected_count     = Column(Integer, default=0)
    skipped_count      = Column(Integer, default=0)
    manual_review_count= Column(Integer, default=0)
    failed_count       = Column(Integer, default=0)
    retry_count        = Column(Integer, default=0)
    last_processed_id  = Column(Integer, nullable=True)
    current_batch      = Column(Integer, nullable=True)
    batch_size         = Column(Integer, nullable=True)
    max_updates        = Column(Integer, nullable=True)
    backup_path        = Column(String(255), nullable=True)
    report_path        = Column(String(255), nullable=True)
    error_summary      = Column(Text, nullable=True)
    configuration_json = Column(JSON, nullable=True)
    created_at         = Column(TIMESTAMP, nullable=False, server_default=func.now())
    updated_at         = Column(TIMESTAMP, nullable=False, server_default=func.now(), onupdate=func.now())

    # Relationships
    results   = relationship("EnrichmentResult", back_populates="run", cascade="all, delete-orphan")
    proposals = relationship("EnrichmentProposal", back_populates="run", cascade="all, delete-orphan")


class EnrichmentResult(Base):
    """Per-recruiter outcome for a specific enrichment run."""
    __tablename__ = "enrichment_results"
    id                    = Column(Integer, primary_key=True, index=True)
    run_id                = Column(String(100), ForeignKey("enrichment_runs.run_id", ondelete="CASCADE"))
    recruiter_id          = Column(Integer, nullable=False)
    company_id            = Column(Integer, nullable=True)
    email_outcome         = Column(String(100), nullable=True)
    phone_outcome         = Column(String(100), nullable=True)
    location_outcome      = Column(String(100), nullable=True)
    overall_outcome       = Column(String(100), nullable=False)
    old_values_json       = Column(JSON, nullable=True)
    proposed_values_json  = Column(JSON, nullable=True)
    applied_values_json   = Column(JSON, nullable=True)
    confidence_json       = Column(JSON, nullable=True)
    evidence_json         = Column(JSON, nullable=True)
    rejection_reason      = Column(Text, nullable=True)
    failure_category      = Column(String(100), nullable=True)
    retry_count           = Column(Integer, default=0)
    processing_started_at = Column(TIMESTAMP, nullable=True)
    processing_completed_at = Column(TIMESTAMP, nullable=True)
    created_at            = Column(TIMESTAMP, nullable=False, server_default=func.now())
    updated_at            = Column(TIMESTAMP, nullable=False, server_default=func.now(), onupdate=func.now())

    # Relationships
    run = relationship("EnrichmentRun", back_populates="results")

    __table_args__ = (
        # UNIQUE constraint already exists in DB; declared here for ORM awareness
    )


class EnrichmentProposal(Base):
    """Individual field-level proposal for a recruiter within an enrichment run."""
    __tablename__ = "enrichment_proposals"
    id                 = Column(Integer, primary_key=True, index=True)
    run_id             = Column(String(100), ForeignKey("enrichment_runs.run_id", ondelete="CASCADE"))
    recruiter_id       = Column(Integer, nullable=False)
    enrichment_type    = Column(String(20), nullable=False)        # email, phone, location
    current_value      = Column(Text, nullable=True)
    proposed_value     = Column(Text, nullable=False)
    status             = Column(String(20), nullable=False, default="PROPOSED")  # PROPOSED, APPLIED, PENDING_UPDATE, REJECTED
    confidence         = Column(Integer, nullable=True)
    evidence           = Column(JSON, nullable=True)
    source             = Column(String(150), nullable=True)
    conflict_record_id = Column(Integer, nullable=True)
    rejection_reason   = Column(Text, nullable=True)
    applied_at         = Column(TIMESTAMP, nullable=True)
    created_at         = Column(TIMESTAMP, nullable=False, server_default=func.now())
    updated_at         = Column(TIMESTAMP, nullable=False, server_default=func.now(), onupdate=func.now())

    # Relationships
    run = relationship("EnrichmentRun", back_populates="proposals")

    __table_args__ = (
        # UNIQUE constraint already exists in DB; declared here for ORM awareness
    )


class Candidate(Base):
    __tablename__ = "candidates"
    candidate_id   = Column(Integer, primary_key=True, index=True)
    user_id        = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    candidate_name   = Column(String(150), nullable=False)
    email            = Column(String(150), unique=True, nullable=True)
    phone            = Column(String(30))
    linkedin         = Column(String(255))
    visa_status      = Column(String(50))
    skills           = Column(Text)
    experience_years = Column(Numeric(4, 1))
    location         = Column(String(150))
    rate_per_hour    = Column(Numeric(8, 2))
    availability     = Column(String(50))
    is_duplicate     = Column(Boolean, default=False)
    duplicate_of     = Column(Integer, ForeignKey("candidates.candidate_id", ondelete="SET NULL"), nullable=True)
    recruiter_id     = Column(Integer, ForeignKey("recruiters.recruiter_id", ondelete="SET NULL"), nullable=True)
    created_at       = Column(TIMESTAMP, server_default=func.now())
    updated_at       = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())
    recruiter        = relationship("Recruiter", back_populates="candidates")
    submissions      = relationship("Submission", back_populates="candidate")


class Submission(Base):
    __tablename__ = "submissions"
    submission_id  = Column(Integer, primary_key=True, index=True)
    user_id        = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    candidate_id    = Column(Integer, ForeignKey("candidates.candidate_id", ondelete="CASCADE"), nullable=False)
    recruiter_id    = Column(Integer, ForeignKey("recruiters.recruiter_id", ondelete="SET NULL"), nullable=True)
    company_id      = Column(Integer, ForeignKey("companies.company_id", ondelete="SET NULL"), nullable=True)
    vendor_id       = Column(Integer, ForeignKey("vendors.vendor_id", ondelete="SET NULL"), nullable=True)
    job_title       = Column(String(150))
    status          = Column(String(50), default="submitted")
    submission_date = Column(Date, server_default=func.current_date())
    interview_date  = Column(Date, nullable=True)
    notes           = Column(Text)
    created_at      = Column(TIMESTAMP, server_default=func.now())
    updated_at      = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())
    candidate       = relationship("Candidate", back_populates="submissions")
    recruiter       = relationship("Recruiter", back_populates="submissions")
    company         = relationship("Company", back_populates="submissions")
    vendor          = relationship("Vendor", back_populates="submissions")

class UploadJob(Base):
    __tablename__ = "upload_jobs"
    job_id          = Column(String(36), primary_key=True, index=True)
    user_id         = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), nullable=True, index=True)
    filename        = Column(String(255), nullable=False)
    status          = Column(String(50), default="queued") # queued, processing, completed, failed
    current_step    = Column(String(100), nullable=True)
    progress_percent = Column(Integer, default=0)
    file_size_bytes = Column(Integer, default=0)
    total_rows      = Column(Integer, default=0)
    processed_rows  = Column(Integer, default=0)
    valid_rows      = Column(Integer, default=0)
    warning_rows    = Column(Integer, default=0)
    duplicate_rows  = Column(Integer, default=0)
    possible_duplicate_rows = Column(Integer, default=0)
    enriched_rows   = Column(Integer, default=0)
    failed_rows     = Column(Integer, default=0)
    inserted_rows   = Column(Integer, default=0)
    skipped_rows    = Column(Integer, default=0)
    error_count     = Column(Integer, default=0)
    error_message   = Column(Text, nullable=True)
    last_heartbeat_at = Column(TIMESTAMP, nullable=True)
    errors          = Column(Text, nullable=True) # JSON string of errors
    started_at      = Column(TIMESTAMP, server_default=func.now())
    completed_at    = Column(TIMESTAMP, nullable=True)
    updated_at      = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())


class RawUpload(Base):
    __tablename__ = "raw_uploads"
    id            = Column(Integer, primary_key=True, index=True)
    job_id        = Column(String(36), ForeignKey("upload_jobs.job_id", ondelete="CASCADE"), index=True)
    raw_data      = Column(Text) # JSON string of the exact raw row
    source_filename = Column(String(255))
    created_at    = Column(TIMESTAMP, server_default=func.now())

class StagingRecruiter(Base):
    __tablename__ = "staging_recruiters"
    id            = Column(Integer, primary_key=True, index=True)
    job_id        = Column(String(36), ForeignKey("upload_jobs.job_id", ondelete="CASCADE"), index=True)
    raw_upload_id = Column(Integer, ForeignKey("raw_uploads.id", ondelete="CASCADE"), nullable=True)
    recruiter_name= Column(String(255))
    email         = Column(String(255), index=True)
    phone         = Column(String(100))
    company_name  = Column(String(255))
    title         = Column(String(150))
    location      = Column(String(255))
    status        = Column(String(50), default="pending") # pending, processing, approved, rejected, duplicate, suspicious
    confidence_score = Column(Integer, default=0)
    errors        = Column(Text, nullable=True) # JSON list of validation errors
    created_at    = Column(TIMESTAMP, server_default=func.now())

    __table_args__ = (
        UniqueConstraint('job_id', 'email', name='uq_staging_recruiter_job_email'),
    )

class StagingCompany(Base):
    __tablename__ = "staging_companies"
    id            = Column(Integer, primary_key=True, index=True)
    job_id        = Column(String(36), ForeignKey("upload_jobs.job_id", ondelete="CASCADE"), index=True)
    company_name  = Column(String(255), index=True)
    location      = Column(String(255))
    industry      = Column(String(255))
    status        = Column(String(50), default="pending")
    confidence_score = Column(Integer, default=0)
    created_at    = Column(TIMESTAMP, server_default=func.now())

    __table_args__ = (
        UniqueConstraint('job_id', 'company_name', name='uq_staging_company_job_name'),
    )




class PlatformUpdate(Base):
    __tablename__ = "platform_updates"
    
    update_id = Column(Integer, primary_key=True, index=True)
    version = Column(String(50), nullable=False)
    title = Column(String(255), nullable=False)
    created_at = Column(TIMESTAMP, server_default=func.now())
    developer = Column(String(100), default="System")
    
    features = relationship("FeatureVerification", back_populates="update")

class FeatureVerification(Base):
    __tablename__ = "feature_verifications"
    
    feature_id = Column(Integer, primary_key=True, index=True)
    update_id = Column(Integer, ForeignKey("platform_updates.update_id"))
    feature_name = Column(String(255), nullable=False)
    status = Column(String(50), default="Pending Verification") # Pending Verification, Verified, Failed Verification
    last_tested = Column(TIMESTAMP, nullable=True)
    tester = Column(String(100), nullable=True)
    result = Column(Text, nullable=True)
    
    update = relationship("PlatformUpdate", back_populates="features")



class SmartImportJob(Base):
    __tablename__ = "smart_import_jobs"
    job_id = Column(String(36), primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), nullable=True, index=True)
    filename = Column(String(255), nullable=False)
    status = Column(String(50), default="mapping") # mapping, validating, reviewing, importing, completed, failed
    current_step = Column(String(100), nullable=True)
    progress_percent = Column(Integer, default=0)
    file_size_bytes = Column(Integer, default=0)
    total_rows = Column(Integer, default=0)
    processed_rows = Column(Integer, default=0)
    valid_rows = Column(Integer, default=0)
    warning_rows = Column(Integer, default=0)
    error_rows = Column(Integer, default=0)
    duplicate_rows = Column(Integer, default=0)
    possible_duplicate_rows = Column(Integer, default=0)
    enriched_rows = Column(Integer, default=0)
    inserted_rows = Column(Integer, default=0)
    skipped_rows = Column(Integer, default=0)
    failed_rows = Column(Integer, default=0)
    started_at = Column(TIMESTAMP, server_default=func.now())
    completed_at = Column(TIMESTAMP, nullable=True)
    updated_at = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())
    last_heartbeat_at = Column(TIMESTAMP, nullable=True)
    error_message = Column(Text, nullable=True)
    user_email = Column(String(150), nullable=True)
    column_mapping = Column(Text, nullable=True) # JSON string of confirmed mapping
    detected_format = Column(String(100), default="standard_row")
    format_confidence = Column(Integer, default=100)
    
    rows = relationship("SmartImportRow", back_populates="job", cascade="all, delete-orphan")


class SmartImportRow(Base):
    __tablename__ = "smart_import_rows"
    row_id = Column(Integer, primary_key=True, autoincrement=True)
    job_id = Column(String(36), ForeignKey("smart_import_jobs.job_id", ondelete="CASCADE"), index=True)
    original_row_index = Column(Integer)
    
    # Normalized Fields
    recruiter_name = Column(String(255), nullable=True)
    email = Column(String(255), nullable=True)
    phone = Column(String(50), nullable=True)
    company_name = Column(String(255), nullable=True)
    state = Column(String(100), nullable=True)
    location = Column(String(255), nullable=True)
    linkedin = Column(String(255), nullable=True)
    title = Column(String(255), nullable=True)
    specialization = Column(String(255), nullable=True)
    notes = Column(Text, nullable=True)
    
    # Raw Data for fallback/reference
    raw_json = Column(Text)
    
    # Validation Data
    status = Column(String(50), default="Ready") # Ready, Warning, Error, Duplicate, Needs Review
    validation_issues = Column(Text) # JSON list of strings
    
    job = relationship("SmartImportJob", back_populates="rows")

class Notification(Base):
    __tablename__ = "notifications"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    title = Column(String(255), nullable=False)
    message = Column(Text, nullable=False)
    type = Column(String(50), default="info") # info, success, warning, error
    read = Column(Boolean, default=False)
    created_at = Column(DateTime, default=datetime.datetime.now(timezone.utc))


class ReleaseAnnouncement(Base):
    """One durable, global notification per successfully started backend version."""
    __tablename__ = "release_announcements"

    version = Column(String(64), primary_key=True)
    notification_id = Column(Integer, ForeignKey("notifications.id", ondelete="CASCADE"), nullable=False, unique=True)
    created_at = Column(DateTime, default=datetime.datetime.now(timezone.utc), nullable=False)


class RecruiterDuplicateReview(Base):
    """Side-by-side manual review queue for medium-confidence candidate duplicate recruiters."""
    __tablename__ = "recruiter_duplicate_reviews"

    id                      = Column(Integer, primary_key=True, index=True)
    primary_recruiter_id    = Column(Integer, ForeignKey("recruiters.recruiter_id", ondelete="CASCADE"), nullable=False, index=True)
    duplicate_recruiter_id  = Column(Integer, nullable=True, index=True)
    duplicate_snapshot_json = Column(Text, nullable=True)
    company_id              = Column(Integer, ForeignKey("companies.company_id", ondelete="SET NULL"), nullable=True, index=True)
    match_score             = Column(Numeric(5, 3), default=0.75)
    match_reasons_json      = Column(Text, nullable=True)
    status                  = Column(String(30), default="PENDING", index=True)  # PENDING, MERGED, DISMISSED
    resolved_by             = Column(String(150), nullable=True)
    resolved_at             = Column(TIMESTAMP, nullable=True)
    created_at              = Column(TIMESTAMP, server_default=func.now())


def _sync_company_normalized_fields(mapper, connection, target):
    from ..utils.company_identity import company_key, company_stem

    source_name = target.canonical_name or target.company_name
    if source_name:
        stem = company_stem(source_name)
        key = company_key(source_name)
        target.normalized_stem = (stem or str(source_name).strip().lower())[:255]
        target.normalized_key = (key or re_norm(source_name))[:255]
        target.normalized_company_name = target.normalized_key
    if target.company_name and (not target.canonical_name or not str(target.canonical_name).strip()):
        target.canonical_name = str(target.company_name).strip()[:255]


def re_norm(value):
    import re
    return re.sub(r"[^a-z0-9]", "", str(value or "").lower())


def _sync_recruiter_normalized_fields(mapper, connection, target):
    from ..utils.title_normalizer import classify_taxonomy_category
    from ..utils.normalizer import extract_normalized_city
    from ..utils.company_identity import extract_email_domain

    if target.recruiter_name and (not target.normalized_recruiter_name or not str(target.normalized_recruiter_name).strip()):
        target.normalized_recruiter_name = str(target.recruiter_name).strip().lower()[:250]
    if not target.taxonomy_category or not str(target.taxonomy_category).strip():
        target.taxonomy_category = classify_taxonomy_category(target.title, target.specialization)
    if target.location and (not target.normalized_city or not str(target.normalized_city).strip()):
        city = extract_normalized_city(target.location)
        if city:
            target.normalized_city = city
    if target.email and "@" in str(target.email):
        dom = extract_email_domain(target.email)
        if dom and not dom.endswith("noemail.talentops") and dom != "missing.local":
            target.email_domain = dom[:255]
    else:
        target.email_domain = None


event.listen(Company, "before_insert", _sync_company_normalized_fields)
event.listen(Company, "before_update", _sync_company_normalized_fields)
event.listen(Recruiter, "before_insert", _sync_recruiter_normalized_fields)
event.listen(Recruiter, "before_update", _sync_recruiter_normalized_fields)
