"""TalentOps Archive API Routes.

Authorized backend-only endpoints for:
1. Archive upload preparation & multi-sheet validation
2. Archive manifest listing
3. Per-file ingestion status
4. Short-lived signed retrieval/download URLs
5. Safe normalization from archived JSONL.gz into TalentOps DiscoveryStaging
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy.orm import Session

from ..database import get_db
from ..models.auth_models import User
from ..services.archive_service import (
    ARCHIVE_READ_ROLES,
    ArchiveConfigurationError,
    RawUploadTooLargeError,
    SupabaseArchiveClient,
    list_orphan_manifests,
    normalize_manifest_to_staging,
    prepare_and_archive_file,
    read_upload_with_limit,
    reconcile_orphan_manifest,
)
from ..services.auth_service import get_current_user_from_request

router = APIRouter()


def get_archive_client() -> SupabaseArchiveClient:
    return SupabaseArchiveClient()


def _require_archive_role(user: User, write: bool = False) -> str:
    role = str(getattr(user, "role", "") or "").lower().strip()
    allowed = {"admin", "superadmin", "manager"} if write else ARCHIVE_READ_ROLES
    if role not in allowed:
        raise HTTPException(
            status_code=403,
            detail="Insufficient role permissions for TalentOps Archive.",
        )
    return role


@router.get("/archive/status")
def archive_health_status(
    current_user: User = Depends(get_current_user_from_request),
    client: SupabaseArchiveClient = Depends(get_archive_client),
):
    _require_archive_role(current_user, write=False)
    configured = client.is_configured()
    usage_bytes = 0
    if configured:
        try:
            usage_bytes = client.get_bucket_usage_bytes()
        except Exception:
            usage_bytes = 0
    return {
        "configured": configured,
        "bucket": client.bucket,
        "max_raw_upload_bytes": client.max_raw_upload_bytes,
        "max_object_bytes": client.max_object_bytes,
        "max_bucket_bytes": client.max_bucket_bytes,
        "current_usage_bytes": usage_bytes,
        "signed_url_ttl_seconds": client.signed_url_ttl,
    }


@router.post("/archive/prepare-validate")
async def prepare_and_validate_archive(
    file: UploadFile = File(...),
    source_path_or_label: str = Form(""),
    record_type: str = Form("recruiter"),
    current_user: User = Depends(get_current_user_from_request),
    client: SupabaseArchiveClient = Depends(get_archive_client),
):
    """Validate every sheet, enforce <=10 populated columns, compress to JSONL.gz, and archive."""
    _require_archive_role(current_user, write=True)
    try:
        raw_bytes = await read_upload_with_limit(file, client.max_raw_upload_bytes)
    except RawUploadTooLargeError as exc:
        raise HTTPException(status_code=413, detail=str(exc))
    try:
        manifests = prepare_and_archive_file(
            client=client,
            filename=file.filename or "upload.xlsx",
            source_path_or_label=source_path_or_label or (file.filename or "upload.xlsx"),
            raw_bytes=raw_bytes,
            imported_by=current_user.email or f"user:{current_user.id}",
            record_type=record_type,
        )
        return {"items": manifests, "count": len(manifests)}
    except ArchiveConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Archive preparation failed: {exc}")


@router.get("/archive/manifests")
def list_archive_manifests(
    status: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    current_user: User = Depends(get_current_user_from_request),
    client: SupabaseArchiveClient = Depends(get_archive_client),
):
    _require_archive_role(current_user, write=False)
    if not client.is_configured():
        return {
            "configured": False,
            "items": [],
            "bucket": client.bucket,
            "current_usage_bytes": 0,
            "max_bucket_bytes": client.max_bucket_bytes,
        }
    try:
        items = client.list_manifests(status_filter=status, limit=limit)
        usage = client.get_bucket_usage_bytes()
        return {
            "configured": True,
            "items": items,
            "bucket": client.bucket,
            "current_usage_bytes": usage,
            "max_bucket_bytes": client.max_bucket_bytes,
        }
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to query archive manifests: {exc}")


@router.get("/archive/manifests/{manifest_id}")
def get_archive_manifest_status(
    manifest_id: int,
    current_user: User = Depends(get_current_user_from_request),
    client: SupabaseArchiveClient = Depends(get_archive_client),
):
    _require_archive_role(current_user, write=False)
    try:
        manifest = client.get_manifest(manifest_id)
    except ArchiveConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    if not manifest:
        raise HTTPException(status_code=404, detail="Archive manifest not found")
    return manifest


@router.post("/archive/manifests/{manifest_id}/signed-url")
def create_archive_signed_url(
    manifest_id: int,
    current_user: User = Depends(get_current_user_from_request),
    client: SupabaseArchiveClient = Depends(get_archive_client),
):
    """Generate a short-lived signed download URL and audit retrieval."""
    _require_archive_role(current_user, write=False)
    try:
        manifest = client.get_manifest(manifest_id)
    except ArchiveConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    if not manifest:
        raise HTTPException(status_code=404, detail="Archive manifest not found")
    object_path = manifest.get("storage_object_path")
    if not object_path or manifest.get("ingestion_status") not in ("archived", "normalized", "visible_in_site"):
        raise HTTPException(status_code=400, detail="Manifest does not have an archived object available for retrieval.")

    signed_url = client.create_signed_download_url(object_path)
    actor = current_user.email or f"user:{current_user.id}"
    next_count = int(manifest.get("retrieval_count") or 0) + 1
    client.update_manifest(
        manifest_id,
        {
            "retrieval_count": next_count,
            "last_retrieved_at": datetime.now(timezone.utc).isoformat(),
        },
    )
    client.record_audit_event(
        manifest_id,
        "signed_url_issued",
        actor,
        {"expires_in_seconds": client.signed_url_ttl, "retrieval_count": next_count},
    )
    return {
        "manifest_id": manifest_id,
        "signed_url": signed_url,
        "expires_in_seconds": client.signed_url_ttl,
        "retrieval_count": next_count,
    }


@router.post("/archive/manifests/{manifest_id}/normalize")
def normalize_archive_manifest(
    manifest_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_from_request),
    client: SupabaseArchiveClient = Depends(get_archive_client),
):
    """Safely normalize validated records from an archived JSONL.gz into TalentOps DiscoveryStaging."""
    _require_archive_role(current_user, write=True)
    actor = current_user.email or f"user:{current_user.id}"
    try:
        updated = normalize_manifest_to_staging(
            client=client,
            manifest_id=manifest_id,
            db_session=db,
            owner_user_id=current_user.id,
            actor=actor,
        )
        return updated
    except ArchiveConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Normalization failed: {exc}")


@router.get("/archive/orphans")
def list_archive_orphans(
    limit: int = Query(default=200, ge=1, le=500),
    current_user: User = Depends(get_current_user_from_request),
    client: SupabaseArchiveClient = Depends(get_archive_client),
):
    """List archive manifests in orphan_cleanup_required state (admin/manager only)."""
    _require_archive_role(current_user, write=True)
    if not client.is_configured():
        return {"configured": False, "items": []}
    try:
        items = list_orphan_manifests(client, limit=limit)
        return {"configured": True, "items": items, "count": len(items)}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to list orphan manifests: {exc}")


@router.post("/archive/orphans/{manifest_id}/reconcile")
def reconcile_archive_orphan(
    manifest_id: int,
    terminal_status: str = Query(default="failed"),
    current_user: User = Depends(get_current_user_from_request),
    client: SupabaseArchiveClient = Depends(get_archive_client),
):
    """Retry deletion of a stranded archive object and release quota once removed."""
    _require_archive_role(current_user, write=True)
    actor = current_user.email or f"user:{current_user.id}"
    try:
        return reconcile_orphan_manifest(
            client=client,
            manifest_id=manifest_id,
            actor=actor,
            terminal_status=terminal_status,
        )
    except ArchiveConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Orphan reconciliation failed: {exc}")
