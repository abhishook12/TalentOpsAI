import gzip
import io
import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional

import openpyxl
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.models.auth_models import User
from app.models.staging_models import DiscoveryStaging
from app.routes.archive import get_archive_client, router as archive_router
from app.services.archive_service import (
    CAPACITY_CONSUMING_STATUSES,
    ArchiveQuotaError,
    DuplicateManifestError,
    SupabaseArchiveClient,
    _normalize_stem,
    inspect_archive_bytes,
    list_orphan_manifests,
    normalize_manifest_to_staging,
    prepare_and_archive_file,
    reconcile_orphan_manifest,
)
from app.services.auth_service import get_current_user_from_request

test_app = FastAPI()
test_app.include_router(archive_router, prefix="/api")


class FakeArchiveClient(SupabaseArchiveClient):
    """In-memory fake SupabaseArchiveClient for deterministic unit testing."""

    def __init__(
        self,
        max_raw_upload_bytes: int = 50 * 1024 * 1024,
        max_object_bytes: int = 1024 * 1024,
        max_bucket_bytes: int = 5 * 1024 * 1024,
        fail_upload: bool = False,
    ):
        super().__init__(
            supabase_url="https://archive-test.supabase.co",
            service_role_key="test-service-role-key-not-real",
            bucket="talentops-archive",
            max_raw_upload_bytes=max_raw_upload_bytes,
            max_object_bytes=max_object_bytes,
            max_bucket_bytes=max_bucket_bytes,
            signed_url_ttl=120,
        )
        self.manifests: List[Dict[str, Any]] = []
        self.reservations: List[Dict[str, Any]] = []
        self.storage: Dict[str, bytes] = {}
        self.audit_events: List[Dict[str, Any]] = []
        self.fail_upload = fail_upload
        self.fail_commit = False
        self.fail_commit_duplicate = False
        self.fail_delete = False
        self._next_id = 1
        self._next_res_id = 1
        self._lock = threading.Lock()
        self.upload_delay = 0.0

    def get_bucket_usage_bytes(self) -> int:
        # Exercise full pagination loop directly in FakeArchiveClient
        total = 0
        page_size = 500
        offset = 0
        while True:
            batch = self.list_manifests(limit=page_size, offset=offset)
            for m in batch:
                if m.get("ingestion_status") in CAPACITY_CONSUMING_STATUSES:
                    total += int(m.get("archive_bytes") or 0)
            if len(batch) < page_size:
                break
            offset += page_size
        return total

    def list_manifests(self, status_filter: Optional[str] = None, limit: int = 100, offset: int = 0) -> List[Dict[str, Any]]:
        with self._lock:
            rows = list(reversed(self.manifests))
        if status_filter:
            rows = [r for r in rows if r.get("ingestion_status") == status_filter]
        return rows[offset : offset + limit]

    def find_duplicate_manifest(
        self, sha256_hash: str, sheet_name: Optional[str], source_filename: str
    ) -> Optional[Dict[str, Any]]:
        target_stem = _normalize_stem(source_filename)
        target_sheet = (sheet_name or "").strip().lower()
        page_size = 500
        offset = 0
        while True:
            batch = self.list_manifests(limit=page_size, offset=offset)
            for m in batch:
                if m.get("ingestion_status") not in CAPACITY_CONSUMING_STATUSES:
                    continue
                m_sheet = (m.get("sheet_name") or "").strip().lower()
                if m_sheet != target_sheet:
                    continue
                if m.get("sha256_hash") == sha256_hash:
                    return m
                m_stem = m.get("normalized_source_stem") or _normalize_stem(m.get("source_filename", ""))
                if target_stem and m_stem == target_stem:
                    return m
            if len(batch) < page_size:
                break
            offset += page_size
        return None

    def get_manifest(self, manifest_id: int) -> Optional[Dict[str, Any]]:
        with self._lock:
            for m in self.manifests:
                if m["id"] == manifest_id:
                    return dict(m)
        return None

    def create_manifest(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            row = dict(payload)
            row["id"] = self._next_id
            self._next_id += 1
            self.manifests.append(row)
            return dict(row)

    def update_manifest(self, manifest_id: int, patch: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            for m in self.manifests:
                if m["id"] == manifest_id:
                    m.update(patch)
                    return dict(m)
        raise AssertionError(f"Manifest {manifest_id} not found")

    def reserve_quota(
        self,
        manifest_id: int,
        sha256_hash: str,
        sheet_name: Optional[str],
        candidate_bytes: int,
    ) -> int:
        if candidate_bytes > self.max_object_bytes:
            raise ArchiveQuotaError("Object exceeds max size limit")
        sheet_key = (sheet_name or "").strip().lower()
        with self._lock:
            for r in self.reservations:
                if r["sha256_hash"] == sha256_hash and r["sheet_key"] == sheet_key and r["status"] == "active":
                    r["manifest_id"] = manifest_id
                    r["reserved_bytes"] = candidate_bytes
                    return r["id"]
            committed = sum(
                int(m.get("archive_bytes") or 0)
                for m in self.manifests
                if m.get("ingestion_status") in CAPACITY_CONSUMING_STATUSES
            )
            active_reserved = sum(int(r["reserved_bytes"]) for r in self.reservations if r["status"] == "active")
            if committed + active_reserved + candidate_bytes > self.max_bucket_bytes:
                raise ArchiveQuotaError("Bucket quota limit reached")
            res = {
                "id": self._next_res_id,
                "manifest_id": manifest_id,
                "sha256_hash": sha256_hash,
                "sheet_key": sheet_key,
                "reserved_bytes": candidate_bytes,
                "status": "active",
            }
            self._next_res_id += 1
            self.reservations.append(res)
            return res["id"]

    def commit_quota_reservation(
        self,
        reservation_id: int,
        manifest_id: int,
        object_path: str,
        archive_bytes: int,
    ) -> Dict[str, Any]:
        if self.fail_commit_duplicate:
            raise DuplicateManifestError("Database unique constraint rejected duplicate active manifest.")
        if self.fail_commit:
            raise RuntimeError("Simulated commit RPC failure")
        with self._lock:
            target = None
            for m in self.manifests:
                if m["id"] == manifest_id:
                    target = m
                    break
            assert target is not None
            t_sheet = (target.get("sheet_name") or "").strip().lower()
            t_stem = target.get("normalized_source_stem") or _normalize_stem(target.get("source_filename", ""))
            for m in self.manifests:
                if m["id"] == manifest_id or m.get("ingestion_status") not in ("archived", "normalized", "visible_in_site"):
                    continue
                if (m.get("sheet_name") or "").strip().lower() == t_sheet:
                    if m.get("sha256_hash") == target.get("sha256_hash") or (t_stem and m.get("normalized_source_stem") == t_stem):
                        raise DuplicateManifestError("Database unique constraint rejected duplicate active manifest.")
            for r in self.reservations:
                if r["id"] == reservation_id and r["status"] == "active":
                    r["status"] = "committed"
            usage_after = sum(
                int(m.get("archive_bytes") or 0)
                for m in self.manifests
                if m["id"] != manifest_id and m.get("ingestion_status") in ("archived", "normalized", "visible_in_site")
            ) + archive_bytes
            target.update({
                "ingestion_status": "archived",
                "storage_object_path": object_path,
                "archive_bytes": archive_bytes,
                "bucket_usage_bytes_after": usage_after,
            })
            return dict(target)

    def release_quota_reservation(self, reservation_id: int) -> None:
        with self._lock:
            for r in self.reservations:
                if r["id"] == reservation_id and r["status"] == "active":
                    r["status"] = "released"

    def upload_compressed_object(self, object_path: str, payload_bytes: bytes) -> None:
        if self.upload_delay:
            time.sleep(self.upload_delay)
        if self.fail_upload:
            raise RuntimeError("Simulated storage outage")
        with self._lock:
            if object_path in self.storage:
                raise RuntimeError(f"Object already exists at {object_path}")
            self.storage[object_path] = payload_bytes

    def delete_compressed_object(self, object_path: str) -> None:
        if self.fail_delete:
            raise RuntimeError("Simulated delete failure")
        with self._lock:
            self.storage.pop(object_path, None)

    def download_compressed_object(self, object_path: str) -> bytes:
        return self.storage[object_path]

    def create_signed_download_url(self, object_path: str, expires_in: Optional[int] = None) -> str:
        ttl = expires_in or self.signed_url_ttl
        return f"{self.supabase_url}/storage/v1/object/sign/{self.bucket}/{object_path}?token=signed&expiresIn={ttl}"

    def record_audit_event(self, manifest_id: Optional[int], event_type: str, actor: str, detail: Optional[Dict[str, Any]] = None) -> None:
        self.audit_events.append({"manifest_id": manifest_id, "event_type": event_type, "actor": actor, "detail": detail or {}})


def _build_xlsx(sheets: Dict[str, List[List[Any]]]) -> bytes:
    wb = openpyxl.Workbook()
    first = True
    for name, rows in sheets.items():
        ws = wb.active if first else wb.create_sheet(title=name)
        ws.title = name
        first = False
        for r in rows:
            ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_rejects_empty_and_malformed_files():
    client = FakeArchiveClient()
    res_empty = prepare_and_archive_file(client, "empty.xlsx", "Desktop/empty.xlsx", b"", "admin@talentops.ai")
    assert res_empty[0]["ingestion_status"] == "rejected"
    assert "empty" in res_empty[0]["rejection_reason"].lower()

    res_bad = prepare_and_archive_file(client, "corrupt.xlsx", "Desktop/corrupt.xlsx", b"not-a-zip-xlsx", "admin@talentops.ai")
    assert res_bad[0]["ingestion_status"] == "rejected"
    assert "malformed" in res_bad[0]["rejection_reason"].lower()


def test_reads_every_sheet_and_rejects_over_10_populated_columns():
    wide_headers = [f"col_{i}" for i in range(11)]
    wide_row = [f"v_{i}" for i in range(11)]
    good_headers = ["name", "email", "company", "title"]
    good_row = ["Alice", "alice@acme.com", "Acme", "Recruiter"]

    raw = _build_xlsx({
        "WideSheet": [wide_headers, wide_row],
        "ValidSheet": [good_headers, good_row],
    })
    client = FakeArchiveClient()
    manifests = prepare_and_archive_file(client, "multi.xlsx", "Desktop/multi.xlsx", raw, "admin@talentops.ai")
    assert len(manifests) == 2

    wide_m, valid_m = manifests[0], manifests[1]
    assert wide_m["sheet_name"] == "WideSheet"
    assert wide_m["ingestion_status"] == "rejected"
    assert "11 populated columns" in wide_m["rejection_reason"]

    assert valid_m["sheet_name"] == "ValidSheet"
    assert valid_m["ingestion_status"] == "archived"
    assert valid_m["total_rows"] == 1
    assert valid_m["total_columns"] == 4
    assert valid_m["is_visible_in_site"] is False


def test_blocks_duplicate_sha256_and_original_clean_versions():
    raw = _build_xlsx({"Leads": [["name", "email"], ["Bob", "bob@acme.com"]]})
    raw_clean = _build_xlsx({"Leads": [["name", "email"], ["Bob", "bob@acme.com"], ["Cara", "cara@acme.com"]]})
    client = FakeArchiveClient()

    first = prepare_and_archive_file(client, "leads_original.xlsx", "Desktop/leads_original.xlsx", raw, "admin@talentops.ai")
    assert first[0]["ingestion_status"] == "archived"

    dup_hash = prepare_and_archive_file(client, "another_name.xlsx", "Desktop/another_name.xlsx", raw, "admin@talentops.ai")
    assert dup_hash[0]["ingestion_status"] == "rejected"
    assert dup_hash[0]["duplicate_of_manifest_id"] == first[0]["id"]

    dup_clean = prepare_and_archive_file(client, "leads_clean.xlsx", "Desktop/leads_clean.xlsx", raw_clean, "admin@talentops.ai")
    assert dup_clean[0]["ingestion_status"] == "rejected"
    assert dup_clean[0]["duplicate_of_manifest_id"] == first[0]["id"]


def test_blocks_synthetic_emails_and_compresses_to_jsonl_gz():
    raw = _build_xlsx({
        "Sheet1": [
            ["name", "email", "company"],
            ["Fake One", "x@unknown.com", "UnknownCo"],
            ["Fake Two", "y@noemail.talentops", "NoEmailCo"],
            ["Real Person", "real@company.com", "RealCo"],
        ]
    })
    _, _, sheets = inspect_archive_bytes("contacts.xlsx", raw)
    assert len(sheets) == 1
    s = sheets[0]
    assert s.accepted is True
    assert s.blocked_synthetic_emails == 2
    lines = [json.loads(l) for l in gzip.decompress(s.compressed_bytes).decode("utf-8").splitlines()]
    assert lines[0]["email"] is None
    assert lines[1]["email"] is None
    assert lines[2]["email"] == "real@company.com"


def test_quota_and_upload_failure_never_mark_archived():
    raw = _build_xlsx({"Sheet1": [["name", "email"], ["Alice", "alice@acme.com"]]})

    quota_client = FakeArchiveClient(max_bucket_bytes=10)
    res_q = prepare_and_archive_file(quota_client, "q.xlsx", "Desktop/q.xlsx", raw, "admin@talentops.ai")
    assert res_q[0]["ingestion_status"] == "failed"
    assert "quota" in res_q[0]["rejection_reason"].lower()

    err_client = FakeArchiveClient(fail_upload=True)
    res_e = prepare_and_archive_file(err_client, "e.xlsx", "Desktop/e.xlsx", raw, "admin@talentops.ai")
    assert res_e[0]["ingestion_status"] == "failed"
    assert res_e[0]["storage_object_path"] is None


def test_normalize_manifest_to_staging_and_signed_url():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(bind=engine)

    raw = _build_xlsx({
        "Recruiters": [
            ["name", "email", "company", "title"],
            ["Jane Doe", "jane@acme.com", "Acme Corp", "Tech Recruiter"],
            ["Blocked Synthetic", "nobody@unknown.com", "FakeCo", "Recruiter"],
        ]
    })
    client = FakeArchiveClient()
    manifests = prepare_and_archive_file(client, "recruiters.xlsx", "Desktop/recruiters.xlsx", raw, "admin@talentops.ai")
    mid = manifests[0]["id"]

    with SessionLocal() as db:
        updated = normalize_manifest_to_staging(client, mid, db, owner_user_id=1, actor="admin@talentops.ai")
        assert updated["ingestion_status"] == "visible_in_site"
        assert updated["is_visible_in_site"] is True
        assert updated["staged_record_count"] == 2
        rows = db.query(DiscoveryStaging).all()
        assert len(rows) == 2
        assert rows[0].raw_email == "jane@acme.com"
        assert rows[1].raw_email is None  # synthetic email blocked


def test_archive_api_endpoints_and_role_guard():
    client = FakeArchiveClient()
    raw = _build_xlsx({"Sheet1": [["name", "email"], ["Alice", "alice@acme.com"]]})
    manifests = prepare_and_archive_file(client, "api_test.xlsx", "Desktop/api_test.xlsx", raw, "admin@talentops.ai")
    mid = manifests[0]["id"]

    admin_user = User(id=1, email="admin@talentops.ai", role="admin")
    test_app.dependency_overrides[get_archive_client] = lambda: client
    test_app.dependency_overrides[get_current_user_from_request] = lambda: admin_user

    try:
        tc = TestClient(test_app)
        resp_list = tc.get("/api/archive/manifests")
        assert resp_list.status_code == 200
        assert len(resp_list.json()["items"]) == 1

        resp_sign = tc.post(f"/api/archive/manifests/{mid}/signed-url")
        assert resp_sign.status_code == 200
        data = resp_sign.json()
        assert data["expires_in_seconds"] == 120
        assert data["retrieval_count"] == 1
        assert "signed" in data["signed_url"]
    finally:
        test_app.dependency_overrides.clear()


def test_sql_migration_locks_down_storage_and_tables_with_no_permissive_policies():
    import pathlib
    sql_path = pathlib.Path(__file__).resolve().parents[1] / "supabase_migrations" / "20261201_talentops_archive_init.sql"
    sql = sql_path.read_text(encoding="utf-8")

    # 1. No permissive bucket_id <> policies and no CREATE POLICY allow rules on storage.objects or archive tables
    assert "bucket_id <>" not in sql
    assert "CREATE POLICY" not in sql
    assert "app_metadata" not in sql
    assert "public = true" not in sql.lower()

    # 2. RLS enabled and privileges revoked from anon and authenticated
    assert "ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;" in sql
    assert "REVOKE ALL ON storage.objects FROM anon, authenticated;" in sql
    assert "ALTER TABLE public.archive_import_manifests ENABLE ROW LEVEL SECURITY;" in sql
    assert "ALTER TABLE public.archive_quota_reservations ENABLE ROW LEVEL SECURITY;" in sql
    assert "ALTER TABLE public.archive_audit_events ENABLE ROW LEVEL SECURITY;" in sql
    assert "REVOKE ALL ON public.archive_import_manifests FROM PUBLIC, anon, authenticated;" in sql
    assert "REVOKE ALL ON public.archive_quota_reservations FROM PUBLIC, anon, authenticated;" in sql
    assert "REVOKE ALL ON public.archive_audit_events FROM PUBLIC, anon, authenticated;" in sql

    # 3. Exact deduplication & server-only quota reservation RPCs restricted to service_role
    assert "normalized_source_stem" in sql
    assert "uq_archive_manifests_active_stem_sheet" in sql
    assert "find_archive_duplicate_manifest(" in sql
    assert "get_talentops_archive_usage_bytes()" in sql
    assert "reserve_archive_quota(" in sql
    assert "commit_archive_quota_reservation(" in sql
    assert "release_archive_quota_reservation(" in sql
    assert "orphan_cleanup_required" in sql
    assert "orphan_cleaned" in sql
    assert "orphan_cleanup_failed" in sql
    assert "GRANT EXECUTE ON FUNCTION public.get_talentops_archive_usage_bytes() TO service_role;" in sql


def test_quota_calculation_works_beyond_1000_manifests(monkeypatch):
    client = FakeArchiveClient(max_bucket_bytes=125_050)
    for i in range(1250):
        client.create_manifest({
            "source_filename": f"file_{i}.xlsx",
            "source_path_or_label": f"Desktop/file_{i}.xlsx",
            "sha256_hash": f"{i:064x}",
            "source_file_size_bytes": 500,
            "original_format": "xlsx",
            "normalized_format": "jsonl.gz",
            "imported_by": "admin@talentops.ai",
            "ingestion_status": "archived",
            "archive_bytes": 100,
        })

    # Pagination fallback must sum all 1,250 manifests (125,000 bytes), not stop at 1,000
    assert client.get_bucket_usage_bytes() == 125_000

    # Uploading a >50-byte object must be blocked by exact quota check
    raw = _build_xlsx({"Sheet1": [["name", "email"], ["Alice", "alice@acme.com"]]})
    res = prepare_and_archive_file(client, "over_quota.xlsx", "Desktop/over_quota.xlsx", raw, "admin@talentops.ai")
    assert res[0]["ingestion_status"] == "failed"
    assert "quota" in res[0]["rejection_reason"].lower()

    # Verify RPC path when configured
    rpc_client = SupabaseArchiveClient(
        supabase_url="https://archive-test.supabase.co",
        service_role_key="test-service-role-key",
        bucket="talentops-archive",
    )

    class FakeResp:
        ok = True
        def json(self):
            return 987654321

    monkeypatch.setattr("app.services.archive_service.requests.post", lambda *a, **kw: FakeResp())
    assert rpc_client.get_bucket_usage_bytes() == 987654321


@pytest.mark.asyncio
async def test_oversized_raw_upload_rejected_before_full_memory_load():
    from app.services.archive_service import RawUploadTooLargeError, read_upload_with_limit

    class StreamingFakeUpload:
        def __init__(self, total_bytes: int):
            self.remaining = total_bytes
            self.total_bytes_read = 0

        async def read(self, size: int = -1) -> bytes:
            if self.remaining <= 0:
                return b""
            to_read = self.remaining if size < 0 else min(size, self.remaining)
            self.remaining -= to_read
            self.total_bytes_read += to_read
            return b"x" * to_read

    huge_upload = StreamingFakeUpload(total_bytes=10 * 1024 * 1024)  # 10 MiB stream
    with pytest.raises(RawUploadTooLargeError):
        await read_upload_with_limit(huge_upload, max_bytes=4096, chunk_size=2048)

    # Must stop immediately after exceeding 4096 bytes instead of reading all 10 MiB
    assert huge_upload.total_bytes_read < 16_384

    # Also verify HTTP 413 on /api/archive/prepare-validate
    client = FakeArchiveClient(max_raw_upload_bytes=1024)
    admin_user = User(id=1, email="admin@talentops.ai", role="admin")
    test_app.dependency_overrides[get_archive_client] = lambda: client
    test_app.dependency_overrides[get_current_user_from_request] = lambda: admin_user
    try:
        tc = TestClient(test_app)
        resp = tc.post(
            "/api/archive/prepare-validate",
            files={"file": ("too_big.xlsx", b"A" * 5000, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert resp.status_code == 413
    finally:
        test_app.dependency_overrides.clear()


def test_duplicate_detection_across_more_than_1250_manifests():
    client = FakeArchiveClient()
    # Seed oldest manifest (#1) as an original file, followed by 1,260 newer manifests
    client.create_manifest({
        "source_filename": "old_leads_original.xlsx",
        "normalized_source_stem": _normalize_stem("old_leads_original.xlsx"),
        "source_path_or_label": "Desktop/old_leads_original.xlsx",
        "sha256_hash": "a" * 64,
        "source_file_size_bytes": 500,
        "original_format": "xlsx",
        "normalized_format": "jsonl.gz",
        "sheet_name": "Leads",
        "imported_by": "admin@talentops.ai",
        "ingestion_status": "archived",
        "archive_bytes": 100,
    })
    for i in range(1, 1261):
        client.create_manifest({
            "source_filename": f"batch_{i}.xlsx",
            "normalized_source_stem": _normalize_stem(f"batch_{i}.xlsx"),
            "source_path_or_label": f"Desktop/batch_{i}.xlsx",
            "sha256_hash": f"{i:064x}",
            "source_file_size_bytes": 500,
            "original_format": "xlsx",
            "normalized_format": "jsonl.gz",
            "sheet_name": "Leads",
            "imported_by": "admin@talentops.ai",
            "ingestion_status": "archived",
            "archive_bytes": 100,
        })

    raw_clean = _build_xlsx({"Leads": [["name", "email"], ["Alice", "alice@acme.com"]]})
    res = prepare_and_archive_file(client, "old_leads_clean.xlsx", "Desktop/old_leads_clean.xlsx", raw_clean, "admin@talentops.ai")
    assert res[0]["ingestion_status"] == "rejected"
    assert res[0]["duplicate_of_manifest_id"] == 1


def test_concurrent_uploads_only_one_consumes_final_quota_capacity():
    raw1 = _build_xlsx({"Sheet1": [["name", "email"], ["Alice", "alice@acme.com"]]})
    raw2 = _build_xlsx({"Sheet1": [["name", "email"], ["Bob", "bob@acme.com"]]})
    _, _, s1 = inspect_archive_bytes("first.xlsx", raw1)
    _, _, s2 = inspect_archive_bytes("second.xlsx", raw2)
    single_size = max(len(s1[0].compressed_bytes), len(s2[0].compressed_bytes))

    # Bucket has room for ONLY ONE of the two compressed uploads
    client = FakeArchiveClient(max_bucket_bytes=single_size + 5)
    client.upload_delay = 0.05
    barrier = threading.Barrier(2)

    def _run_upload(name: str, data: bytes):
        barrier.wait(timeout=5)
        return prepare_and_archive_file(client, name, f"Desktop/{name}", data, "admin@talentops.ai")[0]

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(_run_upload, "first.xlsx", raw1)
        f2 = pool.submit(_run_upload, "second.xlsx", raw2)
        m1, m2 = f1.result(), f2.result()

    statuses = sorted([m1["ingestion_status"], m2["ingestion_status"]])
    assert statuses == ["archived", "failed"]
    assert client.get_bucket_usage_bytes() <= client.max_bucket_bytes


def test_quota_reservation_idempotent_retry_and_release_on_failure():
    client = FakeArchiveClient(max_bucket_bytes=500, fail_upload=True)
    raw = _build_xlsx({"Sheet1": [["name", "email"], ["Alice", "alice@acme.com"]]})
    res_fail = prepare_and_archive_file(client, "retry_me.xlsx", "Desktop/retry_me.xlsx", raw, "admin@talentops.ai")
    assert res_fail[0]["ingestion_status"] == "failed"
    assert all(r["status"] == "released" for r in client.reservations)

    # Idempotent retry for same hash/sheet reuses active reservation without double-counting
    r1 = client.reserve_quota(1, "h" * 64, "Sheet1", 200)
    r2 = client.reserve_quota(2, "h" * 64, "Sheet1", 200)
    assert r1 == r2
    assert sum(r["reserved_bytes"] for r in client.reservations if r["status"] == "active") == 200


def test_post_upload_commit_rpc_failure_cleans_up_object_and_allows_retry_with_unique_path():
    client = FakeArchiveClient()
    client.fail_commit = True
    raw = _build_xlsx({"Sheet1": [["name", "email"], ["Alice", "alice@acme.com"]]})

    res_fail = prepare_and_archive_file(client, "commit_fail.xlsx", "Desktop/commit_fail.xlsx", raw, "admin@talentops.ai")
    m_fail = res_fail[0]
    assert m_fail["ingestion_status"] == "failed"
    assert m_fail["storage_object_path"] is None
    # Uploaded orphan was deleted and reservation released
    assert len(client.storage) == 0
    assert all(r["status"] == "released" for r in client.reservations)
    assert any(e["event_type"] == "orphan_cleaned" for e in client.audit_events)

    # Retry succeeds and uses a fresh unique object path containing the new manifest ID
    client.fail_commit = False
    res_ok = prepare_and_archive_file(client, "commit_fail.xlsx", "Desktop/commit_fail.xlsx", raw, "admin@talentops.ai")
    m_ok = res_ok[0]
    assert m_ok["ingestion_status"] == "archived"
    assert m_ok["id"] != m_fail["id"]
    assert f"/{m_ok['id']}/" in m_ok["storage_object_path"]
    assert m_ok["storage_object_path"] in client.storage


def test_post_upload_duplicate_conflict_cleans_up_object_and_rejects_manifest():
    client = FakeArchiveClient()
    client.fail_commit_duplicate = True
    raw = _build_xlsx({"Sheet1": [["name", "email"], ["Alice", "alice@acme.com"]]})

    res = prepare_and_archive_file(client, "dup_race.xlsx", "Desktop/dup_race.xlsx", raw, "admin@talentops.ai")
    m = res[0]
    assert m["ingestion_status"] == "rejected"
    assert m["storage_object_path"] is None
    assert len(client.storage) == 0
    assert all(r["status"] == "released" for r in client.reservations)
    assert any(e["event_type"] == "orphan_cleaned" for e in client.audit_events)


def test_post_upload_cleanup_failure_marks_orphan_cleanup_required():
    client = FakeArchiveClient()
    client.fail_commit = True
    client.fail_delete = True
    raw = _build_xlsx({"Sheet1": [["name", "email"], ["Alice", "alice@acme.com"]]})
    _, _, sheets = inspect_archive_bytes("orphan.xlsx", raw)
    expected_bytes = len(sheets[0].compressed_bytes)

    res = prepare_and_archive_file(client, "orphan.xlsx", "Desktop/orphan.xlsx", raw, "admin@talentops.ai")
    m = res[0]
    assert m["ingestion_status"] == "orphan_cleanup_required"
    assert m["archive_bytes"] == expected_bytes
    assert m["storage_object_path"] is not None
    assert m["storage_object_path"] in client.storage
    assert client.get_bucket_usage_bytes() == expected_bytes
    assert all(r["status"] == "released" for r in client.reservations)
    assert any(e["event_type"] == "orphan_cleanup_failed" for e in client.audit_events)
    assert not any(e["event_type"] == "orphan_cleaned" for e in client.audit_events)


def test_orphan_counts_toward_quota_blocks_retry_and_reconciles():
    raw1 = _build_xlsx({"Sheet1": [["name", "email"], ["Alice", "alice@acme.com"]]})
    raw2 = _build_xlsx({"Sheet1": [["name", "email"], ["Bob", "bob@acme.com"]]})
    _, _, s1 = inspect_archive_bytes("orphan_original.xlsx", raw1)
    orphan_size = len(s1[0].compressed_bytes)

    # Bucket only has room for 1 archive; first fails commit & cleanup -> becomes orphan consuming quota
    client = FakeArchiveClient(max_bucket_bytes=orphan_size + 5)
    client.fail_commit = True
    client.fail_delete = True
    orphan_m = prepare_and_archive_file(client, "orphan_original.xlsx", "Desktop/orphan_original.xlsx", raw1, "admin@talentops.ai")[0]
    assert orphan_m["ingestion_status"] == "orphan_cleanup_required"
    assert client.get_bucket_usage_bytes() == orphan_size

    # 1. Identical retry (and clean variant) is blocked while orphan remains
    client.fail_commit = False
    retry_m = prepare_and_archive_file(client, "orphan_clean.xlsx", "Desktop/orphan_clean.xlsx", raw1, "admin@talentops.ai")[0]
    assert retry_m["ingestion_status"] == "rejected"
    assert retry_m["duplicate_of_manifest_id"] == orphan_m["id"]
    assert "orphan" in retry_m["rejection_reason"].lower()

    # 2. A different file is also blocked because orphan consumes the quota
    other_m = prepare_and_archive_file(client, "other.xlsx", "Desktop/other.xlsx", raw2, "admin@talentops.ai")[0]
    assert other_m["ingestion_status"] == "failed"
    assert "quota" in other_m["rejection_reason"].lower()

    # 3. Orphan cannot be normalized or signed-download retrieved
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(bind=engine)
    with SessionLocal() as db:
        with pytest.raises(ValueError, match="cannot be normalized"):
            normalize_manifest_to_staging(client, orphan_m["id"], db, owner_user_id=1, actor="admin@talentops.ai")

    admin_user = User(id=1, email="admin@talentops.ai", role="admin")
    test_app.dependency_overrides[get_archive_client] = lambda: client
    test_app.dependency_overrides[get_current_user_from_request] = lambda: admin_user
    try:
        tc = TestClient(test_app)
        assert tc.post(f"/api/archive/manifests/{orphan_m['id']}/signed-url").status_code == 400
        assert len(tc.get("/api/archive/orphans").json()["items"]) == 1

        # Failed reconciliation preserves bytes and status
        still_orphan = tc.post(f"/api/archive/orphans/{orphan_m['id']}/reconcile").json()
        assert still_orphan["ingestion_status"] == "orphan_cleanup_required"
        assert still_orphan["archive_bytes"] == orphan_size

        # Successful reconciliation deletes object, frees quota, and clears storage path
        client.fail_delete = False
        reconciled = tc.post(f"/api/archive/orphans/{orphan_m['id']}/reconcile").json()
        assert reconciled["ingestion_status"] == "failed"
        assert reconciled["archive_bytes"] == 0
        assert reconciled["storage_object_path"] is None
        assert client.get_bucket_usage_bytes() == 0
        assert len(client.storage) == 0
        assert any(e["event_type"] == "orphan_cleaned" for e in client.audit_events)
    finally:
        test_app.dependency_overrides.clear()

    # After reconciliation frees quota and clears orphan, new upload succeeds
    ok_m = prepare_and_archive_file(client, "other.xlsx", "Desktop/other.xlsx", raw2, "admin@talentops.ai")[0]
    assert ok_m["ingestion_status"] == "archived"
