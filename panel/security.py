"""Shared SQLite rate limits; no device keys, customer URLs or raw IPs are stored."""
import hashlib
import sqlite3
import time
from pathlib import Path

from fastapi import HTTPException


LOGIN_BURST_LIMIT = 8
LOGIN_HOURLY_LIMIT = 24


def check_login_attempt(limiter, realm, request):
    # Keep the admin and reseller budgets independent. Use the ASGI client,
    # which can be set by a trusted proxy, instead of reading forwarded headers.
    client = request.client.host if request.client else "unknown"
    limiter.check_windows(client, (
        (f"{realm}-login-burst", LOGIN_BURST_LIMIT, 300),
        (f"{realm}-login-hourly", LOGIN_HOURLY_LIMIT, 3600),
    ))


class RateLimiter:
    def __init__(self, path):
        self.path = str(path)
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        with sqlite3.connect(self.path) as db:
            db.execute('PRAGMA journal_mode=WAL')
            db.execute('CREATE TABLE IF NOT EXISTS limits (bucket TEXT PRIMARY KEY, started INTEGER NOT NULL, hits INTEGER NOT NULL)')

    def check(self, scope, identity, limit, seconds=60, now=None):
        self.check_windows(identity, ((scope, limit, seconds),), now=now)

    def check_windows(self, identity, windows, now=None):
        now = int(time.time() if now is None else now)
        with sqlite3.connect(self.path, timeout=5) as db:
            db.execute('BEGIN IMMEDIATE')
            db.execute('DELETE FROM limits WHERE started <= ?', (now - 3600,))
            retry_after = 0
            updates = []
            for scope, limit, seconds in windows:
                bucket = hashlib.sha256((scope + ':' + identity).encode()).hexdigest()
                row = db.execute('SELECT started,hits FROM limits WHERE bucket=?', (bucket,)).fetchone()
                if row is None or now >= row[0] + seconds:
                    updates.append((bucket, now, 1))
                    continue
                started, hits = row
                if hits >= limit:
                    retry_after = max(retry_after, started + seconds - now)
                updates.append((bucket, started, hits + 1))
            if retry_after:
                raise HTTPException(429, 'Too many requests', headers={'Retry-After': str(retry_after)})
            db.executemany('INSERT OR REPLACE INTO limits VALUES(?,?,?)', updates)
