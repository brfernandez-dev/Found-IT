// db.js - MySQL connection pool
require('dotenv').config();
const mysql = require('mysql2/promise');

// On Hostinger these come from the Environment variables page.
// Locally they come from your .env file. No silent fallback to root:
// a missing value should fail loudly instead of hiding the problem.
const required = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'];
const missing = required.filter((k) => process.env[k] === undefined);
if (missing.length) {
  console.error('Missing database environment variables: ' + missing.join(', '));
  process.exit(1);
}

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

module.exports = pool;