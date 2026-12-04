# TalentOps AI — Production Security Deployment Checklist

This document outlines mandatory pre-deployment, deployment, and post-deployment security controls required before releasing TalentOps AI into a production environment.

---

## 1. Environment Variables & Secret Configuration

Production deployments must never rely on development defaults. The application includes a fail-fast runtime check in [backend/app/config.py](file:///c:/TalentOpsAI/backend/app/config.py) that terminates startup if any of the following requirements are not met:

| Environment Variable | Requirement | Recommended Generation / Value |
|---|---|---|
| `ENVIRONMENT` | Must be set to `production` | `production` |
| `JWT_SECRET` | Minimum 32 characters; cannot be default/placeholder | `openssl rand -hex 32` |
| `ADMIN_PASSWORD` | Minimum 12 characters; cannot be `1012`, `Password123!`, etc. | Strong password generated with `openssl rand -base64 16` |
| `DATABASE_URL` | Must point to a managed PostgreSQL cluster with TLS (`sslmode=require`) | `postgresql://user:pass@db-cluster.internal:5432/talentops?sslmode=require` |
| `SENTRY_DSN` | Valid production Sentry project DSN for error telemetry | `https://<public_key>@o<org>.ingest.sentry.io/<project_id>` |
| `ALLOW_INSECURE_COOKIES` | Must be unset or `false` in production | `false` |
| `DEV_AUTO_VERIFY` | Must be `false` in production | `false` |
| `VITE_API_BASE_URL` | Set to your canonical production API origin | `https://api.talentops.ai` |

> [!IMPORTANT]
> The backend will throw a `RuntimeError` on startup if `JWT_SECRET` or `ADMIN_PASSWORD` match any insecure development placeholder or if `DATABASE_URL` contains `localhost` or `127.0.0.1` while `ENVIRONMENT=production`.

---

## 2. Network & Transport Security (HTTPS / HSTS / Reverse Proxy)

1. **TLS / HTTPS Termination**:
   - Enforce HTTPS for all external traffic; HTTP traffic must redirect with `301 Moved Permanently`.
   - Use TLS 1.2 or TLS 1.3 only; disable SSLv3, TLS 1.0, and TLS 1.1.
2. **HSTS Preloading**:
   - The application automatically emits `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`. Ensure domain registration is submitted to the HSTS preload list once stable.
3. **Reverse Proxy & Header Forwarding**:
   - Configure Nginx / Cloudflare / Vercel to pass client IP via `X-Forwarded-For`.
   - Restrict port 8000 and database port 5432 to internal VPC / localhost only; do NOT expose port 8000 directly to the public internet.

---

## 3. Database Security & Access Lockdown

1. **PostgreSQL User Permissions**:
   - Run application connections under a dedicated application user, not the Postgres `postgres` superuser.
2. **Row-Level Security (RLS)**:
   - Run database startup migrations to enforce RLS policies across multi-tenant user tables (`RUN_STARTUP_MIGRATIONS=true` on initial launch).
3. **Automated Backup & Retention**:
   - Verify that automated continuous WAL archiving or daily automated snapshots are active on the PostgreSQL provider.

---

## 4. Admin Account & RBAC Safeguards

1. **Hardcoded Administrator Binding**:
   - The platform strictly binds `superadmin` privileges to `abhishekjadon824@gmail.com`.
   - Verify that the initial registration for `abhishekjadon824@gmail.com` is completed immediately after deployment to initialize the primary administrator record.
2. **Credential Rotation Protocol**:
   - If rotating `ADMIN_PASSWORD` or `JWT_SECRET`, deploy the updated secrets to the production environment manager and perform a graceful service restart.
3. **Debug & Bypass Lockdown**:
   - The `/bridge/auth-bypass` route automatically returns `404 Not Found` when `ENVIRONMENT=production`.
   - The `/test-auth/impersonate/*` route automatically returns `404 Not Found` when `ENVIRONMENT=production`.
   - API documentation routes (`/docs`, `/redoc`, `/openapi.json`) are automatically disabled when `ENVIRONMENT=production`.

---

## 5. Frontend & Browser Defense

1. **Content Security Policy (CSP)**:
   - Verify that all external scripts and styles originate exclusively from allowed CDN origins (`https://cdn.jsdelivr.net`, `https://fonts.googleapis.com`, `https://fonts.gstatic.com`).
   - `frame-ancestors 'none'` prevents any clickjacking or embedding in external iframes.
2. **Client-Side DOMPurify**:
   - All dynamic rich text rendering in campaigns and email previews must pass through `frontend/src/utils/sanitize.js`.
3. **Asset Immutability & Caching**:
   - Frontend static build artifacts in `dist/assets/` use immutable hashing with `Cache-Control: public, max-age=31536000, immutable`.

---

## 6. Post-Deployment Verification Smoke Test

Immediately following production deployment, run the following commands against your live production domain to verify security posture:

```bash
# 1. Verify all security headers are present
curl -I https://api.yourdomain.com/notifications/

# Expected headers in response:
# X-Content-Type-Options: nosniff
# X-Frame-Options: DENY
# Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
# Referrer-Policy: strict-origin-when-cross-origin
# Content-Security-Policy: default-src 'self' ... frame-ancestors 'none';
# Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()

# 2. Verify OpenAPI / Swagger is disabled (must return 404)
curl -s -o /dev/null -w "%{http_code}\n" https://api.yourdomain.com/docs
# Output: 404

# 3. Verify bypass endpoints are disabled (must return 404)
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://api.yourdomain.com/bridge/auth-bypass
# Output: 404

# 4. Verify unauthenticated access to protected routes is blocked (must return 401)
curl -s -o /dev/null -w "%{http_code}\n" https://api.yourdomain.com/campaigns/
# Output: 401
curl -s -o /dev/null -w "%{http_code}\n" https://api.yourdomain.com/harness/status
# Output: 401

# 5. Verify system health probe
curl -s https://api.yourdomain.com/health | jq .status
# Output: "healthy"
```
