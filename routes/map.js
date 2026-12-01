const express = require("express");
const router = express.Router();
const mapModel = require("../models/mapModel");

// Campus map page (same visibility as the campus board)
router.get("/", async (req, res, next) => {
  try {
    const data = await mapModel.getMapData();
    res.render("map/index", { title: "Campus map", data });
  } catch (err) {
    next(err);
  }
});

// Live data for the pins; the page polls this every 30 seconds
router.get("/data", async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await mapModel.getMapData());
  } catch (err) {
    next(err);
  }
});

module.exports = router;