/* Public Transport Route Optimizer – Express API + static front-end (public/). */
require('dotenv').config({ quiet: true });
const path = require('path');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const db = require('./db');
const { findRoutes, isPeak, PREFS } = require('./lib/planner');

if (!process.env.SESSION_SECRET) {
  console.error('SESSION_SECRET is not set. Add it to .env (see .env.example).');
  process.exit(1);
}

const app = express();
app.use(express.json());
app.use((req, res, next) => { req.body ??= {}; next(); });
app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 8 * 60 * 60 * 1000 },
}));
app.use(express.static(path.join(__dirname, 'public')));

/* ---------- helpers ---------- */
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const need = role => (req, res, next) => {
  const u = req.session.user;
  if (!u) return next(new HttpError(401, 'Please log in.'));
  if (role && u.role !== role) return next(new HttpError(403, 'You are not allowed to do that.'));
  next();
};
const loggedIn = need(), admin = need('admin'), commuter = need('commuter');

const str = (v, field, max) => {
  const s = String(v ?? '').trim();
  if (!s) throw new HttpError(400, `${field} is required.`);
  if (s.length > max) throw new HttpError(400, `${field} is too long (max ${max} characters).`);
  return s;
};
const num = (v, field, { min = 0, int = false } = {}) => {
  const n = Number(v);
  if (v === '' || v === null || v === undefined || !Number.isFinite(n) || n < min || (int && !Number.isInteger(n)))
    throw new HttpError(400, `${field} must be a ${int ? 'whole ' : ''}number of at least ${min}.`);
  return n;
};
const id = v => num(v, 'id', { min: 1, int: true });
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

async function inTransaction(fn) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

async function loadRoutes({ activeOnly = false } = {}) {
  const [rows] = await db.query(
    `SELECT r.id, r.route_number AS number, r.route_name AS name, r.operator, r.travel_time_min AS time, r.active,
            f.peak_fare AS peak, f.off_peak_fare AS off
       FROM routes r LEFT JOIN fares f ON f.route_id = r.id
      ${activeOnly ? 'WHERE r.active = 1' : ''}
      ORDER BY r.id`);
  const [stops] = await db.query('SELECT route_id, stage_id FROM route_stages ORDER BY route_id, stop_order');
  return rows.map(r => ({
    ...r,
    active: !!r.active,
    stops: stops.filter(s => s.route_id === r.id).map(s => s.stage_id),
  }));
}

async function loadStages() {
  const [rows] = await db.query('SELECT id, name, area FROM stages ORDER BY name');
  return rows;
}

/* ---------- auth ---------- */
const publicUser = u => ({ id: u.id, name: u.full_name, role: u.role });

function startSession(req, user) {
  return new Promise((resolve, reject) => req.session.regenerate(err => {
    if (err) return reject(err);
    req.session.user = publicUser(user);
    resolve();
  }));
}

app.get('/api/me', (req, res) => res.json({ user: req.session.user || null }));

app.post('/api/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const [[u]] = await db.query('SELECT * FROM users WHERE email = ?', [email]);
  if (!u || !(await bcrypt.compare(String(req.body.password || ''), u.password_hash)))
    throw new HttpError(401, 'Invalid email or password.');
  await startSession(req, u);
  res.json({ user: req.session.user });
}));

app.post('/api/register', wrap(async (req, res) => {
  const full_name = str(req.body.full_name, 'Full name', 100);
  const email = str(req.body.email, 'Email', 150).toLowerCase();
  const phone = String(req.body.phone || '').trim().slice(0, 20);
  const password = String(req.body.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
  if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters.');
  const hash = await bcrypt.hash(password, 10);
  let result;
  try {
    [result] = await db.query(
      "INSERT INTO users (full_name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, 'commuter')",
      [full_name, email, phone, hash]);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'That email is already registered.');
    throw e;
  }
  await startSession(req, { id: result.insertId, full_name, role: 'commuter' });
  res.status(201).json({ user: req.session.user });
}));

app.post('/api/logout', (req, res, next) => req.session.destroy(err => err ? next(err) : res.json({ ok: true })));

/* ---------- stages ---------- */
app.get('/api/stages', loggedIn, wrap(async (req, res) => res.json(await loadStages())));

async function saveStage(req, res, stageId) {
  const name = str(req.body.name, 'Stage name', 100), area = str(req.body.area, 'Area', 100);
  try {
    if (stageId) {
      const [r] = await db.query('UPDATE stages SET name = ?, area = ? WHERE id = ?', [name, area, stageId]);
      if (!r.affectedRows) throw new HttpError(404, 'Stage not found.');
    } else {
      await db.query('INSERT INTO stages (name, area) VALUES (?, ?)', [name, area]);
    }
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'A stage with that name already exists.');
    throw e;
  }
  res.json(await loadStages());
}
app.post('/api/stages', admin, wrap((req, res) => saveStage(req, res, null)));
app.put('/api/stages/:id', admin, wrap((req, res) => saveStage(req, res, id(req.params.id))));

