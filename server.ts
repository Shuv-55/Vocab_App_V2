import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import cors from 'cors';
import cookieSession from 'cookie-session';
import { google } from 'googleapis';
import pg from 'pg';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProd = process.env.NODE_ENV === 'production';

// ─── Database ────────────────────────────────────────────────────────────────
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isProd ? { rejectUnauthorized: false } : false,
});

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT,
      access_token TEXT,
      refresh_token TEXT,
      expiry_date BIGINT
    );
    CREATE TABLE IF NOT EXISTS sync_history (
      id SERIAL PRIMARY KEY,
      user_id TEXT,
      sync_date TIMESTAMPTZ DEFAULT NOW(),
      words_json TEXT
    );
  `);
  console.log('✅  Database ready');
}

// ─── Server ───────────────────────────────────────────────────────────────────
async function startServer() {
  await initDb();

  const app = express();
  const PORT = parseInt(process.env.PORT || '3000', 10);

  app.set('trust proxy', 1);
  app.use(cors({ origin: process.env.APP_URL, credentials: true }));
  app.use(express.json());
  app.use(cookieSession({
    name: 'vocab_session',
    keys: [process.env.SESSION_SECRET || 'dev-secret-change-me'],
    maxAge: 7 * 24 * 60 * 60 * 1000,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    httpOnly: true,
  }));

  const makeOAuth = () => new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    `${process.env.APP_URL}/auth/callback`,
  );

  // ── Health check ──────────────────────────────────────────────────────────
  app.get('/health', (_req, res) => res.json({ ok: true }));

  // ── Auth ──────────────────────────────────────────────────────────────────
  app.get('/api/auth/url', (_req, res) => {
    const url = makeOAuth().generateAuthUrl({
      access_type: 'offline',
      scope: [
        'https://www.googleapis.com/auth/tasks',
        'https://www.googleapis.com/auth/userinfo.email',
      ],
      prompt: 'consent',
    });
    res.json({ url });
  });

  app.get('/auth/callback', async (req, res) => {
    const { code } = req.query;
    if (!code) return res.status(400).send('Missing code');
    try {
      const client = makeOAuth();
      const { tokens } = await client.getToken(code as string);
      client.setCredentials(tokens);

      const oauth2 = google.oauth2({ version: 'v2', auth: client });
      const { data } = await oauth2.userinfo.get();

      await pool.query(
        `INSERT INTO users (id, email, access_token, refresh_token, expiry_date)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (id) DO UPDATE
           SET email=$2, access_token=$3, refresh_token=$4, expiry_date=$5`,
        [data.id, data.email, tokens.access_token, tokens.refresh_token, tokens.expiry_date],
      );

      (req as any).session!.userId = data.id;

      res.send(`<!DOCTYPE html><html><body><script>
        if (window.opener) { window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS' }, '*'); window.close(); }
        else { window.location.href = '/'; }
      </script><p>Authenticated — closing window…</p></body></html>`);
    } catch (err) {
      console.error('[auth/callback]', err);
      res.status(500).send('Authentication failed. Please try again.');
    }
  });

  app.get('/api/user', async (req, res) => {
    const userId = (req as any).session?.userId;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });
    const { rows } = await pool.query('SELECT id, email FROM users WHERE id=$1', [userId]);
    if (!rows[0]) return res.status(401).json({ error: 'User not found' });
    res.json(rows[0]);
  });

  app.post('/api/logout', (req, res) => {
    (req as any).session = null;
    res.json({ success: true });
  });

  // ── Sync ──────────────────────────────────────────────────────────────────
  app.post('/api/sync-tasks', async (req, res) => {
    const userId = (req as any).session?.userId;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });

    const { words } = req.body;
    if (!Array.isArray(words) || words.length === 0)
      return res.status(400).json({ error: 'Invalid words payload' });

    const { rows } = await pool.query('SELECT * FROM users WHERE id=$1', [userId]);
    const user = rows[0];
    if (!user) return res.status(404).json({ error: 'User not found' });

    try {
      const client = makeOAuth();
      client.setCredentials({
        access_token: user.access_token,
        refresh_token: user.refresh_token,
        expiry_date: Number(user.expiry_date),
      });

      client.on('tokens', async (tokens) => {
        if (tokens.access_token) {
          await pool.query(
            'UPDATE users SET access_token=$1, expiry_date=$2 WHERE id=$3',
            [tokens.access_token, tokens.expiry_date, userId],
          );
        }
      });

      const tasksApi = google.tasks({ version: 'v1', auth: client });
      const today = new Date();
      today.setHours(9, 0, 0, 0);

      for (const word of words) {
        await tasksApi.tasks.insert({
          tasklist: '@default',
          requestBody: {
            title: `📘 ${word.word} (${word.category})`,
            notes: [
              word.pronunciation ? `Pronunciation: ${word.pronunciation}` : '',
              `Meaning: ${word.meaning}`,
              '',
              `Example: ${word.example}`,
            ].filter(Boolean).join('\n'),
            due: today.toISOString(),
          },
        });
      }

      await pool.query(
        'INSERT INTO sync_history (user_id, words_json) VALUES ($1,$2)',
        [userId, JSON.stringify(words)],
      );

      res.json({ success: true, count: words.length });
    } catch (err: any) {
      console.error('[sync-tasks]', err);
      res.status(500).json({ error: 'Sync failed', details: err.message });
    }
  });

  app.get('/api/history', async (req, res) => {
    const userId = (req as any).session?.userId;
    if (!userId) return res.status(401).json({ error: 'Not authenticated' });
    const { rows } = await pool.query(
      'SELECT id, sync_date, words_json FROM sync_history WHERE user_id=$1 ORDER BY id DESC LIMIT 20',
      [userId],
    );
    res.json(rows);
  });

  // ── Static / SPA ──────────────────────────────────────────────────────────
  if (isProd) {
    const distPath = path.join(__dirname, '..', 'dist', 'client');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`✅  http://localhost:${PORT}  (${isProd ? 'production' : 'dev'})`);
  });
}

startServer().catch((err) => { console.error(err); process.exit(1); });
