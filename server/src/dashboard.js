// Monthly dashboard. Everything is computed from candidates, applications and stage_history.
const express = require('express');
const { FUNNEL_STAGES, SOURCES } = require('../../shared/hr.mjs');
const { wrap, auth, fail, toInt, pool } = require('./http');
const { TARGET_SELECT } = require('./mpp');

const r = express.Router();
r.use(auth);

r.get('/', wrap(async (req, res) => {
  const m = String(req.query.month || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) fail(400, 'Month must look like 2026-12.');
  const month = `${m[1]}-${m[2]}-01`;
  const division = toInt(req.query.division_id);
  const recruiter = toInt(req.query.recruiter_id);
  const p = [month, division, recruiter];
  const IN_MONTH = (col) => `${col} >= $1::date AND ${col} < $1::date + interval '1 month'`;
  const DIV = '($2::int IS NULL OR j.division_id=$2)';
  const REC = (col) => `($3::int IS NULL OR ${col}=$3)`;

  const [recruiters, targets, divisions, funnel, current, tth, newCands] = await Promise.all([
    // Per recruiter: candidates added, and stage moves they made this month (by target stage).
    pool.query(
      `SELECT u.id, u.name, u.role,
         (SELECT COUNT(*)::int FROM candidates c WHERE c.created_by=u.id AND ${IN_MONTH('c.created_at')}) AS new_candidates,
         COALESCE((SELECT json_object_agg(to_stage, n) FROM (
            SELECT h.to_stage, COUNT(*)::int n FROM stage_history h
            JOIN applications a ON a.id=h.application_id JOIN jobs j ON j.id=a.job_id
            WHERE h.changed_by=u.id AND ${IN_MONTH('h.changed_at')} AND ${DIV} GROUP BY h.to_stage) s), '{}') AS moves
       FROM users u WHERE u.role IN ('ta_business','ta_operational') AND ${REC('u.id')} ORDER BY u.name`, p),
    // MPP targets covering this month: its month, its semester and its year.
    pool.query(
      `${TARGET_SELECT}
       WHERE ((t.period_type='month' AND t.period_start=$1::date)
           OR (t.period_type='semester' AND t.period_start=make_date(extract(year FROM $1::date)::int,
                 CASE WHEN extract(month FROM $1::date) <= 6 THEN 1 ELSE 7 END, 1))
           OR (t.period_type='year' AND t.period_start=date_trunc('year', $1::date)::date))
         AND ($2::int IS NULL OR t.division_id=$2)
       ORDER BY d.name, t.period_type, t.position`, p.slice(0, 2)),
    // Per division: hires this month (any job) and open positions left on open jobs.
    pool.query(
      `SELECT d.id, d.name,
         (SELECT COUNT(*)::int FROM applications a JOIN jobs j ON j.id=a.job_id
            WHERE j.division_id=d.id AND a.stage='hired' AND ${IN_MONTH('a.stage_changed_at')}) AS hired_month,
         (SELECT COUNT(*)::int FROM jobs j WHERE j.division_id=d.id AND j.status='open') AS open_jobs,
         (SELECT COALESCE(SUM(GREATEST(j.headcount - (SELECT COUNT(*) FROM applications a WHERE a.job_id=j.id AND a.stage='hired'), 0)),0)::int
            FROM jobs j WHERE j.division_id=d.id AND j.status='open') AS open_positions
       FROM divisions d WHERE ($2::int IS NULL OR d.id=$2) ORDER BY d.name`, p.slice(0, 2)),
    // Funnel for pipeline entries created this month: furthest stage each one reached.
    pool.query(
      `SELECT reached, rejected, COUNT(*)::int AS n FROM (
         SELECT a.id, bool_or(h.to_stage='rejected') AS rejected,
           COALESCE(MAX(array_position(ARRAY['applied','screening','interview','offer','hired'], h.to_stage)), 1) AS reached
         FROM applications a JOIN jobs j ON j.id=a.job_id LEFT JOIN stage_history h ON h.application_id=a.id
         WHERE ${IN_MONTH('a.created_at')} AND ${DIV} AND ${REC('a.created_by')}
         GROUP BY a.id) x GROUP BY reached, rejected`, p),
    // Where candidates are right now, in open jobs.
    pool.query(
      `SELECT a.stage, COUNT(*)::int AS n FROM applications a JOIN jobs j ON j.id=a.job_id
       WHERE $1::date IS NOT NULL AND j.status='open' AND ${DIV} AND ${REC('a.created_by')} GROUP BY a.stage`, p),
    // Time to hire for hires completed this month.
    pool.query(
      `SELECT COUNT(*)::int AS hires, AVG(EXTRACT(epoch FROM a.stage_changed_at - a.created_at) / 86400) AS avg_days,
              MIN(EXTRACT(epoch FROM a.stage_changed_at - a.created_at) / 86400) AS min_days,
              MAX(EXTRACT(epoch FROM a.stage_changed_at - a.created_at) / 86400) AS max_days
       FROM applications a JOIN jobs j ON j.id=a.job_id
       WHERE a.stage='hired' AND ${IN_MONTH('a.stage_changed_at')} AND ${DIV} AND ${REC('a.created_by')}`, p),
    // (Candidates aren't tied to a division, so only the recruiter filter applies.)
    pool.query(`SELECT COUNT(*)::int AS n FROM candidates c WHERE ${IN_MONTH('c.created_at')} AND ($2::int IS NULL OR c.created_by=$2)`,
      [month, recruiter]),
  ]);

  // Funnel: reached[i] = entries that got to stage i or further.
  const reached = FUNNEL_STAGES.map(() => 0);
  let rejected = 0;
  for (const row of funnel.rows) {
    for (let i = 0; i < row.reached; i++) reached[i] += row.n;
    if (row.rejected) rejected += row.n;
  }
  const currentBy = Object.fromEntries(current.rows.map((x) => [x.stage, x.n]));

  // Division table: monthly, semester and yearly targets side by side.
  const divRows = divisions.rows.map((d) => {
    const ts = targets.rows.filter((t) => t.division_id === d.id);
    const sum = (type, key) => ts.filter((t) => t.period_type === type).reduce((s, t) => s + t[key], 0);
    return {
      ...d,
      month_target: sum('month', 'target'), month_target_hired: sum('month', 'hired'),
      semester_target: sum('semester', 'target'), semester_target_hired: sum('semester', 'hired'),
      year_target: sum('year', 'target'), year_target_hired: sum('year', 'hired'),
    };
  });

  const t = tth.rows[0];
  const round = (x) => (x === null ? null : Math.round(Number(x) * 10) / 10);
  res.json({
    month: `${m[1]}-${m[2]}`,
    summary: {
      new_candidates: newCands.rows[0].n,
      hires: t.hires,
      rejections: recruiters.rows.reduce((s, u) => s + (u.moves.rejected || 0), 0),
      open_positions: divRows.reduce((s, d) => s + d.open_positions, 0),
      avg_days_to_hire: round(t.avg_days), min_days_to_hire: round(t.min_days), max_days_to_hire: round(t.max_days),
    },
    recruiters: recruiters.rows,
    divisions: divRows,
    targets: targets.rows,
    funnel: FUNNEL_STAGES.map((stage, i) => ({
      stage, reached: reached[i], current: currentBy[stage] || 0,
      conversion: i === 0 || !reached[i - 1] ? null : Math.round((reached[i] / reached[i - 1]) * 1000) / 10,
    })),
    funnel_rejected: rejected,
    current_rejected: currentBy.rejected || 0,
  });
}));

