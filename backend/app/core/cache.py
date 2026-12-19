"""Lightweight thread-safe in-memory TTL cache for read-heavy analytics endpoints."""

from threading import Lock
import time
from typing import Any, Optional, Tuple


class TTLCache:
    def __init__(self, default_ttl: float = 60.0, max_items: int = 256) -> None:
        self.default_ttl = default_ttl
        self.max_items = max_items
        self._store: dict[Any, Tuple[float, Any]] = {}
        self._lock = Lock()

    def get(self, key: Any) -> Optional[Any]:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if not entry:
                return None
            expires_at, value = entry
            if now >= expires_at:
                self._store.pop(key, None)
                return None
            return value

    def set(self, key: Any, value: Any, ttl: Optional[float] = None) -> None:
        expires_at = time.monotonic() + (ttl if ttl is not None else self.default_ttl)
        with self._lock:
            if len(self._store) >= self.max_items:
                # Evict oldest entry
                oldest_key = min(self._store.keys(), key=lambda k: self._store[k][0])
                self._store.pop(oldest_key, None)
            self._store[key] = (expires_at, value)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()


api_cache = TTLCache(default_ttl=60.0, max_items=256)
