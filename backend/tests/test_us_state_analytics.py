"""Offline regression checks for the state analytics API and its source selection."""
import gzip
import hashlib
import json
import sqlite3
from types import SimpleNamespace

import duckdb
import pytest

from app.services import recruiter_state_metrics as metrics


USPS_CODES = set("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT "
                 "NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split())


def test_sqlite_classification_and_distribution():
    with sqlite3.connect(":memory:") as conn:
        conn.execute("CREATE TABLE recruiters(state TEXT, state_source TEXT, location TEXT)")
        rows = [
            (" ca ", " STATE_COLUMN "), ("CA", None), ("tx", "company_state"),
            ("DC", "abbreviation_exact_match"), ("NY", "notes"), ("NJ", "unknown writer"),
            (None, "state_column"), ("", "recruiter_state_col"), ("US", "explicit"),
            ("USA", "direct"), ("ON", "company_state"), ("Unknown", None), ("N/A", None),
            ("PR", None), ("California", None), ("   ", "notes"),
        ]
        conn.executemany("INSERT INTO recruiters VALUES (?, ?, 'San Diego, CA')", rows)
        result = metrics.aggregate_recruiters(conn)
    assert result["known_state_count"] == 6
    assert result["explicit_state_count"] == result["inferred_state_count"] == result["unprovenanced_state_count"] == 2
    assert result["unknown_state_count"] == result["missing_state_count"] == 10
    assert result["known_state_count"] + result["unknown_state_count"] == len(rows)
    assert {r["state"]: r["count"] for r in result["state_distribution"]} == {"CA": 2, "DC": 1, "NJ": 1, "NY": 1, "TX": 1}


def test_all_50_states_and_dc_with_legacy_schema(tmp_path):
    path = tmp_path / "recruiters.parquet"
    with duckdb.connect() as conn:
        conn.execute("CREATE TABLE legacy(state VARCHAR)")
        conn.executemany("INSERT INTO legacy VALUES (?)", [(code.lower(),) for code in USPS_CODES | {"ON", "GU", "US"}])
        conn.table("legacy").write_parquet(str(path))
    result = metrics.read_local_metrics(path, tmp_path)
    assert result["data_source"] == "parquet"
    assert result["known_state_count"] == result["unprovenanced_state_count"] == result["states_covered"] == 51
    assert result["explicit_state_count"] == result["inferred_state_count"] == 0
    assert result["unknown_state_count"] == 3
    assert {row["state"] for row in result["state_distribution"]} == USPS_CODES


def archive(directory, manifest_id, records):
    payload = gzip.compress(("\n".join(json.dumps(r) for r in records) + "\n").encode())
    checksum = hashlib.sha256(payload).hexdigest()[:16]
    (directory / f"{manifest_id}_{checksum}.jsonl.gz").write_bytes(payload)


@pytest.fixture
def local_snapshot(tmp_path):
    mirror = tmp_path / "recruiters.parquet"
    mirror.write_bytes(b"damaged local mirror")
    archive(tmp_path, 2, [
        {"recruiter_id": 1, "recruiter_name": "A", "state": "ON", "state_source": "state_column"},
        {"recruiter_id": 2, "recruiter_name": "B", "state": "US", "state_source": "company_state"},
        {"recruiter_id": 3, "recruiter_name": "C", "state": None},
        {"recruiter_id": 4, "recruiter_name": "D", "state": "dc", "state_source": "company_state"},
    ])
    archive(tmp_path, 10, [{"recruiter_id": 1, "recruiter_name": "A", "state": "CA", "state_source": "state_column"}])
    archive(tmp_path, 12, [{"company_id": 10, "company_name": "Fixture", "state": "TX"}])
    return mirror, tmp_path


def test_unreadable_mirror_uses_unique_cached_recruiters(local_snapshot):
    result = metrics.read_local_metrics(*local_snapshot)
    assert result["data_source"] == "local_archive"
    assert result["total_recruiters"] == 4
    assert result["explicit_state_count"] == result["inferred_state_count"] == 1
    assert result["unknown_state_count"] == 2
    assert result["state_distribution"] == [{"state": "CA", "count": 1}, {"state": "DC", "count": 1}]


def test_empty_and_unavailable_are_distinct(tmp_path, monkeypatch):
    with sqlite3.connect(":memory:") as conn:
        conn.execute("CREATE TABLE recruiters(state TEXT)")
        empty = metrics.aggregate_recruiters(conn)
    assert empty["unknown_state_count"] == empty["known_state_count"] == 0
    assert empty["state_distribution"] == []
    with pytest.raises(FileNotFoundError):
        metrics.read_local_metrics(tmp_path / "missing", tmp_path)

    def fail():
        raise FileNotFoundError("fixture unavailable")

    monkeypatch.setattr(metrics, "_measure", fail)
    monkeypatch.setattr(metrics, "_next_check", 0)
    monkeypatch.setattr(metrics, "_snapshot", None)
    assert metrics.get_recruiter_metrics()["state_distribution"] is None
    monkeypatch.setattr(metrics, "_snapshot", {**empty, "data_source": "parquet", "is_stale": False})
    metrics.invalidate_recruiter_metrics()
    stale = metrics.get_recruiter_metrics()
    assert stale["is_stale"] is True and stale["state_distribution"] == []


def test_local_http_routes_report_one_population(local_snapshot, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool
    from app import database, olap_sidecar, resource_lockdown
    from app.routes import admin, analytics
    from app.services.auth_service import get_current_user_from_request, require_admin

    # Mount the real routes without production lifespan workers or authentication I/O.
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    with engine.begin() as db:
        db.exec_driver_sql("CREATE TABLE companies(company_id INTEGER PRIMARY KEY, state TEXT)")
        db.exec_driver_sql("CREATE TABLE recruiters(company_id INTEGER, state TEXT)")
        db.exec_driver_sql("INSERT INTO companies VALUES (1,'ca'), (2,'ON')")
    monkeypatch.setattr(database, "SessionLocal", sessionmaker(bind=engine))
    monkeypatch.setattr(resource_lockdown, "_get_lockdown_state", lambda: {})
    monkeypatch.setattr(olap_sidecar, "olap_sidecar", olap_sidecar.MemoryOLAPSidecar())
    monkeypatch.setattr(metrics, "_measure", lambda: metrics.read_local_metrics(*local_snapshot))
    monkeypatch.setattr(metrics, "_next_check", 0)
    monkeypatch.setattr(metrics, "_snapshot", None)
    analytics.analytics_cache.clear()
    app = FastAPI()
    app.include_router(analytics.router, prefix="/analytics")
    app.include_router(admin.router, prefix="/admin")
    app.dependency_overrides[get_current_user_from_request] = lambda: SimpleNamespace(id=1)
    app.dependency_overrides[require_admin] = lambda: SimpleNamespace(id=1)
    try:
        with TestClient(app) as http:
            def get(path):
                response = http.get(path)
                assert response.status_code == 200, (path, response.text)
                return response.json()

            state = get("/analytics/state-extraction")
            chart = get("/analytics/recruiters-by-state")
            dashboard = get("/analytics/dashboard")
            assert chart == state["state_distribution"] == get("/admin/top-states?limit=51")
            assert sum(r["count"] for r in chart) == state["known_state_count"] == 2
            assert state["unknown_state_count"] == 2 and state["total_recruiters"] == 4
            assert dashboard["recruiters"]["total"] == state["total_recruiters"] == 4
            assert dashboard["companies"]["total"] == 0
            assert dashboard["catalogue"]["data_source"] == "local_archive"
            for path in ("/analytics/data-quality", "/admin/data-quality"):
                quality = get(path)
                for key in ("total_recruiters", "known_state_count", "unknown_state_count",
                            "explicit_state_count", "inferred_state_count", "state_distribution"):
                    assert quality[key] == state[key]
                assert quality["total_companies"] == dashboard["companies"]["total"]
            assert get("/admin/state-coverage?limit=51")["states"] == [
                {"state": "CA", "recruiters": 1, "companies": 1},
                {"state": "DC", "recruiters": 1, "companies": 0},
            ]
    finally:
        engine.dispose()
