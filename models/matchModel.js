// models/matchModel.js - database part ng auto-match
const pool = require("../db");

// True kapag hindi pa na-run ang 010_item_matches.sql
function isMissingTable(err) {
  return err && err.code === "ER_NO_SUCH_TABLE" && /item_matches/.test(err.message || "");
}

// Found report na pinaghahanapan ng match: approved, nasa board (hindi private
// na linked sa lost report), hindi trashed, unclaimed.
async function findPublishedFound(foundItemId) {
  const [rows] = await pool.execute(
    `SELECT id, reporter_id, item_name AS title, description, category,
            location, date_reported, image_url
     FROM items
     WHERE id = ? AND item_type = 'found' AND approval_status = 'approved'
       AND trashed_at IS NULL AND related_item_id IS NULL
       AND status = 'unclaimed'
     LIMIT 1`,
    [foundItemId],
  );
  return rows[0] || null;
}

// Lost reports na posibleng tugma
async function findLostCandidates(found, maxDays) {
  const [rows] = await pool.execute(
    `SELECT id, reporter_id, item_name AS title, description, category,
            location, date_reported
     FROM items
     WHERE item_type = 'lost' AND approval_status = 'approved'
       AND trashed_at IS NULL AND status IN ('unclaimed', 'claim_pending')
       AND category = ?
       AND reporter_id IS NOT NULL AND reporter_id <> ?
       AND ABS(DATEDIFF(date_reported, ?)) <= ?
     ORDER BY created_at DESC
     LIMIT 200`,
    [found.category, found.reporter_id || 0, found.date_reported, maxDays],
  );
  return rows;
}

// True kung BAGO ang match (para isang beses lang ma-notify), false kung naitala na.
async function recordMatch(lostItemId, foundItemId, score) {
  const [result] = await pool.execute(
    `INSERT IGNORE INTO item_matches (lost_item_id, found_item_id, score)
     VALUES (?, ?, ?)`,
    [lostItemId, foundItemId, score],
  );
  return result.affectedRows === 1;
}

// Mga posibleng match para sa isang lost report (ipinapakita sa may-ari/staff)
async function listForLost(lostItemId) {
  try {
    const [rows] = await pool.execute(
      `SELECT f.id, f.reference_no, f.item_name AS title, f.location,
              f.image_url, f.date_reported, m.score, m.created_at AS matched_at
       FROM item_matches m
       JOIN items f ON f.id = m.found_item_id
       WHERE m.lost_item_id = ?
         AND f.item_type = 'found' AND f.approval_status = 'approved'
         AND f.trashed_at IS NULL AND f.related_item_id IS NULL
         AND f.status = 'unclaimed'
       ORDER BY m.score DESC, m.created_at DESC
       LIMIT 10`,
      [lostItemId],
    );
    return rows;
  } catch (err) {
    if (isMissingTable(err)) return [];
    throw err;
  }
}

module.exports = {
  findPublishedFound,
  findLostCandidates,
  recordMatch,
  listForLost,
  isMissingTable,
};