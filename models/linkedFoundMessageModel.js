const pool = require("../db");
const { UserError } = require("../utils/errors");

const BODY_MAX = 1000;

async function listMessages(foundItemId) {
  const [rows] = await pool.execute(
    `SELECT m.id, m.body, m.created_at, m.sender_id,
            u.display_name AS sender_name, u.role AS sender_role
     FROM linked_found_messages m
     LEFT JOIN users u ON u.id = m.sender_id
     WHERE m.found_item_id = ?
     ORDER BY m.created_at ASC, m.id ASC`,
    [foundItemId],
  );

  return rows;
}

async function addMessage(foundItemId, senderId, body) {
  const text = String(body || "").trim();

  if (!text) throw new UserError("Please type a message first.");
  if (text.length > BODY_MAX) {
    throw new UserError(`Messages can be up to ${BODY_MAX} characters.`);
  }

  const [result] = await pool.execute(
    `INSERT INTO linked_found_messages (found_item_id, sender_id, body)
     VALUES (?, ?, ?)`,
    [foundItemId, senderId, text],
  );

  return result.insertId;
}

module.exports = {
  BODY_MAX,
  listMessages,
  addMessage,
};
