/* Creates the database and tables from schema.sql, upgrades older copies,
   and loads the sample data if the database is empty.  Usage: npm run db:init */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const { config } = require('../db');

async function main() {
  if (!/^\w+$/.test(config.database)) throw new Error(`Invalid DB_NAME "${config.database}" (letters, digits and _ only).`);
  const { database, ...server } = config;
  const conn = await mysql.createConnection({ ...server, multipleStatements: true });
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4`);
    await conn.query(`USE \`${database}\``);

    // schema.sql names its own database for phpMyAdmin imports; here we use DB_NAME instead.
    const schema = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8')
      .replace(/^\s*(CREATE DATABASE|USE)\b[^;]*;/gim, '');
    await conn.query(schema);

    // Databases created from the first version of schema.sql have no routes.active column.
    const [[col]] = await conn.query(
      `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'routes' AND COLUMN_NAME = 'active'`, [database]);
    if (!col.n) {
      await conn.query('ALTER TABLE routes ADD COLUMN active TINYINT(1) NOT NULL DEFAULT 1');
      console.log('Added routes.active column.');
    }

    const [[users]] = await conn.query('SELECT COUNT(*) AS n FROM users');
    if (users.n) {
      console.log(`Database "${database}" is ready (existing data kept, no sample data added).`);
      return;
    }
    await seed(conn);
    console.log(`Database "${database}" created with sample data.`);
    console.log('  Admin:    admin@routeoptimizer.co.ke / Admin@123');
    console.log('  Commuter: demo@example.com / Demo@123');
    console.log('Change the admin password before letting anyone else use this.');
  } finally {
    await conn.end();
  }
}

async function seed(conn) {
  const stages = [['CBD', 'Nairobi CBD'], ['Westlands', 'Westlands'], ['Kangemi', 'Westlands'], ['Ngong Road', 'Dagoretti'],
    ['Kawangware', 'Dagoretti'], ['Karen', 'Karen'], ['Madaraka', "Lang'ata"], ['Rongai', 'Kajiado North'],
    ['Roysambu', 'Thika Road'], ['Githurai 45', 'Thika Road'], ['Kasarani', 'Kasarani'], ['Eastleigh', 'Eastleigh'], ['Embakasi', 'Embakasi']];
  // [number, name, operator, minutes, stops (by name, in order), peak fare, off-peak fare]
  const routes = [
    ['111', 'CBD – Karen', 'Metro Trans', 45, ['CBD', 'Ngong Road', 'Karen'], 100, 70],
    ['125', 'CBD – Rongai', 'Super Metro', 60, ['CBD', 'Madaraka', 'Rongai'], 120, 80],
    ['23', 'CBD – Kangemi', 'Kangemi Shuttles', 35, ['CBD', 'Westlands', 'Kangemi'], 80, 50],
    ['44', 'CBD – Githurai 45', 'Thika Road Sacco', 50, ['CBD', 'Roysambu', 'Githurai 45'], 100, 70],
    ['237', 'CBD – Kasarani', 'Kasarani Sacco', 55, ['CBD', 'Roysambu', 'Kasarani'], 100, 70],
    ['34', 'CBD – Embakasi', 'Embakasi Sacco', 45, ['CBD', 'Eastleigh', 'Embakasi'], 80, 60],
    ['46', 'CBD – Kawangware', 'Kawangware Sacco', 35, ['CBD', 'Ngong Road', 'Kawangware'], 70, 50],
    ['102', 'Westlands – Kawangware', 'Dagoretti Link', 25, ['Westlands', 'Kawangware'], 60, 40],
  ];

  await conn.beginTransaction();
  try {
    const stageId = {};
    for (const [name, area] of stages) {
      const [r] = await conn.query('INSERT INTO stages (name, area) VALUES (?, ?)', [name, area]);
      stageId[name] = r.insertId;
    }
    const routeId = {};
    for (const [number, name, operator, time, stops, peak, off] of routes) {
      const [r] = await conn.query(
        'INSERT INTO routes (route_number, route_name, operator, travel_time_min, active) VALUES (?, ?, ?, ?, 1)',
        [number, name, operator, time]);
      routeId[number] = r.insertId;
      await conn.query('INSERT INTO route_stages (route_id, stage_id, stop_order) VALUES ?',
        [stops.map((s, i) => [r.insertId, stageId[s], i + 1])]);
      await conn.query('INSERT INTO fares (route_id, peak_fare, off_peak_fare) VALUES (?, ?, ?)', [r.insertId, peak, off]);
    }
    await conn.query(
      `INSERT INTO users (full_name, email, phone, password_hash, role) VALUES
       ('System Administrator', 'admin@routeoptimizer.co.ke', '', ?, 'admin')`, [await bcrypt.hash('Admin@123', 10)]);
    const [demo] = await conn.query(
      `INSERT INTO users (full_name, email, phone, password_hash, role) VALUES
       ('Demo Commuter', 'demo@example.com', '0712345678', ?, 'commuter')`, [await bcrypt.hash('Demo@123', 10)]);
    await conn.query(
      `INSERT INTO feedback (user_id, route_id, rating, comment, created_at) VALUES
       (?, ?, 4, 'Reliable but crowded in the evening.', NOW() - INTERVAL 1 DAY),
       (?, ?, 5, 'Quick and cheap.', NOW() - INTERVAL 12 HOUR)`,
      [demo.insertId, routeId['111'], demo.insertId, routeId['23']]);
    await conn.query(
      `INSERT INTO search_history (user_id, origin, destination, preference, searched_at)
       VALUES (?, 'Kangemi', 'Karen', 'fastest', NOW() - INTERVAL 50 MINUTE)`, [demo.insertId]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  }
}

main().catch(e => {
  console.error('Database setup failed:', e.code === 'ECONNREFUSED' ? 'cannot reach MySQL – is it running (XAMPP)?' : e.message);
  process.exit(1);
});
