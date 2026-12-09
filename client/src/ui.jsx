import { createContext, useContext, useEffect, useState } from 'react';
import { ROLES } from '../../shared/hr.mjs';

/** { user, divisions, users, reloadLookups } */
export const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export const label = (v) => (v == null ? '' : String(v).replace(/_/g, ' '));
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
