// utils/autoMatch.js - two-way auto-match.
//   * Bagong (published) FOUND report -> hanapin ang mga LOST report na tugma.
//   * Bagong (published) LOST report  -> hanapin ang mga FOUND report na tugma.
// Naka-notify ang magkabilang panig, at puwede na silang mag-usap sa /matches/:id.
// Tawagin nang walang await. Hindi nito mapipigilan ang pag-post/pag-approve.
const matchModel = require("../models/matchModel");
const notificationModel = require("../models/notificationModel");
const emailNotifications = require("./emailNotifications");
const { scoreMatch, MAX_DAYS_APART } = require("./matcher");

const MAX_NOTIFICATIONS_PER_ITEM = 5; // iwas spam

function clip(text, max) {
  const s = String(text || "").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

function asScoreInput(row) {
  return {
    title: row.title,
    description: row.description,
    category: row.category,
    location: row.location,
    date: row.date_reported,
  };
}

function rank(candidates, build) {
  return candidates
    .map((other) => ({ other, result: build(other) }))
    .filter((m) => m.result.isMatch)
    .sort((a, b) => b.result.score - a.result.score)
    .slice(0, MAX_NOTIFICATIONS_PER_ITEM);
}

// Bagong found item: ang mga lost owner (at ang nakakita) ay mabibigyan ng abiso.
async function matchNewFound(found) {
  const candidates = await matchModel.findLostCandidates(found, MAX_DAYS_APART);
  const matches = rank(candidates, (lost) => scoreMatch(asScoreInput(lost), asScoreInput(found)));

  let notified = 0;

  for (const { other: lost, result } of matches) {
    const { isNew } = await matchModel.recordMatch(lost.id, found.id, result.score);
    if (!isNew) continue; // naka-notify na dati

    const message = clip(
      "May posibleng match ang nawala mong item! Ang '" + clip(lost.title, 50) +
        "' mo ay mukhang tugma sa nakitang '" + clip(found.title, 50) + "'" +
        (found.location ? " sa " + clip(found.location, 40) : "") + ".",
      255,
    );

    // Bubukas ang notification sa FOUND item para makita at ma-claim agad.
    await notificationModel.createNotification(lost.reporter_id, message, found.id, null, null);

    emailNotifications.possibleMatch({
      userId: lost.reporter_id,
      lostTitle: lost.title,
      foundTitle: found.title,
      foundLocation: found.location,
      foundItemId: found.id,
    });

    notified += 1;
  }

  // Isang abiso lang sa nakakita, kahit ilan ang match.
  if (notified > 0 && found.reporter_id) {
    await notificationModel.createNotification(
      found.reporter_id,
      clip(
        "May " + notified + " nawalang item na posibleng tugma sa nakita mong '" +
          clip(found.title, 50) + "'. Puwede mo silang kausapin sa item page.",
        255,
      ),
      found.id,
      null,
      null,
    );
  }

  return { notified };
}

// Bagong lost item: ang may-ari ay makakakita agad ng mga posibleng nakita na.
async function matchNewLost(lost) {
  const candidates = await matchModel.findFoundCandidates(lost, MAX_DAYS_APART);
  const matches = rank(candidates, (found) => scoreMatch(asScoreInput(lost), asScoreInput(found)));

  let notified = 0;
  let best = null;

  for (const { other: found, result } of matches) {
    const { isNew } = await matchModel.recordMatch(lost.id, found.id, result.score);
    if (!isNew) continue;

    if (!best) best = found;

    // Sa nakakita: may nag-post ng nawalang item na mukhang tugma sa nakita niya.
    if (found.reporter_id) {
      await notificationModel.createNotification(
        found.reporter_id,
        clip(
          "May nag-post ng nawalang item na mukhang tugma sa nakita mong '" +
            clip(found.title, 50) + "': '" + clip(lost.title, 50) + "'.",
          255,
        ),
        found.id,
        null,
        null,
      );

      emailNotifications.possibleOwner({
        userId: found.reporter_id,
        foundTitle: found.title,
        lostTitle: lost.title,
        foundItemId: found.id,
      });
    }

    notified += 1;
  }

  // Sa may-ari ng nawala: isang abiso, bubukas sa lost item page (nandun ang mga match).
  if (notified > 0 && lost.reporter_id) {
    await notificationModel.createNotification(
      lost.reporter_id,
      clip(
        "May " + notified + " nakitang item na posibleng tugma sa nawala mong '" +
          clip(lost.title, 50) + "'. Tingnan at kausapin ang nakakita.",
        255,
      ),
      lost.id,
      null,
      null,
    );

    emailNotifications.possibleMatch({
      userId: lost.reporter_id,
      lostTitle: lost.title,
      foundTitle: best.title,
      foundLocation: best.location,
      foundItemId: best.id,
    });
  }

  return { notified };
}

async function notifyPossibleMatches(itemId) {
  try {
    const found = await matchModel.findPublishedFound(itemId);
    if (found) return await matchNewFound(found);

    const lost = await matchModel.findPublishedLost(itemId);
    if (lost) return await matchNewLost(lost);

    return { notified: 0 };
  } catch (err) {
    if (matchModel.isMissingTable(err)) {
      console.warn("Auto-match skipped: run sql/migrations/010_item_matches.sql first.");
    } else {
      console.error("Auto-match failed:", err.message);
    }
    return { notified: 0 };
  }
}

module.exports = { notifyPossibleMatches };
