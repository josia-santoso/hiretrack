// Jobs and their pipelines. TA roles create/edit only jobs in their own category,
// but any TA can add candidates to any open job and move them through the stages.
const express = require('express');
const { STAGES, CATEGORIES, EDUCATION, canManageCategory, canProcessPipeline } = require('../../shared/hr.mjs');
const { wrap, auth, withTx, fail, clean, toInt, pool } = require('./http');

// ---------- Jobs ----------
const jobs = express.Router();
jobs.use(auth);

const JOB_SELECT = `
  SELECT j.*, to_char(j.closing_date,'YYYY-MM-DD') AS closing_date, d.name AS division_name, u.name AS created_by_name,
    (SELECT json_object_agg(stage, n) FROM (SELECT stage, COUNT(*)::int n FROM applications WHERE job_id=j.id GROUP BY stage) s) AS stage_counts
  FROM jobs j JOIN divisions d ON d.id=j.division_id LEFT JOIN users u ON u.id=j.created_by`;

function normalizeJob(b) {
  const v = {
    title: String(b.title || '').trim() || fail(400, 'Job title is required.'),
    division_id: toInt(b.division_id) || fail(400, 'Division is required.'),
    category: CATEGORIES.includes(b.category) ? b.category : fail(400, 'Category must be Business or Operational.'),
    location: clean(String(b.location ?? '').trim()),
    min_education: clean(b.min_education),
    headcount: toInt(b.headcount) ?? 1,
    status: b.status === 'closed' ? 'closed' : 'open',
    closing_date: clean(b.closing_date),
  };
  if (v.min_education && !EDUCATION.includes(v.min_education)) fail(400, 'Unknown minimum education.');
  if (v.headcount < 1) fail(400, 'Headcount must be at least 1.');
  return v;
}

const mustManage = (user, category) => {
  if (!canManageCategory(user.role, category))
    fail(403, `Only Admin and TA – ${category === 'business' ? 'Business' : 'Operational'} can manage ${category} jobs.`);
};

jobs.get('/', wrap(async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.status) { params.push(req.query.status); where.push(`j.status=$${params.length}`); }
  if (req.query.category) { params.push(req.query.category); where.push(`j.category=$${params.length}`); }
  if (req.query.division_id) { params.push(toInt(req.query.division_id)); where.push(`j.division_id=$${params.length}`); }
  const { rows } = await pool.query(
    `${JOB_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY (j.status='open') DESC, j.created_at DESC`, params);
  res.json(rows);
}));

jobs.get('/:id', wrap(async (req, res) => {
  const job = (await pool.query(`${JOB_SELECT} WHERE j.id=$1`, [toInt(req.params.id)])).rows[0];
  if (!job) fail(404, 'Job not found.');
  job.pipeline = (await pool.query(
    `SELECT a.id, a.stage, a.created_at, a.stage_changed_at, c.id AS candidate_id, c.full_name, c.city,
            c.education, c.experience_years, c.phone, u.name AS changed_by_name,
            CASE WHEN a.stage='rejected' THEN last.from_stage END AS left_stage,
            nxt.id AS next_id, nxt.stage AS next_stage, to_char(nxt.starts_at, 'YYYY-MM-DD"T"HH24:MI') AS next_at,
            nxt.location AS next_location, nxt.note AS next_note, nxt.reschedule_count AS next_reschedules
     FROM applications a JOIN candidates c ON c.id=a.candidate_id
     LEFT JOIN LATERAL (SELECT changed_by, from_stage FROM stage_history h WHERE h.application_id=a.id
                        ORDER BY changed_at DESC, id DESC LIMIT 1) last ON true
     LEFT JOIN LATERAL (SELECT id, stage, starts_at, location, note, reschedule_count FROM schedules s WHERE s.application_id=a.id AND s.status='planned' AND s.starts_at >= now()
                        ORDER BY starts_at LIMIT 1) nxt ON true
     LEFT JOIN users u ON u.id=last.changed_by
     WHERE a.job_id=$1 ORDER BY a.stage_changed_at DESC`, [job.id])).rows;
  res.json(job);
}));

