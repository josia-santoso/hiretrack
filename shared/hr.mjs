// Shared by the server (Node require of ESM) and the client (Vite import).

export const STAGES = ['applied', 'screening', 'interview', 'offer', 'hired', 'rejected'];
export const FUNNEL_STAGES = ['applied', 'screening', 'interview', 'offer', 'hired'];
export const EDUCATION = ['SD', 'SMP', 'SMA/SMK', 'D1', 'D2', 'D3', 'D4', 'S1', 'S2', 'S3'];
export const SOURCES = ['Job portal', 'LinkedIn', 'Referral', 'Walk-in', 'Campus', 'Social media', 'Agency', 'Email', 'Other'];
export const CATEGORIES = ['business', 'operational'];
export const ROLES = {
  admin: 'Admin',
  ta_business: 'TA – Business',
  ta_operational: 'TA – Operational',
  supervisor: 'Supervisor',
};
// Which TA role manages which job category.
export const CATEGORY_ROLE = { business: 'ta_business', operational: 'ta_operational' };

export const canEditCandidates = (role) => role === 'admin' || role === 'ta_business' || role === 'ta_operational';
// Creating/editing/closing jobs stays with the job's own category team.
export const canManageCategory = (role, category) => role === 'admin' || CATEGORY_ROLE[category] === role;
// Any TA (and Admin) can put candidates into any open job and move them through the stages.
export const canProcessPipeline = (role) => canEditCandidates(role);

// Province codes used in the first two digits of a NIK (Dukcapil issuance codes).
export const PROVINCES = {
  11: 'Aceh', 12: 'Sumatera Utara', 13: 'Sumatera Barat', 14: 'Riau', 15: 'Jambi',
  16: 'Sumatera Selatan', 17: 'Bengkulu', 18: 'Lampung', 19: 'Kepulauan Bangka Belitung',
  21: 'Kepulauan Riau', 31: 'DKI Jakarta', 32: 'Jawa Barat', 33: 'Jawa Tengah',
  34: 'DI Yogyakarta', 35: 'Jawa Timur', 36: 'Banten', 51: 'Bali', 52: 'Nusa Tenggara Barat',
  53: 'Nusa Tenggara Timur', 61: 'Kalimantan Barat', 62: 'Kalimantan Tengah',
  63: 'Kalimantan Selatan', 64: 'Kalimantan Timur', 65: 'Kalimantan Utara',
  71: 'Sulawesi Utara', 72: 'Sulawesi Tengah', 73: 'Sulawesi Selatan', 74: 'Sulawesi Tenggara',
  75: 'Gorontalo', 76: 'Sulawesi Barat', 81: 'Maluku', 82: 'Maluku Utara',
  91: 'Papua Barat', 92: 'Papua (new province)', 93: 'Papua (new province)', 94: 'Papua',
  95: 'Papua (new province)', 96: 'Papua (new province)',
};

const pad = (n) => String(n).padStart(2, '0');

// Why a planned date was cancelled (one click). "other" needs a short note.
export const CANCEL_REASONS = [
  ['candidate_asked', 'Candidate asked to cancel'],
  ['candidate_unreachable', "Couldn't reach the candidate"],
  ['interviewer_unavailable', 'Interviewer unavailable'],
  ['position_on_hold', 'Position on hold or filled'],
  ['planned_by_mistake', 'Planned by mistake'],
  ['other', 'Other'],
];
export const cancelReasonLabel = (code) => (CANCEL_REASONS.find(([c]) => c === code) || [, code])[1];

// Monthly expected salary limits used for validation and the "suspicious salaries" review list.
export const SALARY_MAX = 10_000_000_000;      // anything above is certainly a typo
export const SALARY_REVIEW_HIGH = 100_000_000; // >= Rp 100 juta/month: worth a human check
export const SALARY_REVIEW_LOW = 100_000;      // <  Rp 100 ribu/month: worth a human check

/**
 * Reads a rupiah amount written the Indonesian or the English way.
 * "Rp 5.000.000,00" -> 5000000 · "7,5 juta" -> 7500000 · "5jt" -> 5000000 · "750 ribu" -> 750000
 * "5,000,000.00" -> 5000000 · "5000000" -> 5000000. Returns null for empty input, NaN if unreadable.
 */
