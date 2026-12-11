import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { parseNik, parseCv, parseIDR, EDUCATION, SOURCES } from '../../shared/hr.mjs';
import { Field, Select, go } from './ui.jsx';

const EMPTY = { nik: '', full_name: '', phone: '', email: '', city: '', education: '', experience_years: '',
  skills: '', expected_salary: '', source: '', notes: '' };
const FIELD_NAMES = { nik: 'NIK', full_name: 'name', phone: 'phone', email: 'email', city: 'city', education: 'education',
  experience_years: 'experience', skills: 'skills', expected_salary: 'expected salary' };

// Shows how the typed salary will be read, so "Rp 5.000.000,00" visibly means five million.
function salaryHint(v) {
  if (v === '' || v == null) return null;
  const n = parseIDR(v);
  if (!Number.isFinite(n)) return "Can't read this amount";
  return 'Saved as Rp ' + n.toLocaleString('id-ID') + (n >= 100_000_000 || n < 100_000 ? ' — please double-check' : '');
}

/** Add or edit a candidate. Typing an existing NIK on a new candidate opens that record instead. */
export default function CandidateForm({ candidate, onSaved, onCancel }) {
  const [f, setF] = useState(() => {
    const v = { ...EMPTY };
    if (candidate) for (const k of Object.keys(EMPTY)) v[k] = candidate[k] ?? '';
    return v;
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [cvOpen, setCvOpen] = useState(false);
  const [cv, setCv] = useState('');
  const [cvMsg, setCvMsg] = useState('');
  const checked = useRef('');
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const nik = parseNik(f.nik);
  const nikTyped = f.nik.replace(/\D/g, '').length;

  // New candidate + complete valid NIK: check whether it already exists.
  useEffect(() => {
    if (candidate || !nik.ok || checked.current === nik.nik) return;
    checked.current = nik.nik;
    api('/candidates/nik/' + nik.nik)
      .then((c) => go(`candidates/${c.id}/edit/existing`))
      .catch(() => {}); // 404 = new NIK, carry on
  }, [nik.ok && nik.nik]);

  const fillFromCv = () => {
    const found = parseCv(cv);
    const filled = Object.keys(found).filter((k) => !String(f[k] ?? '').trim());
    if (!filled.length) {
      setCvMsg(Object.keys(found).length ? 'Nothing new: those fields are already filled in.' : 'Could not find any details in that text.');
      return;
    }
    setF((x) => ({ ...x, ...Object.fromEntries(filled.map((k) => [k, String(found[k])])) }));
    setCvMsg('Filled in: ' + filled.map((k) => FIELD_NAMES[k] || k).join(', ') + '. Please check them.');
  };

  const save = async (e) => {
    e.preventDefault();
    setError('');
    if (!nik.ok) return setError(nik.error);
    setSaving(true);
    try {
      const body = { ...f, nik: nik.nik };
      const saved = candidate
        ? await api('/candidates/' + candidate.id, { method: 'PUT', body })
        : await api('/candidates', { method: 'POST', body });
      onSaved(saved);
    } catch (err) {
      if (err.existing_id && !candidate) return go(`candidates/${err.existing_id}/edit/existing`);
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="panel" onSubmit={save}>
      <div className="bar">
        <h3>{candidate ? 'Edit candidate' : 'New candidate'}</h3>
        {!candidate && <button type="button" onClick={() => setCvOpen((o) => !o)}>{cvOpen ? 'Hide CV text' : 'Paste CV text'}</button>}
      </div>
      {cvOpen && (
        <div className="cv">
          <textarea rows="6" value={cv} onChange={(e) => setCv(e.target.value)}
            placeholder="Paste the text of a CV here. It's read in your browser and never sent anywhere." />
          <div className="actions">
            <button type="button" className="primary" onClick={fillFromCv} disabled={!cv.trim()}>Fill form from CV</button>
            {cvMsg && <span className="muted">{cvMsg}</span>}
          </div>
        </div>
      )}

      <div className="grid">
        <Field label="NIK *" hint={nikTyped === 0 ? '16-digit KTP number' : nik.ok ? null : nikTyped === 16 ? nik.error : `${nikTyped}/16 digits`}>
          <input required inputMode="numeric" autoComplete="off" value={f.nik} maxLength={20}
            onChange={(e) => set('nik', e.target.value)} className={nikTyped === 16 && !nik.ok ? 'invalid' : ''} autoFocus={!candidate} />
        </Field>
        <div className="derived">
          {nik.ok ? (
            <>
              <div><span>Date of birth</span>{new Date(nik.birth_date + 'T00:00').toLocaleDateString('en-GB', { dateStyle: 'medium' })}</div>
              <div><span>Age</span>{nik.age}</div>
              <div><span>Gender</span>{nik.gender === 'F' ? 'Female' : 'Male'}</div>
              <div><span>Province</span>{nik.province}</div>
            </>
          ) : <p className="muted">Date of birth, age, gender and province fill in from the NIK.</p>}
        </div>
        <Field label="Full name *"><input required value={f.full_name} onChange={(e) => set('full_name', e.target.value)} /></Field>
        <Field label="Phone"><input type="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="Email"><input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Current city"><input value={f.city} onChange={(e) => set('city', e.target.value)} /></Field>
        <Field label="Education level"><Select value={f.education} onChange={(v) => set('education', v)} options={EDUCATION} empty="—" /></Field>
        <Field label="Years of experience">
          <input type="number" min="0" step="0.5" value={f.experience_years} onChange={(e) => set('experience_years', e.target.value)} />
        </Field>
        <Field label="Expected salary (IDR, per month)" hint={salaryHint(f.expected_salary)}>
          <input value={f.expected_salary} placeholder="e.g. 5000000, Rp 5.000.000 or 7,5 juta"
            onChange={(e) => set('expected_salary', e.target.value)} />
        </Field>
        <Field label="Source">
          <input list="sources" value={f.source} onChange={(e) => set('source', e.target.value)} />
          <datalist id="sources">{SOURCES.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        <Field label="Skills" wide hint="Separate with commas"><textarea rows="2" value={f.skills} onChange={(e) => set('skills', e.target.value)} /></Field>
        <Field label="Notes" wide><textarea rows="3" value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button className="primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save candidate'}</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
