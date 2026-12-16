let token = localStorage.getItem('token');
export const setToken = (t) => {
  token = t;
  t ? localStorage.setItem('token', t) : localStorage.removeItem('token');
};
const authHeader = () => (token ? { Authorization: 'Bearer ' + token } : {});

async function check(res) {
  if (res.ok) return res;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) { setToken(null); location.reload(); }
  // A server error carries a reference the admin can look up in the server log.
  // A 413 without our JSON comes from the host (Vercel caps uploads at 4.5 MB), not from the app.
  const fallback = res.status === 413 ? 'The file is too large to upload here (4.5 MB at most). Split it into smaller files.' : 'Something went wrong.';
  const err = new Error((data.error || fallback) + (data.request_id ? ` (reference ${data.request_id})` : ''));
  Object.assign(err, data, { status: res.status });
  throw err;
}

/** JSON API call. Errors carry the server's extra fields (e.g. err.existing_id). */
export async function api(path, { method = 'GET', body, query } = {}) {
  const qs = query ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== '' && v != null)) : '';
  const res = await check(await fetch('/api' + path + qs, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeader() },
    body: body && JSON.stringify(body),
  }));
  return res.status === 204 ? null : res.json();
}

/** Uploads a file's raw bytes. */
export async function upload(path, file) {
  const res = await check(await fetch('/api' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream', ...authHeader() }, body: file,
  }));
  return res.json();
}

/** Downloads a file from the API (needs the auth header, so a plain link won't do). */
export async function download(path, query, fallbackName) {
  const qs = query ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== '' && v != null)) : '';
  const res = await check(await fetch('/api' + path + qs, { headers: authHeader() }));
  const name = (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
