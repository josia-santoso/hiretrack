import { useEffect, useState } from 'react';
import { api } from './api.js';

const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

/**
 * Generic CRUD screen.
 * fields: [{ name, label, type: text|email|password|textarea|select|ref|datetime, options, refPath, refLabel, required }]
 * columns: [{ label, render(row) }]
 */
export default function Resource({ title, noun, path, fields, columns, canEdit = true, onChange = () => {} }) {
  const [rows, setRows] = useState([]);
  const [refs, setRefs] = useState({});
  const [form, setForm] = useState(null); // null = closed
  const [error, setError] = useState('');

  const load = () => { onChange(); return api('/' + path).then(setRows).catch((e) => setError(e.message)); };
  useEffect(() => {
    load();
    fields.filter((f) => f.type === 'ref').forEach((f) =>
      api('/' + f.refPath).then((d) => setRefs((r) => ({ ...r, [f.refPath]: d }))));
  }, [path]);

  const open = (row) => {
    setError('');
    const v = { ...row };
    fields.forEach((f) => {
      if (f.type === 'datetime') v[f.name] = toLocalInput(v[f.name]);
      if (f.type === 'password') v[f.name] = '';
    });
    const first = (o) => (Array.isArray(o) ? o[0] : o);
    setForm(row ? v : Object.fromEntries(fields.filter((f) => f.options).map((f) => [f.name, first(f.options[0])])));
  };

  const save = async (e) => {
    e.preventDefault();
    setError('');
    const body = {};
    fields.forEach((f) => {
      let v = form[f.name];
      if (f.type === 'datetime' && v) v = new Date(v).toISOString();
      if (f.type === 'password' && !v) return;
      body[f.name] = v ?? '';
    });
    try {
      await api(form.id ? `/${path}/${form.id}` : '/' + path, { method: form.id ? 'PUT' : 'POST', body });
      setForm(null);
      load();
    } catch (err) { setError(err.message); }
  };

  const remove = async (row) => {
    if (!confirm(`Delete this ${noun}? This can't be undone.`)) return;
    try { await api(`/${path}/${row.id}`, { method: 'DELETE' }); load(); } catch (err) { setError(err.message); }
  };

  const set = (n, v) => setForm((f) => ({ ...f, [n]: v }));

  return (
    <section>
      <header className="bar">
        <h2>{title}</h2>
        {canEdit && <button className="primary" onClick={() => open(null)}>Add {noun}</button>}
      </header>
      {error && !form && <p className="error">{error}</p>}

      {form && (
        <form className="panel" onSubmit={save}>
          <h3>{form.id ? `Edit ${noun}` : `New ${noun}`}</h3>
          <div className="grid">
            {fields.map((f) => (
              <label key={f.name} className={f.type === 'textarea' ? 'wide' : ''}>
                {f.label}
                {f.type === 'textarea' ? (
                  <textarea rows="3" value={form[f.name] ?? ''} onChange={(e) => set(f.name, e.target.value)} />
                ) : f.type === 'select' ? (
                  <select value={form[f.name] ?? ''} onChange={(e) => set(f.name, e.target.value)}>
                    {f.options.map((o) => {
                      const [v, t] = Array.isArray(o) ? o : [o, o.replace(/_/g, ' ')];
                      return <option key={v} value={v}>{t}</option>;
                    })}
                  </select>
                ) : f.type === 'ref' ? (
                  <select required={f.required} value={form[f.name] ?? ''} onChange={(e) => set(f.name, e.target.value)}>
                    <option value="">None</option>
                    {(refs[f.refPath] || []).map((r) => <option key={r.id} value={r.id}>{r[f.refLabel]}</option>)}
                  </select>
                ) : (
                  <input
                    type={f.type === 'datetime' ? 'datetime-local' : f.type || 'text'}
                    required={f.required && !(f.type === 'password' && form.id)}
                    placeholder={f.type === 'password' && form.id ? 'Leave blank to keep current' : ''}
                    value={form[f.name] ?? ''}
                    onChange={(e) => set(f.name, e.target.value)}
                  />
                )}
              </label>
            ))}
          </div>
          {error && <p className="error">{error}</p>}
          <div className="actions">
            <button className="primary" type="submit">Save {noun}</button>
            <button type="button" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      )}

      {rows.length === 0 ? (
        <p className="empty">No {title.toLowerCase()} yet.{canEdit && ` Use “Add ${noun}” to create the first one.`}</p>
      ) : (
        <div className="scroll">
          <table>
            <thead><tr>{columns.map((c) => <th key={c.label}>{c.label}</th>)}{canEdit && <th />}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  {columns.map((c) => <td key={c.label}>{c.render(r)}</td>)}
                  {canEdit && (
                    <td className="row-actions">
                      <button onClick={() => open(r)}>Edit</button>
                      <button className="danger" onClick={() => remove(r)}>Delete</button>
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
