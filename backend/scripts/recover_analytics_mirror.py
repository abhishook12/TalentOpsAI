"""Recover from an operator-approved authoritative Parquet snapshot."""
import argparse
import json
import os
from pathlib import Path
import shutil
import tempfile
from uuid import uuid4
import duckdb
from app.olap_sidecar import MemoryOLAPSidecar
from app.services.parquet_writer import parquet_write_lock, validate_parquet_candidate, safe_replace_parquet


def recover(source, target, expected_rows, schema_manifest):
    source, target = Path(source).resolve(), Path(target).resolve()
    if source == target:
        raise ValueError('Authoritative source must be separate from the target')
    with parquet_write_lock(str(target)):
        if target.exists():
            shutil.copy2(target, str(target) + '.preserved-' + uuid4().hex)
        descriptor, candidate = tempfile.mkstemp(dir=target.parent, suffix='.parquet')
        os.close(descriptor)
        try:
            shutil.copyfile(source, candidate)
            with open(schema_manifest, encoding='utf-8') as manifest:
                expected_schema = json.load(manifest)
            required = {'recruiter_id', 'email', 'phone', 'company_id', 'state', 'state_source', 'needs_review'}
            if not isinstance(expected_schema, dict) or not required.issubset(expected_schema):
                raise ValueError('Approved schema must include identity and Analytics columns')
            with duckdb.connect() as con:
                actual_schema = {row[0]: row[1] for row in con.execute(
                    'DESCRIBE SELECT * FROM read_parquet(?)', [candidate]).fetchall()}
            if actual_schema != expected_schema:
                raise ValueError('Candidate columns or types differ from the approved full schema')
            if validate_parquet_candidate(candidate) != expected_rows:
                raise ValueError('Candidate row count differs from approved catalog count')
            with duckdb.connect() as con:
                con.read_parquet(candidate).create_view('recruiters')
                metrics = MemoryOLAPSidecar._metrics_from_row(con.execute(MemoryOLAPSidecar._aggregate_sql()).fetchone())
                assert metrics['known_state_count'] + metrics['unknown_state_count'] == expected_rows
                assert sum(metrics[key] for key in ('explicit_state_count', 'inferred_state_count', 'unprovenanced_state_count')) == metrics['known_state_count']
            backup = str(target) + '.last-known-good'
            shutil.copyfile(candidate, backup + '.candidate')
            os.replace(backup + '.candidate', backup)
            if not safe_replace_parquet(candidate, str(target)):
                raise RuntimeError('Promotion failed; preserved file and validated backup remain available')
        finally:
            if os.path.exists(candidate):
                os.unlink(candidate)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True)
    parser.add_argument('--target', required=True)
    parser.add_argument('--expected-rows', required=True, type=int)
    parser.add_argument('--schema-manifest', required=True)
    args = parser.parse_args()
    recover(args.source, args.target, args.expected_rows, args.schema_manifest)
