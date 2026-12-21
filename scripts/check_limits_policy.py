"""
Universal Limit-Protection Policy Checker (Rule 8, Rule 11, Rule 13)
Run anytime with:
    python scripts/check_limits_policy.py
    npm run check:limits

Zero network calls, zero database queries, zero egress.
Works identically in any IDE, CI pipeline, or cloned repository.
"""
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
errors = []


def read_text(rel_path: str) -> str:
    full = os.path.join(ROOT, rel_path)
    if not os.path.exists(full):
        errors.append(f"MISSING required file: {rel_path}")
        return ""
    with open(full, "r", encoding="utf-8", errors="ignore") as f:
        return f.read()


# 1. Enforce 70% hard thresholds in backend/app/resource_lockdown.py
lockdown = read_text("backend/app/resource_lockdown.py")
if lockdown:
    m_db = re.search(r"MAX_DB_SIZE_MB\s*=\s*([0-9.]+)", lockdown)
    m_st = re.search(r"MAX_STORAGE_SIZE_MB\s*=\s*([0-9.]+)", lockdown)
    m_eg = re.search(r"MAX_EGRESS_GB\s*=\s*([0-9.]+)", lockdown)
    if not m_db or float(m_db.group(1)) > 350.0:
        errors.append("resource_lockdown.py: MAX_DB_SIZE_MB must be <= 350.0 (70% of 500 MB)")
    if not m_st or float(m_st.group(1)) > 700.0:
        errors.append("resource_lockdown.py: MAX_STORAGE_SIZE_MB must be <= 700.0 (70% of 1 GB)")
    if not m_eg or float(m_eg.group(1)) > 3.5:
        errors.append("resource_lockdown.py: MAX_EGRESS_GB must be <= 3.5 (70% of 5 GB)")
    if "def record_egress_bytes" not in lockdown:
        errors.append("resource_lockdown.py: record_egress_bytes() egress meter is missing")
    m_int = re.search(r"_LIMIT_CHECK_INTERVAL\s*(?::\s*float)?\s*=\s*([0-9.]+)", lockdown)
    if not m_int or float(m_int.group(1)) < 300.0:
        errors.append("resource_lockdown.py: _LIMIT_CHECK_INTERVAL must be >= 300.0s (egress-safe)")

gateway_mw = read_text("backend/app/core/gateway_middleware.py")
if gateway_mw and "record_egress_bytes" not in gateway_mw:
    errors.append("gateway_middleware.py: must wire record_egress_bytes() for real egress metering")

# 2. Enforce cloud_credit_saver in backend/app/main.py
main_py = read_text("backend/app/main.py")
if main_py and "cloud_credit_saver" not in main_py:
    errors.append("backend/app/main.py: cloud_credit_saver guard is missing")

# 3. Enforce mass mailing stays isolated from Resend free 100/day cap
send_engine = read_text("backend/app/services/send_engine.py")
if send_engine and "api.resend.com" in send_engine:
    errors.append("backend/app/services/send_engine.py: mass mailing must NEVER use Resend free tier")

# 4. Enforce universal rule files exist for all IDEs / AI agents
for rule_file in ["AGENTS.md", ".agents/AGENTS.md", ".cursorrules", ".github/copilot-instructions.md"]:
    content = read_text(rule_file)
    if rule_file in ("AGENTS.md", ".agents/AGENTS.md") and content and "Pause-Before-Harm" not in content:
        errors.append(f"{rule_file}: Rule 13 (Pause-Before-Harm) is missing")

if errors:
    print("LIMIT POLICY CHECK FAILED:")
    for err in errors:
        print(" -", err)
    sys.exit(1)

print("LIMIT POLICY CHECK PASSED (all universal free-tier guards intact)")
sys.exit(0)
