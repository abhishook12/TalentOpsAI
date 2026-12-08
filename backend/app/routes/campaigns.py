import json
import re
import hashlib
from uuid import UUID, uuid4
from sqlalchemy.exc import IntegrityError
import time
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

logger = logging.getLogger("talentops.campaigns")

import asyncio
import os
import smtplib
from email.message import EmailMessage
from fastapi import APIRouter, Depends, HTTPException, Query, BackgroundTasks, Request
from fastapi.responses import StreamingResponse, JSONResponse
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from ..database import get_db
from ..core.limiter import limiter
from ..services.auth_service import get_current_user_from_request
from ..models.auth_models import User
from ..models.campaigns import (
    Campaign,
    CampaignLaunch,
    CampaignRecruiter,
    CampaignRecruiterStatus,
    CampaignStatus,
    EmailTemplate,
    SequenceStep,
    EmailSignature,
    ensure_campaign_tables,
)
from ..models.models import Recruiter
from ..utils.title_normalizer import classify_taxonomy_category

from ..database import get_db, SessionLocal

router = APIRouter()

class ABTestConfig(BaseModel):
    enabled: bool = True
    variant_b_subject: Optional[str] = None
    variant_b_body: Optional[str] = None
    test_sample_percent: int = 20

class RecipientItem(BaseModel):
    email: str
    name: Optional[str] = None
    role: Optional[str] = None
    company: Optional[str] = None
    recruiter_id: Optional[int] = None
    status: Optional[str] = "valid"

class LaunchCampaignRequest(BaseModel):
    launch_key: Optional[UUID] = None
    campaign_id: Optional[int] = None
    name: Optional[str] = "New Campaign"
    from_email: str
    sender_account_id: Optional[int] = None
    signature_id: Optional[int] = None
    cc: Optional[str] = None
    bcc: Optional[str] = None
    subject: str
    body: str
    recipients: list[RecipientItem]
    ab_test: Optional[ABTestConfig] = None
    smart_timezone: bool = False
    exclude_risky: bool = True


from ..services.corporate_intel_enricher import (
    PUBLIC_EMAIL_DOMAINS,
    KNOWN_DOMAIN_MAP,
    format_domain_to_company_name,
    detect_dominant_company_from_recipients,
    extract_clean_person_name,
    resolve_or_create_company,
    scrape_and_enrich_company_site,
)


def _prepare_launch(user_id: int, key: str):
    from ..services.send_engine import schedule_campaign_prime_time
    from ..services.campaign_preflight import run_preflight_check

    with SessionLocal() as db:
        receipt = db.query(CampaignLaunch).filter_by(user_id=user_id, launch_key=key)
        # Claim and prepare in one transaction. A crash rolls the claim back.
        if receipt.filter_by(state="queued").update({"state": "preparing"}, synchronize_session=False) != 1:
            return None
        job = receipt.one()
        campaign_id = job.campaign_id
        campaign = db.query(Campaign).filter_by(campaign_id=campaign_id).with_for_update().one()
        if campaign.status != "queued":
            job.state, job.payload = "cancelled", None
            db.commit()
            return None
        request = LaunchCampaignRequest.model_validate_json(job.payload)
        companies_to_enrich = set()

        # Guarantee campaign name reflects dominant company if left as default
        if not campaign.name or campaign.name.strip() in ["New Campaign", "Draft", ""]:
            auto_comp = detect_dominant_company_from_recipients(request.recipients, db)
            if auto_comp:
                campaign.name = auto_comp
                db.flush()
                
        # 1. Upsert template & step 1
        first_step = db.query(SequenceStep).filter(SequenceStep.campaign_id == campaign_id).order_by(SequenceStep.step_order.asc()).first()
        t = None
        if first_step and first_step.template_id:
            t = db.query(EmailTemplate).filter(EmailTemplate.template_id == first_step.template_id).first()
            
        if not t:
            t = EmailTemplate(
                campaign_id=campaign_id,
                user_id=user_id,
                name=request.subject or "Campaign Email",
                subject=request.subject or "",
                body=request.body or ""
            )
            db.add(t)
            db.flush()
            if not first_step:
                first_step = db.query(SequenceStep).filter(
                    SequenceStep.campaign_id == campaign_id,
                    SequenceStep.step_order == 1
                ).first()
                if not first_step:
                    first_step = SequenceStep(campaign_id=campaign_id, step_order=1, template_id=t.template_id)
                    db.add(first_step)
                    db.flush()
                else:
                    first_step.template_id = t.template_id
            else:
                first_step.template_id = t.template_id
        else:
            t.name = request.subject or "Campaign Email"
            t.subject = request.subject or ""
            t.body = request.body or ""
            
        # 2. Batch resolve / create Recruiters & CampaignRecruiters
        # Gate 0: Hard-block synthetic / placeholder emails from being enrolled
        email_map = {}
        BLOCKED_EMAIL_DOMAINS = {"noemail.talentops", "unknown.com", "noemail.com"}
        for rec in request.recipients:
            raw_email = str(rec.email or "").strip()
            # Reject null, empty, "None", or placeholder-domain emails
            if not raw_email or raw_email.lower() == "none":
                continue
            parts = [e.strip().lower() for e in re.split(r'[,;\s]+', raw_email) if e.strip() and '@' in e]
            for clean_email in parts:
                domain = clean_email.split('@')[-1] if '@' in clean_email else ""
                if domain in BLOCKED_EMAIL_DOMAINS or not domain:
                    continue
                if clean_email and clean_email not in email_map:
                    email_map[clean_email] = rec

        if email_map:
            from ..services.corporate_intel_enricher import (
                extract_clean_person_name,
                scrape_and_enrich_company_site,
                PUBLIC_EMAIL_DOMAINS
            )
            from ..services.company_canonical_service import resolve_or_create_company as resolve_canonical_company
            from ..services.email_validation_service import validate_recruiter_email
            from ..services.person_dedup_service import compute_completeness_score
            from ..utils.company_identity import is_suspicious_domain_syntax

            emails_list = [e for e in email_map.keys() if not is_suspicious_domain_syntax(e.split('@')[-1])]
            email_map = {e: email_map[e] for e in emails_list}
            if not emails_list:
                existing_recs = []
            else:
                existing_recs = db.query(Recruiter).filter(func.lower(Recruiter.email).in_(emails_list)).all()
            rec_by_email = {r.email.lower(): r for r in existing_recs}
            for r in existing_recs:
                if r.user_id is None:
                    r.user_id = user_id

            new_recs = []
            companies_to_enrich = set()
            blocked_existing_emails = set()

            for email, rec_item in email_map.items():
                domain = email.split('@')[-1] if '@' in email else ""
                comp = None
                if (domain and domain not in PUBLIC_EMAIL_DOMAINS) or (rec_item.company and str(rec_item.company).strip()):
                    comp, _ = resolve_canonical_company(
                        db,
                        raw_company_name=rec_item.company,
                        email=email,
                        user_id=user_id,
                    )
                    if comp:
                        companies_to_enrich.add(comp.company_id)

                whole_name = extract_clean_person_name(email, rec_item.name)

                if email not in rec_by_email:
                    resolved_name = whole_name or "Recruiter"
                    val_report = validate_recruiter_email(
                        email,
                        person_name=resolved_name,
                        company_name=comp.canonical_name if comp else rec_item.company,
                        company_domain=comp.primary_domain if comp else None,
                        check_mx=False,
                    )
                    if val_report.email_status in ("invalid", "suspicious", "domain_mismatch"):
                        blocked_existing_emails.add(email)
                        continue
                    new_rec = Recruiter(
                        user_id=user_id,
                        email=email,
                        email_domain=domain or None,
                        email_status=val_report.email_status,
                        email_confidence=val_report.email_confidence,
                        is_deliverable=val_report.is_deliverable,
                        suggested_email=val_report.suggested_email,
                        email_validation_reason=val_report.reason,
                        recruiter_name=resolved_name,
                        normalized_recruiter_name=resolved_name.lower(),
                        company_id=comp.company_id if comp else None,
                        company_name_raw=(rec_item.company or (comp.canonical_name if comp else None)),
                        title=rec_item.role,
                        title_source="campaign_import" if rec_item.role else None,
                        taxonomy_category=classify_taxonomy_category(rec_item.role),
                        data_source="campaign_import",
                        trust_score=95
                    )
                    new_rec.completeness_score = compute_completeness_score(new_rec)
                    new_recs.append(new_rec)
                else:
                    existing_r = rec_by_email[email]
                    if getattr(existing_r, "email_status", None) in ("invalid", "suspicious", "domain_mismatch"):
                        blocked_existing_emails.add(email)
                        continue
                    if comp and not existing_r.company_id:
                        existing_r.company_id = comp.company_id
                    if rec_item.company and not getattr(existing_r, "company_name_raw", None):
                        existing_r.company_name_raw = rec_item.company
                    if domain and not getattr(existing_r, "email_domain", None):
                        existing_r.email_domain = domain
                    curr_name = str(existing_r.recruiter_name or "").strip()
                    if whole_name:
                        if not curr_name or curr_name == email.split('@')[0] or curr_name.lower() == email or curr_name == "Recruiter":
                            existing_r.recruiter_name = whole_name
                            existing_r.normalized_recruiter_name = whole_name.lower()
                    elif not curr_name:
                        existing_r.recruiter_name = "Recruiter"
                        existing_r.normalized_recruiter_name = None

            if new_recs:
                db.add_all(new_recs)
                db.flush()
                for r in new_recs:
                    rec_by_email[r.email.lower()] = r

            enroll_candidates = [
                r for e, r in rec_by_email.items()
                if e not in blocked_existing_emails and getattr(r, "merged_into_id", None) is None
            ]
            all_rec_ids = [r.recruiter_id for r in enroll_candidates]
            existing_enrollments = db.query(CampaignRecruiter.recruiter_id).filter(
                CampaignRecruiter.campaign_id == campaign_id,
                CampaignRecruiter.recruiter_id.in_(all_rec_ids)
            ).all() if all_rec_ids else []
            existing_cr_ids = {row[0] for row in existing_enrollments}

            new_crs = []
            for r in enroll_candidates:
                if r.recruiter_id not in existing_cr_ids:
                    existing_cr_ids.add(r.recruiter_id)
                    new_crs.append(CampaignRecruiter(
                        campaign_id=campaign_id,
                        recruiter_id=r.recruiter_id,
                        current_step_id=first_step.step_id,
                        status=CampaignRecruiterStatus.pending.value,
                        enrolled_at=datetime.now(timezone.utc),
                        next_send_at=campaign.start_at or datetime.now(timezone.utc)
                    ))
            if new_crs:
                db.add_all(new_crs)

        # 3. Configure CC, BCC & A/B test if provided
        meta = json.loads(campaign.metadata_json) if campaign.metadata_json else {}
        if request.cc:
            meta["cc"] = request.cc.strip()
        if request.bcc:
            meta["bcc"] = request.bcc.strip()
        if request.ab_test and request.ab_test.enabled and request.ab_test.variant_b_subject:
            meta["ab_test"] = {
                "enabled": True,
                "variant_a": {
                    "subject": request.subject,
                    "body": request.body
                },
                "variant_b": {
                    "subject": request.ab_test.variant_b_subject,
                    "body": request.ab_test.variant_b_body or request.body
                },
                "test_sample_percent": request.ab_test.test_sample_percent
            }
        campaign.metadata_json = json.dumps(meta)

        # 4. Always exclude blocked (invalid/suspicious/domain_mismatch) emails, and exclude unverified if exclude_risky
        cr_records = db.query(CampaignRecruiter).options(joinedload(CampaignRecruiter.recruiter)).filter(
            CampaignRecruiter.campaign_id == campaign_id,
            CampaignRecruiter.status.in_([CampaignRecruiterStatus.pending.value, CampaignRecruiterStatus.queued.value])
        ).all()
        if cr_records:
            emails = [cr.recruiter.email for cr in cr_records if cr.recruiter and cr.recruiter.email]
            names = [cr.recruiter.recruiter_name or '' for cr in cr_records if cr.recruiter]
            pf = run_preflight_check(campaign_id, emails, names)
            exclude_actions = ('review', 'block') if request.exclude_risky else ('block',)
            excluded_emails = {r.email.lower() for r in pf.recipients if r.action in exclude_actions}
            for cr in cr_records:
                if cr.recruiter and cr.recruiter.email and cr.recruiter.email.lower() in excluded_emails:
                    cr.status = CampaignRecruiterStatus.cancelled.value

        job.state, job.payload = "prepared", None
        campaign.status = "active"
        if request.smart_timezone:
            schedule_campaign_prime_time(campaign_id, db)
        db.commit()
        return campaign_id, companies_to_enrich


