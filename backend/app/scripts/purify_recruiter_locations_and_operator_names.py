"""Clean garbage location strings and operator-name-polluted recruiter records in PostgreSQL."""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2]
WORKSPACE_DIR = BACKEND_DIR.parent
if str(WORKSPACE_DIR) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_DIR))

from sqlalchemy import func, text
from backend.app.database import SessionLocal
from backend.app.models.models import Recruiter
from backend.app.utils.normalizer import clean_location_text


OPERATOR_ALIASES = {
    "abhishek jadon",
    "to abhishek jadon",
    "abhishek iadon",
    "abhishek ja",
    "abhishekjadon",
}

ROLE_LOCAL_PARTS = {
    "postmaster", "admin", "info", "support", "contact", "hr", "jobs", "careers",
    "recruiting", "talent", "hello", "sales", "noreply", "no-reply", "team",
}


def infer_name_from_email(email: str) -> str | None:
    if not email or "@" not in email:
        return None
    local = email.split("@", 1)[0].strip().lower()
    if not local or local in ROLE_LOCAL_PARTS:
        return None
    # e.g. "brittany.ehresman", "mavery-miller", "sandeep.k"
    parts = [p for p in re.split(r"[._-]+", local) if p and not p.isdigit()]
    if len(parts) >= 2:
        first = parts[0].capitalize()
        last = parts[1].capitalize()
        if len(first) == 1:
            return f"{first}. {last}"
        return f"{first} {last}"
    if len(parts) == 1:
        tok = parts[0]
        if len(tok) >= 3:
            return tok.capitalize()
    return None


def run_cleanup() -> dict:
    db = SessionLocal()
    stats = {
        "locations_scanned": 0,
        "locations_recovered": 0,
        "locations_cleared": 0,
        "operator_rows_fixed": 0,
        "operator_rows_deactivated": 0,
    }
    try:
        # 1. Clean all suspicious/garbage locations using hardened clean_location_text()
        recs_with_loc = db.query(Recruiter).filter(
            Recruiter.location.isnot(None),
            Recruiter.location != "",
        ).all()
        stats["locations_scanned"] = len(recs_with_loc)

        for r in recs_with_loc:
            orig = r.location
            cleaned = clean_location_text(orig)
            if cleaned != orig:
                r.location = cleaned
                if cleaned is None:
                    stats["locations_cleared"] += 1
                else:
                    stats["locations_recovered"] += 1
                db.add(r)

        # 2. Fix operator-name-polluted rows ("Abhishek Jadon" paired with someone else's email)
        abhi_rows = db.query(Recruiter).filter(
            func.lower(Recruiter.recruiter_name).in_(list(OPERATOR_ALIASES))
        ).all()
        for r in abhi_rows:
            email = (r.email or "").strip().lower()
            # Keep genuine Abhishek rows
            if "abhishek" in email or "ajadon" in email:
                r.recruiter_name = "Abhishek Jadon"
                r.normalized_recruiter_name = "abhishek jadon"
                db.add(r)
                continue

            if email:
                inferred = infer_name_from_email(email)
                if inferred:
                    r.recruiter_name = inferred
                    r.normalized_recruiter_name = inferred.lower()
                    r.name_inferred = True
                    r.repair_reason = "Recovered real name from email after operator-name OCR pollution"
                    stats["operator_rows_fixed"] += 1
                    db.add(r)
                else:
                    r.is_active = False
                    r.needs_review = True
                    r.review_reason = "Operator-name OCR pollution with role/generic email"
                    stats["operator_rows_deactivated"] += 1
                    db.add(r)
            else:
                r.is_active = False
                r.needs_review = True
                r.review_reason = "Operator-name OCR pollution with no email"
                stats["operator_rows_deactivated"] += 1
                db.add(r)

        db.commit()
    finally:
        db.close()

    return stats


if __name__ == "__main__":
    print(json.dumps(run_cleanup(), indent=2))
