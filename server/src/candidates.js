// Candidate database: search, CRUD keyed by NIK, CSV/Excel import, Excel export.
const express = require('express');
const { parseNik, normalizeEducation, ageFrom, PROVINCES, parseIDR, SALARY_MAX, SALARY_REVIEW_HIGH, SALARY_REVIEW_LOW } = require('../../shared/hr.mjs');
const { wrap, auth, requireRole, withTx, fail, clean, toInt, pool } = require('./http');
const ExcelJS = require('exceljs');
const { readSheet } = require('./sheets');
const { PLANNED_SELECT, EVENTS_SELECT } = require('./schedule');

const r = express.Router();
r.use(auth);
const editors = requireRole('admin', 'ta_business', 'ta_operational');

const PAGE_SIZE = 50;

// ---------- Field handling ----------
const TEXT_FIELDS = ['full_name', 'phone', 'email', 'city', 'education', 'skills', 'source', 'notes'];

function numberOrNull(v, label, max) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).trim().replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) fail(400, `${label} must be a positive number.`);
  if (max !== undefined && n > max) fail(400, `${label} "${v}" is more than ${max}.`);
  return Math.round(n * 10) / 10;
}
function salaryOrNull(v) {
  const n = parseIDR(v);
  if (n === null) return null;
  if (!Number.isFinite(n) || n < 0) fail(400, `Expected salary "${v}" isn't a readable amount (e.g. 5000000, Rp 5.000.000 or 7,5 juta).`);
  if (n > SALARY_MAX) fail(400, `Expected salary "${v}" is too large for a monthly salary.`);
  return n;
}

// Turns request/import values into database values. `partial` leaves out absent fields.
function normalize(input, { partial = false } = {}) {
  const out = {};
  if (input.nik !== undefined || !partial) {
    const p = parseNik(input.nik);
    if (!p.ok) fail(400, p.error);
    Object.assign(out, { nik: p.nik, birth_date: p.birth_date, gender: p.gender, province_code: p.province_code });
  }
  for (const f of TEXT_FIELDS) {
    if (input[f] === undefined) continue;
    let v = clean(typeof input[f] === 'string' ? input[f].trim() : input[f]);
    if (v !== null) v = String(v);
    if (f === 'email' && v) v = v.toLowerCase();
    if (f === 'education' && v) v = normalizeEducation(v) || fail(400, `Unknown education level "${input[f]}".`);
    out[f] = v;
  }
  if (input.experience_years !== undefined) out.experience_years = numberOrNull(input.experience_years, 'Years of experience', 60);
  if (input.expected_salary !== undefined) out.expected_salary = salaryOrNull(input.expected_salary);
  if (!partial && !out.full_name) fail(400, 'Full name is required.');
  if (partial && 'full_name' in out && !out.full_name) fail(400, 'Full name is required.');
  if (out.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(out.email)) fail(400, 'Email address looks invalid.');
  return out;
}

// ---------- Search filters (shared by list and export) ----------
function buildFilter(q) {
  const where = [];
  const params = [];
  const add = (v) => { params.push(v); return '$' + params.length; };
  const like = (s) => '%' + s.replace(/[\\%_]/g, (m) => '\\' + m) + '%';

  const text = String(q.q || '').trim();
  if (text) {
    const digits = text.replace(/[\s.\-()]/g, '');
    if (/^\+?\d{4,16}$/.test(digits)) {
      // Digits: a NIK prefix or part of a phone number (phones compared as digits, +62 read as 0).
      const raw = digits.replace(/^\+/, '');
      const phone = raw.replace(/^62/, '0');
      where.push(digits.startsWith('+')
        ? `c.phone_norm LIKE ${add(like(phone))}`
        : `(c.nik LIKE ${add(raw + '%')} OR c.phone_norm LIKE ${add(like(phone))})`);
    } else {
      const p = add(like(text));
      where.push(`(c.full_name ILIKE ${p} OR c.skills ILIKE ${p} OR c.city ILIKE ${p} OR c.email ILIKE ${p})`);
    }
  }
  // Review list for salaries saved before the parser fix: implausibly high or low monthly amounts.
  if (q.salary_check) where.push(`(c.expected_salary >= ${add(SALARY_REVIEW_HIGH)} OR c.expected_salary < ${add(SALARY_REVIEW_LOW)})`);
  if (q.education) where.push(`c.education = ${add(q.education)}`);
  if (q.city) where.push(`c.city ILIKE ${add(like(String(q.city).trim()))}`);
  if (q.recruiter_id) where.push(`c.created_by = ${add(toInt(q.recruiter_id))}`);
  const appConds = [];
  if (q.stage) appConds.push(`a.stage = ${add(q.stage)}`);
  if (q.job_id) appConds.push(`a.job_id = ${add(toInt(q.job_id))}`);
  if (q.division_id) appConds.push(`j.division_id = ${add(toInt(q.division_id))}`);
  if (appConds.length)
    where.push(`EXISTS (SELECT 1 FROM applications a JOIN jobs j ON j.id=a.job_id
                        WHERE a.candidate_id=c.id AND ${appConds.join(' AND ')})`);
  return { where: where.length ? 'WHERE ' + where.join(' AND ') : '', params };
}

