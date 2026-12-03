// routes/matches.js - usapan (text + voice) ng dalawang taong may tugmang lost/found.
//   GET  /matches/:id                      chat page
//   GET  /matches/:id/messages.json        bagong mensahe (auto-refresh)
//   POST /matches/:id/messages             magpadala (text at/o voice)
//   GET  /matches/:id/voice/:messageId     pakinggan ang voice (private, may login check)
const express = require("express");
const fs = require("fs");
const path = require("path");
const router = express.Router();

const matchModel = require("../models/matchModel");
const matchMessageModel = require("../models/matchMessageModel");
const notificationModel = require("../models/notificationModel");
const emailNotifications = require("../utils/emailNotifications");
const { requireLogin } = require("../middleware/auth");
const { voiceUpload, removeFile } = require("../middleware/voiceUpload");
const { UserError } = require("../utils/errors");
const { voice: voiceDir } = require("../utils/uploadDirs");

const upload = voiceUpload();
const VOICE_FILE = /^voice-[a-f0-9]{24}\.(webm|ogg|m4a|mp3|wav)$/;

function notFound(req, res) {
  const isStaff = req.session.user && req.session.user.role === "staff";
  return res
    .status(404)
    .render(isStaff ? "admin/errors/404" : "errors/404", { title: "Not found" });
}

// Hinahanap ang match at sinusuri kung kasali ang user. null = 404.
async function loadMatch(req) {
  const matchId = Number(req.params.id);
  if (!Number.isInteger(matchId) || matchId <= 0) return null;

  const match = await matchModel.findById(matchId);
  const role = match ? matchModel.roleIn(match, req.session.user) : null;

  return match && role ? { match, role } : null;
}

function roleLabel(role) {
  return role === "staff" ? "Staff" : role === "lost_owner" ? "Owner of lost item" : "Finder";
}

// Anong role ng nag-send ng isang mensahe (para sa label).
function senderRole(match, message) {
  if (message.sender_role === "staff") return "staff";
  if (match.lost_user_id !== null && String(message.sender_id) === String(match.lost_user_id)) {
    return "lost_owner";
  }
  if (match.found_user_id !== null && String(message.sender_id) === String(match.found_user_id)) {
    return "finder";
  }
  return "";
}

function toJson(match, viewer, message) {
  const role = senderRole(match, message);
  return {
    id: message.id,
    mine: String(message.sender_id) === String(viewer.id),
    sender_name: message.sender_name || "Former user",
    role_label: role ? roleLabel(role) : "",
    is_staff: role === "staff",
    body: message.body || "",
    has_voice: message.has_voice,
    audio_seconds: message.audio_seconds || 0,
    created_at: new Date(message.created_at).toISOString(),
    time_label: new Date(message.created_at).toLocaleString("en-PH", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Manila",
    }),
  };
}

function flashOrThrow(req, err, next, redirectTo) {
  if (err instanceof UserError) {
    req.flash("error", err.message);
    return redirectTo();
  }
  return next(err);
}

// Chat page
router.get("/:id(\\d+)", requireLogin, async (req, res, next) => {
  try {
    const loaded = await loadMatch(req);
    if (!loaded) return notFound(req, res);

    const { match, role } = loaded;
    const user = req.session.user;
    const isStaff = role === "staff";
    const messages = await matchMessageModel.listMessages(match.id);
    const closed = matchModel.closedReason(match);

    res.render("matches/chat", {
      title: "Match conversation",
      user,
      isStaff,
      match,
      role,
      closed,
      available: messages !== null,
      canSend: messages !== null && !closed,
      messages: (messages || []).map((m) => toJson(match, user, m)),
      bodyMax: matchMessageModel.BODY_MAX,
    });
  } catch (err) {
    next(err);
  }
});

// Auto-refresh: mga mensaheng mas bago kaysa ?after=
router.get("/:id(\\d+)/messages.json", requireLogin, async (req, res, next) => {
  try {
    const loaded = await loadMatch(req);
    if (!loaded) return res.status(404).json({ error: "not_found" });

    const { match } = loaded;
    const user = req.session.user;
    const messages = await matchMessageModel.listMessages(match.id, Number(req.query.after) || 0);

    res.set("Cache-Control", "no-store");
    res.json({
      closed: matchModel.closedReason(match),
      messages: (messages || []).map((m) => toJson(match, user, m)),
    });
  } catch (err) {
    next(err);
  }
});