jobs.post('/', wrap(async (req, res) => {
  const v = normalizeJob(req.body);
  mustManage(req.user, v.category);
  const cols = Object.keys(v);
  const row = (await pool.query(
    `INSERT INTO jobs (${cols.join(',')}, created_by) VALUES (${cols.map((_, i) => '$' + (i + 1)).join(',')}, $${cols.length + 1})
     RETURNING id`, [...cols.map((c) => v[c]), req.user.id])).rows[0];
  res.status(201).json(row);
}));

jobs.put('/:id', wrap(async (req, res) => {
  const id = toInt(req.params.id);
  const cur = (await pool.query('SELECT category FROM jobs WHERE id=$1', [id])).rows[0];
  if (!cur) fail(404, 'Job not found.');
  mustManage(req.user, cur.category);
  const v = normalizeJob(req.body);
  mustManage(req.user, v.category);
  const cols = Object.keys(v);
  await pool.query(`UPDATE jobs SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(',')} WHERE id=$${cols.length + 1}`,
    [...cols.map((c) => v[c]), id]);
  res.json({ id });
}));

jobs.delete('/:id', wrap(async (req, res) => {
  const id = toInt(req.params.id);
  const cur = (await pool.query(
    'SELECT category, (SELECT COUNT(*)::int FROM applications WHERE job_id=$1) AS apps FROM jobs WHERE id=$1', [id])).rows[0];
  if (!cur) return res.status(204).end();
  mustManage(req.user, cur.category);
  if (cur.apps > 0) fail(400, 'This job has candidates in its pipeline, so it is kept for reporting. Close it instead.');
  await pool.query('DELETE FROM jobs WHERE id=$1', [id]);
  res.status(204).end();
}));

// ---------- Pipeline (applications) ----------
const apps = express.Router();
apps.use(auth);

const mustProcess = (user) => {
  if (!canProcessPipeline(user.role)) fail(403, 'Only Admin and TA users can add candidates to jobs or change their stage.');
};

async function jobFor(db, jobId) {
  const job = (await db.query('SELECT id, category, status FROM jobs WHERE id=$1', [jobId])).rows[0];
  return job || fail(404, 'Job not found.');
}

apps.post('/', wrap(async (req, res) => {
  const candidateId = toInt(req.body.candidate_id) || fail(400, 'Candidate is required.');
  const jobId = toInt(req.body.job_id) || fail(400, 'Job is required.');
  const row = await withTx(async (db) => {
    mustProcess(req.user);
    const job = await jobFor(db, jobId);
    if (job.status !== 'open') fail(400, 'This job is closed. Reopen it to add candidates.');
    const a = (await db.query(
      `INSERT INTO applications (candidate_id, job_id, created_by) VALUES ($1,$2,$3)
       ON CONFLICT (candidate_id, job_id) DO NOTHING RETURNING *`, [candidateId, jobId, req.user.id])).rows[0];
    if (!a) fail(409, 'This candidate is already in that job\'s pipeline.');
    await db.query("INSERT INTO stage_history (application_id, from_stage, to_stage, changed_by) VALUES ($1, NULL, 'applied', $2)",
      [a.id, req.user.id]);
    return a;
  });
  res.status(201).json(row);
}));

apps.put('/:id', wrap(async (req, res) => {
  const id = toInt(req.params.id);
  mustProcess(req.user);
  const stage = STAGES.includes(req.body.stage) ? req.body.stage : fail(400, 'Unknown stage.');
  const row = await withTx(async (db) => {
    const a = (await db.query('SELECT * FROM applications WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!a) fail(404, 'Pipeline entry not found.');
    if (a.stage === stage) return a;
    const updated = (await db.query(
      'UPDATE applications SET stage=$1, stage_changed_at=now() WHERE id=$2 RETURNING *', [stage, id])).rows[0];
    await db.query('INSERT INTO stage_history (application_id, from_stage, to_stage, changed_by) VALUES ($1,$2,$3,$4)',
      [id, a.stage, stage, req.user.id]);
    return updated;
  });
  res.json(row);
}));

// Removing a pipeline entry also removes its history, so only Admin may do it (e.g. to fix a mistake).
apps.delete('/:id', wrap(async (req, res) => {
  if (req.user.role !== 'admin') fail(403, 'Only Admin can remove a candidate from a pipeline. Move them to Rejected instead.');
  await pool.query('DELETE FROM applications WHERE id=$1', [toInt(req.params.id)]);
  res.status(204).end();
}));

module.exports = { jobs, apps };
