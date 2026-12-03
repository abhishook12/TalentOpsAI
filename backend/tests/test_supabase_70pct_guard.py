import pytest

from app.config import (
    SUPABASE_DB_HARD_STOP_BYTES,
    SUPABASE_EGRESS_HARD_STOP_BYTES,
    SUPABASE_STORAGE_HARD_STOP_BYTES,
    TALENTOPS_ARCHIVE_MAX_BUCKET_BYTES,
)
from app.services import resource_lockdown as rl_mod
from app.services.resource_lockdown import ResourceLockdownController


@pytest.fixture(autouse=True)
def isolated_lockdown_state(tmp_path, monkeypatch):
    state_file = tmp_path / "lockdown_state.json"
    monkeypatch.setattr(rl_mod, "LOCKDOWN_STATE_FILE", str(state_file))
    yield


def test_archive_bucket_default_respects_70_percent_cap():
    assert TALENTOPS_ARCHIVE_MAX_BUCKET_BYTES == 700 * 1024 * 1024
    assert SUPABASE_DB_HARD_STOP_BYTES == int(0.70 * 500 * 1024 * 1024)
    assert SUPABASE_EGRESS_HARD_STOP_BYTES == int(0.70 * 5 * 1024 * 1024 * 1024)
    assert SUPABASE_STORAGE_HARD_STOP_BYTES == int(0.70 * 1 * 1024 * 1024 * 1024)


def test_db_size_at_or_above_70_percent_triggers_hard_stop():
    # Below 70% passes
    res = ResourceLockdownController.check_supabase_70pct_guard(db_bytes=SUPABASE_DB_HARD_STOP_BYTES - 1)
    assert res["ok"] is True

    # At 70% triggers immediate lockdown and blocks further operations
    with pytest.raises(RuntimeError, match="70% Supabase Hard-Stop Triggered"):
        ResourceLockdownController.check_supabase_70pct_guard(db_bytes=SUPABASE_DB_HARD_STOP_BYTES)

    assert ResourceLockdownController.get_status()["is_locked_down"] is True
    with pytest.raises(RuntimeError, match="RESOURCE LOCKDOWN ACTIVE"):
        ResourceLockdownController.assert_resource_access_permitted("Next Write")


def test_cached_egress_at_or_above_70_percent_triggers_hard_stop():
    ResourceLockdownController.record_egress_and_guard(SUPABASE_EGRESS_HARD_STOP_BYTES - 100, cached=True)
    assert ResourceLockdownController.get_status()["is_locked_down"] is False

    with pytest.raises(RuntimeError, match="Cached Egress"):
        ResourceLockdownController.record_egress_and_guard(100, cached=True)

    assert ResourceLockdownController.get_status()["is_locked_down"] is True
