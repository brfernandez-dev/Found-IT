const pool = require("../db");

// Statistics for the admin "Reports" page.
//
// Scope: approved reports only. "Linked found" reports (a finder's private
// answer to somebody's lost report) are left out, and so are lost reports the
// owner withdrew, so nothing is counted twice. Reports in Trash still count,
// because completed reports are moved there and they are exactly the
// recoveries this page is meant to show.
const IN_SCOPE = `
  i.approval_status = 'approved'
  AND NOT (i.item_type = 'found' AND i.related_item_id IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1 FROM item_events e
    WHERE e.item_id = i.id AND e.event_type = 'withdrawn'
  )
`;

// Allowed periods. Anything else falls back to "all".
const RANGES = {
  "30": { days: 30, label: "Last 30 days" },
  "90": { days: 90, label: "Last 90 days" },
  "365": { days: 365, label: "Last 12 months" },
  all: { days: null, label: "All time" },
};

function resolveRange(value) {
  const key = Object.prototype.hasOwnProperty.call(RANGES, value) ? value : "all";
  const days = RANGES[key].days;
  return {
    key,
    label: RANGES[key].label,
    since: days ? new Date(Date.now() - days * 86400000) : null,
  };
}

const num = (value) => Number(value) || 0;

// Last six calendar months, oldest first, with zeros where nothing happened.
function lastSixMonths() {
  const months = [];
  const now = new Date();

  for (let offset = 5; offset >= 0; offset -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
    months.push({
      key,
      label: d.toLocaleString("en-US", { month: "short" }),
      year: d.getFullYear(),
      lost: 0,
      found: 0,
    });
  }

  return months;
}

