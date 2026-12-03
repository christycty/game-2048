"""SQLite-backed opaque replay blobs with TTL (survives process restart)."""

from __future__ import annotations

import json
import secrets
import sqlite3
import time
from pathlib import Path
from typing import Any


class ReplayStore:
    def __init__(self, db_path: str, ttl_seconds: float) -> None:
        self._path = db_path
        self._ttl_seconds = float(ttl_seconds)
        # `:memory:` is per-connection; hold one conn so create/get share the DB.
        self._hold_conn = db_path == ":memory:"
        self._conn: sqlite3.Connection | None = None
        if not self._hold_conn:
            parent = Path(db_path).parent
            if str(parent) not in ("", "."):
                parent.mkdir(parents=True, exist_ok=True)
        self._init_db()

    def _raw_connect(self) -> sqlite3.Connection:
        if self._hold_conn:
            if self._conn is None:
                self._conn = sqlite3.connect(":memory:", check_same_thread=False)
                self._conn.row_factory = sqlite3.Row
            return self._conn
        conn = sqlite3.connect(self._path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        return conn

    def _release(self, conn: sqlite3.Connection) -> None:
        if not self._hold_conn:
            conn.close()

    def _init_db(self) -> None:
        conn = self._raw_connect()
        try:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS replays (
                    id TEXT PRIMARY KEY,
                    payload TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    expires_at REAL NOT NULL
                )
                """
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_replays_expires_at ON replays(expires_at)")
            conn.commit()
        finally:
            self._release(conn)

    def _purge(self, conn: sqlite3.Connection, now: float) -> None:
        conn.execute("DELETE FROM replays WHERE expires_at <= ?", (now,))

    def create(self, payload: dict[str, Any], *, now: float | None = None) -> str:
        """Insert payload; return opaque id. Caller must already validate schema."""
        now = time.time() if now is None else now
        replay_id = secrets.token_urlsafe(16)
        expires_at = now + self._ttl_seconds
        body = json.dumps(payload, separators=(",", ":"))
        conn = self._raw_connect()
        try:
            self._purge(conn, now)
            conn.execute(
                "INSERT INTO replays (id, payload, created_at, expires_at) VALUES (?, ?, ?, ?)",
                (replay_id, body, now, expires_at),
            )
            conn.commit()
        finally:
            self._release(conn)
        return replay_id

    def get(self, replay_id: str, *, now: float | None = None) -> dict[str, Any] | None:
        now = time.time() if now is None else now
        conn = self._raw_connect()
        try:
            self._purge(conn, now)
            row = conn.execute(
                "SELECT payload, expires_at FROM replays WHERE id = ?",
                (replay_id,),
            ).fetchone()
            if row is None:
                return None
            if float(row["expires_at"]) <= now:
                conn.execute("DELETE FROM replays WHERE id = ?", (replay_id,))
                conn.commit()
                return None
            # Persist lazy purge of other expired rows from this read.
            conn.commit()
            return json.loads(row["payload"])
        finally:
            self._release(conn)
