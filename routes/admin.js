const notificationModel = require("../models/notificationModel");
const express = require("express");
const router = express.Router();

const itemModel = require("../models/itemModel");
const returnRequestModel = require("../models/returnRequestModel");
const reportModel = require("../models/reportModel");
const mapModel = require("../models/mapModel");
const emailNotifications = require("../utils/emailNotifications");
const { readBoardFilters, boardQueryString } = require("../utils/boardFilters");
const { notifyPossibleMatches } = require("../utils/autoMatch");
const { requireLogin, requireStaff } = require("../middleware/auth");
const { UserError } = require("../utils/errors");
const { statusLabel } = require("../utils/status");

// =====================================================
// ADMIN CAMPUS BOARD
// =====================================================

// Keep the old URL working, but use Campus Board as the main admin page.
router.get("/", requireLogin, requireStaff, (req, res) => {
  const suffix = boardQueryString(req.query);
  return res.redirect(303, "/admin/campus-board" + (suffix ? "?" + suffix : ""));
});

router.get(
  "/campus-board",
  requireLogin,
  (req, res, next) => {
    if (req.session.user.role !== "staff") {
      return res.redirect(303, "/items");
    }
    return next();
  },
  async (req, res, next) => {
    try {
      const filters = readBoardFilters(req.query);

      const [result, counts, awaitingReview, locations] = await Promise.all([
        itemModel.search({ ...filters, pageSize: 20, includeLinkedFound: true }),
        itemModel.counts({ includeLinkedFound: true }),
        itemModel.countPendingReports(),
        itemModel.listLocations(30, { includeLinkedFound: true }),
      ]);

      const pageData = {
        awaitingReview,
        title: "Campus Board",
        items: result.items,
        total: result.total,
        page: result.page,
        pages: result.pages,
        pageSize: result.pageSize,
        counts,
        filters: { ...filters, page: result.page },
        locations,
        statuses: itemModel.STATUSES,
        categories: itemModel.CATEGORIES,
      };

      res.render("admin/campus-board", pageData);
    } catch (err) {
      next(err);
    }
  },
);

router.get("/map", requireLogin, requireStaff, async (req, res, next) => {
  try {
    const data = await mapModel.getMapData();
    res.render("admin/map", { title: "Campus map", data });
  } catch (err) {
    next(err);
  }
});

// Statistical report: counts and trends for staff.
router.get("/reports", requireLogin, requireStaff, async (req, res, next) => {
  try {
    const rangeKey = typeof req.query.range === "string" ? req.query.range : "all";
    const stats = await reportModel.getStatistics(rangeKey);

    res.render("admin/reports", {
      title: "Reports",
      stats,
      ranges: reportModel.RANGES,
      generatedAt: new Date(),
    });
  } catch (err) {
    next(err);
  }
});

// Trash: completed reports retained for 30 days.
router.get("/trash", requireLogin, requireStaff, async (req, res, next) => {
  try {
    const items = await itemModel.listTrash();
    res.render("admin/trash", { title: "Trash", items });
  } catch (err) { next(err); }
});

// =====================================================
// CHANGE ITEM STATUS (unclaimed / claimed)
// "Pending" is automatic: it is set when someone submits a claim.
// =====================================================

router.post(
  "/items/:id(\\d+)/status",
  requireLogin,
  requireStaff,
  async (req, res, next) => {
    const itemId = Number(req.params.id);
    const back = "/items/" + itemId;

    try {
      const status = String(req.body.status || "");
      const item = await itemModel.findByIdIncludingTrash(itemId);

      if (!item) {
        req.flash("error", "Item not found.");
        return res.redirect(303, "/admin/campus-board");
      }

      if (status === "returned") {
        req.flash(
          "error",
          "A claimant must confirm receipt first. Approve their confirmation from Notifications.",
        );
        return res.redirect(303, back);
      }

      const result = await itemModel.updateStatus(
        itemId,
        status,
        req.session.user.id,
      );

      if (!result.changed) {
        req.flash("success", "The status is already " + statusLabel(status) + ".");
        return res.redirect(303, back);
      }

      // Claims that were waiting got closed by this change: tell the claimants.
      for (const claim of result.rejectedClaims) {
       await notificationModel.createNotification(
           claim.user_id,
          `Your claim for '${item.title}' was closed because the report was marked ${statusLabel(status)}.`,
           itemId,
          claim.id,
         req.session.user.id,
      );

      }

      req.flash("success", "Status changed to " + statusLabel(status) + ".");
      return res.redirect(303, back);
    } catch (err) {
      if (err instanceof UserError) {
        req.flash("error", err.message);
        return res.redirect(303, back);
      }
      return next(err);
    }
  },
);

