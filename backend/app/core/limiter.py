import os
import logging
import ipaddress
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from fastapi import Request

logger = logging.getLogger("talentops.limiter")

def _is_private_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str.strip())
        return ip.is_private or ip.is_loopback
    except Exception:
        return False

def get_client_ip(request: Request) -> str:
    """Extract the real client IP securely, preventing header spoofing while
    correctly supporting trusted reverse proxies (Cloudflare, Vercel, Render).
    """
    direct_ip = request.client.host if request.client else "127.0.0.1"

    # Only trust forwarding headers if the immediate peer is a private/loopback proxy
    # or if explicitly running behind an authoritative managed cloud proxy.
    is_proxied = _is_private_ip(direct_ip) or bool(
        os.getenv("RENDER") or os.getenv("VERCEL") or os.getenv("TRUST_PROXY_HEADERS")
    )

    if is_proxied:
        # 1. Cloudflare edge proxy provides the genuine visitor IP
        cf_ip = request.headers.get("cf-connecting-ip") or request.headers.get("CF-Connecting-IP")
        if cf_ip and cf_ip.strip():
            return cf_ip.strip()

        # 2. Vercel edge proxy sets x-vercel-forwarded-for to the original user's IP
        vercel_fwd = request.headers.get("x-vercel-forwarded-for")
        if vercel_fwd:
            candidate = vercel_fwd.split(",")[0].strip()
            if candidate:
                return candidate

        # 3. Render reverse proxy sets X-Real-IP
        real_ip = request.headers.get("x-real-ip") or request.headers.get("X-Real-IP")
        if real_ip and real_ip.strip():
            return real_ip.strip()

        # 4. Standard X-Forwarded-For chain
        fwd = request.headers.get("x-forwarded-for") or request.headers.get("X-Forwarded-For")
        if fwd:
            parts = [p.strip() for p in fwd.split(",") if p.strip()]
            if parts:
                return parts[0]

    return direct_ip

# A more robust key function that accounts for reverse proxies
def get_ip_address(request: Request) -> str:
    # Exempt CORS preflight OPTIONS from rate limiting by assigning a shared
    # "phantom" key that has its own generous bucket (won't eat real user quota).
    if request.method == "OPTIONS":
        return "__cors_preflight__"
    return get_client_ip(request)

from ..config import IS_PRODUCTION

# Support Upstash Redis or local memory storage
_redis_url = os.getenv("UPSTASH_REDIS_URL") or os.getenv("REDIS_URL", "").strip()

if IS_PRODUCTION:
    if not _redis_url:
        raise RuntimeError(
            "CRITICAL: Production requires distributed rate limiting via UPSTASH_REDIS_URL or REDIS_URL. "
            "Silent fallback to in-memory limiting across multiple workers is strictly forbidden in production."
        )
    try:
        limiter = Limiter(
            key_func=get_ip_address,
            default_limits=["600/minute"],        # 10 req/sec per real IP — generous for SPA
            application_limits=["3000/minute"],   # Global ceiling across all IPs
            storage_uri=_redis_url,
            enabled=True,
        )
        logger.info("🛡️ Distributed Rate Limiter connected to Upstash Redis: %s", _redis_url.split("@")[-1] if "@" in _redis_url else "active")
    except Exception as e:
        logger.critical("Failed to connect Rate Limiter to Redis in production: %s", e)
        raise RuntimeError(f"CRITICAL: Failed to initialize distributed Redis rate limiting in production: {e}")
else:
    if _redis_url:
        try:
            limiter = Limiter(
                key_func=get_ip_address,
                default_limits=["600/minute"],
                application_limits=["3000/minute"],
                storage_uri=_redis_url,
                enabled=True,
            )
            logger.info("🛡️ Distributed Rate Limiter connected to Upstash Redis: %s", _redis_url.split("@")[-1] if "@" in _redis_url else "active")
        except Exception as e:
            logger.warning("Failed to connect Rate Limiter to Redis (%s), falling back to in-memory in dev: %s", _redis_url, e)
            limiter = Limiter(
                key_func=get_ip_address,
                default_limits=["600/minute"],
                application_limits=["3000/minute"],
                enabled=True,
            )
    else:
        limiter = Limiter(
            key_func=get_ip_address,
            default_limits=["600/minute"],        # 10 req/sec per real IP — generous for SPA
            application_limits=["3000/minute"],   # Global ceiling across all IPs
            enabled=True,
        )


