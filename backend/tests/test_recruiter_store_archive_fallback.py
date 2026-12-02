import gzip
import json


def test_corrupt_parquet_uses_local_recruiter_archive(monkeypatch, tmp_path):
    from backend.app.services import recruiter_store as module

    corrupt_parquet = tmp_path / "recruiters_full.parquet"
    corrupt_parquet.write_bytes(b"not-a-valid-parquet-footer")

    archive_dir = tmp_path / "archive_shards"
    archive_dir.mkdir()
    archive_path = archive_dir / "recruiters.jsonl.gz"
    rows = [
        {
            "recruiter_id": 1,
            "recruiter_name": "Alex Recruiter",
            "company_id": 42,
            "state": "CA",
            "email": "alex@example.com",
            "created_at": "2026-12-01 00:00:00",
        },
        {
            "recruiter_id": 2,
            "recruiter_name": "Taylor Recruiter",
            "company_id": 42,
            "state": "TX",
            "email": "taylor@example.com",
            "created_at": "2026-12-02 00:00:00",
        },
    ]
    with gzip.open(archive_path, "wt", encoding="utf-8") as handle:
        for row in rows:
            handle.write(json.dumps(row) + "\n")

    monkeypatch.setattr(module, "PARQUET_DIR", str(tmp_path))
    monkeypatch.setattr(module, "PARQUET_FILE", str(corrupt_parquet))
    monkeypatch.setattr(module, "_find_parquet_file", lambda: str(corrupt_parquet))

    store = module.RecruiterStore()
    store._ensure_loaded()

    assert store.total_count == 2
    assert store.get_company_states("42") == {"CA": 1, "TX": 1}
    results, count = store.list_recruiters(company_id=42, state="CA")
    assert count == 1
    assert results[0]["recruiter_name"] == "Alex Recruiter"

