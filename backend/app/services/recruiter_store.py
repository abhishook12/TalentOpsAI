"""
RecruiterStore: Unified query engine using DuckDB over Parquet files.
Provides search, filter, pagination, and count methods that mirror
the existing SQLAlchemy-based queries but read from compressed Parquet.

The site sees ONE unified dataset regardless of storage backend.
"""
import os
import re
import gzip
import json
import logging
import threading
import time
from typing import Optional, List, Dict, Any, Tuple
from pathlib import Path
from ..utils.state_normalizer import ABBR_MAP

VALID_US_STATE_CODES = set(ABBR_MAP.keys())

logger = logging.getLogger("recruiter_store")

# Use an absolute path relative to this file's location to ensure it works on both Windows and Linux
BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PARQUET_DIR = os.environ.get("PARQUET_DIR", os.path.join(BASE_DIR, "data"))

# Fallback to /tmp in read-only serverless environments (like Vercel/AWS Lambda)
try:
    os.makedirs(PARQUET_DIR, exist_ok=True)
    test_file = os.path.join(PARQUET_DIR, '.test_write')
    with open(test_file, 'w') as f:
        f.write('1')
except OSError:
    PARQUET_DIR = "/tmp/talentops_data"
    os.makedirs(PARQUET_DIR, exist_ok=True)

def _find_parquet_file() -> str:
    candidates = [
        os.environ.get("PARQUET_PATH", ""),
        os.path.join(PARQUET_DIR, "recruiters_full.parquet"),
        os.path.join(BASE_DIR, "data", "recruiters_full.parquet"),
        os.path.join(BASE_DIR, "backend", "data", "recruiters_full.parquet"),
        os.path.join(os.getcwd(), "data", "recruiters_full.parquet"),
        os.path.join(os.getcwd(), "backend", "data", "recruiters_full.parquet"),
        os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "data", "recruiters_full.parquet")),
        os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "backend", "data", "recruiters_full.parquet")),
        "data/recruiters_full.parquet",
        "backend/data/recruiters_full.parquet",
    ]
    for c in candidates:
        if c and os.path.exists(c):
            return os.path.abspath(c)
    return os.path.join(PARQUET_DIR, "recruiters_full.parquet")

PARQUET_FILE = _find_parquet_file()


def _find_local_recruiter_archive_shards() -> List[str]:
    """Return local archive shards that contain recruiter rows.

    Archive storage contains several entity types, so filenames alone are not a
    safe discriminator. Inspecting one JSONL record keeps the fallback local,
    deterministic, and prevents a company/staging shard from being exposed as
    the recruiter dataset when the Parquet mirror is damaged.
    """
    archive_dir = Path(PARQUET_DIR) / "archive_shards"
    if not archive_dir.exists():
        return []

    candidates = sorted(
        archive_dir.glob("*.jsonl.gz"),
        key=lambda path: path.stat().st_mtime,
        reverse=True,
    )
    shards = []
    for candidate in candidates:
        try:
            with gzip.open(candidate, "rt", encoding="utf-8") as handle:
                first_line = next((line for line in handle if line.strip()), "")
            first_row = json.loads(first_line) if first_line else {}
            if (
                isinstance(first_row, dict)
                and "recruiter_id" in first_row
                and "recruiter_name" in first_row
                and "company_id" in first_row
            ):
                shards.append(str(candidate.resolve()))
        except (OSError, EOFError, UnicodeDecodeError, json.JSONDecodeError):
            continue
    return shards

METRO_HUBS = {
    "SF_BAY_AREA": {
        "name": "San Francisco Bay Area",
        "states": ["CA"],
        "cities": ["san francisco", "san jose", "oakland", "palo alto", "sunnyvale", "mountain view", "santa clara", "fremont", "berkeley", "san mateo", "redwood city", "cupertino", "menlo park", "pleasanton", "walnut creek", "san bruno", "santa cruz"]
    },
    "NYC_TRI_STATE": {
        "name": "New York Tri-State Metro",
        "states": ["NY", "NJ", "CT"],
        "cities": ["new york", "new york city", "nyc", "brooklyn", "manhattan", "queens", "jersey city", "hoboken", "stamford", "white plains", "newark", "princeton", "morristown", "greenwich", "bronx", "staten island"]
    },
    "SEATTLE_METRO": {
        "name": "Seattle–Bellevue Tech Hub",
        "states": ["WA"],
        "cities": ["seattle", "bellevue", "redmond", "kirkland", "renton", "bothell", "tacoma", "everett"]
    },
    "TEXAS_TRIANGLE": {
        "name": "Texas Innovation Triangle",
        "states": ["TX"],
        "cities": ["austin", "dallas", "houston", "fort worth", "plano", "irving", "arlington", "san antonio", "frisco", "richardson", "the woodlands", "round rock"]
    },
    "RESEARCH_TRIANGLE": {
        "name": "Research Triangle & Charlotte",
        "states": ["NC"],
        "cities": ["raleigh", "durham", "chapel hill", "cary", "charlotte", "morrisville", "greensboro", "winston-salem", "research triangle park", "wake forest"]
    },
    "GREATER_BOSTON": {
        "name": "Greater Boston Biotech & Tech",
        "states": ["MA"],
        "cities": ["boston", "cambridge", "waltham", "somerville", "quincy", "newton", "burlington", "framingham", "worcester", "lexington"]
    },
    "CHICAGO_METRO": {
        "name": "Greater Chicago Metro",
        "states": ["IL"],
        "cities": ["chicago", "naperville", "evanston", "schaumburg", "oak brook", "downers grove", "rosemont", "aurora", "deerfield"]
    },
    "DMV_CAPITAL": {
        "name": "Washington DC Capital Metro",
        "states": ["DC", "VA", "MD"],
        "cities": ["washington", "arlington", "alexandria", "bethesda", "reston", "mclean", "tysons", "herndon", "silver spring", "rockville", "fairfax", "vienna", "annapolis"]
    }
}

# Lazy import duckdb — only when needed
_duckdb = None
def _get_duckdb():
    global _duckdb
    if _duckdb is None:
        import duckdb
        _duckdb = duckdb
    return _duckdb


def safe_duckdb_connect(memory_limit: Optional[str] = None, threads: Optional[int] = None, read_only: bool = False):
    """
    Spawns a resource-managed DuckDB connection with disk-spill support to prevent
    OOM errors on large Parquet dataset operations while respecting container memory limits.
    """
    duckdb = _get_duckdb()
    is_render = bool(os.getenv("RENDER") or os.getenv("RENDER_SERVICE_ID") or os.getenv("IS_PRODUCTION", "false").lower() == "true")
    
    if memory_limit is None:
        memory_limit = "128MB" if is_render else "2GB"
    if threads is None:
        threads = 1 if is_render else 2

    con = duckdb.connect(":memory:", read_only=read_only)
    try:
        con.execute(f"SET memory_limit='{memory_limit}';")
        con.execute(f"SET threads={threads};")
        con.execute("SET preserve_insertion_order=false;")
        import tempfile
        spill_dir = os.path.join(tempfile.gettempdir(), "duckdb_spill").replace("\\", "/")
        os.makedirs(spill_dir, exist_ok=True)
        con.execute(f"SET temp_directory='{spill_dir}';")
    except Exception as pragma_err:
        logger.debug("safe_duckdb_connect config note: %s", pragma_err)
    return con


def _parse_boolean_search(query: str, fields: Optional[List[str]] = None) -> Tuple[str, List[Any]]:
    """Parse boolean search expressions with AND, OR, NOT, parentheses, and quoted strings into DuckDB SQL."""
    if fields is None:
        fields = ['recruiter_name', 'email', 'email2', 'email3', 'email4', 'alternate_emails', 'phone', 'phone2', 'phone3', 'phone4', 'alternate_phones', 'specialization', 'normalized_city', 'company_id', 'title', 'notes']
    
    raw_tokens = re.findall(r'(\bAND\b|\bOR\b|\bNOT\b|[()]|\"[^\"]+\"|[^\s()]+)', query.strip())
    if not raw_tokens:
        return "", []

    params = []
    sql_parts = []
    prev_was_term = False

    def term_to_sql(term):
        clean = term.strip('"').strip("'").lower()
        sub = " OR ".join([f"LOWER(COALESCE(CAST({f} AS VARCHAR), '')) LIKE ?" for f in fields])
        return f"({sub})", [f"%{clean}%" for _ in fields]

    for t in raw_tokens:
        upper_t = t.upper()
        if upper_t in ('AND', 'OR', 'NOT'):
            sql_parts.append(upper_t)
            prev_was_term = False
        elif t == '(':
            if prev_was_term:
                sql_parts.append('AND')
            sql_parts.append('(')
            prev_was_term = False
        elif t == ')':
            sql_parts.append(')')
            prev_was_term = True
        else:
            if prev_was_term:
                sql_parts.append('AND')
            sub_sql, sub_params = term_to_sql(t)
            sql_parts.append(sub_sql)
            params.extend(sub_params)
            prev_was_term = True

    return " ".join(sql_parts), params

