"""TalentOps Archive — Separate Supabase Archive Service.

Handles:
1. Multi-sheet workbook & tabular file validation (<= 10 populated columns, non-empty, non-corrupt).
2. SHA-256 & original/clean sheet deduplication.
3. Compact JSONL.gz compression before archival.
4. Pre-upload object-size and bucket-quota checks (stops safely before quota exhaustion).
5. Server-only Supabase Storage & Manifest writes (never exposes service-role keys).
6. Short-lived signed URL generation with retrieval auditing.
7. Safe normalization of validated records into TalentOps DiscoveryStaging (blocking synthetic emails).
"""

from __future__ import annotations

import csv
import gzip
import hashlib
import io
import json
import logging
import os
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import openpyxl
import requests

from ..config import (
    TALENTOPS_ARCHIVE_MAX_BUCKET_BYTES,
    TALENTOPS_ARCHIVE_MAX_OBJECT_BYTES,
    TALENTOPS_ARCHIVE_MAX_RAW_UPLOAD_BYTES,
    TALENTOPS_ARCHIVE_SIGNED_URL_TTL_SECONDS,
    TALENTOPS_ARCHIVE_SUPABASE_BUCKET,
    TALENTOPS_ARCHIVE_SUPABASE_SERVICE_ROLE_KEY,
    TALENTOPS_ARCHIVE_SUPABASE_URL,
)

logger = logging.getLogger("talentops.archive")

MAX_POPULATED_COLUMNS = 10
BLOCKED_SYNTHETIC_EMAIL_DOMAINS = frozenset(
    {"unknown.com", "noemail.talentops", "noemail.com"}
)
ARCHIVE_READ_ROLES = frozenset({"admin", "superadmin", "manager", "recruiter"})
CAPACITY_CONSUMING_STATUSES = frozenset(
    {"archived", "normalized", "visible_in_site", "orphan_cleanup_required"}
)


def _utcnow_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _normalize_stem(filename: str) -> str:
    """Normalize filename stem so 'leads_original.xlsx' and 'leads_clean.xlsx' map to the same stem."""
    base = os.path.splitext(os.path.basename(filename or ""))[0].lower().strip()
    base = re.sub(r"[\s_-]+(original|clean|cleaned|raw|final|copy|v\d+)$", "", base)
    return re.sub(r"[^a-z0-9]+", "_", base).strip("_")


def _is_synthetic_email(email: Optional[str]) -> bool:
    if not email or not isinstance(email, str):
        return False
    cleaned = email.strip().lower()
    if "@" not in cleaned:
        return False
    domain = cleaned.split("@", 1)[1]
    return domain in BLOCKED_SYNTHETIC_EMAIL_DOMAINS


def _sanitize_row_dict(row: Dict[str, Any]) -> Tuple[Dict[str, Any], int]:
    """Strip synthetic emails from a normalized row dictionary.

    Returns (sanitized_row, blocked_email_count).
    """
    blocked = 0
    cleaned: Dict[str, Any] = {}
    for key, val in row.items():
        key_lower = str(key).lower()
        if "email" in key_lower and isinstance(val, str) and _is_synthetic_email(val):
            cleaned[key] = None
            blocked += 1
        else:
            cleaned[key] = val
    return cleaned, blocked


@dataclass
class SheetInspectionResult:
    sheet_name: str
    accepted: bool
    total_rows: int
    total_columns: int
    column_headers: List[str]
    rejection_reason: Optional[str] = None
    duplicate_of_manifest_id: Optional[int] = None
    compressed_bytes: bytes = b""
    content_sha256: str = ""
    blocked_synthetic_emails: int = 0
    records: List[Dict[str, Any]] = field(default_factory=list)


class ArchiveConfigurationError(RuntimeError):
    """Raised when server-only archive Supabase credentials are missing."""


class ArchiveQuotaError(RuntimeError):
    """Raised when an upload would exceed configured object or bucket limits."""


class DuplicateManifestError(RuntimeError):
    """Raised when a database unique constraint rejects a duplicate active manifest."""


class RawUploadTooLargeError(ValueError):
    """Raised when an incoming raw upload exceeds the configured raw-file byte limit."""


async def read_upload_with_limit(
    upload_file: Any,
    max_bytes: int,
    chunk_size: int = 1024 * 1024,
) -> bytes:
    """Read an UploadFile in bounded chunks and abort before loading oversized payloads."""
    chunks: List[bytes] = []
    total_read = 0
    step = max(1024, min(chunk_size, max_bytes + 1)) if max_bytes >= 0 else chunk_size
    while True:
        chunk = await upload_file.read(step)
        if not chunk:
            break
        total_read += len(chunk)
        if total_read > max_bytes:
            raise RawUploadTooLargeError(
                f"Raw source file exceeds maximum allowed size ({max_bytes} bytes)."
            )
        chunks.append(chunk)
    return b"".join(chunks)


