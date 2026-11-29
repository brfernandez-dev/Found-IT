const express = require("express");
const router = express.Router();

const reportModel = require("../models/reportModel");
const { requireLogin } = require("../middleware/auth");

// Statistics for logged-in students: campus-wide totals plus their own activity.
// Staff have the fuller report at /admin/reports.
router.get("/", requireLogin, async (req, res, next) => {
  try {
    const user = req.session.user;

    if (user.role === "staff") {
      return res.redirect(303, "/admin/reports");
    }

    const rangeKey = typeof req.query.range === "string" ? req.query.range : "all";

    const [stats, mine] = await Promise.all([
      reportModel.getStatistics(rangeKey),
      reportModel.getUserStatistics(user.id, rangeKey),
    ]);

    return res.render("pages/statistics", {
      title: "Statistics",
      stats,
      mine,
      ranges: reportModel.RANGES,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;