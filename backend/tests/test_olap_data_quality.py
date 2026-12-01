from app.olap_sidecar import MemoryOLAPSidecar
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.models.staging_models import DiscoveryStaging
from app.services.ingestion_funnel import UniversalIngestionFunnel


def test_parquet_failure_uses_truthful_postgres_metrics(monkeypatch):
    sidecar = MemoryOLAPSidecar()
    postgres_metrics = {
        "total_recruiters": 12,
        "known_state_count": 8,
        "unknown_state_count": 4,
        "explicit_state_count": 1,
        "inferred_state_count": 5,
        "unprovenanced_state_count": 2,
    }

    def parquet_failure():
        raise RuntimeError("invalid Parquet footer")

    monkeypatch.setattr(sidecar, "_from_parquet", parquet_failure)
    monkeypatch.setattr(sidecar, "_from_postgres", lambda: postgres_metrics)

    response = sidecar.refresh(user_id=1, force=True)

    assert response["data_source"] == "postgres"
    assert response["source_healthy"] is False
    assert response["metrics"] == postgres_metrics
    assert response["total_recruiters"] == postgres_metrics["total_recruiters"]
    assert response["metrics"]["unknown_state_count"] == 4
    assert response["metrics"]["explicit_state_count"] != response["metrics"]["total_recruiters"]


def test_state_provenance_classes_are_disjoint():
    metrics = MemoryOLAPSidecar._metrics_from_row((10, 5, 4, 8, 7, 3, 2, 3, 1, 4, 2))

    assert metrics["known_state_count"] == (
        metrics["explicit_state_count"]
        + metrics["inferred_state_count"]
        + metrics["unprovenanced_state_count"]
    )
    assert metrics["known_state_count"] + metrics["unknown_state_count"] == metrics["total_recruiters"]


def test_unavailable_has_no_invented_metrics(monkeypatch):
    sidecar = MemoryOLAPSidecar()
    def fail():
        raise RuntimeError('Source unavailable')
    monkeypatch.setattr(sidecar, '_from_parquet', fail)
    monkeypatch.setattr(sidecar, '_from_postgres', fail)
    result = sidecar.refresh(1, force=True)
    assert result['data_source'] == 'unavailable'
    assert result['metrics'] == {}
    assert 'total_recruiters' not in result


def test_duplicate_collision_does_not_poison_the_next_batch_record(monkeypatch):
    engine = create_engine("sqlite://")
    DiscoveryStaging.__table__.create(engine)
    duplicate = DiscoveryStaging(batch_id="batch", discovery_id="one", device_id="device", owner_user_id=1)
    following = DiscoveryStaging(batch_id="batch", discovery_id="two", device_id="device", owner_user_id=1)
    funnel = UniversalIngestionFunnel()

    with Session(engine) as db:
        db.add_all([duplicate, following])
        db.commit()

        calls = []

        def process(staged, _db):
            calls.append(staged.discovery_id)
            if staged.discovery_id == "one":
                _db.add(DiscoveryStaging(batch_id="batch", discovery_id="one", device_id="device", owner_user_id=1))
                _db.flush()
            return {"status": "ENRICHED"}

        monkeypatch.setattr(funnel, "process_staging_record", process)
        result = funnel.process_staging_batch(db, limit=2)

        db.expire_all()
        saved_duplicate = db.query(DiscoveryStaging).filter_by(discovery_id="one").one()
        assert calls == ["one", "two"]
        assert saved_duplicate.decision == "DUPLICATE"
        assert result["enriched_existing"] == 2
