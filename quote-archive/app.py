from __future__ import annotations

import hashlib
import logging
import os
import re
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import requests
from flask import Flask, jsonify, make_response, render_template, request

EXTERNAL_QUOTE_API = os.environ.get(
    "EXTERNAL_QUOTE_API_URL", "https://dummyjson.com/quotes/random"
)
REQUEST_TIMEOUT_SECONDS = 6
SESSION_COOKIE_NAME = "qa_session"
EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
NAME_PATTERN = re.compile(r"^[A-Za-zÀ-ÖØ-öø-ÿ' -]{1,60}$")

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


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


def create_app() -> Flask:
    app = Flask(__name__, template_folder="templates", static_folder="static")
    init_db()

    @app.get("/")
    def index() -> Any:
        return render_template("index.html")

    @app.get("/api/auth/session")
    def get_session() -> Any:
        try:
            token = request.cookies.get(SESSION_COOKIE_NAME, "")
            session = get_session_by_token(token) if token else None
            if not session:
                return jsonify({"authenticated": False}), 200
            return (
                jsonify(
                    {
                        "authenticated": True,
                        "mode": session["mode"],
                        "user": session["user"],
                    }
                ),
                200,
            )
        except sqlite3.Error as exc:
            logger.error("Session lookup failed: %s", exc)
            return jsonify({"error": "Unable to verify your session right now."}), 500

    @app.post("/api/auth/email")
    def auth_email() -> Any:
        payload = request.get_json(silent=True) or {}
        first_name = (
            payload.get("firstName", "").strip()
            if isinstance(payload.get("firstName"), str)
            else ""
        )
        last_name = (
            payload.get("lastName", "").strip()
            if isinstance(payload.get("lastName"), str)
            else ""
        )
        email = (
            payload.get("email", "").strip().lower()
            if isinstance(payload.get("email"), str)
            else ""
        )

        if not first_name or not NAME_PATTERN.match(first_name):
            return jsonify({"error": "Please enter a valid first name."}), 400
        if not last_name or not NAME_PATTERN.match(last_name):
            return jsonify({"error": "Please enter a valid last name."}), 400
        if not email or len(email) > 254 or not EMAIL_PATTERN.match(email):
            return jsonify({"error": "Please enter a valid email address."}), 400

        try:
            old_token = request.cookies.get(SESSION_COOKIE_NAME, "")
            if old_token:
                delete_session_by_token(old_token)
            raw_token, session = create_email_session(first_name, last_name, email)
            resp = make_response(
                jsonify(
                    {
                        "authenticated": True,
                        "mode": session["mode"],
                        "user": session["user"],
                    }
                ),
                200,
            )
            is_https = (
                request.is_secure
                or request.headers.get("X-Forwarded-Proto", "").lower() == "https"
            )
            resp.set_cookie(
                SESSION_COOKIE_NAME,
                raw_token,
                max_age=7 * 24 * 60 * 60,
                httponly=True,
                secure=is_https,
                samesite="None" if is_https else "Lax",
            )
            return resp
        except sqlite3.Error as exc:
            logger.error("Email session failed: %s", exc)
            return (
                jsonify({"error": "Unable to sign in right now. Please try again in a moment."}),
                500,
            )

    @app.post("/api/auth/guest")
    def auth_guest() -> Any:
        try:
            old_token = request.cookies.get(SESSION_COOKIE_NAME, "")
            if old_token:
                delete_session_by_token(old_token)
            raw_token, session = create_guest_session()
            resp = make_response(
                jsonify(
                    {
                        "authenticated": True,
                        "mode": session["mode"],
                        "user": session["user"],
                    }
                ),
                200,
            )
            is_https = (
                request.is_secure
                or request.headers.get("X-Forwarded-Proto", "").lower() == "https"
            )
            resp.set_cookie(
                SESSION_COOKIE_NAME,
                raw_token,
                max_age=24 * 60 * 60,
                httponly=True,
                secure=is_https,
                samesite="None" if is_https else "Lax",
            )
            return resp
        except sqlite3.Error as exc:
            logger.error("Guest session failed: %s", exc)
            return (
                jsonify({"error": "Unable to enter as guest right now. Please try again in a moment."}),
                500,
            )

    @app.post("/api/auth/logout")
    def auth_logout() -> Any:
        try:
            token = request.cookies.get(SESSION_COOKIE_NAME, "")
            if token:
                delete_session_by_token(token)
            resp = make_response(jsonify({"authenticated": False}), 200)
            resp.delete_cookie(SESSION_COOKIE_NAME)
            return resp
        except sqlite3.Error as exc:
            logger.error("Logout failed: %s", exc)
            return jsonify({"error": "Unable to sign out right now."}), 500

    @app.get("/api/quote")
    def generate_quote() -> Any:
        try:
            upstream = requests.get(
                EXTERNAL_QUOTE_API,
                headers={"Accept": "application/json", "User-Agent": "TheQuoteArchive/1.0"},
                timeout=REQUEST_TIMEOUT_SECONDS,
            )
            upstream.raise_for_status()
            payload = upstream.json()
        except requests.Timeout:
            logger.warning("Upstream quote API timed out.")
            return (
                jsonify(
                    {
                        "error": "Unable to fetch a new quote right now. Please try again in a moment."
                    }
                ),
                504,
            )
        except (requests.RequestException, ValueError) as exc:
            logger.warning("Upstream quote API error: %s", exc)
            return (
                jsonify(
                    {
                        "error": "Unable to fetch a new quote right now. Please try again in a moment."
                    }
                ),
                502,
            )

        quote_text = payload.get("quote") if isinstance(payload, dict) else None
        author_name = payload.get("author") if isinstance(payload, dict) else None

        if (
            not isinstance(quote_text, str)
            or not quote_text.strip()
            or not isinstance(author_name, str)
            or not author_name.strip()
        ):
            logger.warning("Upstream quote API returned an invalid payload.")
            return (
                jsonify(
                    {
                        "error": "Unable to fetch a new quote right now. Please try again in a moment."
                    }
                ),
                502,
            )

        try:
            record, duplicate = save_quote_if_new(quote_text, author_name)
        except sqlite3.Error as exc:
            logger.error("SQLite error while saving quote: %s", exc)
            return (
                jsonify(
                    {
                        "error": "Unable to save the quote right now. Please try again in a moment."
                    }
                ),
                500,
            )

        return (
            jsonify(
                {
                    "id": record["id"],
                    "quote": record["quote"],
                    "author": record["author"],
                    "fetched_at": record["fetched_at"],
                    "duplicate": duplicate,
                }
            ),
            200,
        )

    @app.get("/api/history")
    def quote_history() -> Any:
        try:
            quotes = get_latest_quotes(10)
            return jsonify({"quotes": quotes}), 200
        except sqlite3.Error as exc:
            logger.error("SQLite error while fetching history: %s", exc)
            return jsonify({"error": "Unable to load quote history right now."}), 500

    return app


app = create_app()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=False)
