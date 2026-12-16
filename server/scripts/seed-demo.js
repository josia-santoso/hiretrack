// Builds a separate DEMO database, "hiretrack_demo", full of realistic made-up data:
// manpower plan targets -> jobs -> candidates -> pipelines with stage history and planned dates.
//
//   cd server && npm run seed:demo          (re-running wipes and rebuilds hiretrack_demo only)
//
// It never touches the database in .env: it only borrows its server/credentials and swaps the
// database name to hiretrack_demo. All people, NIKs, phones and emails are invented.
//
// Business TA handles only: Business Manager, Team Leader Funding, Relationship Manager.
// Operational TA handles every other role.
//
// Demo sign-ins on your own computer (local demo database only; not real accounts):
//   admin@demo.local          demo-admin-2026        Admin
//   rani@demo.local           demo-ta-2026           TA – Business
//   dimas@demo.local          demo-ta-2026           TA – Business
//   oki@demo.local            demo-ta-2026           TA – Operational
//   sari@demo.local           demo-ta-2026           TA – Operational
//   hendra@demo.local         demo-supervisor-2026   Supervisor
//
// Seeding a hosted database (e.g. Neon) for a public test site: these passwords are published in this
// file, so you must choose your own. Set both variables, in PowerShell:
//   $env:SEED_DATABASE_URL='<Neon direct connection string>'; $env:DEMO_PASSWORD='<your own, 10+ characters>'
//   npm run seed:demo
// It creates (or rebuilds) a database named hiretrack_demo next to the one in the URL, and every demo
// account gets DEMO_PASSWORD. Point the site's DATABASE_URL at .../hiretrack_demo?sslmode=require.

const path = require('path');
const { spawn, execFileSync } = require('child_process');
const SERVER = path.join(__dirname, '..');
require(path.join(SERVER, 'node_modules/dotenv')).config({ path: path.join(SERVER, '.env') });
const { Pool } = require(path.join(SERVER, 'node_modules/pg'));

const DB = 'hiretrack_demo';
const PORT = Number(process.env.DEMO_SEED_PORT || 4299);
const API = `http://localhost:${PORT}/api`;
const REMOTE = Boolean(process.env.SEED_DATABASE_URL);
const base = REMOTE ? process.env.SEED_DATABASE_URL : process.env.DATABASE_URL;
const demoUrl = new URL(base);
demoUrl.pathname = '/' + DB;
// Locally, create/drop the demo database from "postgres"; on a hosted service, from the database in the URL.
const adminUrl = new URL(base);
if (!REMOTE) adminUrl.pathname = '/postgres';
if (new URL(base).pathname === '/' + DB) throw new Error('Give the URL of another database on the server (e.g. neondb); the script creates hiretrack_demo next to it.');
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || '';
if (REMOTE && DEMO_PASSWORD.length < 10) {
  throw new Error('Seeding a hosted database: set DEMO_PASSWORD to a password of your own (10+ characters). The defaults in this file are public.');
}
const pw = (localDefault) => (REMOTE ? DEMO_PASSWORD : localDefault);

// ---------- Deterministic randomness (same data every run) ----------
let seed = 20261212;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const weighted = (pairs) => { let r = rnd() * pairs.reduce((n, [, w]) => n + w, 0); for (const [v, w] of pairs) if ((r -= w) < 0) return v; return pairs[0][0]; };
const pad = (n) => String(n).padStart(2, '0');
const DAY = 86400000;
const NOW = Date.now();

