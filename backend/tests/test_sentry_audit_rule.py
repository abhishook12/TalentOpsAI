"""
backend/tests/test_sentry_audit_rule.py
=======================================
Unit tests for the 5-working-day 09:30 AM IST Sentry audit rule (Rule 7)
"""

from datetime import datetime, timezone, timedelta
from backend.app.services.sentry_audit_scheduler import (
    get_current_ist_datetime,
    is_working_day,
    add_working_days,
    count_working_days_between,
    is_audit_due,
    record_audit_success,
    load_schedule_state,
    IST_OFFSET,
    CADENCE_WORKING_DAYS
)


class TestSentryAuditRuleCadence:
    """Verifies the exact 5-working-days at 09:30 IST scheduling logic."""

    def test_ist_offset(self):
        # UTC 04:00 corresponds exactly to 09:30 IST
        utc_time = datetime(2026, 11, 18, 4, 0, 0, tzinfo=timezone.utc)
        ist_time = get_current_ist_datetime(utc_time)
        assert ist_time.hour == 9
        assert ist_time.minute == 30
        assert ist_time.date() == utc_time.date()

    def test_working_days_detection(self):
        # 2026-11-18 is Wednesday (weekday 2) -> working day
        wednesday = datetime(2026, 11, 18, 9, 30, 0)
        assert is_working_day(wednesday) is True

        # 2026-11-21 is Saturday (weekday 5) -> weekend
        saturday = datetime(2026, 11, 21, 9, 30, 0)
        assert is_working_day(saturday) is False

        # 2026-11-22 is Sunday (weekday 6) -> weekend
        sunday = datetime(2026, 11, 22, 9, 30, 0)
        assert is_working_day(sunday) is False

    def test_add_working_days_skips_weekends(self):
        # Starting Wednesday 2026-11-18:
        # Day 1: Thursday 11-19
        # Day 2: Friday 11-20
        # Skip Saturday 11-21, Sunday 11-22
        # Day 3: Monday 11-23
        # Day 4: Tuesday 11-24
        # Day 5: Wednesday 11-25
        wednesday = datetime(2026, 11, 18, 9, 30, 0)
        target = add_working_days(wednesday, 5)
        assert target.strftime("%Y-%m-%d") == "2026-11-25"
        assert is_working_day(target) is True

    def test_count_working_days_between(self):
        start = datetime(2026, 11, 18)  # Wednesday
        end_friday = datetime(2026, 11, 20)  # Friday (2 working days: Thu, Fri)
        assert count_working_days_between(start, end_friday) == 2

        end_next_wed = datetime(2026, 11, 25)  # Next Wednesday (5 working days: Thu, Fri, Mon, Tue, Wed)
        assert count_working_days_between(start, end_next_wed) == 5

    def test_audit_due_check_timing(self):
        # Before 09:30 IST on a working day -> Not due
        early_utc = datetime(2026, 11, 18, 3, 0, 0, tzinfo=timezone.utc)  # 08:30 IST
        # After 09:30 IST on a working day -> Check working days
        past_utc = datetime(2026, 11, 18, 4, 30, 0, tzinfo=timezone.utc)  # 10:00 IST

        # Before target time is never due
        assert is_audit_due(early_utc) is False

    def test_record_audit_success_and_next_schedule(self):
        now_utc = datetime(2026, 11, 18, 4, 0, 0, tzinfo=timezone.utc)  # 09:30 IST on Wednesday
        state = record_audit_success({"test_check": True}, now_utc=now_utc)
        
        assert state["last_audit_date_ist"] == "2026-11-18"
        assert state["next_due_date_ist"] == "2026-11-25"
        assert state["target_time_ist"] == "09:30:00"
        assert state["last_verdict"] == "VERIFIED_3X"

        # Verify state file persisted and readable
        loaded = load_schedule_state()
        assert loaded["last_audit_date_ist"] == "2026-11-18"
        assert loaded["next_due_date_ist"] == "2026-11-25"
