"""Replay local, consented screenshots. Set SCOUT_REPLAY_MANIFEST to a JSON array.

Each case has image (relative to manifest), window_title, source_url, and expected
with name, title, company, location and education (null for absent fields).
The profile heading hint comes from the window title, never the expected values.
"""
import json
import os
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from backend.app.models.models import Company, Recruiter
from backend.app.models.staging_models import DiscoveryStaging
from backend.app.services import ingestion_funnel
from scout_desktop.core.ocr_engine import OcrEngine
from scout_desktop.extractor.extraction_engine import ScoutExtractionEngine


@pytest.mark.skipif(not os.getenv("SCOUT_REPLAY_MANIFEST"), reason="requires local screenshot manifest")
def test_captured_fields_survive_database_save(monkeypatch):
    manifest = Path(os.environ["SCOUT_REPLAY_MANIFEST"])
    cases = json.loads(manifest.read_text(encoding="utf-8-sig"))
    assert cases
    database = create_engine("sqlite://")
    Company.__table__.create(database)
    Recruiter.__table__.create(database)
    monkeypatch.setattr(ingestion_funnel.smtp_prober, "probe_mailbox",
                        lambda *_: SimpleNamespace(smtp_code=250))
    ocr = OcrEngine()
    extractor = ScoutExtractionEngine()
    funnel = ingestion_funnel.UniversalIngestionFunnel()
    errors = []
    try:
        with Session(database) as db:
            for index, case in enumerate(cases):
                title, url = case["window_title"], case["source_url"]
                lines = ocr.extract_text_from_image(str(manifest.parent / case["image"]),
                                                    title.split("|")[0].strip())
                candidates, info = extractor.process_frame(None, 0, lines, title, url,
                                                          "LinkedIn", force_process=True)
                assert len(candidates) == 1, (index, info.get("reason"))
                packet = candidates[0].to_staged_dict()
                staged = DiscoveryStaging(**{k: v for k, v in packet.items() if k.startswith("raw_")},
                                          education=packet["education"], source_url=url,
                                          raw_email=f"replay{index}@fixture.invalid",
                                          source_page_title=title, capture_id=str(index))
                result = funnel.process_staging_record(staged, db)
                assert result.get("recruiter_id"), result
                db.commit()
                db.expire_all()
                row = db.get(Recruiter, result["recruiter_id"])
                actual = dict(name=row.recruiter_name, title=row.title,
                              company=row.company.company_name if row.company else None,
                              location=row.location, education=json.loads(row.metadata_json).get("education"))
                expected = case["expected"]
                assert actual.keys() == expected.keys()
                for field, value in actual.items():
                    if (value or "").casefold() != (expected[field] or "").casefold():
                        errors.append((index, field, expected[field], value))
    finally:
        ocr.close()
        database.dispose()
    assert not errors, errors