app.delete('/api/stages/:id', admin, wrap(async (req, res) => {
  const sid = id(req.params.id);
  const [[used]] = await db.query('SELECT COUNT(*) AS n FROM route_stages WHERE stage_id = ?', [sid]);
  if (used.n) throw new HttpError(409, 'This stage is used by a route. Remove it from the route first.');
  await db.query('DELETE FROM stages WHERE id = ?', [sid]);
  res.json({ ok: true });
}));

/* ---------- routes & fares ---------- */
app.get('/api/routes', loggedIn, wrap(async (req, res) => {
  res.json(await loadRoutes({ activeOnly: req.session.user.role !== 'admin' }));
}));

async function saveRoute(req, res, routeId) {
  const b = req.body;
  const r = {
    number: str(b.number, 'Route number', 20),
    name: str(b.name, 'Route name', 150),
    operator: str(b.operator, 'Operator', 100),
    time: num(b.time, 'Travel time', { min: 1, int: true }),
    peak: num(b.peak, 'Peak fare'),
    off: num(b.off, 'Off-peak fare'),
    active: b.active === false ? 0 : 1,
  };
  const stops = Array.isArray(b.stops) ? b.stops.map(Number) : [];
  if (stops.length < 2) throw new HttpError(400, 'A route needs at least 2 stops.');
  if (new Set(stops).size !== stops.length) throw new HttpError(400, 'A stage cannot appear twice on the same route.');
  const [found] = await db.query('SELECT id FROM stages WHERE id IN (?)', [stops]);
  if (found.length !== stops.length) throw new HttpError(400, 'Every stop must be an existing stage.');

  await inTransaction(async conn => {
    if (routeId) {
      const [u] = await conn.query(
        'UPDATE routes SET route_number = ?, route_name = ?, operator = ?, travel_time_min = ?, active = ? WHERE id = ?',
        [r.number, r.name, r.operator, r.time, r.active, routeId]);
      if (!u.affectedRows) throw new HttpError(404, 'Route not found.');
      await conn.query('DELETE FROM route_stages WHERE route_id = ?', [routeId]);
    } else {
      const [ins] = await conn.query(
        'INSERT INTO routes (route_number, route_name, operator, travel_time_min, active) VALUES (?, ?, ?, ?, ?)',
        [r.number, r.name, r.operator, r.time, r.active]);
      routeId = ins.insertId;
    }
    await conn.query('INSERT INTO route_stages (route_id, stage_id, stop_order) VALUES ?',
      [stops.map((sid, i) => [routeId, sid, i + 1])]);
    await conn.query(
      `INSERT INTO fares (route_id, peak_fare, off_peak_fare) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE peak_fare = VALUES(peak_fare), off_peak_fare = VALUES(off_peak_fare)`,
      [routeId, r.peak, r.off]);
  });
  res.json(await loadRoutes());
}
app.post('/api/routes', admin, wrap((req, res) => saveRoute(req, res, null)));
app.put('/api/routes/:id', admin, wrap((req, res) => saveRoute(req, res, id(req.params.id))));

app.delete('/api/routes/:id', admin, wrap(async (req, res) => {
  // route_stages, fares and feedback are removed by ON DELETE CASCADE
  await db.query('DELETE FROM routes WHERE id = ?', [id(req.params.id)]);
  res.json({ ok: true });
}));

app.put('/api/fares', admin, wrap(async (req, res) => {
  if (!Array.isArray(req.body)) throw new HttpError(400, 'Expected a list of fares.');
  const rows = req.body.map(f => [id(f.route_id), num(f.peak, 'Peak fare'), num(f.off, 'Off-peak fare')]);
  await inTransaction(async conn => {
    for (const row of rows)
      await conn.query(
        `INSERT INTO fares (route_id, peak_fare, off_peak_fare) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE peak_fare = VALUES(peak_fare), off_peak_fare = VALUES(off_peak_fare)`, row);
  });
  res.json(await loadRoutes());
}));

/* ---------- journey planning & search history ---------- */
app.get('/api/plan', loggedIn, wrap(async (req, res) => {
  const o = id(req.query.o), d = id(req.query.d);
  const pref = PREFS.includes(req.query.p) ? req.query.p : 'fastest';
  if (o === d) throw new HttpError(400, 'Starting point and destination must be different.');
  const peak = isPeak();
  const options = findRoutes(await loadRoutes({ activeOnly: true }), o, d, pref, peak);
  res.json({ pref, peak, options });
}));

app.get('/api/searches', commuter, wrap(async (req, res) => {
  const [rows] = await db.query(
    `SELECT id, origin, destination, preference AS pref, searched_at AS at
       FROM search_history WHERE user_id = ? ORDER BY searched_at DESC, id DESC`, [req.session.user.id]);
  res.json(rows);
}));

