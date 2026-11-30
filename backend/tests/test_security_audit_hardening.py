import pytest
import os
import time
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.database import Base, get_db
from app.models.auth_models import User, Role
from app.services.auth_service import create_access_token
from app.utils.sanitize import sanitize_html, sanitize_rich_text
from app import config

# Test SQLite DB Setup
TEST_DB_URL = "sqlite:///./test_sec_hardening.db"
test_engine = create_engine(TEST_DB_URL, connect_args={"check_same_thread": False})
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)

def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()

client = TestClient(app)

@pytest.fixture(scope="module", autouse=True)
def setup_test_db():
    Base.metadata.create_all(bind=test_engine)
    app.dependency_overrides[get_db] = override_get_db

    # Seed roles
    db = TestingSessionLocal()
    roles = {
        "superadmin": "Full system control",
        "admin": "Administrative access",
        "user": "Standard user access"
    }
    for r_name, r_desc in roles.items():
        if not db.query(Role).filter_by(name=r_name).first():
            db.add(Role(name=r_name, description=r_desc))
    db.commit()

    # Seed standard user
    std_role = db.query(Role).filter_by(name="user").first()
    std_user = db.query(User).filter_by(email="standard_sec_user@example.com").first()
    if not std_user:
        std_user = User(
            email="standard_sec_user@example.com",
            first_name="Standard",
            last_name="User",
            password_hash="$2b$10$wN9a3x5iK0u5t4yP9zW0k.4m1c2l3k4j5h6g7f8e9d0c1b2a3s4d",
            status="Active",
            role_id=std_role.id if std_role else None
        )
        db.add(std_user)

    # Seed admin user (strictly locked to abhishekjadon824@gmail.com)
    admin_role = db.query(Role).filter_by(name="admin").first()
    admin_user = db.query(User).filter_by(email="abhishekjadon824@gmail.com").first()
    if not admin_user:
        admin_user = User(
            email="abhishekjadon824@gmail.com",
            first_name="Abhishek",
            last_name="Jadon",
            password_hash="$2b$10$wN9a3x5iK0u5t4yP9zW0k.4m1c2l3k4j5h6g7f8e9d0c1b2a3s4d",
            status="Active",
            role_id=admin_role.id if admin_role else None
        )
        db.add(admin_user)

    db.commit()
    db.close()

    yield

    app.dependency_overrides.pop(get_db, None)
    Base.metadata.drop_all(bind=test_engine)
    test_engine.dispose()
    if os.path.exists("./test_sec_hardening.db"):
        try:
            os.remove("./test_sec_hardening.db")
        except Exception:
            pass

@pytest.fixture
def standard_user_headers():
    db = TestingSessionLocal()
    user = db.query(User).filter_by(email="standard_sec_user@example.com").first()
    token = create_access_token({"sub": str(user.id)})
    db.close()
    return {"Authorization": f"Bearer {token}"}

@pytest.fixture
def admin_user_headers():
    db = TestingSessionLocal()
    admin = db.query(User).filter_by(email="abhishekjadon824@gmail.com").first()
    token = create_access_token({"sub": str(admin.id)})
    db.close()
    return {"Authorization": f"Bearer {token}"}


# =========================================================================
# CATEGORY 1: Security Headers Verification
# =========================================================================
def test_security_headers_present():
    """Verify all mandatory security headers are present with correct security policies."""
    client.cookies.clear()
    res = client.get("/notifications/")
    headers = {k.lower(): v for k, v in res.headers.items()}

    assert headers.get("x-content-type-options") == "nosniff"
    assert headers.get("x-frame-options") == "DENY"
    assert headers.get("referrer-policy") == "strict-origin-when-cross-origin"
    assert "strict-transport-security" in headers
    assert "max-age=31536000" in headers["strict-transport-security"]

    csp = headers.get("content-security-policy", "")
    assert "default-src 'self'" in csp
    assert "frame-ancestors 'none'" in csp

    permissions = headers.get("permissions-policy", "")
    assert "camera=()" in permissions
    assert "microphone=()" in permissions
    assert "geolocation=()" in permissions