router.post(
  "/claims/:claimId(\\d+)/return-review",
  requireLogin,
  requireStaff,
  async (req, res, next) => {
    const claimId = Number(req.params.claimId);
    const back = "/notifications#pending-return-requests";

    try {
      const decision = String(req.body.decision || "");
      const result = await returnRequestModel.review(
        claimId,
        decision,
        req.session.user.id,
        req.body.note,
      );

      const message =
        decision === "approved"
          ? `Staff approved your return confirmation for '${result.title}'. Your return receipt is ready.`
          : `Staff did not approve the return confirmation for '${result.title}'. Check your claim receipt for details.`;
      await notificationModel.createNotification(
        result.claimantId,
        message,
        result.itemId,
        result.claimId,
        req.session.user.id,
      );

      if (
        decision === "approved" &&
        result.reporterId &&
        String(result.reporterId) !== String(result.claimantId)
      ) {
        await notificationModel.createNotification(
          result.reporterId,
          `The return of '${result.title}' was approved by staff. Thank you for reporting it!`,
          result.itemId,
          result.claimId,
          req.session.user.id,
        );
      }

      for (const claim of result.rejectedClaims) {
        await notificationModel.createNotification(
          claim.user_id,
          `Your claim for '${result.title}' was closed because the return confirmation was approved.`,
          result.itemId,
          claim.id,
          req.session.user.id,
        );
      }

      req.flash(
        "success",
        decision === "approved"
          ? "Return confirmation approved. The item is now marked Returned."
          : "Return confirmation rejected. The item remains Claimed.",
      );
      return res.redirect(303, back);
    } catch (err) {
      if (err instanceof UserError) {
        req.flash("error", err.message);
        return res.redirect(303, back);
      }
      return next(err);
    }
  },
);

// =====================================================
// REVIEW A NEW REPORT (approve = publish on the board, reject = keep hidden)
// =====================================================

router.post(
  "/items/:id(\\d+)/review",
  requireLogin,
  requireStaff,
  async (req, res, next) => {
    const itemId = Number(req.params.id);
    const back = String(req.body.returnTo || "") === "notifications"
      ? "/notifications"
      : "/items/" + itemId;

    try {
      const decision = String(req.body.decision || "");
      const note = String(req.body.note || "").trim();

      const reviewed = await itemModel.reviewReport(
        itemId,
        decision,
        req.session.user.id,
        note,
      );

      const kind = reviewed.type === "lost" ? "lost" : "found";

            // Auto-match: kapag na-approve ang FOUND report, hanapin ang posibleng lost match.
      if (decision === "approved" && reviewed.type === "found") {
        notifyPossibleMatches(itemId);
      }
      // Tell the student who posted it.
      await notificationModel.createNotification(
        reviewed.reporterId,
        decision === "approved"
          ? "Your " + kind + " report '" + reviewed.title + "' was approved. It is now on the campus board."
          : "Your " + kind + " report '" + reviewed.title + "' was rejected." +
              (reviewed.note ? " Reason: " + reviewed.note : ""),
        itemId,
        null,
        req.session.user.id,
      );

      // Email the student too (does not wait, and never blocks the review).
      emailNotifications.reportReviewed({
        userId: reviewed.reporterId,
        decision,
        kind,
        title: reviewed.title,
        note: reviewed.note,
        itemId,
      });

      req.flash(
        "success",
        decision === "approved"
          ? "Report approved and published to the campus board."
          : "Report rejected. The student was notified.",
      );

      return res.redirect(303, back);
    } catch (err) {
      if (err instanceof UserError) {
        req.flash("error", err.message);
        return res.redirect(303, back);
      }
      return next(err);
    }
  },
);

// =====================================================
// REVIEW CLAIM
// =====================================================

router.post(
  "/claims/:claimId(\\d+)/review",
  requireLogin,
  requireStaff,
  async (req, res, next) => {
    try {
      const claimId = Number(req.params.claimId);
      const decision = String(req.body.decision || "");

      if (decision !== "approved" && decision !== "rejected") {
        req.flash("error", "Invalid claim decision.");

        return res.redirect(303, "/admin/campus-board");
      }

      // One transaction: claim + item + timeline change together.
      const reviewed = await itemModel.reviewClaim(
        claimId,
        decision,
        req.session.user.id,
      );

      // Notify the claimant about the decision
      await notificationModel.createNotification(
        reviewed.claimantId,
        "Your claim for '" + reviewed.title + "' was " + decision + ".",
        reviewed.itemId,
        claimId,
        req.session.user.id, // sender = the reviewing admin
      );

      // Email the claimant: approved = the item is ready to be picked up.
      emailNotifications.claimDecision({
        userId: reviewed.claimantId,
        decision,
        title: reviewed.title,
        itemId: reviewed.itemId,
      });

      if (reviewed.completed) {
        await notificationModel.notifyStaff(
          "Claim approved for '" + reviewed.title + "'. After handover, mark it as returned from Trash to record the handover and update the claimant's receipt.",
          reviewed.itemId,
          claimId,
          null,
          req.session.user.id,
        );
      }

      req.flash(
        "success",
        decision === "approved"
          ? "Claim approved. After you hand over the item, open the report from Trash and mark it Returned to record the handover."
          : "Claim rejected. The item is available for another claim.",
      );

      return res.redirect(303, "/admin/campus-board");
    } catch (err) {
      // Only show messages we wrote; anything else is a real bug -> 500 page.
      if (err instanceof UserError) {
        req.flash("error", err.message);

        return res.redirect(303, "/admin/campus-board");
      }

      return next(err);
    }
  },
);

module.exports = router;