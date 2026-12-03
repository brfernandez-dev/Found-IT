// models/matchModel.js - database part ng auto-match (two-way: found -> lost at lost -> found)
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

// Lost report na pinaghahanapan ng match: approved, nasa board, hindi trashed.
async function findPublishedLost(lostItemId) {
  const [rows] = await pool.execute(
    `SELECT id, reporter_id, item_name AS title, description, category,
            location, date_reported, image_url
     FROM items
     WHERE id = ? AND item_type = 'lost' AND approval_status = 'approved'
       AND trashed_at IS NULL AND related_item_id IS NULL
       AND status = 'unclaimed'
     LIMIT 1`,
    [lostItemId],
  );
  return rows[0] || null;
}

// Lost reports na posibleng tugma sa isang found report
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

// Found reports na posibleng tugma sa isang lost report (kabaligtaran)
async function findFoundCandidates(lost, maxDays) {
  const [rows] = await pool.execute(
    `SELECT id, reporter_id, item_name AS title, description, category,
            location, date_reported
     FROM items
     WHERE item_type = 'found' AND approval_status = 'approved'
       AND trashed_at IS NULL AND related_item_id IS NULL
       AND status = 'unclaimed'
       AND category = ?
       AND reporter_id IS NOT NULL AND reporter_id <> ?
       AND ABS(DATEDIFF(date_reported, ?)) <= ?
     ORDER BY created_at DESC
     LIMIT 200`,
    [lost.category, lost.reporter_id || 0, lost.date_reported, maxDays],
  );
  return rows;
}

// Returns { isNew, matchId }. isNew = true lang kung BAGO ang match
// (para isang beses lang ma-notify).
async function recordMatch(lostItemId, foundItemId, score) {
  const [result] = await pool.execute(
    `INSERT IGNORE INTO item_matches (lost_item_id, found_item_id, score)
     VALUES (?, ?, ?)`,
    [lostItemId, foundItemId, score],
  );

  if (result.affectedRows === 1) {
    return { isNew: true, matchId: result.insertId };
  }

  const [rows] = await pool.execute(
    `SELECT id FROM item_matches WHERE lost_item_id = ? AND found_item_id = ? LIMIT 1`,
    [lostItemId, foundItemId],
  );
  return { isNew: false, matchId: rows[0] ? rows[0].id : null };
}

// Ang found item ay "nasa board" kung hindi trashed, O kung naka-claim na
// (ang claimed items ay nata-Trash pero ipinapakita pa rin bilang "Already Claimed").
const FOUND_VISIBLE = `f.item_type = 'found' AND f.approval_status = 'approved'
         AND f.related_item_id IS NULL
         AND (f.trashed_at IS NULL OR f.status IN ('claimed', 'returned'))`;

const LOST_VISIBLE = `l.item_type = 'lost' AND l.approval_status = 'approved'
         AND l.trashed_at IS NULL`;

// Mga posibleng match para sa isang lost report (ipinapakita sa may-ari/staff)
async function listForLost(lostItemId) {
  try {
    const [rows] = await pool.execute(
      `SELECT m.id AS match_id, f.id, f.reference_no, f.item_name AS title,
              f.location, f.image_url, f.date_reported, f.status,
              f.reporter_id AS other_user_id, m.score, m.created_at AS matched_at,
              (SELECT COUNT(*) FROM match_messages mm WHERE mm.match_id = m.id) AS message_count
       FROM item_matches m
       JOIN items f ON f.id = m.found_item_id
       WHERE m.lost_item_id = ? AND ${FOUND_VISIBLE}
       ORDER BY m.score DESC, m.created_at DESC
       LIMIT 10`,
      [lostItemId],
    );
    return rows;
  } catch (err) {
    if (isMissingTable(err) || isMissingMessages(err)) return listWithoutCount("lost", lostItemId);
    throw err;
  }
}

// Mga posibleng may-ari para sa isang found report (ipinapakita sa nakakita/staff)
async function listForFound(foundItemId) {
  try {
    const [rows] = await pool.execute(
      `SELECT m.id AS match_id, l.id, l.reference_no, l.item_name AS title,
              l.location, l.image_url, l.date_reported, l.status,
              l.reporter_id AS other_user_id, m.score, m.created_at AS matched_at,
              (SELECT COUNT(*) FROM match_messages mm WHERE mm.match_id = m.id) AS message_count
       FROM item_matches m
       JOIN items l ON l.id = m.lost_item_id
       WHERE m.found_item_id = ? AND ${LOST_VISIBLE}
       ORDER BY m.score DESC, m.created_at DESC
       LIMIT 10`,
      [foundItemId],
    );
    return rows;
  } catch (err) {
    if (isMissingTable(err) || isMissingMessages(err)) return listWithoutCount("found", foundItemId);
    throw err;
  }
}

