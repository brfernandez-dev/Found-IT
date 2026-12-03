// models/matchMessageModel.js - text at voice messages ng isang match.
const pool = require("../db");
const { UserError } = require("../utils/errors");

const BODY_MAX = 1000;
const MAX_SECONDS = 300;

function isMissingTable(err) {
  return err && err.code === "ER_NO_SUCH_TABLE" && /match_messages/.test(err.message || "");
}

const NOT_SET_UP =
  "The message box is not set up yet. Ask the admin to run sql/migrations/013_match_chat.sql.";

const COLUMNS = `m.id, m.match_id, m.body, m.audio_file, m.audio_mime, m.audio_seconds,
                 m.created_at, m.sender_id, u.display_name AS sender_name, u.role AS sender_role`;

function shape(row) {
  return {
    id: row.id,
    match_id: row.match_id,
    body: row.body,
    has_voice: Boolean(row.audio_file),
    audio_seconds: row.audio_seconds,
    created_at: row.created_at,
    sender_id: row.sender_id,
    sender_name: row.sender_name,
    sender_role: row.sender_role,
  };
}

// afterId = ibalik lang ang mas bago (para sa auto-refresh ng chat).
async function listMessages(matchId, afterId = 0) {
  try {
    const [rows] = await pool.execute(
      `SELECT ${COLUMNS}
       FROM match_messages m
       LEFT JOIN users u ON u.id = m.sender_id
       WHERE m.match_id = ? AND m.id > ?
       ORDER BY m.id ASC
       LIMIT 500`,
      [matchId, Number(afterId) || 0],
    );
    return rows.map(shape);
  } catch (err) {
    if (isMissingTable(err)) return null; // null = hindi pa set up
    throw err;
  }
}

async function findMessage(matchId, messageId) {
  try {
    const [rows] = await pool.execute(
      `SELECT id, match_id, audio_file, audio_mime
       FROM match_messages WHERE id = ? AND match_id = ? LIMIT 1`,
      [messageId, matchId],
    );
    return rows[0] || null;
  } catch (err) {
    if (isMissingTable(err)) return null;
    throw err;
  }
}

// voice = { file, mime, seconds } (optional). Kailangan ng text O voice.
async function addMessage(matchId, senderId, body, voice = null) {
  const text = String(body || "").trim();

  if (!text && !voice) throw new UserError("Please type a message or record a voice message first.");
  if (text.length > BODY_MAX) {
    throw new UserError(`Messages can be up to ${BODY_MAX} characters.`);
  }

  const seconds = voice
    ? Math.max(0, Math.min(MAX_SECONDS, Math.round(Number(voice.seconds) || 0)))
    : null;

  try {
    const [result] = await pool.execute(
      `INSERT INTO match_messages
         (match_id, sender_id, body, audio_file, audio_mime, audio_seconds)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [matchId, senderId, text || null, voice ? voice.file : null, voice ? voice.mime : null, seconds],
    );
    return result.insertId;
  } catch (err) {
    if (isMissingTable(err)) throw new UserError(NOT_SET_UP);
    throw err;
  }
}

module.exports = { BODY_MAX, MAX_SECONDS, listMessages, findMessage, addMessage, isMissingTable, NOT_SET_UP };