export function parseIDR(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw) : NaN;
  let s = String(raw).toLowerCase().replace(/\s+/g, ' ').trim();
  if (!s) return null;
  s = s.replace(/\b(rp|idr)\.?/g, '').replace(/(\/\s*|per\s*)(bulan|bln|month|mo)\b/g, '').replace(/[.,]-$/, '').trim();
  let mult = 1;
  const unit = s.match(/(juta|jt|million|mio|ribu|rb|k)\.?\s*$/);
  if (unit) {
    mult = /^(ribu|rb|k)$/.test(unit[1]) ? 1e3 : 1e6;
    s = s.slice(0, unit.index).trim();
  }
  s = s.replace(/\s/g, '');
  if (!/^\d[\d.,]*$/.test(s)) return NaN;
  const dots = (s.match(/\./g) || []).length;
  const commas = (s.match(/,/g) || []).length;
  let num;
  if (dots && commas) {
    // Both used: whichever comes last is the decimal separator.
    const dec = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
    num = s.split(dec === ',' ? '.' : ',').join('').replace(dec, '.');
  } else if (dots + commas === 0) {
    num = s;
  } else {
    const sep = dots ? '.' : ',';
    const parts = s.split(sep);
    // "5.000.000" (several) or "5.000" (exactly 3 digits after) are thousands; "7,5" / "7.25" are decimals.
    const thousands = parts.length > 2 || parts[1].length === 3;
    num = thousands ? parts.join('') : parts.join('.');
  }
  const n = Number(num);
  return Number.isFinite(n) ? Math.round(n * mult) : NaN;
}

/** Age in whole years on `today` for a 'YYYY-MM-DD' birth date. */
export function ageFrom(birthDate, today = new Date()) {
  if (!birthDate) return null;
  const [y, m, d] = String(birthDate).slice(0, 10).split('-').map(Number);
  let age = today.getFullYear() - y;
  if (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) age--;
  return age;
}

/**
 * Validates a NIK and decodes it.
 * Returns { ok: true, nik, birth_date, gender, province_code, province, age } or { ok: false, error }.
 */
export function parseNik(raw, today = new Date()) {
  const nik = String(raw ?? '').trim().replace(/[\s.\-]/g, '');
  if (!/^\d{16}$/.test(nik)) return { ok: false, error: 'NIK must be exactly 16 digits.' };
  const province_code = nik.slice(0, 2);
  if (!PROVINCES[province_code]) return { ok: false, error: `NIK starts with ${province_code}, which is not a valid province code.` };
  if (nik.slice(2, 4) === '00' || nik.slice(4, 6) === '00')
    return { ok: false, error: 'NIK has an invalid regency or district code (00).' };
  let day = +nik.slice(6, 8);
  const month = +nik.slice(8, 10);
  const yy = +nik.slice(10, 12);
  const gender = day > 40 ? 'F' : 'M';
  if (day > 40) day -= 40;
  const year = yy <= today.getFullYear() % 100 ? 2000 + yy : 1900 + yy;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (month < 1 || month > 12 || day < 1 || dt.getUTCDate() !== day || dt.getUTCMonth() !== month - 1)
    return { ok: false, error: 'NIK contains an invalid date of birth (digits 7–12).' };
  const birth_date = `${year}-${pad(month)}-${pad(day)}`;
  if (dt > today) return { ok: false, error: 'NIK date of birth is in the future.' };
  if (nik.slice(12) === '0000') return { ok: false, error: 'NIK has an invalid serial number (0000).' };
  return {
    ok: true, nik, birth_date, gender, province_code,
    province: PROVINCES[province_code], age: ageFrom(birth_date, today),
  };
}

/** Maps free-text education ("Sarjana", "s1", "SMK") to one of EDUCATION, or null. */
export function normalizeEducation(v) {
  const s = String(v ?? '').toLowerCase().trim();
  if (!s) return null;
  const exact = EDUCATION.find((e) => e.toLowerCase() === s);
  if (exact) return exact;
  return matchEducation(s);
}