// Magpadala ng mensahe (text, voice, o pareho)
router.post("/:id(\\d+)/messages", requireLogin, upload, async (req, res, next) => {
  const matchId = Number(req.params.id);
  const backTo = `/matches/${matchId}#chat-end`;
  const wantsJson = req.get("X-Requested-With") === "fetch";

  // Sa fetch (voice recorder), JSON ang sagot; sa normal na form, redirect.
  const done = (ok, message) => {
    if (wantsJson) return res.status(ok ? 200 : 400).json({ ok, message: message || "" });
    if (message) req.flash(ok ? "success" : "error", message);
    return res.redirect(303, backTo);
  };

  const discardVoice = () => {
    if (req.voice) removeFile(path.join(voiceDir, req.voice.file));
  };

  try {
    const loaded = await loadMatch(req);

    if (!loaded) {
      discardVoice();
      return wantsJson ? res.status(404).json({ ok: false, message: "Not found" }) : notFound(req, res);
    }

    const { match, role } = loaded;
    const user = req.session.user;

    if (req.uploadError) return done(false, req.uploadError);

    if (matchModel.closedReason(match)) {
      discardVoice();
      return done(false, "This conversation is closed, so no new messages can be sent.");
    }

    const before = await matchMessageModel.listMessages(match.id);

    try {
      await matchMessageModel.addMessage(match.id, user.id, req.body.body, req.voice || null);
    } catch (err) {
      discardVoice();
      if (err instanceof UserError) return done(false, err.message);
      throw err;
    }

    // Abisuhan ang kausap (hindi ang staff; makikita nila sa item page).
    const recipients = [];
    if (role !== "lost_owner" && match.lost_user_id) {
      recipients.push({ id: match.lost_user_id, itemId: match.lost_id, itemTitle: match.lost_title });
    }
    if (role !== "finder" && match.found_user_id) {
      recipients.push({ id: match.found_user_id, itemId: match.found_id, itemTitle: match.found_title });
    }

    const isFirst = Array.isArray(before) && before.length === 0;

    for (const r of recipients) {
      if (String(r.id) === String(user.id)) continue;

      await notificationModel.createNotification(
        r.id,
        `New match message about '${String(r.itemTitle || "").slice(0, 80)}' from ${user.displayName}${req.voice ? " (voice message)" : ""}.`,
        r.itemId,
        null,
        user.id,
        match.id,
      );

      // Email lang sa unang mensahe ng usapan para hindi ma-spam.
      if (isFirst) {
        emailNotifications.matchMessage({
          userId: r.id,
          itemTitle: r.itemTitle,
          fromName: user.displayName,
          matchId: match.id,
          voice: Boolean(req.voice),
        });
      }
    }

    return done(true);
  } catch (err) {
    discardVoice();
    if (wantsJson) return res.status(500).json({ ok: false, message: "Something went wrong." });
    return flashOrThrow(req, err, next, () => res.redirect(303, backTo));
  }
});

// Pakinggan ang voice message (private; kasali lang sa usapan o staff)
router.get("/:id(\\d+)/voice/:messageId(\\d+)", requireLogin, async (req, res, next) => {
  try {
    const loaded = await loadMatch(req);
    if (!loaded) return notFound(req, res);

    const message = await matchMessageModel.findMessage(
      loaded.match.id,
      Number(req.params.messageId),
    );

    if (!message || !message.audio_file || !VOICE_FILE.test(message.audio_file)) {
      return notFound(req, res);
    }

    const filePath = path.join(voiceDir, message.audio_file);

    if (!fs.existsSync(filePath)) return notFound(req, res);

    res.set({
      "Content-Type": message.audio_mime || "audio/webm",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    });

    // sendFile ang bahala sa Range requests (kailangan ng Safari/iOS sa audio).
    return res.sendFile(filePath, (err) => {
      if (err && !res.headersSent) next(err);
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
