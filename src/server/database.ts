import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface QuoteRecord {
  id: number;
  quote: string;
  author: string;
  fetched_at: string;
}

export interface SaveQuoteResult {
  record: QuoteRecord;
  duplicate: boolean;
}

export type AuthMode = 'email' | 'guest';

export interface SessionUser {
  firstName: string;
  lastName: string;
  email: string | null;
}

export interface ActiveSession {
  mode: AuthMode;
  user: SessionUser;
  expiresAt: string;
}

let dbInstance: DatabaseSync | null = null;

export function getDatabasePath(): string {
  const configured = process.env.QUOTES_DB_PATH?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), 'quotes.db');
}

export function initDatabase(dbPath: string = getDatabasePath()): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS quotes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quote TEXT NOT NULL UNIQUE,
      author TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );
  `);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_quotes_id_desc ON quotes (id DESC);
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );
  `);
  db.exec(`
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
  `);

  dbInstance = db;
  return db;
}

export function saveQuoteIfNew(quoteText: string, authorName: string): SaveQuoteResult {
  const db = initDatabase();
  const normalizedQuote = quoteText.trim();
  const normalizedAuthor = authorName.trim() || 'Unknown';
  const fetchedAt = new Date().toISOString();

  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO quotes (quote, author, fetched_at)
    VALUES (?, ?, ?)
  `);
  const insertInfo = insertStmt.run(normalizedQuote, normalizedAuthor, fetchedAt);

  if (insertInfo.changes === 0) {
    const existingStmt = db.prepare(`
      SELECT id, quote, author, fetched_at
      FROM quotes
      WHERE quote = ?
      LIMIT 1
    `);
    const existing = existingStmt.get(normalizedQuote) as unknown as QuoteRecord | undefined;
    if (!existing) {
      throw new Error('Failed to retrieve existing quote record after duplicate check.');
    }
    return {
      record: existing,
      duplicate: true,
    };
  }

  const insertedId = Number(insertInfo.lastInsertRowid);
  const selectStmt = db.prepare(`
    SELECT id, quote, author, fetched_at
    FROM quotes
    WHERE id = ?
    LIMIT 1
  `);
  const inserted = selectStmt.get(insertedId) as unknown as QuoteRecord | undefined;

  if (!inserted) {
    throw new Error('Failed to retrieve newly saved quote record.');
  }

  return {
    record: inserted,
    duplicate: false,
  };
}

export function getLatestQuotes(limit: number = 10): QuoteRecord[] {
  const db = initDatabase();
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const stmt = db.prepare(`
    SELECT id, quote, author, fetched_at
    FROM quotes
    ORDER BY id DESC
    LIMIT ?
  `);
  return stmt.all(safeLimit) as unknown as QuoteRecord[];
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function createEmailSession(
  firstName: string,
  lastName: string,
  email: string
): { rawToken: string; session: ActiveSession } {
  const db = initDatabase();
  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const normalizedEmail = email.trim().toLowerCase();
  const cleanFirst = firstName.trim();
  const cleanLast = lastName.trim();

  db.prepare(`
    INSERT INTO users (first_name, last_name, email, created_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET
      first_name = excluded.first_name,
      last_name = excluded.last_name
  `).run(cleanFirst, cleanLast, normalizedEmail, createdAt);

  const userRow = db
    .prepare('SELECT id FROM users WHERE email = ? LIMIT 1')
    .get(normalizedEmail) as unknown as { id: number } | undefined;

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);

  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, mode, first_name, last_name, email, created_at, expires_at)
    VALUES (?, ?, 'email', ?, ?, ?, ?, ?)
  `).run(tokenHash, userRow?.id ?? null, cleanFirst, cleanLast, normalizedEmail, createdAt, expiresAt);

  return {
    rawToken,
    session: {
      mode: 'email',
      user: {
        firstName: cleanFirst,
        lastName: cleanLast,
        email: normalizedEmail,
      },
      expiresAt,
    },
  };
}

export function createGuestSession(): { rawToken: string; session: ActiveSession } {
  const db = initDatabase();
  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);

  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, mode, first_name, last_name, email, created_at, expires_at)
    VALUES (?, NULL, 'guest', 'Guest', 'Reader', NULL, ?, ?)
  `).run(tokenHash, createdAt, expiresAt);

  return {
    rawToken,
    session: {
      mode: 'guest',
      user: {
        firstName: 'Guest',
        lastName: 'Reader',
        email: null,
      },
      expiresAt,
    },
  };
}

export function getSessionByToken(rawToken: string): ActiveSession | null {
  if (!rawToken || rawToken.length < 32) {
    return null;
  }
  const db = initDatabase();
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(`
      SELECT mode, first_name, last_name, email, expires_at
      FROM sessions
      WHERE token_hash = ?
      LIMIT 1
    `)
    .get(tokenHash) as unknown as
    | {
        mode: AuthMode;
        first_name: string;
        last_name: string;
        email: string | null;
        expires_at: string;
      }
    | undefined;

  if (!row) {
    return null;
  }

  if (Date.parse(row.expires_at) <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return {
    mode: row.mode,
    user: {
      firstName: row.first_name,
      lastName: row.last_name,
      email: row.email,
    },
    expiresAt: row.expires_at,
  };
}

export function deleteSessionByToken(rawToken: string): void {
  if (!rawToken) {
    return;
  }
  const db = initDatabase();
  const tokenHash = hashToken(rawToken);
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function closeDatabase(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