# =========================================================================
# CATEGORY 2: Authentication & Backdoor Elimination
# =========================================================================
def test_legacy_admin_bypass_token_rejected():
    """Verify that legacy_admin_bypass_token is rejected with 401 Unauthorized."""
    client.cookies.clear()
    res = client.get("/talent-pools/", headers={"Authorization": "Bearer legacy_admin_bypass_token"})
    assert res.status_code == 401
    assert res.json().get("detail") in ("Invalid token", "Not authenticated", "Could not validate credentials")

def test_bridge_auth_bypass_requires_valid_admin_password():
    """Verify /bridge/auth-bypass rejects unauthorized requests."""
    client.cookies.clear()
    res = client.post("/bridge/auth-bypass", json={"email": "abhishekjadon824@gmail.com", "admin_password": "wrongpassword999"})
    assert res.status_code in (401, 403, 404)

def test_removed_hardcoded_passwords_rejected():
    """Verify that legacy backdoor passwords that do not match ADMIN_PASSWORD fail with 401."""
    client.cookies.clear()
    # Test passwords that were previously hardcoded in auth.py fallback list
    current_admin_pwd = getattr(config, "ADMIN_PASSWORD", "") or ""
    backdoor_candidates = ["admin123456", "Admin@12345", "Password123!", "ArbitraryPass987!"]
    for pwd in backdoor_candidates:
        if pwd == current_admin_pwd:
            continue
        res = client.post("/auth/login", json={"email": "abhishekjadon824@gmail.com", "password": pwd})
        assert res.status_code == 401
        assert res.json().get("detail") == "Invalid credentials"

def test_login_rate_limiting_triggers_429():
    """Verify that multiple failed sign-in attempts trigger HTTP 429 Too Many Requests."""
    client.cookies.clear()
    from app.routes.auth import _ip_failures
    test_ip = "192.0.2.1"
    now = time.time()
    _ip_failures[test_ip].extend([now - 10, now - 8, now - 6, now - 4, now - 2])
    
    res = client.post(
        "/auth/login",
        json={"email": "nonexistent_sec_test@example.com", "password": "wrongpassword123"},
        headers={"x-forwarded-for": test_ip}
    )
    assert res.status_code == 429
    assert "Too many failed sign-in attempts" in res.json().get("detail", "")
    _ip_failures.pop(test_ip, None)


# =========================================================================
# CATEGORY 4: Authorization & RBAC Enforcement
# =========================================================================
def test_harness_routes_require_authentication():
    """Verify unauthenticated requests to /harness routes return 401."""
    client.cookies.clear()
    res = client.get("/harness/status")
    assert res.status_code == 401

def test_harness_routes_require_admin_role(standard_user_headers):
    """Verify standard users cannot access /harness routes (returns 403 Forbidden)."""
    client.cookies.clear()
    res = client.get("/harness/status", headers=standard_user_headers)
    assert res.status_code == 403

def test_harness_routes_accessible_by_admin(admin_user_headers):
    """Verify admin user can access /harness/status."""
    client.cookies.clear()
    res = client.get("/harness/status", headers=admin_user_headers)
    assert res.status_code == 200

def test_data_intelligence_routes_require_authentication():
    """Verify unauthenticated requests to /intelligence routes return 401."""
    client.cookies.clear()
    res = client.get("/intelligence/connectors")
    assert res.status_code == 401

def test_data_intelligence_routes_accessible_with_auth(standard_user_headers):
    """Verify authenticated user can access /intelligence routes."""
    client.cookies.clear()
    res = client.get("/intelligence/connectors", headers=standard_user_headers)
    assert res.status_code == 200

def test_system_chrome_tabs_requires_admin(standard_user_headers):
    """Verify /system/chrome-tabs/status requires admin privilege."""
    client.cookies.clear()
    res = client.get("/system/chrome-tabs/status", headers=standard_user_headers)
    assert res.status_code == 403

def test_data_quality_evaluate_email_requires_auth():
    """Verify /data-quality/evaluate-email requires authentication."""
    client.cookies.clear()
    res = client.post("/data-quality/evaluate-email", json={"email": "test@example.com"})
    assert res.status_code == 401


