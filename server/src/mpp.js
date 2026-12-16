// Divisions and man power plan (MPP) targets. Admin edits; everyone signed in can read.
const express = require('express');
const { wrap, auth, requireRole, fail, toInt, pool } = require('./http');
const { readSheet } = require('./sheets');
const { parseMppSheet } = require('../../shared/mpp-sheet.mjs');
const { log } = require('./log');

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

// ---------- Import from the yearly MPP workbook ----------
// Step 1: read the file and return the targets it holds (nothing is saved).
targets.post('/import/read', adminOnly, express.raw({ type: () => true, limit: '20mb' }), wrap(async (req, res) => {
  if (!req.body || !req.body.length) fail(400, 'The file is empty.');
  if (req.body.length >= 4 && req.body.readUInt32BE(0) === 0xd0cf11e0) {
    fail(400, 'This is an old Excel .xls file. Open it in Excel, choose File > Save As > Excel Workbook (.xlsx), then import the .xlsx.');
  }
  let parsed;
  try { parsed = parseMppSheet(await readSheet(req.body)); } catch (e) {
    if (e.status) throw e;
    fail(400, e.message);
  }
  res.json(parsed);
}));

const MAX_IMPORT_ROWS = 2000;
// Step 2: check the targets against the plan (dry_run) or save them. Matching is by division name,
// period and position (both case-insensitive); a matching target gets the new number. Divisions that
// don't exist yet are created. With remove_missing, targets of that period not in the file are deleted.
targets.post('/import', adminOnly, wrap(async (req, res) => {
  const b = req.body || {};
  const period_start = parsePeriod(b.period_type, b.period);
  const list = Array.isArray(b.rows) ? b.rows : fail(400, 'Rows are required.');
  if (!list.length) fail(400, 'There are no targets to import.');
  if (list.length > MAX_IMPORT_ROWS) fail(400, `At most ${MAX_IMPORT_ROWS} targets can be imported at once.`);
  const seen = new Set();
  const rows = list.map((x, i) => {
    const division = String(x?.division ?? '').replace(/\s+/g, ' ').trim();
    const position = String(x?.position ?? '').replace(/\s+/g, ' ').trim();
    const target = Number(x?.target);
    const n = i + 1;
    if (!division) fail(400, `Target ${n}: division is required.`);
    if (!position) fail(400, `Target ${n}: position is required.`);
    if (division.length > 120 || position.length > 160) fail(400, `Target ${n}: division or position is too long.`);
    if (!Number.isInteger(target) || target < 1 || target > 100000) fail(400, `Target ${n} (${position}): the number to hire must be a whole number of at least 1.`);
    const key = (division + '\u0000' + position).toLowerCase();
    if (seen.has(key)) fail(400, `${position} in ${division} appears twice. Merge the two rows or rename one.`);
    seen.add(key);
    return { division, position, target };
  });
  const dry = Boolean(b.dry_run);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const divisionsCreated = [];
    const divIds = new Map();
    for (const r of rows) {
      const k = r.division.toLowerCase();
      if (divIds.has(k)) continue;
      let d = (await client.query('SELECT id, name FROM divisions WHERE lower(name)=lower($1::text)', [r.division])).rows[0];
      if (!d) {
        d = (await client.query('INSERT INTO divisions (name) VALUES ($1) RETURNING id, name', [r.division])).rows[0];
        divisionsCreated.push(d.name);
      }
      divIds.set(k, d.id);
    }
    const result = [];
    const keep = [];
    const counts = { added: 0, updated: 0, unchanged: 0, removed: 0 };
    for (const r of rows) {
      const division_id = divIds.get(r.division.toLowerCase());
      const old = (await client.query(
        `SELECT id, target FROM mpp_targets WHERE division_id=$1 AND period_type=$2 AND period_start=$3 AND lower(position)=lower($4::text)`,
        [division_id, b.period_type, period_start, r.position])).rows[0];
      if (!old) {
        const ins = (await client.query(
          `INSERT INTO mpp_targets (division_id, period_type, period_start, position, target, created_by)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [division_id, b.period_type, period_start, r.position, r.target, req.user.id])).rows[0];
        keep.push(ins.id);
        counts.added++;
        result.push({ ...r, status: 'added' });
      } else {
        keep.push(old.id);
        if (old.target === r.target) { counts.unchanged++; result.push({ ...r, status: 'unchanged' }); continue; }
        await client.query('UPDATE mpp_targets SET target=$1 WHERE id=$2', [r.target, old.id]);
        counts.updated++;
        result.push({ ...r, status: 'updated', previous: old.target });
      }
    }
    // Targets of this period that the file doesn't mention (e.g. dropped in a revision).
    const missing = (await client.query(
      `${TARGET_SELECT} WHERE t.period_type=$1 AND t.period_start=$2 AND NOT (t.id = ANY($3::int[]))
       ORDER BY d.name, t.position`, [b.period_type, period_start, keep])).rows;
    if (b.remove_missing && missing.length) {
      await client.query('DELETE FROM mpp_targets WHERE id = ANY($1::int[])', [missing.map((m) => m.id)]);
      counts.removed = missing.length;
    }
    await client.query(dry ? 'ROLLBACK' : 'COMMIT');
    if (!dry) log.info({ msg: 'mpp import', request_id: res.locals?.requestId, user_id: req.user.id, period_type: b.period_type, period: b.period, ...counts, divisions_created: divisionsCreated.length });
    res.json({
      dry_run: dry, counts, rows: result, divisions_created: divisionsCreated,
      not_in_file: missing.map((m) => ({ id: m.id, division: m.division_name, position: m.position, target: m.target, hired: m.hired })),
    });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}));

module.exports = { divisions, targets, TARGET_SELECT };
