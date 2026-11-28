"""S3 storage adapter with in-memory fallback for local/test runs without LocalStack."""

from __future__ import annotations

from typing import Any

import boto3
from botocore.exceptions import BotoCoreError, ClientError

from app.config import settings


class StorageBackend:
    """Abstraction over S3 quarantine, documents, and packs buckets."""

    def __init__(self) -> None:
        self._memory: dict[tuple[str, str], bytes] = {}

    def _use_memory(self) -> bool:
        return settings.APP_ENV == "local" and not settings.SQS_QUEUE_URL

    def _client(self) -> Any:
        return boto3.client("s3", region_name=settings.AWS_REGION)

    def put_bytes(self, bucket: str, key: str, data: bytes) -> None:
        if self._use_memory():
            self._memory[(bucket, key)] = data
            return
        kwargs: dict[str, Any] = {"Bucket": bucket, "Key": key, "Body": data}
        if settings.KMS_KEY_ARN:
            kwargs["ServerSideEncryption"] = "aws:kms"
            kwargs["SSEKMSKeyId"] = settings.KMS_KEY_ARN
        self._client().put_object(**kwargs)

    def get_bytes(self, bucket: str, key: str) -> bytes:
        if self._use_memory():
            if (bucket, key) not in self._memory:
                raise FileNotFoundError(f"Missing object {bucket}/{key}")
            return self._memory[(bucket, key)]
        resp = self._client().get_object(Bucket=bucket, Key=key)
        return bytes(resp["Body"].read())

    def copy_object(self, src_bucket: str, src_key: str, dst_bucket: str, dst_key: str) -> None:
        if self._use_memory():
            self.put_bytes(dst_bucket, dst_key, self.get_bytes(src_bucket, src_key))
            return
        kwargs: dict[str, Any] = {
            "CopySource": {"Bucket": src_bucket, "Key": src_key},
            "Bucket": dst_bucket,
            "Key": dst_key,
        }
        if settings.KMS_KEY_ARN:
            kwargs["ServerSideEncryption"] = "aws:kms"
            kwargs["SSEKMSKeyId"] = settings.KMS_KEY_ARN
        self._client().copy_object(**kwargs)

    def create_presigned_post(self, bucket: str, key: str, mime: str, max_bytes: int) -> dict[str, Any]:
        if self._use_memory():
            return {
                "url": f"/v1/documents/local-upload/{key}",
                "fields": {"key": key, "Content-Type": mime},
            }
        try:
            return dict(
                self._client().generate_presigned_post(
                    Bucket=bucket,
                    Key=key,
                    Fields={"Content-Type": mime},
                    Conditions=[
                        {"Content-Type": mime},
                        ["content-length-range", 1, max_bytes],
                    ],
                    ExpiresIn=settings.PRESIGNED_URL_TTL_SECONDS,
                )
            )
        except (BotoCoreError, ClientError) as exc:
            raise RuntimeError("Failed to generate presigned upload URL.") from exc

    def create_presigned_get(self, bucket: str, key: str) -> str:
        if self._use_memory():
            return f"/v1/documents/local-object/{key}"
        return str(
            self._client().generate_presigned_url(
                "get_object",
                Params={"Bucket": bucket, "Key": key},
                ExpiresIn=settings.PRESIGNED_URL_TTL_SECONDS,
            )
        )


storage = StorageBackend()