class SupabaseArchiveClient:
    """Server-only HTTP client for the separate TalentOps Archive Supabase project."""

    def __init__(
        self,
        supabase_url: Optional[str] = None,
        service_role_key: Optional[str] = None,
        bucket: Optional[str] = None,
        max_raw_upload_bytes: Optional[int] = None,
        max_object_bytes: Optional[int] = None,
        max_bucket_bytes: Optional[int] = None,
        signed_url_ttl: Optional[int] = None,
    ):
        self.supabase_url = (supabase_url if supabase_url is not None else TALENTOPS_ARCHIVE_SUPABASE_URL).rstrip("/")
        self.service_role_key = service_role_key if service_role_key is not None else TALENTOPS_ARCHIVE_SUPABASE_SERVICE_ROLE_KEY
        self.bucket = bucket if bucket is not None else TALENTOPS_ARCHIVE_SUPABASE_BUCKET
        self.max_raw_upload_bytes = (
            max_raw_upload_bytes if max_raw_upload_bytes is not None else TALENTOPS_ARCHIVE_MAX_RAW_UPLOAD_BYTES
        )
        self.max_object_bytes = max_object_bytes if max_object_bytes is not None else TALENTOPS_ARCHIVE_MAX_OBJECT_BYTES
        self.max_bucket_bytes = max_bucket_bytes if max_bucket_bytes is not None else TALENTOPS_ARCHIVE_MAX_BUCKET_BYTES
        self.signed_url_ttl = signed_url_ttl if signed_url_ttl is not None else TALENTOPS_ARCHIVE_SIGNED_URL_TTL_SECONDS

    def is_configured(self) -> bool:
        return bool(self.supabase_url and self.service_role_key and self.bucket)

    def _require_configured(self) -> None:
        if not self.is_configured():
            raise ArchiveConfigurationError(
                "TalentOps Archive Supabase credentials are not configured on the backend."
            )

    def _headers(self, extra: Optional[Dict[str, str]] = None) -> Dict[str, str]:
        self._require_configured()
        h = {
            "apikey": self.service_role_key,
            "Authorization": f"Bearer {self.service_role_key}",
        }
        if extra:
            h.update(extra)
        return h

    def get_bucket_usage_bytes(self) -> int:
        """Compute exact archived byte usage via server-only SQL RPC, with full pagination fallback."""
        if self.is_configured():
            try:
                resp = requests.post(
                    f"{self.supabase_url}/rest/v1/rpc/get_talentops_archive_usage_bytes",
                    headers=self._headers({"Content-Type": "application/json"}),
                    json={},
                    timeout=15,
                )
                if resp.ok:
                    val = resp.json()
                    if isinstance(val, (int, float)):
                        return int(val)
            except Exception as exc:
                logger.warning("Archive usage RPC fallback to full pagination: %s", exc)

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
        self._require_configured()
        params: Dict[str, str] = {
            "select": "*",
            "order": "created_at.desc",
            "limit": str(max(1, min(int(limit), 1000))),
            "offset": str(max(0, int(offset))),
        }
        if status_filter:
            params["ingestion_status"] = f"eq.{status_filter}"
        resp = requests.get(
            f"{self.supabase_url}/rest/v1/archive_import_manifests",
            headers=self._headers(),
            params=params,
            timeout=15,
        )
        if not resp.ok:
            raise RuntimeError(f"Archive manifest list failed (HTTP {resp.status_code})")
        return resp.json()

    def get_manifest(self, manifest_id: int) -> Optional[Dict[str, Any]]:
        self._require_configured()
        resp = requests.get(
            f"{self.supabase_url}/rest/v1/archive_import_manifests",
            headers=self._headers(),
            params={"id": f"eq.{int(manifest_id)}", "select": "*", "limit": "1"},
            timeout=15,
        )
        if not resp.ok:
            raise RuntimeError(f"Archive manifest lookup failed (HTTP {resp.status_code})")
        rows = resp.json()
        return rows[0] if rows else None

    def find_duplicate_manifest(
        self, sha256_hash: str, sheet_name: Optional[str], source_filename: str
    ) -> Optional[Dict[str, Any]]:
        """Detect duplicate SHA-256 hashes or duplicate original/clean sheet versions across ALL manifests."""
        target_stem = _normalize_stem(source_filename)
        target_sheet = (sheet_name or "").strip().lower()

        if self.is_configured():
            try:
                resp = requests.post(
                    f"{self.supabase_url}/rest/v1/rpc/find_archive_duplicate_manifest",
                    headers=self._headers({"Content-Type": "application/json"}),
                    json={
                        "p_sha256_hash": sha256_hash,
                        "p_normalized_source_stem": target_stem,
                        "p_sheet_name": target_sheet,
                    },
                    timeout=15,
                )
                if resp.ok:
                    rows = resp.json()
                    if isinstance(rows, list) and rows:
                        return rows[0]
                    return None
            except Exception as exc:
                logger.warning("Duplicate RPC fallback to full pagination: %s", exc)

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

    def reserve_quota(
        self,
        manifest_id: int,
        sha256_hash: str,
        sheet_name: Optional[str],
        candidate_bytes: int,
    ) -> int:
        """Atomically reserve quota bytes in DB before upload; idempotent for same hash/sheet."""
        self._require_configured()
        if candidate_bytes > self.max_object_bytes:
            raise ArchiveQuotaError(
                f"Compressed object size ({candidate_bytes} bytes) exceeds max limit ({self.max_object_bytes} bytes)."
            )
        resp = requests.post(
            f"{self.supabase_url}/rest/v1/rpc/reserve_archive_quota",
            headers=self._headers({"Content-Type": "application/json"}),
            json={
                "p_manifest_id": int(manifest_id),
                "p_sha256_hash": sha256_hash,
                "p_sheet_name": (sheet_name or "").strip().lower(),
                "p_reserved_bytes": int(candidate_bytes),
                "p_max_bucket_bytes": int(self.max_bucket_bytes),
            },
            timeout=15,
        )
        if not resp.ok:
            raise RuntimeError(f"Quota reservation RPC failed (HTTP {resp.status_code})")
        data = resp.json() or {}
        if not data.get("ok"):
            raise ArchiveQuotaError(data.get("reason") or "Bucket quota limit exceeded.")
        return int(data["reservation_id"])

    def commit_quota_reservation(
        self,
        reservation_id: int,
        manifest_id: int,
        object_path: str,
        archive_bytes: int,
    ) -> Dict[str, Any]:
        """Atomically convert an active quota reservation into committed archived usage."""
        self._require_configured()
        resp = requests.post(
            f"{self.supabase_url}/rest/v1/rpc/commit_archive_quota_reservation",
            headers=self._headers({"Content-Type": "application/json"}),
            json={
                "p_reservation_id": int(reservation_id),
                "p_manifest_id": int(manifest_id),
                "p_object_path": object_path,
                "p_archive_bytes": int(archive_bytes),
            },
            timeout=15,
        )
        if resp.status_code == 409 or "23505" in (resp.text or ""):
            raise DuplicateManifestError("Database unique constraint rejected duplicate active manifest.")
        if not resp.ok:
            raise RuntimeError(f"Commit reservation RPC failed (HTTP {resp.status_code})")
        return self.get_manifest(manifest_id) or {}

    def release_quota_reservation(self, reservation_id: int) -> None:
        """Release an active quota reservation after upload failure."""
        if not self.is_configured():
            return
        try:
            requests.post(
                f"{self.supabase_url}/rest/v1/rpc/release_archive_quota_reservation",
                headers=self._headers({"Content-Type": "application/json"}),
                json={"p_reservation_id": int(reservation_id)},
                timeout=10,
            )
        except Exception as exc:
            logger.warning("Failed to release quota reservation %s: %s", reservation_id, exc)

    def create_manifest(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        self._require_configured()
        resp = requests.post(
            f"{self.supabase_url}/rest/v1/archive_import_manifests",
            headers=self._headers({"Content-Type": "application/json", "Prefer": "return=representation"}),
            json=payload,
            timeout=15,
        )
        if not resp.ok:
            raise RuntimeError(f"Archive manifest insert failed (HTTP {resp.status_code})")
        rows = resp.json()
        return rows[0] if isinstance(rows, list) and rows else rows

    def update_manifest(self, manifest_id: int, patch: Dict[str, Any]) -> Dict[str, Any]:
        self._require_configured()
        resp = requests.patch(
            f"{self.supabase_url}/rest/v1/archive_import_manifests",
            headers=self._headers({"Content-Type": "application/json", "Prefer": "return=representation"}),
            params={"id": f"eq.{int(manifest_id)}"},
            json=patch,
            timeout=15,
        )
        if not resp.ok:
            raise RuntimeError(f"Archive manifest update failed (HTTP {resp.status_code})")
        rows = resp.json()
        return rows[0] if isinstance(rows, list) and rows else rows

    def upload_compressed_object(self, object_path: str, payload_bytes: bytes) -> None:
        self._require_configured()
        if len(payload_bytes) > self.max_object_bytes:
            raise ArchiveQuotaError(
                f"Compressed object size ({len(payload_bytes)} bytes) exceeds max limit ({self.max_object_bytes} bytes)."
            )
        current_usage = self.get_bucket_usage_bytes()
        if current_usage + len(payload_bytes) > self.max_bucket_bytes:
            raise ArchiveQuotaError(
                f"Upload blocked before quota exhaustion (current={current_usage} bytes, "
                f"upload={len(payload_bytes)} bytes, limit={self.max_bucket_bytes} bytes)."
            )
        resp = requests.post(
            f"{self.supabase_url}/storage/v1/object/{self.bucket}/{object_path.lstrip('/')}",
            headers=self._headers({"Content-Type": "application/gzip", "x-upsert": "false"}),
            data=payload_bytes,
            timeout=30,
        )
        if not resp.ok:
            raise RuntimeError(f"Archive storage upload failed (HTTP {resp.status_code})")

    def download_compressed_object(self, object_path: str) -> bytes:
        from .resource_lockdown import ResourceLockdownController
        ResourceLockdownController.assert_resource_access_permitted("Archive Download")
        self._require_configured()
        resp = requests.get(
            f"{self.supabase_url}/storage/v1/object/{self.bucket}/{object_path.lstrip('/')}",
            headers=self._headers(),
            timeout=30,
        )
        if not resp.ok:
            raise RuntimeError(f"Archive object download failed (HTTP {resp.status_code})")
        ResourceLockdownController.record_egress_and_guard(len(resp.content), cached=False, operation_name="Archive Download")
        return resp.content

    def delete_compressed_object(self, object_path: str) -> None:
        """Server-only deletion of an archive object (used for post-upload rollback cleanup)."""
        self._require_configured()
        resp = requests.delete(
            f"{self.supabase_url}/storage/v1/object/{self.bucket}/{object_path.lstrip('/')}",
            headers=self._headers(),
            timeout=20,
        )
        if not resp.ok and resp.status_code != 404:
            raise RuntimeError(f"Archive object deletion failed (HTTP {resp.status_code})")

    def create_signed_download_url(self, object_path: str, expires_in: Optional[int] = None) -> str:
        self._require_configured()
        ttl = max(30, min(int(expires_in or self.signed_url_ttl), 300))
        resp = requests.post(
            f"{self.supabase_url}/storage/v1/object/sign/{self.bucket}/{object_path.lstrip('/')}",
            headers=self._headers({"Content-Type": "application/json"}),
            json={"expiresIn": ttl},
            timeout=15,
        )
        if not resp.ok:
            raise RuntimeError(f"Failed to create signed download URL (HTTP {resp.status_code})")
        data = resp.json()
        signed_path = data.get("signedURL") or data.get("signedUrl") or ""
        if signed_path.startswith("http"):
            return signed_path
        return f"{self.supabase_url}/storage/v1{signed_path}"

    def record_audit_event(self, manifest_id: Optional[int], event_type: str, actor: str, detail: Optional[Dict[str, Any]] = None) -> None:
        if not self.is_configured():
            return
        try:
            requests.post(
                f"{self.supabase_url}/rest/v1/archive_audit_events",
                headers=self._headers({"Content-Type": "application/json"}),
                json={
                    "manifest_id": manifest_id,
                    "event_type": event_type,
                    "actor": actor,
                    "detail": detail or {},
                },
                timeout=10,
            )
        except Exception as exc:
            logger.warning("Archive audit event write failed (non-fatal): %s", exc)


def _compress_records_jsonl_gz(records: List[Dict[str, Any]]) -> bytes:
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode="wb", compresslevel=6) as gz:
        for rec in records:
            line = json.dumps(rec, ensure_ascii=False, default=str) + "\n"
            gz.write(line.encode("utf-8"))
    return buf.getvalue()


