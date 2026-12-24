"""Unit tests for strict SMTP reply classification, catch-all handling, and pattern ranking."""

import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.routes import email_verifier as ev


def test_smtp_571_spamhaus_is_blocked_not_rejected():
    raw = (
        "5.7.1 Service unavailable, Client host [152.52.216.86] blocked using Spamhaus. "
        "To request removal from this list see https://www.spamhaus.org/query/ip/152.52.216.86"
    )
    status, enhanced, detail = ev._classify_smtp_reply(550, raw)
    assert status == "blocked_or_policy"
    assert enhanced == "5.7.1"
    assert "blocked" in detail.lower()


def test_smtp_511_and_541_are_rejected():
    st1, ec1, _ = ev._classify_smtp_reply(550, "5.1.1 The email account that you tried to reach does not exist.")
    assert st1 == "rejected" and ec1 == "5.1.1"

    st2, ec2, _ = ev._classify_smtp_reply(550, "5.4.1 Recipient address rejected: Access denied")
    # Contains "access denied" -> conservative policy block, never falsely Invalid!
    assert st2 == "blocked_or_policy" and ec2 == "5.4.1"

    st3, ec3, _ = ev._classify_smtp_reply(550, "5.1.10 RESOLVER.ADR.RecipientNotFound; Recipient not found")
    assert st3 == "rejected" and ec3 == "5.1.10"


def test_smtp_unclear_and_temp_error_never_invalid():
    st_unclear, _, _ = ev._classify_smtp_reply(550, "5.0.0 Unknown failure")
    assert st_unclear == "unclear"

    st_temp, ec_temp, _ = ev._classify_smtp_reply(450, "4.2.1 Temporarily deferred")
    assert st_temp == "temp_error" and ec_temp == "4.2.1"


def test_catchall_is_unknown_when_fake_address_blocked():
    ev._CATCHALL_CACHE.clear()
    blocked_reply = {
        "status": "blocked_or_policy",
        "code": 550,
        "enhanced_code": "5.7.1",
        "raw_reply": "5.7.1 Client host blocked using Spamhaus",
        "detail": "Checker blocked or policy refusal — SMTP 550 (5.7.1)",
        "provider_used": "smtp",
    }
    with patch.object(ev, "verify_mailbox", return_value=blocked_reply):
        ca = ev._test_catchall("example-blocked.test", "mx.example-blocked.test")
    assert ca["is_catchall"] is None
    assert ca["status"] == "unknown"


def test_find_email_spamhaus_never_marks_invalid_and_ranks_flast_first():
    ev._CATCHALL_CACHE.clear()
    ev._MX_CACHE.clear()
    ev._PUBLIC_PAGES_CACHE.clear()

    fake_mx = {
        "domain": "example-co.test",
        "has_mx": True,
        "mx_records": ["mx.example-co.test"],
        "provider": "Microsoft 365",
        "error": None,
        "cached": False,
    }
    fake_pub = {"pages_checked": [], "found": {}, "count": 0}
    fake_store = {
        "loaded": True,
        "total": 13,
        "contacts": [],
        "known_emails": {"rharper@example-co.test"},
        "pattern": "flast",
        "pattern_counts": {"flast": 15, "first.last": 2},
        "pattern_order": ["flast", "first.last"],
    }
    blocked_reply = {
        "status": "blocked_or_policy",
        "code": 550,
        "enhanced_code": "5.7.1",
        "raw_reply": "5.7.1 Service unavailable, Client host blocked using Spamhaus",
        "detail": "Checker blocked or policy refusal — SMTP 550 (5.7.1)",
        "provider_used": "smtp",
    }

    with (
        patch.object(ev, "_lookup_mx", return_value=fake_mx),
        patch.object(ev, "_search_company_public_pages", return_value=fake_pub),
        patch.object(ev, "_query_domain_contacts_from_store", return_value=fake_store),
        patch.object(ev, "_lookup_exact_email_in_store", return_value={"name": "Rick Harper", "title": "", "company": "1", "status": "verified"}),
        patch.object(ev, "verify_mailbox", return_value=blocked_reply),
    ):
        res = ev.find_person_email(
            ev.FindEmailRequest(first_name="Rick", last_name="Harper", domain="example-co.test", run_smtp=True),
            current_user=SimpleNamespace(id=1, email="t@t.com"),
        )

    assert res["is_catchall"] is None
    assert res["best_match"]["email"] == "rharper@example-co.test"
    assert res["best_match"]["label"] == ev.LABEL_GUESS_UNVERIFIED
    assert res["best_match"]["pattern"] == "flast"
    assert res["best_match"]["pattern_votes"] == 15
    for c in res["candidates"]:
        assert c["label"] != ev.LABEL_INVALID
        assert "not requested" not in c["reason"].lower()


