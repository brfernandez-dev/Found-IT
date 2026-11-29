// utils/autoMatch.js - kapag may bagong (published) FOUND report, hanapin ang
// mga LOST report na posibleng tugma at i-notify ang mga may-ari.
// Tawagin nang walang await. Hindi nito mapipigilan ang pag-post/pag-approve.
const matchModel = require("../models/matchModel");
const notificationModel = require("../models/notificationModel");
const emailNotifications = require("./emailNotifications");
const { scoreMatch, MAX_DAYS_APART } = require("./matcher");

const MAX_NOTIFICATIONS_PER_FOUND = 5; // iwas spam

function clip(text, max) {
  const s = String(text || "").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

async function notifyPossibleMatches(foundItemId) {
  try {
    const found = await matchModel.findPublishedFound(foundItemId);
    if (!found) return { notified: 0 };

    const candidates = await matchModel.findLostCandidates(found, MAX_DAYS_APART);

    const matches = candidates
      .map((lost) => ({
        lost,
        result: scoreMatch(
          { title: lost.title, description: lost.description, category: lost.category, location: lost.location, date: lost.date_reported },
          { title: found.title, description: found.description, category: found.category, location: found.location, date: found.date_reported },
        ),
      }))
      .filter((m) => m.result.isMatch)
      .sort((a, b) => b.result.score - a.result.score)
      .slice(0, MAX_NOTIFICATIONS_PER_FOUND);

    let notified = 0;

    for (const { lost, result } of matches) {
      const isNew = await matchModel.recordMatch(lost.id, found.id, result.score);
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

    return { notified };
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