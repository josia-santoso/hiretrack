// Reads the first sheet of an uploaded .xlsx or CSV file into rows of cell text.
// Used by the candidate import and the manpower plan import.
const ExcelJS = require('exceljs');
const { fail } = require('./http');
const { parseCsv } = require('./csv');

async function readSheet(buf) {
  if (buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b) { // "PK" = .xlsx zip
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.worksheets[0];
    if (!ws) fail(400, 'The Excel file has no sheets.');
    const rows = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const cells = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        // Long numbers lose digits in Excel; flag them so the NIK check can explain why.
        cells[col - 1] = typeof cell.value === 'number' && cell.value >= 1e15 ? { numeric: cell.text } : cell.text;
      });
      rows.push(Array.from(cells, (c) => c ?? ''));
    });
    return rows;
  }
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0xd0cf11e0) fail(400, 'Old .xls files are not supported. Save it as .xlsx or CSV.');
  return parseCsv(decodeText(buf));
}

// CSVs from Excel are UTF-8 when saved as "CSV UTF-8", but older Excel on Windows saves "CSV" in
// Windows-1252, where names like "Zoë" or "José" aren't valid UTF-8. Use UTF-8 when the file is valid
// UTF-8 (or has a BOM); otherwise read it as Windows-1252 so accented letters survive.
function decodeText(buf) {
  if (buf.length >= 2 && ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff)))
    return new TextDecoder(buf[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(buf); // "Unicode text" export
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

module.exports = { readSheet, decodeText };
