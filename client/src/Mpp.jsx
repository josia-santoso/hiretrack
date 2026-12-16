import { useState } from 'react';
import { api, upload } from './api.js';
import { useApp, useLoad, Select, Field, Tag, thisMonth } from './ui.jsx';
import { teamFor } from '../../shared/mpp-sheet.mjs';

// Periods: month "2026-12", semester "2026-S1" (Jan–Jun) / "2026-S2" (Jul–Dec), year "2026".
const PERIOD_TYPES = [['month', 'Month'], ['semester', 'Semester'], ['year', 'Year']];
export const semesterOf = (month) => `${month.slice(0, 4)}-S${+month.slice(5, 7) <= 6 ? 1 : 2}`;
const defaultPeriod = (type) => (type === 'month' ? thisMonth() : type === 'semester' ? semesterOf(thisMonth()) : thisMonth().slice(0, 4));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function periodLabel(type, period) {
  if (type === 'month') return `${MONTHS[+period.slice(5, 7) - 1]} ${period.slice(0, 4)}`;
  if (type === 'semester') return `S${period.slice(-1)} ${period.slice(0, 4)} (${period.endsWith('1') ? 'Jan–Jun' : 'Jul–Dec'})`;
  return `Year ${period}`;
}

export default function Mpp() {
  const { user, divisions, reloadLookups } = useApp();
  const isAdmin = user.role === 'admin';
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [division, setDivision] = useState('');
  const { data, error, reload } = useLoad(() => api('/mpp', { query: { year, division_id: division } }), [year, division]);
  const [form, setForm] = useState(null);
  const [importing, setImporting] = useState(false);
  const [msg, setMsg] = useState('');

  const blank = () => ({ division_id: division || '', period_type: 'month', period: thisMonth(), position: '', target: 1 });
  const save = async (e) => {
    e.preventDefault();
    setMsg('');
    try {
      await api(form.id ? '/mpp/' + form.id : '/mpp', { method: form.id ? 'PUT' : 'POST', body: form });
      setForm(null);
      reload();
    } catch (err) { setMsg(err.message); }
  };
  const remove = async (t) => {
    if (!confirm(`Delete the target for ${t.position} (${periodLabel(t.period_type, t.period)})?`)) return;
    try { await api('/mpp/' + t.id, { method: 'DELETE' }); reload(); } catch (err) { setMsg(err.message); }
  };
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const years = Array.from({ length: 5 }, (_, i) => String(new Date().getFullYear() + 1 - i));
  // Choices for the period picker; keeps the current value even if it's outside the usual range.
  const withCurrent = (opts) => (form && !opts.some(([v]) => v === form.period) ? [[form.period, form.period], ...opts] : opts);
  const semesterOpts = withCurrent(years.flatMap((y) => [[`${y}-S2`, periodLabel('semester', `${y}-S2`)], [`${y}-S1`, periodLabel('semester', `${y}-S1`)]]));
  const yearOpts = withCurrent(years.map((y) => [y, y]));

  const totals = (data || []).reduce((s, t) => ({ target: s.target + t.target, hired: s.hired + t.hired }), { target: 0, hired: 0 });

  return (
    <section>
      <header className="bar">
        <h2>Manpower plan</h2>
        {isAdmin && !form && !importing && (
          <div className="actions tight">
            <button onClick={() => { setMsg(''); setImporting(true); }}>Import plan</button>
            <button className="primary" onClick={() => { setMsg(''); setForm(blank()); }} disabled={!divisions.length}>Add target</button>
          </div>
        )}
      </header>
      <p className="muted small">
        Hires count toward a target automatically when a candidate reaches <strong>Hired</strong> during the period,
        in a job of the same division whose title matches the position.
      </p>

      {importing && (
        <ImportPlan divisions={divisions} onClose={() => setImporting(false)}
          onImported={(y) => { reloadLookups(); if (y) setYear(String(y)); reload(); }} />
      )}

      {form && (
        <form className="panel" onSubmit={save}>
          <h3>{form.id ? 'Edit target' : 'New target'}</h3>
          <div className="grid">
            <Field label="Division *"><Select required value={form.division_id} onChange={(v) => set('division_id', v)} options={divisions.map((d) => [d.id, d.name])} empty="Choose…" /></Field>
            <Field label="Period type">
              <Select value={form.period_type} onChange={(v) => setForm((f) => ({ ...f, period_type: v, period: defaultPeriod(v) }))}
                options={PERIOD_TYPES} />
            </Field>
            <Field label="Period *">
              {form.period_type === 'month' && <input type="month" required value={form.period} onChange={(e) => set('period', e.target.value)} />}
              {form.period_type === 'semester' && <Select required value={form.period} onChange={(v) => set('period', v)} options={semesterOpts} />}
              {form.period_type === 'year' && <Select required value={form.period} onChange={(v) => set('period', v)} options={yearOpts} />}
            </Field>
            <Field label="Position *"><input required value={form.position} onChange={(e) => set('position', e.target.value)} placeholder="e.g. Sales Executive" /></Field>
            <Field label="Hiring target *"><input type="number" min="1" required value={form.target} onChange={(e) => set('target', e.target.value)} /></Field>
          </div>
          {msg && <p className="error">{msg}</p>}
          <div className="actions">
            <button className="primary" type="submit">Save target</button>
            <button type="button" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      )}

      <div className="filter-row panel">
        <Select value={year} onChange={setYear} options={years} aria-label="Year" />
        <Select value={division} onChange={setDivision} options={divisions.map((d) => [d.id, d.name])} empty="All divisions" aria-label="Division" />
        {data && data.length > 0 && <span className="muted">Total: {totals.hired} of {totals.target} hired</span>}
      </div>
      {error && <p className="error">{error}</p>}
      {!form && msg && <p className="error">{msg}</p>}
      {data && (data.length === 0 ? <p className="empty">No targets for {year}{division && ' in this division'}.</p> : (
        <div className="scroll">
          <table className="cards">
            <thead><tr><th>Period</th><th>Division</th><th>Position</th><th>Target</th><th>Hired</th><th>Gap</th><th>Fill rate</th><th>Open jobs</th>{isAdmin && <th />}</tr></thead>
            <tbody>
              {data.map((t) => {
                const gap = t.target - t.hired;
                const rate = Math.round((t.hired / t.target) * 100);
                return (
                  <tr key={t.id}>
                    <td data-label="Period">{periodLabel(t.period_type, t.period)}</td>
                    <td data-label="Division">{t.division_name}</td>
                    <td data-label="Position"><strong>{t.position}</strong></td>
                    <td data-label="Target">{t.target}</td>
                    <td data-label="Hired">{t.hired}</td>
                    <td data-label="Gap" className={gap > 0 ? 'gap' : 'ok'}>{gap > 0 ? `${gap} to go` : gap === 0 ? 'Met' : `+${-gap} over`}</td>
                    <td data-label="Fill rate"><Meter value={rate} /></td>
                    <td data-label="Open jobs">{t.open_jobs || <span className={gap > 0 ? 'gap' : ''}>{gap > 0 ? 'None open' : '0'}</span>}</td>
                    {isAdmin && (
                      <td className="row-actions">
                        <button onClick={() => { setMsg(''); setForm({ ...t }); }}>Edit</button>
                        <button className="danger" onClick={() => remove(t)}>Delete</button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}

      {isAdmin && <Divisions divisions={divisions} onChange={reloadLookups} />}
    </section>
  );
}

export function Meter({ value }) {
  const v = Number.isFinite(value) ? value : 0;
  return (
    <span className={'meter' + (v >= 100 ? ' met' : '')} title={v + '%'}>
      <span className="track"><span className="fill" style={{ width: Math.min(v, 100) + '%' }} /></span>
      <span className="num">{Number.isFinite(value) ? v + '%' : '—'}</span>
    </span>
  );
}

function Divisions({ divisions, onChange }) {
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');
  const run = async (fn) => {
    setMsg('');
    try { await fn(); onChange(); } catch (e) { setMsg(e.message); }
  };
  return (
    <div className="panel" style={{ marginTop: '1.5rem' }}>
      <h3>Divisions</h3>
      <form className="inline-add" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/divisions', { method: 'POST', body: { name } }); setName(''); }); }}>
        <input placeholder="New division name" value={name} onChange={(e) => setName(e.target.value)} required aria-label="New division name" />
        <button className="primary">Add division</button>
      </form>
      {msg && <p className="error">{msg}</p>}
      <ul className="results">
        {divisions.map((d) => (
          <li key={d.id}>
            <span>{d.name} <span className="muted small">{d.job_count} job{d.job_count === 1 ? '' : 's'}</span></span>
            <span className="actions tight">
              <button onClick={() => { const n = prompt('Rename division', d.name); if (n && n !== d.name) run(() => api('/divisions/' + d.id, { method: 'PUT', body: { name: n } })); }}>Rename</button>
              <button className="danger" onClick={() => confirm(`Delete division ${d.name}? Its targets are deleted too.`) && run(() => api('/divisions/' + d.id, { method: 'DELETE' }))}>Delete</button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Import from the yearly MPP workbook: read the file, review and edit the targets,
 * check them against the current plan, then save. Matching targets get the new number.
 */
const teamTag = (team) => <Tag v={team === 'business' ? 'ta_business' : 'ta_operational'}>{team === 'business' ? 'Business' : 'Operational'}</Tag>;

function ImportPlan({ divisions, onClose, onImported }) {
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [sheet, setSheet] = useState(null);
  const [rows, setRows] = useState([]);
  const [period, setPeriod] = useState('');
  const [check, setCheck] = useState(null);
  const [removeMissing, setRemoveMissing] = useState(false);
  const [done, setDone] = useState(null);

  const read = async () => {
    setBusy(true); setMsg(''); setSheet(null); setCheck(null); setDone(null);
    try {
      const p = await upload('/mpp/import/read', file);
      setSheet(p);
      setRows(p.targets.map((t) => ({ ...t, include: true })));
      setPeriod('year:' + (p.year || new Date().getFullYear()));
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  };
  const edit = (i, k, v) => { setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r))); setCheck(null); setDone(null); };
  const chosen = rows.filter((r) => r.include);
  const [period_type, periodValue] = period.split(':');
  const year = sheet?.year || new Date().getFullYear();
  const periodOpts = [['year:' + year, 'Year ' + year], [`semester:${year}-S1`, periodLabel('semester', year + '-S1')], [`semester:${year}-S2`, periodLabel('semester', year + '-S2')]];
  const run = async (dry) => {
    setBusy(true); setMsg('');
    try {
      const r = await api('/mpp/import', { method: 'POST', body: {
        period_type, period: periodValue, dry_run: dry, remove_missing: !dry && removeMissing,
        rows: chosen.map(({ division, position, target }) => ({ division, position, target: Number(target) })),
      } });
      if (dry) setCheck(r); else { setDone(r); setCheck(null); onImported(period_type === 'year' ? periodValue : periodValue.slice(0, 4)); }
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  };
  const status = new Map((check?.rows || []).map((r) => [(r.division + '|' + r.position).toLowerCase(), r]));
  const newDivisions = new Set((check?.divisions_created || []).map((d) => d.toLowerCase()));
  const sum = (list, team) => list.filter((r) => !team || teamFor(r.position) === team).reduce((n, r) => n + (Number(r.target) || 0), 0);
  const c = check?.counts;

  return (
    <div className="panel import-plan">
      <div className="bar"><h3>Import the manpower plan</h3><button className="link" onClick={onClose}>Close</button></div>
      <p className="muted small">
        The yearly MPP workbook as Excel (.xlsx) or CSV. An old <strong>.xls</strong> file needs saving first:
        open it in Excel, then File &gt; Save As &gt; Excel Workbook (.xlsx). Nothing is saved until you press Import.
      </p>
      <div className="inline-add">
        <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          aria-label="Manpower plan file" onChange={(e) => { setFile(e.target.files[0] || null); setSheet(null); setDone(null); }} />
        <button className="primary" disabled={!file || busy} onClick={read}>{busy && !sheet ? 'Reading…' : 'Read file'}</button>
      </div>
      {msg && <p className="error">{msg}</p>}

      {sheet && (
        <>
          <div className="import-summary">
            <div><strong>{sheet.title || 'Manpower plan'}</strong>{sheet.year && <> · {sheet.year}</>}{sheet.asOf && <span className="muted"> · headcount as of {sheet.asOf}</span>}</div>
            <div className="muted">
              {sheet.totals.current.toLocaleString()} now · <strong className="ink">{sheet.totals.add.toLocaleString()} to hire</strong> · {sheet.totals.proj.toLocaleString()} projected.
              {' '}{sheet.skipped} row{sheet.skipped === 1 ? ' has' : 's have'} nobody to hire and {sheet.skipped === 1 ? 'is' : 'are'} left out.
            </div>
          </div>
          {sheet.warnings.length > 0 && (
            <div className="notice"><strong>Check these rows in the file:</strong>
              <ul>{sheet.warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>
          )}
          <div className="filter-row">
            <label className="inline-label">Plan period
              <Select value={period} onChange={(v) => { setPeriod(v); setCheck(null); setDone(null); }} options={periodOpts} aria-label="Plan period" />
            </label>
            <span className="muted small">
              {chosen.length} target{chosen.length === 1 ? '' : 's'} · {sum(chosen)} to hire · {sum(chosen, 'business')} Business · {sum(chosen, 'operational')} Operational
            </span>
          </div>
          <datalist id="import-divisions">{divisions.map((d) => <option key={d.id} value={d.name} />)}</datalist>
          <div className="scroll">
            <table className="cards import-table">
              <thead><tr><th>Import</th><th>Division</th><th>Position (must match the job title)</th><th className="num">To hire</th><th>Team</th><th>From the file</th>{check && <th>Compared with the plan</th>}</tr></thead>
              <tbody>
                {rows.map((r, i) => {
                  const s = r.include && status.get((r.division.trim().replace(/\s+/g, ' ') + '|' + r.position.trim().replace(/\s+/g, ' ')).toLowerCase());
                  return (
                    <tr key={i} className={r.include ? '' : 'excluded'}>
                      <td data-label="Import"><input type="checkbox" checked={r.include} onChange={(e) => edit(i, 'include', e.target.checked)} aria-label={'Import ' + r.position} /></td>
                      <td data-label="Division"><input list="import-divisions" value={r.division} onChange={(e) => edit(i, 'division', e.target.value)} aria-label={'Division for ' + r.position} /></td>
                      <td data-label="Position"><input className="wide-input" value={r.position} onChange={(e) => edit(i, 'position', e.target.value)} aria-label="Position" /></td>
                      <td data-label="To hire" className="num"><input type="number" min="1" className="num-input" value={r.target} onChange={(e) => edit(i, 'target', e.target.value)} aria-label={'Number to hire for ' + r.position} /></td>
                      <td data-label="Team">{teamTag(teamFor(r.position))}</td>
                      <td data-label="From" className="wrap muted small" title={r.from.join('\n')}>{r.from[0]}{r.from.length > 1 && ` and ${r.from.length - 1} more`}</td>
                      {check && (
                        <td data-label="Compared">
                          {!r.include ? <span className="muted">Not imported</span>
                            : !s ? '—'
                            : s.status === 'added' ? <span className="ok">New{newDivisions.has(r.division.trim().toLowerCase()) && ' (new division)'}</span>
                            : s.status === 'updated' ? <span className="late">{s.previous} → {s.target}</span>
                            : <span className="muted">Same</span>}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {check && (
            <div className="import-check">
              <p><strong>{c.added}</strong> new · <strong>{c.updated}</strong> changed · <strong>{c.unchanged}</strong> the same
                {check.divisions_created.length > 0 && <> · {check.divisions_created.length} new division{check.divisions_created.length === 1 ? '' : 's'}: {check.divisions_created.join(', ')}</>}</p>
              {check.not_in_file.length > 0 && (
                <div className="notice">
                  <p>{check.not_in_file.length} target{check.not_in_file.length === 1 ? '' : 's'} already in the plan for this period {check.not_in_file.length === 1 ? 'is' : 'are'} not in the file:</p>
                  <ul>{check.not_in_file.map((m) => <li key={m.id}>{m.position} · {m.division} · {m.target} to hire{m.hired > 0 && `, ${m.hired} hired so far`}</li>)}</ul>
                  <label className="check"><input type="checkbox" checked={removeMissing} onChange={(e) => setRemoveMissing(e.target.checked)} /> Remove them when importing</label>
                </div>
              )}
            </div>
          )}
          {done && (
            <p className="ok">
              Imported: {done.counts.added} added, {done.counts.updated} changed, {done.counts.unchanged} unchanged{done.counts.removed > 0 && `, ${done.counts.removed} removed`}
              {done.divisions_created.length > 0 && `, ${done.divisions_created.length} new division${done.divisions_created.length === 1 ? '' : 's'}`}.
            </p>
          )}
          <div className="actions">
            {!check && !done && <button className="primary" disabled={busy || !chosen.length} onClick={() => run(true)}>{busy ? 'Checking…' : 'Check against the current plan'}</button>}
            {check && <button className="primary" disabled={busy || !chosen.length} onClick={() => run(false)}>{busy ? 'Importing…' : `Import ${chosen.length} target${chosen.length === 1 ? '' : 's'}`}</button>}
            {done ? <button onClick={onClose}>Done</button> : <button onClick={onClose}>Cancel</button>}
          </div>
        </>
      )}
    </div>
  );
}