def _enrich_launch_companies(company_ids):
    for company_id in company_ids:
        with SessionLocal() as db:
            try:
                scrape_and_enrich_company_site(db, company_id)
            except Exception:
                logger.warning("Campaign company enrichment failed for %s", company_id)


async def _dispatch_launch(user_id, key):
    from ..services.send_engine import start_campaign
    try:
        prepared = await asyncio.to_thread(_prepare_launch, user_id, key)
    except Exception:
        logger.exception("Campaign preparation failed")
        with SessionLocal() as db:
            job = db.query(CampaignLaunch).filter_by(user_id=user_id, launch_key=key, state="queued").with_for_update().first()
            if job:
                job.state, job.payload = "failed", None
                db.query(Campaign).filter_by(campaign_id=job.campaign_id, status="queued").update({"status": "failed"})
                db.commit()
        return
    if prepared:
        campaign_id, company_ids = prepared
        await start_campaign(campaign_id)
        await asyncio.to_thread(_enrich_launch_companies, company_ids)


async def recover_queued_launches():
    with SessionLocal() as db:
        keys = db.query(CampaignLaunch.user_id, CampaignLaunch.launch_key).filter_by(state="queued").all()
    for user_id, key in keys:
        await _dispatch_launch(user_id, key)


def _launch_receipt(job, fingerprint):
    if job.fingerprint != fingerprint:
        raise HTTPException(status_code=409, detail="This launch key belongs to a different campaign request.")
    if job.state in ("failed", "cancelled"):
        raise HTTPException(status_code=409, detail=f"Campaign preparation {job.state}. Review the campaign before launching again.")
    return {"status": "queued" if job.state == "queued" else "already_running", "campaign_id": job.campaign_id}


@router.post("/launch")
@limiter.limit("20/minute")
async def api_launch_campaign(
    request: Request,
    payload: LaunchCampaignRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    """Acknowledge only after both the campaign and its preparation job commit."""
    from ..services.send_engine import _check_account_health
    user_id = current_user.id
    key = str(payload.launch_key or uuid4())
    serialized = payload.model_dump_json(exclude={"launch_key"})
    fingerprint = hashlib.sha256(serialized.encode()).hexdigest()
    job = db.get(CampaignLaunch, (user_id, key))
    if job:
        return _launch_receipt(job, fingerprint)

    if not payload.from_email:
        raise HTTPException(status_code=400, detail="Your sending account needs attention. No sender selected.")
        
    valid_recs = [r for r in payload.recipients if r.email and r.email.strip()]
    if not valid_recs:
        raise HTTPException(status_code=400, detail="Please add at least one valid recipient.")
        
    if len(valid_recs) > 200:
        raise HTTPException(status_code=400, detail=f"Cannot launch campaign: Max 200 recipients allowed, but found {len(valid_recs)}.")
        
    healthy, error = _check_account_health(payload.sender_account_id, current_user.id)
    if not healthy:
        raise HTTPException(status_code=400, detail=f"Your sending account needs attention: {error}")
        
    # Get or create campaign
    campaign_id = payload.campaign_id
    if campaign_id:
        campaign = db.query(Campaign).filter(
            Campaign.user_id == current_user.id,
            Campaign.campaign_id == campaign_id
        ).with_for_update().first()
        if not campaign:
            raise HTTPException(status_code=404, detail="Campaign not found")
        if campaign.status in ("active", "queued"):
            return {"status": "already_running", "campaign_id": campaign_id, "message": "Campaign is already running"}
            
        campaign.name = payload.name if payload.name and payload.name != "New Campaign" else campaign.name
        campaign.from_email = payload.from_email
        campaign.sender_account_id = payload.sender_account_id
        campaign.signature_id = payload.signature_id
        campaign.status = "queued"
    else:
        campaign = Campaign(
            user_id=current_user.id,
            name=payload.name or "New Campaign",
            from_email=payload.from_email,
            sender_account_id=payload.sender_account_id,
            signature_id=payload.signature_id,
            status="queued"
        )
        db.add(campaign)
        db.flush()
        campaign_id = campaign.campaign_id

    db.add(CampaignLaunch(user_id=user_id, launch_key=key, campaign_id=campaign_id,
                          payload=serialized, fingerprint=fingerprint, state="queued"))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        winner = db.get(CampaignLaunch, (user_id, key))
        if not winner:
            raise
        return _launch_receipt(winner, fingerprint)
    invalidate_campaigns_cache()
    background_tasks.add_task(_dispatch_launch, user_id, key)
    return {"status": "queued", "campaign_id": campaign_id, "recipient_count": len(valid_recs),
            "message": "Campaign queued."}


class BulkSendRequest(BaseModel):
    emails: list[str]
    subject: str
    body: str
    from_email: str
    cc: Optional[str] = None
    bcc: Optional[str] = None

@router.post("/bulk-send")
def bulk_send_emails(
    request: BulkSendRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user_from_request),
):
    """Retired unsafe SMTP path."""
    raise HTTPException(
        status_code=410,
        detail="Legacy bulk SMTP sending is disabled. Create a campaign to send individual emails through the Outlook Bridge.",
    )


class ValidateRecipientsRequest(BaseModel):
    emails: list[str]