function isMissingMessages(err) {
  return err && err.code === "ER_NO_SUCH_TABLE" && /match_messages/.test(err.message || "");
}

// Kapag wala pa ang match_messages table (hindi pa na-run ang 013), ipakita
// pa rin ang mga match pero walang chat count.
async function listWithoutCount(side, itemId) {
  try {
    const sql =
      side === "lost"
        ? `SELECT m.id AS match_id, f.id, f.reference_no, f.item_name AS title,
                  f.location, f.image_url, f.date_reported, f.status,
                  f.reporter_id AS other_user_id, m.score, m.created_at AS matched_at,
                  0 AS message_count
           FROM item_matches m JOIN items f ON f.id = m.found_item_id
           WHERE m.lost_item_id = ? AND ${FOUND_VISIBLE}
           ORDER BY m.score DESC LIMIT 10`
        : `SELECT m.id AS match_id, l.id, l.reference_no, l.item_name AS title,
                  l.location, l.image_url, l.date_reported, l.status,
                  l.reporter_id AS other_user_id, m.score, m.created_at AS matched_at,
                  0 AS message_count
           FROM item_matches m JOIN items l ON l.id = m.lost_item_id
           WHERE m.found_item_id = ? AND ${LOST_VISIBLE}
           ORDER BY m.score DESC LIMIT 10`;
    const [rows] = await pool.execute(sql, [itemId]);
    return rows;
  } catch (err) {
    if (isMissingTable(err)) return [];
    throw err;
  }
}

// Para sa lost owner na nagbubukas ng FOUND item: ang match nila (kung meron).
async function findForViewerOnFound(foundItemId, userId) {
  try {
    const [rows] = await pool.execute(
      `SELECT m.id AS match_id, l.id AS lost_id, l.item_name AS lost_title, m.score
       FROM item_matches m
       JOIN items l ON l.id = m.lost_item_id
       WHERE m.found_item_id = ? AND l.reporter_id = ? AND l.trashed_at IS NULL
       ORDER BY m.score DESC LIMIT 1`,
      [foundItemId, userId],
    );
    return rows[0] || null;
  } catch (err) {
    if (isMissingTable(err)) return null;
    throw err;
  }
}

// Lahat ng kailangan para malaman kung sino ang puwedeng mag-usap sa match.
async function findById(matchId) {
  try {
    const [rows] = await pool.execute(
      `SELECT m.id, m.score,
              l.id AS lost_id, l.item_name AS lost_title, l.reference_no AS lost_ref,
              l.reporter_id AS lost_user_id, l.trashed_at AS lost_trashed_at,
              l.location AS lost_location, l.image_url AS lost_image,
              lu.display_name AS lost_user_name,
              f.id AS found_id, f.item_name AS found_title, f.reference_no AS found_ref,
              f.reporter_id AS found_user_id, f.trashed_at AS found_trashed_at,
              f.status AS found_status, f.location AS found_location,
              f.image_url AS found_image,
              fu.display_name AS found_user_name
       FROM item_matches m
       JOIN items l ON l.id = m.lost_item_id
       JOIN items f ON f.id = m.found_item_id
       LEFT JOIN users lu ON lu.id = l.reporter_id
       LEFT JOIN users fu ON fu.id = f.reporter_id
       WHERE m.id = ?
       LIMIT 1`,
      [matchId],
    );
    return rows[0] || null;
  } catch (err) {
    if (isMissingTable(err)) return null;
    throw err;
  }
}

// 'lost_owner', 'finder', 'staff' o null
function roleIn(match, user) {
  if (!user || !match) return null;
  if (user.role === "staff") return "staff";
  if (match.lost_user_id !== null && String(match.lost_user_id) === String(user.id)) {
    return "lost_owner";
  }
  if (match.found_user_id !== null && String(match.found_user_id) === String(user.id)) {
    return "finder";
  }
  return null;
}

// Bakit sarado ang usapan (o null kung bukas pa).
function closedReason(match) {
  if (match.found_status === "claimed" || match.found_status === "returned") {
    return "claimed";
  }
  if (match.lost_trashed_at) return "lost_closed";
  if (match.found_trashed_at) return "found_closed";
  return null;
}

module.exports = {
  findPublishedFound,
  findPublishedLost,
  findLostCandidates,
  findFoundCandidates,
  recordMatch,
  listForLost,
  listForFound,
  findForViewerOnFound,
  findById,
  roleIn,
  closedReason,
  isMissingTable,
};
