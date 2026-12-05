/* Shared front-end helpers: API calls to the Express/MySQL backend, session-aware navigation, formatting. */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = t => new Date(t).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' });
const PREF = { fastest: 'Fastest', cheapest: 'Cheapest', transfers: 'Fewest transfers' };
const stageByName = (stages, n) => stages.find(s => s.name.toLowerCase() === String(n ?? '').trim().toLowerCase());

/* Calls /api/<path>. Throws an Error carrying the server's message; sends the user to login if their session ended. */
async function api(path, { method = 'GET', body, redirectOn401 = true } = {}) {
  let res;
  try {
    res = await fetch('/api' + path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch (e) {
    throw new Error('Cannot reach the server. Is it running?');
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && redirectOn401) { location.href = 'login.html'; throw new Error('Please log in.'); }
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status}).`);
  return data;
}

/* Shows an error at the top of the page. */
function showErr(e) {
  console.error(e);
  const m = document.createElement('div');
  m.className = 'msg err';
  m.textContent = e.message || String(e);
  ($('main') || document.body).prepend(m);
}
/* Runs an async page script or event handler, reporting failures instead of failing silently.
   The handler starts synchronously, so e.preventDefault() at its top still works for form submits. */
const run = fn => (...args) => { try { return Promise.resolve(fn(...args)).catch(showErr); } catch (e) { showErr(e); } };

let ME = null;
async function logout() {
  try { await api('/logout', { method: 'POST' }); } finally { location.href = 'login.html'; }
}

/* Builds the header (public/commuter) or sidebar (admin) and protects pages by role.
   Resolves to the logged-in user (or null on public pages), or false if it redirected away. */
async function layout(type, active) {
  ME = (await api('/me')).user;
  if ((type === 'commuter' || type === 'admin') && (!ME || ME.role !== type)) { location.href = 'login.html'; return false; }
  const L = (h, t, k) => `<a href="${h}" class="${k === active ? 'on' : ''}">${t}</a>`;
  const out = `<a href="#" onclick="logout();return false">Logout</a>`;
  if (type === 'admin') {
    $('#side').innerHTML = `<h2>ADMIN PANEL</h2>` + L('admin.html', 'Dashboard', 'dash') + L('admin-routes.html', 'Routes', 'routes') + L('admin-stages.html', 'Stages', 'stages') + L('admin-fares.html', 'Fares', 'fares') + L('admin-reports.html', 'Reports', 'reports') + L('admin-feedback.html', 'Feedback', 'feedback') + out;
    return ME;
  }
  const links = type === 'commuter'
    ? L('dashboard.html', 'Search', 'search') + L('my-searches.html', 'My Searches', 'mine') + L('feedback.html', 'Feedback', 'feedback') + out
    : L('index.html', 'Home', 'home') + L('login.html', 'Login', 'login') + L('login.html#register', 'Register', 'register');
  $('#nav').innerHTML = `<a class="brand" href="${type === 'commuter' ? 'dashboard.html' : 'index.html'}"><span class="logo">RO</span>Route Optimizer</a><nav>${links}</nav>`;
  return ME;
}

function csv(name, rows) {
  const t = rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([t], { type: 'text/csv' }));
  a.download = name;
  a.click();
}