def _parse_rows_to_sheet_result(
    sheet_name: str,
    raw_rows: List[List[Any]],
) -> SheetInspectionResult:
    """Validate a single sheet's rows against TalentOps Archive acceptance rules."""
    if not raw_rows:
        return SheetInspectionResult(
            sheet_name=sheet_name,
            accepted=False,
            total_rows=0,
            total_columns=0,
            column_headers=[],
            rejection_reason=f"Sheet '{sheet_name}' is empty.",
        )

    # Determine which column indices actually contain at least one non-empty cell
    max_width = max((len(r) for r in raw_rows), default=0)
    populated_indices = []
    for col_idx in range(max_width):
        if any(col_idx < len(r) and r[col_idx] is not None and str(r[col_idx]).strip() != "" for r in raw_rows):
            populated_indices.append(col_idx)

    populated_col_count = len(populated_indices)
    if populated_col_count == 0:
        return SheetInspectionResult(
            sheet_name=sheet_name,
            accepted=False,
            total_rows=0,
            total_columns=0,
            column_headers=[],
            rejection_reason=f"Sheet '{sheet_name}' contains no populated cells.",
        )

    header_row = raw_rows[0]
    headers = [
        str(header_row[idx]).strip() if idx < len(header_row) and header_row[idx] is not None and str(header_row[idx]).strip() else f"column_{idx + 1}"
        for idx in populated_indices
    ]

    if populated_col_count > MAX_POPULATED_COLUMNS:
        return SheetInspectionResult(
            sheet_name=sheet_name,
            accepted=False,
            total_rows=max(0, len(raw_rows) - 1),
            total_columns=populated_col_count,
            column_headers=headers,
            rejection_reason=(
                f"Sheet '{sheet_name}' has {populated_col_count} populated columns "
                f"(maximum allowed is {MAX_POPULATED_COLUMNS})."
            ),
        )

    data_rows = raw_rows[1:]
    records: List[Dict[str, Any]] = []
    blocked_synthetic = 0
    for row in data_rows:
        # Skip completely blank rows
        values = [row[idx] if idx < len(row) else None for idx in populated_indices]
        if all(v is None or str(v).strip() == "" for v in values):
            continue
        raw_dict = {headers[i]: values[i] for i in range(len(headers))}
        sanitized, blocked_cnt = _sanitize_row_dict(raw_dict)
        blocked_synthetic += blocked_cnt
        records.append(sanitized)

    if not records:
        return SheetInspectionResult(
            sheet_name=sheet_name,
            accepted=False,
            total_rows=0,
            total_columns=populated_col_count,
            column_headers=headers,
            rejection_reason=f"Sheet '{sheet_name}' has headers but zero data rows.",
        )

    compressed = _compress_records_jsonl_gz(records)
    content_hash = hashlib.sha256(compressed).hexdigest()
    return SheetInspectionResult(
        sheet_name=sheet_name,
        accepted=True,
        total_rows=len(records),
        total_columns=populated_col_count,
        column_headers=headers,
        compressed_bytes=compressed,
        content_sha256=content_hash,
        blocked_synthetic_emails=blocked_synthetic,
        records=records,
    )