// Lists carry a masked NIK only (UU PDP: least exposure); the full NIK is on the candidate's own page.
const LIST_COLUMNS = `
  c.id, left(c.nik, 4) || '••••••••' || right(c.nik, 4) AS nik_masked, c.full_name, to_char(c.birth_date,'YYYY-MM-DD') AS birth_date, c.gender, c.province_code,
  c.phone, c.email, c.city, c.education, c.experience_years, c.skills, c.expected_salary, c.source,
  c.created_at, u.name AS created_by_name,
  COALESCE((SELECT json_agg(json_build_object('job_id', j.id, 'job_title', j.title, 'stage', a.stage) ORDER BY a.created_at)
            FROM applications a JOIN jobs j ON j.id=a.job_id WHERE a.candidate_id=c.id), '[]') AS pipelines`;

r.get('/', wrap(async (req, res) => {
  const { where, params } = buildFilter(req.query);
  const page = Math.max(1, toInt(req.query.page) || 1);
  const [rows, count] = await Promise.all([
    pool.query(`SELECT ${LIST_COLUMNS} FROM candidates c LEFT JOIN users u ON u.id=c.created_by
                ${where} ORDER BY c.created_at DESC, c.id DESC LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`, params),
    pool.query(`SELECT COUNT(*)::int AS n FROM candidates c ${where}`, params),
  ]);
  res.json({ rows: rows.rows, total: count.rows[0].n, page, page_size: PAGE_SIZE });
}));

// ---------- Export (Excel workbook) ----------
// NIK and phone are written as text so Excel keeps every digit and leading zero; salary, experience
// and age are numbers and the two dates are real dates, so they sort, filter and sum in Excel.
const EXPORT_COLUMNS = [
  { header: 'NIK', key: 'nik', width: 20 },
  { header: 'Full name', key: 'full_name', width: 28 },
  { header: 'Phone', key: 'phone', width: 16 },
  { header: 'Email', key: 'email', width: 30 },
  { header: 'Current city', key: 'city', width: 16 },
  { header: 'Education', key: 'education', width: 11 },
  { header: 'Years of experience', key: 'experience_years', width: 11 },
  { header: 'Skills', key: 'skills', width: 36 },
  { header: 'Expected salary (IDR)', key: 'expected_salary', width: 18, style: { numFmt: '#,##0' } },
  { header: 'Source', key: 'source', width: 14 },
  { header: 'Notes', key: 'notes', width: 36 },
  { header: 'Date of birth', key: 'birth_date', width: 13, style: { numFmt: 'dd mmm yyyy' } },
  { header: 'Age', key: 'age', width: 6 },
  { header: 'Gender', key: 'gender', width: 9 },
  { header: 'Province', key: 'province', width: 18 },
  { header: 'Added by', key: 'created_by_name', width: 18 },
  { header: 'Added on', key: 'added_on', width: 13, style: { numFmt: 'dd mmm yyyy' } },
  { header: 'Pipelines', key: 'pipelines', width: 40 },
];
// "2026-12-16" -> a date Excel shows as that same calendar day.
const excelDate = (ymd) => (ymd ? new Date(ymd + 'T00:00:00Z') : null);
const numberOrBlank = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

