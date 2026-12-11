// Creates or upgrades the database. Run with: npm run db:init
const fs = require('fs');
const path = require('path');
const pool = require('./db');

// v4 adds the schedules table; v5 adds reschedule columns (both done by schema.sql, no data changes).
// v6 adds cancelling and the schedule log; existing planned dates get a "planned" log entry.
// v7 adds users.token_version (a password or role change ends older sessions), candidates.phone_norm
// for phone search and schedules.cancel_reason_code; all done by schema.sql.
const SCHEMA_VERSION = 7;

(async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE TABLE IF NOT EXISTS schema_version (version INT NOT NULL)');
    let current = (await client.query('SELECT COALESCE(MAX(version), 1) AS v FROM schema_version')).rows[0].v;

    // Safety guard: the v1 -> v2 step drops tables. Never let a missing or emptied version record
    // trigger that on a database that already has the current structure or holds data.
    if (current < 2) {
      const hasNik = (await client.query(`SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'candidates' AND column_name = 'nik'`)).rowCount > 0;
      if (hasNik) {
        console.log('Version record missing, but the database already has the current structure: not dropping anything.');
        current = 2; // later steps are safe to re-run
      } else {
        for (const t of ['candidates', 'jobs', 'interviews']) {
          const exists = (await client.query('SELECT to_regclass($1) AS t', [t])).rows[0].t;
          const n = exists ? (await client.query(`SELECT COUNT(*)::int AS n FROM ${t}`)).rows[0].n : 0;
          if (n > 0 && process.env.HIRETRACK_ALLOW_V1_DROP !== 'yes') {
            throw new Error(`Refusing to upgrade: the old "${t}" table has ${n} row(s) and the v1 -> v2 upgrade would delete them. ` +
              'Back up the database (pg_dump) first, then run again with HIRETRACK_ALLOW_V1_DROP=yes.');
          }
        }
      }
    }

    if (current < 2) {
      // Version 1 -> 2: candidates now need a NIK and jobs need a division, so the old
      // jobs/candidates/interviews tables are replaced. User accounts are kept;
      // the old "recruiter" role becomes "Talent Acquisition - Business".
      await client.query('DROP TABLE IF EXISTS interviews, candidates, jobs CASCADE');
      const hasUsers = (await client.query("SELECT to_regclass('users') AS t")).rows[0].t;
      if (hasUsers) {
        await client.query('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check');
        await client.query("UPDATE users SET role='ta_business' WHERE role='recruiter'");
        await client.query(`ALTER TABLE users ADD CONSTRAINT users_role_check
          CHECK (role IN ('admin','ta_business','ta_operational','supervisor'))`);
        await client.query("ALTER TABLE users ALTER COLUMN role SET DEFAULT 'ta_business'");
      }
    }

    if (current < 3 && (await client.query("SELECT to_regclass('mpp_targets') AS t")).rows[0].t) {
      // Version 2 -> 3: MPP periods are month / semester / year (no quarters).
      // Each quarterly target becomes a target for the semester that contains it
      // (Q1-Q2 -> S1, Q3-Q4 -> S2); targets landing on the same semester and position are added up.
      await client.query('ALTER TABLE mpp_targets DROP CONSTRAINT IF EXISTS mpp_targets_period_type_check');
      await client.query(`
        INSERT INTO mpp_targets (division_id, period_type, period_start, position, target, created_by, created_at)
        SELECT division_id, 'semester',
               make_date(extract(year FROM period_start)::int, CASE WHEN extract(month FROM period_start) <= 6 THEN 1 ELSE 7 END, 1),
               position, SUM(target), MIN(created_by), MIN(created_at)
        FROM mpp_targets WHERE period_type='quarter'
        GROUP BY 1, 2, 3, 4
        ON CONFLICT (division_id, period_type, period_start, position)
        DO UPDATE SET target = mpp_targets.target + EXCLUDED.target`);
      const moved = await client.query("DELETE FROM mpp_targets WHERE period_type='quarter'");
      if (moved.rowCount) console.log(`Converted ${moved.rowCount} quarterly target(s) to semester targets.`);
      await client.query(`ALTER TABLE mpp_targets ADD CONSTRAINT mpp_targets_period_type_check
        CHECK (period_type IN ('month','semester','year'))`);
    }

    await client.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

    if (current < 6) {
      // Start the log for planned dates that existed before it: when and by whom they were planned,
      // plus their last reschedule if they had one.
      await client.query(`
        INSERT INTO schedule_events (schedule_id, action, stage, starts_at, changed_by, changed_at)
        SELECT s.id, 'planned', s.stage, COALESCE(s.previous_starts_at, s.starts_at), s.created_by, s.created_at
        FROM schedules s WHERE NOT EXISTS (SELECT 1 FROM schedule_events e WHERE e.schedule_id=s.id)`);
      await client.query(`
        INSERT INTO schedule_events (schedule_id, action, stage, starts_at, previous_starts_at, reason, changed_by, changed_at)
        SELECT s.id, 'rescheduled', s.stage, s.starts_at, s.previous_starts_at, s.reschedule_reason, s.updated_by, s.updated_at
        FROM schedules s WHERE s.reschedule_count > 0
          AND NOT EXISTS (SELECT 1 FROM schedule_events e WHERE e.schedule_id=s.id AND e.action='rescheduled')`);
    }
    await client.query('DELETE FROM schema_version');
    await client.query('INSERT INTO schema_version VALUES ($1)', [SCHEMA_VERSION]);
    await client.query('COMMIT');
    console.log(`Database ready (schema version ${SCHEMA_VERSION}).`);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
})();
