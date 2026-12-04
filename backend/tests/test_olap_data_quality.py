from app.olap_sidecar import MemoryOLAPSidecar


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
