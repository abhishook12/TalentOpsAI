import os
import time
import logging
import threading
import shutil
import urllib.request
import urllib.error
import gc
from contextlib import contextmanager
import duckdb
import pandas as pd
from typing import List, Dict, Any

try:
    from app.services.recruiter_store import PARQUET_FILE, recruiter_store, safe_duckdb_connect
except ImportError:
    from ..services.recruiter_store import PARQUET_FILE, recruiter_store, safe_duckdb_connect

logger = logging.getLogger("parquet_writer")


@contextmanager
def parquet_write_lock(target_path: str, timeout: float = 30.0):
    """Serialize writers across processes so a complete Parquet file is swapped once."""
    lock_path = f"{target_path}.write.lock"
    deadline = time.monotonic() + timeout
    descriptor = None
    while descriptor is None:
        try:
            descriptor = os.open(lock_path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            if time.monotonic() >= deadline:
                raise TimeoutError("Timed out waiting for the Parquet write lock")
            time.sleep(0.1)
    try:
        os.write(descriptor, str(os.getpid()).encode())
        yield
    finally:
        os.close(descriptor)
        try:
            os.unlink(lock_path)
        except FileNotFoundError:
            pass


def validate_parquet_candidate(path: str, expected_columns=None) -> int:
    """Verify footer readability, schema continuity, and a count before replacement."""
    con = safe_duckdb_connect(threads=1)
    try:
        quoted = path.replace(os.sep, "/").replace("'", "''")
        schema = con.execute(f"DESCRIBE SELECT * FROM read_parquet('{quoted}')").fetchall()
        columns = [row[0] for row in schema]
        if not columns or "recruiter_id" not in columns:
            raise ValueError("Candidate Parquet is missing the recruiter_id schema column")
        if expected_columns and columns != list(expected_columns):
            raise ValueError("Candidate Parquet schema differs from the active mirror")
        row_count = con.execute(f"SELECT COUNT(*) FROM read_parquet('{quoted}')").fetchone()[0]
        if row_count is None:
            raise ValueError("Candidate Parquet count could not be read")
        return int(row_count)
    finally:
        con.close()


def safe_replace_parquet(temp_path: str, target_path: str, max_retries: int = 5, retry_delay: float = 0.5) -> bool:
    """Safely replaces a parquet file on Windows, gracefully handling DuckDB memory-mapped locks
    (WinError 1224) and file-sharing contention (WinError 32).
    """
    try:
        recruiter_store.release_connection()
    except Exception:
        pass

    gc.collect()

    for attempt in range(max_retries):
        try:
            os.replace(temp_path, target_path)
            return True
        except (OSError, PermissionError) as e:
            winerror = getattr(e, "winerror", None)
            if winerror in (1224, 32, 5) or "user-mapped" in str(e) or "being used by another process" in str(e):
                gc.collect()
                time.sleep(retry_delay * (attempt + 1))
            else:
                raise

    try:
        shutil.move(temp_path, target_path)
        return True
    except Exception as e:
        logger.warning("safe_replace_parquet could not replace file after %d attempts: %s", max_retries, e)
        return False

SUPABASE_URL = "https://dcqvsvgrdsrgnbwwssup.supabase.co"
# Supabase storage API for uploads usually requires authentication.
# The previous script `upload_real_parquet.py` used the supabase-py client with a key.
# We will use the same approach or simple HTTP with headers.
SUPABASE_KEY = os.environ.get("SUPABASE_KEY")

class ParquetWriter:
    """
    Handles all direct writes to the Parquet file, bypassing PostgreSQL.
    Merges new or updated records into the DuckDB Parquet and syncs to Supabase.
    """
    def __init__(self):
        self._lock = threading.Lock()
        self._upload_thread = None

    def _get_max_id(self, con) -> int:
        """Get the current maximum recruiter_id."""
        if not os.path.exists(PARQUET_FILE):
            return 0

    def _replace_validated(self, temp_path: str, expected_columns) -> None:
        row_count = validate_parquet_candidate(temp_path, expected_columns)
        if os.path.exists(PARQUET_FILE):
            # Preserve only a mirror that passes the same integrity checks.
            try:
                validate_parquet_candidate(PARQUET_FILE, expected_columns)
                shutil.copy2(PARQUET_FILE, f"{PARQUET_FILE}.last-known-good")
            except Exception as exc:
                logger.warning("Active Parquet was not eligible for last-known-good backup: %s", exc)
        if not safe_replace_parquet(temp_path, PARQUET_FILE):
            raise RuntimeError("Could not atomically replace the Parquet mirror")
        logger.info("Validated and replaced Parquet mirror with %s rows", row_count)
        try:
            res = con.execute(f"SELECT MAX(recruiter_id) FROM read_parquet('{PARQUET_FILE.replace(os.sep, '/')}')").fetchone()
            return int(res[0]) if res and res[0] is not None else 0
        except Exception as e:
            logger.error(f"Error getting max id: {e}")
            return 0

    def _get_parquet_schema(self, con) -> Dict[str, str]:
        """Get the schema of the existing Parquet file as dict {col: type}."""
        if not os.path.exists(PARQUET_FILE):
            return {}
        res = con.execute(f"DESCRIBE SELECT * FROM read_parquet('{PARQUET_FILE.replace(os.sep, '/')}') LIMIT 1").fetchall()
        return {row[0]: row[1] for row in res}

    def _align_schema(self, df: pd.DataFrame, schema: Dict[str, str]) -> pd.DataFrame:
        """Ensure the DataFrame has exactly the columns required by the Parquet schema."""
        if not schema:
            return df
        schema_cols = list(schema.keys())
        for col in schema_cols:
            if col not in df.columns:
                df[col] = None
        # Drop extra columns not in schema
        for col in df.columns:
            if col not in schema_cols:
                df = df.drop(columns=[col])
        return df[schema_cols] # Reorder to match

    def append_records(self, records: List[Dict[str, Any]]) -> int:
        """
        Append new records directly to the Parquet file.
        Returns the number of records appended.
        """
        if not records:
            return 0

        with self._lock, parquet_write_lock(PARQUET_FILE):
            start_time = time.time()
            con = safe_duckdb_connect(threads=1)
            
            schema_cols = self._get_parquet_schema(con)
            
            # Assign auto-incrementing recruiter_ids
            max_id = self._get_max_id(con)
            for i, record in enumerate(records):
                if 'recruiter_id' not in record or not record['recruiter_id']:
                    max_id += 1
                    record['recruiter_id'] = max_id
                    
            df_new = pd.DataFrame(records)
            
            # If the file exists, align schema. Otherwise, the first write establishes the schema.
            if os.path.exists(PARQUET_FILE) and schema_cols:
                df_new = self._align_schema(df_new, schema_cols)
                
            tmp_file = f"{PARQUET_FILE}.{os.getpid()}.append.tmp"
            con.register('df_new', df_new)
            
            try:
                if not os.path.exists(PARQUET_FILE):
                    con.execute(f"COPY df_new TO '{tmp_file.replace(os.sep, '/')}' (FORMAT PARQUET)")
                else:
                    con.execute(f"""
                        COPY (
                            SELECT * FROM read_parquet('{PARQUET_FILE.replace(os.sep, '/')}')
                            UNION ALL
                            SELECT * FROM df_new
                        ) TO '{tmp_file.replace(os.sep, '/')}' (FORMAT PARQUET)
                    """)
                    
                self._replace_validated(tmp_file, list(schema_cols) if schema_cols else None)
                logger.info(f"Appended {len(records)} records to Parquet in {time.time() - start_time:.2f}s")
                
                # Reload the read replica
                recruiter_store.reload()
                
                return len(records)
            except Exception as e:
                logger.error(f"Failed to append to Parquet: {e}")
                if os.path.exists(tmp_file):
                    os.remove(tmp_file)
                raise
            finally:
                con.close()

    def update_records(self, updates: List[Dict[str, Any]]) -> int:
        """
        Update existing records in the Parquet file.
        Updates must contain 'recruiter_id'.
        """
        if not updates:
            return 0

        valid_updates = [u for u in updates if u.get('recruiter_id') is not None]
        if not valid_updates:
            return 0

        with self._lock, parquet_write_lock(PARQUET_FILE):
            if not os.path.exists(PARQUET_FILE):
                return 0

            start_time = time.time()
            tmp_file = f"{PARQUET_FILE}.{os.getpid()}.update.tmp"
            
            try:
                con = safe_duckdb_connect(threads=1)
                target_p = PARQUET_FILE.replace(os.sep, "/")
                
                # Fetch schema column names
                schema_info = con.execute(f"DESCRIBE SELECT * FROM read_parquet('{target_p}')").fetchall()
                base_cols = [r[0] for r in schema_info]
                
                df_updates = pd.DataFrame(valid_updates)
                # Deduplicate by recruiter_id keeping last
                df_updates = df_updates.drop_duplicates(subset=['recruiter_id'], keep='last')
                con.register("df_updates", df_updates)
                
                col_types = {r[0]: r[1] for r in schema_info}
                update_cols = set(df_updates.columns) - {'recruiter_id'}
                select_parts = []
                for c in base_cols:
                    if c == 'recruiter_id':
                        select_parts.append('b.recruiter_id')
                    elif c in update_cols:
                        target_t = col_types.get(c, 'VARCHAR')
                        if target_t == 'DOUBLE' and c in ('repair_reason', 'raw_data', 'historical_company_id', 'company_domain_id', 'merged_into_id'):
                            select_parts.append(f'COALESCE(TRY_CAST(u.{c} AS VARCHAR), TRY_CAST(b.{c} AS VARCHAR)) AS {c}')
                        else:
                            select_parts.append(f'COALESCE(TRY_CAST(u.{c} AS {target_t}), b.{c}) AS {c}')
                    else:
                        select_parts.append(f'b.{c}')

                con.execute(f"""
                    COPY (
                        SELECT {", ".join(select_parts)}
                        FROM read_parquet('{target_p}') b
                        LEFT JOIN df_updates u ON b.recruiter_id = u.recruiter_id
                    ) TO '{tmp_file.replace(os.sep, "/")}' (FORMAT PARQUET)
                """)
                con.close()
                
                self._replace_validated(tmp_file, base_cols)
                logger.info(f"Updated {len(valid_updates)} records in Parquet via DuckDB in {time.time() - start_time:.2f}s")
                
                # Reload the read replica
                recruiter_store.reload()
                return len(valid_updates)
            except Exception as e:
                logger.error(f"Failed to update Parquet: {e}")
                if os.path.exists(tmp_file):
                    os.remove(tmp_file)
                raise

    def _trigger_upload(self):
        # Disabled: Keep operations local to the Parquet file to avoid hitting storage quotas
        pass

    def _upload_to_supabase(self):
        pass

parquet_writer = ParquetWriter()
