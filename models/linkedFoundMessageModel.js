const pool = require("../db");
const { UserError } = require("../utils/errors");

const BODY_MAX = 1000;

function isMissingTable(err) {
  return (
    err &&
    err.code === "ER_NO_SUCH_TABLE" &&
    /linked_found_messages/.test(err.message || "")
  );
}

async function listMessages(foundItemId) {
  try {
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
  } catch (err) {
    if (isMissingTable(err)) return null;
    throw err;
  }
}

async function addMessage(foundItemId, senderId, body) {
  const text = String(body || "").trim();

  if (!text) throw new UserError("Please type a message first.");
  if (text.length > BODY_MAX) {
    throw new UserError(`Messages can be up to ${BODY_MAX} characters.`);
  }

  try {
    const [result] = await pool.execute(
      `INSERT INTO linked_found_messages (found_item_id, sender_id, body)
       VALUES (?, ?, ?)`,
      [foundItemId, senderId, text],
    );

    return result.insertId;
  } catch (err) {
    if (isMissingTable(err)) {
      throw new UserError(
        "Messaging is not set up yet. Ask the site admin to run sql/migrations/011_linked_found_messages.sql.",
      );
    }
    throw err;
  }
}

module.exports = {
  BODY_MAX,
  listMessages,
  addMessage,
};
