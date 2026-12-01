import json
import duckdb
import pytest
from scripts import recover_analytics_mirror as recovery


@pytest.mark.parametrize('failure', [None, 'corrupt', 'schema', 'missing', 'replace', 'count'])
def test_recovery(tmp_path, monkeypatch, failure):
    source = tmp_path / 'source.parquet'
    target = tmp_path / 'target.parquet'
    manifest = tmp_path / 'schema.json'
    target.write_bytes(b'damaged original')
    with duckdb.connect() as con:
        con.execute("COPY (SELECT 1 recruiter_id, NULL::VARCHAR email, NULL::VARCHAR phone, NULL::INTEGER company_id, 'CA' state, false needs_review, NULL::VARCHAR state_source) TO ? (FORMAT PARQUET)", [str(source)])
        schema = {r[0]: r[1] for r in con.execute('DESCRIBE SELECT * FROM read_parquet(?)', [str(source)]).fetchall()}
    if failure == 'corrupt':
        source.write_bytes(b'invalid footer')
    if failure == 'schema':
        schema['state_source'] = 'INTEGER'
    if failure == 'missing':
        schema['application_required_column'] = 'VARCHAR'
    manifest.write_text(json.dumps(schema))
    if failure == 'replace':
        monkeypatch.setattr(recovery, 'safe_replace_parquet', lambda *args: False)
    if failure:
        with pytest.raises(Exception):
            recovery.recover(source, target, 2 if failure == 'count' else 1, manifest)
        assert target.read_bytes() == b'damaged original'
    else:
        recovery.recover(source, target, 1, manifest)
        with duckdb.connect() as con:
            assert con.execute('SELECT COUNT(*) FROM read_parquet(?)', [str(target)]).fetchone()[0] == 1
        assert target.read_bytes() == (tmp_path / 'target.parquet.last-known-good').read_bytes()
    assert list(tmp_path.glob('target.parquet.preserved-*'))[0].read_bytes() == b'damaged original'
