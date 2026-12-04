"""Shared company-name normalization, fuzzy matching, email pattern, and search-ranking helpers.

Used across write paths (ingest, API create/update, migration backfill) and read paths
(PostgreSQL search, DuckDB/Parquet search, and UI badge classification).
"""
from __future__ import annotations

import os
import re
import unicodedata
from difflib import SequenceMatcher
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple

# Extendable legal suffix list (can be extended via TALENTOPS_EXTRA_LEGAL_SUFFIXES env var)
_DEFAULT_LEGAL_SUFFIXES = (
    "inc incorporated llc ltd limited corp corporation co company gmbh pvt plc lp llp sa ag "
    "sarl bv nv oy ab as kft doo sro sp zoo pty bhd sdn"
).split()
_EXTRA_SUFFIXES = [
    s.strip().casefold()
    for s in os.getenv("TALENTOPS_EXTRA_LEGAL_SUFFIXES", "").split(",")
    if s.strip()
]
LEGAL_SUFFIXES: frozenset[str] = frozenset(_DEFAULT_LEGAL_SUFFIXES + _EXTRA_SUFFIXES)

# Multi-word legal endings stripped before single-word suffixes
MULTIWORD_LEGAL_SUFFIXES: tuple[tuple[str, ...], ...] = (
    ("private", "limited"),
    ("public", "limited", "company"),
    ("proprietary", "limited"),
    ("pty", "ltd"),
    ("pvt", "ltd"),
    ("co", "ltd"),
    ("s", "a"),
    ("l", "l", "c"),
    ("l", "l", "p"),
    ("l", "p"),
)

# Meaningful industry nouns that distinguish distinct businesses with the same root word
DISTINCTIVE_COMPANY_TERMS: frozenset[str] = frozenset({
    "consulting", "consultancy", "technologies", "technology", "tech", "solutions",
    "systems", "services", "staffing", "recruiting", "recruitment", "ventures",
    "capital", "holdings", "partners", "analytics", "logistics", "healthcare",
    "medical", "therapeutics", "biotech", "financial", "insurance", "robotics",
    "security", "networks", "labs", "studios", "media", "software", "cloud",
})

FREE_EMAIL_DOMAINS: frozenset[str] = frozenset({
    "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.uk", "yahoo.fr",
    "yahoo.it", "yahoo.es", "yahoo.de", "yahoo.ca", "yahoo.co.in", "yahoo.co.jp",
    "yahoo.com.au", "yahoo.com.mx", "yahoo.com.br", "ymail.com", "rocketmail.com",
    "hotmail.com", "hotmail.co.uk", "hotmail.fr", "hotmail.es", "hotmail.de",
    "hotmail.it", "outlook.com", "outlook.co.uk", "live.com", "live.co.uk",
    "live.ca", "msn.com", "icloud.com", "me.com", "mac.com", "aol.com",
    "proton.me", "protonmail.com", "pm.me", "zoho.com", "gmx.com", "gmx.de",
    "mail.com", "email.com", "mail.ru", "inbox.ru", "bk.ru", "list.ru",
    "yandex.com", "yandex.ru", "fastmail.com", "comcast.net", "att.net",
    "sbcglobal.net", "verizon.net", "cox.net", "charter.net", "earthlink.net",
    "inbox.com", "verizonmail.com", "gmail.coms",
})

PLATFORM_AGGREGATOR_DOMAINS: frozenset[str] = frozenset({
    "linkedin.com", "indeed.com", "google.com", "facebook.com", "twitter.com", "x.com",
    "zoominfo.com", "apollo.io", "signalhire.com", "rocketreach.co", "glassdoor.com",
    "crunchbase.com", "hasdic.org", "wikipedia.org",
})

SUBDOMAIN_NOISE_PREFIXES: frozenset[str] = frozenset({
    "us", "uk", "eu", "ca", "au", "de", "in", "fr", "corp", "email", "mail",
    "info", "jobs", "careers", "hr", "admin", "support", "contact", "team",
    "sales", "marketing", "web", "app", "www", "portal", "my", "go",
})

