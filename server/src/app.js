// The Express app: every route, check and header. index.js runs it on a port (your PC, Render);
// api/index.js hands it to Vercel as a serverless function.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const { ROLES } = require('../../shared/hr.mjs');
const { requestLog, log } = require('./log');
const { wrap, sendError, sign, auth, requireRole, withTx, fail, clean, toInt, pool } = require('./http');

// In production (NODE_ENV=production, e.g. on Render) unsafe settings stop the server instead of warning.
const PROD = process.env.NODE_ENV === 'production';
const stop = (msg) => { log.error({ msg }); process.exit(1); };

if (!process.env.JWT_SECRET) stop('JWT_SECRET is not set. Add it to server/.env (see .env.example).');
if (process.env.JWT_SECRET === 'change-me-to-a-long-random-string' || process.env.JWT_SECRET.length < 32) {
  const msg = 'JWT_SECRET is the example value or shorter than 32 characters. Use a long random string.';
  if (PROD) stop(msg);
  log.warn({ msg });
}
// Candidate data is personal data (UU PDP): a remote database must be reached over TLS.
if (PROD) {
  const db = new URL(process.env.DATABASE_URL || 'postgres://localhost');
  const local = ['localhost', '127.0.0.1', '::1'].includes(db.hostname);
  if (!local && !/^(require|verify-ca|verify-full)$/.test(db.searchParams.get('sslmode') || ''))
    stop('DATABASE_URL must end with ?sslmode=require (or verify-full) so the database connection is encrypted.');
}

const app = express();
app.disable('x-powered-by');
// Behind a hosting proxy (Render), TRUST_PROXY=1 makes req.ip the visitor's address instead of the proxy's.
if (/^\d+$/.test(process.env.TRUST_PROXY || '')) app.set('trust proxy', Number(process.env.TRUST_PROXY));

// Browser security headers for every response (pages and API).
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "font-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');
app.use((_req, res, next) => {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  if (PROD) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

// Health check for the host (Render pings it). Before the request log so pings don't flood it.
app.get('/api/health', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try { await pool.query('SELECT 1'); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); }
});

// The Vite dev server proxies /api, so browsers never need cross-origin access by default.
// Set CORS_ORIGIN (comma-separated) only if the client is served from another origin.
const corsOrigins = (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use(requestLog);
app.use(cors({ origin: corsOrigins.length ? corsOrigins : false }), express.json({ limit: '1mb' }));
// Personal data (UU PDP): never let browsers or proxies cache API responses.
app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

// ---------- Sign-in rate limit (in memory, per IP+email and per IP) ----------
const WINDOW_MS = 15 * 60 * 1000;
const attempts = new Map(); // key -> { count, reset }
setInterval(() => {
  const now = Date.now();
  for (const [k, a] of attempts) if (a.reset < now) attempts.delete(k);
}, WINDOW_MS).unref();
const limitKeys = (req) => {
  const email = String(req.body.email || '').toLowerCase().trim();
  return [
    ['ip:' + req.ip, 50],
    ['ipmail:' + req.ip + '|' + email, 10],
    ['mail:' + email, 30], // one account, from any number of addresses
  ];
};
const loginLimit = (req, res, next) => {
  const now = Date.now();
  for (const [key, max] of limitKeys(req)) {
    const a = attempts.get(key);
    if (a && a.reset > now && a.count >= max) {
      const mins = Math.ceil((a.reset - now) / 60000);
      return res.status(429).json({ error: `Too many sign-in attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.` });
    }
  }
  next();
};
const recordFailure = (req) => {
  const now = Date.now();
  for (const [key] of limitKeys(req)) {
    const a = attempts.get(key);
    if (!a || a.reset < now) attempts.set(key, { count: 1, reset: now + WINDOW_MS });
    else a.count++;
  }
};

// ---------- Auth ----------
// Passwords: at least 10 characters; at most 72 bytes, because bcrypt ignores anything after that.
function checkPassword(pw) {
  const s = String(pw ?? '');
  if (s.length < 10) fail(400, 'Use a password of at least 10 characters.');
  if (Buffer.byteLength(s) > 72) fail(400, 'That password is too long (72 characters at most).');
  return s;
}
const checkEmail = (v) => {
  const s = String(v ?? '').toLowerCase().trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) || s.length > 200) fail(400, 'Enter a valid email address.');
  return s;
};
// The first account (Admin) can only be created with SETUP_TOKEN, when it is set. Production requires it,
// so a stranger who finds a fresh deployment first can't make themselves Admin.
const SETUP_TOKEN = process.env.SETUP_TOKEN || '';
const sameSecret = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
// Compared against when the email is unknown, so a wrong email takes as long as a wrong password.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);

// Registration is open only while no users exist (first user = admin).
app.post('/api/auth/register', loginLimit, wrap(async (req, res) => {
  const { name, email, password, setup_token } = req.body;
  if (!name || !email || !password) fail(400, 'Name, email and password are required.');
  if (PROD && !SETUP_TOKEN) fail(403, 'Setup is locked. Set SETUP_TOKEN on the server, then use it as the setup code.');
  if (SETUP_TOKEN && !sameSecret(setup_token || '', SETUP_TOKEN)) {
    recordFailure(req);
    fail(403, 'The setup code is wrong. Find SETUP_TOKEN in the server settings.');
  }
  const hash = await bcrypt.hash(checkPassword(password), 10);
  const cleanEmail = checkEmail(email);
  const u = await withTx(async (db) => {
    // Lock so two simultaneous registrations can't both become admin.
    await db.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
    const { count } = (await db.query('SELECT COUNT(*)::int AS count FROM users')).rows[0];
    if (count > 0) fail(403, 'Ask an admin to create your account.');
    return (await db.query(
      "INSERT INTO users (name,email,password_hash,role) VALUES ($1,$2,$3,'admin') RETURNING id,name,email,role",
      [String(name).trim(), cleanEmail, hash])).rows[0];
  });
  res.json({ token: sign(u), user: u });
}));

