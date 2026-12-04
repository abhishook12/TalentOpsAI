"""Regression tests for company noise rejection, ORM normalization hooks, health live counts, and daily routine cooldown."""

import asyncio
from datetime import datetime, timezone
import os
import sys
import tempfile
from types import SimpleNamespace

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

import daily_antigravity_routine as routine
from backend.app.models.models import Company, Recruiter
from backend.app.models.staging_models import DiscoveryStaging
from backend.app.routes import health
from backend.app.services import ingestion_funnel
from backend.app.services.recruiter_store import recruiter_store
from backend.app.utils.normalizer import is_job_posting_title, validate_company_for_person


def test_company_noise_and_real_company_validation():
    rejected = [
        "MS Dynamics Solutions Architect",
        "Solutions Engineer 1",
        "Digital Product Manager",
        "Lakshay Verma",
        "Prashant Tiwari",
        "financial Representative",
        "CEO, Manifest Solutions Corp.",
    ]
    for candidate in rejected:
        comp_ok, _ = validate_company_for_person(candidate)
        assert not (comp_ok and not is_job_posting_title(candidate)), candidate

    accepted = [
        "Insight Global",
        "Robert Half",
        "Helix Labs Corp",
        "Technical Recruiting Associates LLC",
        "Resource Employment Solutions",
        "APEX SYSTEMS, INC.",
    ]
    for company_name in accepted:
        comp_ok, reason = validate_company_for_person(company_name)
        assert comp_ok, (company_name, reason)
        assert not is_job_posting_title(company_name), company_name


def test_orm_listeners_populate_normalized_fields():
    engine = create_engine("sqlite://")
    Company.__table__.create(engine)
    Recruiter.__table__.create(engine)

    with Session(engine) as db:
        comp = Company(company_name="Acme Systems, Inc.")
        db.add(comp)
        db.flush()
        assert comp.normalized_company_name

        rec = Recruiter(
            recruiter_name="  Jane Doe ",
            title="Senior Technical Recruiter",
            location="Austin, Texas, United States · Contact info",
            company_id=comp.company_id,
        )
        db.add(rec)
        db.commit()
        db.refresh(rec)

        assert rec.normalized_recruiter_name == "jane doe"
        assert rec.taxonomy_category
        assert rec.normalized_city == "austin"


def test_route_company_entity_blocks_job_titles_and_human_names():
    engine = create_engine("sqlite://")
    Company.__table__.create(engine)
    DiscoveryStaging.__table__.create(engine)
    funnel = ingestion_funnel.UniversalIngestionFunnel()
    now_utc = datetime.now(timezone.utc)

    with Session(engine) as db:
        for idx, bad_name in enumerate(["MS Dynamics Solutions Architect", "Lakshay Verma"]):
            rec = DiscoveryStaging(
                raw_name=bad_name,
                raw_company=bad_name,
                source_url=f"https://www.linkedin.com/company/bad-{idx}/",
                entity_type="COMPANY",
            )
            res = funnel._route_company_entity(rec, db, now_utc)
            assert res["status"] == "REJECTED", (bad_name, res)

        assert db.query(Company).count() == 0

        good = DiscoveryStaging(
            raw_name="Helix Labs Corp.",
            raw_company="Helix Labs Corp.",
            source_url="https://www.linkedin.com/company/helix-labs-corp/",
            entity_type="COMPANY",
        )
        res_good = funnel._route_company_entity(good, db, now_utc)
        assert res_good["status"] == "COMMITTED", res_good
        saved = db.query(Company).one()
        assert saved.normalized_company_name


def test_daily_routine_external_env_saves_state_without_watchdog_loop(monkeypatch):
    scratch_base = os.path.join(REPO_ROOT, "backend", "scratch")
    os.makedirs(scratch_base, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=scratch_base) as tmpdir:
        state_path = os.path.join(tmpdir, "daily_routine_state.json")
        monkeypatch.setattr(routine, "STATE_FILE", state_path)
        monkeypatch.delenv("ANTIGRAVITY_CSRF_TOKEN", raising=False)
        monkeypatch.setattr(routine, "launch_antigravity", lambda: True)
        monkeypatch.setattr(
            routine,
            "resolve_antigravity_env",
            lambda max_wait_sec=20.0: {"ANTIGRAVITY_LS_ADDRESS": "localhost:50343"},
        )
        monkeypatch.setattr(routine, "_probe_agentapi_port", lambda exe, env, timeout_sec=4.0: "GRPC_NEEDS_TOKEN")

        monkeypatch.setitem(sys.modules, "autostart_talentops", SimpleNamespace(ensure_daily_work_apps=lambda: None))
        monkeypatch.setitem(
            sys.modules,
            "backend.app.services.teams_daily_collection_service",
            SimpleNamespace(teams_daily_service=SimpleNamespace(start_collection=lambda **kw: {"status": "STARTED"})),
        )
        monkeypatch.setitem(
            sys.modules,
            "backend.app.services.campaign_priority_intelligence_service",
            SimpleNamespace(campaign_priority_service=SimpleNamespace(run_full_cycle=lambda: {"status": "SUCCESS"})),
        )

        first = routine.trigger_daily_antigravity_routine_check(force=False, source="UNIT_TEST")
        assert first["status"] == "LOCAL_SERVICES_COMPLETED"
        assert routine.has_run_today() is True

        second = routine.trigger_daily_antigravity_routine_check(force=False, source="UNIT_TEST")
        assert second["status"] == "SKIPPED_ALREADY_RUN"


def test_health_endpoints_return_live_counts_not_placeholders(monkeypatch):
    monkeypatch.setattr(recruiter_store, "_loaded", True)
    monkeypatch.setattr(recruiter_store, "_record_count", 446246)
    monkeypatch.setattr(recruiter_store, "_company_count", 35156)
    monkeypatch.setattr(recruiter_store, "_last_error", None)
    monkeypatch.setattr(health, "_cached_basic_health_data", None)
    monkeypatch.setattr(health, "_cached_basic_health_time", 0.0)

    payload = asyncio.run(health.basic_health())
    rs = payload["components"]["recruiter_store"]
    assert rs["records"] == 446246
    assert rs["companies"] == 35156
    assert rs["records"] != 437933
    assert rs["companies"] != 12000