COMMON_PUBLIC_TLDS: frozenset[str] = frozenset({
    "com", "net", "org", "edu", "gov", "mil", "int", "biz", "info", "name",
    "pro", "xyz", "tech", "cloud", "app", "dev", "team", "group", "solutions",
    "systems", "health", "capital", "ventures", "partners", "media", "digital",
    "works", "agency", "careers", "jobs", "talent", "consulting", "services",
    "software", "email", "store", "site", "space", "studio", "design", "online",
    "global", "world", "network", "live", "life", "care", "center", "club",
    "one", "plus", "zone", "mobi", "aero", "coop", "museum", "travel", "tel",
    "asia", "mobi", "today", "company", "engineering", "technology", "finance",
    "holdings", "recruiting", "staffing", "ventures", "security", "analytics",
})

PLACEHOLDER_EMAIL_DOMAINS: frozenset[str] = frozenset({
    "noemail.talentops", "unknown.com", "missing.local", "example.com", "test.com",
})

FORBIDDEN_COMPANY_DOMAINS: frozenset[str] = (
    FREE_EMAIL_DOMAINS | PLACEHOLDER_EMAIL_DOMAINS | PLATFORM_AGGREGATOR_DOMAINS
)


def is_forbidden_company_domain(value: Any) -> bool:
    """Return True if a domain or URL belongs to free webmail, placeholders, or social/aggregator platforms."""
    raw = str(value or "").strip().lower()
    if not raw:
        return False
    for d in FORBIDDEN_COMPANY_DOMAINS:
        if (
            raw == d
            or raw.endswith(f".{d}")
            or f"://{d}" in raw
            or f"domain={d}" in raw
            or f"/{d}" in raw
        ):
            return True
    return False

EMAIL_SYNTAX_RE = re.compile(
    r"^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$"
)