app.post('/api/auth/login', loginLimit, wrap(async (req, res) => {
  const { email = '', password = '' } = req.body;
  const u = (await pool.query('SELECT * FROM users WHERE email=$1', [String(email).toLowerCase().trim()])).rows[0];
  const ok = await bcrypt.compare(String(password), u ? u.password_hash : DUMMY_HASH);
  if (!u || !ok) {
    recordFailure(req);
    fail(401, 'Email or password is incorrect.');
  }
  res.json({ token: sign(u), user: { id: u.id, name: u.name, email: u.email, role: u.role } });
}));

app.get('/api/auth/status', wrap(async (_req, res) => {
  const { count } = (await pool.query('SELECT COUNT(*)::int AS count FROM users')).rows[0];
  res.json({ needsSetup: count === 0, setupCodeRequired: count === 0 && (PROD || Boolean(SETUP_TOKEN)) });
}));

app.get('/api/auth/me', auth, (req, res) => res.json(req.user));

// ---------- Users (admin manages) ----------
const users = express.Router();
users.use(auth);
const adminOnly = requireRole('admin');
const checkRole = (role) => (role === undefined || role === null || role === '' || ROLES[role] ? role : fail(400, 'Unknown role.'));

// Everyone needs names for filters and "added by"; only admins see emails.
users.get('/', wrap(async (req, res) => res.json((await pool.query(req.user.role === 'admin'
  ? 'SELECT id,name,email,role,created_at FROM users ORDER BY name'
  : 'SELECT id,name,role FROM users ORDER BY name')).rows)));
users.post('/', adminOnly, wrap(async (req, res) => {
  const { name, email, password, role = 'ta_business' } = req.body;
  if (!name || !email || !password) fail(400, 'Name, email and password are required.');
  checkRole(role);
  const hash = await bcrypt.hash(checkPassword(password), 10);
  res.status(201).json((await pool.query(
    'INSERT INTO users (name,email,password_hash,role) VALUES ($1,$2,$3,$4) RETURNING id,name,email,role',
    [String(name).trim(), checkEmail(email), hash, role])).rows[0]);
}));
users.put('/:id', adminOnly, wrap(async (req, res) => {
  const { name, email, password, role } = req.body;
  checkRole(role);
  const hash = password ? await bcrypt.hash(checkPassword(password), 10) : null;
  if (clean(email)) checkEmail(email);
  const row = await withTx(async (db) => {
    // Same lock as registration, so two admins can't demote each other at once and leave none.
    await db.query('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
    if (clean(role) && role !== 'admin') {
      const target = (await db.query('SELECT role FROM users WHERE id=$1', [toInt(req.params.id)])).rows[0];
      const { admins } = (await db.query("SELECT COUNT(*)::int AS admins FROM users WHERE role='admin'")).rows[0];
      if (target && target.role === 'admin' && admins <= 1) fail(400, 'There must be at least one admin.');
    }
    return (await db.query(
      `UPDATE users SET name=COALESCE($1,name), email=COALESCE($2,email), role=COALESCE($3,role),
       password_hash=COALESCE($4,password_hash),
       token_version = token_version + CASE WHEN $4::text IS NOT NULL OR $3::text IS DISTINCT FROM NULL AND $3::text <> role THEN 1 ELSE 0 END
       WHERE id=$5 RETURNING id,name,email,role`,
      [clean(name), clean(email) && String(email).toLowerCase().trim(), clean(role), hash, toInt(req.params.id)])).rows[0];
  });
  row ? res.json(row) : fail(404, 'Not found.');
}));
users.delete('/:id', adminOnly, wrap(async (req, res) => {
  if (toInt(req.params.id) === req.user.id) fail(400, "You can't delete your own account.");
  await pool.query('DELETE FROM users WHERE id=$1', [toInt(req.params.id)]);
  res.status(204).end();
}));
app.use('/api/users', users);

// ---------- Everything else ----------
const { jobs, apps } = require('./jobs');
const { divisions, targets } = require('./mpp');
app.use('/api/candidates', require('./candidates'));
app.use('/api/jobs', jobs);
app.use('/api/applications', apps);
app.use('/api/divisions', divisions);
app.use('/api/mpp', targets);
app.use('/api/dashboard', require('./dashboard'));
app.use('/api/schedule', require('./schedule').schedule);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

// ---------- The website (production build) ----------
// After `npm run build` in client/, the server serves client/dist itself, so one service runs everything.
// Only that folder is served (never server files or .env); hashed /assets files are cached for a year.
const DIST = path.join(__dirname, '../../client/dist');
if (fs.existsSync(path.join(DIST, 'index.html'))) {
  app.use('/assets', express.static(path.join(DIST, 'assets'), { immutable: true, maxAge: '365d' }), (_req, res) => res.status(404).end());
  app.use(express.static(DIST, { index: false, maxAge: '1d', dotfiles: 'deny' }));
  // Every other GET is a page of the app (hash routing), so it gets index.html, never cached.
  app.get('*', (_req, res) => res.sendFile(path.join(DIST, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } }));
}

// Malformed JSON bodies, oversized uploads and anything else that reaches Express's error handler.
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request body.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'The file is too large (max 50 MB).' });
  sendError(res, err);
});

module.exports = app;
