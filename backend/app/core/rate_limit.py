import threading
import time
from collections import defaultdict, deque
from fastapi import HTTPException, Request, status

from app.core.config import (
    LOGIN_LOCKOUT_MINUTES,
    LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
    LOGIN_RATE_LIMIT_WINDOW_SECONDS,
    TRUSTED_PROXY_IPS,
)


def extract_client_ip(request: Request) -> str:
    direct_ip = request.client.host if request.client else "unknown"
    if direct_ip in TRUSTED_PROXY_IPS:
        forwarded_for = request.headers.get("x-forwarded-for", "")
        if forwarded_for:
            first_hop = forwarded_for.split(",")[0].strip()
            if first_hop:
                return first_hop
    return direct_ip


class LoginRateLimiter:
    """In-memory sliding-window rate limiter & temporary lockout for login endpoints."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._ip_attempts: dict[str, deque[float]] = defaultdict(deque)
        self._failed_counts: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self._lockouts: dict[tuple[str, str], float] = {}

    def _prune(self, dq: deque[float], cutoff: float) -> None:
        while dq and dq[0] < cutoff:
            dq.popleft()

    def check_allowed(self, ip: str, username: str) -> None:
        now = time.monotonic()
        uname = username.strip().lower()
        key = (ip, uname)

        with self._lock:
            locked_until = self._lockouts.get(key)
            if locked_until and now < locked_until:
                retry_after = max(1, int(locked_until - now))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"เข้าสู่ระบบผิดเกินจำนวนครั้งที่กำหนด กรุณารอสักครู่แล้วลองใหม่ ({retry_after} วินาที)",
                    headers={"Retry-After": str(retry_after)},
                )
            if locked_until and now >= locked_until:
                self._lockouts.pop(key, None)
                self._failed_counts.pop(key, None)

            ip_dq = self._ip_attempts[ip]
            self._prune(ip_dq, now - LOGIN_RATE_LIMIT_WINDOW_SECONDS)
            if len(ip_dq) >= LOGIN_RATE_LIMIT_MAX_ATTEMPTS:
                retry_after = max(
                    1, int(LOGIN_RATE_LIMIT_WINDOW_SECONDS - (now - ip_dq[0]))
                )
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"มีการพยายามเข้าสู่ระบบถี่เกินไป กรุณารอ {retry_after} วินาทีแล้วลองใหม่",
                    headers={"Retry-After": str(retry_after)},
                )
            ip_dq.append(now)

    def record_failure(self, ip: str, username: str) -> None:
        now = time.monotonic()
        uname = username.strip().lower()
        key = (ip, uname)
        lockout_seconds = LOGIN_LOCKOUT_MINUTES * 60

        with self._lock:
            dq = self._failed_counts[key]
            self._prune(dq, now - lockout_seconds)
            dq.append(now)
            if len(dq) >= LOGIN_RATE_LIMIT_MAX_ATTEMPTS:
                self._lockouts[key] = now + lockout_seconds

    def record_success(self, ip: str, username: str) -> None:
        uname = username.strip().lower()
        key = (ip, uname)
        with self._lock:
            self._failed_counts.pop(key, None)
            self._lockouts.pop(key, None)

    def reset(self) -> None:
        with self._lock:
            self._ip_attempts.clear()
            self._failed_counts.clear()
            self._lockouts.clear()


login_rate_limiter = LoginRateLimiter()