STATE_NAME_TO_CODE = {
    'alabama': 'AL', 'alaska': 'AK', 'arizona': 'AZ', 'arkansas': 'AR', 'california': 'CA',
    'colorado': 'CO', 'connecticut': 'CT', 'delaware': 'DE', 'florida': 'FL', 'georgia': 'GA',
    'hawaii': 'HI', 'idaho': 'ID', 'illinois': 'IL', 'indiana': 'IN', 'iowa': 'IA',
    'kansas': 'KS', 'kentucky': 'KY', 'louisiana': 'LA', 'maine': 'ME', 'maryland': 'MD',
    'massachusetts': 'MA', 'michigan': 'MI', 'minnesota': 'MN', 'mississippi': 'MS', 'missouri': 'MO',
    'montana': 'MT', 'nebraska': 'NE', 'nevada': 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ',
    'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', 'ohio': 'OH',
    'oklahoma': 'OK', 'oregon': 'OR', 'pennsylvania': 'PA', 'rhode island': 'RI', 'south carolina': 'SC',
    'south dakota': 'SD', 'tennessee': 'TN', 'texas': 'TX', 'utah': 'UT', 'vermont': 'VT',
    'virginia': 'VA', 'washington': 'WA', 'west virginia': 'WV', 'wisconsin': 'WI', 'wyoming': 'WY',
    'dc': 'DC', 'district of columbia': 'DC'
}

SPECIALIZATION_KEYWORDS = {
    'tech': 'Information Technology', 'technology': 'Information Technology', 'software': 'Information Technology',
    'it': 'Information Technology', 'cloud': 'Information Technology', 'devops': 'Information Technology',
    'healthcare': 'Healthcare & Nursing', 'nursing': 'Healthcare & Nursing', 'nurse': 'Healthcare & Nursing',
    'medical': 'Healthcare & Nursing', 'pharma': 'Healthcare & Nursing', 'biotech': 'Healthcare & Nursing',
    'finance': 'Finance & Accounting', 'accounting': 'Finance & Accounting', 'accountant': 'Finance & Accounting',
    'cpa': 'Finance & Accounting', 'banking': 'Finance & Accounting',
    'engineering': 'Engineering & Manufacturing', 'manufacturing': 'Engineering & Manufacturing', 'mechanical': 'Engineering & Manufacturing',
    'sales': 'Sales & Marketing', 'marketing': 'Sales & Marketing',
    'hr': 'Human Resources', 'human resources': 'Human Resources',
    'legal': 'Legal & Compliance', 'operations': 'Operations & Supply Chain', 'logistics': 'Operations & Supply Chain'
}

def parse_smart_natural_query(query: str) -> Dict[str, Any]:
    """
    Parses natural language intent from search strings.
    E.g. 'Senior tech recruiters in Texas with verified phones' ->
         {
             'state': 'TX',
             'has_phone': True,
             'seniority_level': 'Senior',
             'specialization': 'Information Technology',
             'remaining_search': 'recruiters'
         }
    """
    if not query:
        return {}
        
    extracted = {
        "state": None,
        "has_phone": None,
        "seniority_level": None,
        "specialization": None,
        "remaining_search": query
    }
    
    working_q = query.strip()
    
    # 1. Phone requirement
    phone_pattern = r'\b(?:with|having|has)\s+(?:verified\s+)?phone(?:s)?\b|\bphone\s+verified\b|\bwith\s+phone\b'
    if re.search(phone_pattern, working_q, re.IGNORECASE):
        extracted["has_phone"] = True
        working_q = re.sub(phone_pattern, '', working_q, flags=re.IGNORECASE)
        
    # 2. State mentions
    st_code_match = re.search(r'\b(?:in|from|based in)\s+([A-Za-z]{2})\b', working_q, re.IGNORECASE)
    if st_code_match and st_code_match.group(1).upper() in STATE_NAME_TO_CODE.values():
        extracted["state"] = st_code_match.group(1).upper()
        working_q = working_q[:st_code_match.start()] + ' ' + working_q[st_code_match.end():]
    else:
        for full_name, code in STATE_NAME_TO_CODE.items():
            st_name_pat = rf'\b(?:in|from|based in)\s+{full_name}\b|\b{full_name}\b'
            if re.search(st_name_pat, working_q, re.IGNORECASE):
                extracted["state"] = code
                working_q = re.sub(st_name_pat, '', working_q, flags=re.IGNORECASE)
                break
                
    # 3. Seniority
    seniority_map = {
        'senior': 'Senior', 'lead': 'Lead', 'principal': 'Principal',
        'director': 'Director', 'executive': 'Executive', 'vp': 'VP',
        'head': 'Head', 'manager': 'Manager'
    }
    for kw, val in seniority_map.items():
        sen_pat = rf'\b{kw}\b'
        if re.search(sen_pat, working_q, re.IGNORECASE):
            extracted["seniority_level"] = val
            working_q = re.sub(sen_pat, '', working_q, flags=re.IGNORECASE)
            break
            
    # 4. Specialization keywords
    for kw, spec_val in SPECIALIZATION_KEYWORDS.items():
        spec_pat = rf'\b{kw}\b'
        if re.search(spec_pat, working_q, re.IGNORECASE):
            extracted["specialization"] = spec_val
            working_q = re.sub(spec_pat, '', working_q, flags=re.IGNORECASE)
            break
            
    working_q = re.sub(r'\s+', ' ', working_q).strip()
    working_q = re.sub(r'^(?:recruiters|recruiter|contacts|leads|people|sourcers)\s*', '', working_q, flags=re.IGNORECASE).strip()
    extracted["remaining_search"] = working_q if working_q else None
    
    return extracted