def inspect_archive_bytes(filename: str, raw_bytes: bytes) -> Tuple[str, str, List[SheetInspectionResult]]:
    """Inspect every sheet of an Excel workbook or tabular file.

    Returns (sha256_hash, original_format, list_of_sheet_results).
    Raises ValueError for empty or malformed files.
    """
    if not raw_bytes:
        raise ValueError("File is empty (0 bytes).")

    sha256_hash = hashlib.sha256(raw_bytes).hexdigest()
    ext = os.path.splitext(filename or "")[1].lower().lstrip(".")

    if ext in ("xlsx", "xlsm"):
        try:
            wb = openpyxl.load_workbook(io.BytesIO(raw_bytes), read_only=True, data_only=True)
        except Exception as exc:
            raise ValueError(f"Malformed Excel workbook: {exc}") from exc
        try:
            if not wb.sheetnames:
                raise ValueError("Workbook contains no sheets.")
            results: List[SheetInspectionResult] = []
            for sheet_name in wb.sheetnames:
                ws = wb[sheet_name]
                raw_rows = [list(row) for row in ws.iter_rows(values_only=True)]
                results.append(_parse_rows_to_sheet_result(sheet_name, raw_rows))
            return sha256_hash, ext, results
        finally:
            wb.close()

    if ext in ("csv", "tsv"):
        delimiter = "\t" if ext == "tsv" else ","
        try:
            text = raw_bytes.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise ValueError(f"Malformed {ext.upper()} encoding: {exc}") from exc
        reader = csv.reader(io.StringIO(text), delimiter=delimiter)
        raw_rows = [row for row in reader]
        return sha256_hash, ext, [_parse_rows_to_sheet_result("default", raw_rows)]

    raise ValueError(f"Unsupported source format '.{ext}'. Only .xlsx, .xlsm, .csv, and .tsv are accepted.")


