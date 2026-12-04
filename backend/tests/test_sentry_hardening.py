"""
backend/tests/test_sentry_hardening.py
======================================
Automated test suite verifying Sentry error filtering, deduplication,
PII redaction, and Windows file collision resilience per Rule 11.
"""

import os
import time
import pytest
from backend.app.core.sentry import (
    _is_benign_noise,
    _is_duplicate_storm,
    _scrub_sensitive_event,
    _RECENT_ERRORS,
)
from backend.app.services.parquet_writer import safe_replace_parquet
from backend.app.services.recruiter_store import recruiter_store


class TestSentryBenignNoiseFilter:
    """Verifies that transient OS, network, and client-abort errors do NOT trigger Sentry alerts."""

    def test_suppress_winerror_10054_hint(self):
        exc = ConnectionResetError("[WinError 10054] An existing connection was forcibly closed by the remote host")
        assert _is_benign_noise({}, {"exc_info": (ConnectionResetError, exc, None)}) is True

    def test_suppress_winerror_10054_in_logentry(self):
        event = {
            "logentry": {
                "formatted": "Exception in callback _ProactorBasePipeTransport._call_connection_lost() [WinError 10054]"
            }
        }
        assert _is_benign_noise(event, {}) is True

    def test_suppress_winerror_1224_mmap_collision(self):
        exc = OSError("[WinError 1224] The requested operation cannot be performed on a file with a user-mapped section open")
        assert _is_benign_noise({}, {"exc_info": (OSError, exc, None)}) is True

    def test_suppress_winerror_1224_in_logentry(self):
        event = {
            "logentry": {
                "formatted": "[STAGE 5] Parquet sync exception: [WinError 1224] The requested operation cannot be performed on a file with a user-mapped section open"
            }
        }
        assert _is_benign_noise(event, {}) is True

    def test_suppress_winerror_32_file_lock(self):
        event = {
            "logentry": {
                "formatted": "Error querying parquet batch in sweeper: Cannot open file: The process cannot access the file because it is being used by another process"
            }
        }
        assert _is_benign_noise(event, {}) is True

    def test_suppress_winerror_10048_port_collision(self):
        event = {
            "message": "ERROR: [Errno 10048] error while attempting to bind on address ('127.0.0.1', 8000): only one usage of each socket address"
        }
        assert _is_benign_noise(event, {}) is True

    def test_suppress_client_disconnect(self):
        event = {
            "exception": {
                "values": [{"type": "ClientDisconnect", "value": "Client disconnected while streaming response"}]
            }
        }
        assert _is_benign_noise(event, {}) is True

    def test_suppress_cancelled_error(self):
        event = {
            "exception": {
                "values": [{"type": "CancelledError", "value": "Task was cancelled"}]
            }
        }
        assert _is_benign_noise(event, {}) is True

    def test_suppress_transient_scraper_curl_errors(self):
        event = {
            "logentry": {
                "formatted": "[DYNAMIC_SCRAPER] Fast impersonation error: curl: (28) Operation timed out"
            }
        }
        assert _is_benign_noise(event, {}) is True

    def test_suppress_tprotocol_exception(self):
        event = {
            "logentry": {
                "formatted": "[DB_AUTO_ENRICHER] Parquet read error during auto-sync: TProtocolException: Invalid data"
            }
        }
        assert _is_benign_noise(event, {}) is True

    def test_suppress_http_4xx_client_errors(self):
        event = {
            "request": {"status_code": 401}
        }
        assert _is_benign_noise(event, {}) is True

        event_404 = {
            "request": {"status_code": 404}
        }
        assert _is_benign_noise(event_404, {}) is True

    def test_suppress_transient_dns_errors(self):
        event = {
            "exception": {
                "values": [{"type": "OperationalError", "value": "failed to resolve host 'aws-0-ap-southeast-1.pooler.supabase.com': [Errno 11001] getaddrinfo failed"}]
            }
        }
        assert _is_benign_noise(event, {}) is True

    def test_suppress_disk_full_errors(self):
        # WinError 112
        exc = OSError("[WinError 112] There is not enough space on the disk")
        assert _is_benign_noise({}, {"exc_info": (OSError, exc, None)}) is True

        # Errno 28 No space left on device in logentry
        event = {
            "logentry": {
                "formatted": "Parquet export failed: OSError: [Errno 28] No space left on device"
            }
        }
        assert _is_benign_noise(event, {}) is True

    def test_allow_real_500_exceptions(self):
        event = {
            "exception": {
                "values": [{"type": "ZeroDivisionError", "value": "division by zero"}]
            },
            "request": {"status_code": 500}
        }
        assert _is_benign_noise(event, {}) is False


