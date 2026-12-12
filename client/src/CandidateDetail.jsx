import { useState } from 'react';
import { api } from './api.js';
import { ageFrom, PROVINCES, STAGES, canEditCandidates, canProcessPipeline } from '../../shared/hr.mjs';
import CandidateForm from './CandidateForm.jsx';
import { ScheduleForm, PlannedItem, cancelSchedule, fmtWhen } from './Schedule.jsx';
import { useApp, useLoad, Tag, Link, Back, Select, Route, Stations, stageName, go, fmtDate, fmtDateTime, fmtIDR, label } from './ui.jsx';

export default function CandidateDetail({ id, edit, existing }) {
  const { user } = useApp();
  const { data: c, error, reload } = useLoad(() => api('/candidates/' + id), [id]);
  const jobs = useLoad(() => api('/jobs', { query: { status: 'open' } }), []);
  const [jobId, setJobId] = useState('');
  const [msg, setMsg] = useState('');
  const [planning, setPlanning] = useState(null);

  if (error) return <p className="error">{error}</p>;
  if (!c) return <p className="muted">Loading…</p>;

  const canEdit = canEditCandidates(user.role);
  // History = stage changes + the planned-date log (planned / rescheduled / cancelled), newest first.
  const log = [
    ...c.history.map((h) => ({ ...h, key: 'h' + h.id })),
    ...(c.schedule_log || []).map((e) => ({ ...e, key: 's' + e.id })),
  ].sort((a, b) => new Date(b.changed_at) - new Date(a.changed_at));
  const inPipeline = new Set(c.applications.map((a) => a.job_id));
  const canProcess = canProcessPipeline(user.role);
  const addable = (jobs.data || []).filter((j) => !inPipeline.has(j.id));

  const act = async (fn) => {
    setMsg('');
    try { await fn(); reload(); } catch (e) { setMsg(e.message); }
  };
  const addToJob = () => act(async () => { await api('/applications', { method: 'POST', body: { candidate_id: c.id, job_id: jobId } }); setJobId(''); });
  // Moving to Screening/Interview/Offer opens the "Plan a date" form (optional: Cancel skips it).
  const move = (a, stage) => act(async () => {
    await api('/applications/' + a.id, { method: 'PUT', body: { stage } });
    setPlanning(['screening', 'interview', 'offer'].includes(stage) ? { application_id: a.id, stage } : null);
  });
  const cancelPlan = async (s, r) => { await cancelSchedule(s, r); reload(); };
  const removeApp = (a) => confirm(`Remove ${c.full_name} from ${a.job_title}? Its stage history is deleted too.`) &&
    act(() => api('/applications/' + a.id, { method: 'DELETE' }));
  const remove = async () => {
    if (!confirm(`Permanently delete ${c.full_name} (NIK ${c.nik}) and all their pipeline history? This can't be undone.`)) return;
    try { await api('/candidates/' + c.id, { method: 'DELETE' }); go('candidates'); } catch (e) { setMsg(e.message); }
  };

  if (edit && canEdit) {
    return (
      <section>
        <Back to={'candidates/' + c.id}>{c.full_name}</Back>
        {existing && <p className="notice">A candidate with this NIK is already in the database, so you're editing their record instead of creating a duplicate.</p>}
        <CandidateForm candidate={c} onSaved={() => go('candidates/' + c.id)} onCancel={() => go('candidates/' + c.id)} />
      </section>
    );
  }

  return (
    <section>
      <Back to="candidates">Candidates</Back>
      <header className="bar">
        <div>
          <h2>{c.full_name}</h2>
          <p className="muted mono">NIK {c.nik}</p>
        </div>
        <div className="actions tight">
          {canEdit && <button className="primary" onClick={() => go(`candidates/${c.id}/edit`)}>Edit</button>}
          {user.role === 'admin' && <button className="danger" onClick={remove}>Delete</button>}
        </div>
      </header>
      {msg && <p className="error">{msg}</p>}

      <div className="cols">
        <div className="panel">
          <h3>Details</h3>
          <dl className="facts">
            <dt>Date of birth</dt><dd>{fmtDate(c.birth_date)} ({ageFrom(c.birth_date)} yrs)</dd>
            <dt>Gender</dt><dd>{c.gender === 'F' ? 'Female' : 'Male'}</dd>
            <dt>Province (NIK)</dt><dd>{PROVINCES[c.province_code]}</dd>
            <dt>Phone</dt><dd>{c.phone ? <a href={'tel:' + c.phone}>{c.phone}</a> : '—'}</dd>
            <dt>Email</dt><dd>{c.email ? <a href={'mailto:' + c.email}>{c.email}</a> : '—'}</dd>
            <dt>Current city</dt><dd>{c.city || '—'}</dd>
            <dt>Education</dt><dd>{c.education || '—'}</dd>
            <dt>Experience</dt><dd>{c.experience_years != null ? `${Number(c.experience_years)} years` : '—'}</dd>
            <dt>Expected salary</dt><dd>{fmtIDR(c.expected_salary)}</dd>
            <dt>Source</dt><dd>{c.source || '—'}</dd>
            <dt>Skills</dt><dd>{c.skills || '—'}</dd>
            <dt>Notes</dt><dd className="pre">{c.notes || '—'}</dd>
          </dl>
          <p className="muted small">
            Added by {c.created_by_name || 'a removed user'} on {fmtDateTime(c.created_at)}
            {c.updated_at !== c.created_at && <> · Last updated by {c.updated_by_name || 'a removed user'} on {fmtDateTime(c.updated_at)}</>}
          </p>
        </div>

        <div>
          <div className="panel">
            <h3>Jobs and stages</h3>
            {c.applications.length === 0 && <p className="muted">Not in any job pipeline yet.</p>}
            <ul className="apps">
              {c.applications.map((a) => {
                const planned = c.schedules.filter((s) => s.application_id === a.id);
                return (
                  <li key={a.id} className="app">
                    <div className="app-head">
                      <div>
                        <Link to={'jobs/' + a.job_id}>{a.job_title}</Link>
                        <div className="muted small">{a.division_name} · {stageName(a.category)}{a.job_status === 'closed' && ' · job closed'} · since {fmtDate(a.stage_changed_at)}</div>
                      </div>
                      {canProcess
                        ? <Select value={a.stage} onChange={(v) => move(a, v)} options={STAGES} aria-label={'Stage for ' + a.job_title} className={'stage ' + a.stage} />
                        : <Tag v={a.stage} />}
                      {canProcess && a.stage !== 'hired' && a.stage !== 'rejected' && <button type="button" onClick={() => setPlanning({ application_id: a.id, stage: a.stage })}>Plan date</button>}
                      {user.role === 'admin' && <button className="link danger" title="Remove from pipeline" aria-label={'Remove from ' + a.job_title} onClick={() => removeApp(a)}>×</button>}
                    </div>
                    <Route stage={a.stage} left={a.left_stage} category={a.job_status === 'closed' ? 'off' : a.category} />
                    <Stations />
                    {planned.length > 0 && (
                      <ul className="agenda">
                        {planned.map((s) => (
                          <PlannedItem key={s.id} s={s} showCandidate={false} showJob={false}
                            onEdit={canProcess ? setPlanning : null} onCancel={canProcess ? cancelPlan : null} />
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
            {planning && (
              <ScheduleForm key={planning.id || planning.application_id + planning.stage} initial={planning}
                who={c.applications.find((a) => a.id === planning.application_id)?.job_title}
                onCancel={() => setPlanning(null)} onDone={() => { setPlanning(null); reload(); }} />
            )}
            {canProcess && jobs.data && (addable.length > 0 ? (
              <div className="inline-add">
                <Select value={jobId} onChange={setJobId} empty="Assign to an open job…"
                  options={addable.map((j) => [j.id, `${j.title} — ${j.division_name} (${label(j.category)})`])} aria-label="Job" />
                <button className="primary" disabled={!jobId} onClick={addToJob}>Assign job</button>
              </div>
            ) : (
              <p className="muted small">
                {jobs.data.length === 0 ? <>No open jobs yet. <Link to="jobs/new">Create a job</Link> to assign this candidate.</>
                  : 'This candidate is already in every open job.'}
              </p>
            ))}
          </div>

          <div className="panel">
            <h3>History</h3>
            {log.length === 0 && <p className="muted">No stage changes yet.</p>}
            <ol className="timeline">
              {log.map((h) => (
                <li key={h.key} className={h.action === 'cancelled' ? 'cancelled-log' : ''}>
                  <span className="when">{fmtDateTime(h.changed_at)}</span>
                  <span>
                    {!h.action && (h.from_stage
                      ? <>Moved from <Tag v={h.from_stage} /> to <Tag v={h.to_stage} /></>
                      : <>Added to pipeline as <Tag v={h.to_stage} /></>)}
                    {h.action === 'planned' && <>Planned <Tag v={h.stage} /> for {fmtWhen(h.starts_at)}</>}
                    {h.action === 'rescheduled' && <>Rescheduled <Tag v={h.stage} /> from {fmtWhen(h.previous_starts_at)} to {fmtWhen(h.starts_at)}</>}
                    {h.action === 'cancelled' && <><Tag v="cancelled">Cancelled</Tag> <Tag v={h.stage} /> on {fmtWhen(h.starts_at)}</>}
                    {' '}for <strong>{h.job_title}</strong> by {h.changed_by_name || 'a removed user'}
                    {h.reason && <div className="muted small">Reason: {h.reason}</div>}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