def _strip_accents(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def company_stem(value: Any) -> str:
    """Return normalized spaced stem with accents, punctuation, and legal suffixes removed."""
    raw = str(value or "").strip()
    if not raw:
        return ""
    text = _strip_accents(raw).casefold()
    # Collapse dot abbreviations like "P.L.C." / "L.L.C." / "S.A."
    text = re.sub(r"(?<=\w)\.(?=\w)", "", text)
    # Remove punctuation (& . , ' " - _ / ( ) etc.) into word tokens
    words = re.findall(r"[^\W_]+", text)
    while len(words) > 1:
        stripped = False
        for seq in MULTIWORD_LEGAL_SUFFIXES:
            n = len(seq)
            if len(words) > n and tuple(words[-n:]) == seq:
                words = words[:-n]
                stripped = True
                break
        if stripped:
            continue
        if words[-1] in LEGAL_SUFFIXES:
            words.pop()
            continue
        break
    return " ".join(words)


def company_key(value: Any) -> str:
    """Return compact normalized company key (all spaces removed)."""
    return company_stem(value).replace(" ", "")


def normalizeCompanyName(value: Any, compact: bool = False) -> str:
    """Shared company normalizer used across ingest, APIs, DB keys, and search.

    Examples:
        normalizeCompanyName("Fulfill Team Inc.") -> "fulfill team"
        normalizeCompanyName("Fulfill Team Inc.", compact=True) -> "fulfillteam"
        normalizeCompanyName("Fulfillteam", compact=True) -> "fulfillteam"
    """
    return company_key(value) if compact else company_stem(value)


normalize_company_name = normalizeCompanyName


def normalize_company_parts(value: Any) -> Dict[str, str]:
    """Return both normalized stem and compact key for a company string."""
    stem = company_stem(value)
    return {"stem": stem, "compact": stem.replace(" ", "")}


def strip_legal_suffix_display(value: Any) -> str:
    """Clean display version preserving title-like casing when needed."""
    raw = re.sub(r"\s+", " ", str(value or "")).strip()
    return raw


def clean_domain_value(value: Any) -> Optional[str]:
    """Extract clean registered domain from URL/domain string, returning None if invalid or free-mail."""
    if not value:
        return None
    s = str(value).strip().lower()
    if not s or "@" in s:
        if "@" in s:
            s = s.rsplit("@", 1)[-1]
        else:
            return None
    s = re.sub(r"^https?://", "", s)
    s = re.sub(r"^www\.", "", s)
    s = s.split("/")[0].split("?")[0].split("#")[0].split(":")[0].strip(" .;,")
    if not s or "." not in s or " " in s or len(s) > 253:
        return None
    labels = s.split(".")
    if any(not lbl or len(lbl) > 63 or not re.match(r"^[a-z0-9-]+$", lbl) for lbl in labels):
        return None
    if len(labels[-1]) < 2 or not labels[-1].isalpha():
        return None
    if s in FREE_EMAIL_DOMAINS or s in PLACEHOLDER_EMAIL_DOMAINS:
        return None
    return s


def extract_email_domain(email: Any) -> Optional[str]:
    """Return lowercase email domain part if structurally present."""
    if not email or "@" not in str(email):
        return None
    dom = str(email).strip().lower().rsplit("@", 1)[-1].strip(" .;,<>")
    return dom or None


def is_free_or_placeholder_domain(domain: Optional[str]) -> bool:
    if not domain:
        return True
    dom = str(domain).strip().lower()
    return dom in FREE_EMAIL_DOMAINS or dom in PLACEHOLDER_EMAIL_DOMAINS


def is_plausible_domain_tld(domain: Optional[str]) -> bool:
    """Return False for obvious OCR/scrape truncated TLDs such as .abm, .adm, .asso, .mana, .seni."""
    dom = clean_domain_value(domain)
    if not dom or "." not in dom:
        return False
    tld = dom.rsplit(".", 1)[-1].lower()
    if len(tld) == 2 and tld.isalpha():
        return True
    return tld in COMMON_PUBLIC_TLDS


def strip_subdomain_noise(domain: Optional[str]) -> Optional[str]:
    """Strip spurious email/regional subdomains (us.ibm.com -> ibm.com, corp.astreya.com -> astreya.com)."""
    dom = clean_domain_value(domain)
    if not dom:
        return None
    labels = dom.split(".")
    # Guard country-prefixed second-level domains like foo.co.uk or foo.com.au or government domains (.mil/.gov)
    if len(labels) >= 3 and labels[0] in SUBDOMAIN_NOISE_PREFIXES:
        tail = ".".join(labels[1:])
        tld = labels[-1]
        if tld in {"mil", "gov"} and labels[0] in {"us", "uk", "eu", "ca", "au"}:
            return dom
        if len(labels) == 3 and labels[1] in {"co", "com", "org", "net", "edu", "gov", "ac"}:
            return dom
        if not is_free_or_placeholder_domain(tail):
            return tail
    return dom


def registered_domain_apex(domain: Optional[str]) -> Optional[str]:
    """Return canonical apex comparison domain after stripping noise subdomains."""
    stripped = strip_subdomain_noise(domain)
    if not stripped:
        return None
    return stripped


def is_suspicious_domain_syntax(domain: Optional[str]) -> Optional[str]:
    """Detect synthetic/concatenated domain errors like *com.com, *net.com, local+company+com.com."""
    if not domain:
        return "missing_domain"
    dom = str(domain).strip().lower()
    if dom in PLACEHOLDER_EMAIL_DOMAINS:
        return "placeholder_domain"
    labels = dom.split(".")
    if len(labels) < 2 or len(labels[-1]) < 2:
        return "invalid_domain_tld"
    sld = labels[0]
    # Catches concatenated domains such as rayaldenfulfillteamcom.com, acmeinccom.com, foo-llccom.com
    if len(labels) == 2 and labels[1] in {"com", "net", "org", "io"}:
        if sld.endswith(("com", "net", "org")) and len(sld) >= 12 and not sld.endswith(("telecom", "intercom", "acom", "syscom", "dotcom", "satcom", "dicom")):
            return "concatenated_tld_domain"
    # Suspicious repeated TLD segments e.g. foo.com.com
    if len(labels) >= 3 and labels[-1] == labels[-2]:
        return "duplicate_tld_domain"
    return None


def trigram_similarity(a: str, b: str) -> float:
    a_s = f"  {a} "
    b_s = f"  {b} "
    if len(a_s) < 3 or len(b_s) < 3:
        return 1.0 if a == b else 0.0
    t1 = {a_s[i : i + 3] for i in range(len(a_s) - 2)}
    t2 = {b_s[i : i + 3] for i in range(len(b_s) - 2)}
    union = len(t1 | t2)
    return len(t1 & t2) / union if union else 0.0


def jaro_winkler_similarity(s1: str, s2: str) -> float:
    if s1 == s2:
        return 1.0
    len1, len2 = len(s1), len(s2)
    if len1 == 0 or len2 == 0:
        return 0.0
    max_dist = max(0, max(len1, len2) // 2 - 1)
    match = 0
    hash_s1 = [0] * len1
    hash_s2 = [0] * len2
    for i in range(len1):
        start = max(0, i - max_dist)
        end = min(len2, i + max_dist + 1)
        for j in range(start, end):
            if s1[i] == s2[j] and hash_s2[j] == 0:
                hash_s1[i] = 1
                hash_s2[j] = 1
                match += 1
                break
    if match == 0:
        return 0.0
    t = 0
    point = 0
    for i in range(len1):
        if hash_s1[i]:
            while hash_s2[point] == 0:
                point += 1
            if s1[i] != s2[point]:
                t += 1
            point += 1
    t //= 2
    jaro = (match / len1 + match / len2 + (match - t) / match) / 3.0
    prefix = 0
    for i in range(min(4, len1, len2)):
        if s1[i] == s2[i]:
            prefix += 1
        else:
            break
    return jaro + 0.1 * prefix * (1.0 - jaro)


def company_similarity(name_a: Any, name_b: Any) -> float:
    """Compute fuzzy similarity between two company names, guarding distinctive industry qualifiers."""
    stem_a = company_stem(name_a)
    stem_b = company_stem(name_b)
    if not stem_a or not stem_b:
        return 0.0
    key_a = stem_a.replace(" ", "")
    key_b = stem_b.replace(" ", "")
    if key_a == key_b:
        return 1.0

    # Prevent distinct entities like "Example Consulting" and "Example Technologies" from colliding
    tokens_a = set(stem_a.split())
    tokens_b = set(stem_b.split())
    qual_a = tokens_a & DISTINCTIVE_COMPANY_TERMS
    qual_b = tokens_b & DISTINCTIVE_COMPANY_TERMS
    if qual_a and qual_b and qual_a != qual_b:
        # Compare only if base tokens outside qualifiers differ marginally, never conflate different qualifiers
        if (tokens_a - qual_a) == (tokens_b - qual_b):
            return 0.45

    jw = jaro_winkler_similarity(key_a, key_b)
    tri = trigram_similarity(key_a, key_b)
    seq = SequenceMatcher(None, stem_a, stem_b).ratio()
    return round(max(jw, (jw * 0.55) + (tri * 0.25) + (seq * 0.20)), 4)


def person_name_parts(full_name: Any) -> Dict[str, str]:
    raw = _strip_accents(str(full_name or "")).casefold()
    tokens = [t for t in re.findall(r"[a-z0-9']+", raw) if t not in {"mr", "mrs", "ms", "dr", "jr", "sr", "ii", "iii"}]
    if not tokens:
        return {"first": "", "last": "", "full": ""}
    if len(tokens) == 1:
        return {"first": tokens[0], "last": "", "full": tokens[0]}
    return {"first": tokens[0], "last": tokens[-1], "full": " ".join(tokens)}


def person_name_similarity(name_a: Any, name_b: Any) -> float:
    pa = person_name_parts(name_a)
    pb = person_name_parts(name_b)
    if not pa["full"] or not pb["full"]:
        return 0.0
    if pa["full"] == pb["full"]:
        return 1.0
    jw = jaro_winkler_similarity(pa["full"].replace(" ", ""), pb["full"].replace(" ", ""))
    tri = trigram_similarity(pa["full"], pb["full"])
    return round(max(jw, tri), 4)


def infer_last_name_from_email(
    first_name: str,
    email: Optional[str],
    peer_last_names: Optional[Iterable[str]] = None,
) -> Tuple[Optional[str], Optional[str]]:
    """Infer missing last name from email local-part when unambiguous.

    Returns (inferred_last_name_titlecase, reason) or (None, None).
    """
    if not first_name or not email or "@" not in email:
        return None, None
    first = re.sub(r"[^a-z]", "", _strip_accents(first_name).lower())
    if len(first) < 2:
        return None, None
    local = email.strip().lower().split("@", 1)[0]
    local_alpha = re.sub(r"[^a-z._-]", "", local)

    # 1. Explicit delimiter patterns: first.last or first_last or first-last
    for sep in (".", "_", "-"):
        if sep in local_alpha:
            parts = [p for p in local_alpha.split(sep) if p and p.isalpha()]
            if len(parts) == 2:
                if parts[0] == first and len(parts[1]) >= 2:
                    return parts[1].capitalize(), f"email_delimiter_{sep}"
                if parts[0] == first[0] and len(parts[1]) >= 3:
                    # Only auto-infer from f.last if verified against peers or clear surname length
                    if peer_last_names and any(p.lower() == parts[1] for p in peer_last_names):
                        return parts[1].capitalize(), "email_initial_peer_match"

    # 2. Compact patterns (e.g. "talden" -> first initial "t" + peer surname "alden", or "thomasalden")
    clean_local = re.sub(r"[^a-z]", "", local)
    if clean_local.startswith(first) and len(clean_local) > len(first) + 2:
        remainder = clean_local[len(first) :]
        if peer_last_names:
            for p_last in peer_last_names:
                pl = re.sub(r"[^a-z]", "", p_last.lower())
                if pl and pl == remainder:
                    return p_last.strip().capitalize(), "email_first_plus_peer_last"

    if clean_local.startswith(first[0]) and len(clean_local) >= 4:
        remainder = clean_local[1:]
        if peer_last_names:
            for p_last in peer_last_names:
                pl = re.sub(r"[^a-z]", "", p_last.lower())
                if len(pl) >= 3 and pl == remainder:
                    return p_last.strip().capitalize(), "email_initial_plus_peer_last"

    return None, None


def detect_pattern_from_pairs(pairs: Iterable[Tuple[str, str]], domain: Optional[str] = None) -> Optional[str]:
    """Detect dominant corporate email pattern ('first.last', 'flast', 'first_last', 'first', 'f.last', 'firstl') from (name, email) pairs."""
    counts: Dict[str, int] = {}
    dom_filter = domain.lower().strip() if domain else None
    for name, email in pairs:
        if not name or not email or "@" not in email:
            continue
        local, dom = email.strip().lower().split("@", 1)
        if dom_filter and dom != dom_filter:
            continue
        parts = person_name_parts(name)
        first, last = parts["first"], parts["last"]
        if not first or not last:
            continue
        f_clean = re.sub(r"[^a-z]", "", first)
        l_clean = re.sub(r"[^a-z]", "", last)
        if not f_clean or not l_clean:
            continue
        pat = None
        if local == f"{f_clean}.{l_clean}":
            pat = "first.last"
        elif local == f"{f_clean[0]}{l_clean}":
            pat = "flast"
        elif local == f"{f_clean[0]}.{l_clean}":
            pat = "f.last"
        elif local == f"{f_clean}_{l_clean}":
            pat = "first_last"
        elif local == f"{f_clean}{l_clean}":
            pat = "firstlast"
        elif local == f"{f_clean}{l_clean[0]}":
            pat = "firstl"
        elif local == f_clean:
            pat = "first"
        if pat:
            counts[pat] = counts.get(pat, 0) + 1
    if not counts:
        return None
    # Deterministic priority break on ties
    priority = {"first.last": 7, "flast": 6, "first_last": 5, "f.last": 4, "firstlast": 3, "firstl": 2, "first": 1}
    return max(counts.keys(), key=lambda k: (counts[k], priority.get(k, 0)))


def format_email_by_pattern(name: str, domain: str, pattern: str = "first.last") -> Optional[str]:
    """Format a suggested email given person name, corporate domain, and pattern."""
    clean_dom = clean_domain_value(domain)
    if not clean_dom or not name:
        return None
    parts = person_name_parts(name)
    first = re.sub(r"[^a-z]", "", parts["first"])
    last = re.sub(r"[^a-z]", "", parts["last"])
    if not first:
        return None
    pat = (pattern or "first.last").strip().lower().replace("{", "").replace("}", "")
    if pat in ("first.last",) and last:
        return f"{first}.{last}@{clean_dom}"
    if pat in ("flast", "f_last_compact", "first_initial_last") and last:
        return f"{first[0]}{last}@{clean_dom}"
    if pat in ("f.last",) and last:
        return f"{first[0]}.{last}@{clean_dom}"
    if pat in ("f_last",) and last:
        return f"{first[0]}_{last}@{clean_dom}"
    if pat in ("first_last",) and last:
        return f"{first}_{last}@{clean_dom}"
    if pat in ("firstlast",) and last:
        return f"{first}{last}@{clean_dom}"
    if pat in ("firstl", "first_l") and last:
        return f"{first}{last[0]}@{clean_dom}"
    if pat == "first" or not last:
        return f"{first}@{clean_dom}"
    return f"{first}.{last}@{clean_dom}"


def _all_record_emails(row: Dict[str, Any]) -> List[str]:
    raw_vals: List[Any] = [
        row.get("email"), row.get("email2"), row.get("email3"), row.get("email4"),
    ]
    all_e = row.get("all_emails")
    if isinstance(all_e, (list, tuple, set)):
        raw_vals.extend(all_e)
    alt_e = row.get("alternate_emails")
    if isinstance(alt_e, str) and alt_e.strip():
        raw_vals.extend(re.split(r"[,\n;|\"\[\]]+", alt_e))
    out: List[str] = []
    seen: Set[str] = set()
    for v in raw_vals:
        s = str(v or "").strip().lower()
        if s and "@" in s and s not in seen:
            seen.add(s)
            out.append(s)
    return out


def search_match_detailed(
    row: Dict[str, Any],
    query: str,
    company_aliases: Optional[Iterable[str]] = None,
) -> Tuple[str, List[str], str]:
    """Classify match tier, exact matched fields, and human-readable explanation for UI tooltips.

    Returns: (match_tier, matched_fields, explanation)
      - match_tier in {"EXACT", "STRONG", "FUZZY"}
      - matched_fields subset of ["EMAIL", "DOMAIN", "COMPANY", "NAME", "TITLE", "METADATA"]
    """
    q_raw = (query or "").strip()
    q = q_raw.casefold()
    if not q:
        return "FUZZY", [], "Matched active filter criteria"

    comp_obj = row.get("company") if isinstance(row.get("company"), dict) else {}
    company_name = str(
        comp_obj.get("canonical_name")
        or comp_obj.get("company_name")
        or row.get("company_name")
        or ""
    ).strip()
    company_raw = str(row.get("company_name_raw") or "").strip()
    company_domain = (
        clean_domain_value(comp_obj.get("primary_domain"))
        or clean_domain_value(row.get("company_domain"))
        or ""
    )
    name_val = str(row.get("recruiter_name") or "").strip()
    title_val = str(row.get("title") or row.get("specialization") or "").strip()
    emails = _all_record_emails(row)
    email_domains = {e.rsplit("@", 1)[1] for e in emails if "@" in e}
    email_status = str(row.get("email_status") or "").strip().lower()
    is_incomplete_name = bool(name_val) and " " not in name_val.strip()

    is_at_domain = q.startswith("@")
    is_domain_like = ("." in q.lstrip("@") and "@" not in q.lstrip("@") and " " not in q)
    is_email_query = ("@" in q and not is_at_domain and "." in q.split("@", 1)[1])
    domain_target = q.lstrip("@")

    # ── 1. EXACT tier checks (matching field itself must match strictly) ──
    exact_fields: List[str] = []
    reasons: List[str] = []

    if is_email_query:
        if q in emails:
            exact_fields.append("email")
            reasons.append(f"Exact email match ({q})")
    elif is_at_domain or is_domain_like:
        if domain_target in email_domains:
            exact_fields.append("email_domain")
            reasons.append(f"Exact email domain match (@{domain_target})")
        if company_domain and domain_target == company_domain:
            exact_fields.append("company_domain")
            reasons.append(f"Exact company primary domain ({company_domain})")
    else:
        if name_val and q == name_val.casefold() and not is_incomplete_name:
            exact_fields.append("name")
            reasons.append(f"Exact name match ({name_val})")
        if company_name and q == company_name.casefold():
            exact_fields.append("company")
            reasons.append(f"Exact company match ({company_name})")
        q_key = company_key(q)
        c_key = str(comp_obj.get("normalized_key") or row.get("company_normalized_key") or company_key(company_name))
        if q_key and c_key and q_key == c_key and "company" not in exact_fields:
            exact_fields.append("company")
            reasons.append(f"Canonical company key match ('{company_name or c_key}')")
        alias_pool = list(company_aliases or []) + ([company_raw] if company_raw else []) + list(comp_obj.get("aliases") or [])
        if q_key and any(company_key(a) == q_key for a in alias_pool if a) and "company" not in exact_fields:
            exact_fields.append("company_alias")
            reasons.append("Matched known company alias")
        if title_val and q == title_val.casefold():
            exact_fields.append("title")
            reasons.append(f"Exact title match ({title_val})")

    # Note: If record has incomplete name and search was for exact full name, don't promote to EXACT;
    # if matched strictly on company or domain, EXACT applies strictly to that field and we keep explanation clear.
    if exact_fields:
        if email_status in {"suspicious", "invalid", "domain_mismatch"} and "company_domain" in exact_fields and "email_domain" not in exact_fields:
            reasons.append("Note: primary email is flagged")
        return "EXACT", _canonical_field_labels(exact_fields), "; ".join(reasons)

    # ── 2. STRONG tier: prefix / substring / token containment ──
    strong_fields: List[str] = []
    strong_reasons: List[str] = []
    q_key = company_key(q)
    c_key = str(comp_obj.get("normalized_key") or row.get("company_normalized_key") or company_key(company_name))

    if is_at_domain or is_domain_like:
        if any(domain_target in d for d in email_domains):
            strong_fields.append("email_domain")
            strong_reasons.append(f"Partial domain match in email (@{domain_target})")
        if company_domain and domain_target in company_domain:
            strong_fields.append("company_domain")
            strong_reasons.append(f"Partial domain match in company website ({company_domain})")
    else:
        if name_val and (q in name_val.casefold() or (is_incomplete_name and q == name_val.casefold())):
            strong_fields.append("name")
            strong_reasons.append(f"Name contains '{q_raw}'")
        if any(q in e for e in emails):
            strong_fields.append("email")
            strong_reasons.append(f"Email contains '{q_raw}'")
        if (company_name and q in company_name.casefold()) or (q_key and c_key and len(q_key) >= 3 and q_key in c_key):
            strong_fields.append("company")
            strong_reasons.append(f"Company key contains '{company_stem(q_raw) or q_raw}'")
        if company_domain and len(q_key) >= 3 and q_key in company_domain.replace(".", ""):
            strong_fields.append("company_domain")
            strong_reasons.append(f"Company domain '{company_domain}' matches query")
        if title_val and q in title_val.casefold():
            strong_fields.append("title")
            strong_reasons.append(f"Title contains '{q_raw}'")

    if strong_fields:
        return "STRONG", _canonical_field_labels(strong_fields), "; ".join(strong_reasons)

    # ── 3. FUZZY tier: similarity score across name / company / domain / title ──
    fuzzy_candidates: List[Tuple[float, str, str]] = []
    if company_name:
        csim = company_similarity(q_raw, company_name)
        if csim >= 0.72:
            fuzzy_candidates.append((csim, "company", f"Fuzzy company similarity ({int(round(csim * 100))}%) to '{company_name}'"))
    if company_domain and len(q_key) >= 3:
        dom_stem = company_domain.split(".")[0]
        dsim = jaro_winkler_similarity(q_key, dom_stem)
        if dsim >= 0.78:
            fuzzy_candidates.append((dsim, "company_domain", f"Fuzzy domain similarity ({int(round(dsim * 100))}%) to '{company_domain}'"))
    if name_val:
        nsim = person_name_similarity(q_raw, name_val)
        if nsim >= 0.74:
            fuzzy_candidates.append((nsim, "name", f"Fuzzy name similarity ({int(round(nsim * 100))}%) to '{name_val}'"))
    if title_val and len(q) >= 4:
        tsim = jaro_winkler_similarity(q, title_val.casefold())
        if tsim >= 0.78:
            fuzzy_candidates.append((tsim, "title", f"Fuzzy title similarity ({int(round(tsim * 100))}%)"))

    fuzzy_candidates.sort(key=lambda x: x[0], reverse=True)
    if fuzzy_candidates:
        fields = _canonical_field_labels([f for _, f, _ in fuzzy_candidates[:2]])
        explanation = "; ".join(r for _, _, r in fuzzy_candidates[:2])
        return "FUZZY", fields, explanation

    return "FUZZY", _canonical_field_labels(["metadata"]), "Matched via extended profile metadata or filter criteria"


_FIELD_LABEL_MAP = {
    "email_domain": "DOMAIN",
    "company_domain": "DOMAIN",
    "email": "EMAIL",
    "company": "COMPANY",
    "company_alias": "COMPANY",
    "name": "NAME",
    "title": "TITLE",
    "metadata": "METADATA",
}


def _canonical_field_labels(fields):
    """Normalize lowercase internal field names to canonical uppercase labels for API consumers."""
    seen = []
    for f in fields:
        label = _FIELD_LABEL_MAP.get(f, f.upper())
        if label not in seen:
            seen.append(label)
    return seen



def search_match(
    row: Dict[str, Any],
    query: str,
    company_aliases: Optional[Iterable[str]] = None,
) -> Tuple[str, List[str]]:
    """Backward-compatible 2-tuple wrapper returning (match_tier, matched_fields)."""
    tier, fields, _ = search_match_detailed(row, query, company_aliases=company_aliases)
    return tier, fields
