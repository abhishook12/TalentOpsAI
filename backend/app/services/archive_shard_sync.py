"""Egress-safe delta sync for recruiter archive shards stored in Supabase Storage."""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import urllib.error
import urllib.request
from pathlib import Path
from typing import Dict, List, Optional, Tuple

logger = logging.getLogger("talentops.archive_shard_sync")

_SYNC_LOCK = threading.Lock()
_SYNCED_CACHE_DIRS: set[str] = set()
_SHARD_HASH_RE = re.compile(r"^shards/recruiter/([a-f0-9]{16})/(.+\.jsonl\.gz)$")
_LOCAL_SHARD_RE = re.compile(r"^(\d+)_([a-f0-9]{16})\.jsonl\.gz$")


def _get_archive_config() -> Optional[Tuple[str, str, str]]:
    url = os.getenv("TALENTOPS_ARCHIVE_SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("TALENTOPS_ARCHIVE_SUPABASE_SERVICE_ROLE_KEY", "").strip()
    bucket = os.getenv("TALENTOPS_ARCHIVE_BUCKET", "talentops-archive").strip() or "talentops-archive"
    if not url or not key:
        return None
    return url, key, bucket


def _storage_post_json(url: str, key: str, endpoint: str, payload: dict) -> list:
    req = urllib.request.Request(
        f"{url}{endpoint}",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {key}",
            "apikey": key,
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _list_recruiter_shard_objects(url: str, key: str, bucket: str) -> List[Tuple[str, str, str]]:
    """Return sorted (object_path, hash16, created_at) tuples under shards/recruiter/."""
    results: List[Tuple[str, str, str]] = []
    queue = ["shards/recruiter/"]
    seen_prefixes = set()

    while queue:
        prefix = queue.pop(0)
        if prefix in seen_prefixes:
            continue
        seen_prefixes.add(prefix)
        entries = _storage_post_json(
            url,
            key,
            f"/storage/v1/object/list/{bucket}",
            {"prefix": prefix, "limit": 100},
        )
        for entry in entries:
            name = (entry or {}).get("name") or ""
            if not name:
                continue
            full_path = f"{prefix}{name}"
            if entry.get("id") is None:
                queue.append(f"{full_path.rstrip('/')}/")
                continue
            match = _SHARD_HASH_RE.match(full_path)
            if match:
                results.append((full_path, match.group(1), str(entry.get("created_at") or "")))

    results.sort(key=lambda item: ("live_migration" not in item[0], item[2], item[0]))
    return results


def sync_recruiter_shards_from_storage(cache_dir: Path, force: bool = False) -> int:
    """Download only missing recruiter .jsonl.gz shards into cache_dir.

    Returns the number of newly downloaded shards.
    """
    resolved_dir = str(cache_dir.resolve())
    with _SYNC_LOCK:
        if not force and resolved_dir in _SYNCED_CACHE_DIRS:
            return 0

        cfg = _get_archive_config()
        if not cfg:
            _SYNCED_CACHE_DIRS.add(resolved_dir)
            return 0

        url, key, bucket = cfg
        cache_dir.mkdir(parents=True, exist_ok=True)

        existing_hashes: Dict[str, Path] = {}
        max_num = 0
        for path in cache_dir.glob("*.jsonl.gz"):
            m = _LOCAL_SHARD_RE.match(path.name)
            if m:
                num = int(m.group(1))
                max_num = max(max_num, num)
                existing_hashes[m.group(2)] = path

        try:
            remote_objects = _list_recruiter_shard_objects(url, key, bucket)
        except Exception as exc:
            logger.warning("Failed to list remote recruiter archive shards: %s", exc)
            return 0

        downloaded = 0
        for object_path, hash16, _created_at in remote_objects:
            if hash16 in existing_hashes:
                continue
            max_num += 1
            dest_path = cache_dir / f"{max_num}_{hash16}.jsonl.gz"
            tmp_path = cache_dir / f".{max_num}_{hash16}.jsonl.gz.tmp"
            req = urllib.request.Request(
                f"{url}/storage/v1/object/{bucket}/{object_path}",
                headers={"Authorization": f"Bearer {key}", "apikey": key},
                method="GET",
            )
            try:
                with urllib.request.urlopen(req, timeout=60) as resp, open(tmp_path, "wb") as out:
                    while True:
                        chunk = resp.read(1024 * 256)
                        if not chunk:
                            break
                        out.write(chunk)
                os.replace(tmp_path, dest_path)
                existing_hashes[hash16] = dest_path
                downloaded += 1
                logger.info("Synced recruiter archive shard %s -> %s", object_path, dest_path.name)
            except Exception as exc:
                logger.warning("Failed to download recruiter archive shard %s: %s", object_path, exc)
                try:
                    if tmp_path.exists():
                        tmp_path.unlink()
                except OSError:
                    pass

        _SYNCED_CACHE_DIRS.add(resolved_dir)
        return downloaded
