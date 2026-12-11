import { useState } from 'react';
import { api } from './api.js';
import { STAGES } from '../../shared/hr.mjs';
import { Meter, semesterOf, periodLabel } from './Mpp.jsx';
import { useApp, useLoad, Select, Tag, label, thisMonth, roleLabel } from './ui.jsx';

const pct = (a, b) => (b ? Math.round((a / b) * 100) : NaN);
const monthName = (m) => new Date(m + '-01T00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

export default function Dashboard() {
  const { divisions, users } = useApp();
  const [month, setMonth] = useState(thisMonth());
  const [division, setDivision] = useState('');
  const [recruiter, setRecruiter] = useState('');
  const { data: d, error, loading } = useLoad(
    () => api('/dashboard', { query: { month, division_id: division, recruiter_id: recruiter } }), [month, division, recruiter]);

  return (
    <section>
      <header className="bar"><h2>Dashboard</h2></header>
      <div className="filter-row panel">
        <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" />
        <Select value={division} onChange={setDivision} options={divisions.map((x) => [x.id, x.name])} empty="All divisions" aria-label="Division" />
        <Select value={recruiter} onChange={setRecruiter} options={users.filter((u) => u.role.startsWith('ta_')).map((u) => [u.id, u.name])} empty="All recruiters" aria-label="Recruiter" />
        {loading && <span className="muted small">Updating…</span>}
      </div>
      {error && <p className="error">{error}</p>}
      {d && <Body d={d} />}
      {d && <Sources month={month} division={division} recruiter={recruiter} />}
    </section>
  );
}

const RANGES = [['month', 'Month'], ['year', 'Year'], ['all', 'Lifetime']];

function Sources({ month, division, recruiter }) {
  const [range, setRange] = useState('month');
  const { data, error, loading } = useLoad(
    () => api('/dashboard/sources', { query: { range, month, division_id: division, recruiter_id: recruiter } }),
    [range, month, division, recruiter]);
  const period = range === 'month' ? monthName(month) : range === 'year' ? month.slice(0, 4) : 'All time';
  const t = data?.totals;

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Sources · {period}</h3>
        <span className="seg" role="group" aria-label="Date range">
          {RANGES.map(([v, text]) => (
            <button key={v} type="button" aria-pressed={range === v} onClick={() => setRange(v)}>{text}</button>
          ))}
        </span>
      </div>
      {error && <p className="error">{error}</p>}
      {data && (data.sources.length === 0 ? <p className="muted">No candidates or hires in this period.</p> : (
        <div className="scroll flat">
          <table className="cards" style={{ opacity: loading ? 0.6 : 1 }}>
            <thead>
              <tr><th>Source</th><th className="num">New candidates</th><th>Share</th><th className="num">Added to pipeline</th>
                <th className="num">Reached interview</th><th className="num">Hired</th><th>Share of hires</th></tr>
            </thead>
            <tbody>
              {data.sources.map((x) => (
                <tr key={x.source ?? '—'}>
                  <td data-label="Source"><strong>{x.source ?? <span className="muted">Not recorded</span>}</strong></td>
                  <td data-label="New candidates" className="num">{x.candidates}</td>
                  <td data-label="Share"><Meter value={pct(x.candidates, t.candidates)} /></td>
                  <td data-label="Added to pipeline" className="num">{x.pipeline}</td>
                  <td data-label="Reached interview" className="num">{x.interviewed}</td>
                  <td data-label="Hired" className="num">{x.hired}</td>
                  <td data-label="Share of hires">{t.hired ? <Meter value={pct(x.hired, t.hired)} /> : '—'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><th>Total</th><th className="num">{t.candidates}</th><th /><th className="num">{t.pipeline}</th>
                <th className="num">{t.interviewed}</th><th className="num">{t.hired}</th><th /></tr>
            </tfoot>
          </table>
        </div>
      ))}
      <p className="muted small">
        "New candidates" are candidates added in the period. "Added to pipeline" and "Hired" count pipeline entries
        created and hires made in the period. "Reached interview" counts those pipeline entries that got to Interview or further.
        The division filter applies to pipelines and hires only, as candidates aren't tied to a division.
      </p>
    </div>
  );
}

function Body({ d }) {
  const s = d.summary;
  const maxReached = Math.max(1, ...d.funnel.map((f) => f.reached));
  const maxCurrent = Math.max(1, ...d.funnel.map((f) => f.current), d.current_rejected);
  const totalTarget = d.divisions.reduce((n, x) => n + x.month_target, 0);
  const totalTargetHired = d.divisions.reduce((n, x) => n + x.month_target_hired, 0);

  return (
    <>
      <div className="tiles">
        <Tile label="New candidates" value={s.new_candidates} />
        <Tile label="Hires" value={s.hires} />
        <Tile label="Rejections" value={s.rejections} />
        <Tile label="Avg. time to hire" value={s.avg_days_to_hire == null ? '—' : s.avg_days_to_hire} unit={s.avg_days_to_hire == null ? '' : 'days'}
          note={s.min_days_to_hire != null && s.hires > 1 ? `${s.min_days_to_hire}–${s.max_days_to_hire} days` : 'Applied → Hired'} />
        <Tile label="Open positions" value={s.open_positions} note="Headcount still to fill in open jobs" />
        <Tile label="Monthly MPP fill" value={totalTarget ? pct(totalTargetHired, totalTarget) + '%' : '—'}
          note={totalTarget ? `${totalTargetHired} of ${totalTarget} planned` : 'No monthly targets'} />
      </div>

      <div className="panel">
        <h3>Divisions · {monthName(d.month)}</h3>
        {d.divisions.length === 0 ? <p className="muted">No divisions yet.</p> : (
          <div className="scroll flat">
            <table className="cards">
              <thead><tr><th>Division</th><th>Month target</th><th>Hired vs target</th><th>Gap</th><th>Fill rate</th><th title={periodLabel('semester', semesterOf(d.month))}>Semester {semesterOf(d.month).slice(-2)}</th><th>Year {d.month.slice(0, 4)}</th><th>All hires this month</th><th>Open jobs</th><th>Open positions</th></tr></thead>
              <tbody>
                {d.divisions.map((x) => {
                  const gap = x.month_target - x.month_target_hired;
                  return (
                    <tr key={x.id}>
                      <td data-label="Division"><strong>{x.name}</strong></td>
                      <td data-label="Month target">{x.month_target || '—'}</td>
                      <td data-label="Hired vs target">{x.month_target ? x.month_target_hired : '—'}</td>
                      <td data-label="Gap" className={gap > 0 ? 'gap' : 'ok'}>{x.month_target ? (gap > 0 ? gap : 'Met') : '—'}</td>
                      <td data-label="Fill rate">{x.month_target ? <Meter value={pct(x.month_target_hired, x.month_target)} /> : '—'}</td>
                      <td data-label={'Semester ' + semesterOf(d.month).slice(-2)}>{x.semester_target ? `${x.semester_target_hired} / ${x.semester_target} hired` : '—'}</td>
                      <td data-label={'Year ' + d.month.slice(0, 4)}>{x.year_target ? `${x.year_target_hired} / ${x.year_target} hired` : '—'}</td>
                      <td data-label="All hires">{x.hired_month}</td>
                      <td data-label="Open jobs">{x.open_jobs}</td>
                      <td data-label="Open positions">{x.open_positions}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">"Hired vs target" counts hires in jobs whose title matches a planned position. "All hires" counts every hire in the division.</p>
      </div>

      <div className="cols">
        <div className="panel">
          <h3>Funnel</h3>
          <p className="muted small">Candidates added to a pipeline in {monthName(d.month)}, by the furthest stage they reached.</p>
          <div className="funnel" role="table" aria-label="Funnel">
            {d.funnel.map((f) => (
              <div key={f.stage} className="frow" role="row" title={`${label(f.stage)}: ${f.reached} reached${f.conversion != null ? `, ${f.conversion}% from previous stage` : ''}`}>
                <span className="fname" role="cell">{label(f.stage)}</span>
                <span className="fbar" role="cell"><span style={{ width: (f.reached / maxReached) * 100 + '%' }} /></span>
                <span className="fval" role="cell">{f.reached}</span>
                <span className="fconv muted small" role="cell">{f.conversion == null ? '' : f.conversion + '%'}</span>
              </div>
            ))}
          </div>
          <p className="muted small">{d.funnel_rejected} of these were rejected along the way. Percentages are conversion from the previous stage.</p>
        </div>

        <div className="panel">
          <h3>In open jobs now</h3>
          <p className="muted small">Where candidates currently sit, across all open jobs.</p>
          <div className="funnel">
            {[...d.funnel.map((f) => [f.stage, f.current]), ['rejected', d.current_rejected]].map(([stage, n]) => (
              <div key={stage} className="frow" title={`${label(stage)}: ${n}`}>
                <span className="fname">{label(stage)}</span>
                <span className="fbar"><span style={{ width: (n / maxCurrent) * 100 + '%' }} /></span>
                <span className="fval">{n}</span>
                <span />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="panel">
        <h3>Recruiters · {monthName(d.month)}</h3>
        {d.recruiters.length === 0 ? <p className="muted">No recruiters.</p> : (
          <div className="scroll flat">
            <table className="cards">
              <thead>
                <tr><th>Recruiter</th><th>New candidates</th>{STAGES.map((st) => <th key={st}>{st === 'applied' ? 'Added to pipeline' : 'Moved to ' + label(st)}</th>)}</tr>
              </thead>
              <tbody>
                {d.recruiters.map((u) => (
                  <tr key={u.id}>
                    <td data-label="Recruiter"><strong>{u.name}</strong> <span className="muted small">{roleLabel(u.role)}</span></td>
                    <td data-label="New candidates">{u.new_candidates}</td>
                    {STAGES.map((st) => (
                      <td key={st} data-label={st === 'applied' ? 'Added to pipeline' : 'To ' + label(st)}>
                        {st === 'hired' || st === 'rejected' ? (u.moves[st] ? <Tag v={st}>{u.moves[st]}</Tag> : 0) : u.moves[st] || 0}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">Stage moves are counted for the person who made the change.</p>
      </div>
    </>
  );
}

function Tile({ label: text, value, unit, note }) {
  return (
    <div className="tile">
      <div className="tlabel">{text}</div>
      <div className="tvalue">{value}{unit && <small> {unit}</small>}</div>
      {note && <div className="muted small">{note}</div>}
    </div>
  );
}
