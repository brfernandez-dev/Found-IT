// models/passwordResetModel.js - one-time password reset tokens (parameterised)
const crypto = require('crypto');
const pool = require('../db');

const EXPIRY_MINUTES = 60; // constant, not user input

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Make a new token for a user. Returns the plain token (only ever emailed).
async function create(userId) {
  const token = crypto.randomBytes(32).toString('hex');

  // Tidy up old rows now and then so the table stays small.
  await pool.execute(
    'DELETE FROM password_resets WHERE expires_at < DATE_SUB(NOW(), INTERVAL 1 DAY)'
  );

  await pool.execute(
    'INSERT INTO password_resets (user_id, token_hash, expires_at) ' +
      'VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ' + EXPIRY_MINUTES + ' MINUTE))',
    [userId, hashToken(token)]
  );
  return token;
}

// The reset row for a token, only if it is unused and not expired.
async function findValid(token) {
  const [rows] = await pool.execute(
    'SELECT id, user_id FROM password_resets ' +
      'WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW() LIMIT 1',
    [hashToken(token)]
  );
  return rows[0] || null;
}

// True if this user already asked for a link in the last minute.
async function recentlyRequested(userId) {
  const [rows] = await pool.execute(
    'SELECT COUNT(*) AS total FROM password_resets ' +
      'WHERE user_id = ? AND created_at > DATE_SUB(NOW(), INTERVAL 1 MINUTE)',
    [userId]
  );
  return Number(rows[0].total) > 0;
}

// After a successful reset, every open link for that user stops working.
async function closeAllForUser(userId) {
  await pool.execute(
    'UPDATE password_resets SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL',
    [userId]
  );
}

async function invalidate(token) {
  await pool.execute(
    'UPDATE password_resets SET used_at = NOW() WHERE token_hash = ? AND used_at IS NULL',
    [hashToken(token)]
  );
}

module.exports = { create, findValid, recentlyRequested, closeAllForUser, invalidate, EXPIRY_MINUTES };