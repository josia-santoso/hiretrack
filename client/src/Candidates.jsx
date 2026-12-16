import { useEffect, useState } from 'react';
import { api, upload, download } from './api.js';
import { ageFrom, EDUCATION, STAGES, canEditCandidates } from '../../shared/hr.mjs';
import CandidateForm from './CandidateForm.jsx';
import { useApp, useLoad, Tag, Link, Back, Select, Pager, go, label } from './ui.jsx';

const NO_FILTERS = { q: '', education: '', city: '', stage: '', job_id: '', division_id: '', recruiter_id: '', salary_check: '' };

export function NewCandidate() {
  return (
    <section>
      <Back to="candidates">Candidates</Back>
      <CandidateForm onSaved={(c) => go('candidates/' + c.id)} onCancel={() => go('candidates')} />
    </section>
  );
}

export default function Candidates() {
  const { user, divisions, users } = useApp();
  const [filters, setFilters] = useState(() => {
    try { return { ...NO_FILTERS, ...JSON.parse(sessionStorage.getItem('candidateFilters')) }; } catch { return NO_FILTERS; }
  });
  const [q, setQ] = useState(filters.q);
  const [page, setPage] = useState(1);
  const [importOpen, setImportOpen] = useState(false);
  const [exportMsg, setExportMsg] = useState('');
  const jobs = useLoad(() => api('/jobs'), []);
  const list = useLoad(() => api('/candidates', { query: { ...filters, page } }), [JSON.stringify(filters), page]);

  // Debounce typing in the search box.
  useEffect(() => {
    const t = setTimeout(() => setFilter('q', q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => { try { sessionStorage.setItem('candidateFilters', JSON.stringify(filters)); } catch {} }, [filters]);

  function setFilter(k, v) {
    setFilters((f) => (f[k] === v ? f : { ...f, [k]: v }));
    setPage(1);
  }
  const active = Object.entries(filters).filter(([k, v]) => k !== 'q' && v).length;
  const canEdit = canEditCandidates(user.role);

  const exportExcel = async () => {
    setExportMsg('Preparing…');
    try { await download('/candidates/export', filters, 'candidates.xlsx'); setExportMsg(''); } catch (e) { setExportMsg(e.message); }
  };

  return (
    <section>
      <header className="bar">
        <h2>Candidates</h2>
        <div className="actions tight">
          <button onClick={exportExcel}>Export Excel</button>
          {canEdit && <button onClick={() => setImportOpen((o) => !o)}>Import</button>}
          {canEdit && <button className="primary" onClick={() => go('candidates/new')}>Add candidate</button>}
        </div>
      </header>
      {exportMsg && <p className="muted">{exportMsg}</p>}
      {importOpen && <ImportPanel onDone={list.reload} onClose={() => setImportOpen(false)} />}

      <div className="filters panel">
        <input type="search" className="search" placeholder="Search name, NIK, phone, email, skills or city" value={q}
          onChange={(e) => setQ(e.target.value)} aria-label="Search candidates" />
        <div className="filter-row">
          <Select value={filters.education} onChange={(v) => setFilter('education', v)} options={EDUCATION} empty="Any education" aria-label="Education" />
          <input placeholder="City" value={filters.city} onChange={(e) => setFilter('city', e.target.value)} aria-label="City" />
          <Select value={filters.stage} onChange={(v) => setFilter('stage', v)} options={STAGES} empty="Any stage" aria-label="Stage" />
          <Select value={filters.job_id} onChange={(v) => setFilter('job_id', v)} empty="Any job" aria-label="Job"
            options={(jobs.data || []).map((j) => [j.id, j.title + (j.status === 'closed' ? ' (closed)' : '')])} />
          <Select value={filters.division_id} onChange={(v) => setFilter('division_id', v)} empty="Any division" aria-label="Division"
            options={divisions.map((d) => [d.id, d.name])} />
          <Select value={filters.recruiter_id} onChange={(v) => setFilter('recruiter_id', v)} empty="Added by anyone" aria-label="Added or imported by"
            options={users.filter((u) => u.role !== 'supervisor').map((u) => [u.id, u.name])} />
          {canEdit && <Select value={filters.salary_check} onChange={(v) => setFilter('salary_check', v)} empty="Any salary" aria-label="Salary"
            options={[['1', 'Salary needs checking']]} />}
          {(active > 0 || filters.q) && <button className="link" onClick={() => { setFilters(NO_FILTERS); setQ(''); setPage(1); }}>Clear all</button>}
        </div>
      </div>

      {list.error && <p className="error">{list.error}</p>}
      {list.data && (
        <>
          <p className="muted small">{list.data.total.toLocaleString()} candidate{list.data.total === 1 ? '' : 's'}{list.loading && ' · loading…'}</p>
          {list.data.rows.length === 0 ? (
            <p className="empty">{filters.q || active ? 'No candidates match these filters.' : 'No candidates yet. Add one or import a file.'}</p>
          ) : (
            <div className="scroll">
              <table className="cards">
                <thead><tr><th>Name</th><th>NIK</th><th>Age</th><th>City</th><th>Education</th><th>Exp.</th><th>Pipelines</th>{filters.salary_check && <th>Expected salary</th>}<th>Added/imported by</th></tr></thead>
                <tbody>
                  {list.data.rows.map((c) => (
                    <tr key={c.id} onClick={() => go('candidates/' + c.id)} className="clickable">
                      <td data-label="Name" className="name-cell">
                        <span>
                          <Link to={'candidates/' + c.id} onClick={(e) => e.stopPropagation()}><strong>{c.full_name}</strong></Link>
                          <span className="phone-only muted small">{[c.nik_masked, ageFrom(c.birth_date) + ' · ' + c.gender, c.city, c.education, c.experience_years != null && Number(c.experience_years) + ' y'].filter(Boolean).join(' · ')}</span>
                        </span>
                      </td>
                      <td data-label="NIK" className="mono desk">{c.nik_masked}</td>
                      <td data-label="Age" className="desk">{ageFrom(c.birth_date)} · {c.gender}</td>
                      <td data-label="City" className="desk">{c.city || '—'}</td>
                      <td data-label="Education" className="desk">{c.education || '—'}</td>
                      <td data-label="Exp." className="desk">{c.experience_years != null ? Number(c.experience_years) + ' y' : '—'}</td>
                      <td data-label="Pipelines" className="wrap">
                        <span>{c.pipelines.length ? c.pipelines.map((p) => <Tag key={p.job_id} v={p.stage}>{p.job_title}: {label(p.stage)}</Tag>) : '—'}</span>
                      </td>
                      {filters.salary_check && <td data-label="Expected salary" className="num">Rp {Number(c.expected_salary).toLocaleString('id-ID')}</td>}
                      <td data-label="Added by">{c.created_by_name || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={list.data.page} pageSize={list.data.page_size} total={list.data.total} onPage={setPage} />
        </>
      )}
    </section>
  );
}

const TEMPLATE = 'NIK,Full name,Phone,Email,Current city,Education,Years of experience,Skills,Expected salary (IDR),Source,Notes\r\n';

function ImportPanel({ onDone, onClose }) {
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const run = async () => {
    setBusy(true); setError(''); setResult(null);
    try { setResult(await upload('/candidates/import', file)); onDone(); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const template = () => {
    const url = URL.createObjectURL(new Blob(['﻿' + TEMPLATE], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: 'candidate-import-template.csv' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="panel">
      <div className="bar"><h3>Import candidates</h3><button className="link" onClick={onClose}>Close</button></div>
      <p className="muted small">
        CSV or Excel (.xlsx). The first row must have column names, including <strong>NIK</strong>. Rows are matched by NIK:
        existing candidates are updated (empty cells never erase data) and new ones are added.
        In Excel, format the NIK column as <em>Text</em>, or Excel drops the last digit.{' '}
        <button className="link" onClick={template}>Download a template</button>
      </p>
      <div className="inline-add">
        <input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => { setFile(e.target.files[0] || null); setResult(null); }} />
        <button className="primary" disabled={!file || busy} onClick={run}>{busy ? 'Importing…' : 'Import'}</button>
      </div>
      {error && <p className="error">{error}</p>}
      {result && (
        <div className="import-result">
          <p>
            <strong>{result.added.toLocaleString()}</strong> added · <strong>{result.updated.toLocaleString()}</strong> updated
            {result.failed > 0 && <> · <strong className="error-text">{result.failed.toLocaleString()}</strong> skipped</>}
            {result.duplicates_in_file > 0 && <> · {result.duplicates_in_file} duplicate NIK rows in the file (last one used)</>}
          </p>
          {result.errors.length > 0 && (
            <div className="scroll short">
              <table>
                <thead><tr><th>Row</th><th>NIK</th><th>Problem</th></tr></thead>
                <tbody>{result.errors.map((e, i) => <tr key={i}><td>{e.row}</td><td className="mono">{e.nik || '—'}</td><td className="wrap">{e.error}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          {result.failed > result.errors.length && <p className="muted small">Showing the first {result.errors.length} problems.</p>}
        </div>
      )}
    </div>
  );
}
