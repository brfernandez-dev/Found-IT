const path = require("path");

const defaultUploadDir = path.join(
  __dirname,
  "..",
  "public",
  "uploads",
  "items",
);

module.exports = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : defaultUploadDir;
