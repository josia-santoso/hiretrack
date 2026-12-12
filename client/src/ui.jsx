import { createContext, useContext, useEffect, useState } from 'react';
import { ROLES } from '../../shared/hr.mjs';

/** { user, divisions, users, reloadLookups } */
export const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export const label = (v) => (v == null ? '' : String(v).replace(/_/g, ' '));
/** Station name as a proper noun: "interview" -> "Interview". */
export const stageName = (s) => { const t = label(s); return t.charAt(0).toUpperCase() + t.slice(1); };
export const roleLabel = (r) => ROLES[r] || r;
export const Tag = ({ v, children }) => <span className={'tag ' + v}>{children ?? label(v)}</span>;

export const fmtDate = (v) => (v ? new Date(v.length === 10 ? v + 'T00:00' : v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (v) => (v ? new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export const fmtIDR = (v) => (v == null || v === '' ? '—' : 'Rp ' + Number(v).toLocaleString('id-ID'));
export const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** Hash routing: "#/jobs/5" -> ["jobs", "5"]. */
export function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [parts, setParts] = useState(read);
  useEffect(() => {
    const on = () => setParts(read());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return parts;
}
export const go = (path) => { location.hash = '#/' + path; };
export const Link = ({ to, children, ...rest }) => <a href={'#/' + to} {...rest}>{children}</a>;

/** Labelled form control. */
export function Field({ label: text, wide, hint, children }) {
  return (
    <label className={wide ? 'wide' : ''}>
      <span>{text}</span>
      {children}
      {hint && <small className="hint">{hint}</small>}
    </label>
  );
}

export function Select({ value, onChange, options, empty, ...rest }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest}>
      {empty !== undefined && <option value="">{empty}</option>}
      {options.map((o) => {
        const [v, t] = Array.isArray(o) ? o : [o, label(o)];
        return <option key={v} value={v}>{t}</option>;
      })}
    </select>
  );
}

export function Pager({ page, pageSize, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <button disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span>Page {page} of {pages.toLocaleString()}</span>
      <button disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}

/** Small hook: load data, expose { data, error, loading, reload }. */
export function useLoad(fn, deps) {
  const [state, setState] = useState({ data: null, error: '', loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    fn().then((data) => live && setState({ data, error: '', loading: false }))
      .catch((e) => live && setState({ data: null, error: e.message, loading: false }));
    return () => { live = false; };
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}

/* ---------- Commuter line: the route every application rides ---------- */
export const LINE = ['applied', 'screening', 'interview', 'offer', 'hired'];
export const daysSince = (iso) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso)) / 86400000)) : 0);

/** Back link above a page title. */
export const Back = ({ to, children }) => (
  <a className="back" href={'#/' + to}>
    <svg className="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
    {children}
  </a>
);

/**
 * One application's route from Applied to Hired. `left` is the stage a rejected candidate left from.
 * Business jobs ride the red line, Operational the blue one; rejected rides grey.
 */
export function Route({ stage, left, category, late }) {
  const off = stage === 'rejected';
  const at = Math.max(0, LINE.indexOf(off ? left || 'applied' : stage));
  const text = off ? `Rejected at ${stageName(left || 'applied')}` : stage === 'hired' ? 'Hired' : `At ${stageName(stage)}, station ${at + 1} of 5${late ? ', waiting too long' : ''}`;
  return (
    <span className={['route', category, off && 'off', late && 'waiting'].filter(Boolean).join(' ')} role="img" aria-label={text} title={text}>
      <span className="ride" style={{ '--at': at }} />
      {LINE.map((s, i) => (
        <i key={s} className={i < at ? 'p' : i > at ? '' : off ? 'x' : stage === 'hired' ? 'h' : 'c'} />
      ))}
    </span>
  );
}

/** Station names under or over a route, optionally with a count at each. */
export function Stations({ counts, className = '' }) {
  return (
    <span className={'stations ' + className} aria-hidden={!counts}>
      {LINE.map((s) => (
        <span key={s}>{label(s)}{counts && <span className="count">{counts[s] || 0}</span>}</span>
      ))}
    </span>
  );
}

/**
 * Counts at each station along one line. items: [{ key, label, value, note, bar, off }].
 * `big` is the dashboard size; `bar` (0–100) draws magnitude under each count.
 */
export function LineCounts({ items, category, big, ariaLabel }) {
  return (
    <div className={['linecounts', category || 'neutral', big && 'big'].filter(Boolean).join(' ')} style={{ '--n': items.length }}
      role="list" aria-label={ariaLabel}>
      {items.map((x) => (
        <div key={x.key} role="listitem" className={['st', !x.value && 'zero', x.key === 'hired' && 'hired', x.off && 'off'].filter(Boolean).join(' ')}
          aria-label={`${x.label}: ${x.value}${x.note ? ', ' + x.note : ''}`}>
          <i />
          <b>{x.value}</b>
          <span>{x.label}</span>
          {x.note && <small>{x.note}</small>}
          {x.bar != null && <span className="bar"><span style={{ width: Math.min(100, x.bar) + '%' }} /></span>}
        </div>
      ))}
    </div>
  );
}
