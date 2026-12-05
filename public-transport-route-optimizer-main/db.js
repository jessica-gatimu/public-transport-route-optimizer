/* MySQL connection pool. Settings come from .env (see .env.example). */
require('dotenv').config({ quiet: true });
const mysql = require('mysql2/promise');

const config = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'route_optimizer',
};

const pool = mysql.createPool({
  ...config,
  decimalNumbers: true, // return DECIMAL fares as numbers, not strings
  connectionLimit: 10,
});

module.exports = pool;
module.exports.config = config;
