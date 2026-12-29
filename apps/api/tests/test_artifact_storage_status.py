"""Artifact storage readiness reporting."""

from types import SimpleNamespace

from app.services.artifact_storage import describe_artifact_storage


def test_describe_local_ready():
    settings = SimpleNamespace(
        export_storage_backend="local",
        export_storage_path=".data/exports-test",
        s3_endpoint_url="",
        s3_bucket="",
        s3_access_key_id="",
        s3_secret_access_key="",
        s3_region="us-east-1",
    )
    out = describe_artifact_storage(settings)  # type: ignore[arg-type]
    assert out["backend"] == "local"
    assert out["ready"] is True
    assert out["missing"] == []


def test_describe_s3_missing_keys():
    settings = SimpleNamespace(
        export_storage_backend="s3",
        export_storage_path=".data/exports",
        s3_endpoint_url="https://example.r2.cloudflarestorage.com",
        s3_bucket="spatial-exports",
        s3_access_key_id="",
        s3_secret_access_key="",
        s3_region="auto",
    )
    out = describe_artifact_storage(settings)  # type: ignore[arg-type]
    assert out["backend"] == "s3"
    assert out["ready"] is False
    assert "S3_ACCESS_KEY_ID" in out["missing"]
    assert "S3_SECRET_ACCESS_KEY" in out["missing"]


def test_describe_s3_ready():
    settings = SimpleNamespace(
        export_storage_backend="s3",
        export_storage_path=".data/exports",
        s3_endpoint_url="https://example.r2.cloudflarestorage.com",
        s3_bucket="spatial-exports",
        s3_access_key_id="ak",
        s3_secret_access_key="sk",
        s3_region="auto",
    )
    out = describe_artifact_storage(settings)  # type: ignore[arg-type]
    assert out["ready"] is True
    assert out["missing"] == []
    assert out["region"] == "auto"
