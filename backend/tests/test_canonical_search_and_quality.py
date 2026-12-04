import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

ROOT_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.database import Base, get_db  # noqa: E402
from app.models.auth_models import User  # noqa: E402
from app.models.data_quality_models import CompanyAlias  # noqa: E402
from app.models.models import Company, Recruiter, RecruiterDuplicateReview  # noqa: E402
from app.routes import companies as companies_route  # noqa: E402
from app.routes import recruiters as recruiters_route  # noqa: E402
from app.scripts.canonicalize_backfill_migration import run_migration  # noqa: E402
from app.services import auth_service, campaign_preflight, company_canonical_service, person_dedup_service  # noqa: E402
from app.services.email_validation_service import validate_recruiter_email  # noqa: E402
from app.utils.company_identity import (  # noqa: E402
    company_key,
    company_similarity,
    company_stem,
    detect_pattern_from_pairs,
    infer_last_name_from_email,
    normalizeCompanyName,
)


# ─────────────────────────────────────────────────────────────────────────────
# Unit Tests — Company Normalization, Email Validation, Deduplication
# ─────────────────────────────────────────────────────────────────────────────


def test_normalize_company_name_variants_and_distinct_entities():
    assert normalizeCompanyName("Fulfill Team Inc.") == "fulfill team"
    assert normalizeCompanyName("Fulfill Team Inc") == "fulfill team"
    assert normalizeCompanyName("Fulfillteam") == "fulfillteam"
    assert normalizeCompanyName("Fulfill Team Inc.", compact=True) == "fulfillteam"
    assert company_key("Fulfill Team, LLC") == "fulfillteam"
    assert company_key("Fulfillteam Corp.") == "fulfillteam"
    assert company_stem("Société Générale S.A.") == "societe generale"
    assert company_key("Smith & Wesson, Inc.") == "smithwesson"
    assert company_key("  A-B-C / Pvt. Ltd. ") == "abc"
    assert normalizeCompanyName("") == ""
    assert normalizeCompanyName(None) == ""

    # Must NOT collapse distinct companies with different qualifiers/numbers
    assert company_key("Apex Staffing Solutions") != company_key("Apex Tech Group")
    assert company_key("Horizon Group 1 LLC") != company_key("Horizon Group 2 LLC")
    assert company_similarity("Fulfil Team", "Fulfill Team Inc.") >= 0.88


def test_validate_recruiter_email_all_statuses_and_patterns():
    fake_valid_mx = lambda _d: (True, True, False)
    fake_nxdomain = lambda _d: (False, False, False)
    fake_no_mx = lambda _d: (True, False, False)

    # Verified corporate email with MX match & company domain match
    ok = validate_recruiter_email(
        "thomas.alden@fulfillteam.com",
        person_name="Thomas Alden",
        company_name="Fulfill Team Inc.",
        company_domain="fulfillteam.com",
        mx_resolver=fake_valid_mx,
    )
    assert ok.email_status == "verified"
    assert ok.is_deliverable is True

    # Invalid syntax
    bad_syn = validate_recruiter_email("not-an-email", person_name="Jane Doe", company_domain="example.org", mx_resolver=fake_valid_mx)
    assert bad_syn.email_status == "invalid"
    assert bad_syn.is_deliverable is False

    # Concatenated/garbage domain (e.g. rayaldenfulfillteamcom.com)
    concat = validate_recruiter_email(
        "ryan.alden@rayaldenfulfillteamcom.com",
        person_name="Ryan Alden",
        company_name="Fulfill Team",
        company_domain="fulfillteam.com",
        company_email_pattern="first.last",
        mx_resolver=fake_valid_mx,
    )
    assert concat.email_status == "suspicious"
    assert concat.is_deliverable is False
    assert concat.suggested_email == "ryan.alden@fulfillteam.com"

    # Disposable provider
    disp = validate_recruiter_email("recruiter@mailinator.com", person_name="Alex Kim", company_domain="kestrel.io", mx_resolver=fake_valid_mx)
    assert disp.email_status == "invalid"
    assert disp.is_deliverable is False

    # Domain mismatch against company primary domain
    mismatch = validate_recruiter_email(
        "marco.rossi@unrelatedagency.io",
        person_name="Marco Rossi",
        company_name="BlueRidge Talent Advisors",
        company_domain="blueridgetalent.com",
        company_email_pattern="first.last",
        mx_resolver=fake_valid_mx,
    )
    assert mismatch.email_status == "domain_mismatch"
    assert mismatch.is_deliverable is False
    assert mismatch.suggested_email == "marco.rossi@blueridgetalent.com"

    # NXDOMAIN & no-MX checks
    nx = validate_recruiter_email("pat@nonexistent-corp-xyz.com", mx_resolver=fake_nxdomain)
    assert nx.email_status == "invalid"
    assert nx.is_deliverable is False

    nomx = validate_recruiter_email("pat@parked-domain.com", company_domain="parked-domain.com", mx_resolver=fake_no_mx)
    assert nomx.email_status == "suspicious"
    assert nomx.is_deliverable is False

    # Unverified when MX is not checked
    unv = validate_recruiter_email("pat@fulfillteam.com", company_domain="fulfillteam.com", check_mx=False, mx_resolver=None)
    assert unv.email_status == "unverified"
    assert unv.is_deliverable is False

    # Pattern detection across multiple formats
    assert detect_pattern_from_pairs([("Thomas Alden", "thomas.alden@fulfillteam.com"), ("Ryan Alden", "ryan.alden@fulfillteam.com")]) == "first.last"
    assert detect_pattern_from_pairs([("Sarah Chen", "schen@vanguardapex.com"), ("David Park", "dpark@vanguardapex.com")]) == "flast"
    assert detect_pattern_from_pairs([("Priya Nair", "priya_nair@meridian.com")]) == "first_last"


