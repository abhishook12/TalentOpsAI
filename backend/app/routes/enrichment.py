"""
enrichment.py — REST API endpoints for Zero-Resource Multi-Source Enterprise Enrichment.
Provides real-time company tech-stack / ATS fingerprinting, hash identity & avatar resolution,
and waterfall candidate profile enrichment.
"""

import json
import logging
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status, Request
from ..core.limiter import limiter
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sqlalchemy import text

from ..database import get_db
from ..models.models import Company, Recruiter
from ..models.auth_models import User
from ..routes.auth import get_current_user_from_request
from ..services.zero_resource_enricher import (
    TechStackFingerprinter,
    HashIdentityResolver,
    zero_resource_enricher,
    CATEGORY_RULES,
)
from ..services.parquet_writer import parquet_writer
from ..services.recruiter_store import recruiter_store

logger = logging.getLogger("talentops.enrichment_api")

router = APIRouter(prefix="/api/enrichment", tags=["Zero-Resource Multi-Source Enrichment"])


# ── Pydantic Request & Response Schemas ───────────────────────────────────────

class EnrichProfileRequest(BaseModel):
    recruiter_id: Optional[int] = Field(None, description="Optional ID of existing recruiter to enrich and persist")
    email: Optional[str] = Field(None, description="Candidate email address")
    name: Optional[str] = Field(None, description="Candidate full name")
    company_name: Optional[str] = Field(None, description="Candidate company name")
    domain: Optional[str] = Field(None, description="Explicit company domain if known (e.g. 'stripe.com')")


class BatchEnrichRequest(BaseModel):
    recruiter_ids: List[int] = Field(..., max_items=50, description="List of recruiter IDs to enrich in batch")


# ── REST API Endpoints ────────────────────────────────────────────────────────

@router.get("/company-tech/{domain}")
def get_company_tech_stack(
    domain: str,
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Passively fingerprints the authoritative DNS TXT/SPF and MX records for a company domain.
    Returns detected Applicant Tracking System (ATS), CRM, Mail Provider, and Infrastructure.
    """
    clean_dom = domain.strip().lower()
    intel = TechStackFingerprinter.fingerprint_domain(clean_dom)
    return {
        "success": True,
        "domain": clean_dom,
        "intelligence": intel,
    }


@router.post("/enrich-profile")
@limiter.limit("30/minute")
def enrich_single_profile(
    request: Request,
    req: EnrichProfileRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Executes zero-resource waterfall enrichment across:
    1. Authoritative DNS SPF/MX Firmographic Fingerprint (Greenhouse, Lever, Workday, Salesforce, etc.)
    2. Cryptographic Hash Identity & Avatar Resolution (Gravatar, Unavatar, High-Res Headshots)
    3. Persists enriched fields to PostgreSQL and DuckDB Parquet if recruiter_id is provided.
    """
    rec_obj: Optional[Recruiter] = None
    target_email = req.email
    target_name = req.name
    target_company = req.company_name
    target_domain = req.domain

    parquet_rec: Optional[Dict[str, Any]] = None

    # If recruiter_id is provided, pull missing fields from DB or Parquet
    if req.recruiter_id:
        rec_obj = db.query(Recruiter).filter(Recruiter.recruiter_id == req.recruiter_id).first()
        if rec_obj:
            target_email = target_email or rec_obj.email
            target_name = target_name or rec_obj.recruiter_name
            if not target_company and rec_obj.company:
                target_company = rec_obj.company.company_name
                target_domain = target_domain or rec_obj.company.primary_domain or rec_obj.company.website
        else:
            # Query DuckDB Parquet dataset (437k canonical profiles)
            try:
                parquet_rec = recruiter_store.get_by_id(req.recruiter_id)
            except Exception:
                parquet_rec = None
            if parquet_rec:
                target_email = target_email or parquet_rec.get("email")
                target_name = target_name or parquet_rec.get("recruiter_name")
                target_company = target_company or parquet_rec.get("company_id")
            else:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Recruiter with ID {req.recruiter_id} not found in database or Parquet dataset."
                )

    if not target_email and not target_domain:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Must provide at least an email address or company domain to enrich."
        )

    # Execute Waterfall Enrichment
    enriched_data = zero_resource_enricher.enrich_profile(
        email=target_email,
        name=target_name,
        company_name=target_company,
        domain=target_domain,
    )

    persisted = False
    if rec_obj:
        try:
            # Parse or initialize metadata_json
            meta_dict = {}
            if rec_obj.metadata_json:
                try:
                    meta_dict = json.loads(rec_obj.metadata_json)
                except Exception:
                    meta_dict = {}

            # Update metadata attributes
            meta_dict["avatar_url"] = enriched_data.get("avatar_url")
            meta_dict["ats_system"] = enriched_data.get("ats_system")
            meta_dict["crm_system"] = enriched_data.get("crm_system")
            meta_dict["tech_stack"] = enriched_data.get("tech_stack", [])
            meta_dict["detected_tools"] = enriched_data.get("detected_tools", [])
            meta_dict["nsr_profile"] = enriched_data.get("nsr_profile")
            meta_dict["enriched_at"] = enriched_data.get("enriched_at")

            rec_obj.metadata_json = json.dumps(meta_dict)
            
            # Boost completeness score
            boost = enriched_data.get("score_boost", 0)
            if boost > 0:
                rec_obj.completeness_score = min(100, (rec_obj.completeness_score or 50) + boost)

            db.commit()

            # Update DuckDB Parquet dataset
            parquet_update = {
                "recruiter_id": rec_obj.recruiter_id,
                "metadata_json": json.dumps(meta_dict),
                "completeness_score": rec_obj.completeness_score,
            }
            if enriched_data.get("avatar_url"):
                parquet_update["logo_url"] = enriched_data.get("avatar_url")

            parquet_writer.update_records([parquet_update])
            recruiter_store.reload()
            persisted = True
        except Exception as e:
            logger.error("Error persisting enriched profile for #%s: %s", req.recruiter_id, e)
            db.rollback()
    elif parquet_rec:
        try:
            meta_dict = {}
            if parquet_rec.get("metadata_json"):
                try:
                    meta_dict = json.loads(parquet_rec["metadata_json"])
                except Exception:
                    meta_dict = {}
            meta_dict["avatar_url"] = enriched_data.get("avatar_url")
            meta_dict["ats_system"] = enriched_data.get("ats_system")
            meta_dict["crm_system"] = enriched_data.get("crm_system")
            meta_dict["tech_stack"] = enriched_data.get("tech_stack", [])
            meta_dict["detected_tools"] = enriched_data.get("detected_tools", [])
            meta_dict["nsr_profile"] = enriched_data.get("nsr_profile")
            meta_dict["enriched_at"] = enriched_data.get("enriched_at")

            old_score = parquet_rec.get("completeness_score") or 50
            boost = enriched_data.get("score_boost", 0)
            new_score = min(100, old_score + boost)

            parquet_update = {
                "recruiter_id": req.recruiter_id,
                "metadata_json": json.dumps(meta_dict),
                "completeness_score": new_score,
            }
            if enriched_data.get("avatar_url"):
                parquet_update["logo_url"] = enriched_data.get("avatar_url")

            parquet_writer.update_records([parquet_update])
            recruiter_store.reload()
            persisted = True
        except Exception as e:
            logger.error("Error persisting enriched Parquet profile for #%s: %s", req.recruiter_id, e)

    return {
        "success": True,
        "recruiter_id": req.recruiter_id,
        "enriched": enriched_data,
        "persisted": persisted,
    }


