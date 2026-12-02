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

// A report counts as "recovered" at the first moment a claim was approved or
// staff marked the item as claimed/returned. The returned event type is new;
// its legacy status_changed message is included for existing timeline rows.
const RECOVERY_MESSAGES = [
  "The item was marked as claimed.",
  "The item was marked as returned.",
];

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

// Average is null when there is nothing to average, so the page can show "-".
function minutesOrNull(value) {
  return value === null || value === undefined ? null : Math.round(Number(value));
}

function buildRecovery(r) {
  const count = num(r.total);

  return {
    count,
    avgMinutes: count ? minutesOrNull(r.avg_minutes) : null,
    fastestMinutes: count ? minutesOrNull(r.min_minutes) : null,
    slowestMinutes: count ? minutesOrNull(r.max_minutes) : null,
    lostAvgMinutes: minutesOrNull(r.lost_avg),
    foundAvgMinutes: minutesOrNull(r.found_avg),
    buckets: [
      { label: "Under 1 day", total: num(r.b1) },
      { label: "1-3 days", total: num(r.b2) },
      { label: "3-7 days", total: num(r.b3) },
      { label: "1-4 weeks", total: num(r.b4) },
      { label: "Over 1 month", total: num(r.b5) },
    ],
  };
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
    [recoveryRows],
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
    // Time from posting a report to its recovery, for recovered reports that
    // have a recorded date. Reports from before timelines existed are skipped.
    pool.execute(
      `SELECT
         COUNT(*) AS total,
         AVG(t.minutes) AS avg_minutes,
         MIN(t.minutes) AS min_minutes,
         MAX(t.minutes) AS max_minutes,
         AVG(CASE WHEN t.item_type = 'lost' THEN t.minutes END) AS lost_avg,
         AVG(CASE WHEN t.item_type = 'found' THEN t.minutes END) AS found_avg,
         COALESCE(SUM(t.minutes < 1440), 0) AS b1,
         COALESCE(SUM(t.minutes >= 1440 AND t.minutes < 4320), 0) AS b2,
         COALESCE(SUM(t.minutes >= 4320 AND t.minutes < 10080), 0) AS b3,
         COALESCE(SUM(t.minutes >= 10080 AND t.minutes < 43200), 0) AS b4,
         COALESCE(SUM(t.minutes >= 43200), 0) AS b5
       FROM (
         SELECT i.item_type,
                GREATEST(0, TIMESTAMPDIFF(MINUTE, i.created_at, r.recovered_at)) AS minutes
         FROM items i
         JOIN (
           SELECT item_id, MIN(created_at) AS recovered_at
           FROM item_events
           WHERE event_type = 'claim_approved'
              OR event_type = 'item_returned'
              OR (event_type = 'status_changed' AND message IN (?, ?))
           GROUP BY item_id
         ) r ON r.item_id = i.id
         WHERE ${IN_SCOPE}
           AND i.status IN ('claimed', 'returned')
           AND (? IS NULL OR i.created_at >= ?)
       ) t`,
      [RECOVERY_MESSAGES[0], RECOVERY_MESSAGES[1], since, since],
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
    recovery: buildRecovery(recoveryRows[0] || {}),
  };
}

module.exports = { getStatistics, RANGES };