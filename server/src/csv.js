// Minimal CSV reader/writer (RFC 4180, comma or semicolon separated).

function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const firstLine = text.slice(0, text.indexOf('\n') >>> 0);
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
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
