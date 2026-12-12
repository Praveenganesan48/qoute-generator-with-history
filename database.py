from __future__ import annotations

import hashlib
import os
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any


def get_db_path() -> str:
    configured = os.environ.get("QUOTES_DB_PATH", "").strip()
    if configured:
        return str(Path(configured).resolve())
    return str(Path(__file__).resolve().parent / "quotes.db")


def get_connection(db_path: str | None = None) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path or get_db_path(), timeout=10.0)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: str | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS quotes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                quote TEXT NOT NULL UNIQUE,
                author TEXT NOT NULL,
                fetched_at TEXT NOT NULL
            );
            """
        )
        conn.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_quotes_id_desc ON quotes (id DESC);
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                first_name TEXT NOT NULL,
                last_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                created_at TEXT NOT NULL
            );
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER,
                mode TEXT NOT NULL CHECK(mode IN ('email', 'guest')),
                first_name TEXT NOT NULL,
                last_name TEXT NOT NULL,
                email TEXT,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL
            );
            """
        )
        conn.commit()


def save_quote_if_new(
    quote_text: str, author_name: str, db_path: str | None = None
) -> tuple[dict[str, Any], bool]:
    normalized_quote = quote_text.strip()
    normalized_author = author_name.strip() or "Unknown"
    fetched_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    with get_connection(db_path) as conn:
        cursor = conn.execute(
            """
            INSERT OR IGNORE INTO quotes (quote, author, fetched_at)
            VALUES (?, ?, ?)
            """,
            (normalized_quote, normalized_author, fetched_at),
        )
        conn.commit()

        if cursor.rowcount == 0:
            row = conn.execute(
                """
                SELECT id, quote, author, fetched_at
                FROM quotes
                WHERE quote = ?
                LIMIT 1
                """,
                (normalized_quote,),
            ).fetchone()
            if row is None:
                raise RuntimeError("Existing quote could not be retrieved after duplicate check.")
            return dict(row), True

        row = conn.execute(
            """
            SELECT id, quote, author, fetched_at
            FROM quotes
            WHERE id = ?
            LIMIT 1
            """,
            (cursor.lastrowid,),
        ).fetchone()
        if row is None:
            raise RuntimeError("Newly saved quote could not be retrieved.")
        return dict(row), False


def get_latest_quotes(limit: int = 10, db_path: str | None = None) -> list[dict[str, Any]]:
    safe_limit = max(1, min(50, int(limit)))
    with get_connection(db_path) as conn:
        rows = conn.execute(
            """
            SELECT id, quote, author, fetched_at
            FROM quotes
            ORDER BY id DESC
            LIMIT ?
            """,
            (safe_limit,),
        ).fetchall()
        return [dict(row) for row in rows]


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_email_session(
    first_name: str, last_name: str, email: str, db_path: str | None = None
) -> tuple[str, dict[str, Any]]:
    now = datetime.now(timezone.utc)
    created_at = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    expires_at = (now + timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ")
    clean_first = first_name.strip()
    clean_last = last_name.strip()
    clean_email = email.strip().lower()

    with get_connection(db_path) as conn:
        conn.execute(
            """
            INSERT INTO users (first_name, last_name, email, created_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(email) DO UPDATE SET
                first_name = excluded.first_name,
                last_name = excluded.last_name
            """,
            (clean_first, clean_last, clean_email, created_at),
        )
        user_row = conn.execute(
            "SELECT id FROM users WHERE email = ? LIMIT 1", (clean_email,)
        ).fetchone()
        raw_token = secrets.token_hex(32)
        conn.execute(
            """
            INSERT INTO sessions (token_hash, user_id, mode, first_name, last_name, email, created_at, expires_at)
            VALUES (?, ?, 'email', ?, ?, ?, ?, ?)
            """,
            (
                _hash_token(raw_token),
                user_row["id"] if user_row else None,
                clean_first,
                clean_last,
                clean_email,
                created_at,
                expires_at,
            ),
        )
        conn.commit()

    return raw_token, {
        "mode": "email",
        "user": {"firstName": clean_first, "lastName": clean_last, "email": clean_email},
        "expiresAt": expires_at,
    }


def create_guest_session(db_path: str | None = None) -> tuple[str, dict[str, Any]]:
    now = datetime.now(timezone.utc)
    created_at = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    expires_at = (now + timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
    raw_token = secrets.token_hex(32)

    with get_connection(db_path) as conn:
        conn.execute(
            """
            INSERT INTO sessions (token_hash, user_id, mode, first_name, last_name, email, created_at, expires_at)
            VALUES (?, NULL, 'guest', 'Guest', 'Reader', NULL, ?, ?)
            """,
            (_hash_token(raw_token), created_at, expires_at),
        )
        conn.commit()

    return raw_token, {
        "mode": "guest",
        "user": {"firstName": "Guest", "lastName": "Reader", "email": None},
        "expiresAt": expires_at,
    }


def get_session_by_token(raw_token: str, db_path: str | None = None) -> dict[str, Any] | None:
    if not raw_token or len(raw_token) < 32:
        return None
    token_hash = _hash_token(raw_token)
    with get_connection(db_path) as conn:
        row = conn.execute(
            """
            SELECT mode, first_name, last_name, email, expires_at
            FROM sessions
            WHERE token_hash = ?
            LIMIT 1
            """,
            (token_hash,),
        ).fetchone()
        if row is None:
            return None
        expires_at = datetime.fromisoformat(row["expires_at"].replace("Z", "+00:00"))
        if expires_at <= datetime.now(timezone.utc):
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
            conn.commit()
            return None
        return {
            "mode": row["mode"],
            "user": {
                "firstName": row["first_name"],
                "lastName": row["last_name"],
                "email": row["email"],
            },
            "expiresAt": row["expires_at"],
        }


def delete_session_by_token(raw_token: str, db_path: str | None = None) -> None:
    if not raw_token:
        return
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_hash_token(raw_token),))
        conn.commit()