// ---------- The organisation ----------
// [division, category, [position, yearTarget, salary range (juta), education pool, skills]]
const ORG = [
  ['Business Development', 'business', [
    ['Business Manager', 6, [18, 35], ['S1', 'S1', 'S2'], 'Business planning, Team leadership, Sales strategy, Negotiation'],
  ]],
  ['Funding', 'business', [
    ['Team Leader Funding', 10, [12, 20], ['S1', 'S1', 'D3'], 'Third-party funds, Team coaching, Deposit products, Target setting'],
  ]],
  ['Relationship Banking', 'business', [
    ['Relationship Manager', 24, [10, 22], ['S1', 'S1', 'S1', 'S2'], 'Portfolio management, Cross-selling, SME lending, Client relations'],
  ]],
  ['Branch Operations', 'operational', [
    ['Teller', 30, [4.5, 6.5], ['SMA/SMK', 'D3', 'S1'], 'Cash handling, Customer service, Accuracy'],
    ['Customer Service', 24, [5, 7], ['D3', 'S1', 'S1'], 'Account opening, Complaint handling, Product knowledge'],
    ['Operations Officer', 8, [7, 10], ['S1'], 'Back office, Compliance checks, Reconciliation'],
  ]],
  ['Credit & Collection', 'operational', [
    ['Credit Analyst', 10, [8, 13], ['S1', 'S1', 'S2'], 'Financial analysis, Credit scoring, Excel'],
    ['Collection Officer', 18, [5, 8], ['SMA/SMK', 'D3', 'S1'], 'Field collection, Negotiation, Riding license (SIM C)'],
  ]],
  ['Information Technology', 'operational', [
    ['IT Support', 6, [6, 9], ['D3', 'S1'], 'Troubleshooting, Networking, Windows'],
    ['Software Developer', 6, [12, 22], ['S1', 'S1', 'S2'], 'JavaScript, SQL, REST APIs'],
  ]],
  ['Finance & Accounting', 'operational', [
    ['Accounting Staff', 6, [6, 9], ['D3', 'S1'], 'Bookkeeping, Tax reporting, Accurate'],
  ]],
  ['Human Capital', 'operational', [
    ['HR Admin', 4, [5, 7], ['D3', 'S1'], 'Payroll admin, BPJS, Filing'],
  ]],
  ['General Affairs', 'operational', [
    ['Driver', 8, [4.5, 6], ['SMA/SMK', 'SMP'], 'SIM A, Jakarta routes, Vehicle care'],
    ['Security Officer', 10, [4.5, 6], ['SMA/SMK'], 'Gada Pratama, Patrol, Access control'],
  ]],
];
const LOCATIONS = [['Jakarta', 31], ['Bandung', 32], ['Surabaya', 35], ['Semarang', 33], ['Medan', 12], ['Makassar', 73], ['Tangerang', 36], ['Denpasar', 51]];
const FIRST_M = ['Agus', 'Budi', 'Dimas', 'Eko', 'Fajar', 'Gilang', 'Hendra', 'Irfan', 'Joko', 'Kevin', 'Lukman', 'Muhammad', 'Nanda', 'Oki', 'Putra', 'Rizky', 'Satria', 'Teguh', 'Wahyu', 'Yoga', 'Arif', 'Bayu', 'Dedi', 'Rudi', 'Andi', 'Bima', 'Hadi', 'Galih'];
const FIRST_F = ['Ayu', 'Dewi', 'Fitri', 'Indah', 'Lestari', 'Maya', 'Nur', 'Putri', 'Rina', 'Sari', 'Siti', 'Tika', 'Wulan', 'Yuni', 'Anisa', 'Citra', 'Dian', 'Intan', 'Kartika', 'Mega', 'Ratna', 'Novi', 'Laras', 'Annisa'];
const LAST = ['Pratama', 'Saputra', 'Wijaya', 'Santoso', 'Hidayat', 'Nugroho', 'Kusuma', 'Siregar', 'Simanjuntak', 'Gunawan', 'Lestari', 'Rahmawati', 'Purnomo', 'Setiawan', 'Halim', 'Wibowo', 'Utami', 'Sihombing', 'Firmansyah', 'Maharani', 'Wulandari', 'Hakim', 'Susanto', 'Tanjung', 'Pangaribuan', 'Syahputra', 'Ramadhan', 'Anggraini'];
const SOURCES = [['Job portal', 30], ['LinkedIn', 18], ['Referral', 16], ['Walk-in', 8], ['Campus', 8], ['Social media', 10], ['Agency', 5], ['Email', 5]];