class TestSentryDeduplicationAndScrubbing:
    """Verifies alert-storm suppression and sensitive PII / token scrubbing."""

    def test_duplicate_storm_suppression_on_exceptions(self):
        _RECENT_ERRORS.clear()
        event = {
            "exception": {
                "values": [{"type": "CriticalDatabaseCrash", "value": "Disk full error on write"}]
            }
        }
        # First event is NOT duplicate
        assert _is_duplicate_storm(event) is False
        # Second identical event is SUPPRESSED as duplicate
        assert _is_duplicate_storm(event) is True

    def test_duplicate_storm_suppression_on_logentry_without_exception(self):
        _RECENT_ERRORS.clear()
        # Even with different event_ids (as Sentry assigns to each event),
        # identical log messages MUST be suppressed!
        event1 = {
            "event_id": "uuid-1111-aaaa",
            "logentry": {"formatted": "[SUPERVISOR] Backend probe timeout warning"}
        }
        event2 = {
            "event_id": "uuid-2222-bbbb",
            "logentry": {"formatted": "[SUPERVISOR] Backend probe timeout warning"}
        }
        assert _is_duplicate_storm(event1) is False
        assert _is_duplicate_storm(event2) is True

    def test_pii_and_security_headers_redaction(self):
        raw_event = {
            "request": {
                "headers": {
                    "authorization": "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
                    "cookie": "session_id=secret_session_token_xyz",
                    "user-agent": "Mozilla/5.0",
                },
                "query_string": "token=super_secret_auth_token_12345&filter=active"
            },
            "user": {
                "email": "candidate.recruiter@aerotek.com",
                "ip_address": "192.168.1.100"
            },
            "breadcrumbs": {
                "values": [
                    {"data": {"auth_token": "secret_abc", "status": "ok"}}
                ]
            }
        }

        scrubbed = _scrub_sensitive_event(raw_event, {})
        assert scrubbed is not None
        # Headers scrubbed
        assert scrubbed["request"]["headers"]["authorization"] == "[REDACTED_SECURITY_HEADER]"
        assert scrubbed["request"]["headers"]["cookie"] == "[REDACTED_SECURITY_HEADER]"
        assert scrubbed["request"]["headers"]["user-agent"] == "Mozilla/5.0"
        # Query string scrubbed
        assert scrubbed["request"]["query_string"] == "[REDACTED_QUERY_PARAMS]"
        # User email masked
        assert scrubbed["user"]["email"] == "c***@aerotek.com"
        assert scrubbed["user"]["ip_address"] == "[MASKED_IP]"
        # Breadcrumbs redacted
        assert scrubbed["breadcrumbs"]["values"][0]["data"]["auth_token"] == "[REDACTED]"


class TestSafeParquetReplacement:
    """Verifies atomic parquet replacement with Windows mmap collision resilience."""

    def test_safe_replace_parquet_atomic_swap(self):
        import tempfile, shutil
        tmp_dir = tempfile.mkdtemp()
        try:
            target = os.path.join(tmp_dir, "test_store.parquet")
            temp = os.path.join(tmp_dir, "test_store.tmp")

            with open(target, "w") as f:
                f.write("original_content")
            with open(temp, "w") as f:
                f.write("updated_content")

            success = safe_replace_parquet(temp, target)
            assert success is True
            assert os.path.exists(target)
            assert not os.path.exists(temp)
            with open(target, "r") as f:
                assert f.read() == "updated_content"
        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)

    def test_recruiter_store_release_connection(self):
        # Must execute cleanly without error
        recruiter_store.release_connection()
        assert recruiter_store._conn is None

    def test_scout_release_failure_rate_none_safety(self):
        from backend.app.models.update_models import ScoutRelease
        r = ScoutRelease(failure_count=None, success_count=None)
        assert r.failure_rate == 0.0

        r2 = ScoutRelease(failure_count=1, success_count=None)
        assert r2.failure_rate == 100.0

    def test_campaign_prepare_preview_logger_defined(self):
        from backend.app.routes import campaigns
        assert hasattr(campaigns, "logger")
        assert campaigns.logger is not None

    def test_campaign_launch_request_parameter_type_for_slowapi(self):
        """Verifies that api_launch_campaign signature has request: Request for slowapi limiter."""
        import inspect
        from starlette.requests import Request
        from backend.app.routes.campaigns import api_launch_campaign
        sig = inspect.signature(api_launch_campaign)
        assert "request" in sig.parameters
        param = sig.parameters["request"]
        assert param.annotation == Request or issubclass(param.annotation, Request)
        # Payload must not be named request
        assert "payload" in sig.parameters