async function getStatistics(rangeKey) {
  const range = resolveRange(rangeKey);
  const since = range.since;

  const [
    [overviewRows],
    [categoryRows],
    [locationRows],
    [trendRows],
    [claimRows],
    [userRows],
    [reviewRows],
    [withdrawnRows],
  ] = await Promise.all([
    pool.execute(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(i.item_type = 'lost'), 0) AS lost,
         COALESCE(SUM(i.item_type = 'found'), 0) AS found,
         COALESCE(SUM(i.status = 'unclaimed'), 0) AS unclaimed,
         COALESCE(SUM(i.status = 'claim_pending'), 0) AS pending,
         COALESCE(SUM(i.status = 'claimed'), 0) AS claimed,
         COALESCE(SUM(i.status = 'returned'), 0) AS returned
       FROM items i
       WHERE ${IN_SCOPE} AND (? IS NULL OR i.created_at >= ?)`,
      [since, since],
    ),
    pool.execute(
      `SELECT i.category,
              COALESCE(SUM(i.item_type = 'lost'), 0) AS lost,
              COALESCE(SUM(i.item_type = 'found'), 0) AS found,
              COUNT(*) AS total
       FROM items i
       WHERE ${IN_SCOPE} AND (? IS NULL OR i.created_at >= ?)
       GROUP BY i.category
       ORDER BY total DESC, i.category ASC`,
      [since, since],
    ),
    pool.execute(
      `SELECT i.location, COUNT(*) AS total
       FROM items i
       WHERE ${IN_SCOPE} AND (? IS NULL OR i.created_at >= ?)
       GROUP BY i.location
       ORDER BY total DESC, i.location ASC
       LIMIT 5`,
      [since, since],
    ),
    pool.execute(
      `SELECT DATE_FORMAT(i.created_at, '%Y-%m') AS month_key,
              COALESCE(SUM(i.item_type = 'lost'), 0) AS lost,
              COALESCE(SUM(i.item_type = 'found'), 0) AS found
       FROM items i
       WHERE ${IN_SCOPE}
         AND i.created_at >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 5 MONTH), '%Y-%m-01')
       GROUP BY month_key`,
    ),
    pool.execute(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(status = 'pending'), 0) AS pending,
         COALESCE(SUM(status = 'approved'), 0) AS approved,
         COALESCE(SUM(status = 'rejected'), 0) AS rejected
       FROM claims
       WHERE (? IS NULL OR created_at >= ?)`,
      [since, since],
    ),
    pool.execute(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(role = 'staff'), 0) AS staff,
         COALESCE(SUM(created_at >= ?), 0) AS joined
       FROM users`,
      [since],
    ),
    pool.execute(
      `SELECT
         COALESCE(SUM(approval_status = 'pending'), 0) AS pending,
         COALESCE(SUM(approval_status = 'approved'), 0) AS approved,
         COALESCE(SUM(approval_status = 'rejected'), 0) AS rejected
       FROM items
       WHERE NOT (item_type = 'found' AND related_item_id IS NOT NULL)
         AND (? IS NULL OR created_at >= ?)`,
      [since, since],
    ),
    pool.execute(
      `SELECT COUNT(DISTINCT e.item_id) AS total
       FROM item_events e
       WHERE e.event_type = 'withdrawn' AND (? IS NULL OR e.created_at >= ?)`,
      [since, since],
    ),
  ]);

  const o = overviewRows[0] || {};
  const overview = {
    total: num(o.total),
    lost: num(o.lost),
    found: num(o.found),
    unclaimed: num(o.unclaimed),
    pending: num(o.pending),
    claimed: num(o.claimed),
    returned: num(o.returned),
  };
  overview.resolved = overview.claimed + overview.returned;
  overview.recoveryRate = overview.total
    ? Math.round((overview.resolved / overview.total) * 100)
    : 0;

  const months = lastSixMonths();
  for (const row of trendRows) {
    const month = months.find((m) => m.key === row.month_key);
    if (month) {
      month.lost = num(row.lost);
      month.found = num(row.found);
    }
  }

  const c = claimRows[0] || {};
  const u = userRows[0] || {};
  const r = reviewRows[0] || {};

  return {
    range,
    overview,
    categories: categoryRows.map((row) => ({
      name: row.category,
      lost: num(row.lost),
      found: num(row.found),
      total: num(row.total),
    })),
    locations: locationRows.map((row) => ({
      name: row.location,
      total: num(row.total),
    })),
    months,
    claims: {
      total: num(c.total),
      pending: num(c.pending),
      approved: num(c.approved),
      rejected: num(c.rejected),
    },
    users: {
      total: num(u.total),
      staff: num(u.staff),
      members: num(u.total) - num(u.staff),
      joined: num(u.joined),
    },
    reviews: {
      pending: num(r.pending),
      approved: num(r.approved),
      rejected: num(r.rejected),
    },
    withdrawn: num((withdrawnRows[0] || {}).total),
  };
}

// Personal numbers for one logged-in user (the "Your activity" part of the
// student statistics page). Only counts that user's own reports and claims.
async function getUserStatistics(userId, rangeKey) {
  const range = resolveRange(rangeKey);
  const since = range.since;

  const [[reportRows], [withdrawnRows], [claimRows]] = await Promise.all([
    pool.execute(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(i.item_type = 'lost'), 0) AS lost,
         COALESCE(SUM(i.item_type = 'found' AND i.related_item_id IS NULL), 0) AS found,
         COALESCE(SUM(i.item_type = 'found' AND i.related_item_id IS NOT NULL), 0) AS responses,
         COALESCE(SUM(i.approval_status = 'approved' AND i.status = 'unclaimed'), 0) AS unclaimed,
         COALESCE(SUM(i.approval_status = 'approved' AND i.status = 'claim_pending'), 0) AS pending,
         COALESCE(SUM(i.approval_status = 'approved' AND i.status IN ('claimed', 'returned')), 0) AS resolved,
         COALESCE(SUM(i.approval_status = 'pending'), 0) AS awaiting,
         COALESCE(SUM(i.approval_status = 'rejected'), 0) AS rejected
       FROM items i
       WHERE i.reporter_id = ?
         AND (? IS NULL OR i.created_at >= ?)
         AND NOT EXISTS (
           SELECT 1 FROM item_events e
           WHERE e.item_id = i.id AND e.event_type = 'withdrawn'
         )`,
      [userId, since, since],
    ),
    pool.execute(
      `SELECT COUNT(DISTINCT e.item_id) AS total
       FROM item_events e
       JOIN items i ON i.id = e.item_id
       WHERE e.event_type = 'withdrawn' AND i.reporter_id = ?
         AND (? IS NULL OR e.created_at >= ?)`,
      [userId, since, since],
    ),
    pool.execute(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(status = 'pending'), 0) AS pending,
         COALESCE(SUM(status = 'approved'), 0) AS approved,
         COALESCE(SUM(status = 'rejected'), 0) AS rejected
       FROM claims
       WHERE user_id = ? AND (? IS NULL OR created_at >= ?)`,
      [userId, since, since],
    ),
  ]);

  const r = reportRows[0] || {};
  const c = claimRows[0] || {};

  return {
    reports: {
      total: num(r.total),
      lost: num(r.lost),
      found: num(r.found),
      responses: num(r.responses),
      unclaimed: num(r.unclaimed),
      pending: num(r.pending),
      resolved: num(r.resolved),
      awaiting: num(r.awaiting),
      rejected: num(r.rejected),
    },
    withdrawn: num((withdrawnRows[0] || {}).total),
    claims: {
      total: num(c.total),
      pending: num(c.pending),
      approved: num(c.approved),
      rejected: num(c.rejected),
    },
  };
}

module.exports = { getStatistics, getUserStatistics, RANGES };