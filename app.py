from __future__ import annotations

import logging
import os
import re
import sqlite3
from typing import Any

import requests
from flask import Flask, jsonify, make_response, request, send_from_directory

from database import (
    create_email_session,
    create_guest_session,
    delete_session_by_token,
    get_latest_quotes,
    get_session_by_token,
    init_db,
    save_quote_if_new,
)

EXTERNAL_QUOTE_API = os.environ.get(
    "EXTERNAL_QUOTE_API_URL", "https://dummyjson.com/quotes/random"
)
REQUEST_TIMEOUT_SECONDS = 6
SESSION_COOKIE_NAME = "qa_session"
EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


def create_app() -> Flask:
    app = Flask(__name__, static_folder="static", static_url_path="/static")
    init_db()

    @app.get("/")
    def index() -> Any:
        return send_from_directory(app.static_folder or "static", "index.html")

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
        first_name = payload.get("firstName", "").strip() if isinstance(payload.get("firstName"), str) else ""
        last_name = payload.get("lastName", "").strip() if isinstance(payload.get("lastName"), str) else ""
        email = payload.get("email", "").strip().lower() if isinstance(payload.get("email"), str) else ""

        if not first_name or len(first_name) > 60:
            return jsonify({"error": "Please enter a valid first name."}), 400
        if not last_name or len(last_name) > 60:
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
            is_https = request.is_secure or request.headers.get("X-Forwarded-Proto", "") == "https"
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
            return jsonify({"error": "Unable to sign in right now. Please try again in a moment."}), 500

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
            is_https = request.is_secure or request.headers.get("X-Forwarded-Proto", "") == "https"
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
            return jsonify({"error": "Unable to enter as guest right now. Please try again in a moment."}), 500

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