// Sources report: where candidates come from, and which sources lead to pipelines and hires.
// range = month (the chosen month) | year (the chosen month's year) | all (lifetime).
// Source is free text, so it's grouped case-insensitively; the standard list's spelling wins.
r.get('/sources', wrap(async (req, res) => {
  const range = ['month', 'year', 'all'].includes(req.query.range) ? req.query.range : 'month';
  let from = null;
  let to = null;
  if (range !== 'all') {
    const m = String(req.query.month || '').match(/^(\d{4})-(\d{2})$/);
    if (!m) fail(400, 'Month must look like 2026-12.');
    if (range === 'month') {
      from = `${m[1]}-${m[2]}-01`;
      to = +m[2] === 12 ? `${+m[1] + 1}-01-01` : `${m[1]}-${String(+m[2] + 1).padStart(2, '0')}-01`;
    } else {
      from = `${m[1]}-01-01`;
      to = `${+m[1] + 1}-01-01`;
    }
  }
  const p = [from, to, toInt(req.query.division_id), toInt(req.query.recruiter_id)];
  const IN = (col) => `($1::date IS NULL OR ${col} >= $1::date) AND ($2::date IS NULL OR ${col} < $2::date)`;
  const DIV = '($3::int IS NULL OR j.division_id=$3)';
  const REC = (col) => `($4::int IS NULL OR ${col}=$4)`;
  const KEY = "lower(COALESCE(NULLIF(trim(c.source), ''), ''))";

  const { rows } = await pool.query(
    `WITH cand AS (
       SELECT ${KEY} AS k, MIN(trim(c.source)) AS name, COUNT(*)::int AS n FROM candidates c
       WHERE ${IN('c.created_at')} AND ${REC('c.created_by')} GROUP BY 1),
     app AS (
       SELECT ${KEY} AS k, MIN(trim(c.source)) AS name, COUNT(*)::int AS n,
              COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM stage_history h WHERE h.application_id=a.id
                                               AND h.to_stage IN ('interview','offer','hired')))::int AS interviewed
       FROM applications a JOIN candidates c ON c.id=a.candidate_id JOIN jobs j ON j.id=a.job_id
       WHERE ${IN('a.created_at')} AND ${DIV} AND ${REC('a.created_by')} GROUP BY 1),
     hire AS (
       SELECT ${KEY} AS k, MIN(trim(c.source)) AS name, COUNT(*)::int AS n
       FROM applications a JOIN candidates c ON c.id=a.candidate_id JOIN jobs j ON j.id=a.job_id
       WHERE a.stage='hired' AND ${IN('a.stage_changed_at')} AND ${DIV} AND ${REC('a.created_by')} GROUP BY 1)
     SELECT k, COALESCE(cand.name, app.name, hire.name) AS name,
            COALESCE(cand.n, 0) AS candidates, COALESCE(app.n, 0) AS pipeline,
            COALESCE(app.interviewed, 0) AS interviewed, COALESCE(hire.n, 0) AS hired
     FROM cand FULL JOIN app USING (k) FULL JOIN hire USING (k)`, p);

  const canonical = Object.fromEntries(SOURCES.map((s) => [s.toLowerCase(), s]));
  const sources = rows
    .map((x) => ({
      source: x.k === '' ? null : canonical[x.k] || x.name,
      candidates: x.candidates, pipeline: x.pipeline, interviewed: x.interviewed, hired: x.hired,
    }))
    // Most candidates first; "not recorded" last.
    .sort((a, b) => (a.source === null) - (b.source === null) || b.candidates - a.candidates || b.hired - a.hired);
  const total = (k) => sources.reduce((s, x) => s + x[k], 0);
  res.json({
    range, from, to,
    sources,
    totals: { candidates: total('candidates'), pipeline: total('pipeline'), interviewed: total('interviewed'), hired: total('hired') },
  });
}));

module.exports = r;