def prepare_and_archive_file(
    client: SupabaseArchiveClient,
    filename: str,
    source_path_or_label: str,
    raw_bytes: bytes,
    imported_by: str,
    record_type: str = "recruiter",
) -> List[Dict[str, Any]]:
    """Validate every sheet, enforce deduplication and atomic quota reservations, compress to JSONL.gz, and archive."""
    from .resource_lockdown import ResourceLockdownController
    ResourceLockdownController.assert_resource_access_permitted("Archive Upload Preparation")
    safe_name = os.path.basename(filename or "upload.xlsx")
    normalized_stem = _normalize_stem(safe_name)
    file_size = len(raw_bytes or b"")

    try:
        sha256_hash, original_format, sheet_results = inspect_archive_bytes(safe_name, raw_bytes)
    except ValueError as exc:
        manifest = client.create_manifest(
            {
                "source_filename": safe_name,
                "normalized_source_stem": normalized_stem,
                "source_path_or_label": source_path_or_label or safe_name,
                "sha256_hash": hashlib.sha256(raw_bytes or b"").hexdigest(),
                "source_file_size_bytes": file_size,
                "original_format": os.path.splitext(safe_name)[1].lower().lstrip(".") or "unknown",
                "normalized_format": "jsonl.gz",
                "imported_by": imported_by,
                "total_rows": 0,
                "total_columns": 0,
                "column_headers": [],
                "record_type": record_type,
                "ingestion_status": "rejected",
                "rejection_reason": str(exc),
                "is_visible_in_site": False,
                "staged_record_count": 0,
                "archive_bytes": 0,
            }
        )
        client.record_audit_event(manifest.get("id"), "rejected", imported_by, {"reason": str(exc)})
        return [manifest]

    created_manifests: List[Dict[str, Any]] = []
    for sheet in sheet_results:
        dup = client.find_duplicate_manifest(sha256_hash, sheet.sheet_name, safe_name)
        if dup:
            if dup.get("ingestion_status") == "orphan_cleanup_required":
                reason = (
                    f"Retry blocked: unresolved orphan cleanup required for manifest #{dup.get('id')} "
                    f"({dup.get('source_filename')} / {dup.get('sheet_name')}). Reconcile the orphan first."
                )
            else:
                reason = (
                    f"Duplicate source file/sheet detected (matches manifest #{dup.get('id')}: "
                    f"{dup.get('source_filename')} / {dup.get('sheet_name')})."
                )
            manifest = client.create_manifest(
                {
                    "source_filename": safe_name,
                    "normalized_source_stem": normalized_stem,
                    "source_path_or_label": source_path_or_label or safe_name,
                    "sha256_hash": sha256_hash,
                    "source_file_size_bytes": file_size,
                    "original_format": original_format,
                    "normalized_format": "jsonl.gz",
                    "imported_by": imported_by,
                    "total_rows": sheet.total_rows,
                    "total_columns": sheet.total_columns,
                    "sheet_name": sheet.sheet_name,
                    "column_headers": sheet.column_headers,
                    "record_type": record_type,
                    "ingestion_status": "rejected",
                    "rejection_reason": reason,
                    "duplicate_of_manifest_id": dup.get("id"),
                    "is_visible_in_site": False,
                    "staged_record_count": 0,
                    "archive_bytes": 0,
                }
            )
            client.record_audit_event(manifest.get("id"), "rejected", imported_by, {"reason": reason})
            created_manifests.append(manifest)
            continue

        if not sheet.accepted:
            manifest = client.create_manifest(
                {
                    "source_filename": safe_name,
                    "normalized_source_stem": normalized_stem,
                    "source_path_or_label": source_path_or_label or safe_name,
                    "sha256_hash": sha256_hash,
                    "source_file_size_bytes": file_size,
                    "original_format": original_format,
                    "normalized_format": "jsonl.gz",
                    "imported_by": imported_by,
                    "total_rows": sheet.total_rows,
                    "total_columns": sheet.total_columns,
                    "sheet_name": sheet.sheet_name,
                    "column_headers": sheet.column_headers,
                    "record_type": record_type,
                    "ingestion_status": "rejected",
                    "rejection_reason": sheet.rejection_reason,
                    "is_visible_in_site": False,
                    "staged_record_count": 0,
                    "archive_bytes": 0,
                }
            )
            client.record_audit_event(manifest.get("id"), "rejected", imported_by, {"reason": sheet.rejection_reason})
            created_manifests.append(manifest)
            continue

        # Create manifest in 'validated' state first so we have a unique manifest ID for the object path.
        safe_sheet_slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", sheet.sheet_name or "default").strip("_") or "default"

        manifest = client.create_manifest(
            {
                "source_filename": safe_name,
                "normalized_source_stem": normalized_stem,
                "source_path_or_label": source_path_or_label or safe_name,
                "sha256_hash": sha256_hash,
                "source_file_size_bytes": file_size,
                "original_format": original_format,
                "normalized_format": "jsonl.gz",
                "storage_object_path": None,
                "imported_by": imported_by,
                "total_rows": sheet.total_rows,
                "total_columns": sheet.total_columns,
                "sheet_name": sheet.sheet_name,
                "column_headers": sheet.column_headers,
                "record_type": record_type,
                "ingestion_status": "validated",
                "is_visible_in_site": False,
                "staged_record_count": 0,
                "archive_bytes": 0,
            }
        )
        object_path = f"archives/{sha256_hash[:16]}/{manifest['id']}/{safe_sheet_slug}.jsonl.gz"

        reservation_id: Optional[int] = None
        uploaded = False

        def _handle_post_upload_failure(failure_status: str, failure_reason: str, audit_event: str) -> Dict[str, Any]:
            if reservation_id is not None:
                client.release_quota_reservation(reservation_id)
            if not uploaded:
                updated = client.update_manifest(
                    manifest["id"],
                    {
                        "ingestion_status": failure_status,
                        "rejection_reason": failure_reason,
                        "storage_object_path": None,
                        "archive_bytes": 0,
                    },
                )
                client.record_audit_event(manifest["id"], audit_event, imported_by, {"reason": failure_reason})
                return updated

            try:
                client.delete_compressed_object(object_path)
                client.record_audit_event(
                    manifest["id"],
                    "orphan_cleaned",
                    imported_by,
                    {"object_path": object_path, "reason": failure_reason},
                )
                updated = client.update_manifest(
                    manifest["id"],
                    {
                        "ingestion_status": failure_status,
                        "rejection_reason": failure_reason,
                        "storage_object_path": None,
                        "archive_bytes": 0,
                    },
                )
                client.record_audit_event(manifest["id"], audit_event, imported_by, {"reason": failure_reason})
                return updated
            except Exception as cleanup_exc:
                orphan_reason = f"{failure_reason} | Orphan cleanup failed: {cleanup_exc}"
                client.record_audit_event(
                    manifest["id"],
                    "orphan_cleanup_failed",
                    imported_by,
                    {"object_path": object_path, "cleanup_error": str(cleanup_exc), "reason": failure_reason},
                )
                return client.update_manifest(
                    manifest["id"],
                    {
                        "ingestion_status": "orphan_cleanup_required",
                        "rejection_reason": orphan_reason,
                        "storage_object_path": object_path,
                        "archive_bytes": len(sheet.compressed_bytes),
                    },
                )

        try:
            reservation_id = client.reserve_quota(
                manifest_id=manifest["id"],
                sha256_hash=sha256_hash,
                sheet_name=sheet.sheet_name,
                candidate_bytes=len(sheet.compressed_bytes),
            )
            client.upload_compressed_object(object_path, sheet.compressed_bytes)
            uploaded = True
            manifest = client.commit_quota_reservation(
                reservation_id=reservation_id,
                manifest_id=manifest["id"],
                object_path=object_path,
                archive_bytes=len(sheet.compressed_bytes),
            )
            client.record_audit_event(
                manifest["id"],
                "archived",
                imported_by,
                {
                    "object_path": object_path,
                    "archive_bytes": len(sheet.compressed_bytes),
                    "blocked_synthetic_emails": sheet.blocked_synthetic_emails,
                },
            )
        except DuplicateManifestError as exc:
            manifest = _handle_post_upload_failure("rejected", str(exc), "rejected")
        except ArchiveQuotaError as exc:
            manifest = _handle_post_upload_failure("failed", str(exc), "quota_blocked")
        except Exception as exc:
            manifest = _handle_post_upload_failure("failed", f"Archive upload failed: {exc}", "upload_failed")

        created_manifests.append(manifest)

    return created_manifests