def test_last_name_inference_and_dedup_scoring():
    inferred_last, reason = infer_last_name_from_email("Thomas", "talden@fulfillteam.com", {"Alden"})
    assert inferred_last == "Alden"
    assert "initial" in reason or "peer" in reason

    # Ambiguous without clear match returns None
    no_inf, _ = infer_last_name_from_email("Thomas", "info@fulfillteam.com", {"Alden"})
    assert no_inf is None

    # Same-company duplicate detection: "Thomas" + talden vs "Thomas Alden" + thomas.alden
    a = {"recruiter_id": 1, "recruiter_name": "Thomas Alden", "email": "thomas.alden@fulfillteam.com", "phone": "555-111-2222", "title": "Senior Talent Partner", "company_id": 10}
    b = {"recruiter_id": 2, "recruiter_name": "Thomas", "email": "talden@fulfillteam.com", "phone": None, "title": "Recruiter", "company_id": 10}
    sc, reasons = person_dedup_service.score_duplicate_pair(a, b)
    assert sc >= 0.90
    assert any("first" in r or "local" in r for r in reasons)

    # Different people at the same company must NOT merge
    c = {"recruiter_id": 3, "recruiter_name": "Ryan Alden", "email": "ryan.alden@fulfillteam.com", "phone": None, "title": "Principal", "company_id": 10}
    sc_diff, _ = person_dedup_service.score_duplicate_pair(a, c)
    assert sc_diff < 0.70


# ─────────────────────────────────────────────────────────────────────────────
# Integration Fixture — Fulfill Team + 3 Unrelated Companies (Zero Hardcoding)
# ─────────────────────────────────────────────────────────────────────────────


class _EmptyStore:
    data_version = "test_v1"
    _record_count = 0

    def search(self, *args, **kwargs):
        return []

    def list_recruiters(self, *args, **kwargs):
        return [], 0

    def get_by_id(self, *args, **kwargs):
        return None

    def get_company_domain(self, *args, **kwargs):
        return None

    def reload(self):
        return None


@pytest.fixture
def isolated_env(monkeypatch, tmp_path):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    # Clear shared analytics cache between tests
    from app.routes.analytics import analytics_cache
    analytics_cache.clear()

    empty_store = _EmptyStore()
    monkeypatch.setattr(recruiters_route, "recruiter_store", empty_store)
    monkeypatch.setattr(companies_route, "recruiter_store", empty_store)

    app = FastAPI()
    app.include_router(recruiters_route.router, prefix="/recruiters")
    app.include_router(companies_route.router, prefix="/companies")

    dummy_user = User(id=1, email="admin@talentops.local", first_name="Admin", last_name="User", status="Active")
    dummy_user.role = SimpleNamespace(name="superadmin")
    monkeypatch.setattr(auth_service, "get_current_user_from_request", lambda request=None, db=None: dummy_user)
    monkeypatch.setattr(auth_service, "is_primary_admin", lambda email=None: True)

    def _override_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[auth_service.get_current_user_from_request] = lambda: dummy_user
    app.dependency_overrides[recruiters_route.get_current_user_from_request] = lambda: dummy_user
    app.dependency_overrides[companies_route.get_current_user_from_request] = lambda: dummy_user

    client = TestClient(app)
    yield engine, TestingSession, client
    analytics_cache.clear()


