import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { CATEGORIES, EDUCATION, STAGES, canManageCategory, canProcessPipeline } from '../../shared/hr.mjs';
import { useApp, useLoad, Tag, Link, Back, Select, Field, Route, Stations, LineCounts, LINE, daysSince, go, label, stageName, fmtDate } from './ui.jsx';
import { ScheduleForm, fmtWhen } from './Schedule.jsx';

const FINISHED = ['hired', 'rejected']; // nothing left to plan for these
const PLANNABLE = ['screening', 'interview', 'offer'];
const WAIT_DAYS = 7; // a rider with no next date for this long is flagged amber
const myCategories = (role) => CATEGORIES.filter((c) => canManageCategory(role, c));
const STATUS_OPTS = [['open', 'Open'], ['closed', 'Closed']];
const catOpts = (cats) => cats.map((c) => [c, stageName(c)]);
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

export default function Jobs() {
  const { user, divisions } = useApp();
  const [f, setF] = useState({ status: 'open', category: '', division_id: '' });
  const { data, error, loading } = useLoad(() => api('/jobs', { query: f }), [JSON.stringify(f)]);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  return (
    <section>
      <header className="bar">
        <h2>Jobs</h2>
        {myCategories(user.role).length > 0 && <button className="primary" onClick={() => go('jobs/new')}>Add job</button>}
      </header>
      <div className="filter-row panel">
        <Select value={f.status} onChange={(v) => set('status', v)} options={STATUS_OPTS} empty="Any status" aria-label="Status" />
        <Select value={f.category} onChange={(v) => set('category', v)} options={catOpts(CATEGORIES)} empty="Any category" aria-label="Category" />
        <Select value={f.division_id} onChange={(v) => set('division_id', v)} options={divisions.map((d) => [d.id, d.name])} empty="Any division" aria-label="Division" />
        {loading && data && <span className="muted small">Updating…</span>}
      </div>
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="muted">Loading…</p>}
      {data && data.length === 0 && <p className="empty">No jobs match these filters.</p>}
      {data && data.length > 0 && (
        <div className="scroll">
          <table className="cards jobs">
            <thead>
              <tr><th>Job</th><th>Line</th><th>Candidates at each station</th><th className="num">Hired / headcount</th><th>Closes</th><th>Status</th></tr>
            </thead>
            <tbody>
              {data.map((j) => {
                const counts = j.stage_counts || {};
                return (
                  <tr key={j.id} className={'clickable' + (j.status === 'closed' ? ' closed' : '')} onClick={() => go('jobs/' + j.id)}>
                    <td data-label="Job" className="title-cell">
                      <span>
                        <Link to={'jobs/' + j.id} onClick={(e) => e.stopPropagation()}>{j.title}</Link>
                        <span className="muted small">{j.division_name}{j.location && ' · ' + j.location}</span>
                      </span>
                    </td>
                    <td data-label="Line"><span className={'line-badge ' + (j.status === 'closed' ? 'closed' : j.category)}>{label(j.category)}</span></td>
                    <td data-label="Stations" className="stations-cell">
                      <LineCounts category={j.status === 'closed' ? 'neutral' : j.category} ariaLabel={'Candidates at each station for ' + j.title}
                        items={LINE.map((s) => ({ key: s, label: label(s), value: counts[s] || 0 }))} />
                    </td>
                    <td data-label="Hired" className="num fill">{counts.hired || 0} / {j.headcount}</td>
                    <td data-label="Closes">{fmtDate(j.closing_date)}</td>
                    <td data-label="Status"><Tag v={j.status} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function JobForm({ job, onDone }) {
  const { user, divisions } = useApp();
  const cats = myCategories(user.role);
  const [f, setF] = useState(() => ({
    title: '', division_id: '', category: cats[0] || 'business', location: '', min_education: '',
    headcount: 1, status: 'open', closing_date: '', ...(job || {}),
  }));
  const [error, setError] = useState('');
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  // Suggest titles from the division's man power plan so hires count toward its targets.
  const positions = useLoad(() => (f.division_id ? api('/mpp', { query: { division_id: f.division_id } }) : Promise.resolve([])), [f.division_id]);
  const titles = [...new Set((positions.data || []).map((t) => t.position))];

  const save = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const r = job ? await api('/jobs/' + job.id, { method: 'PUT', body: f }) : await api('/jobs', { method: 'POST', body: f });
      onDone(r.id);
    } catch (err) { setError(err.message); }
  };

  return (
    <form className="panel" onSubmit={save}>
      <h3>{job ? 'Edit job' : 'New job'}</h3>
      {divisions.length === 0 && <p className="notice">No divisions yet. An admin needs to add them on the Manpower plan page first.</p>}
      <div className="grid">
        <Field label="Division *">
          <Select required value={f.division_id} onChange={(v) => set('division_id', v)} options={divisions.map((d) => [d.id, d.name])} empty="Choose…" />
        </Field>
        <Field label="Job title *" hint={titles.length ? 'Pick a planned position so hires count toward the man power plan' : f.division_id ? 'No man power plan positions for this division yet' : null}>
          <input required list="mpp-positions" value={f.title} onChange={(e) => set('title', e.target.value)} />
          <datalist id="mpp-positions">{titles.map((t) => <option key={t} value={t} />)}</datalist>
        </Field>
        <Field label="Category *">
          <Select value={f.category} onChange={(v) => set('category', v)} options={catOpts(cats)} disabled={cats.length < 2} />
        </Field>
        <Field label="Location"><input value={f.location || ''} onChange={(e) => set('location', e.target.value)} /></Field>
        <Field label="Minimum education"><Select value={f.min_education} onChange={(v) => set('min_education', v)} options={EDUCATION} empty="Any" /></Field>
        <Field label="Headcount *"><input type="number" min="1" required value={f.headcount} onChange={(e) => set('headcount', e.target.value)} /></Field>
        <Field label="Status"><Select value={f.status} onChange={(v) => set('status', v)} options={STATUS_OPTS} /></Field>
        <Field label="Closing date"><input type="date" value={f.closing_date || ''} onChange={(e) => set('closing_date', e.target.value)} /></Field>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button className="primary" type="submit">Save job</button>
        <button type="button" onClick={() => onDone(job?.id)}>Cancel</button>
      </div>
    </form>
  );
}

export function NewJob() {
  return (
    <section>
      <Back to="jobs">Jobs</Back>
      <JobForm onDone={(id) => go(id ? 'jobs/' + id : 'jobs')} />
    </section>
  );
}

const VIEWS = [['active', 'Still riding'], ['needs', 'Needs a date'], ['waiting', `Waiting ${WAIT_DAYS}+ days`], ['done', 'Hired or rejected'], ['all', 'Everyone']];

/** Where a rider is, what's next for them, and whether they've waited too long. */
function riderState(a) {
  const done = FINISHED.includes(a.stage);
  const days = daysSince(a.stage_changed_at);
  const needs = !done && PLANNABLE.includes(a.stage) && !a.next_at;
  const waiting = !done && !a.next_at && days >= WAIT_DAYS;
  return { done, days, needs, waiting };
}

export function JobDetail({ id, edit }) {
  const { user } = useApp();
  const { data: job, error, reload } = useLoad(() => api('/jobs/' + id), [id]);
  const [msg, setMsg] = useState('');
  const [planning, setPlanning] = useState(null);
  // The chosen view is remembered for this browser tab, so it survives opening a candidate and coming back.
  const [view, setViewState] = useState(() => { try { return sessionStorage.getItem('boardView') || 'active'; } catch { return 'active'; } });
  const setView = (v) => { setViewState(v); try { sessionStorage.setItem('boardView', v); } catch {} };
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);

  const riders = useMemo(() => {
    if (!job) return [];
    const order = (a) => (a.stage === 'rejected' ? -2 : a.stage === 'hired' ? -1 : LINE.indexOf(a.stage));
    return job.pipeline.map((a) => ({ ...a, st: riderState(a) }))
      .sort((x, y) => order(y) - order(x) || y.st.days - x.st.days);
  }, [job]);

  if (error) return <p className="error">{error}</p>;
  if (!job) return <p className="muted">Loading…</p>;
  const manage = canManageCategory(user.role, job.category);
  const canProcess = canProcessPipeline(user.role);

  if (edit && manage) {
    return (
      <section>
        <Back to={'jobs/' + job.id}>{job.title}</Back>
        <JobForm job={job} onDone={() => go('jobs/' + job.id)} />
      </section>
    );
  }

  const act = async (fn) => {
    setMsg('');
    try { await fn(); reload(); } catch (e) { setMsg(e.message); }
  };
  // Moving to Screening/Interview/Offer opens the "Plan a date" form (optional: Cancel skips it).
  const move = (a, stage) => act(async () => {
    await api('/applications/' + a.id, { method: 'PUT', body: { stage } });
    setPlanning(PLANNABLE.includes(stage) ? { application_id: a.id, stage, full_name: a.full_name } : null);
  });
  const remove = async () => {
    if (!confirm(`Delete the job "${job.title}"?`)) return;
    try { await api('/jobs/' + job.id, { method: 'DELETE' }); go('jobs'); } catch (e) { setMsg(e.message); }
  };

  const counts = Object.fromEntries(LINE.map((s) => [s, job.pipeline.filter((a) => a.stage === s).length]));
  const tally = {
    active: riders.filter((a) => !a.st.done).length,
    needs: riders.filter((a) => a.st.needs).length,
    waiting: riders.filter((a) => a.st.waiting).length,
    done: riders.filter((a) => a.st.done).length,
    all: riders.length,
  };
  const match = (a) => (view === 'all' || (view === 'active' && !a.st.done) || (view === 'done' && a.st.done) || a.st[view])
    && (!q.trim() || a.full_name.toLowerCase().includes(q.trim().toLowerCase()));
  const shown = riders.filter(match);
  const closed = job.status === 'closed';

  return (
    <section>
      <Back to="jobs">Jobs</Back>
      <div className="sign">
        <span className={'line-badge ' + (closed ? 'closed' : job.category)}>{label(job.category)}</span>
        <div>
          <h2>{job.title} {closed && <Tag v="closed" />}</h2>
          <div className="meta">
            {[job.division_name, job.location, job.min_education && 'Min. ' + job.min_education].filter(Boolean).join(' · ')}
            {job.closing_date && <> · closes {fmtDate(job.closing_date)}</>}
          </div>
        </div>
        <div className="kpi"><b>{counts.hired} / {job.headcount}</b><span>hired of headcount</span></div>
        {(manage || (canProcess && !closed)) && (
          <div className="actions tight">
            {manage && <button onClick={() => go(`jobs/${job.id}/edit`)}>Edit job</button>}
            {manage && <button className="danger" onClick={remove}>Delete</button>}
            {canProcess && !closed && <button className="primary" aria-expanded={adding} onClick={() => setAdding((o) => !o)}>{adding ? 'Done adding' : 'Add candidate'}</button>}
          </div>
        )}
      </div>
      {msg && <p className="error">{msg}</p>}
      {canProcess && !closed && adding && <AddToPipeline job={job} onAdded={reload} />}
      {planning && (
        <ScheduleForm key={planning.id || planning.application_id + planning.stage} initial={planning} who={planning.full_name}
          onCancel={() => setPlanning(null)} onDone={() => { setPlanning(null); reload(); }} />
      )}

      <div className="board-tools">
        <span className="seg" role="group" aria-label="Show">
          {VIEWS.map(([v, t]) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{t}<span className="count">{tally[v]}</span></button>
          ))}
        </span>
        <input type="search" placeholder="Find someone on this job" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find someone on this job" />
      </div>

      {riders.length === 0 ? (
        <p className="empty">No one on this line yet.{canProcess && !closed && ' Use Add candidate to put someone on it.'}</p>
      ) : (
        <div className="scroll">
          <table className="cards riders">
            <thead>
              <tr>
                <th>Candidate</th>
                <th className="st"><Stations counts={counts} /></th>
                <th>Next stop</th>
                {canProcess && <th>Move</th>}
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr><td colSpan={canProcess ? 4 : 3} className="bare muted">No one matches. Try another view.</td></tr>
              )}
              {shown.map((a) => (
                <tr key={a.id} className={a.stage === 'rejected' ? 'off' : ''}>
                  <td data-label="Candidate" className="who-cell">
                    <span>
                      <Link to={'candidates/' + a.candidate_id}>{a.full_name}</Link>
                      <div className="muted small">{[a.city, a.education, a.experience_years != null && Number(a.experience_years) + ' y'].filter(Boolean).join(' · ') || '—'}</div>
                    </span>
                  </td>
                  <td className="route-cell bare">
                    <Route stage={a.stage} left={a.left_stage} category={job.category} late={a.st.waiting} />
                    <Stations className="inline" />
                  </td>
                  <td data-label="Next stop" className="next-cell">
                    <span><NextStop a={a} />
                      {a.changed_by_name && <div className="muted small">Moved by {a.changed_by_name}</div>}
                    </span>
                  </td>
                  {canProcess && (
                    <td data-label="Stage" className="move-cell">
                      <span>
                        <Select value={a.stage} onChange={(v) => move(a, v)} options={STAGES} aria-label={'Stage for ' + a.full_name} />
                        <span className="cell-actions">
                          {a.next_id && (
                            <button type="button" className="link" onClick={() => setPlanning({
                              id: a.next_id, application_id: a.id, stage: a.next_stage, starts_at: a.next_at,
                              location: a.next_location, note: a.next_note, full_name: a.full_name,
                            })}>Reschedule</button>
                          )}
                          {!a.st.done && (
                            <button type="button" className="link" onClick={() => setPlanning({ application_id: a.id, stage: a.stage, full_name: a.full_name })}>Plan date</button>
                          )}
                        </span>
                      </span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function NextStop({ a }) {
  const { days, needs, waiting } = a.st;
  if (a.stage === 'hired') return <span className="ok">Arrived · hired {fmtDate(a.stage_changed_at)}</span>;
  if (a.stage === 'rejected') return <span className="muted">Left the line at {stageName(a.left_stage || 'applied')} · {fmtDate(a.stage_changed_at)}</span>;
  if (a.next_at && LINE.indexOf(a.next_stage) < LINE.indexOf(a.stage)) {
    return <span className="late">{stageName(a.next_stage)} date still planned ({fmtWhen(a.next_at)}) · now at {stageName(a.stage)}</span>;
  }
  if (a.next_at) {
    return (
      <>
        <b>{label(a.next_stage)}</b> · {fmtWhen(a.next_at)}
        {a.next_location && <> · {a.next_location}</>}
        {a.next_reschedules > 0 && <span className="rescheduled"> · rescheduled</span>}
      </>
    );
  }
  const at = `${plural(days, 'day')} at ${stageName(a.stage)}`;
  return <span className={waiting ? 'late' : ''}>{days === 0 ? `Arrived at ${stageName(a.stage)} today` : at}{needs && ' · no date yet'}</span>;
}

function AddToPipeline({ job, onAdded }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [msg, setMsg] = useState('');
  const inJob = new Set(job.pipeline.map((a) => a.candidate_id));

  useEffect(() => {
    if (q.trim().length < 2) { setResults(null); return; }
    const t = setTimeout(() => api('/candidates', { query: { q: q.trim() } }).then((d) => setResults(d.rows)).catch((e) => setMsg(e.message)), 300);
    return () => clearTimeout(t);
  }, [q]);

  const add = async (c) => {
    setMsg('');
    try {
      await api('/applications', { method: 'POST', body: { candidate_id: c.id, job_id: job.id } });
      setMsg(`${c.full_name} added as Applied.`);
      onAdded();
    } catch (e) { setMsg(e.message); }
  };

  return (
    <div className="panel">
      <input type="search" className="search" autoFocus placeholder="Find a candidate by name, NIK, skills or city to add them to this job"
        value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find candidate" />
      {msg && <p className="muted small">{msg}</p>}
      {results && (
        results.length === 0 ? <p className="muted small">No matches. <Link to="candidates/new">Add a new candidate</Link></p> : (
          <ul className="results">
            {results.slice(0, 8).map((c) => (
              <li key={c.id}>
                <span><strong>{c.full_name}</strong> <span className="muted small">{[c.city, c.education].filter(Boolean).join(' · ')}</span></span>
                {inJob.has(c.id) ? <span className="muted small">Already in pipeline</span> : <button onClick={() => add(c)}>Add</button>}
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}
