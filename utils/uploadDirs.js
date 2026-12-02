const path = require("path");

const publicUploadsDir = path.join(__dirname, "..", "public", "uploads");

module.exports = {
  items: process.env.UPLOAD_DIR
    ? path.resolve(process.env.UPLOAD_DIR)
    : path.join(publicUploadsDir, "items"),
  profiles: process.env.PROFILE_UPLOAD_DIR
    ? path.resolve(process.env.PROFILE_UPLOAD_DIR)
    : path.join(publicUploadsDir, "profiles"),
};
