# THE QUOTE ARCHIVE

A dark editorial Quote Generator web application built with **Python Flask**, **SQLite**, and a responsive HTML/CSS/JavaScript frontend featuring a continuous cobalt-blue and purple botanical illustration backdrop, a 70/20/10 welcome login screen, server-side quote retrieval, duplicate prevention, and persistent quote history.

## Features

- **Editorial Welcome & Session Entry**: Supports validated email entry (`First Name`, `Last Name`, `Email Address`) and instant **Guest** entry backed by `HttpOnly` server session cookies.
- **Server-Side Quote Retrieval**: Fetches random inspiring quotes from `https://dummyjson.com/quotes/random` via Python `requests` with timeout protection (`6s`) and graceful error handling.
- **Persistent SQLite History**: Automatically creates `quotes.db` on startup and preserves the latest 10 quotes (newest first) across server restarts.
- **Duplicate Prevention**: Enforces a SQLite `UNIQUE` constraint on quote text with `INSERT OR IGNORE` so duplicate quotes are never stored twice.
- **Graceful Error Handling**: Displays clear, friendly messages when the external API is unreachable without crashing or clearing saved history.

## Folder Structure

```text
quote-archive/
│
├── app.py
├── requirements.txt
├── README.md
├── .gitignore
│
├── templates/
│   └── index.html
│
└── static/
    ├── assets/
    │   └── botanical_floral_backdrop.jpg
    ├── css/
    │   └── style.css
    └── js/
        └── app.js
```

## Installation Instructions

1. Navigate into the project folder:
   ```bash
   cd quote-archive
   ```
2. Create and activate a Python virtual environment:
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate   # Windows: .venv\Scripts\activate
   ```
3. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```

## How to Run Locally

Start the Flask server:
```bash
python app.py
```
Then open `http://localhost:5000` in your browser (or set a custom port with `PORT=8000 python app.py`).

For production WSGI serving:
```bash
gunicorn -w 2 -b 0.0.0.0:8000 app:app
```

## API Details

| Endpoint | Method | Description |
| --- | --- | --- |
| `/` | `GET` | Renders `templates/index.html`. |
| `/api/quote` | `GET` | Fetches a random quote from DummyJSON, saves it if unique, and returns `{ id, quote, author, fetched_at, duplicate }`. Returns HTTP `502`/`504` with a friendly message on upstream errors. |
| `/api/history` | `GET` | Returns `{ quotes: [...] }` containing up to the latest 10 quotes ordered newest first. |
| `/api/auth/email` | `POST` | Validates `firstName`, `lastName`, and `email`, creates a session in SQLite, and sets an `HttpOnly` cookie. |
| `/api/auth/guest` | `POST` | Starts a guest session without registration. |
| `/api/auth/session` | `GET` | Returns current session state (`{ authenticated, mode, user }`). |
| `/api/auth/logout` | `POST` | Clears the current session cookie and removes the session record. |

## Screenshot Instructions

1. Start the application (`python app.py`) and open `http://localhost:5000`.
2. Capture a screenshot of the **Welcome / Login** screen (`docs/welcome.png`) showing the warm ivory login panel over the dark botanical backdrop.
3. Click **Enter as Guest** (or sign in with email), generate 2–3 quotes, and capture a screenshot of the **Quote Generator & History** view (`docs/archive.png`).
4. Add them to `README.md` with standard Markdown image syntax (`![Quote Archive](docs/archive.png)`).

## Deployment Note

Static or ephemeral serverless platforms (such as Vercel serverless functions) wipe local filesystem writes between invocations and are unsuitable for persistent SQLite (`quotes.db`). Deploy to a persistent-disk host (such as Render with a Persistent Disk, Fly.io with a Volume, Railway with a Volume, or a VPS) or swap SQLite for a managed SQL database when deploying serverlessly.