const EDU_PATTERNS = [
  ['S3', /\b(s3|doktor|doctor of|doctoral|ph\.?d)\b/],
  ['S2', /\b(s2|magister|master of|master'?s degree|mba|m\.sc|msc|m\.m)\b/],
  ['S1', /\b(s1|sarjana|bachelor|b\.sc|bsc|s\.kom|s\.e|s\.t)\b/],
  ['D4', /\b(d4|d-iv|diploma iv|diploma 4|sarjana terapan)\b/],
  ['D3', /\b(d3|d-iii|diploma iii|diploma 3|ahli madya)\b/],
  ['D2', /\b(d2|d-ii|diploma ii|diploma 2)\b/],
  ['D1', /\b(d1|d-i|diploma i|diploma 1)\b/],
  ['SMA/SMK', /\b(sma|smk|slta|stm|high school|senior high|vocational high)\b/],
  ['SMP', /\b(smp|sltp|junior high)\b/],
  ['SD', /\b(sd|elementary school|primary school)\b/],
];
// Highest level mentioned in the text (patterns are ordered highest first).
function matchEducation(s) {
  // "sarjana terapan" is D4, not S1.
  const t = s.replace(/sarjana terapan/g, 'd4');
  for (const [level, re] of EDU_PATTERNS) if (re.test(t)) return level;
  return null;
}

const toNumber = (s) => Number(String(s).replace(',', '.'));

/** Best-effort extraction of candidate fields from pasted CV text. Runs entirely in the browser. */
export function parseCv(text) {
  const t = String(text || '');
  const out = {};
  const rawLines = t.split(/\r?\n/).map((l) => l.trim());
  const lines = rawLines.filter(Boolean);
  const labeled = (re) => {
    for (const l of lines) {
      const m = l.match(re);
      if (m && m[1].trim()) return m[1].trim();
    }
    return null;
  };

  // NIK: prefer a labelled one, else any 16-digit number that decodes correctly.
  const candidates = [];
  const lab = t.match(/(?:NIK|No\.?\s*KTP|KTP)\s*[:.\-]?\s*(\d[\d\s.\-]{14,24}\d)/i);
  if (lab) candidates.push(lab[1].replace(/\D/g, ''));
  for (const m of t.matchAll(/(?<!\d)\d{16}(?!\d)/g)) candidates.push(m[0]);
  const nik = candidates.find((n) => parseNik(n).ok);
  if (nik) out.nik = nik;
  const withoutNik = nik ? t.split(nik).join(' ') : t;

  const email = t.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (email) out.email = email[0].toLowerCase();

  const phone = withoutNik.match(/(?:\+?62|0)[\s\-]?8[\d\s\-]{7,14}\d/);
  if (phone) out.phone = phone[0].replace(/[\s\-]/g, '');

  const name =
    labeled(/^(?:full\s*name|name|nama(?:\s*lengkap)?)\s*[:\-]\s*(.+)$/i) ||
    lines.find((l) => /^[A-Za-z][A-Za-z .,'\-]{2,60}$/.test(l) && l.split(/\s+/).length <= 5 &&
      !/curriculum|resume|\bcv\b|profile|profil|contact|kontak/i.test(l));
  if (name) out.full_name = name.replace(/\s+/g, ' ');

  const city = labeled(/^(?:domisili|current\s*city|city|kota(?:\s*domisili)?)\s*[:\-]\s*(.+)$/i);
  if (city) out.city = city.split(',')[0].trim();

  const edu = matchEducation(t.toLowerCase());
  if (edu) out.education = edu;

  const exp =
    t.match(/(\d{1,2}(?:[.,]\d)?)\s*\+?\s*(?:years?|yrs?|tahun)\s*(?:of\s*)?(?:experience|pengalaman|work)/i) ||
    t.match(/(?:experience|pengalaman)[^\d\n]{0,30}(\d{1,2}(?:[.,]\d)?)\s*\+?\s*(?:years?|yrs?|tahun)/i);
  if (exp) out.experience_years = toNumber(exp[1]);

  // Skills: the text after a "Skills" heading, up to the next blank line or heading.
  const si = rawLines.findIndex((l) => /^(skills?|keahlian|keterampilan|kemampuan)\b/i.test(l));
  if (si >= 0) {
    const parts = [rawLines[si].replace(/^(skills?|keahlian|keterampilan|kemampuan)\b\s*[:\-]?\s*/i, '')];
    for (let i = si + 1; i < rawLines.length; i++) {
      const l = rawLines[i];
      if (!l || /:$/.test(l) || (/^[A-Z\s]{4,}$/.test(l) && l.length < 30)) break;
      parts.push(l);
    }
    const items = [...new Set(parts.join(',').split(/[,;•·|\n]|\s-\s/)
      .map((s) => s.replace(/^[\-*•\s]+/, '').trim()).filter(Boolean))].slice(0, 30);
    if (items.length) out.skills = items.join(', ');
  }

  const sal = t.match(/(?:expected\s*salary|salary\s*expectation|ekspektasi\s*gaji|gaji\s*(?:yang\s*)?diharapkan)[^\d\n]{0,25}(\d[\d.,]*\s*(?:juta|jt|million|mio|ribu|rb)?)/i);
  if (sal) {
    const v = parseIDR(sal[1]);
    if (v > 0 && v <= SALARY_MAX) out.expected_salary = v;
  }
  return out;
}