app.post('/api/searches', commuter, wrap(async (req, res) => {
  const origin = str(req.body.origin, 'Origin', 100), destination = str(req.body.destination, 'Destination', 100);
  const pref = PREFS.includes(req.body.pref) ? req.body.pref : 'fastest';
  await db.query('INSERT INTO search_history (user_id, origin, destination, preference) VALUES (?, ?, ?, ?)',
    [req.session.user.id, origin, destination, pref]);
  res.status(201).json({ ok: true });
}));

app.delete('/api/searches/:id', commuter, wrap(async (req, res) => {
  const [r] = await db.query('DELETE FROM search_history WHERE id = ? AND user_id = ?', [id(req.params.id), req.session.user.id]);
  if (!r.affectedRows) throw new HttpError(404, 'Search not found.');
  res.json({ ok: true });
}));

/* ---------- feedback ---------- */
app.get('/api/feedback', commuter, wrap(async (req, res) => {
  const [rows] = await db.query(
    `SELECT f.id, f.route_id, r.route_number, f.rating, f.comment, f.created_at AS at
       FROM feedback f JOIN routes r ON r.id = f.route_id
      WHERE f.user_id = ? ORDER BY f.created_at DESC, f.id DESC`, [req.session.user.id]);
  res.json(rows);
}));

app.post('/api/feedback', commuter, wrap(async (req, res) => {
  const routeId = id(req.body.route_id), rating = num(req.body.rating, 'Rating', { min: 1, int: true });
  if (rating > 5) throw new HttpError(400, 'Rating must be between 1 and 5.');
  const comment = String(req.body.comment || '').trim().slice(0, 2000);
  const [[route]] = await db.query('SELECT id FROM routes WHERE id = ? AND active = 1', [routeId]);
  if (!route) throw new HttpError(400, 'Choose an active route.');
  await db.query('INSERT INTO feedback (user_id, route_id, rating, comment) VALUES (?, ?, ?, ?)',
    [req.session.user.id, routeId, rating, comment]);
  res.status(201).json({ ok: true });
}));

/* ---------- admin reports ---------- */
app.get('/api/admin/stats', admin, wrap(async (req, res) => {
  const [[s]] = await db.query(`SELECT
      (SELECT COUNT(*) FROM routes) AS routes,
      (SELECT COUNT(*) FROM stages) AS stages,
      (SELECT COUNT(*) FROM users WHERE role = 'commuter') AS commuters,
      (SELECT COUNT(*) FROM search_history) AS searches,
      (SELECT COUNT(*) FROM search_history WHERE DATE(searched_at) = CURDATE()) AS today,
      (SELECT AVG(rating) FROM feedback) AS avg_rating`);
  const [top] = await db.query(
    'SELECT destination, COUNT(*) AS n FROM search_history GROUP BY destination ORDER BY n DESC, destination LIMIT 5');
  res.json({ ...s, avg_rating: s.avg_rating === null ? null : Number(s.avg_rating), top });
}));

app.get('/api/admin/searches', admin, wrap(async (req, res) => {
  const { from, to } = req.query;
  if (!isDate(from) || !isDate(to)) throw new HttpError(400, 'Choose a valid date range.');
  const [rows] = await db.query(
    `SELECT s.id, u.full_name AS user_name, s.origin, s.destination, s.preference AS pref, s.searched_at AS at
       FROM search_history s JOIN users u ON u.id = s.user_id
      WHERE s.searched_at >= ? AND s.searched_at < DATE_ADD(?, INTERVAL 1 DAY)
      ORDER BY s.searched_at DESC, s.id DESC`, [from, to]);
  res.json(rows);
}));

app.get('/api/admin/ratings', admin, wrap(async (req, res) => {
  const [rows] = await db.query(
    `SELECT r.route_number AS number, r.route_name AS name, COUNT(f.id) AS n, AVG(f.rating) AS avg
       FROM routes r LEFT JOIN feedback f ON f.route_id = r.id GROUP BY r.id ORDER BY r.id`);
  res.json(rows.map(r => ({ ...r, avg: r.avg === null ? null : Number(r.avg) })));
}));

app.get('/api/admin/feedback', admin, wrap(async (req, res) => {
  const [rows] = await db.query(
    `SELECT f.id, u.full_name AS user_name, r.route_number, r.route_name, f.rating, f.comment, f.created_at AS at
       FROM feedback f JOIN users u ON u.id = f.user_id JOIN routes r ON r.id = f.route_id
      ORDER BY f.created_at DESC, f.id DESC`);
  res.json(rows);
}));

app.delete('/api/admin/feedback/:id', admin, wrap(async (req, res) => {
  await db.query('DELETE FROM feedback WHERE id = ?', [id(req.params.id)]);
  res.json({ ok: true });
}));

/* ---------- errors ---------- */
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  console.error(err);
  res.status(500).json({ error: err.code === 'ECONNREFUSED' ? 'The database is not running.' : 'Something went wrong on the server.' });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Route Optimizer running at http://localhost:${port}`));
