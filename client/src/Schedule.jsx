import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { canProcessPipeline, CANCEL_REASONS, cancelReasonLabel } from '../../shared/hr.mjs';
import { useApp, useLoad, Select, Field, Tag, Link, label, fmtDateTime } from './ui.jsx';

const PLANNABLE = ['screening', 'interview', 'offer'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const time = (localIso) => localIso.slice(11, 16);
export const fmtWhen = (localIso) =>
  new Date(localIso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const dayTitle = (day) => new Date(day + 'T00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Form to plan a date for one pipeline entry, or reschedule an existing one.
 * `initial` = an existing schedule (has id) or { application_id, stage }.
 */
export function ScheduleForm({ initial, who, onDone, onCancel }) {
  const rescheduling = Boolean(initial.id);
  const defaultTime = () => {
    const d = new Date(Date.now() + 86400000);
    return `${ymd(d)}T10:00`;
  };
  const [f, setF] = useState({
    stage: PLANNABLE.includes(initial.stage) ? initial.stage : 'interview',
    starts_at: initial.starts_at || defaultTime(),
    location: initial.location || '',
    note: initial.note || '',
    reason: '',
  });
  const [msg, setMsg] = useState('');
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const moved = rescheduling && f.starts_at !== initial.starts_at;
  const save = async (e) => {
    e.preventDefault();
    setMsg('');
    try {
      const body = { ...f, application_id: initial.application_id };
      const row = await api(rescheduling ? '/schedule/' + initial.id : '/schedule', { method: rescheduling ? 'PUT' : 'POST', body });
      onDone(row);
    } catch (err) { setMsg(err.message); }
  };
  return (
    <form className="panel schedule-form" onSubmit={save}>
      <h3>{rescheduling ? `Reschedule ${label(initial.stage)}` : 'Plan a date'}{who && <span className="muted"> · {who}</span>}</h3>
      {rescheduling && <p className="muted small">Currently {fmtWhen(initial.starts_at)}. Pick the new date and time.</p>}
      <div className="grid">
        <Field label={rescheduling ? 'New date and time *' : 'Date and time *'}>
          <input type="datetime-local" required value={f.starts_at} onChange={(e) => set('starts_at', e.target.value)} autoFocus={rescheduling} />
        </Field>
        {rescheduling && (
          <Field label="Reason for rescheduling">
            <input value={f.reason} onChange={(e) => set('reason', e.target.value)} disabled={!moved}
              placeholder={moved ? 'e.g. candidate asked to move it' : 'Change the time first'} />
          </Field>
        )}
        <Field label="Step"><Select value={f.stage} onChange={(v) => set('stage', v)} options={PLANNABLE} /></Field>
        <Field label="Location or link"><input value={f.location} onChange={(e) => set('location', e.target.value)} placeholder="e.g. Room 3 or a meeting link" /></Field>
        <Field label="Note"><input value={f.note} onChange={(e) => set('note', e.target.value)} placeholder="e.g. with the division head" /></Field>
      </div>
      {msg && <p className="error">{msg}</p>}
      <div className="actions">
        <button className="primary" type="submit">{!rescheduling ? 'Save' : moved ? 'Reschedule' : 'Save changes'}</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/**
 * One planned item, as a line. `onCancel(s, { reason_code, reason })` is called after the inline
 * confirmation (a click on a reason, plus a note for "Other"); it may return a promise.
 */
export function PlannedItem({ s, showCandidate = true, showJob = true, onEdit, onCancel }) {
  const [confirming, setConfirming] = useState(false);
  const n = new Date();
  const past = s.starts_at < `${ymd(n)}T${pad(n.getHours())}:${pad(n.getMinutes())}`;
  const cancelled = s.status === 'cancelled';
  return (
    <li className={'planned' + (past ? ' past' : '') + (cancelled ? ' cancelled' : '')}>
      <span className="when">{fmtWhen(s.starts_at)}</span>
      <span>
        {cancelled && <><Tag v="cancelled">Cancelled</Tag>{' '}</>}
        <Tag v={s.stage} />{' '}
        {showCandidate && <Link to={'candidates/' + s.candidate_id}><strong>{s.full_name}</strong></Link>}
        {showCandidate && showJob && ' · '}
        {showJob && <Link to={'jobs/' + s.job_id}>{s.job_title}</Link>}
        {s.current_stage !== s.stage && <span className="muted small"> · now {label(s.current_stage)}</span>}
        {(s.location || s.note) && <div className="muted small">{[s.location, s.note].filter(Boolean).join(' · ')}</div>}
        {s.reschedule_count > 0 && (
          <div className="rescheduled small">
            Rescheduled{s.reschedule_count > 1 && ` ${s.reschedule_count}×`} · was {fmtWhen(s.previous_starts_at)}
            {s.reschedule_reason && <> · {s.reschedule_reason}</>}
          </div>
        )}
        {cancelled ? (
          <div className="cancel-note small">
            Cancelled by {s.cancelled_by_name || 'a removed user'} on {fmtDateTime(s.cancelled_at)}
            {s.cancel_reason_code && <> · {cancelReasonLabel(s.cancel_reason_code)}</>}{s.cancel_reason && <> · {s.cancel_reason}</>}
          </div>
        ) : (
          <div className="muted small">
            {s.reschedule_count > 0 ? 'Rescheduled' : 'Planned'} by {s.updated_by_name || s.created_by_name || 'a removed user'}
          </div>
        )}
      </span>
      {!cancelled && !confirming && (onEdit || onCancel) && (
        <span className="actions tight">
          {onEdit && <button type="button" onClick={() => onEdit(s)}>Reschedule</button>}
          {onCancel && <button type="button" className="danger" onClick={() => setConfirming(true)}>Cancel</button>}
        </span>
      )}
      {confirming && !cancelled && <CancelConfirm s={s} onBack={() => setConfirming(false)} onConfirm={(r) => onCancel(s, r)} />}
    </li>
  );
}

/** Inline "are you sure" with one-click reasons; works on touch screens, unlike a browser prompt. */
function CancelConfirm({ s, onBack, onConfirm }) {
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const ready = code && (code !== 'other' || note.trim());
  const go = async () => {
    setBusy(true); setMsg('');
    try { await onConfirm({ reason_code: code, reason: note.trim() }); } catch (e) { setMsg(e.message); setBusy(false); }
  };
  return (
    <div className="cancel-confirm" role="group" aria-label={`Cancel the ${label(s.stage)}`}>
      <p className="small"><strong>Cancel this {label(s.stage).toLowerCase()}?</strong> It stays on the calendar and in the history as cancelled. Why?</p>
      <div className="chips">
        {CANCEL_REASONS.map(([c, text]) => (
          <button key={c} type="button" className={'chip' + (code === c ? ' on' : '')} aria-pressed={code === c} onClick={() => setCode(c)}>{text}</button>
        ))}
      </div>
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} aria-label="Note"
        placeholder={code === 'other' ? 'What happened? (required)' : 'Note (optional)'} />
      {msg && <p className="error">{msg}</p>}
      <div className="actions tight">
        <button type="button" className="danger" disabled={!ready || busy} onClick={go}>{busy ? 'Cancelling…' : 'Cancel date'}</button>
        <button type="button" onClick={onBack} disabled={busy}>Keep it</button>
      </div>
    </div>
  );
}

/** Cancels a planned date with a reason code and optional note. */
export const cancelSchedule = (s, r) => api(`/schedule/${s.id}/cancel`, { method: 'POST', body: r });

const LAYERS = [['planned', 'Planned'], ['activity', 'Stage changes'], ['deadlines', 'Job closing dates']];

export default function Schedule() {
  const { user, divisions, users } = useApp();
  const canEdit = canProcessPipeline(user.role);
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [selected, setSelected] = useState(today);
  const [division, setDivision] = useState('');
  const [recruiter, setRecruiter] = useState('');
  // Stage changes bury planned interviews in busy months, so recruiters start with that layer off.
  const [show, setShow] = useState({ planned: true, activity: !user.role.startsWith('ta_'), deadlines: true });
  const [tick, setTick] = useState(0);

  // Weeks (Mon–Sun) covering the month.
  const days = useMemo(() => {
    const first = new Date(month + '-01T00:00');
    const start = new Date(first);
    start.setDate(1 - ((first.getDay() + 6) % 7));
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
    const end = new Date(last);
    end.setDate(last.getDate() + (6 - ((last.getDay() + 6) % 7)));
    const out = [];
    for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) out.push(ymd(d));
    return out;
  }, [month]);

  const filters = { division_id: division, recruiter_id: recruiter };
  const { data, error, loading } = useLoad(
    () => api('/schedule', { query: { from: days[0], to: days[days.length - 1], ...filters } }), [days, division, recruiter, tick]);

  const byDay = useMemo(() => {
    const m = {};
    const get = (d) => (m[d] ||= { planned: [], activity: {}, moves: 0, deadlines: [] });
    for (const s of data?.planned || []) get(s.day).planned.push(s);
    for (const a of data?.activity || []) { const x = get(a.day); x.activity[a.to_stage] = a.n; x.moves += a.n; }
    for (const j of data?.deadlines || []) get(j.day).deadlines.push(j);
    return m;
  }, [data]);

  const shift = (n) => {
    const d = new Date(month + '-01T00:00');
    d.setMonth(d.getMonth() + n);
    setMonth(ymd(d).slice(0, 7));
  };
  const monthLabel = new Date(month + '-01T00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const now = today();

  return (
    <section>
      <header className="bar">
        <h2>Schedule</h2>
        <div className="actions tight">
          <button className="icon-btn" onClick={() => shift(-1)} aria-label="Previous month"><svg className="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
          <button onClick={() => { setMonth(now.slice(0, 7)); setSelected(now); }}>Today</button>
          <button className="icon-btn" onClick={() => shift(1)} aria-label="Next month"><svg className="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
        </div>
      </header>
      <div className="filter-row panel">
        <strong className="month-label">{monthLabel}</strong>
        <Select value={division} onChange={setDivision} options={divisions.map((x) => [x.id, x.name])} empty="All divisions" aria-label="Division" />
        <Select value={recruiter} onChange={setRecruiter} options={users.filter((u) => u.role !== 'supervisor').map((u) => [u.id, u.name])} empty="All recruiters" aria-label="Recruiter" />
        {LAYERS.map(([k, t]) => (
          <label key={k} className={'check layer-' + k}>
            <input type="checkbox" checked={show[k]} onChange={(e) => setShow((s) => ({ ...s, [k]: e.target.checked }))} /> {t}
          </label>
        ))}
        {loading && <span className="muted small">Updating…</span>}
      </div>
      {error && <p className="error">{error}</p>}

      <div className="calendar" role="grid" aria-label={'Calendar for ' + monthLabel}>
        {WEEKDAYS.map((w) => <div key={w} className="cal-head" role="columnheader">{w}</div>)}
        {days.map((d) => {
          const x = byDay[d];
          const planned = show.planned ? x?.planned || [] : [];
          const moves = show.activity ? x?.moves || 0 : 0;
          const deadlines = show.deadlines ? x?.deadlines || [] : [];
          const count = planned.length + deadlines.length + (moves ? 1 : 0);
          return (
            <button key={d} type="button" role="gridcell"
              className={['cal-day', d.slice(0, 7) !== month && 'other', d === now && 'today', d === selected && 'selected'].filter(Boolean).join(' ')}
              onClick={() => setSelected(d)} aria-label={dayTitle(d) + (count ? `, ${planned.length} planned, ${moves} stage changes, ${deadlines.length} closing` : '')}>
              <span className="cal-num">{+d.slice(8)}</span>
              <span className="cal-items">
                {planned.slice(0, 3).map((s) => (
                  <span key={s.id} className={'cal-ev ' + s.stage + (s.status === 'cancelled' ? ' cancelled' : '')}
                    title={s.status === 'cancelled' ? 'Cancelled' : undefined}>{time(s.starts_at)} {s.full_name}</span>
                ))}
                {planned.length > 3 && <span className="cal-more">+{planned.length - 3} more planned</span>}
                {deadlines.slice(0, 2).map((j) => <span key={j.id} className="cal-ev deadline">Closes: {j.title}</span>)}
                {deadlines.length > 2 && <span className="cal-more">+{deadlines.length - 2} closing</span>}
                {moves > 0 && <span className="cal-moves">{moves} stage change{moves === 1 ? '' : 's'}</span>}
              </span>
              {count > 0 && <span className="cal-dots" aria-hidden="true">
                {planned.length > 0 && <i className="dot planned" />}{deadlines.length > 0 && <i className="dot deadline" />}{moves > 0 && <i className="dot moves" />}
              </span>}
            </button>
          );
        })}
      </div>

      <DayPanel key={selected + tick} date={selected} filters={filters} show={show} canEdit={canEdit} onChanged={() => setTick((t) => t + 1)} />
    </section>
  );
}

function DayPanel({ date, filters, show, canEdit, onChanged }) {
  const { data, error } = useLoad(() => api('/schedule/day', { query: { date, ...filters } }), [date, filters.division_id, filters.recruiter_id]);
  const [editing, setEditing] = useState(null);
  const [msg, setMsg] = useState('');
  useEffect(() => setEditing(null), [date]);

  const remove = async (s, r) => { // cancel (planned dates are never deleted)
    setMsg('');
    await cancelSchedule(s, r); // errors are shown inside the confirm box
    onChanged();
  };

  return (
    <div className="panel day-panel">
      <h3>{dayTitle(date)}</h3>
      {error && <p className="error">{error}</p>}
      {msg && <p className="error">{msg}</p>}
      {editing && (
        <ScheduleForm initial={editing} who={editing.full_name} onCancel={() => setEditing(null)}
          onDone={() => { setEditing(null); onChanged(); }} />
      )}
      {data && (
        <div className="cols">
          {(show.planned || show.deadlines) && (
            <div>
              {show.planned && (
                <>
                  <h4>Planned</h4>
                  {data.planned.length === 0 ? <p className="muted small">Nothing planned.{canEdit && ' Plan dates from a candidate\'s page or a job\'s board.'}</p> : (
                    <ul className="agenda">
                      {data.planned.map((s) => (
                        <PlannedItem key={s.id} s={s} onEdit={canEdit ? setEditing : null} onCancel={canEdit ? remove : null} />
                      ))}
                    </ul>
                  )}
                </>
              )}
              {show.deadlines && data.deadlines.length > 0 && (
                <>
                  <h4>Job closing dates</h4>
                  <ul className="agenda">
                    {data.deadlines.map((j) => (
                      <li key={j.id}><span className="when">Closes</span><span><Link to={'jobs/' + j.id}><strong>{j.title}</strong></Link> <span className="muted small">{j.division_name}</span> <Tag v={j.status} /></span></li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
          {show.activity && (
            <div>
              <h4>Stage changes</h4>
              {data.activity.length === 0 ? <p className="muted small">No stage changes on this day.</p> : (
                <ol className="timeline">
                  {data.activity.map((h) => (
                    <li key={h.id}>
                      <span className="when">{h.time}</span>
                      <span>
                        <Link to={'candidates/' + h.candidate_id}><strong>{h.full_name}</strong></Link>{' '}
                        {h.from_stage ? <>moved from <Tag v={h.from_stage} /> to <Tag v={h.to_stage} /></> : <>added as <Tag v={h.to_stage} /></>}
                        {' '}for <Link to={'jobs/' + h.job_id}>{h.job_title}</Link> by {h.changed_by_name || 'a removed user'}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              {data.activity_limited && <p className="muted small">Showing the latest 500 changes for this day.</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