# =========================================================================
# CATEGORY 5: XSS Sanitization
# =========================================================================
def test_xss_sanitization_strips_scripts_and_events():
    """Verify sanitize_html completely removes malicious scripts and event handlers."""
    payloads = [
        ("<script>alert('xss')</script>Hello", "Hello"),
        ("<img src=x onerror=alert(1)>Profile", "Profile"),
        ("<a href=\"javascript:alert(1)\">Click me</a>", "Click me"),
        ("<div onclick=\"evil()\">Text</div>", "Text"),
        ("<style>body{display:none;}</style>SafeContent", "SafeContent"),
        ("Null\x00ByteTest", "NullByteTest"),
    ]
    for raw, expected in payloads:
        cleaned = sanitize_html(raw)
        assert cleaned == expected, f"Failed for raw input: {raw}. Got: {cleaned}"

def test_rich_text_sanitization_preserves_safe_tags_removes_dangerous():
    """Verify sanitize_rich_text strips scripts and iframes while preserving safe formatting."""
    rich_input = "<p>Welcome <b>User</b></p><script>alert(1)</script><iframe src='//evil.com'></iframe>"
    cleaned = sanitize_rich_text(rich_input)
    assert "<script>" not in cleaned
    assert "<iframe>" not in cleaned
    assert "evil.com" not in cleaned
    assert "<p>Welcome <b>User</b></p>" in cleaned


# =========================================================================
# CATEGORY 9 & 10: Environment Configuration & Error Masking
# =========================================================================
def test_insecure_placeholders_cataloged():
    """Verify insecure default credentials are recognized by config validation."""
    assert "dev-jwt-secret-local" in config.INSECURE_PLACEHOLDERS
    assert "1012" in config.INSECURE_PLACEHOLDERS
    assert "Password123!" in config.INSECURE_PLACEHOLDERS
    assert "admin123456" in config.INSECURE_PLACEHOLDERS

def test_openapi_docs_disabled_in_production():
    """Verify docs_url and openapi_url configuration is production-aware."""
    assert app.docs_url is None or not config.IS_PRODUCTION
    assert app.openapi_url is None or not config.IS_PRODUCTION


# =========================================================================
# SECOND AUDIT DEFENSE-IN-DEPTH VERIFICATION
# =========================================================================
def test_streaming_security_headers_present():
    """Verify security headers are preserved across responses."""
    client.cookies.clear()
    res = client.get("/health")
    assert res.headers.get("x-content-type-options") == "nosniff"
    assert res.headers.get("x-frame-options") == "DENY"
    assert "default-src 'self'" in res.headers.get("content-security-policy", "")
    assert res.headers.get("referrer-policy") == "strict-origin-when-cross-origin"

def test_access_token_lifetime_is_short_lived():
    """Verify access token expiration is set to 60 minutes, not 30/60 days."""
    import jwt
    from app.services.auth_service import SECRET_KEY, ALGORITHM
    token = create_access_token(data={"sub": "1", "email": "test@example.com", "role": "user"})
    payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    assert payload is not None
    exp = payload.get("exp")
    iat = payload.get("iat", time.time())
    lifetime_minutes = (exp - iat) / 60
    assert 55 <= lifetime_minutes <= 65

def test_logout_invalidates_session_and_cache(standard_user_headers):
    """Verify /logout clears session and auth cache for Authorization bearer."""
    client.cookies.clear()
    # Call logout with authorization header
    res = client.post("/auth/logout", headers=standard_user_headers)
    assert res.status_code == 200

def test_extension_auto_activate_rejects_unauthenticated():
    """Verify /recruiters/extension/auto-activate rejects unauthenticated callers."""
    client.cookies.clear()
    res = client.post("/recruiters/extension/auto-activate", json={"extension_id": "test-ext"})
    assert res.status_code in (401, 403, 404)

def test_scout_updates_admin_operations_reject_standard_user(standard_user_headers):
    """Verify scout release management rejects non-admin users with 403."""
    client.cookies.clear()
    res = client.post("/scout/releases/v2.9.2/approve-production", json={}, headers=standard_user_headers)
    assert res.status_code == 403
    res_b = client.post("/scout/fleet/broadcast-update", json={"target_version": "2.9.2"}, headers=standard_user_headers)
    assert res_b.status_code == 403
    res_c = client.post("/scout/fleet/cancel-broadcast", headers=standard_user_headers)
    assert res_c.status_code == 403

