// Reads the company's yearly manpower-plan workbook ("MPP <year>") into hiring targets.
// Shared by the server (Node require of ESM) and tests. Takes the first sheet as rows of cell text.
//
// Layout it expects (column offsets are relative to the "NO" header cell, wherever it sits):
//   NO | DIREKTORAT | current headcount | to hire ("MPP SDM <year>") | projected |
//   current by 14 job levels | current total | to hire by the same 14 levels | to hire total | projected
// Section rows name a directorate ("DIREKTORAT ...", "KOMISARIS & DIREKSI", "KOMITE") or an office
// group ("KANTOR PUSAT & KANTOR JATABEK", "KANTOR LUAR KOTA", "KANTOR CABANG BARU"). Numbered rows
// under an office group are positions; numbered rows directly under a directorate are units.

/** The Business TA team's positions; every other position belongs to the Operational TA team. */
export const BUSINESS_POSITIONS = ['Business Manager', 'Team Leader Funding', 'Relationship Manager'];
export const teamFor = (position) =>
  BUSINESS_POSITIONS.some((p) => p.toLowerCase() === String(position).trim().toLowerCase()) ? 'business' : 'operational';

// Job-level column headings, normalised, to the title used when a unit's hires are split by level.
const LEVEL_TITLES = {
  'kom/dir': 'Director', kadiv: 'Division Head', areamanager: 'Area Manager', 'kadept/bm': 'Department Head',
  'kasie/teamleader': 'Team Leader', 'bco/sr.auditor': 'Senior Staff', spv: 'Supervisor', 'spvflying/backup': 'Supervisor (Flying)',
  'auditor/bo/ao/rm/pro': 'Staff', secretary: 'Secretary', fls: 'FLS', callcenter: 'Call Center', cs: 'Customer Service', teller: 'Teller',
};
const LEVELS = 14;

