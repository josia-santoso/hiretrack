// Shared request helpers: errors, auth, roles, transactions.
const jwt = require('jsonwebtoken');
const pool = require('./db');
const { log } = require('./log');

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
const fail = (status, message, extra) => { throw new HttpError(status, message, extra); };

// Postgres error codes that mean the request was bad, not that the server failed.
const PG_ERRORS = {
  23505: 'That value already exists.',
  23514: 'Invalid value for a field.',
  23503: 'A linked record does not exist, or this record is still in use.',
  23502: 'A required field is missing.',
  '22P02': 'Invalid value for a field.',
  22003: 'A number is too large.',
  22007: 'Invalid date or time.',
  22008: 'Invalid date or time.',
};

function sendError(res, e) {
  if (res.headersSent) return;
  if (e instanceof HttpError) return res.status(e.status).json({ error: e.message, ...e.extra });
  const msg = PG_ERRORS[e.code];
  const request_id = res.locals?.requestId;
  // Only the error message and code: Postgres "detail" can contain the offending (personal) value.
  log.error({ request_id, err: e.message, pg_code: e.code, stack: msg ? undefined : e.stack?.split('\n').slice(1, 4).join(' | ') });
  res.status(msg ? 400 : 500).json(msg ? { error: msg } : { error: 'Server error', request_id });
}

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => sendError(res, e));

// The token carries the user's token_version; changing a password or role bumps it, which ends older sessions.
const sign = (u) => jwt.sign({ id: u.id, v: u.token_version || 0 }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '8h' });

// Verifies the token, then loads the user from the database so that deleted
// or demoted users lose access immediately instead of when the token expires.
async function auth(req, res, next) {
  let id, v;
  try {
    ({ id, v = 0 } = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), process.env.JWT_SECRET, { algorithms: ['HS256'] }));
  } catch {
    return res.status(401).json({ error: 'Please sign in again.' });
  }
  try {
    const u = (await pool.query('SELECT id,name,email,role,token_version FROM users WHERE id=$1', [id])).rows[0];
    if (!u || u.token_version !== v) return res.status(401).json({ error: 'Please sign in again.' });
    delete u.token_version;
    req.user = u;
    next();
  } catch (e) {
    sendError(res, e);
  }
}

const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: "You don't have permission to do that." });

async function withTx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

const clean = (v) => (v === '' || v === undefined ? null : v);
const toInt = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : fail(400, 'Invalid number.');
};

module.exports = { HttpError, fail, sendError, wrap, sign, auth, requireRole, withTx, clean, toInt, pool };
