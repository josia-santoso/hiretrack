import { useEffect, useState } from 'react';
import { api, setToken } from './api.js';
import { ROLES } from '../../shared/hr.mjs';
import Resource from './Resource.jsx';
import Candidates, { NewCandidate } from './Candidates.jsx';
import CandidateDetail from './CandidateDetail.jsx';
import Jobs, { NewJob, JobDetail } from './Jobs.jsx';
import Mpp from './Mpp.jsx';
import Dashboard from './Dashboard.jsx';
import Schedule from './Schedule.jsx';
import { Ctx, Tag, useRoute, roleLabel } from './ui.jsx';

function Login({ onAuth }) {
  const [setup, setSetup] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);
  const [f, setF] = useState({ name: '', email: '', password: '', setup_token: '' });
  const [error, setError] = useState('');
  useEffect(() => { api('/auth/status').then((s) => { setSetup(s.needsSetup); setNeedsCode(Boolean(s.setupCodeRequired)); }).catch(() => {}); }, []);

  const submit = async (e) => {
    e.preventDefault();
    try {
      const d = await api(setup ? '/auth/register' : '/auth/login', { method: 'POST', body: f });
      setToken(d.token);
      onAuth(d.user);
    } catch (err) { setError(err.message); }
  };
  return (
    <main className="login">
      <form className="panel" onSubmit={submit}>
        <h1><span className="roundel" aria-hidden="true" />HireTrack</h1>
        <p>{setup ? 'Create the admin account to get started.' : 'Sign in to manage your hiring.'}</p>
        {setup && <label>Name<input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>}
        <label>Email<input type="email" required autoComplete="username" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
        <label>Password<input type="password" required minLength={setup ? 10 : undefined} autoComplete={setup ? 'new-password' : 'current-password'}
          value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          {setup && <small className="hint">At least 10 characters.</small>}</label>
        {setup && needsCode && (
          <label>Setup code<input type="password" required autoComplete="off" value={f.setup_token}
            onChange={(e) => setF({ ...f, setup_token: e.target.value })} />
            <small className="hint">The SETUP_TOKEN value from the server's settings. It stops anyone else creating the first admin.</small></label>
        )}
        {error && <p className="error">{error}</p>}
        <button className="primary">{setup ? 'Create admin account' : 'Sign in'}</button>
      </form>
    </main>
  );
}

const NAV = [
  ['dashboard', 'Dashboard'],
  ['candidates', 'Candidates'],
  ['jobs', 'Jobs'],
  ['schedule', 'Schedule'],
  ['mpp', 'Manpower plan'],
  ['users', 'Users'],
];

export default function App() {
  const [user, setUser] = useState(() => (localStorage.getItem('token') ? { loading: true } : null));
  const [divisions, setDivisions] = useState([]);
  const [users, setUsers] = useState([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const route = useRoute();

  // The token only holds the user id; load the current name and role from the server.
  useEffect(() => {
    if (user?.loading) api('/auth/me').then(setUser).catch(() => { setToken(null); setUser(null); });
  }, [user?.loading]);

  const reloadLookups = () => {
    api('/divisions').then(setDivisions).catch(() => {});
    api('/users').then(setUsers).catch(() => {});
  };
  useEffect(() => { if (user?.id) reloadLookups(); }, [user?.id]);
  useEffect(() => setMenuOpen(false), [route.join('/')]);

  if (!user) return <Login onAuth={setUser} />;
  if (user.loading) return null;

  const [section = 'dashboard', id, sub, flag] = route;
  let page;
  if (section === 'candidates' && id === 'new') page = <NewCandidate />;
  else if (section === 'candidates' && id) page = <CandidateDetail key={id + sub} id={id} edit={sub === 'edit'} existing={flag === 'existing'} />;
  else if (section === 'candidates') page = <Candidates />;
  else if (section === 'jobs' && id === 'new') page = <NewJob />;
  else if (section === 'jobs' && id) page = <JobDetail key={id + sub} id={id} edit={sub === 'edit'} />;
  else if (section === 'jobs') page = <Jobs />;
  else if (section === 'mpp') page = <Mpp />;
  else if (section === 'schedule') page = <Schedule />;
  else if (section === 'users' && user.role === 'admin') page = (
    <Resource title="Users" noun="user" path="users" canEdit={user.role === 'admin'} onChange={reloadLookups}
      fields={[
        { name: 'name', label: 'Name', required: true },
        { name: 'email', label: 'Email', type: 'email', required: true },
        { name: 'password', label: 'Password', type: 'password', required: true },
        { name: 'role', label: 'Role', type: 'select', options: ['ta_business', 'ta_operational', 'supervisor', 'admin'].map((r) => [r, ROLES[r]]) },
      ]}
      columns={[
        { label: 'Name', render: (r) => <strong>{r.name}</strong> },
        { label: 'Email', render: (r) => r.email },
        { label: 'Role', render: (r) => <Tag v={r.role}>{roleLabel(r.role)}</Tag> },
      ]} />
  );
  else page = <Dashboard />;

  return (
    <Ctx.Provider value={{ user, divisions, users, reloadLookups }}>
      <div className="shell">
        <header className={'topbar' + (menuOpen ? ' open' : '')}>
          <div className="topbar-in">
            <a className="brand" href="#/dashboard"><span className="roundel" aria-hidden="true" />HireTrack</a>
            <button className="menu" aria-expanded={menuOpen} aria-controls="main-nav" onClick={() => setMenuOpen((o) => !o)}>{menuOpen ? 'Close' : 'Menu'}</button>
            <nav id="main-nav" aria-label="Main">
              {NAV.filter(([k]) => k !== 'users' || user.role === 'admin').map(([k, t]) => (
                <a key={k} href={'#/' + k} className={section === k ? 'active' : ''} aria-current={section === k ? 'page' : undefined}>{t}</a>
              ))}
            </nav>
            <div className="who">
              <span><strong>{user.name}</strong> · {roleLabel(user.role)}</span>
              <button onClick={() => { setToken(null); setUser(null); location.hash = ''; }}>Sign out</button>
            </div>
          </div>
        </header>
        <main>{page}</main>
      </div>
    </Ctx.Provider>
  );
}