// ---------- API helper ----------
async function call(method, p, body, token) {
  const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) }, body: body && JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${p} -> ${r.status} ${d.error || ''}`);
  return d;
}

const usedNik = new Set();
function makePerson(category, eduPool) {
  const female = rnd() < (category === 'business' ? 0.45 : 0.4);
  const [city, prov] = pick(LOCATIONS);
  const first = pick(female ? FIRST_F : FIRST_M);
  const name = rnd() < 0.15 ? first : `${first} ${pick(LAST)}`;
  const year = int(1984, 2003);
  const month = int(1, 12);
  const day = int(1, 28);
  let nik;
  do {
    nik = `${prov}${pad(int(1, 20))}${pad(int(1, 30))}${pad(day + (female ? 40 : 0))}${pad(month)}${pad(year % 100)}${String(int(1, 9999)).padStart(4, '0')}`;
  } while (usedNik.has(nik));
  usedNik.add(nik);
  const age = 2026 - year;
  return {
    nik, full_name: name, city,
    phone: `08${pick(['11', '12', '13', '21', '52', '57', '77', '78', '96'])}${String(int(10000000, 99999999))}`,
    email: rnd() < 0.7 ? `${name.toLowerCase().replace(/[^a-z]+/g, '.')}${int(1, 99)}@${pick(['gmail.com', 'yahoo.co.id', 'outlook.com'])}` : '',
    education: pick(eduPool),
    experience_years: Math.max(0, Math.min(age - 19, int(0, category === 'business' ? 14 : 8))),
    source: weighted(SOURCES),
  };
}

// Final stage for an applicant; closed jobs only end in hired/rejected.
function outcome(closed) {
  if (closed) return weighted([['rejected', 80], ['hired', 20]]);
  return weighted([['applied', 22], ['screening', 18], ['interview', 14], ['offer', 6], ['hired', 8], ['rejected', 32]]);
}
const PATH = ['applied', 'screening', 'interview', 'offer', 'hired'];

(async () => {
  // 1. Fresh database + schema.
  const admin = new Pool({ connectionString: adminUrl.toString() });
  await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${DB}`);
  await admin.end();
  const env = { ...process.env, DATABASE_URL: demoUrl.toString(), PORT: String(PORT) };
  console.log(execFileSync('node', ['src/init.js'], { env, cwd: SERVER }).toString().trim());
  const srv = spawn('node', ['src/index.js'], { env, cwd: SERVER, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => srv.stdout.once('data', r));
  const db = new Pool({ connectionString: demoUrl.toString() });

  try {
    // 2. People.
    const A = (await call('POST', '/auth/register', { name: 'Ayu Admin', email: 'admin@demo.local', password: pw('demo-admin-2026') })).token;
    const staff = [['Rani Kusuma', 'rani', 'ta_business'], ['Dimas Pratama', 'dimas', 'ta_business'], ['Oki Setiawan', 'oki', 'ta_operational'],
      ['Sari Wulandari', 'sari', 'ta_operational'], ['Hendra Gunawan', 'hendra', 'supervisor']];
    const tokens = { business: [], operational: [] };
    for (const [name, login, role] of staff) {
      const password = pw(role === 'supervisor' ? 'demo-supervisor-2026' : 'demo-ta-2026');
      await call('POST', '/users', { name, email: login + '@demo.local', password, role }, A);
      const t = (await call('POST', '/auth/login', { email: login + '@demo.local', password })).token;
      if (role === 'ta_business') tokens.business.push(t);
      if (role === 'ta_operational') tokens.operational.push(t);
    }

    // 3. Divisions + manpower plan for 2026: year, S1/S2, and the last three months.
    const counts = { divisions: 0, targets: 0, jobs: 0, candidates: 0, applications: 0, planned: 0 };
    const backdate = []; // [applicationId, candidateId, dates[]]
    for (const [divName, category, positions] of ORG) {
      const div = await call('POST', '/divisions', { name: divName }, A);
      counts.divisions++;
      for (const [position, yearTarget, salary, eduPool, skills] of positions) {
        const s1 = Math.round(yearTarget * 0.45);
        const plan = [['year', '2026', yearTarget], ['semester', '2026-S1', s1], ['semester', '2026-S2', yearTarget - s1]];
        for (const m of ['2026-10', '2026-11', '2026-12']) plan.push(['month', m, Math.max(1, Math.round(yearTarget / 12))]);
        for (const [period_type, period, target] of plan) {
          await call('POST', '/mpp', { division_id: div.id, period_type, period, position, target }, A);
          counts.targets++;
        }

        // 4. Jobs: an earlier, closed round and a current, open round (bigger roles get two locations).
        const rounds = [{ closed: true, startDaysAgo: int(150, 230), headcount: Math.max(1, Math.round(yearTarget * 0.35)) },
          { closed: false, startDaysAgo: int(25, 100), headcount: Math.max(1, Math.round(yearTarget * 0.25)) }];
        if (yearTarget >= 18) rounds.push({ closed: false, startDaysAgo: int(5, 30), headcount: Math.max(1, Math.round(yearTarget * 0.15)) });
        for (const round of rounds) {
          const T = pick(tokens[category]);
          const [location] = pick(LOCATIONS);
          const start = NOW - round.startDaysAgo * DAY;
          const closing = new Date(start + int(30, 60) * DAY);
          const job = await call('POST', '/jobs', {
            title: position, division_id: div.id, category, location, min_education: eduPool[0], headcount: round.headcount,
            status: 'open', closing_date: round.closed ? '' : `${closing.getFullYear()}-${pad(closing.getMonth() + 1)}-${pad(closing.getDate())}`,
          }, T);
          counts.jobs++;
          await db.query('UPDATE jobs SET created_at=$2 WHERE id=$1', [job.id, new Date(start - 2 * DAY)]);

          // 5. Candidates riding this job's line.
          const applicants = round.headcount * int(4, 7) + int(2, 6);
          let hired = 0;
          for (let i = 0; i < applicants; i++) {
            const person = makePerson(category, eduPool);
            const [lo, hi] = salary;
            const cand = await call('POST', '/candidates', {
              ...person, skills: skills, expected_salary: Math.round((lo + rnd() * (hi - lo)) * 10) * 100000,
              notes: rnd() < 0.2 ? pick(['Can start in two weeks.', 'Currently employed; one month notice.', 'Open to relocation.', 'Prefers the Jakarta office.']) : '',
            }, T);
            counts.candidates++;
            const app = await call('POST', '/applications', { candidate_id: cand.id, job_id: job.id }, T);
            counts.applications++;

            let end = outcome(round.closed);
            if (end === 'hired' && hired >= round.headcount) end = 'rejected';
            if (end === 'hired') hired++;
            const steps = end === 'rejected' ? PATH.slice(1, int(1, 4)).concat('rejected') : PATH.slice(1, PATH.indexOf(end) + 1);
            for (const stage of steps) await call('PUT', '/applications/' + app.id, { stage }, pick(tokens[category].concat(T)));

            // Timeline: applied a few days into the round, each move 2–9 days later, never in the future.
            const window = round.closed ? 70 : round.startDaysAgo;
            let t = start + int(0, Math.max(1, Math.floor(window * 0.6))) * DAY + int(8, 16) * 3600000;
            const dates = [t];
            for (let k = 0; k < steps.length; k++) { t += int(2, 9) * DAY + int(0, 6) * 3600000; dates.push(t); }
            const overshoot = dates[dates.length - 1] - (NOW - 3600000);
            if (overshoot > 0) for (let k = 0; k < dates.length; k++) dates[k] -= overshoot;
            backdate.push([app.id, cand.id, dates]);

            // A planned date for many active riders past Applied.
            if (!round.closed && ['screening', 'interview', 'offer'].includes(end) && rnd() < 0.65) {
              const d = new Date(NOW + int(0, 13) * DAY);
              if (d.getDay() === 0) d.setDate(d.getDate() + 1);
              if (d.getDay() === 6) d.setDate(d.getDate() + 2);
              const when = (dd, h) => `${dd.getFullYear()}-${pad(dd.getMonth() + 1)}-${pad(dd.getDate())}T${pad(h)}:${pick(['00', '30'])}`;
              const s = await call('POST', '/schedule', { application_id: app.id, stage: end, starts_at: when(d, int(9, 16)),
                location: pick(['Room 1', 'Room 2', 'Online (Google Meet)', 'Branch office', 'Phone call']) }, T);
              counts.planned++;
              const roll = rnd();
              if (roll < 0.12) {
                const d2 = new Date(d.getTime() + int(1, 4) * DAY);
                if (d2.getDay() === 0) d2.setDate(d2.getDate() + 1);
                if (d2.getDay() === 6) d2.setDate(d2.getDate() + 2);
                await call('PUT', '/schedule/' + s.id, { stage: end, starts_at: when(d2, int(9, 16)), location: s.location || 'Room 1',
                  reason: pick(['Candidate asked to move it', 'Interviewer on leave', 'Clashes with branch audit']) }, T);
              } else if (roll < 0.18) {
                await call('POST', `/schedule/${s.id}/cancel`, { reason_code: pick(['candidate_asked', 'candidate_unreachable', 'interviewer_unavailable']), reason: '' }, T);
              }
            }
          }
          if (round.closed) {
            const j = await call('GET', '/jobs/' + job.id, null, T);
            await call('PUT', '/jobs/' + job.id, { title: j.title, division_id: j.division_id, category: j.category, location: j.location, min_education: j.min_education,
              headcount: j.headcount, closing_date: new Date(start + 45 * DAY).toISOString().slice(0, 10), status: 'closed' }, T);
          }
        }
      }
    }

    // 6. Spread the stage history back over the year (the API stamps everything "now").
    for (const [appId, candId, dates] of backdate) {
      const { rows } = await db.query('SELECT id FROM stage_history WHERE application_id=$1 ORDER BY id', [appId]);
      for (let k = 0; k < rows.length; k++) await db.query('UPDATE stage_history SET changed_at=$2 WHERE id=$1', [rows[k].id, new Date(dates[k])]);
      const last = new Date(dates[rows.length - 1]);
      await db.query('UPDATE applications SET created_at=$2, stage_changed_at=$3 WHERE id=$1', [appId, new Date(dates[0]), last]);
      const added = new Date(dates[0] - int(1, 48) * 3600000);
      await db.query('UPDATE candidates SET created_at=$2, updated_at=$2 WHERE id=$1', [candId, added]);
    }
    await db.query('UPDATE schedules SET created_at = now() - interval \'1 day\' * (random() * 5)');

    console.log('Demo database ready:', DB);
    console.log(counts);
  } finally {
    srv.kill();
    await db.end();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