def test_never_verified_if_catchall():
    label, _, _ = ev._classify_result(True, False, True, True, "accepted", "SMTP 250")
    assert label == ev.LABEL_GUESS_CATCHALL


def test_hunter_no_key_and_quota_exceeded_stay_guess_unverified():
    import os

    ev._VERIFY_CACHE.clear()
    os.environ["EMAIL_VERIFIER_PROVIDER"] = "hunter"
    os.environ.pop("HUNTER_API_KEY", None)
    try:
        res_no_key = ev.verify_mailbox("someone@example.com", "mx.example.com")
        assert res_no_key["status"] == "no_api_key"
        assert "unavailable" in res_no_key["detail"].lower()

        os.environ["HUNTER_API_KEY"] = "fake_test_key"
        mock_429 = SimpleNamespace(status_code=429, text="quota exceeded")
        with patch("requests.get", return_value=mock_429):
            res_quota = ev.verify_mailbox("quota@example.com", "mx.example.com")
        assert res_quota["status"] == "quota_exceeded"
        label, _, _ = ev._classify_result(True, False, True, None, res_quota["status"], res_quota["detail"])
        assert label == ev.LABEL_GUESS_UNVERIFIED
    finally:
        os.environ["EMAIL_VERIFIER_PROVIDER"] = "smtp"
        os.environ.pop("HUNTER_API_KEY", None)


def test_blocked_mx_stops_reprobing():
    ev._VERIFY_CACHE.clear()
    ev._BLOCKED_MX_CACHE.clear()
    import time

    ev._BLOCKED_MX_CACHE["blocked-mx.test"] = (time.time(), "5.7.1 blocked using Spamhaus")
    with patch("smtplib.SMTP") as mock_smtp:
        res = ev.verify_mailbox("user@blocked-mx.test", "blocked-mx.test")
        mock_smtp.assert_not_called()
    assert res["status"] == "blocked_or_policy"
    assert "mailbox check unavailable" in res["detail"].lower()


def test_verify_mailbox_cache_prevents_double_check():
    ev._VERIFY_CACHE.clear()
    ev._BLOCKED_MX_CACHE.clear()
    import os

    os.environ["EMAIL_VERIFIER_PROVIDER"] = "hunter"
    os.environ["HUNTER_API_KEY"] = "fake_test_key"
    mock_ok = SimpleNamespace(
        status_code=200,
        json=lambda: {"data": {"status": "valid", "accept_all": False}},
    )
    try:
        with patch("requests.get", return_value=mock_ok) as mock_get:
            r1 = ev.verify_mailbox("cached@example.com", "mx.example.com")
            r2 = ev.verify_mailbox("cached@example.com", "mx.example.com")
            assert mock_get.call_count == 1
        assert r1["status"] == "accepted"
        assert r2["cached"] is True
    finally:
        os.environ["EMAIL_VERIFIER_PROVIDER"] = "smtp"
        os.environ.pop("HUNTER_API_KEY", None)


def test_smtp_4725_treated_as_blocked():
    status, enhanced, detail = ev._classify_smtp_reply(450, "4.7.25 Client host rejected: cannot find your hostname")
    assert status == "blocked_or_policy"
    assert enhanced == "4.7.25"
    assert "unavailable" in detail.lower()


def test_smtp_skips_when_no_real_sender_domain():
    import os

    ev._VERIFY_CACHE.clear()
    ev._BLOCKED_MX_CACHE.clear()
    old_from = os.environ.pop("SMTP_VERIFY_FROM", None)
    try:
        with patch("smtplib.SMTP") as mock_smtp:
            res = ev.verify_mailbox("someone@example.com", "mx.example.com")
            mock_smtp.assert_not_called()
        assert res["status"] == "skipped_no_sender"
        assert "mailbox check unavailable" in res["detail"].lower()

        os.environ["SMTP_VERIFY_FROM"] = "check@talentops.local"
        with patch("smtplib.SMTP") as mock_smtp:
            res2 = ev.verify_mailbox("someone@example.com", "mx.example.com")
            mock_smtp.assert_not_called()
        assert res2["status"] == "skipped_no_sender"
    finally:
        if old_from is not None:
            os.environ["SMTP_VERIFY_FROM"] = old_from
        else:
            os.environ.pop("SMTP_VERIFY_FROM", None)
