import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import {
  createEmailSession,
  createGuestSession,
  deleteSessionByToken,
  getLatestQuotes,
  getSessionByToken,
  initDatabase,
  saveQuoteIfNew,
} from './src/server/database.ts';

const EXTERNAL_QUOTE_API = process.env.EXTERNAL_QUOTE_API_URL || 'https://dummyjson.com/quotes/random';
const API_TIMEOUT_MS = 6000;
const PORT = Number(process.env.PORT) || 3000;
const SESSION_COOKIE_NAME = 'qa_session';
const NAME_REGEX = /^[\p{L}\p{M}' -]+$/u;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) {
    return cookies;
  }
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      cookies[key] = decodeURIComponent(val);
    }
  }
  return cookies;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

function setSessionCookie(req: Request, res: Response, rawToken: string, maxAgeSeconds: number): void {
  const secure = isHttpsRequest(req);
  const attributes = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    attributes.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', attributes.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  const attributes = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    attributes.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', attributes.join('; '));
}

function verifyMutationRequest(req: Request): boolean {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.length > 0) {
    try {
      const originHost = new URL(origin).host;
      const expectedHost =
        (typeof req.headers['x-forwarded-host'] === 'string'
          ? req.headers['x-forwarded-host'].split(',')[0].trim()
          : req.headers.host) || '';
      if (expectedHost && originHost === expectedHost) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }
  return req.headers['x-requested-with'] === 'XMLHttpRequest' || !req.headers.cookie;
}

interface ExternalQuotePayload {
  quote?: unknown;
  author?: unknown;
}

async function fetchExternalQuote(): Promise<{ quote: string; author: string }> {
  const response = await fetch(EXTERNAL_QUOTE_API, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'User-Agent': 'TheQuoteArchive/1.0',
    },
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Upstream quote API responded with HTTP ${response.status}`);
  }

  const payload = (await response.json()) as ExternalQuotePayload;
  if (
    typeof payload?.quote !== 'string' ||
    payload.quote.trim().length === 0 ||
    typeof payload?.author !== 'string' ||
    payload.author.trim().length === 0
  ) {
    throw new Error('Upstream quote API returned an invalid quote payload.');
  }

  return {
    quote: payload.quote.trim(),
    author: payload.author.trim(),
  };
}

export async function createApp() {
  initDatabase();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/auth/session', (req, res) => {
    try {
      const cookies = parseCookies(req.headers.cookie);
      const token = cookies[SESSION_COOKIE_NAME];
      const session = token ? getSessionByToken(token) : null;
      if (!session) {
        res.status(200).json({ authenticated: false });
        return;
      }
      res.status(200).json({
        authenticated: true,
        mode: session.mode,
        user: session.user,
      });
    } catch (error) {
      console.error('Session lookup failed:', error instanceof Error ? error.message : error);
      res.status(500).json({ error: 'Unable to verify your session right now.' });
    }
  });

  app.post('/api/auth/email', (req, res) => {
    if (!verifyMutationRequest(req)) {
      res.status(403).json({ error: 'Request origin could not be verified.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const firstName = typeof body?.firstName === 'string' ? body.firstName.trim() : '';
    const lastName = typeof body?.lastName === 'string' ? body.lastName.trim() : '';
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

    if (!firstName || firstName.length > 60 || !NAME_REGEX.test(firstName)) {
      res.status(400).json({ error: 'Please enter a valid first name.' });
      return;
    }
    if (!lastName || lastName.length > 60 || !NAME_REGEX.test(lastName)) {
      res.status(400).json({ error: 'Please enter a valid last name.' });
      return;
    }
    if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    try {
      const existingToken = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
      if (existingToken) {
        deleteSessionByToken(existingToken);
      }

      const { rawToken, session } = createEmailSession(firstName, lastName, email);
      setSessionCookie(req, res, rawToken, 7 * 24 * 60 * 60);
      res.status(200).json({
        authenticated: true,
        mode: session.mode,
        user: session.user,
      });
    } catch (error) {
      console.error('Email session creation failed:', error instanceof Error ? error.message : error);
      res.status(500).json({ error: 'Unable to sign in right now. Please try again in a moment.' });
    }
  });

  app.post('/api/auth/guest', (req, res) => {
    if (!verifyMutationRequest(req)) {
      res.status(403).json({ error: 'Request origin could not be verified.' });
      return;
    }

    try {
      const existingToken = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
      if (existingToken) {
        deleteSessionByToken(existingToken);
      }

      const { rawToken, session } = createGuestSession();
      setSessionCookie(req, res, rawToken, 24 * 60 * 60);
      res.status(200).json({
        authenticated: true,
        mode: session.mode,
        user: session.user,
      });
    } catch (error) {
      console.error('Guest session creation failed:', error instanceof Error ? error.message : error);
      res.status(500).json({ error: 'Unable to enter as guest right now. Please try again in a moment.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    if (!verifyMutationRequest(req)) {
      res.status(403).json({ error: 'Request origin could not be verified.' });
      return;
    }

    try {
      const token = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
      if (token) {
        deleteSessionByToken(token);
      }
      clearSessionCookie(req, res);
      res.status(200).json({ authenticated: false });
    } catch (error) {
      console.error('Logout failed:', error instanceof Error ? error.message : error);
      res.status(500).json({ error: 'Unable to sign out right now.' });
    }
  });

  app.get('/api/quote', async (_req, res) => {
    let fetchedQuote: { quote: string; author: string };

    try {
      fetchedQuote = await fetchExternalQuote();
    } catch (error) {
      const isTimeout =
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError');
      console.error('External quote fetch failed:', error instanceof Error ? error.message : error);
      res.status(isTimeout ? 504 : 502).json({
        error: 'Unable to fetch a new quote right now. Please try again in a moment.',
      });
      return;
    }

    try {
      const { record, duplicate } = saveQuoteIfNew(fetchedQuote.quote, fetchedQuote.author);
      res.status(200).json({
        id: record.id,
        quote: record.quote,
        author: record.author,
        fetched_at: record.fetched_at,
        duplicate,
      });
    } catch (error) {
      console.error('SQLite save failed:', error instanceof Error ? error.message : error);
      res.status(500).json({
        error: 'Unable to save the quote right now. Please try again in a moment.',
      });
    }
  });

  app.get('/api/history', (_req, res) => {
    try {
      const quotes = getLatestQuotes(10);
      res.status(200).json({ quotes });
    } catch (error) {
      console.error('SQLite history fetch failed:', error instanceof Error ? error.message : error);
      res.status(500).json({
        error: 'Unable to load quote history right now.',
      });
    }
  });

  app.get('/api/export/quote-archive.zip', (_req, res) => {
    const zipPath = path.resolve(process.cwd(), 'quote-archive.zip');
    if (!fs.existsSync(zipPath)) {
      res.status(404).json({ error: 'Project archive is not available right now.' });
      return;
    }
    res.download(zipPath, 'quote-archive.zip');
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.get('/', async (req, res, next) => {
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        let html = fs.readFileSync(indexPath, 'utf-8');
        html = await vite.transformIndexHtml(req.originalUrl, html);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  }

  return app;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  createApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`The Quote Archive listening on http://0.0.0.0:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}
