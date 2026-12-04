"""Purify poisoned company domains, websites, logo URLs, and LinkedIn URLs in PostgreSQL."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2]
WORKSPACE_DIR = BACKEND_DIR.parent
if str(WORKSPACE_DIR) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_DIR))

from sqlalchemy import text
from backend.app.database import SessionLocal
from backend.app.models.models import Company
from backend.app.utils.company_identity import is_forbidden_company_domain


POISONED_LI_SLUGS = (
    "/company/hotmail",
    "/company/gmail",
    "/company/yahoo",
    "/company/outlook",
    "/company/aol",
    "/company/email",
    "/company/live",
    "/company/icloud",
    "/company/msn",
)


def purify_companies(dry_run: bool = False) -> dict:
    db = SessionLocal()
    stats = {
        "total_scanned": 0,
        "logo_url_cleared": 0,
        "website_cleared": 0,
        "primary_domain_cleared": 0,
        "linkedin_url_cleared": 0,
        "jerseystem_fixed": 0,
    }
    try:
        companies = db.query(Company).all()
        stats["total_scanned"] = len(companies)

        for comp in companies:
            changed = False

            if comp.logo_url and is_forbidden_company_domain(comp.logo_url):
                comp.logo_url = None
                comp.logo_source = None
                stats["logo_url_cleared"] += 1
                changed = True

            if comp.website and is_forbidden_company_domain(comp.website):
                comp.website = None
                stats["website_cleared"] += 1
                changed = True

            if comp.primary_domain and is_forbidden_company_domain(comp.primary_domain):
                comp.primary_domain = None
                stats["primary_domain_cleared"] += 1
                changed = True

            if comp.linkedin_url:
                low_li = comp.linkedin_url.strip().lower().rstrip("/")
                if any(low_li.endswith(slug) for slug in POISONED_LI_SLUGS):
                    comp.linkedin_url = None
                    stats["linkedin_url_cleared"] += 1
                    changed = True

            # Fix JerseySTEM specifically where domain was poisoned to itnovaconsulting.com
            if (comp.company_name or "").strip().lower() == "jerseystem":
                if comp.primary_domain == "itnovaconsulting.com" or not comp.primary_domain:
                    comp.primary_domain = "jerseystem.org"
                    comp.website = "https://jerseystem.org"
                    comp.linkedin_url = "https://www.linkedin.com/company/jerseystem"
                    comp.logo_url = None
                    comp.logo_source = None
                    stats["jerseystem_fixed"] += 1
                    changed = True

            if changed:
                db.add(comp)

        if not dry_run:
            db.commit()
        else:
            db.rollback()
    finally:
        db.close()

    return stats


if __name__ == "__main__":
    result = purify_companies(dry_run=False)
    print(json.dumps(result, indent=2))