const text = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const norm = (v) => text(v).toLowerCase().replace(/\s+/g, '');
const num = (v) => {
  let s = text(v);
  if (s === '' || s === '-') return 0;
  // Headcounts are whole numbers: "1.040" (Indonesian) and "1,040" (English) both mean 1040.
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};
/** "KANTOR PUSAT & KANTOR JATABEK" -> "Kantor Pusat & Kantor Jatabek" */
export const titleCase = (s) => text(s).toLowerCase().replace(/(^|[\s(&/-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

const isDirectorate = (s) => /^(DIREKTORAT|KOMISARIS|KOMITE)\b/i.test(s);
const isTotal = (s) => /^(SUB\s*TOTAL|TOTAL|G\s*R\s*A\s*N\s*D)/i.test(s);

/**
 * rows: array of rows, each an array of cell values (text or numbers).
 * Returns { year, asOf, title, totals, rows: [...source rows], targets: [...], skipped, warnings }.
 * Throws an Error with a readable message when the sheet doesn't have this layout.
 */
export function parseMppSheet(rows) {
  const grid = rows.map((r) => (Array.isArray(r) ? r : []));
  // Find the header: a row with "NO" followed by "DIREKTORAT".
  let h = -1, c0 = -1;
  for (let i = 0; i < Math.min(grid.length, 60) && h < 0; i++) {
    for (let c = 0; c < grid[i].length - 1; c++) {
      if (norm(grid[i][c]) === 'no' && norm(grid[i][c + 1]).startsWith('direktorat')) { h = i; c0 = c; break; }
    }
  }
  if (h < 0) throw new Error('This doesn\'t look like the MPP workbook: no header row with "NO" and "DIREKTORAT" was found.');

  // The row under the header names the job levels, twice: once for current staff, once for hires.
  const sub = grid[h + 1] || [];
  const levelNames = [];
  for (let k = 0; k < LEVELS; k++) {
    const a = norm(sub[c0 + 5 + k]);
    const b = norm(sub[c0 + 20 + k]);
    if (!a || a !== b) {
      throw new Error('This doesn\'t look like the MPP workbook: the job-level columns (KOM/DIR … Teller) are not where they should be.');
    }
    levelNames.push(LEVEL_TITLES[a] || text(sub[c0 + 5 + k]));
  }

  // Year, as-of date and title from the cells above and in the header.
  let year = null, asOf = '', title = '';
  for (let i = 0; i <= h + 1; i++) {
    for (const cell of grid[i]) {
      const t = text(cell);
      const y = t.match(/^TAHUN\s+(\d{4})$/i);
      if (y) year = Number(y[1]);
      const d = t.match(/^POSISI SDM\s+(.+\d{4})$/i);
      if (d && !asOf) asOf = titleCase(d[1]);
      if (!title && /^MPP\b/i.test(t)) title = t;
    }
  }
  if (!year) {
    const m = text(grid[h][c0 + 3]).match(/(\d{4})/) || title.match(/(\d{4})/);
    if (m) year = Number(m[1]);
  }

  const out = [];
  const warnings = [];
  let directorate = '', group = '', grand = null;
  for (let i = h + 2; i < grid.length; i++) {
    const r = grid[i];
    const label = text(r[c0]);
    const name = text(r[c0 + 1]);
    const numbers = [2, 3, 4].map((k) => text(r[c0 + k]));
    if (!label && !name) continue;
    if (isTotal(label) || isTotal(name)) {
      if (/^G\s*R\s*A\s*N\s*D/i.test(label || name)) grand = { current: num(r[c0 + 2]), add: num(r[c0 + 3]), proj: num(r[c0 + 4]) };
      // A group's subtotal closes the group; a directorate's subtotal closes the directorate.
      if (group) group = ''; else directorate = '';
      continue;
    }
    if (!/^\d+$/.test(label)) {
      if (numbers.every((s) => s === '')) {
        if (isDirectorate(label)) { directorate = titleCase(label); group = ''; }
        else if (/CABANG BARU/i.test(label)) { directorate = ''; group = titleCase(label); }
        else if (label && !/^(dibuat|diketahui|disetujui)/i.test(label)) group = titleCase(label);
      }
      continue;
    }
    if (!name) continue;
    const current = num(r[c0 + 2]), add = num(r[c0 + 3]), proj = num(r[c0 + 4]);
    const addLevels = Array.from({ length: LEVELS }, (_, k) => num(r[c0 + 20 + k]));
    const curLevels = Array.from({ length: LEVELS }, (_, k) => num(r[c0 + 5 + k]));
    const where = [directorate, group, name].filter(Boolean).join(' / ');
    if ([current, add, proj, ...addLevels, ...curLevels].some(Number.isNaN)) {
      warnings.push(`Row ${i + 1} (${where}): a number cell isn't a number, so the row was skipped.`);
      continue;
    }
    const sum = (a) => a.reduce((s, x) => s + x, 0);
    if (current + add !== proj) warnings.push(`Row ${i + 1} (${where}): ${current} now + ${add} to hire ≠ ${proj} projected.`);
    if (sum(addLevels) !== add) warnings.push(`Row ${i + 1} (${where}): hires by job level add up to ${sum(addLevels)}, not ${add}.`);
    if (sum(curLevels) !== current) warnings.push(`Row ${i + 1} (${where}): current staff by job level add up to ${sum(curLevels)}, not ${current}.`);
    out.push({
      row: i + 1, directorate, group, name, current, add, proj,
      levels: Object.fromEntries(levelNames.map((l, k) => [l, addLevels[k]]).filter(([, v]) => v)),
    });
  }
  if (!out.length) throw new Error('No plan rows were found under the header.');

  const totals = out.reduce((t, x) => ({ current: t.current + x.current, add: t.add + x.add, proj: t.proj + x.proj }), { current: 0, add: 0, proj: 0 });
  if (grand && (grand.current !== totals.current || grand.add !== totals.add || grand.proj !== totals.proj)) {
    warnings.push(`The rows add up to ${totals.current} now / ${totals.add} to hire / ${totals.proj} projected, but GRAND TOTAL says ${grand.current} / ${grand.add} / ${grand.proj}.`);
  }

  // Turn rows into targets. Positions keep their name under their office group;
  // a unit's hires are split by job level, e.g. "SKAI Senior Staff" and "SKAI Staff".
  const targets = [];
  const byKey = new Map();
  const put = (division, position, target, from) => {
    const key = (division + '\u0000' + position).toLowerCase();
    const hit = byKey.get(key);
    if (hit) { hit.target += target; hit.from.push(from); return; }
    const t = { division, position, target, team: teamFor(position), from: [from] };
    byKey.set(key, t);
    targets.push(t);
  };
  for (const x of out) {
    if (x.add <= 0) continue;
    const from = `Row ${x.row}: ${[x.directorate, x.group, x.name].filter(Boolean).join(' / ')}`;
    if (x.group) put(x.group, x.name, x.add, from);
    else {
      const parts = Object.entries(x.levels);
      if (!parts.length) put(x.name, `${x.name} Staff`, x.add, from);
      for (const [level, n] of parts) put(x.name, `${x.name} ${level}`, n, `${from} (${level})`);
    }
  }
  return { year, asOf, title, totals, rows: out, targets, skipped: out.filter((x) => x.add <= 0).length, warnings };
}
