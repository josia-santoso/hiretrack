import { useState } from 'react';
import { api } from './api.js';
import { useApp, useLoad, Select, Field, thisMonth } from './ui.jsx';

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
        {isAdmin && !form && <button className="primary" onClick={() => { setMsg(''); setForm(blank()); }} disabled={!divisions.length}>Add target</button>}
      </header>
      <p className="muted small">
        Hires count toward a target automatically when a candidate reaches <strong>Hired</strong> during the period,
        in a job of the same division whose title matches the position.
      </p>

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