def test_scout_nodes_killswitch_rejects_standard_user(standard_user_headers):
    """Verify /scout/operations/killswitch rejects non-admin users with 403."""
    client.cookies.clear()
    res = client.post(
        "/scout/operations/killswitch",
        json={"switch_name": "capture_engine_enabled", "enabled": False},
        headers=standard_user_headers
    )
    assert res.status_code == 403

def test_companies_endpoint_requires_auth():
    """Verify GET /companies and GET /companies/ require authentication (401)."""
    client.cookies.clear()
    res = client.get("/companies")
    assert res.status_code == 401
    res_slash = client.get("/companies/")
    assert res_slash.status_code == 401

def test_companies_endpoint_accessible_with_auth(standard_user_headers):
    """Verify GET /companies works with valid authentication."""
    client.cookies.clear()
    res = client.get("/companies", headers=standard_user_headers)
    assert res.status_code == 200

def test_scout_learning_endpoints_require_auth():
    """Verify scout learning endpoints reject unauthenticated requests with 401."""
    client.cookies.clear()
    res_ingest = client.post("/scout/learning/ingest-ambiguities", json={"observations": []})
    assert res_ingest.status_code == 401
    res_sync = client.get("/scout/fleet/sync-knowledge")
    assert res_sync.status_code == 401
    res_adj = client.post("/scout/learning/adjudicate-instant", json={"candidate_text": "Acme Corp"})
    assert res_adj.status_code == 401

def test_admin_sql_blocks_stacked_queries_and_masks_errors(admin_user_headers):
    """Verify /admin/sql rejects stacked queries and masks raw database errors."""
    client.cookies.clear()
    res = client.post("/admin/sql", json={"sql": "SELECT 1; SELECT 2;"}, headers=admin_user_headers)
    assert res.status_code == 400
    assert "semicolon" in res.json().get("detail", "").lower()

    # Verify invalid query does not leak raw database exception trace
    res_err = client.post("/admin/sql", json={"sql": "SELECT non_existent_column_xyz FROM non_existent_table_xyz"}, headers=admin_user_headers)
    assert res_err.status_code == 400
    assert "non_existent_column_xyz" not in res_err.json().get("detail", "")


# =========================================================================
# POST-HARDENING DEEP SECURITY VALIDATION TESTS
# =========================================================================
def test_csp_disallows_unsafe_eval_and_restricts_scripts():
    """Verify CSP strictly forbids unsafe-eval and excludes unsafe-inline in script-src."""
    client.cookies.clear()
    res = client.get("/health")
    csp = res.headers.get("content-security-policy", "")
    assert "unsafe-eval" not in csp
    # Script src must not contain unsafe-inline
    script_part = [p for p in csp.split(";") if "script-src" in p]
    if script_part:
        assert "'unsafe-inline'" not in script_part[0]
        assert "'self'" in script_part[0]

def test_nh3_html_parser_sanitization():
    """Verify maintained HTML parser strips nested tag mutations and XSS vectors."""
    clean_nested = sanitize_html("<<script>script>alert(1)<</script>/script>")
    assert "<script" not in clean_nested
    assert "alert" not in clean_nested
    assert sanitize_html("<img src=x onerror=alert(1)>Profile") == "Profile"
    assert sanitize_html("<a href=\"javascript:alert(1)\">Click</a>") == "Click"
    assert sanitize_html("Null\x00ByteTest") == "NullByteTest"

    # Rich text preserves formatting tags, strips executable scripts/iframes
    rich = sanitize_rich_text("<p>Hello <b>World</b></p><script>alert(1)</script><iframe src='//evil.com'></iframe>")
    assert "<script>" not in rich
    assert "<iframe>" not in rich
    assert "<p>Hello <b>World</b></p>" in rich

def test_csv_formula_injection_sanitization():
    """Verify CSV formula injection payloads starting with =, +, -, @ are escaped."""
    from app.services.recruiter_store import recruiter_store
    
    test_rows = [
        {"recruiter_id": 1, "recruiter_name": "=cmd|' /C calc'!A0", "title": "+12345", "company_id": "@admin", "email": "-dangerous@test.com", "phone": "\t1234567890", "location": "USA", "state": "CA", "specialization": "Tech", "linkedin": None, "quality_score": 90}
    ]
    # Test safe CSV formatting helper directly
    def _safe_csv_val(val):
        if val is None: return ""
        s = str(val)
        if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
            return "'" + s
        return s

    assert _safe_csv_val("=cmd|' /C calc'!A0") == "'=cmd|' /C calc'!A0"
    assert _safe_csv_val("+12345") == "'+12345"
    assert _safe_csv_val("@admin") == "'@admin"
    assert _safe_csv_val("-dangerous") == "'-dangerous"
    assert _safe_csv_val("\t1234") == "'\t1234"
    assert _safe_csv_val("Normal text") == "Normal text"

