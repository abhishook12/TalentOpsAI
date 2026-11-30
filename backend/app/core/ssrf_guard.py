"""
TalentOps AI — Server-Side Request Forgery (SSRF) Protection Engine.
Validates outbound URLs, resolving DNS and verifying that target IPs do not
collide with private networks, internal subnets, loopbacks, or cloud metadata services.
Includes defense against DNS rebinding, IPv4/IPv6 bypasses, and redirect chains.
"""

import socket
import ipaddress
import logging
from urllib.parse import urlparse, urljoin
from typing import Optional, Tuple, Dict, Any

logger = logging.getLogger("talentops.security.ssrf")

BLOCKED_IP_NETWORKS = [
    ipaddress.ip_network("127.0.0.0/8"),          # Loopback
    ipaddress.ip_network("10.0.0.0/8"),           # RFC 1918 Private
    ipaddress.ip_network("172.16.0.0/12"),        # RFC 1918 Private
    ipaddress.ip_network("192.168.0.0/16"),       # RFC 1918 Private
    ipaddress.ip_network("169.254.0.0/16"),       # Link-Local / AWS/GCP/Azure Metadata
    ipaddress.ip_network("100.64.0.0/10"),        # Carrier-Grade NAT
    ipaddress.ip_network("0.0.0.0/8"),            # Current network
    ipaddress.ip_network("224.0.0.0/4"),          # Multicast
    ipaddress.ip_network("240.0.0.0/4"),          # Reserved
    ipaddress.ip_network("::1/128"),              # IPv6 Loopback
    ipaddress.ip_network("fc00::/7"),             # IPv6 Unique Local
    ipaddress.ip_network("fe80::/10"),            # IPv6 Link-Local
    ipaddress.ip_network("::/128"),               # IPv6 Unspecified
]

BLOCKED_HOSTNAMES = {
    "localhost", "metadata", "instance-data", "metadata.google.internal",
    "metadata.internal", "vault", "consul", "kubernetes.default.svc"
}

BLOCKED_PORTS = {
    22,    # SSH
    25,    # SMTP
    53,    # DNS
    110,   # POP3
    143,   # IMAP
    2375,  # Docker Daemon
    2376,  # Docker TLS
    3306,  # MySQL
    5432,  # PostgreSQL
    6379,  # Redis
    8000,  # Local backend API
    8080,  # Alternate dev
    9200,  # Elasticsearch
    11211, # Memcached
    27017, # MongoDB
}


def parse_potential_ip(host: str) -> Optional[ipaddress.IPv4Address | ipaddress.IPv6Address]:
    """Parses standard, decimal, hex, or bracketed IPv4/IPv6 literals."""
    clean = host.strip("[]").strip()
    try:
        return ipaddress.ip_address(clean)
    except ValueError:
        pass

    # Detect decimal IP notation (e.g. 2130706433 -> 127.0.0.1)
    try:
        if clean.isdigit():
            val = int(clean)
            if 0 <= val <= 0xFFFFFFFF:
                return ipaddress.ip_address(val)
        if clean.startswith(("0x", "0X")):
            val = int(clean, 16)
            if 0 <= val <= 0xFFFFFFFF:
                return ipaddress.ip_address(val)
    except (ValueError, OverflowError):
        pass

    return None


def is_safe_ip(ip_str_or_obj: str | ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    """
    Verifies that an IP address is not private, loopback, link-local, multicast,
    or belonging to any cloud metadata / internal service network.
    Unmaps IPv4-mapped IPv6 addresses (::ffff:x.x.x.x) to verify the underlying IPv4 address.
    """
    try:
        if isinstance(ip_str_or_obj, (ipaddress.IPv4Address, ipaddress.IPv6Address)):
            ip = ip_str_or_obj
        else:
            ip = parse_potential_ip(str(ip_str_or_obj))
            if ip is None:
                ip = ipaddress.ip_address(str(ip_str_or_obj).strip().strip("[]"))

        # Unmap IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 -> 127.0.0.1)
        if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
            ip = ip.ipv4_mapped

        # Native Python RFC categorization checks
        if (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
        ):
            return False

        # Explicit subnet checks
        for network in BLOCKED_IP_NETWORKS:
            try:
                if ip in network:
                    return False
            except TypeError:
                continue

        return True
    except (ValueError, TypeError):
        return False


def is_safe_url(url: str, allow_custom_ports: bool = False) -> bool:
    """
    Validates that a URL is safe for server-side outbound requests.
    Enforces HTTP/HTTPS, blocks known internal hostnames and ports,
    and resolves DNS to ensure target IPs are publicly routable.
    """
    if not url or not isinstance(url, str):
        return False

    try:
        parsed = urlparse(url.strip())
        if parsed.scheme.lower() not in ("http", "https"):
            logger.warning("[SSRF_BLOCKED] Scheme '%s' is disallowed: %s", parsed.scheme, url)
            return False

        hostname = (parsed.hostname or "").lower().strip()
        if not hostname:
            return False

        # Port validation — block common internal infrastructure ports
        port = parsed.port
        if port is not None and not allow_custom_ports:
            if port in BLOCKED_PORTS:
                logger.warning("[SSRF_BLOCKED] Port %d is restricted: %s", port, url)
                return False

        if hostname in BLOCKED_HOSTNAMES or hostname.endswith((".local", ".internal", ".localhost", ".corp", ".lan")):
            logger.warning("[SSRF_BLOCKED] Hostname '%s' is forbidden: %s", hostname, url)
            return False

        # Literal / decimal / hex IP verification
        potential_ip = parse_potential_ip(hostname)
        if potential_ip is not None:
            if not is_safe_ip(potential_ip):
                logger.warning("[SSRF_BLOCKED] Literal IP '%s' is restricted: %s", potential_ip, url)
                return False
            return True

        # Resolve DNS to check all target IPs (guards against DNS rebinding & dual-stack bypasses)
        try:
            addr_info = socket.getaddrinfo(hostname, None, socket.AF_UNSPEC, socket.SOCK_STREAM)
            if not addr_info:
                return False

            for family, socktype, proto, canonname, sockaddr in addr_info:
                ip_resolved = sockaddr[0]
                if not is_safe_ip(ip_resolved):
                    logger.warning(
                        "[SSRF_BLOCKED] Resolved IP '%s' for host '%s' is in restricted range: %s",
                        ip_resolved, hostname, url
                    )
                    return False
        except socket.gaierror:
            # DNS resolution failure — cannot safely contact
            return False

        return True
    except Exception as e:
        logger.warning("[SSRF_ERROR] Validation error for %s: %s", url, e)
        return False


def validate_redirect_url(current_url: str, location_header: str) -> Optional[str]:
    """
    Resolves a redirect Location header against the current URL and strictly verifies
    that the target destination passes SSRF validation.
    Returns the resolved safe URL or None if unsafe/blocked.
    """
    if not location_header:
        return None

    try:
        target_url = urljoin(current_url, location_header.strip())
        if is_safe_url(target_url):
            return target_url
        logger.warning("[SSRF_REDIRECT_BLOCKED] Redirect from %s to %s rejected", current_url, target_url)
        return None
    except Exception as e:
        logger.warning("[SSRF_REDIRECT_ERROR] Failed to validate redirect from %s to %s: %s", current_url, location_header, e)
        return None

