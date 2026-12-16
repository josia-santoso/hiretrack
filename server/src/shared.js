// Loads the code in shared/ for the server. Those files are ES modules because the website (Vite) imports
// them. Node 24 can require() ES modules, but Vercel's function runtime can't, so instead of require()
// we read each file and run it as CommonJS. Only top-level `export const|let|function|class` is
// supported; anything else (import, export default, export { … }) stops the server with a clear error.
const fs = require('fs');
const path = require('path');
const Module = require('module');

function load(file) {
  const full = path.join(__dirname, '../../shared', file);
  const names = [];
  const code = fs.readFileSync(full, 'utf8').replace(
    /^export\s+(const|let|async\s+function|function|class)\s+([A-Za-z_$][\w$]*)/gm,
    (_, kind, name) => { names.push(name); return `${kind} ${name}`; },
  );
  if (/^\s*(import\b|export\b)/m.test(code) || /\bimport\s*\(|\bimport\.meta\b/.test(code)) {
    throw new Error(`shared/${file}: only top-level "export const/let/function/class" can be loaded by the server.`);
  }
  const m = new Module(full, module);
  m.filename = full;
  m.paths = Module._nodeModulePaths(path.dirname(full));
  m._compile(`'use strict';${code}\nmodule.exports = { ${names.join(', ')} };`, full);
  return m.exports;
}

module.exports = { hr: load('hr.mjs'), mppSheet: load('mpp-sheet.mjs') };