r.get('/export', wrap(async (req, res) => {
  const { where, params } = buildFilter(req.query);
  const { rows } = await pool.query(
    `SELECT ${LIST_COLUMNS}, c.nik, c.notes, to_char(c.created_at, 'YYYY-MM-DD') AS added_on
     FROM candidates c LEFT JOIN users u ON u.id=c.created_by
     ${where} ORDER BY c.created_at DESC, c.id DESC`, params);
  const today = new Date().toISOString().slice(0, 10);
  res.locals.logExtra = { event: 'export', rows: rows.length }; // user id/role come from the request log
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="candidates-${today}.xlsx"`);

  // Streamed row by row, so a 100k-candidate export doesn't build the whole workbook in memory.
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res, useStyles: true, useSharedStrings: false });
  wb.creator = 'HireTrack';
  const ws = wb.addWorksheet('Candidates', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = EXPORT_COLUMNS;
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: EXPORT_COLUMNS.length } };
  const head = ws.getRow(1);
  head.font = { bold: true };
  head.alignment = { vertical: 'middle', wrapText: true };
  head.commit();
  for (const c of rows) {
    ws.addRow({
      nik: c.nik, full_name: c.full_name, phone: c.phone || null, email: c.email || null, city: c.city || null,
      education: c.education || null, experience_years: numberOrBlank(c.experience_years), skills: c.skills || null,
      expected_salary: numberOrBlank(c.expected_salary), source: c.source || null, notes: c.notes || null,
      birth_date: excelDate(c.birth_date), age: ageFrom(c.birth_date), gender: c.gender === 'F' ? 'Female' : 'Male',
      province: PROVINCES[c.province_code] || null, created_by_name: c.created_by_name || null, added_on: excelDate(c.added_on),
      pipelines: c.pipelines.map((p) => `${p.job_title}: ${p.stage}`).join('; ') || null,
    }).commit();
  }
  ws.commit();
  await wb.commit();
}));

// ---------- Import ----------
const HEADER_ALIASES = {
  nik: ['nik', 'noktp', 'ktp', 'nomorktp', 'nomorindukkependudukan'],
  full_name: ['fullname', 'name', 'nama', 'namalengkap'],
  phone: ['phone', 'hp', 'nohp', 'telepon', 'phonenumber', 'mobile', 'nomorhp', 'notelp', 'telp'],
  email: ['email', 'emailaddress', 'surel'],
  city: ['city', 'currentcity', 'kota', 'domisili', 'kotadomisili'],
  education: ['education', 'educationlevel', 'pendidikan', 'pendidikanterakhir'],
  experience_years: ['yearsofexperience', 'experienceyears', 'experience', 'pengalaman', 'pengalamantahun'],
  skills: ['skills', 'skill', 'keahlian', 'keterampilan'],
  expected_salary: ['expectedsalaryidr', 'expectedsalary', 'gaji', 'ekspektasigaji', 'gajidiharapkan'],
  source: ['source', 'sumber'],
  notes: ['notes', 'note', 'catatan'],
};
const headerKey = (h) => {
  const n = String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return Object.keys(HEADER_ALIASES).find((k) => HEADER_ALIASES[k].includes(n));
};
const unwrapText = (v) => {
  const s = String(v ?? '').trim();
  const m = s.match(/^="?([^"]*)"?$/); // ="3201..." is our export format for NIK/phone
  return m ? m[1] : s.replace(/^'/, '');
};


const IMPORT_COLS = ['nik', 'full_name', 'birth_date', 'gender', 'province_code', 'phone', 'email', 'city',
  'education', 'experience_years', 'skills', 'expected_salary', 'source', 'notes'];
const COL_TYPES = { birth_date: 'date', experience_years: 'numeric', expected_salary: 'bigint' };
const BATCH = 1000;

r.post('/import', editors, express.raw({ type: () => true, limit: '50mb' }), wrap(async (req, res) => {
  if (!req.body || !req.body.length) fail(400, 'The file is empty.');
  const sheet = await readSheet(req.body);
  if (sheet.length < 2) fail(400, 'The file needs a header row and at least one candidate.');
  const keys = sheet[0].map(headerKey);
  if (!keys.includes('nik')) fail(400, 'No NIK column found. The first row must contain column names, including "NIK".');

  const errors = [];
  const byNik = new Map(); // last row wins for duplicate NIKs inside the file
  let duplicatesInFile = 0;
  sheet.slice(1).forEach((cells, i) => {
    const rowNo = i + 2;
    const input = {};
    keys.forEach((k, ci) => {
      if (!k) return;
      const v = cells[ci];
      if (v && typeof v === 'object') input[k] = k === 'nik' ? { numeric: true } : v.numeric;
      else input[k] = unwrapText(v);
    });
    if (input.nik && input.nik.numeric) {
      errors.push({ row: rowNo, error: 'NIK is stored as a number in Excel, which drops its last digit. Format the NIK column as Text and re-enter it.' });
      return;
    }
    // Empty cells in the file never erase existing data.
    for (const k of Object.keys(input)) if (k !== 'nik' && input[k] === '') delete input[k];
    try {
      const v = normalize(input, { partial: true });
      if (!v.nik) fail(400, 'NIK is missing.');
      if (byNik.has(v.nik)) duplicatesInFile++;
      byNik.set(v.nik, { ...v, rowNo });
    } catch (e) {
      if (!e.status) throw e;
      errors.push({ row: rowNo, nik: input.nik, error: e.message });
    }
  });

  let added = 0;
  let updated = 0;
  const all = [...byNik.values()];
  await withTx(async (db) => {
    // Writes a batch inside a savepoint. If the database still rejects it (a value we didn't foresee),
    // the batch is retried row by row so only the offending rows are reported and the rest are saved.
    const writeChunk = async (chunk, single) => {
      await db.query('SAVEPOINT chunk');
      try {
        const out = await writeRows(db, chunk);
        await db.query('RELEASE SAVEPOINT chunk');
        added += out.added; updated += out.updated; errors.push(...out.errors); // counted only once saved
      } catch (e) {
        await db.query('ROLLBACK TO SAVEPOINT chunk');
        if (!e.code || e.code === '40P01') throw e; // not a data problem
        if (single) { errors.push({ row: chunk[0].rowNo, nik: chunk[0].nik, error: rowError(e) }); return; }
        for (const c of chunk) await writeChunk([c], true);
      }
    };
    for (let s = 0; s < all.length; s += BATCH) await writeChunk(all.slice(s, s + BATCH), false);
  });
  async function writeRows(db, chunk) {
    const out = { added: 0, updated: 0, errors: [] };
    {
      const existing = new Set((await db.query('SELECT nik FROM candidates WHERE nik = ANY($1)', [chunk.map((c) => c.nik)]))
        .rows.map((x) => x.nik));
      const inserts = [];
      const updates = [];
      for (const c of chunk) {
        if (existing.has(c.nik)) updates.push(c);
        else if (!c.full_name) out.errors.push({ row: c.rowNo, nik: c.nik, error: 'New candidate needs a full name.' });
        else inserts.push(c);
      }
      const arrays = (list) => IMPORT_COLS.map((col) => list.map((c) => (c[col] === undefined ? null : c[col])));
      const unnest = IMPORT_COLS.map((col, i) => `$${i + 1}::${COL_TYPES[col] || 'text'}[]`).join(',');
      const n = IMPORT_COLS.length;
      if (inserts.length) {
        const r1 = await db.query(
          `INSERT INTO candidates (${IMPORT_COLS.join(',')}, created_by, updated_by)
           SELECT *, $${n + 1}::int, $${n + 1}::int FROM unnest(${unnest}) ON CONFLICT (nik) DO NOTHING`,
          [...arrays(inserts), req.user.id]);
        out.added += r1.rowCount;
      }
      if (updates.length) {
        const sets = IMPORT_COLS.filter((c) => c !== 'nik').map((c) => `${c} = COALESCE(v.${c}, c.${c})`).join(', ');
        const r2 = await db.query(
          `UPDATE candidates c SET ${sets}, updated_by = $${n + 1}, updated_at = now()
           FROM unnest(${unnest}) AS v(${IMPORT_COLS.join(',')}) WHERE c.nik = v.nik`,
          [...arrays(updates), req.user.id]);
        out.updated += r2.rowCount;
      }
    }
    return out;
  }
  errors.sort((a, b) => a.row - b.row);
  res.locals.logExtra = { event: 'import', rows: sheet.length - 1, added, updated, failed: errors.length };
  res.json({ rows: sheet.length - 1, added, updated, duplicates_in_file: duplicatesInFile,
    failed: errors.length, errors: errors.slice(0, 200) });
}));

// A short, non-technical message for a row the database refused during import.
function rowError(e) {
  if (e.code === '22003') return 'A number in this row is too large.';
  if (e.code === '22P02' || e.code === '22007' || e.code === '22008') return 'A value in this row has the wrong format.';
  if (e.code === '23514') return 'A value in this row is outside the allowed range.';
  return 'This row could not be saved (' + e.code + ').';
}

// ---------- Single candidate ----------
async function loadCandidate(where, param) {
  const c = (await pool.query(
    `SELECT c.*, to_char(c.birth_date,'YYYY-MM-DD') AS birth_date, cu.name AS created_by_name, uu.name AS updated_by_name
     FROM candidates c LEFT JOIN users cu ON cu.id=c.created_by LEFT JOIN users uu ON uu.id=c.updated_by
     WHERE ${where}`, [param])).rows[0];
  if (!c) return null;
  c.applications = (await pool.query(
    `SELECT a.id, a.stage, a.created_at, a.stage_changed_at, j.id AS job_id, j.title AS job_title, j.category,
            j.status AS job_status, d.name AS division_name, u.name AS created_by_name,
            (SELECT h.from_stage FROM stage_history h WHERE h.application_id=a.id AND a.stage='rejected'
              ORDER BY h.changed_at DESC, h.id DESC LIMIT 1) AS left_stage
     FROM applications a JOIN jobs j ON j.id=a.job_id JOIN divisions d ON d.id=j.division_id
     LEFT JOIN users u ON u.id=a.created_by
     WHERE a.candidate_id=$1 ORDER BY a.created_at`, [c.id])).rows;
  c.history = (await pool.query(
    `SELECT h.id, h.from_stage, h.to_stage, h.changed_at, u.name AS changed_by_name, j.title AS job_title
     FROM stage_history h JOIN applications a ON a.id=h.application_id JOIN jobs j ON j.id=a.job_id
     LEFT JOIN users u ON u.id=h.changed_by
     WHERE a.candidate_id=$1 ORDER BY h.changed_at DESC, h.id DESC`, [c.id])).rows;
  c.schedules = (await pool.query(`${PLANNED_SELECT} WHERE a.candidate_id=$1 ORDER BY s.starts_at`, [c.id])).rows;
  c.schedule_log = (await pool.query(`${EVENTS_SELECT} WHERE a.candidate_id=$1 ORDER BY e.changed_at DESC, e.id DESC`, [c.id])).rows;
  return c;
}

r.get('/nik/:nik', wrap(async (req, res) => {
  const p = parseNik(req.params.nik);
  if (!p.ok) fail(400, p.error);
  const row = (await pool.query('SELECT id, full_name FROM candidates WHERE nik=$1', [p.nik])).rows[0];
  row ? res.json(row) : res.status(404).json({ error: 'No candidate with this NIK.' });
}));

r.get('/:id', wrap(async (req, res) => {
  const c = await loadCandidate('c.id=$1', toInt(req.params.id));
  c ? res.json(c) : fail(404, 'Candidate not found.');
}));

r.post('/', editors, wrap(async (req, res) => {
  const v = normalize(req.body);
  const existing = (await pool.query('SELECT id FROM candidates WHERE nik=$1', [v.nik])).rows[0];
  if (existing) fail(409, 'A candidate with this NIK already exists.', { existing_id: existing.id });
  const cols = Object.keys(v);
  const row = (await pool.query(
    `INSERT INTO candidates (${cols.join(',')}, created_by, updated_by)
     VALUES (${cols.map((_, i) => '$' + (i + 1)).join(',')}, $${cols.length + 1}, $${cols.length + 1}) RETURNING id`,
    [...cols.map((c) => v[c]), req.user.id])).rows[0];
  res.status(201).json(await loadCandidate('c.id=$1', row.id));
}));

r.put('/:id', editors, wrap(async (req, res) => {
  const id = toInt(req.params.id);
  const v = normalize(req.body, { partial: true });
  if (v.nik) {
    const other = (await pool.query('SELECT id FROM candidates WHERE nik=$1 AND id<>$2', [v.nik, id])).rows[0];
    if (other) fail(409, 'Another candidate already has this NIK.', { existing_id: other.id });
  }
  const cols = Object.keys(v);
  if (!cols.length) fail(400, 'Nothing to update.');
  const row = (await pool.query(
    `UPDATE candidates SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(',')},
       updated_by=$${cols.length + 1}, updated_at=now() WHERE id=$${cols.length + 2} RETURNING id`,
    [...cols.map((c) => v[c]), req.user.id, id])).rows[0];
  if (!row) fail(404, 'Candidate not found.');
  res.json(await loadCandidate('c.id=$1', id));
}));

r.delete('/:id', requireRole('admin'), wrap(async (req, res) => {
  await pool.query('DELETE FROM candidates WHERE id=$1', [toInt(req.params.id)]);
  res.status(204).end();
}));

module.exports = r;
