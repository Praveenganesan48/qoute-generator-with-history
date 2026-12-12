# The Quote Archive — Quote Generator with Persistent History

A dark editorial Quote Generator web application featuring a continuous obsidian, electric cobalt-blue, and purple botanical illustration backdrop, selective neon-lime actions, server-side quote retrieval, duplicate prevention, and persistent SQLite history.

## Visual Identity

- **Deep Black** (`#050609`): Primary background canvas
- **Electric Cobalt Blue** (`#1558C9`): Editorial accents and botanical highlights
- **Electric Purple** (`#7139B8`): Botanical depth and subtle alert accents
- **Neon Lime** (`#D4FF24`): Primary action buttons and interactive focus highlights
- **White** (`#F5F5F5`) & **Soft Lavender** (`#A9B8E8`): Editorial typography hierarchy (`Plus Jakarta Sans`, `Playfair Display`, and `IBM Plex Mono`)

## Architecture Overview

This project includes both the live AI Studio runtime (Node.js + Express + `node:sqlite` + React/Vite) and the Python Flask + SQLite source implementation (`app.py`, `database.py`, `static/`):

### 1. Python Flask + SQLite Implementation
- `app.py` — Flask application exposing:
  - `GET /` — Serves `static/index.html`
  - `GET /api/quote` — Fetches a random quote from `https://dummyjson.com/quotes/random` via `requests` with a 6-second timeout, validates the payload, saves unique entries via `database.py`, and handles timeouts/network/database failures gracefully with HTTP `502`/`504`/`500` JSON responses.
  - `GET /api/history` — Returns the latest 10 quotes (`ORDER BY id DESC LIMIT 10`).
- `database.py` — SQLite persistence layer creating `quotes.db` and the `quotes` table (`id`, `quote UNIQUE`, `author`, `fetched_at`) automatically on startup, using `INSERT OR IGNORE` to prevent duplicate quotes.
- `static/` — Vanilla HTML, CSS, and JavaScript frontend (`index.html`, `style.css`, `app.js`).

### 2. Node.js + Express + SQLite Live Preview Runtime
- `server.ts` & `src/server/database.ts` — Express server on port `3000` using Node's built-in `node:sqlite` (`quotes.db`) and Vite middleware in development (`dist/` static serving in production), exposing the exact same `/api/quote` and `/api/history` contract.
- `src/App.tsx` & `src/index.css` — React + Tailwind CSS v4 editorial interface.

## Setup & Running Locally

### Python Flask Setup
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python app.py
```
Then open `http://localhost:5000` (or `PORT=3000 python app.py`).

### Production WSGI (Gunicorn)
```bash
gunicorn -w 2 -b 0.0.0.0:8000 app:app
```

### Node.js / Express Runtime (AI Studio Preview)
```bash
npm install
npm run dev
```

## Important Deployment Note (Persistent SQLite vs. Serverless Platforms)

Static or ephemeral serverless hosting platforms (such as **Vercel** serverless functions or **Netlify** static deployments) are **not suitable** for this architecture out of the box because:
1. Serverless environments have an ephemeral filesystem—any local `quotes.db` SQLite file created at runtime is wiped between cold starts or deployments.
2. Static deployments do not run a persistent Python Flask WSGI server continuously.

For production deployment with persistent SQLite history, deploy to a platform that supports persistent disk volumes or attach a managed database:
- **Render** (Web Service with a mounted **Persistent Disk** pointing `QUOTES_DB_PATH=/var/data/quotes.db`)
- **Fly.io** (with a mounted **Fly Volume** for `quotes.db`)
- **Railway** (with a **Persistent Volume** attached)
- **VPS / Cloud VM / Docker** (with a bound host volume)

If deploying to serverless infrastructure such as Cloud Run (without mounted Filestore) or Vercel, swap `quotes.db` for a managed hosted database (such as PostgreSQL / Cloud SQL or Turso/libSQL).
