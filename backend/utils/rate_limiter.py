"""
GDPR (Art. 32) Authentication Brute-Force Defense — Sliding-Window Rate Limiter
-------------------------------------------------------------------------------
Zero-dependency, thread-safe in-memory sliding-window rate limiter designed for
FastAPI endpoints deployed behind Cloudflare + Render reverse proxies.

Client IP Extraction Order:
  1. CF-Connecting-IP (Cloudflare edge true client IP)
  2. First IP in X-Forwarded-For (reverse proxy chain client IP)
  3. request.client.host (direct socket fallback)
"""

from collections import deque
import math
import threading
import time
from typing import Deque, Dict, Tuple

from fastapi import HTTPException, Request


def get_client_ip(request: Request) -> str:
    """
    Extracts the real client IP address safely under Cloudflare + Render proxies.
    """
    cf_ip = (request.headers.get("CF-Connecting-IP") or "").strip()
    if cf_ip:
        return cf_ip

    xff = (request.headers.get("X-Forwarded-For") or "").strip()
    if xff:
        first_ip = xff.split(",")[0].strip()
        if first_ip:
            return first_ip

    if request.client and request.client.host:
        return str(request.client.host).strip()

    return "unknown"


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window request limiter."""

    def __init__(self, max_tracked_keys: int = 10000):
        self._buckets: Dict[str, Deque[float]] = {}
        self._lock = threading.Lock()
        self._max_tracked_keys = max_tracked_keys

    def check(self, key: str, max_requests: int, window_seconds: int) -> Tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - window_seconds

        with self._lock:
            if len(self._buckets) > self._max_tracked_keys:
                stale_keys = [
                    k for k, dq in self._buckets.items()
                    if not dq or dq[-1] <= cutoff
                ]
                for k in stale_keys:
                    self._buckets.pop(k, None)

            bucket = self._buckets.get(key)
            if bucket is None:
                bucket = deque()
                self._buckets[key] = bucket

            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if len(bucket) >= max_requests:
                oldest = bucket[0]
                retry_after = max(1, int(math.ceil((oldest + window_seconds) - now)))
                return False, retry_after

            bucket.append(now)
            return True, 0

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


default_rate_limiter = SlidingWindowRateLimiter()


def rate_limit(
    scope: str,
    max_requests: int,
    window_seconds: int,
    limiter: SlidingWindowRateLimiter = default_rate_limiter,
):
    def _dependency(request: Request) -> None:
        client_ip = get_client_ip(request)
        bucket_key = f"{scope}:{client_ip}"
        allowed, retry_after = limiter.check(bucket_key, max_requests, window_seconds)
        if not allowed:
            raise HTTPException(
                status_code=429,
                detail="Too many requests. Please try again later.",
                headers={"Retry-After": str(retry_after)},
            )

    return _dependency

