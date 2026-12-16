require('dotenv').config();
const { Pool } = require('pg');

// Month boundaries for the dashboard and MPP use this time zone (default: WIB).
const tz = process.env.APP_TIMEZONE || 'Asia/Jakarta';
if (!/^[A-Za-z_]+(\/[A-Za-z_+\-0-9]+)*$/.test(tz)) throw new Error('APP_TIMEZONE looks invalid: ' + tz);

// On Vercel many short-lived copies of the server can run at once, each with its own pool, so each
// keeps only a few connections and closes idle ones quickly. Use the database's *direct* address:
// a transaction pooler would drop the time-zone setting below between queries.
const serverless = Boolean(process.env.VERCEL);
module.exports = new Pool({
  connectionString: process.env.DATABASE_URL,
  options: `-c timezone=${tz}`,
  max: Number(process.env.PG_POOL_MAX) || (serverless ? 3 : 10),
  idleTimeoutMillis: serverless ? 5000 : 10000,
});
