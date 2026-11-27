from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application configuration loaded from environment / SSM. No secrets hard-coded."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    APP_ENV: Literal["local", "dev", "staging", "prod"] = "local"
    AWS_REGION: str = "ap-south-1"
    BEDROCK_MODEL_ID: str = "anthropic.claude-3-5-sonnet-20241022-v2:0"
    LLM_PROVIDER: Literal["bedrock", "mock"] = "mock"
    OCR_PROVIDER: Literal["textract", "mock"] = "mock"

    CONFIDENCE_THRESHOLD: float = 0.85
    MAX_DOCS_PER_CASE: int = 40
    MAX_PAGES_PER_DOC: int = 30
    MAX_FILE_MB: int = 15
    PRESIGNED_URL_TTL_SECONDS: int = 300
    DEFAULT_RETENTION_DAYS: int = 30
    COST_CAP_PER_CASE: float = 5.0

    COGNITO_USER_POOL_ID: str = ""
    COGNITO_APP_CLIENT_ID: str = ""
    DB_SECRET_ARN: str = ""
    KMS_KEY_ARN: str = ""

    DATABASE_URL: str = "postgresql+asyncpg://duesdesk:duesdesk@localhost:5432/duesdesk"
    DATABASE_URL_SYNC: str = "postgresql+psycopg2://duesdesk:duesdesk@localhost:5432/duesdesk"

    S3_BUCKET_QUARANTINE: str = "duesdesk-quarantine-local"
    S3_BUCKET_DOCUMENTS: str = "duesdesk-documents-local"
    S3_BUCKET_PACKS: str = "duesdesk-packs-local"
    SQS_QUEUE_URL: str = ""

    CORS_ORIGINS: list[str] = ["http://localhost:8443", "http://localhost:5173"]
    ALLOW_MOCK_AUTH: bool = True


settings = Settings()