@router.post("/batch-enrich")
@limiter.limit("10/minute")
def batch_enrich_profiles(
    request: Request,
    req: BatchEnrichRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Enriches a batch of recruiter IDs in a single transaction.
    """
    recruiters = db.query(Recruiter).filter(Recruiter.recruiter_id.in_(req.recruiter_ids)).all()
    if not recruiters:
        return {"success": True, "enriched_count": 0, "results": []}

    results = []
    parquet_updates = []

    for r in recruiters:
        domain = None
        if r.company:
            domain = r.company.primary_domain or r.company.website

        data = zero_resource_enricher.enrich_profile(
            email=r.email,
            name=r.recruiter_name,
            company_name=r.company.company_name if r.company else None,
            domain=domain,
        )

        meta = {}
        if r.metadata_json:
            try:
                meta = json.loads(r.metadata_json)
            except Exception:
                meta = {}

        meta["avatar_url"] = data.get("avatar_url")
        meta["ats_system"] = data.get("ats_system")
        meta["crm_system"] = data.get("crm_system")
        meta["tech_stack"] = data.get("tech_stack", [])
        meta["detected_tools"] = data.get("detected_tools", [])

        r.metadata_json = json.dumps(meta)
        boost = data.get("score_boost", 0)
        if boost > 0:
            r.completeness_score = min(100, (r.completeness_score or 50) + boost)

        p_up = {
            "recruiter_id": r.recruiter_id,
            "metadata_json": json.dumps(meta),
            "completeness_score": r.completeness_score,
        }
        if data.get("avatar_url"):
            p_up["logo_url"] = data.get("avatar_url")
        parquet_updates.append(p_up)

        results.append({
            "recruiter_id": r.recruiter_id,
            "name": r.recruiter_name,
            "ats_system": data.get("ats_system"),
            "crm_system": data.get("crm_system"),
            "tech_stack": data.get("tech_stack", []),
            "avatar_url": data.get("avatar_url"),
        })

    try:
        db.commit()
        if parquet_updates:
            parquet_writer.update_records(parquet_updates)
            recruiter_store.reload()
    except Exception as e:
        logger.error("Error persisting batch enrichment: %s", e)
        db.rollback()

    return {
        "success": True,
        "enriched_count": len(results),
        "results": results,
    }


@router.get("/supported-taxonomies")
def get_supported_taxonomies(
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Returns the supported ATS, CRM, Mail, and Cloud taxonomies available for passive zero-cost detection.
    """
    ats_list = [r["name"] for r in CATEGORY_RULES if r["category"] == "ATS"]
    crm_list = [r["name"] for r in CATEGORY_RULES if r["category"] == "CRM"]
    email_list = [r["name"] for r in CATEGORY_RULES if r["category"] == "Email"]
    cloud_list = [r["name"] for r in CATEGORY_RULES if r["category"] in ("Cloud Infrastructure", "Email API", "Marketing Automation")]

    return {
        "success": True,
        "ats_systems": sorted(list(set(ats_list))),
        "crm_systems": sorted(list(set(crm_list))),
        "email_providers": sorted(list(set(email_list))),
        "cloud_and_marketing": sorted(list(set(cloud_list))),
        "cached_domains": len(TechStackFingerprinter._cache),
        "cached_identities": len(HashIdentityResolver._cache),
    }


@router.get("/autonomous-engine-stats")
def get_autonomous_engine_stats(
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Returns live real-time operational telemetry of the continuous 24/7 autonomous enrichment
    and profile sweeper engine.
    """
    from ..services.autonomous_profile_sweeper import autonomous_sweeper
    telemetry = autonomous_sweeper.get_telemetry()
    return {
        "success": True,
        "autonomous_engine": telemetry,
    }


@router.get("/web-harvest-stats")
def get_web_harvest_stats(
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Returns live real-time operational telemetry of the WebHarvest Autonomous
    Web Discovery Engine — proactive web crawling for new profile discovery.
    """
    from ..services.web_harvest_engine import web_harvest_engine
    telemetry = web_harvest_engine.get_telemetry()
    return {
        "success": True,
        "web_harvest_engine": telemetry,
    }


@router.get("/offline-buffer-status")
def get_offline_buffer_status(
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Returns real-time status of the Offline Harvest Buffer & Render Watchdog.

    Shows:
    - render_online: Whether Render cloud backend is currently reachable
    - pending_buffered: Number of profiles waiting to be flushed when Render wakes up
    - total_flushed: Total profiles successfully flushed to production since last restart
    - buffer_db_path: Path to the local SQLite buffer database
    """
    from ..services.offline_buffer import offline_buffer
    stats = offline_buffer.get_stats()
    return {
        "success": True,
        "offline_buffer": stats,
    }


@router.post("/offline-buffer-flush")
def trigger_offline_buffer_flush(
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Manually triggers a flush of all pending offline buffered profiles to production.
    Normally this happens automatically when Render wakes up, but this allows manual override.
    """
    from ..services.offline_buffer import offline_buffer
    pending_before = offline_buffer.get_pending_count()
    if pending_before == 0:
        return {"success": True, "message": "No pending profiles to flush.", "flushed": 0}
    result = offline_buffer.flush_pending_to_production()
    return {
        "success": True,
        "message": f"Flushed {result['flushed']} profiles to production.",
        "result": result,
        "pending_before": pending_before,
    }


@router.get("/web-harvest-reports")
def get_web_harvest_reports(
    limit: int = Query(50, ge=1, le=200),
    source: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Returns granular forensic reports of all profiles and companies discovered
    by autonomous background crawlers and multi-source pipelines.
    Includes exact source URLs, extraction confidence, and database commit status.
    By default, isolates server-side web harvest discoveries and excludes desktop screen captures.
    """
    from ..models.staging_models import DiscoveryStaging
    query = db.query(DiscoveryStaging)

    if source and source.upper() == "ALL":
        # Explicit request for all sources including visual desktop captures
        pass
    elif source:
        query = query.filter(DiscoveryStaging.extraction_source.ilike(f"%{source}%"))
    else:
        # Default: Show server-side web harvest crawler pipelines; exclude local visual desktop OCR captures
        query = query.filter(
            ~DiscoveryStaging.extraction_source.in_(["visual_dom_fusion", "desktop_ocr", "desktop_scout"])
        )

    if status and status.upper() != "ALL":
        st = status.upper()
        if st in ("COMMITTED", "PROMOTED"):
            query = query.filter(
                (DiscoveryStaging.processing_status.in_(["committed", "promoted", "COMMITTED", "PROMOTED"])) |
                (DiscoveryStaging.decision.in_(["ACCEPT", "COMMIT", "COMMITTED", "PROMOTED"]))
            )
        elif st in ("REJECTED", "REJECT"):
            query = query.filter(
                (DiscoveryStaging.processing_status.in_(["rejected", "REJECTED"])) |
                (DiscoveryStaging.decision.ilike("%REJECT%"))
            )
        elif st in ("REVIEW",):
            query = query.filter(
                DiscoveryStaging.processing_status.in_(["review", "REVIEW"])
            )
        elif st in ("PENDING",):
            query = query.filter(
                DiscoveryStaging.processing_status.in_(["pending", "PENDING"])
            )

    try:
        records = query.order_by(DiscoveryStaging.id.desc()).limit(limit).all()
    except Exception as q_err:
        logger.warning("[WEBHARVEST] Reports query error: %s. Attempting self-healing schema migration...", q_err)
        try:
            db.rollback()
            cols_to_heal = [
                ("entity_type", "VARCHAR(30)"),
                ("page_type", "VARCHAR(50)"),
                ("canonical_profile_url", "VARCHAR(500)"),
                ("field_confidence_json", "TEXT"),
                ("evidence_json", "TEXT"),
                ("geo_region", "VARCHAR(30)"),
                ("geo_confidence", "FLOAT"),
            ]
            for col, col_type in cols_to_heal:
                try:
                    db.execute(text(f"ALTER TABLE discovery_staging ADD COLUMN IF NOT EXISTS {col} {col_type}"))
                    db.commit()
                except Exception:
                    db.rollback()
            records = query.order_by(DiscoveryStaging.id.desc()).limit(limit).all()
        except Exception as retry_err:
            db.rollback()
            logger.error("[WEBHARVEST] Self-healing schema migration failed: %s", retry_err)
            records = []
    
    # ── Retroactive Self-Healing Entity Audit & Classification ────────────
    # Records without entity_type, misclassified records (e.g. human names labeled
    # as COMPANY, company names labeled as PERSON), timestamp-polluted names,
    # and platform-contaminated company fields are automatically audited, cleaned,
    # and persisted back to the database.
    try:
        from ..services.entity_classifier import entity_classifier as _ec
        from ..utils.normalizer import is_company_name, validate_human_name, is_platform_name
        
        # ── Rule 5 Mandate: Company Disinfection ────────────────────────
        # If raw_company is a platform name (Linkedin, Facebook, etc.),
        # infer the true employer from /company/<slug>/ in source_url.
        PLATFORM_COMPANIES = {
            'linkedin', 'facebook', 'instagram', 'twitter', 'google',
            'youtube', 'reddit', 'pinterest', 'tiktok', 'snapchat',
            'github', 'stackoverflow', 'medium', 'quora', 'wikipedia',
            'www.linkedin.com', 'www.facebook.com', 'www.instagram.com',
        }
        
        def _infer_company_from_url(url: str) -> str:
            """Extract company slug from LinkedIn /company/<slug>/ URL and humanize it."""
            if not url:
                return ''
            m = re.search(r'/company/([^/?#]+)', url)
            if m:
                slug = m.group(1).strip().rstrip('/')
                # Humanize slug: insourcenow -> Insource Now, actalent-services -> Actalent Services
                humanized = re.sub(r'[-_]+', ' ', slug).strip()
                # Title-case each word
                return ' '.join(w.capitalize() for w in humanized.split())
            return ''

        reclassified_any = False
        for r in records:
            current_type = getattr(r, 'entity_type', None)
            raw_n = r.raw_name or ''
            
            # Clean timestamp noise from raw_name e.g. "Fineta Consulting · 20 minutes ago"
            cleaned_n = re.sub(r"\s*[·•|]\s*\d+\s*(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?|secs?|mins?|hrs?|d|w|m|h|y)\s*ago.*$", "", raw_n, flags=re.IGNORECASE).strip()
            cleaned_n = re.sub(r"\s*[·•|]\s*(?:reposted|shared|liked).*$", "", cleaned_n, flags=re.IGNORECASE).strip()
            if cleaned_n != raw_n and len(cleaned_n) >= 2:
                r.raw_name = cleaned_n
                reclassified_any = True

            # Clean trailing certifications, degrees, and credential noise from raw_name e.g. "Dina Southwell Capm"
            is_valid_h, clean_h, _ = validate_human_name(cleaned_n)
            if is_valid_h and clean_h and clean_h != cleaned_n:
                r.raw_name = clean_h
                reclassified_any = True

            # ── Rule 5: Company Disinfection ──────────────────────────
            # If raw_company is a platform name, infer real company from URL
            raw_co = (r.raw_company or '').strip()
            if raw_co and raw_co.lower().replace('.', '').replace('www', '').strip() in PLATFORM_COMPANIES:
                inferred = _infer_company_from_url(r.source_url)
                if inferred and len(inferred) >= 2:
                    r.raw_company = inferred
                    reclassified_any = True
                    logger.info("[WEBHARVEST] Rule 5 company disinfection: '%s' -> '%s' (from %s)", raw_co, inferred, r.source_url)
            
            # ── Handle Name Recovery ──────────────────────────────────
            # If raw_name is a mashed handle (e.g. Navarettepcs, Juliehunden)
            # and raw_title contains a valid human name, recover it
            raw_t = (r.raw_title or '').strip()
            if raw_t and r.raw_name:
                is_name_valid, _, _ = validate_human_name(r.raw_name)
                if not is_name_valid and not is_company_name(r.raw_name):
                    # raw_name failed validation — check if raw_title has a name
                    # Clean certifications from title: "Julie Hunden, PMP, CSM" -> "Julie Hunden"
                    title_clean = re.sub(r',\s*(?:PMP|CSM|ITIL|CPA|PHR|SPHR|MBA|CFA|SHRM|SCP|CISSP|AWS|CKA|PE|RN|MD|JD|PhD|EdD|CCNA|MCSE)[\s,].*$', '', raw_t, flags=re.IGNORECASE).strip()
                    title_clean = re.sub(r'\s*\(.*?\)', '', title_clean).strip()
                    is_title_name, clean_title_name, _ = validate_human_name(title_clean)
                    if is_title_name and clean_title_name:
                        r.raw_name = clean_title_name
                        reclassified_any = True
                        logger.info("[WEBHARVEST] Handle name recovery: title '%s' -> name '%s'", raw_t, clean_title_name)

            # Check if record needs reclassification:
            # 1. Missing entity_type
            # 2. Labeled COMPANY but is a valid human name and not a company
            # 3. Labeled PERSON but is an obvious company name or starts with promotional/CTA noise
            # 4. Any record matching promotional, CTA, or feed noise patterns
            is_human_candidate = False
            try:
                is_human_candidate, _, _ = validate_human_name(r.raw_name)
            except Exception:
                pass

            is_comp_candidate = False
            try:
                is_comp_candidate = is_company_name(r.raw_name)
            except Exception:
                pass

            needs_reclass = (
                not current_type
                or (current_type == 'COMPANY' and is_human_candidate and not is_comp_candidate)
                or (current_type == 'PERSON' and is_comp_candidate)
                or (current_type == 'PERSON' and r.processing_status == 'rejected' and not is_human_candidate)
                or (r.processing_status == 'rejected' and any(k in (r.decision or '') for k in ['NON_LINKEDIN', 'NON_HUMAN', 'NOISE', 'SPAM', 'ADULT']))
                or bool(re.search(r"^(?:unlock|discover|explore|learn more|try|feed post|more groups|people also viewed)\b", (r.raw_name or '').lower()))
                or len((r.raw_name or '').split()) >= 6
            )
            
            if needs_reclass:
                try:
                    result = _ec.classify(
                        raw_name=r.raw_name,
                        raw_title=r.raw_title,
                        raw_company=r.raw_company,
                        raw_email=r.raw_email,
                        raw_phone=r.raw_phone,
                        source_url=r.source_url,
                        source_page_title=getattr(r, 'source_page_title', None),
                        extraction_source=getattr(r, 'extraction_source', None),
                    )
                    new_type = result['entity_type']
                    if r.processing_status == 'rejected' and any(k in (r.decision or '') for k in ['NON_LINKEDIN', 'NON_HUMAN', 'NOISE', 'SPAM', 'ADULT']):
                        new_type = 'NOISE'
                    r.entity_type = new_type
                    if new_type == 'NOISE':
                        r.processing_status = 'rejected'
                        r.decision = 'REJECT_NOISE'
                        r.decision_reason = result.get('reason', 'Classified as NOISE')
                    elif new_type == 'PERSON' and r.decision == 'COMPANY_COMMITTED':
                        r.decision = 'ACCEPT_PERSON'
                        r.decision_reason = f"Classified as PERSON: {result.get('reason', '')}"
                    elif new_type == 'JOB_POSTING':
                        r.decision = 'JOB_CAPTURED'
                        r.decision_reason = f"Classified as JOB_POSTING: {result.get('reason', '')}"
                    elif new_type == 'COMPANY' and r.decision == 'ACCEPT_PERSON':
                        r.decision = 'COMPANY_COMMITTED'
                        r.decision_reason = f"Classified as COMPANY: {result.get('reason', '')}"
                    db.add(r)
                    reclassified_any = True
                except Exception:
                    if not current_type:
                        r.entity_type = 'PERSON'
        
        if reclassified_any:
            try:
                db.commit()
                logger.info("[WEBHARVEST] Successfully audited & self-healed records in batch")
            except Exception:
                db.rollback()
    except Exception as ec_err:
        logger.debug("[WEBHARVEST] Entity audit note: %s", ec_err)

    reports = []
    for r in records:
        meta = {}
        if r.metadata_json:
            try:
                meta = json.loads(r.metadata_json)
            except Exception:
                meta = {}
                
        reports.append({
            "id": r.id,
            "discovery_id": r.discovery_id,
            "entity_type": getattr(r, "entity_type", None) or "PERSON",
            "name": r.raw_name,
            "title": r.raw_title,
            "company": r.raw_company,
            "email": r.raw_email,
            "phone": r.raw_phone,
            "linkedin": r.raw_linkedin,
            "location": r.raw_location,
            "source_url": r.source_url,
            "source_domain": meta.get("source_domain") or (r.source_url.split('/')[2] if r.source_url and '/' in r.source_url else "—"),
            "extraction_source": r.extraction_source or "web_harvest",
            "quality_score": r.quality_score,
            "dom_confidence": r.dom_confidence,
            "geo_region": getattr(r, "geo_region", None) or "NA",
            "geo_confidence": getattr(r, "geo_confidence", None),
            "processing_status": r.processing_status,
            "decision": r.decision,
            "decision_reason": r.decision_reason,
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "processed_at": r.processed_at.isoformat() if r.processed_at else None,
            "harvest_cycle": meta.get("harvest_cycle", 1),
            "discovery_method": meta.get("discovery_method", "autonomous_web_crawl"),
            "smtp_verification": meta.get("smtp_verification"),
        })

    return {
        "success": True,
        "total_reports": len(reports),
        "reports": reports
    }


@router.post("/web-harvest-trigger")
async def trigger_web_harvest_cycle(
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Manually triggers an immediate autonomous web harvest & crawl cycle in the background.
    """
    import asyncio
    from ..services.web_harvest_engine import web_harvest_engine
    
    # Run cycle asynchronously in background thread
    asyncio.create_task(asyncio.to_thread(web_harvest_engine._run_harvest_cycle))
    
    return {
        "success": True,
        "message": "Autonomous WebHarvest crawl cycle triggered successfully in the background.",
        "triggered_at": datetime.now(timezone.utc).isoformat()
    }


@router.post("/reclassify-entities")
def reclassify_all_entities(
    batch_size: int = Query(200, ge=20, le=1000),
    max_records: int = Query(2000, ge=10, le=50000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Bulk retroactive entity reclassification.
    Reclassifies discovery_staging records using the new EntityTypeClassifier.
    Fixes historically misclassified records (e.g. PERSON names labeled as COMPANY,
    timestamps in names, UI noise).
    Uses keyset pagination for high performance.
    """
    from ..models.staging_models import DiscoveryStaging
    from ..services.entity_classifier import entity_classifier as _ec
    
    last_id = 0
    total_reclassified = 0
    type_counts = {}
    
    while total_reclassified < max_records:
        fetch_limit = min(batch_size, max_records - total_reclassified)
        records = db.query(DiscoveryStaging).filter(
            DiscoveryStaging.id > last_id
        ).order_by(
            DiscoveryStaging.id.asc()
        ).limit(fetch_limit).all()
        
        if not records:
            break
        
        last_id = records[-1].id
        
        for r in records:
            raw_n = r.raw_name or ''
            # Clean timestamp noise
            cleaned_n = re.sub(r"\s*[·•|]\s*\d+\s*(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?|secs?|mins?|hrs?|d|w|m|h|y)\s*ago.*$", "", raw_n, flags=re.IGNORECASE).strip()
            cleaned_n = re.sub(r"\s*[·•|]\s*(?:reposted|shared|liked).*$", "", cleaned_n, flags=re.IGNORECASE).strip()
            if cleaned_n != raw_n and len(cleaned_n) >= 2:
                r.raw_name = cleaned_n

            try:
                result = _ec.classify(
                    raw_name=r.raw_name,
                    raw_title=r.raw_title,
                    raw_company=r.raw_company,
                    raw_email=r.raw_email,
                    raw_phone=r.raw_phone,
                    source_url=r.source_url,
                    source_page_title=getattr(r, 'source_page_title', None),
                    extraction_source=getattr(r, 'extraction_source', None),
                )
                new_type = result['entity_type']
                r.entity_type = new_type
                if new_type == 'NOISE':
                    r.processing_status = 'rejected'
                    r.decision = 'REJECT_NOISE'
                    r.decision_reason = result.get('reason', 'Classified as NOISE')
                elif new_type == 'PERSON' and r.decision == 'COMPANY_COMMITTED':
                    r.decision = 'ACCEPT_PERSON'
                    r.decision_reason = f"Classified as PERSON: {result.get('reason', '')}"
                elif new_type == 'JOB_POSTING':
                    r.decision = 'JOB_CAPTURED'
                    r.decision_reason = f"Classified as JOB_POSTING: {result.get('reason', '')}"
                elif new_type == 'COMPANY' and r.decision == 'ACCEPT_PERSON':
                    r.decision = 'COMPANY_COMMITTED'
                    r.decision_reason = f"Classified as COMPANY: {result.get('reason', '')}"
                
                db.add(r)
                type_counts[new_type] = type_counts.get(new_type, 0) + 1
                total_reclassified += 1
            except Exception as classify_err:
                logger.debug("[RECLASSIFY] Error on id=%s: %s", r.id, classify_err)
        
        try:
            db.commit()
        except Exception as commit_err:
            db.rollback()
            logger.error("[RECLASSIFY] Commit error: %s", commit_err)
            break
            
    return {
        "success": True,
        "total_reclassified": total_reclassified,
        "entity_type_breakdown": type_counts,
        "message": f"Reclassified {total_reclassified} records with new entity type classifier"
    }

# ── Multi-Source Web Intelligence & Staging Reconciliation Endpoints ─────────

class CompanyTargetRequest(BaseModel):
    company_name: str = Field(..., description="Target company name (e.g. 'Insight Global')")
    domain: str = Field(..., description="Target company domain (e.g. 'insightglobal.com')")
    max_profiles: Optional[int] = Field(5, ge=1, le=20)


@router.post("/xray/harvest-company")
def harvest_xray_company(
    req: CompanyTargetRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Executes an autonomous Search Engine X-Ray Dorking pass to mine active recruiters
    and talent acquisition leaders for a company, verifying deliverability via Port 25 SMTP.
    """
    from ..services.search_xray_harvester import search_xray_harvester
    staged = search_xray_harvester.harvest_company(
        company_name=req.company_name,
        domain=req.domain,
        db=db,
        max_profiles=req.max_profiles,
        owner_user_id=current_user.id
    )
    return {
        "success": True,
        "source": "search_xray",
        "company": req.company_name,
        "domain": req.domain,
        "profiles_staged": len(staged),
        "results": staged,
        "stats": search_xray_harvester.stats,
    }


@router.post("/ats/scan-company")
def scan_ats_company(
    req: CompanyTargetRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Scans public corporate ATS boards (Greenhouse, Lever) for the target company
    to extract active hiring managers, recruiters, and contact points.
    """
    from ..services.ats_board_harvester import ats_board_harvester
    staged = ats_board_harvester.harvest_company(
        company_name=req.company_name,
        domain=req.domain,
        db=db,
        max_profiles=req.max_profiles,
        owner_user_id=current_user.id
    )
    return {
        "success": True,
        "source": "ats_job_board",
        "company": req.company_name,
        "domain": req.domain,
        "profiles_staged": len(staged),
        "results": staged,
        "stats": ats_board_harvester.stats,
    }


@router.post("/git/mine-commits")
def mine_git_commits(
    domain: str = Query(..., description="Target corporate domain (e.g. 'gitlab.com')"),
    company_name: Optional[str] = Query(None, description="Optional company name"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Mines public git commit logs and author headers to discover 100% ground-truth
    verified corporate emails, establishing locked CompanyEmailPatterns.
    """
    from ..services.git_commit_miner import git_commit_miner
    comp_name = company_name or domain.split(".")[0].capitalize()
    staged = git_commit_miner.mine_company_domain(
        company_name=comp_name,
        domain=domain,
        db=db,
        max_contacts=5,
        owner_user_id=current_user.id
    )
    return {
        "success": True,
        "source": "git_commit_mine",
        "domain": domain,
        "contacts_staged": len(staged),
        "results": staged,
        "stats": git_commit_miner.stats,
    }


@router.post("/reconcile-staging")
def reconcile_staging_pipeline(
    batch_size: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Executes a safe, non-destructive reconciliation pass of discovery_staging:
    - Enriches existing recruiters with missing fields (phone, title, LinkedIn, location)
    - Runs Port 25 live SMTP verification on emails
    - Safely promotes verified fresh talent into the master catalog
    """
    from ..services.db_auto_enricher import db_auto_enricher
    result = db_auto_enricher.reconcile_staging_batch(db=db, limit=batch_size)
    return {
        "success": True,
        "reconciliation": result,
        "lifetime_stats": db_auto_enricher.stats,
    }


@router.get("/multi-source-stats")
def get_multi_source_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Aggregated operational intelligence telemetry across all external data sources:
    Search X-Ray, ATS Job Boards, Git Commit Mining, WebHarvest, and Email Signatures.
    """
    from ..models.staging_models import DiscoveryStaging
    from ..services.search_xray_harvester import search_xray_harvester
    from ..services.ats_board_harvester import ats_board_harvester
    from ..services.git_commit_miner import git_commit_miner
    from ..services.db_auto_enricher import db_auto_enricher

    from sqlalchemy import func
    counts_by_source = (
        db.query(DiscoveryStaging.extraction_source, func.count(DiscoveryStaging.id))
        .group_by(DiscoveryStaging.extraction_source)
        .all()
    )

    breakdown = {src: cnt for src, cnt in counts_by_source}
    total_staged = sum(breakdown.values())

    return {
        "success": True,
        "total_staged_observations": total_staged,
        "source_breakdown": breakdown,
        "engine_telemetry": {
            "search_xray": search_xray_harvester.stats,
            "ats_harvester": ats_board_harvester.stats,
            "git_commit_miner": git_commit_miner.stats,
            "db_auto_enricher": db_auto_enricher.stats,
        }
    }


class PriorityTargetRequest(BaseModel):
    company_name: str
    domain: Optional[str] = None


@router.post("/priority-queue-target")
def queue_priority_company_target(
    payload: PriorityTargetRequest,
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Enqueues a high-priority company target into the WebHarvest & X-Ray engine
    to be scraped and mined in the very next cycle.
    """
    from ..services.web_harvest_engine import web_harvest_engine
    enqueued = web_harvest_engine.enqueue_priority_target(
        company_name=payload.company_name,
        domain=payload.domain,
        source=f"admin_manual:{current_user.id}"
    )
    return {
        "success": True,
        "enqueued": enqueued,
        "company_name": payload.company_name,
        "queue_length": len(web_harvest_engine.priority_queue),
        "priority_targets": web_harvest_engine.get_priority_targets(),
    }


@router.get("/priority-targets")
def get_priority_targets(
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """Returns the list of currently queued priority targets."""
    from ..services.web_harvest_engine import web_harvest_engine
    return {
        "success": True,
        "count": len(web_harvest_engine.priority_queue),
        "targets": web_harvest_engine.get_priority_targets(),
    }


@router.post("/sync-parquet")
def sync_promoted_to_parquet(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Dual-Syncs newly promoted PostgreSQL recruiters into the DuckDB Parquet dataset.
    """
    from ..models.models import Recruiter
    from ..services.parquet_writer import parquet_writer
    from ..services.recruiter_store import PARQUET_FILE, recruiter_store
    import duckdb

    promoted_recs = db.query(Recruiter).filter(
        Recruiter.data_source.like("web_intelligence:%")
    ).all()

    con = duckdb.connect()
    p_path = PARQUET_FILE.replace("\\", "/")
    existing_emails = set()
    existing_ids = set()
    try:
        promoted_emails = [r.email.lower() for r in promoted_recs if r.email]
        if promoted_emails:
            escaped = [e.replace("'", "''") for e in promoted_emails]
            in_clause = ", ".join(f"'{e}'" for e in escaped)
            rows = con.execute(f"SELECT recruiter_id, lower(email) FROM read_parquet('{p_path}') WHERE lower(email) IN ({in_clause})").fetchall()
            for r in rows:
                if r[0] is not None:
                    existing_ids.add(r[0])
                if r[1]:
                    existing_emails.add(r[1])
    except Exception as e:
        logger.warning("Error reading parquet in sync-parquet: %s", e)
    finally:
        con.close()

    to_append = []
    seen = set()
    for r in promoted_recs:
        r_email = (r.email or "").strip().lower()
        if r.recruiter_id in existing_ids or (r_email and r_email in existing_emails) or (r_email and r_email in seen):
            continue
        if r_email:
            seen.add(r_email)
        to_append.append({
            "recruiter_id": r.recruiter_id,
            "recruiter_name": r.recruiter_name,
            "title": r.title,
            "company_id": r.company_id,
            "email": r.email,
            "phone": r.phone,
            "linkedin": r.linkedin,
            "location": r.location,
            "state": getattr(r, "state", None),
            "email_status": r.email_status,
            "email_confidence": r.email_confidence,
            "data_source": r.data_source,
            "notes": r.notes,
            "quality_score": r.email_confidence or 85,
            "completeness_score": 85,
            "is_active": True,
            "created_at": r.created_at.isoformat() if r.created_at else datetime.utcnow().isoformat(),
            "updated_at": r.updated_at.isoformat() if r.updated_at else datetime.utcnow().isoformat(),
        })

    appended_count = 0
    if to_append:
        appended_count = parquet_writer.append_records(to_append)

    return {
        "success": True,
        "appended_to_parquet": appended_count,
        "total_promoted_in_db": len(promoted_recs),
        "already_in_parquet": len(existing_emails) or len(existing_ids),
        "total_parquet_records": recruiter_store.get_stats().get("total_recruiters", 0),
    }


class PushToCampaignRequest(BaseModel):
    campaign_id: int
    recruiter_id: Optional[int] = None
    staged_id: Optional[int] = None
    email: Optional[str] = None
    name: Optional[str] = None
    title: Optional[str] = None
    company: Optional[str] = None


@router.post("/push-to-campaign")
def push_recruiter_to_campaign(
    payload: PushToCampaignRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Direct 1-Click Outreach Bridge: Enrolls a discovered recruiter directly
    into an active campaign sequence step.
    """
    from ..models.campaigns import Campaign, CampaignRecruiter, SequenceStep
    from ..models.models import Recruiter
    from sqlalchemy import func

    campaign = db.query(Campaign).filter(
        Campaign.campaign_id == payload.campaign_id,
        Campaign.user_id == current_user.id
    ).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")

    first_step = db.query(SequenceStep).filter(
        SequenceStep.campaign_id == payload.campaign_id,
        SequenceStep.is_active == True
    ).order_by(SequenceStep.step_order.asc()).first()

    recruiter = None
    if payload.recruiter_id:
        recruiter = db.query(Recruiter).filter(Recruiter.recruiter_id == payload.recruiter_id).first()
    elif payload.email:
        recruiter = db.query(Recruiter).filter(func.lower(Recruiter.email) == payload.email.lower()).first()

    if not recruiter and payload.email:
        recruiter = Recruiter(
            user_id=current_user.id,
            recruiter_name=payload.name or payload.email.split("@")[0],
            email=payload.email.lower(),
            title=payload.title or "Recruiter",
            data_source="web_harvest_campaign_bridge",
        )
        db.add(recruiter)
        db.flush()

    if not recruiter:
        raise HTTPException(status_code=400, detail="Could not resolve recruiter identity or email")

    existing = db.query(CampaignRecruiter).filter(
        CampaignRecruiter.campaign_id == campaign.campaign_id,
        CampaignRecruiter.recruiter_id == recruiter.recruiter_id
    ).first()

    if existing:
        return {
            "success": True,
            "already_enrolled": True,
            "campaign_id": campaign.campaign_id,
            "campaign_name": campaign.name,
            "recruiter_id": recruiter.recruiter_id,
            "message": f"{recruiter.recruiter_name} is already enrolled in '{campaign.name}'",
        }

    cr = CampaignRecruiter(
        campaign_id=campaign.campaign_id,
        recruiter_id=recruiter.recruiter_id,
        current_step_id=first_step.step_id if first_step else None,
        status="pending",
        enrolled_at=datetime.now(timezone.utc),
        next_send_at=campaign.start_at or datetime.now(timezone.utc),
    )
    db.add(cr)
    db.commit()

    return {
        "success": True,
        "already_enrolled": False,
        "campaign_id": campaign.campaign_id,
        "campaign_name": campaign.name,
        "recruiter_id": recruiter.recruiter_id,
        "recruiter_name": recruiter.recruiter_name,
        "email": recruiter.email,
        "message": f"Successfully enrolled {recruiter.recruiter_name} into '{campaign.name}'!",
    }


# ── Frontier 2: Multi-Surface Waterfall OSINT Endpoints ────────────────────────

@router.post("/waterfall-osint/{recruiter_id}")
def run_waterfall_osint_enrichment(
    recruiter_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Frontier 2: Runs Zero-Cost Multi-Surface Waterfall OSINT Triangulation on a candidate.
    Cascades through Gravatar Identity, GitHub Radar, DuckDuckGo X-Ray, and RFC SMTP checks.
    Extracts direct phone numbers, personal emails, social URLs, and commits to catalog & Parquet.
    """
    from ..services.waterfall_osint_engine import waterfall_osint_engine
    dossier = waterfall_osint_engine.enrich_recruiter(db, recruiter_id)
    if not dossier:
        raise HTTPException(status_code=404, detail=f"Recruiter #{recruiter_id} not found")

    # Dual-Sync update to DuckDB Parquet if phone or personal email was found
    if dossier.direct_phone or dossier.personal_email:
        try:
            update_payload = {
                "recruiter_id": recruiter_id,
                "phone": dossier.direct_phone,
                "phone2": dossier.secondary_phone,
                "email2": dossier.personal_email,
                "linkedin": dossier.linkedin_url,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
            parquet_writer.append_records([update_payload])
        except Exception as pq_err:
            logger.warning("[WATERFALL_OSINT] Parquet sync notice: %s", pq_err)

    return {
        "success": True,
        "recruiter_id": recruiter_id,
        "dossier": dossier.to_dict(),
    }


@router.get("/waterfall-osint/stats")
def get_waterfall_osint_stats(
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """Returns real-time telemetry from the Waterfall OSINT Engine."""
    from ..services.waterfall_osint_engine import waterfall_osint_engine
    return waterfall_osint_engine.get_telemetry()


# ── Frontier 3: Existing Candidate Deep Web Enrichment & Healing Endpoints ─────

class BatchExistingEnrichRequest(BaseModel):
    recruiter_ids: List[int] = Field(..., max_items=25, description="List of recruiter IDs to enrich and heal from web")


@router.post("/enrich-existing-candidate/{recruiter_id}")
def enrich_existing_candidate_endpoint(
    recruiter_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Enriches, corrects, and heals an existing candidate record by searching the web.
    - Sanitizes noisy names (removes certifications, decouples degrees)
    - Cleans run-on multi-pipe headline titles
    - Discovers direct phone numbers and verified LinkedIn URLs
    - Attaches genuine work experience, education, and skills (Zero Fabrication)
    - Deactivates non-human UI noise
    - Dual-syncs to PostgreSQL and DuckDB Parquet
    """
    from ..services.existing_record_web_enricher import existing_record_web_enricher
    result = existing_record_web_enricher.enrich_and_heal_candidate(recruiter_id, db)
    if not result.get("success"):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=result.get("error", f"Candidate #{recruiter_id} not found or failed to enrich")
        )
    return result


@router.post("/batch-enrich-existing")
@limiter.limit("10/minute")
def batch_enrich_existing_candidates(
    request: Request,
    req: BatchExistingEnrichRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Batches deep web enrichment across multiple existing recruiter IDs.
    """
    from ..services.existing_record_web_enricher import existing_record_web_enricher
    results = []
    for rid in req.recruiter_ids:
        try:
            r = existing_record_web_enricher.enrich_and_heal_candidate(rid, db)
            results.append(r)
        except Exception as e:
            results.append({"recruiter_id": rid, "success": False, "error": str(e)})

    return {
        "success": True,
        "processed_count": len(results),
        "healed_count": len([r for r in results if r.get("success")]),
        "results": results,
    }


@router.post("/web-enricher/trigger-cycle")
def trigger_existing_web_enrichment_cycle(
    limit: int = Query(5, ge=1, le=20),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Manually triggers an autonomous web enrichment and healing pass on the highest-priority pending candidates.
    """
    from ..services.existing_record_web_enricher import existing_record_web_enricher
    batch_res = existing_record_web_enricher.run_enrichment_batch(batch_size=limit)
    return {
        "success": True,
        **batch_res
    }


@router.get("/web-enricher/stats")
def get_existing_web_enricher_stats(
    current_user: User = Depends(get_current_user_from_request),
) -> Dict[str, Any]:
    """
    Returns real-time statistics from the Existing Candidate Deep Web Enrichment & Healing Engine.
    """
    from ..services.existing_record_web_enricher import existing_record_web_enricher
    return existing_record_web_enricher.get_telemetry()