def normalize_manifest_to_staging(
    client: SupabaseArchiveClient,
    manifest_id: int,
    db_session: Any,
    owner_user_id: int,
    actor: str,
) -> Dict[str, Any]:
    """Read validated JSONL.gz from archive storage and stage clean records into DiscoveryStaging."""
    from ..models.staging_models import DiscoveryStaging

    manifest = client.get_manifest(manifest_id)
    if not manifest:
        raise ValueError(f"Manifest #{manifest_id} not found.")
    if manifest.get("ingestion_status") not in ("archived", "normalized"):
        raise ValueError(
            f"Manifest #{manifest_id} is in status '{manifest.get('ingestion_status')}' and cannot be normalized."
        )
    object_path = manifest.get("storage_object_path")
    if not object_path:
        raise ValueError(f"Manifest #{manifest_id} has no archived storage object path.")

    gz_bytes = client.download_compressed_object(object_path)
    raw_jsonl = gzip.decompress(gz_bytes).decode("utf-8")

    batch_id = f"archive_{manifest_id}_{manifest.get('sha256_hash', '')[:8]}"
    staged_count = 0
    skipped_synthetic = 0

    for idx, line in enumerate(raw_jsonl.splitlines()):
        if not line.strip():
            continue
        row = json.loads(line)
        lower_map = {str(k).lower().strip(): v for k, v in row.items()}

        email_val = (
            lower_map.get("email")
            or lower_map.get("email_address")
            or lower_map.get("work_email")
        )
        if email_val and _is_synthetic_email(str(email_val)):
            skipped_synthetic += 1
            email_val = None

        name_val = lower_map.get("name") or lower_map.get("recruiter_name") or lower_map.get("full_name")
        company_val = lower_map.get("company") or lower_map.get("company_name") or lower_map.get("organization")
        title_val = lower_map.get("title") or lower_map.get("job_title") or lower_map.get("role")
        phone_val = lower_map.get("phone") or lower_map.get("phone_number")
        linkedin_val = lower_map.get("linkedin") or lower_map.get("linkedin_url")
        location_val = lower_map.get("location") or lower_map.get("city")

        if not any([name_val, company_val, email_val, linkedin_val]):
            continue

        staging_row = DiscoveryStaging(
            batch_id=batch_id,
            discovery_id=f"{batch_id}_{idx}",
            device_id="talentops_archive",
            owner_user_id=owner_user_id,
            raw_name=str(name_val)[:200] if name_val else None,
            raw_title=str(title_val)[:200] if title_val else None,
            raw_company=str(company_val)[:255] if company_val else None,
            raw_email=str(email_val)[:200] if email_val else None,
            raw_phone=str(phone_val)[:50] if phone_val else None,
            raw_linkedin=str(linkedin_val)[:300] if linkedin_val else None,
            raw_location=str(location_val)[:255] if location_val else None,
            source_url=f"archive://{object_path}",
            source_page_title=f"{manifest.get('source_filename')} ({manifest.get('sheet_name')})",
            extraction_source="talentops_archive",
            entity_type="PERSON" if name_val or email_val else "COMPANY",
            processing_status="pending",
        )
        db_session.add(staging_row)
        staged_count += 1

    db_session.commit()

    updated = client.update_manifest(
        manifest_id,
        {
            "ingestion_status": "visible_in_site" if staged_count > 0 else "normalized",
            "is_visible_in_site": staged_count > 0,
            "staged_record_count": staged_count,
        },
    )
    client.record_audit_event(
        manifest_id,
        "normalized",
        actor,
        {"staged_record_count": staged_count, "skipped_synthetic_emails": skipped_synthetic},
    )
    return updated


