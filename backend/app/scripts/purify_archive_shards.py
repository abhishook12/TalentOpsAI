"""Purify local recruiter archive shards (.jsonl.gz) to match Postgres data-quality rules."""
from __future__ import annotations

import gzip
import json
import os
import shutil
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2]
WORKSPACE_DIR = BACKEND_DIR.parent
if str(WORKSPACE_DIR) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_DIR))

from backend.app.services.recruiter_store import _find_local_recruiter_archive_shards
from backend.app.utils.company_identity import is_forbidden_company_domain
from backend.app.utils.normalizer import clean_location_text
from backend.app.scripts.purify_recruiter_locations_and_operator_names import (
    OPERATOR_ALIASES,
    infer_name_from_email,
)


def purify_shards() -> dict:
    shards = _find_local_recruiter_archive_shards()
    stats = {
        "shards_processed": len(shards),
        "rows_scanned": 0,
        "locations_cleaned": 0,
        "operator_names_fixed": 0,
        "operator_emails_cleared": 0,
        "company_domains_fixed": 0,
    }

    for shard_path in shards:
        tmp_path = f"{shard_path}.tmp"
        changed_in_shard = False
        with gzip.open(shard_path, "rt", encoding="utf-8") as fin, gzip.open(
            tmp_path, "wt", encoding="utf-8"
        ) as fout:
            for line in fin:
                line = line.strip()
                if not line:
                    continue
                stats["rows_scanned"] += 1
                row = json.loads(line)

                # 1. Clean garbage location
                loc = row.get("location")
                if loc:
                    cleaned_loc = clean_location_text(loc)
                    if cleaned_loc != loc:
                        row["location"] = cleaned_loc
                        stats["locations_cleaned"] += 1
                        changed_in_shard = True

                # 2. Fix operator-name pollution ("Abhishek Jadon" paired with someone else's email)
                rname = (row.get("recruiter_name") or row.get("name") or "").strip()
                email = (row.get("email") or "").strip()
                low_name = rname.lower()
                low_email = email.lower()

                if low_name in OPERATOR_ALIASES and email and "abhishek" not in low_email and "ajadon" not in low_email:
                    inferred = infer_name_from_email(email)
                    if inferred:
                        if "recruiter_name" in row:
                            row["recruiter_name"] = inferred
                        if "name" in row:
                            row["name"] = inferred
                        stats["operator_names_fixed"] += 1
                        changed_in_shard = True

                # 3. Fix someone else's name paired with operator's personal gmail
                if (
                    low_email in ("abhishekjadon706@gmail.com", "abhishekjadon824@gmail.com")
                    and low_name
                    and "abhishek" not in low_name
                ):
                    row["email"] = None
                    stats["operator_emails_cleared"] += 1
                    changed_in_shard = True

                # 4. Fix poisoned company domains/logos in shard
                comp_name = (row.get("company_name") or row.get("company") or "").strip()
                comp_dom = (row.get("company_domain") or "").strip()
                if comp_name.lower() == "jerseystem" and comp_dom == "itnovaconsulting.com":
                    row["company_domain"] = "jerseystem.org"
                    stats["company_domains_fixed"] += 1
                    changed_in_shard = True
                elif comp_dom and is_forbidden_company_domain(comp_dom):
                    row["company_domain"] = None
                    stats["company_domains_fixed"] += 1
                    changed_in_shard = True

                if row.get("logo_url") and is_forbidden_company_domain(row["logo_url"]):
                    row["logo_url"] = None
                    changed_in_shard = True

                fout.write(json.dumps(row, ensure_ascii=False) + "\n")

        if changed_in_shard:
            shutil.move(tmp_path, shard_path)
        else:
            os.remove(tmp_path)

    return stats


if __name__ == "__main__":
    print(json.dumps(purify_shards(), indent=2))