@router.post("/validate-recipients")
def validate_recipients_endpoint(payload: ValidateRecipientsRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    from ..services.recipient_validator import validate_recipients
    from dataclasses import asdict
    result = validate_recipients(payload.emails, db)
    return asdict(result)

class PreflightRequest(BaseModel):
    emails: list[str] = []
    names: list[str] = []

@router.post("/{campaign_id}/preflight")
def api_campaign_preflight(
    campaign_id: int,
    payload: Optional[PreflightRequest] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    """Run a pre-flight deliverability check for all campaign recipients.
    
    Scans every recipient against the DuckDB deliverability store and
    returns a categorised breakdown: safe_to_send, risky_review, blocked.
    """
    from ..services.campaign_preflight import run_preflight_check
    from dataclasses import asdict

    campaign = db.query(Campaign).filter(
        Campaign.user_id == current_user.id,
        Campaign.campaign_id == campaign_id
    ).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")

    # Collect recipient emails — from payload or from database
    if payload and payload.emails:
        emails = payload.emails
        names = payload.names if payload.names else []
    else:
        cr_rows = db.query(CampaignRecruiter).options(joinedload(CampaignRecruiter.recruiter)).filter(
            CampaignRecruiter.campaign_id == campaign_id
        ).all()
        emails = [cr.recruiter.email for cr in cr_rows if cr.recruiter and cr.recruiter.email]
        names = [cr.recruiter.recruiter_name or '' for cr in cr_rows if cr.recruiter]

    if not emails:
        raise HTTPException(status_code=400, detail="No recipients to check")

    result = run_preflight_check(campaign_id, emails, names)
    return asdict(result)


@router.post("/{campaign_id}/auto-heal")
def api_campaign_auto_heal(
    campaign_id: int,
    payload: Optional[PreflightRequest] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    """Auto-heals and repairs undeliverable/typo/blocked emails for a campaign."""
    from ..services.email_healer import email_healer
    from ..services.campaign_preflight import run_preflight_check
    from dataclasses import asdict

    campaign = db.query(Campaign).filter(
        Campaign.user_id == current_user.id,
        Campaign.campaign_id == campaign_id
    ).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")

    if payload and payload.emails:
        emails = payload.emails
        names = payload.names if payload.names else []
    else:
        cr_rows = db.query(CampaignRecruiter).options(joinedload(CampaignRecruiter.recruiter)).filter(
            CampaignRecruiter.campaign_id == campaign_id
        ).all()
        emails = [cr.recruiter.email for cr in cr_rows if cr.recruiter and cr.recruiter.email]
        names = [cr.recruiter.recruiter_name or '' for cr in cr_rows if cr.recruiter]

    # Run Healing
    heal_result = email_healer.heal_campaign_recipients(emails, names)

    # Re-compute preflight with newly healed emails
    healed_map = {h['original_email']: h['repaired_email'] for h in heal_result.get('healed', [])}
    final_emails = [healed_map.get(e, e) for e in emails]

    # Persist repaired emails to PostgreSQL database
    if healed_map:
        for cr in cr_rows:
            if cr.recruiter and cr.recruiter.email in healed_map:
                old_email = cr.recruiter.email
                new_email = healed_map[old_email]
                cr.recruiter.email = new_email
        db.commit()

    updated_preflight = run_preflight_check(campaign_id, final_emails, names)

    return {
        'heal_summary': heal_result,
        'updated_preflight': asdict(updated_preflight)
    }


class SpamCheckPayload(BaseModel):
    subject: str = ""
    body: str = ""


class GenerateSequencePayload(BaseModel):
    target_role: str = "Senior Software Engineer"
    company_name: str = "our company"
    industry: str = "Technology"
    seniority: str = "Senior"
    value_props: str = "competitive equity, flexible remote culture, rapid scale"
    tone: str = "Professional"


class DomainInspectPayload(BaseModel):
    domain: str


@router.post("/preflight-spam-check")
def preflight_spam_check(payload: SpamCheckPayload, current_user: User = Depends(get_current_user_from_request)):
    """
    Analyzes an email template for deliverability risk, spam trigger words, and formatting red flags.
    """
    from ..services.spam_checker import analyze_email_content
    return analyze_email_content(payload.subject, payload.body)


@router.post("/generate-sequence")
def generate_sequence_endpoint(payload: GenerateSequencePayload, current_user: User = Depends(get_current_user_from_request)):
    """
    Synthesizes an AI-driven 3-touch cold outreach sequence tailored to target role and candidate level.
    """
    from ..services.sequence_generator import sequence_generator
    return sequence_generator.generate_sequence(
        target_role=payload.target_role,
        company_name=payload.company_name,
        industry=payload.industry,
        seniority=payload.seniority,
        value_props=payload.value_props,
        tone=payload.tone
    )


@router.post("/inspect-domain-health")
def inspect_domain_health_endpoint(payload: DomainInspectPayload, current_user: User = Depends(get_current_user_from_request)):
    """
    Audits SPF, DKIM, DMARC, and MX records for a sending domain to ensure deliverability compliance.
    """
    from ..services.dns_checker import domain_health_checker
    return domain_health_checker.inspect_domain(payload.domain)


@router.get("/{campaign_id}/deliverability-report")
def api_deliverability_report(
    campaign_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    """Detailed per-recipient deliverability report with tier breakdown."""
    from ..services.campaign_preflight import get_deliverability_report

    campaign = db.query(Campaign).filter(
        Campaign.user_id == current_user.id,
        Campaign.campaign_id == campaign_id
    ).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")

    cr_rows = db.query(CampaignRecruiter).options(joinedload(CampaignRecruiter.recruiter)).filter(
        CampaignRecruiter.campaign_id == campaign_id
    ).all()
    emails = [cr.recruiter.email for cr in cr_rows if cr.recruiter and cr.recruiter.email]

    if not emails:
        return {"campaign_id": campaign_id, "summary": {"total": 0}, "tiers": {}}

    return get_deliverability_report(campaign_id, emails)


class StartCampaignPayload(BaseModel):
    exclude_risky: Optional[bool] = True


@router.post("/{campaign_id}/start")
async def api_start_campaign(
    campaign_id: int, 
    background_tasks: BackgroundTasks, 
    payload: Optional[StartCampaignPayload] = None,
    db: Session = Depends(get_db), 
    current_user: User = Depends(get_current_user_from_request)
):
    from ..services.send_engine import start_campaign, _check_account_health
    from ..services.campaign_preflight import run_preflight_check
    campaign = db.query(Campaign).filter(Campaign.user_id == current_user.id, Campaign.campaign_id == campaign_id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
        
    if campaign.status in ("queued", "active"):
        return {"status": "started", "campaign_id": campaign_id, "message": "Campaign is already running"}

    cr_records = db.query(CampaignRecruiter).options(joinedload(CampaignRecruiter.recruiter)).filter(
        CampaignRecruiter.campaign_id == campaign_id,
        CampaignRecruiter.status.in_([CampaignRecruiterStatus.pending.value, CampaignRecruiterStatus.queued.value])
    ).all()
    if cr_records:
        emails = [cr.recruiter.email for cr in cr_records if cr.recruiter and cr.recruiter.email]
        names = [cr.recruiter.recruiter_name or '' for cr in cr_records if cr.recruiter]
        pf = run_preflight_check(campaign_id, emails, names)
        should_exclude_risky = True if (payload is None or payload.exclude_risky is None) else bool(payload.exclude_risky)
        exclude_actions = ('review', 'block') if should_exclude_risky else ('block',)
        excluded_emails = {r.email.lower() for r in pf.recipients if r.action in exclude_actions}
        for cr in cr_records:
            if cr.recruiter and cr.recruiter.email and cr.recruiter.email.lower() in excluded_emails:
                cr.status = CampaignRecruiterStatus.cancelled.value
        db.commit()
        
    recipients_count = db.query(CampaignRecruiter).filter(
        CampaignRecruiter.campaign_id == campaign_id,
        CampaignRecruiter.status.in_([CampaignRecruiterStatus.pending.value, CampaignRecruiterStatus.queued.value])
    ).count()
    if recipients_count > 200:
        raise HTTPException(status_code=400, detail=f"Cannot start campaign: Max 200 recipients allowed per campaign for stability, but found {recipients_count}.")
        
    if not campaign.from_email:
        raise HTTPException(status_code=400, detail="Your sending account needs attention. No sender selected.")
        
    healthy, error = _check_account_health(campaign.sender_account_id, current_user.id)
    if not healthy:
        raise HTTPException(status_code=400, detail="Your sending account needs attention. Reconnect the account and try again.")
        
    locked_campaign = db.query(Campaign).with_for_update().filter(Campaign.campaign_id == campaign_id).first()
    if not locked_campaign or locked_campaign.status in ("active", "queued"):
        db.rollback()
        return {"status": "started", "campaign_id": campaign_id, "message": "Campaign is already running"}
        
    locked_campaign.status = "active"
    db.commit()
    invalidate_campaigns_cache()
        
    background_tasks.add_task(start_campaign, campaign_id)
    return {"status": "started", "campaign_id": campaign_id}

@router.post("/{campaign_id}/pause")
def api_pause_campaign(campaign_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    from ..services.send_engine import pause_campaign
    campaign = db.query(Campaign).filter(Campaign.user_id == current_user.id, Campaign.campaign_id == campaign_id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    pause_campaign(campaign_id)
    invalidate_campaigns_cache()
    return {"status": "paused", "campaign_id": campaign_id}

@router.post("/{campaign_id}/resume")
async def api_resume_campaign(campaign_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    from ..services.send_engine import resume_campaign
    campaign = db.query(Campaign).filter(Campaign.user_id == current_user.id, Campaign.campaign_id == campaign_id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    await resume_campaign(campaign_id)
    invalidate_campaigns_cache()
    return {"status": "resumed", "campaign_id": campaign_id}

@router.post("/{campaign_id}/cancel")
def api_cancel_campaign(campaign_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    from ..services.send_engine import cancel_campaign
    campaign = db.query(Campaign).filter(Campaign.user_id == current_user.id, Campaign.campaign_id == campaign_id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    cancel_campaign(campaign_id)
    invalidate_campaigns_cache()
    return {"status": "cancelled", "campaign_id": campaign_id}

@router.post("/{campaign_id}/toggle-auto-enroll")
def api_toggle_auto_enroll(campaign_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    campaign = db.query(Campaign).filter(Campaign.user_id == current_user.id, Campaign.campaign_id == campaign_id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    meta = {}
    if campaign.metadata_json:
        try:
            meta = json.loads(campaign.metadata_json)
        except Exception:
            meta = {}
    current_state = meta.get("auto_enroll", False)
    meta["auto_enroll"] = not current_state
    campaign.metadata_json = json.dumps(meta)
    db.commit()
    return {"status": "success", "campaign_id": campaign_id, "auto_enroll": meta["auto_enroll"]}

class PreviewRequest(BaseModel):
    recruiter_id: Optional[int] = None
    fallback_email: Optional[str] = None
    fallback_name: Optional[str] = None
    subject_template: str
    body_template: str
    signature_id: Optional[int] = None

@router.post("/{campaign_id}/preview")
def api_preview_email(campaign_id: int, request: PreviewRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    from ..services.personalization import preview_email
    
    recruiter = None
    company = None
    
    if request.recruiter_id:
        recruiter = db.query(Recruiter).filter(Recruiter.user_id == current_user.id, Recruiter.recruiter_id == request.recruiter_id).first()
        if recruiter:
            company = recruiter.company if hasattr(recruiter, 'company') else None

    # If no valid recruiter in DB, create a dummy one for preview interpolation
    if not recruiter:
        if not request.fallback_email:
            raise HTTPException(status_code=400, detail="Missing recruiter_id and fallback_email. Cannot generate preview.")
        recruiter = Recruiter(
            email=request.fallback_email,
            recruiter_name=request.fallback_name or "Unknown",
        )
    
    signature_html = None
    if request.signature_id:
        sig = db.query(EmailSignature).filter(EmailSignature.user_id == current_user.id, EmailSignature.signature_id == request.signature_id).first()
        if sig:
            signature_html = sig.html_content
            
    try:
        preview = preview_email(request.subject_template, request.body_template, recruiter, company, signature_html)
        return preview
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Template formatting error: {str(e)}")

@router.post("/{campaign_id}/validate-before-send")
def api_validate_before_send(campaign_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    from ..services.send_engine import _check_account_health
    campaign = db.query(Campaign).filter(Campaign.user_id == current_user.id, Campaign.campaign_id == campaign_id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
        
    healthy, error = _check_account_health(campaign.sender_account_id, current_user.id)
    validation_errors = []
    
    if not healthy:
        validation_errors.append({"code": "PROVIDER_OFFLINE", "message": f"Your sending account needs attention: {error or 'unreachable'}"})
        
    if not campaign.from_email:
        validation_errors.append({"code": "MISSING_SENDER", "message": "No sender email selected."})
    
    # Check if there are active sequence steps with templates
    has_template = False
    has_subject = False
    has_body = False
    
    if campaign.templates:
        # For MVP we just check the first template linked to the campaign
        t = campaign.templates[0]
        has_template = True
        if not t.subject or not t.subject.strip():
            validation_errors.append({"code": "MISSING_SUBJECT", "message": "Email subject cannot be empty."})
        else:
            has_subject = True
            
        if not t.body or not t.body.strip():
            validation_errors.append({"code": "MISSING_BODY", "message": "Email body cannot be empty."})
        else:
            has_body = True
    else:
        validation_errors.append({"code": "MISSING_TEMPLATE", "message": "No template saved for this campaign."})
            
    # Check if there are enrolled recipients
    recipients_count = db.query(CampaignRecruiter).filter(CampaignRecruiter.campaign_id == campaign_id).count()
    if recipients_count == 0:
        validation_errors.append({"code": "MISSING_RECIPIENTS", "message": "No valid recipients enrolled in this campaign."})
        
    # Exclude BRIDGE_OFFLINE from blocking readiness, as the send engine supports offline queueing
    blocking_errors = [e for e in validation_errors if e["code"] != "BRIDGE_OFFLINE"]
    is_ready = len(blocking_errors) == 0
    
    return {
        "bridge_healthy": healthy,
        "bridge_error": error if not healthy else None,
        "has_template": has_template,
        "has_recipients": recipients_count > 0,
        "ready": is_ready,
        "errors": validation_errors,
        "valid_count": recipients_count
    }

class SignatureCreate(BaseModel):
    name: str
    html_content: str
    is_default: bool = False
    
class SignatureUpdate(BaseModel):
    name: Optional[str] = None
    html_content: Optional[str] = None
    is_default: Optional[bool] = None

@router.get("/signatures/list")
def list_signatures(db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    sigs = db.query(EmailSignature).filter(EmailSignature.user_id == current_user.id).order_by(EmailSignature.created_at.desc()).all()
    return [{
        "signature_id": s.signature_id,
        "name": s.name,
        "html_content": s.html_content,
        "is_default": s.is_default,
        "created_at": s.created_at.isoformat()
    } for s in sigs]

@router.post("/signatures/create")
def create_signature(req: SignatureCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    if req.is_default:
        db.query(EmailSignature).filter(EmailSignature.user_id == current_user.id).update({"is_default": False})
        
    sig = EmailSignature(
        user_id=current_user.id,
        name=req.name,
        html_content=req.html_content,
        is_default=req.is_default
    )
    db.add(sig)
    db.commit()
    db.refresh(sig)
    return {"status": "success", "signature_id": sig.signature_id}

@router.put("/signatures/{signature_id}")
def update_signature(signature_id: int, req: SignatureUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    sig = db.query(EmailSignature).filter(EmailSignature.user_id == current_user.id, EmailSignature.signature_id == signature_id).first()
    if not sig:
        raise HTTPException(status_code=404, detail="Signature not found")
        
    if req.is_default:
        db.query(EmailSignature).filter(EmailSignature.user_id == current_user.id, EmailSignature.signature_id != signature_id).update({"is_default": False})
        
    if req.name is not None:
        sig.name = req.name
    if req.html_content is not None:
        sig.html_content = req.html_content
    if req.is_default is not None:
        sig.is_default = req.is_default
        
    db.commit()
    return {"status": "success"}

@router.delete("/signatures/{signature_id}")
def delete_signature(signature_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    sig = db.query(EmailSignature).filter(EmailSignature.user_id == current_user.id, EmailSignature.signature_id == signature_id).first()
    if not sig:
        raise HTTPException(status_code=404, detail="Signature not found")
    
    # Nullify references in campaigns
    db.query(Campaign).filter(Campaign.user_id == current_user.id, Campaign.signature_id == signature_id).update({"signature_id": None})
    
    db.delete(sig)
    db.commit()
    return {"status": "success"}


from typing import Optional

class RecipientData(BaseModel):
    email: str
    name: Optional[str] = None
    company: Optional[str] = None
    role: Optional[str] = None

class EnrollEmailsRequest(BaseModel):
    recipients: list[RecipientData]

@router.post("/{campaign_id}/enroll-emails")
def enroll_emails(campaign_id: int, payload: EnrollEmailsRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    campaign = db.query(Campaign).filter(Campaign.user_id == current_user.id, Campaign.campaign_id == campaign_id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
        
    first_step = db.query(SequenceStep).filter(SequenceStep.campaign_id == campaign_id).order_by(SequenceStep.step_order.asc()).first()
    if not first_step:
        raise HTTPException(status_code=400, detail="Campaign must have at least one sequence step")

    enrolled = 0
    try:
        email_map = {}
        for rec_data in payload.recipients:
            clean_email = rec_data.email.strip().lower()
            if clean_email:
                email_map[clean_email] = rec_data

        if not email_map:
            return {"enrolled_count": 0}

        emails_list = list(email_map.keys())

        # 1. Bulk Select Recruiters
        existing_recs = db.query(Recruiter).filter(func.lower(Recruiter.email).in_(emails_list)).all()
        rec_by_email = {r.email.lower(): r for r in existing_recs}
        
        # Update user_id for existing recruiters if missing
        for r in existing_recs:
            if r.user_id is None:
                r.user_id = current_user.id
                
        # 2. Bulk Insert Missing Recruiters
        new_recs = []
        for email, rec_data in email_map.items():
            if email not in rec_by_email:
                resolved_name = rec_data.name or email.split('@')[0]
                new_recs.append(Recruiter(
                    user_id=current_user.id,
                    email=email,
                    recruiter_name=resolved_name,
                    normalized_recruiter_name=resolved_name.strip().lower()[:250],
                    title=rec_data.role,
                    taxonomy_category=classify_taxonomy_category(rec_data.role),
                    data_source="campaign_import"
                ))
        
        if new_recs:
            try:
                with db.begin_nested():
                    db.add_all(new_recs)
                    db.flush()
                for r in new_recs:
                    rec_by_email[r.email.lower()] = r
            except IntegrityError:
                # Concurrent insert or existing row hidden by case/filter: resolve individually via savepoints
                for rec_obj in new_recs:
                    em_lower = rec_obj.email.lower()
                    existing_one = db.query(Recruiter).filter(func.lower(Recruiter.email) == em_lower).first()
                    if existing_one:
                        rec_by_email[em_lower] = existing_one
                        continue
                    try:
                        with db.begin_nested():
                            db.add(rec_obj)
                            db.flush()
                        rec_by_email[em_lower] = rec_obj
                    except IntegrityError:
                        existing_one = db.query(Recruiter).filter(func.lower(Recruiter.email) == em_lower).first()
                        if existing_one:
                            rec_by_email[em_lower] = existing_one

        # 3. Bulk Select Enrollments
        all_rec_ids = [r.recruiter_id for r in rec_by_email.values()]
        
        # In chunks if very large, but usually a few thousand is fine for PostgreSQL IN clause
        existing_enrollments = db.query(CampaignRecruiter.recruiter_id).filter(
            CampaignRecruiter.campaign_id == campaign_id,
            CampaignRecruiter.recruiter_id.in_(all_rec_ids)
        ).all()
        existing_cr_ids = {row[0] for row in existing_enrollments}        # 4. Bulk Insert Missing Enrollments
        new_crs = []
        for r in rec_by_email.values():
            if r.recruiter_id not in existing_cr_ids:
                existing_cr_ids.add(r.recruiter_id)
                new_crs.append(CampaignRecruiter(
                    campaign_id=campaign_id,
                    recruiter_id=r.recruiter_id,
                    current_step_id=first_step.step_id,
                    status=CampaignRecruiterStatus.pending.value,
                    enrolled_at=datetime.now(timezone.utc),
                    next_send_at=campaign.start_at or datetime.now(timezone.utc)
                ))
                enrolled += 1
                
        if new_crs:
            db.add_all(new_crs)
            
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to enroll emails: {str(e)}")
        
    return {"enrolled_count": enrolled}

@router.get("/{campaign_id}/progress")
def get_campaign_progress_rest(campaign_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    """Fetch real-time snapshot of campaign progress, counts, and latest logs."""
    if not current_user:
        raise HTTPException(status_code=401, detail="Authentication required")
    from ..models.campaigns import EmailLog
    from sqlalchemy import func as sa_func
    
    camp = db.query(Campaign).filter(Campaign.campaign_id == campaign_id, Campaign.user_id == current_user.id).first()
    if not camp:
        raise HTTPException(status_code=404, detail="Campaign not found")
        
    counts = dict(
        db.query(CampaignRecruiter.status, sa_func.count())
        .filter(CampaignRecruiter.campaign_id == campaign_id)
        .group_by(CampaignRecruiter.status)
        .all()
    )
    total = sum(counts.values())
    delivered = counts.get('Delivered', 0) + counts.get('delivered', 0)
    bounced = counts.get('Bounced', 0) + counts.get('bounced', 0)
    failed = counts.get('Failed', 0) + counts.get('failed', 0) + bounced
    sent = sum(counts.get(s, 0) for s in ['Sent', 'sent', 'Delivered', 'delivered', 'Opened', 'opened', 'Replied', 'replied'])
    queued = counts.get('Queued', 0) + counts.get('queued', 0)
    sending = counts.get('Sending', 0) + counts.get('sending', 0)
    retrying = counts.get('Retrying', 0) + counts.get('retrying', 0)
    pending = counts.get('Pending', 0) + counts.get('pending', 0) + queued + sending + retrying
    
    logs = (
        db.query(EmailLog)
        .filter(EmailLog.campaign_id == campaign_id)
        .order_by(EmailLog.log_id.desc())
        .limit(50)
        .all()
    )
    logs_data = [{
        "log_id": l.log_id,
        "email": l.recipient_email,
        "status": l.status,
        "time": l.sending_at.isoformat() if l.sending_at else None,
        "error": l.error_message
    } for l in logs]
    
    # Detect auth errors — check if sender account has a needs_reauth / expired status
    has_auth_error = False
    try:
        from ..models.auth_models import ConnectedEmailAccount
        sender_account_id = camp.sender_account_id
        if sender_account_id:
            sender_acc = db.query(ConnectedEmailAccount).filter(ConnectedEmailAccount.account_id == sender_account_id).first()
        else:
            sender_acc = db.query(ConnectedEmailAccount).filter(ConnectedEmailAccount.user_id == current_user.id).first()
        if sender_acc and sender_acc.status in ("needs_reauth", "expired") and sender_acc.provider == "google":
            has_auth_error = True
        # Also check if any recent failed recipients have token errors
        if not has_auth_error:
            from sqlalchemy import or_
            token_error_count = db.query(CampaignRecruiter).filter(
                CampaignRecruiter.campaign_id == campaign_id,
                CampaignRecruiter.status.in_(["Failed", "failed"]),
                or_(
                    CampaignRecruiter.last_error.ilike("%google token%"),
                    CampaignRecruiter.last_error.ilike("%invalid_grant%"),
                    CampaignRecruiter.last_error.ilike("%reconnect your google%"),
                )
            ).count()
            has_auth_error = token_error_count > 0
    except Exception:
        pass
    
    return {
        "status": camp.status,
        "total": total,
        "sent": sent,
        "delivered": delivered,
        "bounced": bounced,
        "failed": failed,
        "pending": pending,
        "queued": queued,
        "sending": sending,
        "retrying": retrying,
        "progress_percent": round(((sent + failed) / max(1, total)) * 100, 1) if total > 0 else 0,
        "has_auth_error": has_auth_error,
        "logs": logs_data
    }


@router.get("/{campaign_id}/progress-stream")
async def stream_campaign_progress(request: Request, campaign_id: int, token: str = Query(default=None)):
    if not token:
        raise HTTPException(status_code=401, detail="Stream token is required")
    try:
        from ..services.auth_service import decode_access_token
        claims = decode_access_token(token)
        stream_user_id = int(claims.get("sub"))
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid token")

    def _snapshot(last_log_id: int):
        from ..database import SessionLocal
        from ..models.campaigns import EmailLog
        from sqlalchemy import func as sa_func

        with SessionLocal() as s_db:
            camp_status = s_db.query(Campaign.status).filter(
                Campaign.campaign_id == campaign_id,
                Campaign.user_id == stream_user_id,
            ).scalar()
            if camp_status is None:
                return None, last_log_id

            counts = dict(
                s_db.query(CampaignRecruiter.status, sa_func.count())
                .filter(CampaignRecruiter.campaign_id == campaign_id)
                .group_by(CampaignRecruiter.status)
                .all()
            )
            total = sum(counts.values())
            terminal_states = ['Sent', 'Delivered', 'Opened', 'Replied', 'Bounced', 'Cancelled']
            sent = sum(counts.get(s, 0) for s in terminal_states)
            failed = counts.get('Failed', 0)
            queued = counts.get('Queued', 0)
            sending = counts.get('Sending', 0)
            retrying = counts.get('Retrying', 0)
            pending = counts.get('Pending', 0) + queued + sending + retrying

            new_logs = (
                s_db.query(
                    EmailLog.log_id, EmailLog.recipient_email, EmailLog.status,
                    EmailLog.sending_at, EmailLog.error_message
                )
                .filter(EmailLog.campaign_id == campaign_id, EmailLog.log_id > last_log_id)
                .order_by(EmailLog.log_id.asc())
                .limit(100)
                .all()
            )

            logs_data = []
            for log in new_logs:
                logs_data.append({
                    "log_id": log.log_id,
                    "email": log.recipient_email,
                    "status": log.status,
                    "time": log.sending_at.isoformat() if log.sending_at else None,
                    "error": log.error_message
                })
                last_log_id = max(last_log_id, log.log_id)

            data = {
                "status": camp_status,
                "total": total,
                "sent": sent,
                "failed": failed,
                "pending": pending,
                "queued": queued,
                "sending": sending,
                "retrying": retrying,
                "progress_percent": round((sent / total) * 100, 1) if total > 0 else 0,
                "new_logs": logs_data
            }
            return data, last_log_id

    async def event_generator():
        last_log_id = 0
        first_sent = None
        stream_start = time.monotonic()
        SSE_MAX_LIFETIME = 30 * 60
        SSE_STALE_TIMEOUT = 5 * 60
        last_change_time = time.monotonic()
        prev_sent = 0

        while True:
            if await request.is_disconnected():
                break

            elapsed = time.monotonic() - stream_start
            if elapsed > SSE_MAX_LIFETIME:
                yield f"data: {{\"status\": \"timeout\", \"message\": \"Stream expired after 30 minutes\"}}\n\n"
                break
            
            data, last_log_id = await asyncio.to_thread(_snapshot, last_log_id)
            if data is None:
                break
            
            if data["sent"] != prev_sent:
                last_change_time = time.monotonic()
                prev_sent = data["sent"]
            elif time.monotonic() - last_change_time > SSE_STALE_TIMEOUT:
                yield f"data: {{\"status\": \"stale\", \"message\": \"No activity for 5 minutes\"}}\n\n"
                break
            if data is None:
                break

            now = time.monotonic()
            if first_sent is None or data["sent"] < first_sent[1]:
                first_sent = (now, data["sent"])
            elapsed = now - first_sent[0]
            delta = data["sent"] - first_sent[1]
            rate = (delta / elapsed) if elapsed > 2 and delta > 0 else 0
            remaining = data["pending"]
            data["rate_per_minute"] = int(rate * 60)
            data["eta_seconds"] = int(remaining / rate) if rate > 0 else 0

            yield f"data: {json.dumps(data)}\n\n"

            if data["status"] in ['completed', 'failed', 'cancelled']:
                break

            await asyncio.sleep(0.5)
            
    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"
        }
    )

@router.get("/{campaign_id}/status")
def api_get_campaign_status(
    campaign_id: int, 
    db: Session = Depends(get_db), 
    current_user: User = Depends(get_current_user_from_request)
):
    campaign = db.query(Campaign).filter(Campaign.user_id == current_user.id, Campaign.campaign_id == campaign_id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
        
    from ..services.send_engine import _get_campaign_eta
    eta_data = _get_campaign_eta(campaign_id)
    
    return {
        "status": campaign.status,
        **eta_data
    }

@router.get("/{campaign_id}/delivery-logs")
def get_campaign_delivery_logs(
    campaign_id: int, 
    db: Session = Depends(get_db), 
    current_user: User = Depends(get_current_user_from_request)
):
    get_campaign_or_404(db, campaign_id, current_user)
    from ..models.campaigns import EmailLog, CampaignRecruiter
    from sqlalchemy.orm import joinedload
    
    logs = (
        db.query(EmailLog)
        .filter(EmailLog.campaign_id == campaign_id)
        .order_by(EmailLog.log_id.desc())
        .options(joinedload(EmailLog.campaign_recruiter))
        .all()
    )
    
    res = []
    for log in logs:
        cr = log.campaign_recruiter
        effective_status = (log.status or "").lower()
        effective_error = log.error_message

        # Reconcile status with CampaignRecruiter priority
        if cr:
            cr_status_lower = (cr.status or "").lower()
            if cr_status_lower in ('bounced', 'failed'):
                effective_status = cr_status_lower
                effective_error = cr.last_error or log.error_message
            elif cr_status_lower in ('delivered', 'sent', 'opened', 'replied'):
                effective_status = cr_status_lower
        
        last_sent_dt = log.sending_at or (cr.last_sent_at if cr else None) or log.queued_at
        res.append({
            "id": log.log_id,
            "email": log.recipient_email,
            "status": effective_status,
            "sent_via": log.sent_via or "direct_api",
            "last_sent": last_sent_dt.isoformat() if last_sent_dt else None,
            "error": effective_error,
            "retry_count": cr.retry_count if cr else 0
        })
    return {"items": res}

@router.get("/recent-recipients")
def get_recent_recipients(
    q: Optional[str] = Query(None),
    limit: int = Query(25, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    """
    Returns historical campaign recipient suggestions and frequency metrics.
    Searches campaign recruiters, email logs, and saved contacts for predictive autocompletion.
    """
    from ..models.campaigns import Campaign, CampaignRecruiter, EmailLog
    from sqlalchemy import func
    
    query_str = (q or "").strip().lower()
    user_campaign_ids = [c[0] for c in db.query(Campaign.campaign_id).filter(Campaign.user_id == current_user.id).all()]
    
    suggestions = []
    seen_emails = set()
    
    if user_campaign_ids:
        from ..models.models import Recruiter, Company
        past_recipients = (
            db.query(
                Recruiter.email,
                Recruiter.recruiter_name,
                Company.company_name,
                func.count(CampaignRecruiter.campaign_recruiter_id).label("use_count"),
                func.max(CampaignRecruiter.created_at).label("last_used")
            )
            .join(Recruiter, CampaignRecruiter.recruiter_id == Recruiter.recruiter_id)
            .outerjoin(Company, Recruiter.company_id == Company.company_id)
            .filter(CampaignRecruiter.campaign_id.in_(user_campaign_ids))
            .group_by(Recruiter.email, Recruiter.recruiter_name, Company.company_name)
            .order_by(func.max(CampaignRecruiter.created_at).desc(), func.count(CampaignRecruiter.campaign_recruiter_id).desc())
        )
        
        if query_str:
            past_recipients = past_recipients.filter(
                func.lower(Recruiter.email).like(f"%{query_str}%") |
                func.lower(Recruiter.recruiter_name).like(f"%{query_str}%") |
                func.lower(Company.company_name).like(f"%{query_str}%")
            )
            
        for r in past_recipients.limit(limit).all():
            email = (r[0] or "").strip().lower()
            if email and email not in seen_emails:
                seen_emails.add(email)
                suggestions.append({
                    "email": email,
                    "name": r[1] or email.split("@")[0],
                    "company": r[2] or "",
                    "use_count": int(r[3] or 1),
                    "source": "campaign_history",
                    "last_used": r[4].isoformat() if r[4] else None
                })

    
    # 2. Augment with recruiters matching query if limit not reached
    if len(suggestions) < limit:
        try:
            from ..services.recruiter_store import recruiter_store
            recruiter_store._ensure_loaded()
            remaining_limit = limit - len(suggestions)
            clean_q = (query_str or "").strip().lower()
            if clean_q:
                param_pattern = f"%{clean_q}%"
                duck_res = recruiter_store._conn.execute("""
                    SELECT recruiter_name, email, company_id, location
                    FROM recruiters
                    WHERE email IS NOT NULL AND email LIKE '%@%'
                      AND (
                        LOWER(email) LIKE ?
                        OR LOWER(recruiter_name) LIKE ?
                        OR LOWER(company_id) LIKE ?
                      )
                    LIMIT ?
                """, [param_pattern, param_pattern, param_pattern, remaining_limit]).fetchall()
            else:
                duck_res = recruiter_store._conn.execute("""
                    SELECT recruiter_name, email, company_id, location
                    FROM recruiters
                    WHERE email IS NOT NULL AND email LIKE '%@%'
                    LIMIT ?
                """, [remaining_limit]).fetchall()
            for row in duck_res:
                em = (row[1] or "").strip().lower()
                if em and em not in seen_emails:
                    seen_emails.add(em)
                    suggestions.append({
                        "email": em,
                        "name": row[0] or em.split("@")[0],
                        "company": row[2] or "",
                        "use_count": 0,
                        "source": "database",
                        "last_used": None
                    })
        except Exception:
            pass

    return {"items": suggestions, "total": len(suggestions)}

class DeliverabilityCheckRequest(BaseModel):
    subject: Optional[str] = ""
    body: Optional[str] = ""

@router.post("/check-deliverability")
def check_deliverability(req: DeliverabilityCheckRequest, current_user: User = Depends(get_current_user_from_request)):
    from ..services.deliverability_guard import deliverability_guard
    return deliverability_guard.analyze_content(req.subject or "", req.body or "")

VARIABLE_PATTERN = re.compile(r"{{\s*([a-zA-Z0-9_]+)\s*}}")

def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def to_json_text(value: Optional[dict[str, Any] | list[Any]]) -> Optional[str]:
    if value is None:
        return None
    return json.dumps(value, ensure_ascii=False)


def from_json_text(value: Optional[str], fallback):
    if not value:
        return fallback
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        return fallback


def extract_variables(subject: str, body: str) -> list[str]:
    found = set(VARIABLE_PATTERN.findall(subject or "") + VARIABLE_PATTERN.findall(body or ""))
    return sorted(found)


def serialize_template(template: EmailTemplate) -> dict[str, Any]:
    return {
        "template_id": template.template_id,
        "campaign_id": template.campaign_id,
        "name": template.name,
        "subject": template.subject,
        "body": template.body,
        "variables": from_json_text(template.variables_json, []),
        "is_active": template.is_active,
        "created_at": str(template.created_at) if template.created_at else None,
        "updated_at": str(template.updated_at) if template.updated_at else None,
    }


def serialize_sequence_step(step: SequenceStep) -> dict[str, Any]:
    return {
        "step_id": step.step_id,
        "campaign_id": step.campaign_id,
        "template_id": step.template_id,
        "step_order": step.step_order,
        "delay_days": step.delay_days,
        "delay_hours": step.delay_hours,
        "is_active": step.is_active,
        "created_at": str(step.created_at) if step.created_at else None,
        "updated_at": str(step.updated_at) if step.updated_at else None,
    }


def serialize_campaign_recruiter(row: CampaignRecruiter) -> dict[str, Any]:
    recruiter = row.recruiter
    return {
        "campaign_recruiter_id": row.campaign_recruiter_id,
        "campaign_id": row.campaign_id,
        "recruiter_id": row.recruiter_id,
        "recruiter_name": recruiter.recruiter_name if recruiter else None,
        "recruiter_email": recruiter.email if recruiter else None,
        "company_id": recruiter.company_id if recruiter else None,
        "status": row.status,
        "current_step_id": row.current_step_id,
        "next_send_at": str(row.next_send_at) if row.next_send_at else None,
        "enrolled_at": str(row.enrolled_at) if row.enrolled_at else None,
        "sent_count": row.sent_count,
        "last_sent_at": str(row.last_sent_at) if row.last_sent_at else None,
        "opened_at": str(row.opened_at) if row.opened_at else None,
        "replied_at": str(row.replied_at) if row.replied_at else None,
        "bounced_at": str(row.bounced_at) if row.bounced_at else None,
        "completed_at": str(row.completed_at) if row.completed_at else None,
        "last_error": row.last_error,
        "variables": from_json_text(row.variables_json, {}),
        "metadata": from_json_text(row.metadata_json, {}),
    }

def serialize_campaign(c: Campaign):
    return {
        "campaign_id": c.campaign_id,
        "name": c.name,
        "description": c.description,
        "status": c.status,
        "from_name": c.from_name,
        "from_email": c.from_email,
        "reply_to_email": c.reply_to_email,
        "start_at": c.start_at.isoformat() if c.start_at else None,
        "timezone": c.timezone,
        "is_active": c.is_active,
        "is_archived": c.is_archived,
        "rate_per_minute": c.rate_per_minute,
        "metadata": json.loads(c.metadata_json) if c.metadata_json else {},
        "created_at": c.created_at.isoformat() if c.created_at else None,
        "updated_at": c.updated_at.isoformat() if c.updated_at else None,
        "template_count": getattr(c, "template_count", 0),
        "sequence_step_count": getattr(c, "sequence_step_count", 0),
        "recruiter_count": getattr(c, "recruiter_count", 0),
        "sender_account_id": c.sender_account_id,
        "signature_id": getattr(c, "signature_id", None)
    }

def serialize_campaign_list(c: Campaign, stats: dict = None, subject: str = "", sample_recipients: list = None):
    stats = stats or {"total": 0, "sent": 0, "failed": 0, "progress_percent": 0}
    return {
        "campaign_id": c.campaign_id,
        "name": c.name,
        "status": c.status,
        "created_at": c.created_at.isoformat() if c.created_at else None,
        "rate_per_minute": c.rate_per_minute,
        "stats": stats,
        "subject": subject or "",
        "sample_recipients": sample_recipients or []
    }


def get_campaign_or_404(db: Session, campaign_id: int, current_user: User, eager: bool = False, eager_recruiters: bool = False) -> Campaign:
    query = db.query(Campaign)
    if eager:
        from sqlalchemy.orm import joinedload
        opts = [
            joinedload(Campaign.templates),
            joinedload(Campaign.sequence_steps)
        ]
        if eager_recruiters:
            opts.append(joinedload(Campaign.campaign_recruiters).joinedload(CampaignRecruiter.recruiter))
        query = query.options(*opts)
    campaign = query.filter(Campaign.campaign_id == campaign_id, Campaign.user_id == current_user.id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    return campaign


def get_template_or_404(db: Session, campaign_id: int, template_id: int, current_user: User = None) -> EmailTemplate:
    q = db.query(EmailTemplate).filter(
        EmailTemplate.campaign_id == campaign_id,
        EmailTemplate.template_id == template_id,
    )
    if current_user:
        q = q.filter(EmailTemplate.user_id == current_user.id)
    template = q.first()
    if not template:
        raise HTTPException(status_code=404, detail="Email template not found")
    return template


def get_step_or_404(db: Session, campaign_id: int, step_id: int) -> SequenceStep:
    step = db.query(SequenceStep).filter(
        SequenceStep.campaign_id == campaign_id,
        SequenceStep.step_id == step_id,
    ).first()
    if not step:
        raise HTTPException(status_code=404, detail="Sequence step not found")
    return step


def get_first_active_step(campaign: Campaign) -> Optional[SequenceStep]:
    active_steps = [step for step in campaign.sequence_steps if step.is_active]
    if not active_steps:
        return None
    return sorted(active_steps, key=lambda item: item.step_order)[0]


class CampaignBase(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: Optional[str] = None
    status: str = Field(default=CampaignStatus.draft.value)
    from_name: Optional[str] = Field(default=None, max_length=150)
    from_email: Optional[str] = Field(default=None, max_length=255)
    reply_to_email: Optional[str] = Field(default=None, max_length=255)
    start_at: Optional[datetime] = None
    timezone: Optional[str] = Field(default="UTC", max_length=100)
    is_active: bool = True
    metadata: Optional[dict[str, Any]] = None
    signature_id: Optional[int] = None
    sender_account_id: Optional[int] = None
    cc: Optional[str] = None
    bcc: Optional[str] = None


class CampaignCreate(CampaignBase):
    pass


class CampaignUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    description: Optional[str] = None
    status: Optional[str] = None
    from_name: Optional[str] = Field(default=None, max_length=150)
    from_email: Optional[str] = Field(default=None, max_length=255)
    reply_to_email: Optional[str] = Field(default=None, max_length=255)
    start_at: Optional[datetime] = None
    timezone: Optional[str] = Field(default=None, max_length=100)
    is_active: Optional[bool] = None
    is_archived: Optional[bool] = None
    metadata: Optional[dict[str, Any]] = None
    signature_id: Optional[int] = None
    sender_account_id: Optional[int] = None
    cc: Optional[str] = None
    bcc: Optional[str] = None


class TemplateCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    subject: str = Field(default="", max_length=255)
    body: str = Field(default="")
    variables: Optional[list[str]] = None
    is_active: bool = True


class TemplateUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    subject: Optional[str] = Field(default=None, max_length=255)
    body: Optional[str] = Field(default=None)
    variables: Optional[list[str]] = None
    is_active: Optional[bool] = None


class SequenceStepCreate(BaseModel):
    template_id: int
    step_order: int = Field(ge=1)
    delay_days: int = Field(default=0, ge=0)
    delay_hours: int = Field(default=0, ge=0)
    is_active: bool = True


class SequenceStepUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    template_id: Optional[int] = None
    step_order: Optional[int] = Field(default=None, ge=1)
    delay_days: Optional[int] = Field(default=None, ge=0)
    delay_hours: Optional[int] = Field(default=None, ge=0)
    is_active: Optional[bool] = None


class RecruiterEnrollmentItem(BaseModel):
    recruiter_id: int
    variables: Optional[dict[str, Any]] = None


class EnrollRecruitersRequest(BaseModel):
    recruiters: list[RecruiterEnrollmentItem]


class CampaignRecruiterStatusUpdate(BaseModel):
    status: str
    opened_at: Optional[datetime] = None
    replied_at: Optional[datetime] = None
    bounced_at: Optional[datetime] = None
    last_error: Optional[str] = None
    metadata: Optional[dict[str, Any]] = None


_CAMPAIGNS_CACHE = {}
_CAMPAIGNS_CACHE_TTL = 30.0

def invalidate_campaigns_cache():
    global _CAMPAIGNS_CACHE
    _CAMPAIGNS_CACHE.clear()

@router.get("")
@router.get("/")
def list_campaigns(
    search: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    is_test: Optional[bool] = Query(default=None),
    include_archived: bool = Query(default=False),
    sort_by: Optional[str] = Query(default="created_at"),
    sort_order: Optional[str] = Query(default="desc"),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
):
    cache_key = f"camp_{current_user.id}_{page}_{limit}_{search or ''}_{status or ''}_{is_test}_{include_archived}_{sort_by or 'created_at'}_{sort_order or 'desc'}"
    now_ts = time.time()
    cached = _CAMPAIGNS_CACHE.get(cache_key)
    if cached and (now_ts - cached[1] < _CAMPAIGNS_CACHE_TTL):
        return cached[0]

    from sqlalchemy import func, case, or_, select
    from ..models.models import Recruiter, Company
    
    base_query = db.query(Campaign).filter(Campaign.user_id == current_user.id)
    if not include_archived:
        base_query = base_query.filter(Campaign.is_archived.is_(False))
    if search and search.strip():
        search_term = f"%{search.strip()}%"
        # 1. Matching campaigns via enrolled recruiters / companies / domains
        matching_recruiter_cids = (
            db.query(CampaignRecruiter.campaign_id)
            .join(Recruiter, CampaignRecruiter.recruiter_id == Recruiter.recruiter_id)
            .outerjoin(Company, Recruiter.company_id == Company.company_id)
            .filter(
                or_(
                    Recruiter.email.ilike(search_term),
                    Recruiter.recruiter_name.ilike(search_term),
                    Company.company_name.ilike(search_term),
                    Company.primary_domain.ilike(search_term)
                )
            )
            .distinct()
        )
        # 2. Matching campaigns via template subject or title
        matching_template_cids = (
            db.query(EmailTemplate.campaign_id)
            .filter(
                or_(
                    EmailTemplate.subject.ilike(search_term),
                    EmailTemplate.name.ilike(search_term)
                )
            )
            .distinct()
        )
        base_query = base_query.filter(
            or_(
                Campaign.name.ilike(search_term),
                Campaign.from_email.ilike(search_term),
                Campaign.campaign_id.in_(matching_recruiter_cids),
                Campaign.campaign_id.in_(matching_template_cids)
            )
        )
    if status and status != 'all':
        base_query = base_query.filter(Campaign.status == status)
    if is_test is not None:
        base_query = base_query.filter(Campaign.is_test == is_test)
        
    # Get total count before pagination, without the massive outerjoin
    total_count = base_query.with_entities(func.count(Campaign.campaign_id)).scalar()
        
    # Determine sorting order expression
    order_direction = (sort_order or "desc").lower()
    if order_direction not in ["asc", "desc"]:
        order_direction = "desc"
    sb = (sort_by or "created_at").lower()

    if sb == "name":
        order_expr = func.lower(Campaign.name).asc() if order_direction == "asc" else func.lower(Campaign.name).desc()
    elif sb == "status":
        order_expr = Campaign.status.asc() if order_direction == "asc" else Campaign.status.desc()
    elif sb == "updated_at":
        order_expr = Campaign.updated_at.asc() if order_direction == "asc" else Campaign.updated_at.desc()
    elif sb == "recipients":
        rec_count_subq = (
            select(func.count(CampaignRecruiter.campaign_recruiter_id))
            .where(CampaignRecruiter.campaign_id == Campaign.campaign_id)
            .correlate_except(CampaignRecruiter)
            .scalar_subquery()
        )
        order_expr = rec_count_subq.asc() if order_direction == "asc" else rec_count_subq.desc()
    elif sb == "delivery":
        sent_subq = (
            select(func.count(CampaignRecruiter.campaign_recruiter_id))
            .where(
                CampaignRecruiter.campaign_id == Campaign.campaign_id,
                CampaignRecruiter.status.in_(['Sent', 'Delivered', 'Opened', 'Replied', 'Bounced'])
            )
            .correlate_except(CampaignRecruiter)
            .scalar_subquery()
        )
        order_expr = sent_subq.asc() if order_direction == "asc" else sent_subq.desc()
    else:  # default created_at
        order_expr = Campaign.created_at.asc() if order_direction == "asc" else Campaign.created_at.desc()

    # 1. Get the actual campaigns for this page (LIMIT 50)
    campaigns = base_query.order_by(order_expr, Campaign.campaign_id.desc()).offset((page - 1) * limit).limit(limit).all()
    
    # 2. Extract their IDs
    campaign_ids = [c.campaign_id for c in campaigns]
    
    # 3. Fetch stats ONLY for those specific campaigns
    stats_dict = {}
    template_dict = {}
    sample_recipients_dict = {}
    if campaign_ids:
        stats_query = db.query(
            CampaignRecruiter.campaign_id,
            CampaignRecruiter.status,
            func.count(CampaignRecruiter.campaign_recruiter_id).label('count')
        ).filter(CampaignRecruiter.campaign_id.in_(campaign_ids)).group_by(
            CampaignRecruiter.campaign_id, CampaignRecruiter.status
        ).all()
        
        for cid, status_val, count in stats_query:
            if cid not in stats_dict:
                stats_dict[cid] = {"total": 0, "sent": 0, "failed": 0}
            
            stats_dict[cid]["total"] += count
            
            if status_val in ['Sent', 'Delivered', 'Opened', 'Replied', 'Bounced']:
                stats_dict[cid]["sent"] += count
            elif status_val == 'Failed':
                stats_dict[cid]["failed"] += count

        # Fetch first template subject
        tpl_rows = db.query(EmailTemplate.campaign_id, EmailTemplate.subject).filter(
            EmailTemplate.campaign_id.in_(campaign_ids)
        ).order_by(EmailTemplate.template_id.asc()).all()
        for cid, subj in tpl_rows:
            if cid not in template_dict and subj:
                template_dict[cid] = subj

        # Fetch sample recipient emails for preview chips
        rec_rows = (
            db.query(CampaignRecruiter.campaign_id, Recruiter.email, Recruiter.recruiter_name)
            .join(Recruiter, CampaignRecruiter.recruiter_id == Recruiter.recruiter_id)
            .filter(CampaignRecruiter.campaign_id.in_(campaign_ids))
            .limit(200)
            .all()
        )
        for cid, em, nm in rec_rows:
            if cid not in sample_recipients_dict:
                sample_recipients_dict[cid] = []
            if len(sample_recipients_dict[cid]) < 3 and em:
                sample_recipients_dict[cid].append({"email": em, "name": nm or ""})
            
    # 4. Serialize
    ret = []
    for c in campaigns:
        st = stats_dict.get(c.campaign_id, {"total": 0, "sent": 0, "failed": 0})
        t = st["total"]
        s = st["sent"]
        f = st["failed"]
        p = round((s / t) * 100, 1) if t > 0 else 0
        st["progress_percent"] = p
        
        subj = template_dict.get(c.campaign_id, "")
        samples = sample_recipients_dict.get(c.campaign_id, [])
        serialized = serialize_campaign_list(c, st, subject=subj, sample_recipients=samples)
        serialized["is_test"] = c.is_test
        ret.append(serialized)
        
    res_data = {
        "items": ret,
        "total": total_count,
        "page": page,
        "pages": (total_count + limit - 1) // limit if total_count > 0 else 1
    }
    _CAMPAIGNS_CACHE[cache_key] = (res_data, now_ts)
    return res_data


@router.post("")
def create_campaign(payload: CampaignCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    from datetime import datetime
    now = datetime.now(timezone.utc)
    meta = payload.metadata.copy() if payload.metadata else {}
    if payload.cc:
        meta["cc"] = payload.cc.strip()
    if payload.bcc:
        meta["bcc"] = payload.bcc.strip()

    campaign = Campaign(
        user_id=current_user.id,
        name=payload.name.strip(),
        description=payload.description,
        status=payload.status,
        from_name=payload.from_name,
        from_email=payload.from_email,
        reply_to_email=payload.reply_to_email,
        start_at=payload.start_at,
        timezone=payload.timezone or "UTC",
        is_active=payload.is_active,
        metadata_json=to_json_text(meta),
        signature_id=payload.signature_id,
        sender_account_id=payload.sender_account_id,
        created_at=now,
        updated_at=now
    )
    db.add(campaign)
    db.commit()
    invalidate_campaigns_cache()
    return serialize_campaign(campaign)


@router.get("/{campaign_id}")
def get_campaign(campaign_id: int, include_recruiters: bool = Query(default=False), db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    campaign = get_campaign_or_404(db, campaign_id, current_user, eager=True, eager_recruiters=include_recruiters)
    payload = serialize_campaign(campaign)
    payload["templates"] = [serialize_template(item) for item in sorted(campaign.templates, key=lambda x: x.template_id)]
    payload["sequence_steps"] = [serialize_sequence_step(item) for item in sorted(campaign.sequence_steps, key=lambda x: x.step_order)]
    if include_recruiters:
        payload["campaign_recruiters"] = [serialize_campaign_recruiter(item) for item in campaign.campaign_recruiters]
    else:
        payload["campaign_recruiters"] = []
    return payload


@router.delete("/{campaign_id}")
def delete_campaign(campaign_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    campaign = get_campaign_or_404(db, campaign_id, current_user)
    db.delete(campaign)
    db.commit()
    invalidate_campaigns_cache()
    return {"status": "success", "message": "Campaign deleted"}


@router.post("/{campaign_id}/duplicate")
def duplicate_campaign(campaign_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    original = get_campaign_or_404(db, campaign_id, current_user)
    
    new_campaign = Campaign(
        user_id=current_user.id,
        name=f"{original.name} (Copy)",
        description=original.description,
        status=CampaignStatus.draft.value,
        from_name=original.from_name,
        from_email=original.from_email,
        reply_to_email=original.reply_to_email,
        timezone=original.timezone,
        sender_account_id=original.sender_account_id,
        signature_id=original.signature_id,
        is_active=True,
        metadata_json=original.metadata_json,
    )
    db.add(new_campaign)
    db.flush()  # Fix #5: flush instead of commit — get ID without committing
    
    # Clone templates
    template_map = {}
    for t in original.templates:
        new_t = EmailTemplate(
            user_id=current_user.id,
            campaign_id=new_campaign.campaign_id,
            name=t.name,
            subject=t.subject,
            body=t.body,
            variables_json=t.variables_json,
            is_active=t.is_active
        )
        db.add(new_t)
        db.flush()  # Fix #5: flush to get template_id without full commit
        template_map[t.template_id] = new_t.template_id
        
    # Clone sequence steps
    for s in original.sequence_steps:
        new_s = SequenceStep(
            campaign_id=new_campaign.campaign_id,
            template_id=template_map.get(s.template_id),
            step_order=s.step_order,
            delay_days=s.delay_days,
            delay_hours=s.delay_hours,
            is_active=s.is_active
        )
        db.add(new_s)
        
    db.commit()  # Fix #5: Single atomic commit for the entire duplication
    invalidate_campaigns_cache()
    return {"status": "success", "campaign_id": new_campaign.campaign_id}

@router.put("/{campaign_id}/archive")
def archive_campaign(campaign_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    campaign = get_campaign_or_404(db, campaign_id, current_user)
    campaign.is_archived = True
    db.commit()
    invalidate_campaigns_cache()
    return {"status": "success", "message": "Campaign archived"}


@router.put("/{campaign_id}/test")
def toggle_test_campaign(campaign_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    campaign = get_campaign_or_404(db, campaign_id, current_user)
    campaign.is_test = not campaign.is_test
    db.commit()
    invalidate_campaigns_cache()
    return {"status": "success", "is_test": campaign.is_test}

@router.put("/{campaign_id}")
def update_campaign(campaign_id: int, payload: CampaignUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    campaign = get_campaign_or_404(db, campaign_id, current_user)
    updates = payload.model_dump(exclude_unset=True)
    meta = json.loads(campaign.metadata_json) if campaign.metadata_json else {}
    if "cc" in updates:
        val = updates.pop("cc")
        if val:
            meta["cc"] = str(val).strip()
        elif "cc" in meta:
            meta.pop("cc")
    if "bcc" in updates:
        val = updates.pop("bcc")
        if val:
            meta["bcc"] = str(val).strip()
        elif "bcc" in meta:
            meta.pop("bcc")

    for field, value in updates.items():
        if field == "metadata":
            if isinstance(value, dict):
                meta.update(value)
        else:
            setattr(campaign, field, value)

    campaign.metadata_json = to_json_text(meta)
    db.commit()
    invalidate_campaigns_cache()
    return serialize_campaign(campaign)


# Duplicate DELETE route removed — archive is handled by PUT /{campaign_id}/archive (line 916)


@router.get("/{campaign_id}/templates")
def list_templates(campaign_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    campaign = get_campaign_or_404(db, campaign_id, current_user)
    return [serialize_template(item) for item in sorted(campaign.templates, key=lambda x: x.template_id)]


@router.post("/{campaign_id}/templates")
def create_template(campaign_id: int, payload: TemplateCreate, request: Request, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    get_campaign_or_404(db, campaign_id, current_user)
    variables = payload.variables or extract_variables(payload.subject, payload.body)
    
    # Check if there is an existing step 1 template
    step = db.query(SequenceStep).filter(SequenceStep.campaign_id == campaign_id, SequenceStep.step_order == 1).first()
    
    if step and step.template_id:
        template = db.query(EmailTemplate).filter(
            EmailTemplate.campaign_id == campaign_id,
            EmailTemplate.template_id == step.template_id
        ).first()
        if template:
            template.user_id = current_user.id
            template.name = payload.name.strip()
            template.subject = payload.subject
            template.body = payload.body
            template.variables_json = to_json_text(variables)
            template.is_active = payload.is_active
            db.commit()
            db.refresh(template)
            return serialize_template(template)

    # Create new template if none exists
    template = EmailTemplate(
        user_id=current_user.id,
        campaign_id=campaign_id,
        name=payload.name.strip(),
        subject=payload.subject,
        body=payload.body,
        variables_json=to_json_text(variables),
        is_active=payload.is_active,
    )
    db.add(template)
    db.flush()
    
    if not step:
        step = SequenceStep(
            campaign_id=campaign_id,
            template_id=template.template_id,
            step_order=1,
            delay_days=0,
            delay_hours=0,
            is_active=True
        )
        db.add(step)
    else:
        step.template_id = template.template_id
        
    db.commit()
    db.refresh(template)
    return serialize_template(template)


@router.put("/{campaign_id}/templates/{template_id}")
def update_template(campaign_id: int, template_id: int, payload: TemplateUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    template = get_template_or_404(db, campaign_id, template_id, current_user)
    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        if field == "variables":
            template.variables_json = to_json_text(value)
        else:
            setattr(template, field, value)
    if template.variables_json is None:
        template.variables_json = to_json_text(extract_variables(template.subject, template.body))
    db.commit()
    db.refresh(template)
    return serialize_template(template)


@router.delete("/{campaign_id}/templates/{template_id}")
def deactivate_template(campaign_id: int, template_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    template = get_template_or_404(db, campaign_id, template_id, current_user)
    template.is_active = False
    db.commit()
    db.refresh(template)
    return {"message": "Template deactivated", "template": serialize_template(template)}


@router.get("/{campaign_id}/steps")
def list_sequence_steps(campaign_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    campaign = get_campaign_or_404(db, campaign_id, current_user)
    return [serialize_sequence_step(item) for item in sorted(campaign.sequence_steps, key=lambda x: x.step_order)]


@router.post("/{campaign_id}/steps")
def create_sequence_step(campaign_id: int, payload: SequenceStepCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    get_campaign_or_404(db, campaign_id, current_user)
    template = get_template_or_404(db, campaign_id, payload.template_id, current_user)
    if not template.is_active:
        raise HTTPException(status_code=400, detail="Cannot attach an inactive template to a sequence step")
    # Auto-resolve step_order to prevent uq_sequence_steps_campaign_order conflict
    existing_orders = {s[0] for s in db.query(SequenceStep.step_order).filter(SequenceStep.campaign_id == campaign_id).all()}
    target_order = payload.step_order
    if target_order in existing_orders or target_order is None or target_order <= 0:
        target_order = (max(existing_orders) if existing_orders else 0) + 1

    step = SequenceStep(
        campaign_id=campaign_id,
        template_id=payload.template_id,
        step_order=target_order,
        delay_days=payload.delay_days,
        delay_hours=payload.delay_hours,
        is_active=payload.is_active,
    )
    db.add(step)
    db.commit()
    db.refresh(step)
    return serialize_sequence_step(step)


@router.put("/{campaign_id}/steps/{step_id}")
def update_sequence_step(campaign_id: int, step_id: int, payload: SequenceStepUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    step = get_step_or_404(db, campaign_id, step_id)
    updates = payload.model_dump(exclude_unset=True)
    if "template_id" in updates and updates["template_id"] is not None:
        get_template_or_404(db, campaign_id, updates["template_id"], current_user)
    for field, value in updates.items():
        setattr(step, field, value)
    db.commit()
    db.refresh(step)
    return serialize_sequence_step(step)


@router.delete("/{campaign_id}/steps/{step_id}")
def deactivate_sequence_step(campaign_id: int, step_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    step = get_step_or_404(db, campaign_id, step_id)
    step.is_active = False
    db.commit()
    db.refresh(step)
    return {"message": "Sequence step deactivated", "step": serialize_sequence_step(step)}


@router.post("/{campaign_id}/enroll")
def enroll_recruiters(campaign_id: int, payload: EnrollRecruitersRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    campaign = get_campaign_or_404(db, campaign_id, current_user)
    first_step = get_first_active_step(campaign)
    if not first_step:
        raise HTTPException(status_code=400, detail="Campaign must have at least one active sequence step to enroll recruiters")

    # Fix #4: Batch-query existing enrollments instead of N+1 per-recruiter queries
    recruiter_ids = [item.recruiter_id for item in payload.recruiters]
    existing_enrollments = set()
    if recruiter_ids:
        rows = db.query(CampaignRecruiter.recruiter_id).filter(
            CampaignRecruiter.campaign_id == campaign_id,
            CampaignRecruiter.recruiter_id.in_(recruiter_ids)
        ).all()
        existing_enrollments = {row[0] for row in rows}

    enrolled_count = 0
    variables_map = {item.recruiter_id: item.variables for item in payload.recruiters}
    new_crs = []
    for rid in recruiter_ids:
        if rid not in existing_enrollments:
            existing_enrollments.add(rid)
            new_crs.append(CampaignRecruiter(
                campaign_id=campaign_id,
                recruiter_id=rid,
                current_step_id=first_step.step_id,
                status=CampaignRecruiterStatus.pending.value,
                enrolled_at=datetime.now(timezone.utc),
                next_send_at=campaign.start_at or datetime.now(timezone.utc),
                variables_json=to_json_text(variables_map.get(rid)),
            ))
            enrolled_count += 1

    if new_crs:
        db.add_all(new_crs)
    db.commit()
    return {"message": f"Enrolled {enrolled_count} recruiters"}


@router.put("/{campaign_id}/recruiter/{recruiter_id}/status")
def update_recruiter_status(
    campaign_id: int,
    recruiter_id: int,
    payload: CampaignRecruiterStatusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
):
    get_campaign_or_404(db, campaign_id, current_user)
    cr = db.query(CampaignRecruiter).filter(
        CampaignRecruiter.campaign_id == campaign_id,
        CampaignRecruiter.recruiter_id == recruiter_id,
    ).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Enrollment not found")

    cr.status = payload.status
    if payload.opened_at:
        cr.opened_at = payload.opened_at
    if payload.replied_at:
        cr.replied_at = payload.replied_at
    if payload.bounced_at:
        cr.bounced_at = payload.bounced_at
    if payload.last_error:
        cr.last_error = payload.last_error
    if payload.metadata:
        current_meta = from_json_text(cr.metadata_json, {})
        current_meta.update(payload.metadata)
        cr.metadata_json = to_json_text(current_meta)

    db.commit()
    db.refresh(cr)
    return {"message": "Status updated", "enrollment": serialize_campaign_recruiter(cr)}

from typing import Optional, List, Dict, Any
from pydantic import BaseModel

class PreparePreviewRequest(BaseModel):
    name: str
    from_email: Optional[str] = None
    signature_id: Optional[int] = None
    cc: Optional[str] = None
    bcc: Optional[str] = None
    subject: str
    body: str
    recipients: List[Dict[str, Any]]

# Add this to app/routes/campaigns.py
@router.post("/{campaign_id}/prepare-preview")
def api_prepare_preview(campaign_id: int, request: PreparePreviewRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    if not current_user:
        raise HTTPException(status_code=401, detail="Authentication required")
    campaign = db.query(Campaign).filter(Campaign.user_id == current_user.id, Campaign.campaign_id == campaign_id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
        
    campaign.name = request.name
    campaign.from_email = request.from_email
    campaign.signature_id = request.signature_id
    
    meta = json.loads(campaign.metadata_json) if campaign.metadata_json else {}
    if request.cc:
        meta["cc"] = request.cc.strip()
    elif "cc" in meta:
        meta.pop("cc")
    if request.bcc:
        meta["bcc"] = request.bcc.strip()
    elif "bcc" in meta:
        meta.pop("bcc")
    campaign.metadata_json = json.dumps(meta)
    
    first_step = db.query(SequenceStep).filter(SequenceStep.campaign_id == campaign_id).order_by(SequenceStep.step_order.asc()).first()
    
    t = None
    if first_step and first_step.template_id:
        t = db.query(EmailTemplate).filter(EmailTemplate.template_id == first_step.template_id).first()
        
    if not t:
        t = EmailTemplate(campaign_id=campaign_id, user_id=current_user.id, name=request.subject or "Draft", subject=request.subject, body=request.body)
        db.add(t)
        db.flush() # flush to get template_id
        
        if not first_step:
            first_step = db.query(SequenceStep).filter(
                SequenceStep.campaign_id == campaign_id,
                SequenceStep.step_order == 1
            ).first()
            if not first_step:
                try:
                    first_step = SequenceStep(campaign_id=campaign_id, step_order=1, template_id=t.template_id)
                    db.add(first_step)
                    db.flush()
                except Exception:
                    db.rollback()
                    first_step = db.query(SequenceStep).filter(
                        SequenceStep.campaign_id == campaign_id,
                        SequenceStep.step_order == 1
                    ).first()
                    if first_step:
                        first_step.template_id = t.template_id
                        db.flush()
            else:
                first_step.template_id = t.template_id
        else:
            first_step.template_id = t.template_id
    else:
        t.name = request.subject or "Draft"
        t.subject = request.subject
        t.body = request.body

    email_map = {}
    for rec_data in request.recipients:
        clean_email = str(rec_data.get("email", "")).strip().lower()
        if clean_email:
            email_map[clean_email] = rec_data

    enrolled = 0
    if email_map:
        emails_list = list(email_map.keys())
        existing_recs = db.query(Recruiter).filter(func.lower(Recruiter.email).in_(emails_list)).all()
        rec_by_email = {r.email.lower(): r for r in existing_recs}
        for r in existing_recs:
            if r.user_id is None:
                r.user_id = current_user.id
                
        new_recs = []
        for email, rec_data in email_map.items():
            if email not in rec_by_email:
                resolved_name = rec_data.get("name") or email.split('@')[0]
                new_recs.append(Recruiter(
                    user_id=current_user.id,
                    email=email,
                    recruiter_name=resolved_name,
                    normalized_recruiter_name=resolved_name.strip().lower()[:250],
                    title=rec_data.get("role"),
                    taxonomy_category=classify_taxonomy_category(rec_data.get("role")),
                    data_source="campaign_import"
                ))
        
        if new_recs:
            try:
                with db.begin_nested():
                    db.add_all(new_recs)
                    db.flush()
                for r in new_recs:
                    rec_by_email[r.email.lower()] = r
            except IntegrityError:
                # Concurrent insert or existing row hidden by case/filter: resolve individually via savepoints
                for rec_obj in new_recs:
                    em_lower = rec_obj.email.lower()
                    existing_one = db.query(Recruiter).filter(func.lower(Recruiter.email) == em_lower).first()
                    if existing_one:
                        rec_by_email[em_lower] = existing_one
                        continue
                    try:
                        with db.begin_nested():
                            db.add(rec_obj)
                            db.flush()
                        rec_by_email[em_lower] = rec_obj
                    except IntegrityError:
                        existing_one = db.query(Recruiter).filter(func.lower(Recruiter.email) == em_lower).first()
                        if existing_one:
                            rec_by_email[em_lower] = existing_one

        all_rec_ids = [r.recruiter_id for r in rec_by_email.values()]
        existing_enrollments = db.query(CampaignRecruiter.recruiter_id).filter(
            CampaignRecruiter.campaign_id == campaign_id,
            CampaignRecruiter.recruiter_id.in_(all_rec_ids)
        ).all()
        existing_cr_ids = {row[0] for row in existing_enrollments}
        
        new_crs = []
        for r in rec_by_email.values():
            if r.recruiter_id not in existing_cr_ids:
                existing_cr_ids.add(r.recruiter_id)
                new_crs.append(CampaignRecruiter(
                    campaign_id=campaign_id,
                    recruiter_id=r.recruiter_id,
                    current_step_id=first_step.step_id,
                    status=CampaignRecruiterStatus.pending.value,
                    enrolled_at=datetime.now(timezone.utc),
                    next_send_at=campaign.start_at or datetime.now(timezone.utc)
                ))
                enrolled += 1
                
        if new_crs:
            db.add_all(new_crs)

    try:
        db.commit()
    except Exception as commit_err:
        db.rollback()
        logger.warning("Campaign preview prepare commit conflict resolved: %s", commit_err)

    from ..services.send_engine import _check_account_health
    bridge_healthy, bridge_error = _check_account_health(campaign.sender_account_id, current_user.id)
            
    has_template = bool(request.subject and request.subject.strip() and request.body and request.body.strip())
    
    recipients_count = db.query(CampaignRecruiter).filter(CampaignRecruiter.campaign_id == campaign_id).count()
    has_recipients = recipients_count > 0
    
    validation_errors = []
    if not campaign.from_email:
        validation_errors.append({"code": "MISSING_SENDER", "message": "No sender email selected."})
    if not bridge_healthy:
        validation_errors.append({"code": "PROVIDER_OFFLINE", "message": f"Your sending account needs attention: {bridge_error or 'unreachable'}"})
    if not has_recipients:
        validation_errors.append({"code": "MISSING_RECIPIENTS", "message": "No valid recipients found."})
    elif recipients_count > 200:
        validation_errors.append({"code": "RECIPIENT_LIMIT_EXCEEDED", "message": f"Too many recipients ({recipients_count}). Max allowed is 200 per campaign to ensure stability."})
    if not has_template:
        validation_errors.append({"code": "MISSING_TEMPLATE", "message": "No template subject or body saved."})

    is_ready = len(validation_errors) == 0  # Fix #8: Actually check validation errors instead of hardcoding True

    return {
        "bridge_healthy": bridge_healthy,
        "bridge_error": bridge_error if not bridge_healthy else None,
        "has_template": has_template,
        "has_recipients": has_recipients,
        "ready": is_ready,
        "errors": validation_errors,
        "valid_count": recipients_count,
        "enrolled_count": enrolled
    }

@router.post("/{campaign_id}/retry-failed")
async def retry_failed_campaign_emails(campaign_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user_from_request)):
    campaign = get_campaign_or_404(db, campaign_id, current_user)
    
    # Get all failed recipients
    failed_recipients = db.query(CampaignRecruiter).filter(
        CampaignRecruiter.campaign_id == campaign_id,
        CampaignRecruiter.status == CampaignRecruiterStatus.failed.value
    ).all()
    
    if not failed_recipients:
        raise HTTPException(status_code=400, detail="No failed recipients to retry")
        
    # Reset their status and retry counts
    for r in failed_recipients:
        r.status = CampaignRecruiterStatus.pending.value
        r.retry_count = 0
        r.last_error = None
        
    # Also resume the campaign if it was failed/paused
    if campaign.status in [CampaignStatus.failed.value, CampaignStatus.paused.value]:
        campaign.status = CampaignStatus.active.value
        
    db.commit()
    
    # Restart the background processor
    from ..services.send_engine import resume_campaign
    import asyncio
    asyncio.create_task(resume_campaign(campaign_id))
    
    return {"message": f"Queued {len(failed_recipients)} failed emails for retry"}


# ─── Powerhouse Outreach Endpoints (Timezone, AB Testing, Reputation Shield) ───

class ABTestConfigRequest(BaseModel):
    enabled: bool = True
    variant_a_subject: str = Field(min_length=1, max_length=255)
    variant_a_body: Optional[str] = None
    variant_b_subject: str = Field(min_length=1, max_length=255)
    variant_b_body: Optional[str] = None
    test_sample_percent: int = Field(default=20, ge=10, le=100)


@router.post("/{campaign_id}/smart-schedule")
def schedule_smart_timezone(
    campaign_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    """Calculates and assigns prime-time 8:45 AM local recipient dispatch slots."""
    from ..services.send_engine import schedule_campaign_prime_time
    campaign = get_campaign_or_404(db, campaign_id, current_user)
    result = schedule_campaign_prime_time(campaign.campaign_id, db)
    return result


@router.post("/{campaign_id}/ab-test")
def configure_ab_test(
    campaign_id: int,
    payload: ABTestConfigRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    """Configures Subject Line and Body A/B test variants."""
    import json
    campaign = get_campaign_or_404(db, campaign_id, current_user)
    meta = json.loads(campaign.metadata_json) if campaign.metadata_json else {}
    meta["ab_test"] = {
        "enabled": payload.enabled,
        "variant_a": {
            "subject": payload.variant_a_subject,
            "body": payload.variant_a_body
        },
        "variant_b": {
            "subject": payload.variant_b_subject,
            "body": payload.variant_b_body
        },
        "test_sample_percent": payload.test_sample_percent
    }
    campaign.metadata_json = json.dumps(meta)
    db.commit()
    return {"message": "A/B test configured successfully", "ab_test": meta["ab_test"]}


@router.get("/{campaign_id}/ab-test")
def get_campaign_ab_analytics(
    campaign_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    """Returns real-time variant split metrics and winning variant."""
    from ..services.send_engine import get_ab_test_analytics
    campaign = get_campaign_or_404(db, campaign_id, current_user)
    return get_ab_test_analytics(campaign.campaign_id, db)


@router.get("/{campaign_id}/reputation-shield")
def get_campaign_reputation_shield(
    campaign_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request)
):
    """Returns domain reputation shield health, bounce tripwire stats, and warm-up quotas."""
    from ..services.send_engine import check_reputation_shield_health
    campaign = get_campaign_or_404(db, campaign_id, current_user)
    return check_reputation_shield_health(campaign.campaign_id, db)
