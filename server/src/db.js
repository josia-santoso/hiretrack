require('dotenv').config();
const { Pool } = require('pg');

// Month boundaries for the dashboard and MPP use this time zone (default: WIB).
const tz = process.env.APP_TIMEZONE || 'Asia/Jakarta';
if (!/^[A-Za-z_]+(\/[A-Za-z_+\-0-9]+)*$/.test(tz)) throw new Error('APP_TIMEZONE looks invalid: ' + tz);

module.exports = new Pool({
  connectionString: process.env.DATABASE_URL,
  options: `-c timezone=${tz}`,
});
