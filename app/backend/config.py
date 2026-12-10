import os
import re

APP_VERSION = os.environ.get("APP_VERSION", "1.0.0")
JWT_SECRET = os.environ.get("JWT_SECRET", "")
MIN_JWT_SECRET_BYTES = 32
JWT_EXP_SECONDS = int(os.environ.get("JWT_EXP_SECONDS", "86400"))

DATABASE_URL_RAW = os.environ.get("DATABASE_URL", "").strip()
REDIS_URL = os.environ.get("REDIS_URL", "").strip()
REDIS_HOST = os.environ.get("REDIS_HOST", "").strip()
REDIS_PORT = int(os.environ.get("REDIS_PORT", "6379"))
REDIS_PASSWORD = os.environ.get("REDIS_PASSWORD") or None
CACHE_TTL = int(os.environ.get("CACHE_TTL", "30"))
UPLOAD_DIR = os.environ.get("UPLOAD_DIR", "/app/uploads")

S3_ENDPOINT = os.environ.get("S3_ENDPOINT", "").strip()
S3_BUCKET = os.environ.get("S3_BUCKET", "").strip()
S3_ACCESS_KEY = os.environ.get("S3_ACCESS_KEY", "").strip()
S3_SECRET_KEY = os.environ.get("S3_SECRET_KEY", "").strip()

ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg", "webp", "pdf"}
MAX_RECEIPT_BYTES = 5 * 1024 * 1024  # 5 MB
VALID_TX_TYPES = {"income", "expense"}

DEFAULT_CATEGORY = "OTHER"
VALID_CATEGORIES = {
    "MEMBERSHIP_FEE",
    "FOOD_SNACK",
    "VENUE_RENTAL",
    "SUPPLIES",
    "EVENT",
    "OTHER",
}

ROLE_OWNER = "OWNER"
ROLE_VICE_OWNER = "VICE_OWNER"
ROLE_TREASURER = "TREASURER"
ROLE_AUDITOR = "AUDITOR"
ROLE_MEMBER = "MEMBER"

VALID_ROLES = {ROLE_OWNER, ROLE_VICE_OWNER, ROLE_TREASURER, ROLE_AUDITOR, ROLE_MEMBER}
ASSIGNABLE_ROLES = {ROLE_VICE_OWNER, ROLE_TREASURER, ROLE_AUDITOR, ROLE_MEMBER}
LEDGER_WRITE_ROLES = {ROLE_OWNER, ROLE_VICE_OWNER, ROLE_TREASURER}
AUDIT_READ_ROLES = {ROLE_OWNER, ROLE_VICE_OWNER, ROLE_AUDITOR}
MEMBER_MANAGE_ROLES = {ROLE_OWNER, ROLE_VICE_OWNER}

USERNAME_RE = re.compile(r"^[a-zA-Z0-9_.-]{3,32}$")


def normalize_database_url(raw_url: str) -> str:
    """Resolve DATABASE_URL with SQLite fallback for standalone local runs."""
    if not raw_url:
        return "sqlite:////tmp/clearledger.db"
    if raw_url.startswith("postgres://"):
        return "postgresql+psycopg2://" + raw_url[len("postgres://") :]
    if raw_url.startswith("mysql://"):
        return "mysql+pymysql://" + raw_url[len("mysql://") :]
    return raw_url


DATABASE_URL = normalize_database_url(DATABASE_URL_RAW)
IS_SQLITE = DATABASE_URL.startswith("sqlite:")


def s3_enabled() -> bool:
    """Check whether all required S3/MinIO configuration variables are set."""
    return bool(S3_ENDPOINT and S3_BUCKET and S3_ACCESS_KEY and S3_SECRET_KEY)