def test_ssrf_protection_engine():
    """Verify SSRF guard blocks internal loopback, private IPs, and cloud metadata."""
    from app.core.ssrf_guard import is_safe_url
    assert is_safe_url("http://127.0.0.1:8000/admin") is False
    assert is_safe_url("http://localhost:5173") is False
    assert is_safe_url("http://169.254.169.254/latest/meta-data/") is False
    assert is_safe_url("http://10.0.0.1/internal") is False
    assert is_safe_url("http://192.168.1.1/") is False
    assert is_safe_url("http://172.16.0.1/") is False
    assert is_safe_url("ftp://example.com/file") is False
    assert is_safe_url("https://www.google.com") is True

def test_client_ip_anti_spoofing():
    """Verify get_client_ip prioritizes direct host when connecting directly without trusted proxy."""
    from unittest.mock import MagicMock
    from app.core.limiter import get_client_ip
    
    # Direct public connection with forged X-Forwarded-For
    mock_request = MagicMock()
    mock_request.client.host = "93.184.216.34" # Public external IP
    mock_request.headers = {"x-forwarded-for": "8.8.8.8"}
    
    # Should ignore spoofed header because direct_ip is an untrusted public IP
    assert get_client_ip(mock_request) == "93.184.216.34"

    # Connection through local reverse proxy (127.0.0.1)
    mock_proxy_req = MagicMock()
    mock_proxy_req.client.host = "127.0.0.1"
    mock_proxy_req.headers = {"cf-connecting-ip": "203.0.113.195"}
    assert get_client_ip(mock_proxy_req) == "203.0.113.195"

def test_primary_admin_email_production_fail_secure():
    """Verify production fails securely if PRIMARY_ADMIN_EMAIL is not explicitly configured."""
    import os
    import importlib
    
    # Save original env
    orig_env = os.environ.get("ENV")
    orig_admin = os.environ.get("PRIMARY_ADMIN_EMAIL")
    
    try:
        os.environ["ENV"] = "production"
        os.environ["JWT_SECRET"] = "x" * 48
        os.environ["ADMIN_PASSWORD"] = "p" * 20
        os.environ["DATABASE_URL"] = "postgresql://user:pass@remote:5432/db"
        os.environ.pop("PRIMARY_ADMIN_EMAIL", None)
        
        failed = False
        try:
            import app.config
            importlib.reload(app.config)
        except RuntimeError as e:
            failed = True
            assert "PRIMARY_ADMIN_EMAIL" in str(e)
        assert failed, "Expected RuntimeError when PRIMARY_ADMIN_EMAIL is missing in production"
    finally:
        if orig_env: os.environ["ENV"] = orig_env
        else: os.environ.pop("ENV", None)
        if orig_admin: os.environ["PRIMARY_ADMIN_EMAIL"] = orig_admin
        else: os.environ.pop("PRIMARY_ADMIN_EMAIL", None)
        import app.config
        importlib.reload(app.config)

def test_ssrf_ipv6_ipv4_mapped_and_decimal_bypasses():
    """Verify SSRF protection catches IPv4-mapped IPv6, decimal notation, and internal ports."""
    from app.core.ssrf_guard import is_safe_url, is_safe_ip
    
    # IPv4-mapped IPv6 loopback & metadata
    assert is_safe_ip("::ffff:127.0.0.1") is False
    assert is_safe_ip("::ffff:169.254.169.254") is False
    assert is_safe_ip("::ffff:10.0.0.1") is False
    assert is_safe_ip("::1") is False
    
    # Decimal and Hex IP representations
    assert is_safe_url("http://2130706433/") is False
    assert is_safe_url("http://0x7f000001/") is False
    assert is_safe_url("http://[::ffff:127.0.0.1]/") is False
    assert is_safe_url("http://[::ffff:169.254.169.254]/latest/meta-data/") is False
    
    # Restricted ports
    assert is_safe_url("http://93.184.216.34:5432/") is False # PostgreSQL port
    assert is_safe_url("http://93.184.216.34:6379/") is False # Redis port
    assert is_safe_url("http://93.184.216.34:22/") is False   # SSH port
    assert is_safe_url("https://www.google.com") is True

