import sys, os, json, time
from datetime import datetime

LOCKDOWN_STATE_FILE = os.path.join(os.path.dirname(__file__), "lockdown_state.json")

class ResourceLockdownController:
    """
    Emergency Resource Lockdown & 3-Step Authorization Controller (Rule #9).
    Provides instant kill-switch capabilities to block all heavy database operations,
    AI API requests, and background vision scrapers whenever platform thresholds hit
    or critical situations arise.
    
    Unblocking or starting high-consumption tasks requiring override mandates exactly
    3 distinct verification/authorization steps.
    """
    @staticmethod
    def _load_state():
        if os.path.exists(LOCKDOWN_STATE_FILE):
            try:
                with open(LOCKDOWN_STATE_FILE, 'r', encoding='utf-8') as f:
                    return json.load(f)
            except Exception:
                pass
        return {
            "is_locked_down": False,
            "lockdown_reason": "None",
            "locked_at": None,
            "unlock_confirmation_count": 0,
            "unlock_attempts_log": []
        }

    @staticmethod
    def _save_state(state):
        try:
            with open(LOCKDOWN_STATE_FILE, 'w', encoding='utf-8') as f:
                json.dump(state, f, indent=2)
        except Exception as e:
            print(f"[ResourceLockdown] Error saving lockdown state: {e}")

    @classmethod
    def get_status(cls):
        return cls._load_state()

    @classmethod
    def trigger_lockdown(cls, reason="Manual emergency kill-switch triggered via command center or Rule #8 threshold"):
        """
        Instantly puts the entire system into Emergency Resource Lockdown mode.
        """
        state = cls._load_state()
        state["is_locked_down"] = True
        state["lockdown_reason"] = reason
        state["locked_at"] = datetime.now().isoformat()
        state["unlock_confirmation_count"] = 0
        state["unlock_attempts_log"].append({
            "action": "LOCKDOWN_TRIGGERED",
            "reason": reason,
            "timestamp": state["locked_at"]
        })
        cls._save_state(state)
        print(f"\n🛑 [EMERGENCY LOCKDOWN ACTIVE] All background resource consumption halted! Reason: {reason}\n")
        return state

    @classmethod
    def register_unlock_confirmation(cls, user_signature="USER_AUTHORIZATION"):
        """
        Registers 1 step of the mandatory 3-Step Authorization Protocol (Rule #9).
        Only unlocks the system when unlock_confirmation_count reaches 3.
        """
        state = cls._load_state()
        if not state["is_locked_down"]:
            return {"status": "ALREADY_UNLOCKED", "message": "System is currently operating normally without active lockdown."}

        state["unlock_confirmation_count"] += 1
        current_step = state["unlock_confirmation_count"]
        now_ts = datetime.now().isoformat()
        
        state["unlock_attempts_log"].append({
            "action": f"UNLOCK_STEP_{current_step}_CONFIRMED",
            "signature": user_signature,
            "timestamp": now_ts
        })

        if current_step >= 3:
            state["is_locked_down"] = False
            state["unlock_confirmation_count"] = 0
            state["lockdown_reason"] = "Unlocked via 3-Step Authorization Protocol"
            cls._save_state(state)
            print(f"\n🔓 [SYSTEM UNLOCKED - 3-STEP AUTHORIZATION COMPLETE] All safety checks satisfied. Resources unblocked.\n")
            return {
                "status": "UNLOCKED",
                "step": 3,
                "message": "3-Step Authorization Protocol successfully completed. Emergency Resource Lockdown lifted."
            }
        else:
            cls._save_state(state)
            remaining = 3 - current_step
            msg = f"Confirmation Step {current_step}/3 registered. {remaining} more confirmation(s) required to unlock system."
            print(f"\n⚠️ [LOCKDOWN OVERRIDE PENDING] {msg}\n")
            return {
                "status": "PENDING_AUTHORIZATION",
                "step": current_step,
                "remaining_steps": remaining,
                "message": msg
            }

    @classmethod
    def assert_resource_access_permitted(cls, operation_name="High-Consumption Operation"):
        """
        Raises an explicit error or halts execution if system is locked down.
        """
        state = cls._load_state()
        if state.get("is_locked_down", False):
            raise RuntimeError(f"🛑 [RESOURCE LOCKDOWN ACTIVE] Cannot execute '{operation_name}'. System locked down: {state.get('lockdown_reason')}. 3-step user confirmation required to unblock.")

    @classmethod
    def check_supabase_70pct_guard(
        cls,
        db_bytes: int | None = None,
        cached_egress_bytes: int | None = None,
        egress_bytes: int | None = None,
        storage_bytes: int | None = None,
        operation_name: str = "Supabase Operation",
    ) -> dict:
        """Enforce the permanent 70% Free-Plan hard-stop for Database Size (0.5 GB) and Egress/Cached Egress (5 GB).

        If ANY metric reaches or exceeds 70% of its limit, immediately triggers Emergency Resource Lockdown
        and raises RuntimeError to halt all writes, builds, and egress.
        """
        from ..config import (
            SUPABASE_DB_HARD_STOP_BYTES,
            SUPABASE_EGRESS_HARD_STOP_BYTES,
            SUPABASE_STORAGE_HARD_STOP_BYTES,
        )

        cls.assert_resource_access_permitted(operation_name)

        checks = [
            ("Database Size (0.5 GB cap)", db_bytes, SUPABASE_DB_HARD_STOP_BYTES),
            ("Cached Egress (5 GB cap)", cached_egress_bytes, SUPABASE_EGRESS_HARD_STOP_BYTES),
            ("Egress (5 GB cap)", egress_bytes, SUPABASE_EGRESS_HARD_STOP_BYTES),
            ("Storage Size (1 GB cap)", storage_bytes, SUPABASE_STORAGE_HARD_STOP_BYTES),
        ]
        breaches = []
        for label, actual, limit_70 in checks:
            if actual is not None and int(actual) >= int(limit_70):
                pct = round((int(actual) / (int(limit_70) / 0.70)) * 100, 1)
                breaches.append(f"{label}: {actual} bytes ({pct}% >= 70% hard stop of {limit_70} bytes)")

        if breaches:
            reason = "70% Supabase Hard-Stop Triggered — " + "; ".join(breaches)
            cls.trigger_lockdown(reason=reason)
            raise RuntimeError(f"🛑 [{operation_name} HALTED] {reason}")

        return {
            "ok": True,
            "db_hard_stop_bytes": SUPABASE_DB_HARD_STOP_BYTES,
            "egress_hard_stop_bytes": SUPABASE_EGRESS_HARD_STOP_BYTES,
            "storage_hard_stop_bytes": SUPABASE_STORAGE_HARD_STOP_BYTES,
        }

    @classmethod
    def record_egress_and_guard(cls, delta_bytes: int, cached: bool = False, operation_name: str = "Supabase Egress") -> dict:
        """Track monthly egress/cached-egress bytes persistently and freeze at 70% (3.5 GiB)."""
        month_key = datetime.now().strftime("%Y-%m")
        state = cls._load_state()
        tracker = state.get("monthly_egress_tracker") or {}
        if tracker.get("month") != month_key:
            tracker = {"month": month_key, "egress_bytes": 0, "cached_egress_bytes": 0}

        if cached:
            tracker["cached_egress_bytes"] = int(tracker.get("cached_egress_bytes", 0)) + max(0, int(delta_bytes))
        else:
            tracker["egress_bytes"] = int(tracker.get("egress_bytes", 0)) + max(0, int(delta_bytes))

        state["monthly_egress_tracker"] = tracker
        cls._save_state(state)

        return cls.check_supabase_70pct_guard(
            cached_egress_bytes=tracker["cached_egress_bytes"],
            egress_bytes=tracker["egress_bytes"],
            operation_name=operation_name,
        )

if __name__ == '__main__':
    st = ResourceLockdownController.get_status()
    print("=== EMERGENCY RESOURCE LOCKDOWN CONTROLLER STATUS ===")
    for k, v in st.items():
        print(f"  {k}: {v}")
