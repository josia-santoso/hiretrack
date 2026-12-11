import { useEffect, useState } from 'react';
import { api } from './api.js';
import { CATEGORIES, EDUCATION, STAGES, canManageCategory, canProcessPipeline } from '../../shared/hr.mjs';
import { useApp, useLoad, Tag, Link, Select, Field, go, label, fmtDate } from './ui.jsx';
import { ScheduleForm, fmtWhen } from './Schedule.jsx';

const FINISHED = ['hired', 'rejected']; // nothing left to plan for these
const myCategories = (role) => CATEGORIES.filter((c) => canManageCategory(role, c));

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
        <Select value={f.status} onChange={(v) => set('status', v)} options={['open', 'closed']} empty="Any status" aria-label="Status" />
        <Select value={f.category} onChange={(v) => set('category', v)} options={CATEGORIES} empty="Any category" aria-label="Category" />
        <Select value={f.division_id} onChange={(v) => set('division_id', v)} options={divisions.map((d) => [d.id, d.name])} empty="Any division" aria-label="Division" />
      </div>
      {error && <p className="error">{error}</p>}
      {data && data.length === 0 && <p className="empty">{loading ? 'Loading…' : 'No jobs match.'}</p>}
      {data && data.length > 0 && (
        <div className="scroll">
          <table className="cards">
            <thead><tr><th>Title</th><th>Division</th><th>Category</th><th>Location</th><th>Hired / headcount</th><th>In pipeline</th><th>Closes</th><th>Status</th></tr></thead>
            <tbody>
              {data.map((j) => {
                const counts = j.stage_counts || {};
                const active = STAGES.filter((s) => s !== 'hired' && s !== 'rejected').reduce((n, s) => n + (counts[s] || 0), 0);
                return (
                  <tr key={j.id} className="clickable" onClick={() => go('jobs/' + j.id)}>
                    <td data-label="Title"><Link to={'jobs/' + j.id} onClick={(e) => e.stopPropagation()}><strong>{j.title}</strong></Link></td>
                    <td data-label="Division">{j.division_name}</td>
                    <td data-label="Category">{label(j.category)}</td>
                    <td data-label="Location">{j.location || '—'}</td>
                    <td data-label="Hired">{counts.hired || 0} / {j.headcount}</td>
                    <td data-label="In pipeline">{active}</td>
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
          <Select value={f.category} onChange={(v) => set('category', v)} options={cats} disabled={cats.length < 2} />
        </Field>
        <Field label="Location"><input value={f.location || ''} onChange={(e) => set('location', e.target.value)} /></Field>
        <Field label="Minimum education"><Select value={f.min_education} onChange={(v) => set('min_education', v)} options={EDUCATION} empty="Any" /></Field>
        <Field label="Headcount *"><input type="number" min="1" required value={f.headcount} onChange={(e) => set('headcount', e.target.value)} /></Field>
        <Field label="Status"><Select value={f.status} onChange={(v) => set('status', v)} options={['open', 'closed']} /></Field>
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
      <p><Link to="jobs">← Jobs</Link></p>
      <JobForm onDone={(id) => go(id ? 'jobs/' + id : 'jobs')} />
    </section>
  );
}

export function JobDetail({ id, edit }) {
  const { user } = useApp();
  const { data: job, error, reload } = useLoad(() => api('/jobs/' + id), [id]);
  const [msg, setMsg] = useState('');
  const [planning, setPlanning] = useState(null);
  if (error) return <p className="error">{error}</p>;
  if (!job) return <p className="muted">Loading…</p>;
  const manage = canManageCategory(user.role, job.category);
  const canProcess = canProcessPipeline(user.role);

  if (edit && manage) {
    return (
      <section>
        <p><Link to={'jobs/' + job.id}>← {job.title}</Link></p>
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
    setPlanning(['screening', 'interview', 'offer'].includes(stage) ? { application_id: a.id, stage, full_name: a.full_name } : null);
  });
  const remove = async () => {
    if (!confirm(`Delete the job "${job.title}"?`)) return;
    try { await api('/jobs/' + job.id, { method: 'DELETE' }); go('jobs'); } catch (e) { setMsg(e.message); }
  };
  const hired = job.pipeline.filter((a) => a.stage === 'hired').length;

  return (
    <section>
      <p><Link to="jobs">← Jobs</Link></p>
      <header className="bar">
        <div>
          <h2>{job.title} <Tag v={job.status} /></h2>
          <p className="muted">
            {job.division_name} · {label(job.category)} · {job.location || 'No location'} · min. {job.min_education || 'any education'}
            {' '}· {hired}/{job.headcount} hired{job.closing_date && <> · closes {fmtDate(job.closing_date)}</>}
          </p>
        </div>
        {manage && (
          <div className="actions tight">
            <button onClick={() => go(`jobs/${job.id}/edit`)}>Edit</button>
            <button className="danger" onClick={remove}>Delete</button>
          </div>
        )}
      </header>
      {msg && <p className="error">{msg}</p>}
      {canProcess && job.status === 'open' && <AddToPipeline job={job} onAdded={reload} />}
      {planning && (
        <ScheduleForm key={planning.id || planning.application_id + planning.stage} initial={planning} who={planning.full_name}
          onCancel={() => setPlanning(null)} onDone={() => { setPlanning(null); reload(); }} />
      )}

      <div className="board">
        {STAGES.map((s) => {
          const items = job.pipeline.filter((a) => a.stage === s);
          return (
            <div key={s} className="column">
              <h4><Tag v={s} /> <span className="muted">{items.length}</span></h4>
              {items.map((a) => (
                <div key={a.id} className="card">
                  <Link to={'candidates/' + a.candidate_id}><strong>{a.full_name}</strong></Link>
                  <div className="muted small">{[a.city, a.education, a.experience_years != null && Number(a.experience_years) + ' y'].filter(Boolean).join(' · ') || '—'}</div>
                  <div className="muted small">Since {fmtDate(a.stage_changed_at)}{a.changed_by_name && ' · ' + a.changed_by_name}</div>
                  {a.next_at && (
                    <div className="next">
                      Next: {label(a.next_stage)} · {fmtWhen(a.next_at)}{a.next_reschedules > 0 && <span className="rescheduled"> (rescheduled)</span>}
                    </div>
                  )}
                  {canProcess && <Select value={a.stage} onChange={(v) => move(a, v)} options={STAGES} aria-label={'Stage for ' + a.full_name} />}
                  {canProcess && (
                    <span className="card-actions">
                      {a.next_id && (
                        <button type="button" className="link" onClick={() => setPlanning({
                          id: a.next_id, application_id: a.id, stage: a.next_stage, starts_at: a.next_at,
                          location: a.next_location, note: a.next_note, full_name: a.full_name,
                        })}>Reschedule</button>
                      )}
                      {!FINISHED.includes(a.stage) && (
                        <button type="button" className="link" onClick={() => setPlanning({ application_id: a.id, stage: a.stage, full_name: a.full_name })}>Plan date</button>
                      )}
                    </span>
                  )}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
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
      <input type="search" className="search" placeholder="Find a candidate by name, NIK, skills or city to add them to this job"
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