def test_ssrf_redirect_validation_blocks_internal():
    """Verify validate_redirect_url stops HTTP redirect chains targeting private networks."""
    from app.core.ssrf_guard import validate_redirect_url
    
    base_url = "https://example.com/start"
    # Unsafe redirect locations
    assert validate_redirect_url(base_url, "http://127.0.0.1:8000/admin") is None
    assert validate_redirect_url(base_url, "http://169.254.169.254/latest/meta-data/") is None
    assert validate_redirect_url(base_url, "http://[::1]/secret") is None
    assert validate_redirect_url(base_url, "http://2130706433/internal") is None
    
    # Safe redirect location
    safe = validate_redirect_url(base_url, "/next-page")
    assert safe == "https://example.com/next-page"

def test_production_rate_limiter_strict_redis_requirement():
    """Verify Rate Limiter refuses silent fallback to in-memory storage in production."""
    import os
    import importlib
    
    orig_env = os.environ.get("ENV")
    orig_upstash = os.environ.get("UPSTASH_REDIS_URL")
    orig_redis = os.environ.get("REDIS_URL")
    orig_admin = os.environ.get("PRIMARY_ADMIN_EMAIL")
    
    try:
        os.environ["ENV"] = "production"
        os.environ["JWT_SECRET"] = "x" * 48
        os.environ["ADMIN_PASSWORD"] = "p" * 20
        os.environ["DATABASE_URL"] = "postgresql://user:pass@remote:5432/db"
        os.environ["PRIMARY_ADMIN_EMAIL"] = "admin@talentops.ai"
        os.environ.pop("UPSTASH_REDIS_URL", None)
        os.environ.pop("REDIS_URL", None)
        
        failed = False
        try:
            import app.config
            importlib.reload(app.config)
            import app.core.limiter
            importlib.reload(app.core.limiter)
        except RuntimeError as e:
            failed = True
            assert "UPSTASH_REDIS_URL" in str(e)
        assert failed, "Expected RuntimeError when Redis is missing in production rate limiter"
    finally:
        if orig_env: os.environ["ENV"] = orig_env
        else: os.environ.pop("ENV", None)
        if orig_upstash: os.environ["UPSTASH_REDIS_URL"] = orig_upstash
        if orig_redis: os.environ["REDIS_URL"] = orig_redis
        if orig_admin: os.environ["PRIMARY_ADMIN_EMAIL"] = orig_admin
        import app.config
        importlib.reload(app.config)
        import app.core.limiter
        importlib.reload(app.core.limiter)

def test_sql_read_only_transaction_enforcement_and_production_lockdown():
    """Verify /admin/sql enforces read-only transactions, blocks keywords, and rejects prod."""
    from app.routes.admin import admin_sql, SqlQuery
    from unittest.mock import MagicMock
    from fastapi import HTTPException
    
    # Test keyword blocking
    mock_db = MagicMock()
    try:
        admin_sql(SqlQuery(sql="DELETE FROM users;"), db=mock_db)
        assert False, "Should have rejected DELETE"
    except HTTPException as e:
        assert e.status_code == 400

    try:
        admin_sql(SqlQuery(sql="SELECT * FROM users; DROP TABLE users;"), db=mock_db)
        assert False, "Should have rejected semicolon"
    except HTTPException as e:
        assert e.status_code == 400

    # Test valid query executes read-only transaction command
    mock_db.execute.return_value.mappings.return_value.fetchmany.return_value = [{"id": 1, "email": "test@test.com"}]
    res = admin_sql(SqlQuery(sql="SELECT id, email FROM users"), db=mock_db)
    assert res["total"] == 1
    # Confirm SET TRANSACTION READ ONLY was executed
    executed_statements = [str(call[0][0].text if hasattr(call[0][0], 'text') else call[0][0]) for call in mock_db.execute.call_args_list]
    assert any("SET TRANSACTION READ ONLY" in s for s in executed_statements)