def test_full_end_to_end_canonicalization_dedup_validation_and_search(isolated_env, monkeypatch, tmp_path):
    engine, TestingSession, client = isolated_env
    fake_mx = lambda dom: (True, "invalid" not in dom and "com.com" not in dom, False)

    # Seed dirty real-world chaos across Fulfill Team + 3 completely unrelated companies
    with TestingSession() as db:
        db.add(User(id=1, email="admin@talentops.local", first_name="Admin", last_name="User", password_hash="x", status="Active"))

        # ── Company 1: Fulfill Team fragmented across 3 rows & suffix-polluted domain
        ft_a = Company(company_id=101, company_name="Fulfill Team Inc.", normalized_company_name="fulfill team inc.", primary_domain="fulfillteaminc.com", is_active=True)
        ft_b = Company(company_id=102, company_name="Fulfill Team Inc", normalized_company_name="fulfill team inc", primary_domain="fulfillteam.com", is_active=True)
        ft_c = Company(company_id=103, company_name="Fulfillteam", normalized_company_name="fulfillteam", is_active=True)

        # ── Company 2: Vanguard Apex Partners LLC (2 fragments + email-only unlinked person)
        va_a = Company(company_id=201, company_name="Vanguard Apex Partners LLC", normalized_company_name="vanguard apex partners llc", primary_domain="vanguardapex.com", is_active=True)
        va_b = Company(company_id=202, company_name="Vanguard Apex Partners", normalized_company_name="vanguard apex partners", is_active=True)

        # ── Company 3: BlueRidge Talent Advisors Ltd. (canonical + alias + concatenated/mismatch emails)
        br_a = Company(company_id=301, company_name="BlueRidge Talent Advisors Ltd.", normalized_company_name="blueridge talent advisors ltd.", primary_domain="blueridgetalent.com", is_active=True)

        # ── Company 4: Meridian Health Search Group Co. (accented punctuation duplicate + inferred last name)
        mh_a = Company(company_id=401, company_name="Meridian Health Search Group Co.", normalized_company_name="meridian health search group co.", primary_domain="meridianhealthsearch.com", is_active=True)
        mh_b = Company(company_id=402, company_name="Méridian Health-Search Group", normalized_company_name="meridian health-search group", is_active=True)

        db.add_all([ft_a, ft_b, ft_c, va_a, va_b, br_a, mh_a, mh_b])
        db.flush()

        # Seed recruiters (duplicates, missing phones/last names, unlinked NULL company_id, bad emails)
        db.add_all([
            # Fulfill Team people
            Recruiter(recruiter_id=1001, recruiter_name="Thomas Alden", email="thomas.alden@fulfillteam.com", phone="555-201-1000", title="Team Building Consultant", company_id=101, email_status="verified", is_deliverable=True, is_active=True),
            Recruiter(recruiter_id=1002, recruiter_name="Thomas", email="talden@fulfillteam.com", phone=None, title="Talent & People Operations", company_id=102, email_status="unverified", is_deliverable=False, is_active=True),
            Recruiter(recruiter_id=1003, recruiter_name="Ryan Alden", email="ryan.alden@rayaldenfulfillteamcom.com", phone=None, title="Founder", company_id=103, email_status="Deliverable", is_deliverable=True, is_active=True),
            Recruiter(recruiter_id=1004, recruiter_name="Jamie Brooks", email="jamie.brooks@fulfillteam.com", phone="555-201-1004", title="Senior Recruiter", company_id=None, email_status="unverified", is_deliverable=False, is_active=True),

            # Vanguard Apex people
            Recruiter(recruiter_id=2001, recruiter_name="Sarah Chen", email="schen@vanguardapex.com", phone="555-301-1000", title="Managing Partner", company_id=201, email_status="verified", is_deliverable=True, is_active=True),
            Recruiter(recruiter_id=2002, recruiter_name="Sarah", email="sarah.chen@vanguardapex.com", phone=None, title="Executive Recruiter", company_id=202, email_status="unverified", is_deliverable=False, is_active=True),
            Recruiter(recruiter_id=2003, recruiter_name="David Park", email="dpark@vanguardapex.com", phone=None, title="Talent Lead", company_id=None, email_status="verified", is_deliverable=True, is_active=True),

            # BlueRidge Talent people (1 good + 1 domain mismatch + 1 medium-confidence review pair)
            Recruiter(recruiter_id=3001, recruiter_name="Marco Rossi", email="marco.rossi@blueridgetalent.com", phone="555-401-1000", title="Practice Lead", company_id=301, email_status="verified", is_deliverable=True, is_active=True),
            Recruiter(recruiter_id=3002, recruiter_name="Elena Vance", email="elena@externalvendor.io", phone=None, title="Sourcer", company_id=301, email_status="unverified", is_deliverable=False, is_active=True),

            # Meridian Health people
            Recruiter(recruiter_id=4001, recruiter_name="Priya Nair", email="priya.nair@meridianhealthsearch.com", phone="555-501-1000", title="Healthcare Director", company_id=401, email_status="verified", is_deliverable=True, is_active=True),
            Recruiter(recruiter_id=4002, recruiter_name="Arjun", email="apatel@meridianhealthsearch.com", phone=None, title="Clinical Recruiter", company_id=402, email_status="unverified", is_deliverable=False, is_active=True),
            # Colleague with surname Patel to verify Arjun P -> Arjun Patel unambiguous inference
            Recruiter(recruiter_id=4003, recruiter_name="Meera Patel", email="mpatel@meridianhealthsearch.com", phone=None, title="Associate Recruiter", company_id=401, email_status="verified", is_deliverable=True, is_active=True),
        ])
        db.commit()

        # 1. Dry-run MUST report merges cleanly without mutating DB
        dry = run_migration(dry_run=True, parquet_path=tmp_path / "none.parquet", db_session=db, mx_resolver=fake_mx)
        assert dry["mode"] == "DRY_RUN"
        assert dry["companies_merged"] >= 4
        assert dry["people_merged_pg"] >= 2
        assert db.query(Company).filter(Company.merged_into_id.is_(None)).count() == 8  # Unchanged on dry run

        # 2. Apply migration
        applied = run_migration(apply=True, parquet_path=tmp_path / "none.parquet", db_session=db, mx_resolver=fake_mx)
        assert applied["mode"] == "APPLY"
        assert applied["companies_after"] == 4
        assert db.query(Company).filter(Company.merged_into_id.is_(None)).count() == 4

        # Second --apply run must be completely idempotent (0 new merges)
        again = run_migration(apply=True, parquet_path=tmp_path / "none.parquet", db_session=db, mx_resolver=fake_mx)
        assert again["companies_merged"] == 0
        assert again["people_merged_pg"] == 0

        # Verify Fulfill Team canonical state
        ft_surv = db.query(Company).filter(Company.merged_into_id.is_(None), Company.normalized_key == "fulfillteam").first()
        assert ft_surv is not None
        assert ft_surv.primary_domain == "fulfillteam.com"  # Legal-suffix domain fixed!
        assert ft_surv.email_pattern == "first.last"

        # Thomas + Thomas Alden merged into 1 single canonical person
        ft_people = db.query(Recruiter).filter(Recruiter.company_id == ft_surv.company_id, Recruiter.merged_into_id.is_(None)).all()
        assert len(ft_people) == 3  # Thomas Alden, Ryan Alden, Jamie Brooks
        thomas = next(p for p in ft_people if "thomas" in p.recruiter_name.lower())
        assert thomas.recruiter_name == "Thomas Alden"
        assert thomas.phone == "555-201-1000"
        assert thomas.email == "thomas.alden@fulfillteam.com"
        assert thomas.email2 == "talden@fulfillteam.com"
        assert json.loads(thomas.merged_from)

        # Ryan's concatenated email is flagged suspicious with suggested_email, NOT Deliverable
        ryan = next(p for p in ft_people if "ryan" in p.recruiter_name.lower())
        assert ryan.email_status == "suspicious"
        assert ryan.is_deliverable is False
        assert ryan.suggested_email == "ryan.alden@fulfillteam.com"

        # Elena Vance has domain mismatch flagged with suggestion
        elena = db.query(Recruiter).filter(Recruiter.recruiter_id == 3002).first()
        assert elena.email_status == "domain_mismatch"
        assert elena.is_deliverable is False
        assert elena.suggested_email == "elena.vance@blueridgetalent.com"

        # Arjun -> Arjun Patel inferred with name_inferred=True
        arjun = db.query(Recruiter).filter(Recruiter.recruiter_id == 4002).first()
        assert arjun.recruiter_name == "Arjun Patel"
        assert arjun.name_inferred is True

    # 3. Search API integration verification across all variants & all 4 companies
    ft_queries = [
        "Fulfill Team Inc.",
        "Fulfill Team Inc",
        "Fulfillteam",
        "fulfillteam.com",
        "@fulfillteam.com",
        "Fulfil Team",  # 1-char typo!
    ]
    baseline_ids = None
    for qv in ft_queries:
        resp = client.get("/recruiters/search", params={"q": qv, "limit": 50})
        assert resp.status_code == 200
        rows = resp.json()
        ids = {r["recruiter_id"] for r in rows}
        assert len(ids) == 3, f"Expected 3 unique Fulfill Team people for {qv!r}, got {rows}"
        assert int(resp.headers["X-Total-Count"]) == len(rows)
        assert all(r["match_tier"] in ("EXACT", "STRONG", "FUZZY") for r in rows)
        assert all(r["matched_fields"] and r["match_explanation"] for r in rows)
        if baseline_ids is None:
            baseline_ids = ids
        else:
            assert ids == baseline_ids

    # Assert EXACTS precede FUZZY & @domain prioritizes domain/email matches
    at_rows = client.get("/recruiters/search", params={"q": "@fulfillteam.com"}).json()
    tiers = [r["match_tier"] for r in at_rows]
    tier_order = {"EXACT": 0, "STRONG": 1, "FUZZY": 2}
    assert [tier_order[t] for t in tiers] == sorted(tier_order[t] for t in tiers)
    assert any("DOMAIN" in r["matched_fields"] or "EMAIL" in r["matched_fields"] for r in at_rows)

    # Assert Pagination offset + limit works accurately without overlap
    p1 = client.get("/recruiters/search", params={"q": "Fulfillteam", "limit": 2, "offset": 0})
    p2 = client.get("/recruiters/search", params={"q": "Fulfillteam", "limit": 2, "offset": 2})
    assert p1.headers["X-Total-Count"] == "3"
    assert p2.headers["X-Total-Count"] == "3"
    p1_ids = {r["recruiter_id"] for r in p1.json()}
    p2_ids = {r["recruiter_id"] for r in p2.json()}
    assert len(p1_ids) == 2 and len(p2_ids) == 1 and p1_ids.isdisjoint(p2_ids)

    # Assert Unrelated companies return ONLY their own people & zero Fulfill Team leakage
    for qv, expected_cnt in [
        ("Vanguard Apex Partners LLC", 2),
        ("vanguardapex.com", 2),
        ("Vangaurd Apex", 2),  # Typo!
        ("BlueRidge Talent Advisors", 2),
        ("@blueridgetalent.com", 2),
        ("Méridian Health-Search", 3),
        ("meridianhealthsearch.com", 3),
    ]:
        res = client.get("/recruiters/search", params={"q": qv})
        assert res.status_code == 200
        data = res.json()
        assert len(data) == expected_cnt, f"{qv!r}: expected {expected_cnt}, got {len(data)}"
        assert baseline_ids.isdisjoint({r["recruiter_id"] for r in data})

    # Assert Single Source of Truth between Search row & Detail panel (/recruiters/{id})
    thomas_row = next(r for r in at_rows if r["recruiter_id"] == 1001)
    detail_resp = client.get("/recruiters/1001")
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    for field in ("title", "title_source", "email_status", "is_deliverable", "completeness_score", "company_name"):
        assert thomas_row[field] == detail[field]

    # Assert merged ID redirects cleanly to canonical survivor
    merged_redirect = client.get("/recruiters/1002")
    assert merged_redirect.status_code == 200
    assert merged_redirect.json()["recruiter_id"] == 1001

    # Assert Preflight blocks suspicious and domain_mismatch addresses by default
    monkeypatch.setattr(campaign_preflight, "engine", engine)
    pf = campaign_preflight.run_preflight_check(
        1,
        ["thomas.alden@fulfillteam.com", "ryan.alden@rayaldenfulfillteamcom.com", "elena@externalvendor.io"],
        ["Thomas Alden", "Ryan Alden", "Elena Vance"],
    )
    by_em = {r.email: r for r in pf.recipients}
    assert by_em["thomas.alden@fulfillteam.com"].action == "send"
    assert by_em["ryan.alden@rayaldenfulfillteamcom.com"].action == "block"
    assert by_em["elena@externalvendor.io"].action == "block"

    # Assert Duplicate Review Queue GET + merge/dismiss lifecycle
    with TestingSession() as db:
        person_dedup_service.queue_duplicate_review(
            db,
            primary_recruiter_id=3001,
            duplicate_record={"recruiter_id": 3002, "recruiter_name": "Marco R.", "email": "mrossi@blueridgetalent.com"},
            match_score=0.79,
            reasons=["last_initial_match"],
            company_id=301,
        )
        db.commit()

    rev_list = client.get("/recruiters/duplicates/review").json()
    assert rev_list["total"] == 1
    rev_id = rev_list["items"][0]["review_id"]
    dismiss_res = client.post(f"/recruiters/duplicates/review/{rev_id}/dismiss")
    assert dismiss_res.status_code == 200
    assert client.get("/recruiters/duplicates/review").json()["total"] == 0
