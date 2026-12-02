// Data for the Campus Map page: open reports grouped by campus place.
// Places (names + x/y pixel position on public/images/campus-map.jpg) live in data/campus-places.json.
const fs = require("fs");
const path = require("path");
const pool = require("../db");

const places = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "data", "campus-places.json"), "utf8"),
);

const NOT_LINKED_FOUND = "NOT (item_type = 'found' AND related_item_id IS NOT NULL)";
const VISIBLE = `trashed_at IS NULL AND approval_status = 'approved' AND ${NOT_LINKED_FOUND}`;

function norm(text) {
  return String(text || "").toLowerCase().replace(/\s+/g, " ").trim();
}

// Free-text location -> the first place whose name or alias appears in it.
function findPlace(location) {
  const text = norm(location);
  if (!text) return null;
  return (
    places.find((place) =>
      [place.name].concat(place.aliases || []).some((key) => {
        const k = norm(key);
        return k && text.includes(k);
      }),
    ) || null
  );
}

async function getMapData() {
  const [openRows] = await pool.execute(
    `SELECT id, item_name AS title, item_type AS type, location, status, reference_no, created_at
     FROM items
     WHERE ${VISIBLE} AND status IN ('unclaimed', 'claim_pending')
     ORDER BY created_at DESC, id DESC
     LIMIT 500`,
  );

  const [statRows] = await pool.execute(
    `SELECT
       COALESCE(SUM(status = 'claim_pending'), 0) AS pending,
       COALESCE(SUM(status = 'returned'), 0) AS returned
     FROM items
     WHERE ${VISIBLE}`,
  );

  const [recent] = await pool.execute(
    `SELECT id, item_name AS title, item_type AS type, location, status, reference_no, created_at
     FROM items
     WHERE ${VISIBLE}
     ORDER BY created_at DESC, id DESC
     LIMIT 8`,
  );

  const byPlace = new Map(
    places.map((place) => [
      place.id,
      { id: place.id, name: place.name, x: place.x, y: place.y, lost: 0, found: 0, items: [] },
    ]),
  );
  const unmatched = new Set();
  let openLost = 0;
  let openFound = 0;

  openRows.forEach((row) => {
    if (row.type === "lost") openLost += 1;
    else openFound += 1;

    const place = findPlace(row.location);
    if (!place) {
      if (norm(row.location)) unmatched.add(norm(row.location));
      return;
    }
    const entry = byPlace.get(place.id);
    if (row.type === "lost") entry.lost += 1;
    else entry.found += 1;
    if (entry.items.length < 6) {
      entry.items.push({
        id: row.id,
        title: row.title,
        type: row.type,
        status: row.status,
        reference_no: row.reference_no,
      });
    }
  });

  const stats = statRows[0] || {};
  return {
    generatedAt: new Date().toISOString(),
    stats: {
      openLost,
      openFound,
      pending: Number(stats.pending) || 0,
      returned: Number(stats.returned) || 0,
    },
    places: Array.from(byPlace.values()),
    unmatchedCount: unmatched.size,
    recent: recent.map((row) => ({
      id: row.id,
      title: row.title,
      type: row.type,
      status: row.status,
      location: row.location,
      reference_no: row.reference_no,
      created_at: row.created_at,
    })),
  };
}

module.exports = { getMapData, findPlace, places };