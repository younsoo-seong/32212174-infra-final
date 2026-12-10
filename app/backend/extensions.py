import json
from typing import Any

import boto3
import redis
from prometheus_client import Counter

from config import CACHE_TTL, REDIS_HOST, REDIS_PASSWORD, REDIS_PORT, REDIS_URL, S3_ACCESS_KEY, S3_ENDPOINT, S3_SECRET_KEY

HTTP_REQUESTS_TOTAL = Counter(
    "clearledger_http_requests_total",
    "Total HTTP requests handled by ClearLedger",
    ["method", "endpoint", "status"],
)
CACHE_HITS_TOTAL = Counter(
    "clearledger_cache_hits_total",
    "Total Redis cache hits",
    ["resource"],
)
CACHE_MISSES_TOTAL = Counter(
    "clearledger_cache_misses_total",
    "Total Redis cache misses",
    ["resource"],
)
AUTH_FAILURES_TOTAL = Counter(
    "clearledger_auth_failures_total",
    "Total unauthorized/forbidden requests blocked",
    ["endpoint"],
)


def get_redis_client() -> redis.Redis | None:
    """Return a Redis client from REDIS_URL or REDIS_HOST, else None."""
    if REDIS_URL:
        return redis.from_url(
            REDIS_URL,
            decode_responses=True,
            socket_connect_timeout=2,
            socket_timeout=2,
        )
    if REDIS_HOST:
        return redis.Redis(
            host=REDIS_HOST,
            port=REDIS_PORT,
            password=REDIS_PASSWORD,
            decode_responses=True,
            socket_connect_timeout=2,
            socket_timeout=2,
        )
    return None


def get_s3_client():
    """Create an S3/MinIO client from environment credentials."""
    return boto3.client(
        "s3",
        endpoint_url=S3_ENDPOINT,
        aws_access_key_id=S3_ACCESS_KEY,
        aws_secret_access_key=S3_SECRET_KEY,
    )


def group_cache_keys(group_id: int) -> tuple[str, str]:
    return (
        f"clearledger:group:{group_id}:balance",
        f"clearledger:group:{group_id}:transactions",
    )


def read_with_cache(resource: str, cache_key: str, db_loader, nocache: bool) -> tuple[Any, bool, str]:
    """Read resource via Redis Cache-Aside, bypassing when nocache=True or Redis unavailable."""
    client = None if nocache else get_redis_client()
    if client is not None:
        try:
            cached_raw = client.get(cache_key)
            if cached_raw is not None:
                CACHE_HITS_TOTAL.labels(resource=resource).inc()
                return json.loads(cached_raw), True, "redis"
        except (redis.RedisError, json.JSONDecodeError):
            pass

    CACHE_MISSES_TOTAL.labels(resource=resource).inc()
    data = db_loader()

    if client is not None:
        try:
            client.setex(cache_key, CACHE_TTL, json.dumps(data))
        except redis.RedisError:
            pass

    return data, False, "db"


def invalidate_group_caches(group_id: int) -> None:
    """Immediately delete cached balance and transactions keys for a group."""
    client = get_redis_client()
    if client is None:
        return
    try:
        balance_key, tx_key = group_cache_keys(group_id)
        client.delete(balance_key, tx_key)
    except redis.RedisError:
        pass
