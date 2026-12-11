// Schedule calendar: planned dates for pipeline steps, plus what actually happened (stage changes)
// and job closing dates. Times are in APP_TIMEZONE (the database session time zone).
const express = require('express');
const { canProcessPipeline, CANCEL_REASONS, cancelReasonLabel } = require('../../shared/hr.mjs');
const { wrap, auth, fail, clean, toInt, withTx, pool } = require('./http');

const r = express.Router();
r.use(auth);

const PLANNABLE = ['screening', 'interview', 'offer'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

const PLANNED_SELECT = `
  SELECT s.id, s.application_id, s.stage, to_char(s.starts_at, 'YYYY-MM-DD"T"HH24:MI') AS starts_at,
         to_char(s.starts_at, 'YYYY-MM-DD') AS day, s.location, s.note,
         a.stage AS current_stage, c.id AS candidate_id, c.full_name, j.id AS job_id, j.title AS job_title,
         d.name AS division_name, cu.name AS created_by_name, uu.name AS updated_by_name,
         to_char(s.previous_starts_at, 'YYYY-MM-DD"T"HH24:MI') AS previous_starts_at, s.reschedule_count, s.reschedule_reason,
         s.status, s.cancelled_at, s.cancel_reason, s.cancel_reason_code, xu.name AS cancelled_by_name
  FROM schedules s JOIN applications a ON a.id=s.application_id JOIN candidates c ON c.id=a.candidate_id
  JOIN jobs j ON j.id=a.job_id JOIN divisions d ON d.id=j.division_id
  LEFT JOIN users cu ON cu.id=s.created_by LEFT JOIN users uu ON uu.id=s.updated_by
  LEFT JOIN users xu ON xu.id=s.cancelled_by`;

// The log for planned dates (for a candidate's History): planned / rescheduled / cancelled.
const EVENTS_SELECT = `
  SELECT e.id, e.schedule_id, e.action, e.stage, to_char(e.starts_at, 'YYYY-MM-DD"T"HH24:MI') AS starts_at,
         to_char(e.previous_starts_at, 'YYYY-MM-DD"T"HH24:MI') AS previous_starts_at, e.reason, e.changed_at,
         u.name AS changed_by_name, j.title AS job_title
  FROM schedule_events e JOIN schedules s ON s.id=e.schedule_id JOIN applications a ON a.id=s.application_id
  JOIN jobs j ON j.id=a.job_id LEFT JOIN users u ON u.id=e.changed_by`;

// Shared filters. $1 = first day, $2 = last day (inclusive), $3 = division, $4 = recruiter.
// Job deadlines aren't tied to a recruiter, so only the division filter applies to them.
function range(q, maxDays) {
  const from = String(q.from || '');
  const to = String(q.to || '');
  if (!DAY.test(from) || !DAY.test(to)) fail(400, 'from and to must look like 2026-12-01.');
  const days = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (!(days >= 0 && days <= maxDays)) fail(400, `The date range must be 0–${maxDays} days.`);
  return [from, to, toInt(q.division_id), toInt(q.recruiter_id)];
}
const IN = (col) => `${col} >= $1::date AND ${col} < $2::date + 1`;
const DIV = '($3::int IS NULL OR j.division_id=$3)';
const REC = (col) => `($4::int IS NULL OR ${col}=$4)`;

// Month grid: planned items in full, activity as counts per day and stage, deadlines.
r.get('/', wrap(async (req, res) => {
  const p = range(req.query, 62);
  const [planned, activity, deadlines] = await Promise.all([
    pool.query(`${PLANNED_SELECT} WHERE ${IN('s.starts_at')} AND ${DIV} AND ${REC('s.created_by')} ORDER BY s.starts_at, c.full_name`, p),
    pool.query(
      `SELECT to_char(h.changed_at, 'YYYY-MM-DD') AS day, h.to_stage, COUNT(*)::int AS n
       FROM stage_history h JOIN applications a ON a.id=h.application_id JOIN jobs j ON j.id=a.job_id
       WHERE ${IN('h.changed_at')} AND ${DIV} AND ${REC('h.changed_by')} GROUP BY 1, 2`, p),
    pool.query(
      `SELECT j.id, j.title, j.status, to_char(j.closing_date, 'YYYY-MM-DD') AS day, d.name AS division_name
       FROM jobs j JOIN divisions d ON d.id=j.division_id
       WHERE j.closing_date >= $1::date AND j.closing_date <= $2::date AND ${DIV}
       ORDER BY j.closing_date, j.title`, p.slice(0, 3)),
  ]);
  res.json({ planned: planned.rows, activity: activity.rows, deadlines: deadlines.rows });
}));

// One day in detail: every planned item, every stage change (with who/what), deadlines.
r.get('/day', wrap(async (req, res) => {
  const date = String(req.query.date || '');
  const p = range({ ...req.query, from: date, to: date }, 0);
  const [planned, activity, deadlines] = await Promise.all([
    pool.query(`${PLANNED_SELECT} WHERE ${IN('s.starts_at')} AND ${DIV} AND ${REC('s.created_by')} ORDER BY s.starts_at, c.full_name`, p),
    pool.query(
      `SELECT h.id, to_char(h.changed_at, 'HH24:MI') AS time, h.from_stage, h.to_stage, u.name AS changed_by_name,
              c.id AS candidate_id, c.full_name, j.id AS job_id, j.title AS job_title
       FROM stage_history h JOIN applications a ON a.id=h.application_id JOIN jobs j ON j.id=a.job_id
       JOIN candidates c ON c.id=a.candidate_id LEFT JOIN users u ON u.id=h.changed_by
       WHERE ${IN('h.changed_at')} AND ${DIV} AND ${REC('h.changed_by')}
       ORDER BY h.changed_at DESC, h.id DESC LIMIT 500`, p),
    pool.query(
      `SELECT j.id, j.title, j.status, d.name AS division_name
       FROM jobs j JOIN divisions d ON d.id=j.division_id
       WHERE j.closing_date = $1::date AND ($2::int IS NULL OR j.division_id=$2) ORDER BY j.title`, [p[0], p[2]]),
  ]);
  res.json({ date, planned: planned.rows, activity: activity.rows, activity_limited: activity.rows.length === 500, deadlines: deadlines.rows });
}));

function normalize(b) {
  const stage = PLANNABLE.includes(b.stage) ? b.stage : fail(400, 'Choose Screening, Interview or Offer.');
  const startsAt = String(b.starts_at || '').trim();
  if (!LOCAL_TIME.test(startsAt) || Number.isNaN(Date.parse(startsAt))) fail(400, 'Choose a date and time.');
  return { stage, starts_at: startsAt, location: clean(String(b.location ?? '').trim()), note: clean(String(b.note ?? '').trim()) };
}
const mustProcess = (user) => {
  if (!canProcessPipeline(user.role)) fail(403, 'Only Admin and TA users can schedule.');
};
const loadOne = async (id) => (await pool.query(`${PLANNED_SELECT} WHERE s.id=$1`, [id])).rows[0];
const logEvent = (db, scheduleId, action, userId, reason = null) => db.query(
  `INSERT INTO schedule_events (schedule_id, action, stage, starts_at, previous_starts_at, reason, changed_by)
   SELECT id, $2, stage, starts_at, CASE WHEN $2='rescheduled' THEN previous_starts_at END, $3, $4 FROM schedules WHERE id=$1`,
  [scheduleId, action, reason, userId]);

r.post('/', wrap(async (req, res) => {
  mustProcess(req.user);
  const appId = toInt(req.body.application_id) || fail(400, 'Pipeline entry is required.');
  const v = normalize(req.body);
  const id = await withTx(async (db) => {
    const app = (await db.query('SELECT id, stage FROM applications WHERE id=$1', [appId])).rows[0];
    if (!app) fail(404, 'Pipeline entry not found.');
    if (app.stage === 'hired' || app.stage === 'rejected') fail(400, `This candidate is already ${app.stage}; there is nothing left to plan.`);
    // A string without an offset is read in the session time zone (APP_TIMEZONE).
    const row = (await db.query(
      `INSERT INTO schedules (application_id, stage, starts_at, location, note, created_by, updated_by)
       VALUES ($1,$2,$3::timestamptz,$4,$5,$6,$6) RETURNING id`,
      [appId, v.stage, v.starts_at, v.location, v.note, req.user.id])).rows[0];
    await logEvent(db, row.id, 'planned', req.user.id);
    return row.id;
  });
  res.status(201).json(await loadOne(id));
}));

r.put('/:id', wrap(async (req, res) => {
  mustProcess(req.user);
  const id = toInt(req.params.id);
  const v = normalize(req.body);
  const reason = clean(String(req.body.reason ?? '').trim());
  await withTx(async (db) => {
    const cur = (await db.query('SELECT status, starts_at <> $2::timestamptz AS moved FROM schedules WHERE id=$1 FOR UPDATE',
      [id, v.starts_at])).rows[0];
    if (!cur) fail(404, 'Schedule not found.');
    if (cur.status === 'cancelled') fail(409, 'This date was cancelled. Plan a new date instead.');
    // Changing the time is a reschedule: keep the old time, count it and store the reason.
    await db.query(
      `UPDATE schedules SET stage=$1, starts_at=$2::timestamptz, location=$3, note=$4, updated_by=$5, updated_at=now(),
         previous_starts_at = CASE WHEN $7 THEN starts_at ELSE previous_starts_at END,
         reschedule_count = reschedule_count + CASE WHEN $7 THEN 1 ELSE 0 END,
         reschedule_reason = CASE WHEN $7 THEN $8 ELSE reschedule_reason END
       WHERE id=$6`, [v.stage, v.starts_at, v.location, v.note, req.user.id, id, cur.moved, reason]);
    if (cur.moved) await logEvent(db, id, 'rescheduled', req.user.id, reason);
  });
  res.json(await loadOne(id));
}));

// Planned dates are never deleted: cancelling keeps them (marked cancelled) and logs who/when/why.
r.post('/:id/cancel', wrap(async (req, res) => {
  mustProcess(req.user);
  const id = toInt(req.params.id);
  const code = String(req.body.reason_code || '');
  if (!CANCEL_REASONS.some(([c]) => c === code)) fail(400, 'Pick a reason for cancelling.');
  const reason = clean(String(req.body.reason ?? '').trim().slice(0, 300));
  if (code === 'other' && !reason) fail(400, 'Please add a short note for "Other".');
  // The log shows the reason in words, plus the note if there is one.
  const logged = [cancelReasonLabel(code), reason].filter(Boolean).join(' · ');
  await withTx(async (db) => {
    const cur = (await db.query('SELECT status FROM schedules WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!cur) fail(404, 'Schedule not found.');
    if (cur.status === 'cancelled') fail(409, 'This date is already cancelled.');
    await db.query(
      `UPDATE schedules SET status='cancelled', cancelled_by=$2, cancelled_at=now(), cancel_reason=$3, cancel_reason_code=$4,
         updated_by=$2, updated_at=now() WHERE id=$1`, [id, req.user.id, reason, code]);
    await logEvent(db, id, 'cancelled', req.user.id, logged);
  });
  res.json(await loadOne(id));
}));

module.exports = { schedule: r, PLANNED_SELECT, EVENTS_SELECT };