class RecruiterStore:
    """
    In-memory DuckDB-backed query engine for recruiter data stored in Parquet.
    Falls back to PostgreSQL if Parquet is unavailable.
    """

    def __init__(self):
        self._conn = None
        self._lock = threading.Lock()
        self._loaded = False
        self._record_count = 0
        self._company_count = 0
        self._last_load_time = None
        self._last_error = None
        self._email_cache: Dict[str, bool] = {}

    def _ensure_loaded(self):
        """Load Parquet into DuckDB if not already loaded, or if local file changed."""
        # If already loaded and using httpfs (no local file), verify connection is still alive
        if self._loaded and self._conn is not None:
            try:
                self._conn.execute("SELECT 1")
                if not os.path.exists(PARQUET_FILE):
                    return
            except Exception:
                logger.warning("DuckDB connection was closed/lost; resetting connection for store reload")
                try:
                    self._conn.close()
                except Exception:
                    pass
                self._conn = None
                self._loaded = False

        current_mtime = 0
        try:
            current_mtime = os.path.getmtime(PARQUET_FILE)
        except OSError:
            pass
            
        if self._loaded and self._conn is not None and getattr(self, '_last_mtime', -1) == current_mtime:
            return
            
        if not self._lock.acquire(timeout=15.0):
            logger.warning("Timeout acquiring RecruiterStore lock. Parquet load may be in progress.")
            if not self._conn and not self._loaded:
                raise Exception("Database is currently initializing (downloading Parquet). Please try again in 30 seconds.")
            return

        try:
            # Re-check inside lock for TOCTOU safety
            if self._loaded and self._conn is not None and not os.path.exists(PARQUET_FILE):
                return

            current_mtime = 0
            try:
                current_mtime = os.path.getmtime(PARQUET_FILE)
            except OSError:
                pass
                
            if self._loaded and self._conn is not None and getattr(self, '_last_mtime', -1) == current_mtime:
                return
                
            self._load()
            self._last_mtime = current_mtime
        finally:
            self._lock.release()

    def _get_table_columns(self) -> set:
        """Return cached set of column names in the loaded DuckDB recruiters table."""
        cols = getattr(self, "_cached_columns", None)
        if cols is not None:
            return cols
        try:
            with self._lock:
                if self._conn is not None:
                    cols = {r[0] for r in self._conn.execute("DESCRIBE recruiters").fetchall()}
                    self._cached_columns = cols
                    return cols
        except Exception:
            pass
        return set()

    @staticmethod
    def _build_seniority_fallback_clause(seniority_level: str) -> Tuple[str, List[str]]:
        """Map seniority filter to title/specialization LIKE clauses when Parquet lacks seniority_level."""
        key = seniority_level.strip().lower()
        keyword_map = {
            "executive": ["%director%", "%vp%", "%vice president%", "%chief%", "%head of%", "%executive%", "%partner%", "%founder%", "%ceo%", "%cto%", "%cfo%", "%svp%", "%evp%"],
            "vp_executive": ["%vp%", "%vice president%", "%chief%", "%head of%", "%executive%", "%partner%", "%founder%", "%ceo%", "%cto%", "%cfo%", "%svp%", "%evp%"],
            "director": ["%director%"],
            "lead": ["%lead%", "%principal%", "%staff%", "%manager%"],
            "lead_staff": ["%lead%", "%principal%", "%staff%", "%manager%"],
            "senior": ["%senior%", "%sr.%", "%sr %"],
            "campus": ["%campus%", "%entry%", "%associate%", "%coordinator%", "%intern%", "%university%"],
            "entry": ["%campus%", "%entry%", "%associate%", "%coordinator%", "%intern%", "%university%"],
        }
        patterns = keyword_map.get(key)
        if not patterns:
            return "", []
        expr = "LOWER(COALESCE(title, '') || ' ' || COALESCE(specialization, ''))"
        clause = "(" + " OR ".join([f"{expr} LIKE ?" for _ in patterns]) + ")"
        return clause, patterns

    def release_connection(self):
        """Release open DuckDB file handles before file replacement."""
        with self._lock:
            if self._conn is not None:
                try:
                    self._conn.close()
                except Exception:
                    pass
                self._conn = None

    def _get_conn(self):
        """Ensure store is loaded and return active DuckDB connection."""
        self._ensure_loaded()
        return self._conn

    def _get_cursor(self):
        """Return a healthy DuckDB cursor with automatic recovery on closed connection."""
        self._ensure_loaded()
        try:
            return self._conn.cursor()
        except Exception as ex:
            logger.warning("DuckDB cursor failed (%s); refreshing store connection", ex)
            self._loaded = False
            self._conn = None
            self._ensure_loaded()
            return self._conn.cursor()

    def _load(self):
        """Load the Parquet file into DuckDB using HTTPFS for serverless environments.
        Builds into a private connection and performs an atomic swap to eliminate
        concurrency collisions, result-set errors, and zero-record fallbacks."""
        import time
        duckdb = _get_duckdb()
        
        primary_url = "https://github.com/abhishook12/TalentOpsAI/releases/download/data-v1/recruiters_full.parquet"
        
        start = time.time()
        temp_conn = duckdb.connect(":memory:")
        
        is_render = bool(os.getenv("RENDER") or os.getenv("RENDER_SERVICE_ID") or os.getenv("IS_PRODUCTION", "false").lower() == "true")
        max_mem = os.getenv("DUCKDB_MAX_MEMORY", "128MB" if is_render else "2GB")
        num_threads = int(os.getenv("DUCKDB_THREADS", "1" if is_render else "2"))

        try:
            temp_conn.execute(f"SET memory_limit='{max_mem}';")
            temp_conn.execute(f"SET threads={num_threads};")
            temp_conn.execute("SET preserve_insertion_order=false;")
            import tempfile
            spill_dir = os.path.join(tempfile.gettempdir(), "duckdb_spill_main").replace("\\", "/")
            os.makedirs(spill_dir, exist_ok=True)
            temp_conn.execute(f"SET temp_directory='{spill_dir}';")
        except Exception:
            pass

        try:
            temp_conn.execute("INSTALL httpfs;")
            temp_conn.execute("LOAD httpfs;")
        except Exception as e:
            logger.warning(f"Could not load httpfs extension: {e}")

        active_file = _find_parquet_file()
        if os.path.exists(active_file):
            logger.info(f"Using local Parquet file: {active_file}")
            parquet_path = f"'{active_file.replace(os.sep, '/')}'"
        else:
            logger.info(f"Parquet file not found locally. Streaming directly via HTTPFS from {primary_url}")
            parquet_path = f"'{primary_url}'"

        try:
            try:
                from .archive_shard_sync import sync_recruiter_shards_from_storage
                sync_recruiter_shards_from_storage(Path(PARQUET_DIR) / "archive_shards")
            except Exception as sync_err:
                logger.debug("Archive shard sync note: %s", sync_err)

            archive_shards = _find_local_recruiter_archive_shards()
            if archive_shards:
                temp_conn.execute("""
                    CREATE TABLE archive_recruiters AS
                    SELECT * EXCLUDE (filename)
                    FROM read_json_auto(?, compression='gzip', format='newline_delimited',
                                        union_by_name=true, filename=true, sample_size=-1)
                    WHERE recruiter_id IS NOT NULL
                    QUALIFY ROW_NUMBER() OVER (
                        PARTITION BY recruiter_id
                        ORDER BY TRY_CAST(regexp_extract(filename, '([0-9]+)_[a-f0-9]{16}[.]jsonl[.]gz$', 1)
                                          AS BIGINT) DESC NULLS LAST, filename DESC
                    ) = 1
                """, [archive_shards])
                source_relation = "archive_recruiters"
                logger.info("Loaded %d local/synced recruiter archive shard(s).", len(archive_shards))
            else:
                source_relation = f"read_parquet({parquet_path})"
                if os.path.exists(active_file):
                    temp_conn.execute(f"SELECT * FROM {source_relation} LIMIT 0")

            # Use zero-copy VIEW with person-level deduplication within each company
            rel_cols = {
                col[0]
                for col in temp_conn.execute(f"SELECT * FROM {source_relation} LIMIT 0").description
            }
            if {"recruiter_id", "recruiter_name", "company_id"} <= rel_cols:
                phone_expr = (
                    "NULLIF(REGEXP_REPLACE(COALESCE(CAST(phone AS VARCHAR), ''), '[^0-9]', '', 'g'), '')"
                    if "phone" in rel_cols
                    else "NULL"
                )
                email_expr = (
                    "NULLIF(LOWER(TRIM(CAST(email AS VARCHAR))), '')"
                    if "email" in rel_cols
                    else "NULL"
                )
                state_score = (
                    "(CASE WHEN state IS NOT NULL AND TRIM(CAST(state AS VARCHAR)) != '' THEN 1 ELSE 0 END)"
                    if "state" in rel_cols
                    else "0"
                )
                comp_score = (
                    "COALESCE(completeness_score, 0)"
                    if "completeness_score" in rel_cols
                    else "0"
                )
                temp_conn.execute(f"""
                    CREATE TABLE recruiters AS
                    SELECT * FROM {source_relation}
                    QUALIFY ROW_NUMBER() OVER (
                        PARTITION BY
                            COALESCE(CAST(company_id AS VARCHAR), ''),
                            LOWER(TRIM(COALESCE(CAST(recruiter_name AS VARCHAR), ''))),
                            COALESCE({email_expr}, {phone_expr}, CAST(recruiter_id AS VARCHAR))
                        ORDER BY
                            (CASE WHEN {email_expr} IS NOT NULL THEN 1 ELSE 0 END) DESC,
                            {state_score} DESC,
                            {comp_score} DESC,
                            recruiter_id DESC
                    ) = 1
                """)
                if source_relation == "archive_recruiters":
                    temp_conn.execute("DROP TABLE IF EXISTS archive_recruiters")
            else:
                temp_conn.execute(f"""
                    CREATE VIEW recruiters AS 
                    SELECT * FROM {source_relation}
                """)
            
            res = temp_conn.execute("SELECT COUNT(*) FROM recruiters").fetchone()
            loaded_count = res[0] if res else 0
            
            # Build the exclusion list for MODE() filter
            free_domains_sql = ", ".join(f"'{d}'" for d in self._FREE_EMAIL_DOMAINS)
            
            # Pre-aggregate company stats to prevent API timeouts on every search
            temp_conn.execute(f"""
                CREATE TABLE company_summary AS 
                SELECT
                    CAST(company_id AS VARCHAR) AS company_key,
                    UPPER(COALESCE(state, '')) AS state_upper,
                    COUNT(*) AS recruiter_count,
                    MODE(LOWER(SPLIT_PART(email, '@', 2))) FILTER (
                        WHERE email IS NOT NULL
                          AND email LIKE '%@%'
                          AND LOWER(SPLIT_PART(email, '@', 2)) NOT IN ({free_domains_sql})
                          AND LENGTH(SPLIT_PART(email, '@', 2)) > 2
                    ) AS dominant_domain
                FROM recruiters
                WHERE company_id IS NOT NULL 
                  AND TRIM(CAST(company_id AS VARCHAR)) != ''
                  AND LOWER(TRIM(CAST(company_id AS VARCHAR))) NOT IN ('need to fill data', 'unknown', 'n/a', 'na', 'none', 'null', 'missing', 'missing.local', 'independent staffing')
                  AND LOWER(TRIM(CAST(company_id AS VARCHAR))) NOT LIKE '%is becoming%'
                  AND INSTR(CAST(company_id AS VARCHAR), '|') = 0
                GROUP BY company_key, state_upper
            """
            )

            # Materialize company_overall (~28k rows, <2MB RAM) for <10ms company directory lookups
            temp_conn.execute("""
                CREATE TABLE company_overall AS 
                SELECT
                    company_key,
                    CAST(SUM(recruiter_count) AS INTEGER) AS recruiter_count,
                    FIRST(dominant_domain) FILTER (WHERE dominant_domain IS NOT NULL) AS dominant_domain
                FROM company_summary
                GROUP BY company_key
            """
            )

            # Build in-memory fast lookup for company key -> dominant domain and state breakdown
            try:
                domain_rows = temp_conn.execute("SELECT company_key, dominant_domain FROM company_overall WHERE dominant_domain IS NOT NULL").fetchall()
                loaded_company_domains = {str(r[0]): r[1] for r in domain_rows}
            except Exception:
                loaded_company_domains = {}

            try:
                state_rows = temp_conn.execute("SELECT company_key, state_upper, CAST(recruiter_count AS INTEGER) FROM company_summary").fetchall()
                state_map_by_comp: Dict[str, Dict[str, int]] = {}
                for c_key, st_up, cnt in state_rows:
                    ck = str(c_key)
                    d = state_map_by_comp.get(ck)
                    if d is None:
                        d = {}
                        state_map_by_comp[ck] = d
                    st_label = st_up if st_up in VALID_US_STATE_CODES else "Unknown"
                    d[st_label] = d.get(st_label, 0) + int(cnt)
                loaded_company_states_index = state_map_by_comp
            except Exception:
                loaded_company_states_index = {}

            try:
                from ..core.memory_sentinel import trim_os_memory
                trim_os_memory()
            except Exception:
                pass

            # Atomically swap prepared connection into live service
            old_conn = self._conn
            self._conn = temp_conn
            self._record_count = loaded_count
            self._company_domains = loaded_company_domains
            self._company_states_index = loaded_company_states_index
            self._company_count = len(loaded_company_states_index)
            self._last_error = None
            self._loaded = True
            self._last_load_time = time.time()
            if old_conn is not None and old_conn != temp_conn:
                try:
                    old_conn.close()
                except Exception:
                    pass

            elapsed = time.time() - start
            logger.info(f"RecruiterStore loaded {self._record_count:,} recruiters from Parquet in {elapsed:.2f}s")
            
        except Exception as e:
            try:
                temp_conn.close()
            except Exception:
                pass
                
            self._last_error = f"{type(e).__name__}: {e}"
            if self._conn is not None and self._record_count > 0:
                logger.warning(
                    f"RecruiterStore reload warning from {parquet_path}: {e}. "
                    f"Preserving existing valid in-memory dataset ({self._record_count:,} records)."
                )
            else:
                logger.error(f"Failed to load Parquet dataset from {parquet_path}: {e}. Initializing empty fallback schema.")
                fallback_conn = duckdb.connect(":memory:")
                fallback_conn.execute("CREATE TABLE recruiters (id INTEGER)")
                fallback_conn.execute("""
                    CREATE TABLE company_summary (
                        company_key VARCHAR,
                        state_upper VARCHAR,
                        recruiter_count INTEGER,
                        dominant_domain VARCHAR
                    )
                """)
                fallback_conn.execute("""
                    CREATE TABLE company_overall (
                        company_key VARCHAR,
                        recruiter_count INTEGER,
                        dominant_domain VARCHAR
                    )
                """)
                self._conn = fallback_conn
                self._company_domains = {}
                self._record_count = 0
                self._company_count = 0
                self._loaded = True
                self._last_load_time = time.time()

    def get_company_domain(self, company_key: str) -> Optional[str]:
        """Fast O(1) lookup of dominant email domain for any company key/ID."""
        if not company_key:
            return None
        self._ensure_loaded()
        domains_map = getattr(self, '_company_domains', None)
        if domains_map:
            return domains_map.get(str(company_key).strip())
        return None

    def get_company_states(self, company_key: str) -> Dict[str, int]:
        """Fast O(1) lookup of state breakdown for any company key/ID from pre-built index."""
        if not company_key:
            return {}
        self._ensure_loaded()
        states_idx = getattr(self, '_company_states_index', None)
        if states_idx is not None:
            return dict(states_idx.get(str(company_key).strip(), {}))
        return {}

    def has_email(self, email: str) -> bool:
        """Fast, thread-safe, zero-allocation check whether an email exists in the recruiter dataset."""
        if not email:
            return False
        clean = email.strip().lower()
        cache = getattr(self, "_email_cache", None)
        if cache is not None and clean in cache:
            return cache[clean]

        try:
            self._ensure_loaded()
            if not self._conn:
                return False
            cur = self._conn.cursor()
            res = cur.execute(
                "SELECT 1 FROM recruiters WHERE LOWER(email) = ? LIMIT 1",
                [clean]
            ).fetchone()
            found = res is not None
            if cache is not None:
                if len(cache) > 5000:
                    cache.clear()
                cache[clean] = found
            return found
        except Exception as e:
            logger.debug("has_email lookup note: %s", e)
            return False

    def get_expansion_domains(self, limit: int = 50) -> List[Tuple[str, str, int]]:
        """Fast query over pre-aggregated company_overall table to find corporate domains for targeted expansion."""
        self._ensure_loaded()
        if not self._conn:
            return []
        try:
            query = """
                SELECT dominant_domain, company_key, recruiter_count
                FROM company_overall
                WHERE dominant_domain IS NOT NULL
                  AND recruiter_count BETWEEN 1 AND 5
                ORDER BY RANDOM()
                LIMIT ?
            """
            cur = self._conn.cursor()
            rows = cur.execute(query, [limit]).fetchall()
            return [(str(r[0]), str(r[1]), int(r[2])) for r in rows if r[0]]
        except Exception as e:
            logger.debug("get_expansion_domains note: %s", e)
            return []

    def reload(self):
        """Force reload from Parquet (e.g. after sync) with zero downtime atomic transition."""
        with self._lock:
            self._email_cache = {}
            self._counts_by_key = None
            self._counts_by_domain = None
            self._counts_by_norm = None
            self._load()
            try:
                self._last_mtime = os.path.getmtime(PARQUET_FILE)
            except OSError:
                pass

    @property
    def total_count(self) -> int:
        self._ensure_loaded()
        return self._record_count

    @property
    def data_version(self) -> str:
        """A cheap cache key that changes whenever the active Parquet file changes."""
        self._ensure_loaded()
        try:
            stat = os.stat(PARQUET_FILE)
            return f"{stat.st_mtime_ns}:{stat.st_size}"
        except OSError:
            # No local file — using httpfs streaming. Use load time as a stable version.
            return f"httpfs:{self._last_load_time or 'unloaded'}"

    # Free/generic email domains to exclude when computing dominant company domain
    _FREE_EMAIL_DOMAINS = frozenset({
        'gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'aol.com',
        'icloud.com', 'live.com', 'msn.com', 'comcast.net', 'att.net',
        'sbcglobal.net', 'verizon.net', 'me.com', 'mail.com', 'protonmail.com',
        'ymail.com', 'cox.net', 'charter.net', 'earthlink.net',
        'talentops.ai',  # Internal placeholder domain
    })

    def company_directory(
        self,
        query: Optional[str] = None,
        state: Optional[str] = None,
        matched_keys: Optional[List[str]] = None,
    ) -> List[Dict[str, Any]]:
        """Return company keys, counts, and dominant email domain from the active recruiter dataset.

        Imported data contains both numeric database IDs and company-name strings
        in ``company_id``. The raw value is therefore the only stable key shared
        by company search, state drill-down, and recruiter listings.

        The ``dominant_domain`` is the most common email domain among recruiters
        for each company (excluding free email providers). This allows fallback
        logo and name inference even when PostgreSQL metadata is missing.
        """
        self._ensure_loaded()
        clean_q = "".join(c for c in (query or "").lower() if c.isalnum())
        raw_tokens = [re.sub(r'[^a-zA-Z0-9]', '', t.lower()) for t in (query or "").split() if re.sub(r'[^a-zA-Z0-9]', '', t.lower())]
        stop_words = {'llc', 'inc', 'corp', 'co', 'ltd', 'company', 'group', 'services'}
        meaningful_tokens = [t for t in raw_tokens if t not in stop_words]
        tokens = meaningful_tokens if meaningful_tokens else raw_tokens

        clean_q_safe = clean_q
        q_lower_safe = (query or "").lower().strip().replace("'", "''")

        if state and state.upper() != "ALL":
            where = ["state_upper = ?"]
            params = [state.upper()]
            order_by = "recruiter_count DESC, cs.company_key ASC"

            if query or matched_keys:
                sub_conds = []
                if query:
                    token_conds = []
                    for t in tokens:
                        token_conds.append("(LOWER(cs.company_key) LIKE ? OR LOWER(COALESCE(co.dominant_domain, '')) LIKE ?)")
                        params.extend([f"%{t}%", f"%{t}%"])
                    
                    match_parts = []
                    if token_conds:
                        match_parts.append(f"({' AND '.join(token_conds)})")
                    if clean_q:
                        match_parts.append(f"LOWER(REPLACE(REPLACE(cs.company_key, ' ', ''), '-', '')) LIKE '%{clean_q_safe}%'")
                        match_parts.append(f"LOWER(REPLACE(REPLACE(COALESCE(co.dominant_domain, ''), ' ', ''), '-', '')) LIKE '%{clean_q_safe}%'")
                        if len(clean_q) >= 4:
                            match_parts.append(f"jaro_winkler_similarity(LOWER(REPLACE(REPLACE(cs.company_key, ' ', ''), '-', '')), '{clean_q_safe}') > 0.82")
                    sub_conds.append(f"({' OR '.join(match_parts)})")
                    order_by = f"""
                        CASE
                            WHEN LOWER(cs.company_key) = '{q_lower_safe}' THEN 300
                            WHEN LOWER(cs.company_key) LIKE '{q_lower_safe}%' THEN 200
                            WHEN LOWER(COALESCE(co.dominant_domain, '')) LIKE '{clean_q_safe}%' THEN 150
                            ELSE 0
                        END DESC,
                        recruiter_count DESC,
                        cs.company_key ASC
                    """
                if matched_keys:
                    placeholders = ", ".join("?" for _ in matched_keys)
                    sub_conds.append(f"cs.company_key IN ({placeholders})")
                    params.extend(matched_keys)
                where.append(f"({' OR '.join(sub_conds)})")

            cur = self._conn.cursor()
            rows = cur.execute(f"""
                SELECT
                    cs.company_key,
                    SUM(cs.recruiter_count) AS recruiter_count,
                    COALESCE(co.dominant_domain, MAX(cs.dominant_domain)) AS dominant_domain
                FROM company_summary cs
                LEFT JOIN company_overall co ON cs.company_key = co.company_key
                WHERE {' AND '.join(where)}
                GROUP BY cs.company_key, co.dominant_domain
                ORDER BY {order_by}
            """, params).fetchall()
        else:
            where = ["1=1"]
            params = []
            order_by = "recruiter_count DESC, company_key ASC"

            if query or matched_keys:
                sub_conds = []
                if query:
                    token_conds = []
                    for t in tokens:
                        token_conds.append("(LOWER(company_key) LIKE ? OR LOWER(COALESCE(dominant_domain, '')) LIKE ?)")
                        params.extend([f"%{t}%", f"%{t}%"])
                    
                    match_parts = []
                    if token_conds:
                        match_parts.append(f"({' AND '.join(token_conds)})")
                    if clean_q:
                        match_parts.append(f"LOWER(REPLACE(REPLACE(company_key, ' ', ''), '-', '')) LIKE '%{clean_q_safe}%'")
                        match_parts.append(f"LOWER(REPLACE(REPLACE(COALESCE(dominant_domain, ''), ' ', ''), '-', '')) LIKE '%{clean_q_safe}%'")
                        if len(clean_q) >= 4:
                            match_parts.append(f"jaro_winkler_similarity(LOWER(REPLACE(REPLACE(company_key, ' ', ''), '-', '')), '{clean_q_safe}') > 0.82")
                    sub_conds.append(f"({' OR '.join(match_parts)})")
                    order_by = f"""
                        CASE
                            WHEN LOWER(company_key) = '{q_lower_safe}' THEN 300
                            WHEN LOWER(company_key) LIKE '{q_lower_safe}%' THEN 200
                            WHEN LOWER(COALESCE(dominant_domain, '')) LIKE '{clean_q_safe}%' THEN 150
                            ELSE 0
                        END DESC,
                        recruiter_count DESC,
                        company_key ASC
                    """
                if matched_keys:
                    placeholders = ", ".join("?" for _ in matched_keys)
                    sub_conds.append(f"company_key IN ({placeholders})")
                    params.extend(matched_keys)
                where.append(f"({' OR '.join(sub_conds)})")

            cur = self._conn.cursor()
            rows = cur.execute(f"""
                SELECT
                    company_key,
                    recruiter_count,
                    dominant_domain
                FROM company_overall
                WHERE {' AND '.join(where)}
                ORDER BY {order_by}
            """, params).fetchall()

        return [
            {
                "company_key": str(key),
                "recruiter_count": int(count),
                "dominant_domain": str(domain) if domain else None,
            }
            for key, count, domain in rows
        ]

    # ─── Core Query Methods ───

    def _df_to_dict(self, df):
        if df is None:
            return []
        try:
            if df.empty:
                return []
        except Exception:
            return []
        import math
        import numpy as np
        import pandas as pd
        
        results = df.to_dict(orient='records')
        clean_results = []
        for row in results:
            clean_row = {}
            for k, v in row.items():
                if v is None:
                    clean_row[k] = None
                elif isinstance(v, np.ndarray):
                    clean_row[k] = v.tolist()
                elif isinstance(v, (list, tuple, dict)):
                    clean_row[k] = v
                elif isinstance(v, float) and math.isnan(v):
                    clean_row[k] = None
                elif pd.isna(v):
                    clean_row[k] = None
                else:
                    clean_row[k] = v
            clean_results.append(clean_row)
        return clean_results

    def get_by_id(self, recruiter_id: int) -> Optional[Dict[str, Any]]:
        """Get a single recruiter by ID."""
        self._ensure_loaded()
        cur = self._conn.cursor()
        result = cur.execute(
            "SELECT * FROM recruiters WHERE recruiter_id = ?", [recruiter_id]
        ).fetchdf()
        if result is None or result.empty:
            return None
        return self._df_to_dict(result)[0]

    def list_recruiters(
        self,
        page: int = 1,
        limit: int = 50,
        search: Optional[str] = None,
        state: Optional[str] = None,
        city: Optional[str] = None,
        metro_hub: Optional[str] = None,
        company_id: Optional[int] = None,
        company_key: Optional[str] = None,
        company_name: Optional[str] = None,
        specialization: Optional[str] = None,
        specialization_sector: Optional[str] = None,
        seniority_level: Optional[str] = None,
        timezone_code: Optional[str] = None,
        company_scale: Optional[str] = None,
        is_deliverable: Optional[bool] = None,
        has_phone: Optional[bool] = None,
        is_active: Optional[bool] = None,
        needs_review: Optional[bool] = None,
        email_status: Optional[str] = None,
        data_source: Optional[str] = None,
        date_filter: Optional[str] = None,
        is_priority_contact: Optional[bool] = None,
        priority_tier: Optional[str] = None,
        priority_leaders: Optional[str] = None,
        sort_by: str = "created_at",
        sort_desc: bool = True,
        **kwargs
    ) -> Tuple[List[Dict[str, Any]], int]:
        """
        List recruiters with filtering and pagination.
        Returns (results, total_count).
        """
        if is_priority_contact is True or priority_leaders == "yes":
            return [], 0

        self._ensure_loaded()

        where_clauses = []
        params = []

        if search and (' in ' in search.lower() or ' with ' in search.lower() or 'has phone' in search.lower()):
            smart = parse_smart_natural_query(search)
            if smart.get("state") and not state:
                state = smart["state"]
            if smart.get("has_phone") is not None and has_phone is None:
                has_phone = smart["has_phone"]
            if smart.get("seniority_level") and not seniority_level:
                seniority_level = smart["seniority_level"]
            if smart.get("specialization") and not specialization:
                specialization = smart["specialization"]
            if smart.get("remaining_search") != search:
                search = smart.get("remaining_search")

        if search:
            search_str = search.strip()
            if any(k in search_str for k in (' AND ', ' OR ', ' NOT ', '"', '(', ')')) or search_str.startswith('NOT '):
                bool_sql, bool_params = _parse_boolean_search(search_str)
                if bool_sql:
                    where_clauses.append(f"({bool_sql})")
                    params.extend(bool_params)
            else:
                search_lower = search_str.lower()
                search_fields = [
                    'recruiter_name', 'email', 'email2', 'email3', 'email4', 'alternate_emails',
                    'phone', 'phone2', 'phone3', 'phone4', 'alternate_phones',
                    'specialization', 'normalized_city', 'company_id', 'title', 'notes'
                ]
                clauses = [f"LOWER(COALESCE(CAST({f} AS VARCHAR), '')) LIKE ?" for f in search_fields]
                where_clauses.append("(" + " OR ".join(clauses) + ")")
                like_pat = f"%{search_lower}%"
                params.extend([like_pat] * len(search_fields))

        if state:
            st_upper = state.strip().upper()
            if st_upper in ("UNKNOWN", "UNSET", "NONE", "N/A"):
                valid_list = ", ".join(f"'{s}'" for s in sorted(VALID_US_STATE_CODES))
                where_clauses.append(f"UPPER(TRIM(COALESCE(state, ''))) NOT IN ({valid_list})")
            else:
                where_clauses.append("UPPER(TRIM(COALESCE(state, ''))) = ?")
                params.append(st_upper)

        if city and city.strip():
            city_like = f"%{city.strip().lower()}%"
            where_clauses.append("(LOWER(COALESCE(normalized_city, '')) LIKE ? OR LOWER(COALESCE(location, '')) LIKE ?)")
            params.extend([city_like, city_like])

        if metro_hub and metro_hub.upper() in METRO_HUBS:
            hub = METRO_HUBS[metro_hub.upper()]
            states_ph = ",".join(["?"] * len(hub["states"]))
            cities_ph = ",".join(["?"] * len(hub["cities"]))
            where_clauses.append(f"""(
                UPPER(COALESCE(state, '')) IN ({states_ph}) 
                AND LOWER(COALESCE(normalized_city, '')) IN ({cities_ph})
            )""")
            params.extend(hub["states"])
            params.extend(hub["cities"])

        # Company matching: in Parquet, company_id column stores either company_key string or numeric ID
        comp_candidates = []
        if company_key:
            comp_candidates.append(str(company_key).strip())
        if company_id is not None and str(company_id).strip() not in comp_candidates:
            comp_candidates.append(str(company_id).strip())
        if company_name and str(company_name).strip() not in comp_candidates:
            comp_candidates.append(str(company_name).strip())

        if comp_candidates:
            if len(comp_candidates) == 1 and company_name and not company_key and company_id is None:
                c_like = f"%{comp_candidates[0].lower()}%"
                where_clauses.append("(LOWER(COALESCE(CAST(company_id AS VARCHAR), '')) LIKE ? OR LOWER(COALESCE(company_name_raw, '')) LIKE ?)")
                params.extend([c_like, c_like])
            elif len(comp_candidates) == 1:
                where_clauses.append("LOWER(COALESCE(CAST(company_id AS VARCHAR), '')) = LOWER(?)")
                params.append(comp_candidates[0])
            else:
                ph = " OR ".join(["LOWER(COALESCE(CAST(company_id AS VARCHAR), '')) = LOWER(?)"] * len(comp_candidates))
                where_clauses.append(f"({ph})")
                params.extend(comp_candidates)

        if specialization:
            where_clauses.append("LOWER(COALESCE(specialization, '')) LIKE ?")
            params.append(f"%{specialization.lower()}%")

        if specialization_sector:
            where_clauses.append("LOWER(COALESCE(specialization, '')) LIKE ?")
            params.append(f"%{specialization_sector.lower()}%")

        if seniority_level:
            cols = self._get_table_columns()
            if "seniority_level" in cols:
                where_clauses.append("seniority_level = ?")
                params.append(seniority_level)
            else:
                sen_sql, sen_params = self._build_seniority_fallback_clause(seniority_level)
                if sen_sql:
                    where_clauses.append(sen_sql)
                    params.extend(sen_params)

        if timezone_code and "timezone_code" in self._get_table_columns():
            where_clauses.append("timezone_code = ?")
            params.append(timezone_code.upper())

        if company_scale and "company_scale" in self._get_table_columns():
            where_clauses.append("company_scale = ?")
            params.append(company_scale)

        if is_deliverable is not None:
            where_clauses.append("is_deliverable = ?")
            params.append(is_deliverable)

        if has_phone is True:
            where_clauses.append("phone IS NOT NULL AND phone != ''")
        elif has_phone is False:
            where_clauses.append("(phone IS NULL OR phone = '')")

        if is_active is not None:
            where_clauses.append("is_active = ?")
            params.append(is_active)

        if needs_review is not None:
            where_clauses.append("needs_review = ?")
            params.append(needs_review)

        if email_status:
            where_clauses.append("email_status = ?")
            params.append(email_status)

        if data_source:
            if data_source.lower() == "teams":
                where_clauses.append("(LOWER(CAST(data_source AS VARCHAR)) LIKE '%teams%' OR LOWER(CAST(data_source AS VARCHAR)) LIKE '%msteams%')")
            else:
                where_clauses.append("data_source = ?")
                params.append(data_source)

        if date_filter:
            df = date_filter.lower().strip()
            from datetime import datetime as dt_cls, timezone as tz_cls, timedelta as td_cls
            now_u = dt_cls.now(tz_cls.utc)
            if df in ("today", "24h", "1d"):
                cutoff = (now_u - td_cls(hours=24)).strftime('%Y-%m-%d %H:%M:%S')
                where_clauses.append("TRY_CAST(created_at AS TIMESTAMP) >= CAST(? AS TIMESTAMP)")
                params.append(cutoff)
            elif df in ("3d", "3days"):
                cutoff = (now_u - td_cls(days=3)).strftime('%Y-%m-%d %H:%M:%S')
                where_clauses.append("TRY_CAST(created_at AS TIMESTAMP) >= CAST(? AS TIMESTAMP)")
                params.append(cutoff)
            elif df in ("7d", "week", "7days"):
                cutoff = (now_u - td_cls(days=7)).strftime('%Y-%m-%d %H:%M:%S')
                where_clauses.append("TRY_CAST(created_at AS TIMESTAMP) >= CAST(? AS TIMESTAMP)")
                params.append(cutoff)
            elif df in ("30d", "month", "30days"):
                cutoff = (now_u - td_cls(days=30)).strftime('%Y-%m-%d %H:%M:%S')
                where_clauses.append("TRY_CAST(created_at AS TIMESTAMP) >= CAST(? AS TIMESTAMP)")
                params.append(cutoff)

        where_sql = " AND ".join(where_clauses) if where_clauses else "1=1"

        # Fast-path count lookup when filtering only by company (+ optional state)
        cur = self._conn.cursor()
        only_comp_and_state = (
            comp_candidates
            and not (company_name and not company_key and company_id is None)
            and not search
            and not city
            and not metro_hub
            and not specialization
            and not specialization_sector
            and not seniority_level
            and not timezone_code
            and not company_scale
            and is_deliverable is None
            and has_phone is None
            and is_active is None
            and needs_review is None
            and not email_status
            and not data_source
        )
        total_count = None
        if only_comp_and_state and hasattr(self, "_company_states_index"):
            fast_cnt = 0
            for ck in comp_candidates:
                st_dict = self._company_states_index.get(ck, {})
                if state:
                    st_key = "Unknown" if state.upper() == "UNKNOWN" else state.upper()
                    fast_cnt += st_dict.get(st_key, 0)
                else:
                    fast_cnt += sum(st_dict.values())
            if fast_cnt > 0:
                total_count = fast_cnt

        if total_count is None:
            count_sql = f"SELECT COUNT(*) FROM recruiters WHERE {where_sql}"
            total_count = cur.execute(count_sql, params).fetchone()[0]

        if total_count == 0:
            return [], 0

        # Sort
        valid_sorts = {
            "created_at": "created_at",
            "name": "recruiter_name",
            "company": "company_id",
            "state": "state",
            "completeness": "completeness_score",
            "last_scan_at": "last_scan_at",
        }
        sort_col = valid_sorts.get(sort_by, "created_at")
        sort_dir = "DESC" if sort_desc else "ASC"

        offset = (page - 1) * limit
        query_sql = f"""
            SELECT * FROM recruiters 
            WHERE {where_sql}
            ORDER BY {sort_col} {sort_dir} NULLS LAST, recruiter_id ASC
            LIMIT ? OFFSET ?
        """
        params.extend([limit, offset])

        df = cur.execute(query_sql, params).fetchdf()
        results = self._df_to_dict(df)

        return results, total_count

    def search(
        self,
        q: str,
        company: Optional[str] = None,
        location: Optional[str] = None,
        specialization: Optional[str] = None,
        seniority_level: Optional[str] = None,
        limit: int = 50,
        extra_company_ids: Optional[List[str]] = None,
        extra_company_names: Optional[List[str]] = None,
        extra_domains: Optional[List[str]] = None,
    ) -> List[Dict[str, Any]]:
        """
        Smart search across recruiter name, email, email domains, company IDs/names/aliases, and fuzzy similarity.
        Returns deduplicated, ranked results.
        """
        self._ensure_loaded()
        q_clean = (q or "").strip()
        q_lower = q_clean.lower()
        q_like = f"%{q_lower}%"

        from ..utils.company_identity import LEGAL_SUFFIXES, company_key, company_stem

        is_at_domain = q_lower.startswith("@")
        is_domain_like = ("." in q_lower.lstrip("@") and "@" not in q_lower.lstrip("@") and " " not in q_lower)
        domain_target = q_lower.lstrip("@")

        suffix = r"(?:[[:space:][:punct:]]+(" + "|".join(sorted(LEGAL_SUFFIXES)) + r"))+[[:space:][:punct:]]*$"
        compact = company_key(q_clean)
        stem = company_stem(q_clean)

        match_ors: List[str] = []
        params: List[Any] = []

        if is_at_domain or is_domain_like:
            dom_like = f"%@{domain_target}%"
            match_ors.append("""(
                LOWER(COALESCE(email, '')) LIKE ?
                OR LOWER(COALESCE(email2, '')) LIKE ?
                OR LOWER(COALESCE(email3, '')) LIKE ?
                OR LOWER(COALESCE(email4, '')) LIKE ?
                OR LOWER(COALESCE(alternate_emails, '')) LIKE ?
                OR LOWER(COALESCE(CAST(company_id AS VARCHAR), '')) LIKE ?
            )""")
            params.extend([dom_like, dom_like, dom_like, dom_like, f"%{domain_target}%", f"%{domain_target}%"])
        else:
            match_ors.append("""(
                LOWER(COALESCE(recruiter_name, '')) LIKE ?
                OR LOWER(COALESCE(title, '')) LIKE ?
                OR LOWER(COALESCE(CAST(company_id AS VARCHAR), '')) LIKE ?
                OR LOWER(COALESCE(CAST(canonical_company_id AS VARCHAR), '')) LIKE ?
                OR LOWER(COALESCE(email, '')) LIKE ?
                OR LOWER(COALESCE(email2, '')) LIKE ?
                OR LOWER(COALESCE(alternate_emails, '')) LIKE ?
                OR LOWER(COALESCE(phone, '')) LIKE ?
                OR LOWER(COALESCE(specialization, '')) LIKE ?
                OR LOWER(COALESCE(taxonomy_category, '')) LIKE ?
            )""")
            params.extend([q_like] * 10)

        # Bridge canonical company IDs and corporate domains discovered from PostgreSQL
        if extra_company_ids:
            id_strs = [str(cid).strip() for cid in extra_company_ids if str(cid).strip()]
            if id_strs:
                ph = ", ".join("?" for _ in id_strs)
                match_ors.append(f"CAST(company_id AS VARCHAR) IN ({ph})")
                params.extend(id_strs)
                match_ors.append(f"CAST(canonical_company_id AS VARCHAR) IN ({ph})")
                params.extend(id_strs)

        if extra_domains:
            doms = sorted({str(d).strip().lower() for d in extra_domains if str(d).strip()})
            if doms:
                ph = ", ".join("?" for _ in doms)
                match_ors.append(f"LOWER(SPLIT_PART(COALESCE(email, ''), '@', 2)) IN ({ph})")
                params.extend(doms)

        where_parts: List[str] = [f"({' OR '.join(match_ors)})"]

        # Exclude merged/inactive Parquet rows cleanly
        where_parts.append("merged_into_id IS NULL")
        where_parts.append("COALESCE(is_active, true) = true")

        if company:
            c_key = company_key(company)
            where_parts.append(
                "(LOWER(COALESCE(CAST(company_id AS VARCHAR),'')) LIKE ? OR LOWER(COALESCE(CAST(canonical_company_id AS VARCHAR),'')) LIKE ? "
                "OR regexp_replace(regexp_replace(lower(strip_accents(COALESCE(CAST(company_id AS VARCHAR), ''))), ?, ''), '[^[:alnum:]]', '', 'g') LIKE ?)"
            )
            params.extend([f"%{company.lower()}%", f"%{company.lower()}%", suffix, f"%{c_key or company.lower()}%"])

        if location:
            where_parts.append("UPPER(COALESCE(state, '')) = ?")
            params.append(location.upper()[:2])

        if specialization:
            where_parts.append("(LOWER(COALESCE(specialization, '')) LIKE ? OR LOWER(COALESCE(title, '')) LIKE ? OR LOWER(COALESCE(taxonomy_category, '')) LIKE ?)")
            params.extend([f"%{specialization.lower()}%"] * 3)

        if seniority_level:
            cols = self._get_table_columns()
            if "seniority_level" in cols:
                from ..utils.title_normalizer import normalize_seniority_query_param, SENIORITY_LEGACY_MAP
                gran = normalize_seniority_query_param(seniority_level)
                leg = SENIORITY_LEGACY_MAP.get(gran, seniority_level)
                where_parts.append("(seniority_level = ? OR seniority_level = ? OR LOWER(COALESCE(seniority_level, '')) = ?)")
                params.extend([leg, gran, seniority_level.lower()])
            else:
                sen_sql, sen_params = self._build_seniority_fallback_clause(seniority_level)
                if sen_sql:
                    where_parts.append(sen_sql)
                    params.extend(sen_params)

        where_sql = " AND ".join(where_parts)

        sql = f"""
            SELECT *,
                (CASE WHEN LOWER(COALESCE(email,'')) = ? THEN 300
                      WHEN LOWER(SPLIT_PART(COALESCE(email,''), '@', 2)) = ? THEN 260
                      WHEN LOWER(COALESCE(recruiter_name,'')) = ? THEN 240
                      WHEN LOWER(COALESCE(recruiter_name,'')) LIKE ? || '%' THEN 150
                      WHEN LOWER(COALESCE(recruiter_name,'')) LIKE ? THEN 110
                      ELSE 0 END
                 + CASE WHEN LOWER(COALESCE(email,'')) LIKE ? THEN 90 ELSE 0 END
                 + CASE WHEN LOWER(COALESCE(title,'')) LIKE ? THEN 80 ELSE 0 END
                 + CASE WHEN LOWER(COALESCE(CAST(company_id AS VARCHAR),'')) LIKE ? OR LOWER(COALESCE(CAST(canonical_company_id AS VARCHAR),'')) LIKE ? THEN 95 ELSE 0 END
                 + CASE WHEN ? != '' AND jaro_winkler_similarity(lower(strip_accents(COALESCE(recruiter_name,''))), ?) >= 0.84 THEN 60 ELSE 0 END
                 + COALESCE(completeness_score, 0) / 4
                ) AS relevance_score
            FROM recruiters
            WHERE {where_sql}
            ORDER BY relevance_score DESC, completeness_score DESC NULLS LAST
            LIMIT ?
        """
        score_params = [
            q_lower, domain_target, q_lower, q_lower, q_like,
            q_like, q_like, q_like, q_like,
            stem or "", stem or "",
        ]
        all_params = score_params + params + [max(limit * 3, 150)]

        try:
            cur = self._conn.cursor()
            df = cur.execute(sql, all_params).fetchdf()
        except Exception as e:
            logger.warning("DuckDB query failed (%s); attempting reload and retry", e)
            self.reload()
            cur = self._conn.cursor()
            df = cur.execute(sql, all_params).fetchdf()

        rows = self._df_to_dict(df)
        # Strict deduplication by recruiter_id before returning to route merger
        seen_ids = set()
        deduped = []
        for r in rows:
            rid = r.get("recruiter_id")
            if rid is not None and rid in seen_ids:
                continue
            if rid is not None:
                seen_ids.add(rid)
            deduped.append(r)
            if len(deduped) >= limit:
                break
        return deduped

    def count_by_company(self, company_id: int) -> int:
        """Count recruiters for a given company."""
        self._ensure_loaded()
        cur = self._conn.cursor()
        result = cur.execute(
            "SELECT COUNT(*) FROM recruiters WHERE CAST(company_id AS VARCHAR) = ?", [str(company_id)]
        ).fetchone()
        return result[0] if result else 0

    def company_recruiter_counts_for_companies(self, companies: List[Any]) -> Dict[int, int]:
        """
        Targeted fast O(1) lookup of Parquet baseline recruiter counts for a list of Company objects.
        Bridges PostgreSQL Company model instances to DuckDB Parquet by ID, company name, and dominant domain.
        """
        if not companies:
            return {}
        self._ensure_loaded()
        if not hasattr(self, '_counts_by_key') or self._counts_by_key is None:
            try:
                cur = self._conn.cursor()
                rows = cur.execute("SELECT LOWER(TRIM(company_key)), CAST(recruiter_count AS INTEGER), LOWER(TRIM(COALESCE(dominant_domain, ''))) FROM company_overall").fetchall()
                by_key = {}
                by_domain = {}
                by_norm = {}
                for r in rows:
                    k, cnt, dom = r[0], int(r[1]), r[2]
                    if k:
                        by_key[k] = max(by_key.get(k, 0), cnt)
                        norm_k = re.sub(r'[^a-z0-9]', '', k)
                        if norm_k:
                            by_norm[norm_k] = max(by_norm.get(norm_k, 0), cnt)
                    if dom:
                        by_domain[dom] = max(by_domain.get(dom, 0), cnt)
                self._counts_by_key = by_key
                self._counts_by_domain = by_domain
                self._counts_by_norm = by_norm
            except Exception as e:
                logger.warning("Failed to build company count fast maps: %s", e)
                self._counts_by_key = {}
                self._counts_by_domain = {}
                self._counts_by_norm = {}

        result = {}
        for c in companies:
            cid = getattr(c, 'company_id', None)
            if cid is None and isinstance(c, dict):
                cid = c.get('company_id')
            if cid is None:
                continue

            cname = getattr(c, 'company_name', None) or (c.get('company_name') if isinstance(c, dict) else '')
            cdom = getattr(c, 'primary_domain', None) or (c.get('primary_domain') if isinstance(c, dict) else '')
            if not cdom:
                cweb = getattr(c, 'website', None) or (c.get('website') if isinstance(c, dict) else '')
                if cweb:
                    cdom = cweb.replace('https://', '').replace('http://', '').split('/')[0].strip().lower()
                    if cdom.startswith('www.'):
                        cdom = cdom[4:]

            cid_str = str(cid)
            cname_str = (cname or '').strip().lower()
            cdom_str = (cdom or '').strip().lower()
            norm_str = re.sub(r'[^a-z0-9]', '', cname_str)

            # Consolidate candidate counts by norm, domain, and key, selecting the true enterprise total
            cnt = max(
                self._counts_by_norm.get(norm_str, 0),
                self._counts_by_domain.get(cdom_str, 0),
                self._counts_by_key.get(cname_str, 0),
                self._counts_by_key.get(cid_str, 0)
            )
            result[cid] = cnt

        return result

    def company_recruiter_counts_by_ids(self, company_ids: List[int]) -> Dict[int, int]:
        """Get recruiter counts for a specific set of company IDs (targeted fast query)."""
        if not company_ids:
            return {}
        self._ensure_loaded()
        cur = self._conn.cursor()
        str_ids = [str(cid) for cid in company_ids]
        placeholders = ", ".join("?" for _ in str_ids)
        rows = cur.execute(f"""
            SELECT CAST(company_id AS VARCHAR), COUNT(*) as cnt 
            FROM recruiters 
            WHERE CAST(company_id AS VARCHAR) IN ({placeholders})
            GROUP BY CAST(company_id AS VARCHAR)
        """, str_ids).fetchall()
        result = {}
        for r in rows:
            if r[0] is not None:
                try:
                    result[int(r[0])] = int(r[1])
                except (ValueError, TypeError):
                    pass
        return result

    def company_recruiter_counts(self) -> Dict[int, int]:
        """Get recruiter counts for all companies (cached with 60s TTL)."""
        now = time.time()
        if hasattr(self, '_counts_cache') and self._counts_cache and (now - getattr(self, '_counts_cache_time', 0)) < 60:
            return self._counts_cache

        self._ensure_loaded()
        cur = self._conn.cursor()
        rows = cur.execute("""
            SELECT CAST(company_id AS VARCHAR), COUNT(*) as cnt 
            FROM recruiters 
            WHERE company_id IS NOT NULL
            GROUP BY CAST(company_id AS VARCHAR)
        """).fetchall()
        result = {}
        for r in rows:
            if r[0] is not None:
                try:
                    result[int(r[0])] = int(r[1])
                except (ValueError, TypeError):
                    pass
        self._counts_cache = result
        self._counts_cache_time = now
        return result

    def get_stats(self) -> Dict[str, Any]:
        """Get summary statistics."""
        self._ensure_loaded()
        stats = {
            "total_recruiters": self._record_count,
            "loaded": self._loaded,
            "last_load_time": self._last_load_time,
            "parquet_file": PARQUET_FILE,
            "parquet_exists": os.path.exists(PARQUET_FILE),
        }
        if self._loaded and self._conn:
            cur = self._conn.cursor()
            stats["with_company"] = cur.execute(
                "SELECT COUNT(*) FROM recruiters WHERE company_id IS NOT NULL"
            ).fetchone()[0]
            stats["with_phone"] = cur.execute(
                "SELECT COUNT(*) FROM recruiters WHERE phone IS NOT NULL AND phone != ''"
            ).fetchone()[0]
            stats["email_status_breakdown"] = dict(
                cur.execute(
                    "SELECT COALESCE(email_status, 'unknown'), COUNT(*) FROM recruiters GROUP BY email_status"
                ).fetchall()
            )
        return stats


    def export_recruiters_csv(
        self,
        search: Optional[str] = None,
        state: Optional[str] = None,
        company_id: Optional[int] = None,
        company_key: Optional[str] = None,
        specialization: Optional[str] = None,
        has_phone: Optional[bool] = None,
        recruiter_ids: Optional[List[int]] = None,
        limit: int = 10000
    ) -> str:
        """Stream matching recruiters directly from DuckDB into RFC 4180 CSV with safe memory limits."""
        self._ensure_loaded()
        import io
        import csv

        # Bombproof limit boundary: Never exceed 50,000 in a single export
        safe_limit = max(1, min(int(limit or 10000), 50000))
        output = io.StringIO()
        writer = csv.writer(output, quoting=csv.QUOTE_MINIMAL)
        writer.writerow([
            "Recruiter ID", "Full Name", "Title", "Company", "Email",
            "Phone", "Location", "State", "Specialization", "LinkedIn", "Quality Score"
        ])
        
        try:
            if recruiter_ids:
                safe_ids = [int(i) for i in recruiter_ids[:safe_limit] if str(i).isdigit()]
                if not safe_ids:
                    return output.getvalue()
                cur = self._conn.cursor()
                placeholders = ",".join(["?"] * len(safe_ids))
                query = f"""
                    SELECT recruiter_id, recruiter_name, title, company_id, email, phone, location, state, specialization, linkedin, quality_score
                    FROM recruiters
                    WHERE recruiter_id IN ({placeholders})
                    ORDER BY quality_score DESC, recruiter_id ASC
                    LIMIT ?
                """
                params = list(safe_ids) + [safe_limit]
                df = cur.execute(query, params).fetchdf()
                results = self._df_to_dict(df)
            else:
                results, _ = self.list_recruiters(
                    page=1,
                    limit=safe_limit,
                    search=search,
                    state=state,
                    company_id=company_id,
                    company_key=company_key,
                    specialization=specialization,
                    has_phone=has_phone
                )
            
            def _safe_csv_val(val):
                if val is None:
                    return ""
                s = str(val)
                if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
                    return "'" + s
                return s

            for r in results:
                writer.writerow([
                    _safe_csv_val(r.get("recruiter_id", "")),
                    _safe_csv_val(r.get("recruiter_name", "")),
                    _safe_csv_val(r.get("title", "")),
                    _safe_csv_val(r.get("company_id", "")),
                    _safe_csv_val(r.get("email", "")),
                    _safe_csv_val(r.get("phone", "")),
                    _safe_csv_val(r.get("location", "")),
                    _safe_csv_val(r.get("state", "")),
                    _safe_csv_val(r.get("specialization", "")),
                    _safe_csv_val(r.get("linkedin", "")),
                    _safe_csv_val(r.get("quality_score", ""))
                ])
        except Exception as e:
            logger.error(f"Error during CSV export: {e}")
            
        return output.getvalue()


# Singleton instance
recruiter_store = RecruiterStore()