def list_orphan_manifests(client: SupabaseArchiveClient, limit: int = 200) -> List[Dict[str, Any]]:
    """List archive manifests stuck in orphan_cleanup_required state."""
    return client.list_manifests(status_filter="orphan_cleanup_required", limit=limit)


def reconcile_orphan_manifest(
    client: SupabaseArchiveClient,
    manifest_id: int,
    actor: str,
    terminal_status: str = "failed",
) -> Dict[str, Any]:
    """Retry deleting a stranded archive object and free quota only once deletion succeeds."""
    if terminal_status not in ("failed", "rejected"):
        raise ValueError("terminal_status must be 'failed' or 'rejected'")
    manifest = client.get_manifest(manifest_id)
    if not manifest:
        raise ValueError(f"Manifest #{manifest_id} not found.")
    if manifest.get("ingestion_status") != "orphan_cleanup_required":
        raise ValueError(
            f"Manifest #{manifest_id} is in status '{manifest.get('ingestion_status')}', not 'orphan_cleanup_required'."
        )
    object_path = manifest.get("storage_object_path")
    if not object_path:
        raise ValueError(f"Manifest #{manifest_id} has no storage_object_path to reconcile.")

    try:
        client.delete_compressed_object(object_path)
    except Exception as exc:
        client.record_audit_event(
            manifest_id,
            "orphan_cleanup_failed",
            actor,
            {"object_path": object_path, "cleanup_error": str(exc)},
        )
        return manifest

    client.record_audit_event(
        manifest_id,
        "orphan_cleaned",
        actor,
        {"object_path": object_path, "reconciled": True},
    )
    return client.update_manifest(
        manifest_id,
        {
            "ingestion_status": terminal_status,
            "storage_object_path": None,
            "archive_bytes": 0,
        },
    )
