// Minimal CSV reader/writer (RFC 4180; comma, semicolon or tab separated).

function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  // The separator is whichever of comma, semicolon or tab appears most in the first row that has any
  // (sheets with a title area start with blank lines).
  const firstLine = text.split(/\r?\n/, 50).find((l) => /[,;\t]/.test(l)) || '';
  const count = (c) => firstLine.split(c).length - 1;
  const sep = [',', ';', '\t'].reduce((best, c) => (count(c) > count(best) ? c : best), ',');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true; // quotes only open a field at its start
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

// Cells starting with these characters would run as formulas in Excel.
const FORMULA = /^[=+\-@\t\r]/;
function csvCell(v, { asText = false } = {}) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  // ="0812..." keeps Excel from turning long digit strings into 3.2E+15 or dropping leading zeros.
  if (asText && s) s = `="${s.replace(/"/g, '')}"`;
  else if (FORMULA.test(s)) s = "'" + s;
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

module.exports = { parseCsv, csvCell };
