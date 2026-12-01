import duckdb
import pytest
from app.services import parquet_writer as writer


def test_existing_mirror_allocates_next_id(tmp_path, monkeypatch):
    path = str(tmp_path / 'mirror.parquet')
    with duckdb.connect() as con:
        con.execute("COPY (SELECT 41 AS recruiter_id) TO ? (FORMAT PARQUET)", [path])
    monkeypatch.setattr(writer, 'PARQUET_FILE', path)
    monkeypatch.setattr(writer.recruiter_store, 'reload', lambda: None)
    records = [{}]
    assert writer.ParquetWriter().append_records(records) == 1
    assert records[0]['recruiter_id'] == 42
    with duckdb.connect() as con:
        assert con.execute('SELECT MAX(recruiter_id) FROM read_parquet(?)', [path]).fetchone()[0] == 42


def test_validation_failure_preserves_target(tmp_path, monkeypatch):
    target = tmp_path / 'mirror.parquet'
    candidate = tmp_path / 'candidate.parquet'
    target.write_bytes(b'original')
    candidate.write_bytes(b'broken')
    monkeypatch.setattr(writer, 'PARQUET_FILE', str(target))
    with pytest.raises(Exception):
        writer.ParquetWriter()._replace_validated(str(candidate), None)
    assert target.read_bytes() == b'original'


def test_replacement_failure_preserves_both_files(tmp_path, monkeypatch):
    target = tmp_path / 'mirror'
    candidate = tmp_path / 'candidate'
    target.write_bytes(b'original')
    candidate.write_bytes(b'candidate')
    def fail(*args):
        raise OSError('replacement failed')
    monkeypatch.setattr(writer.os, 'replace', fail)
    with pytest.raises(OSError):
        writer.safe_replace_parquet(str(candidate), str(target))
    assert target.read_bytes() == b'original'
    assert candidate.read_bytes() == b'candidate'


def test_abandoned_lock_file_is_reusable(tmp_path):
    target = str(tmp_path / 'mirror')
    (tmp_path / 'mirror.write.lock').write_text('dead owner')
    with writer.parquet_write_lock(target, timeout=.1):
        pass
