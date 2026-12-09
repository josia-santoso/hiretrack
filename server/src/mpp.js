// Divisions and man power plan (MPP) targets. Admin edits; everyone signed in can read.
const express = require('express');
const { wrap, auth, requireRole, fail, toInt, pool } = require('./http');

const adminOnly = requireRole('admin');

// ---------- Divisions ----------
const divisions = express.Router();
divisions.use(auth);

divisions.get('/', wrap(async (_req, res) => {
  res.json((await pool.query(
    `SELECT d.*, (SELECT COUNT(*)::int FROM jobs WHERE division_id=d.id) AS job_count
     FROM divisions d ORDER BY d.name`)).rows);
}));
divisions.post('/', adminOnly, wrap(async (req, res) => {
  const name = String(req.body.name || '').trim() || fail(400, 'Division name is required.');
  res.status(201).json((await pool.query('INSERT INTO divisions (name) VALUES ($1) RETURNING *', [name])).rows[0]);
}));
divisions.put('/:id', adminOnly, wrap(async (req, res) => {
  const name = String(req.body.name || '').trim() || fail(400, 'Division name is required.');
  const row = (await pool.query('UPDATE divisions SET name=$1 WHERE id=$2 RETURNING *', [name, toInt(req.params.id)])).rows[0];
  row ? res.json(row) : fail(404, 'Division not found.');
}));
divisions.delete('/:id', adminOnly, wrap(async (req, res) => {
  const id = toInt(req.params.id);
  const { n } = (await pool.query('SELECT COUNT(*)::int AS n FROM jobs WHERE division_id=$1', [id])).rows[0];
  if (n) fail(400, `This division has ${n} job(s). Move or delete them first.`);
  await pool.query('DELETE FROM divisions WHERE id=$1', [id]);
  res.status(204).end();
}));

// ---------- MPP targets ----------
// period: "2026-12" for a month, "2026-S1" (Jan–Jun) / "2026-S2" (Jul–Dec) for a semester, "2026" for a year.
function parsePeriod(type, period) {
  const s = String(period || '').trim();
  if (type === 'month') {
    const m = s.match(/^(\d{4})-(\d{2})$/);
    if (!m || +m[2] < 1 || +m[2] > 12) fail(400, 'Month must look like 2026-12.');
    return `${m[1]}-${m[2]}-01`;
  }
  if (type === 'semester') {
    const m = s.match(/^(\d{4})-S([12])$/i);
    if (!m) fail(400, 'Semester must look like 2026-S1 (Jan–Jun) or 2026-S2 (Jul–Dec).');
    return `${m[1]}-${m[2] === '1' ? '01' : '07'}-01`;
  }
  if (type === 'year') {
    if (!/^\d{4}$/.test(s)) fail(400, 'Year must look like 2026.');
    return `${s}-01-01`;
  }
  return fail(400, 'Period type must be month, semester or year.');
}

// Hires that count toward a target: candidates currently "hired" in a job of the same division
// whose title matches the target's position, hired within the target's period.
const TARGET_SELECT = `
  SELECT t.id, t.division_id, d.name AS division_name, t.period_type, to_char(t.period_start,'YYYY-MM-DD') AS period_start,
    t.position, t.target,
    CASE t.period_type
      WHEN 'month' THEN to_char(t.period_start,'YYYY-MM')
      WHEN 'semester' THEN to_char(t.period_start,'YYYY') || CASE WHEN extract(month FROM t.period_start) = 1 THEN '-S1' ELSE '-S2' END
      ELSE to_char(t.period_start,'YYYY') END AS period,
    (SELECT COUNT(*)::int FROM applications a JOIN jobs j ON j.id=a.job_id
       WHERE a.stage='hired' AND j.division_id=t.division_id AND lower(trim(j.title))=lower(trim(t.position))
         AND a.stage_changed_at >= t.period_start
         AND a.stage_changed_at < t.period_start + CASE t.period_type WHEN 'month' THEN interval '1 month'
                                                                  WHEN 'semester' THEN interval '6 months' ELSE interval '1 year' END
    ) AS hired,
    (SELECT COUNT(*)::int FROM jobs j WHERE j.division_id=t.division_id AND j.status='open'
       AND lower(trim(j.title))=lower(trim(t.position))) AS open_jobs
  FROM mpp_targets t JOIN divisions d ON d.id=t.division_id`;

const targets = express.Router();
targets.use(auth);

targets.get('/', wrap(async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.year) { params.push(toInt(req.query.year)); where.push(`extract(year FROM t.period_start)=$${params.length}`); }
  if (req.query.division_id) { params.push(toInt(req.query.division_id)); where.push(`t.division_id=$${params.length}`); }
  res.json((await pool.query(
    `${TARGET_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY t.period_start DESC, d.name, t.position`, params)).rows);
}));

function normalizeTarget(b) {
  return {
    division_id: toInt(b.division_id) || fail(400, 'Division is required.'),
    period_type: b.period_type,
    period_start: parsePeriod(b.period_type, b.period),
    position: String(b.position || '').trim() || fail(400, 'Position is required.'),
    target: toInt(b.target) || fail(400, 'Target must be at least 1.'),
  };
}

targets.post('/', adminOnly, wrap(async (req, res) => {
  const v = normalizeTarget(req.body);
  const row = (await pool.query(
    `INSERT INTO mpp_targets (division_id, period_type, period_start, position, target, created_by)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [v.division_id, v.period_type, v.period_start, v.position, v.target, req.user.id])).rows[0];
  res.status(201).json(row);
}));
targets.put('/:id', adminOnly, wrap(async (req, res) => {
  const v = normalizeTarget(req.body);
  const row = (await pool.query(
    `UPDATE mpp_targets SET division_id=$1, period_type=$2, period_start=$3, position=$4, target=$5 WHERE id=$6 RETURNING id`,
    [v.division_id, v.period_type, v.period_start, v.position, v.target, toInt(req.params.id)])).rows[0];
  row ? res.json(row) : fail(404, 'Target not found.');
}));
targets.delete('/:id', adminOnly, wrap(async (req, res) => {
  await pool.query('DELETE FROM mpp_targets WHERE id=$1', [toInt(req.params.id)]);
  res.status(204).end();
}));

module.exports = { divisions, targets, TARGET_SELECT };
