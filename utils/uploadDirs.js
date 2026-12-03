const path = require("path");

const publicUploadsDir = path.join(__dirname, "..", "public", "uploads");

module.exports = {
  items: process.env.UPLOAD_DIR
    ? path.resolve(process.env.UPLOAD_DIR)
    : path.join(publicUploadsDir, "items"),
  profiles: process.env.PROFILE_UPLOAD_DIR
    ? path.resolve(process.env.PROFILE_UPLOAD_DIR)
    : path.join(publicUploadsDir, "profiles"),
  // Voice messages are PRIVATE: this folder is NOT inside /public and is never
  // served statically. Files are only streamed through /matches/:id/voice/...
  // after checking that the viewer is part of that conversation.
  voice: process.env.VOICE_UPLOAD_DIR
    ? path.resolve(process.env.VOICE_UPLOAD_DIR)
    : path.join(__dirname, "..", "private-uploads", "voice"),
};
