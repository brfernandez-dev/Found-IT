// middleware/voiceUpload.js - upload ng voice message (field: "voice").
//  * extension galing sa verified MIME type, hindi sa pangalan ng file
//  * sinusuri ang unang bytes ng file, kaya hindi makakalusot ang .exe/.html
//    na pinalitan lang ng pangalan
//  * ang file ay nasa PRIVATE na folder (hindi sa /public)
//  * ang mga problema ay nagiging req.uploadError (friendly message)
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");
const { voice: voiceDir } = require("../utils/uploadDirs");

const MAX_BYTES = 3 * 1024 * 1024; // ~ higit 10 minuto ng opus; limit ang haba sa client (2 min)

// canonical mime -> extension
const MIME_EXT = {
  "audio/webm": ".webm",
  "audio/ogg": ".ogg",
  "audio/mp4": ".m4a",
  "audio/x-m4a": ".m4a",
  "audio/mpeg": ".mp3",
  "audio/wav": ".wav",
  "audio/x-wav": ".wav",
};

const TYPE_MESSAGE = "That voice message format is not supported. Please record again.";

// "audio/webm;codecs=opus" -> "audio/webm"
function baseMime(mime) {
  return String(mime || "").split(";")[0].trim().toLowerCase();
}

function looksLikeAudio(filePath, ext) {
  let fd;
  try {
    fd = fs.openSync(filePath, "r");
    const buf = Buffer.alloc(16);
    const read = fs.readSync(fd, buf, 0, 16, 0);
    if (read < 12) return false;

    if (ext === ".webm") return buf.slice(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    if (ext === ".ogg") return buf.slice(0, 4).toString("ascii") === "OggS";
    if (ext === ".m4a") return buf.slice(4, 8).toString("ascii") === "ftyp";
    if (ext === ".wav") {
      return buf.slice(0, 4).toString("ascii") === "RIFF" && buf.slice(8, 12).toString("ascii") === "WAVE";
    }
    if (ext === ".mp3") {
      return buf.slice(0, 3).toString("ascii") === "ID3" || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
    }
    return false;
  } catch (e) {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function removeFile(filePath) {
  if (filePath) {
    fs.unlink(filePath, (err) => {
      if (err && err.code !== "ENOENT") console.error("Failed to remove a voice file:", err.message);
    });
  }
}

function voiceUpload({ field = "voice", dir = voiceDir } = {}) {
  fs.mkdirSync(dir, { recursive: true });

  const uploader = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, dir),
      filename: (req, file, cb) => {
        const ext = MIME_EXT[baseMime(file.mimetype)];
        cb(null, "voice-" + crypto.randomBytes(12).toString("hex") + ext);
      },
    }),
    limits: { fileSize: MAX_BYTES, files: 1, fields: 10 },
    fileFilter: (req, file, cb) => {
      if (MIME_EXT[baseMime(file.mimetype)]) return cb(null, true);
      const err = new Error(TYPE_MESSAGE);
      err.code = "BAD_VOICE_TYPE";
      return cb(err);
    },
  }).single(field);

  return function handleVoice(req, res, next) {
    uploader(req, res, (err) => {
      if (err) {
        if (err.code === "LIMIT_FILE_SIZE") {
          req.uploadError = "Voice messages must be 3 MB or smaller. Try a shorter recording.";
        } else if (err.code === "BAD_VOICE_TYPE") {
          req.uploadError = TYPE_MESSAGE;
        } else if (err instanceof multer.MulterError) {
          req.uploadError = "The voice message could not be processed. Please try again.";
        } else {
          return next(err);
        }
        if (req.file) removeFile(req.file.path);
        req.file = undefined;
        return next();
      }

      if (req.file) {
        const ext = path.extname(req.file.filename);

        if (!req.file.size || !looksLikeAudio(req.file.path, ext)) {
          removeFile(req.file.path);
          req.file = undefined;
          req.uploadError = "That file is not a valid voice recording.";
          return next();
        }

        req.voice = {
          file: req.file.filename,
          mime: baseMime(MIME_EXT[baseMime(req.file.mimetype)] ? req.file.mimetype : ""),
          seconds: Number(req.body && req.body.duration) || 0,
        };
      }

      return next();
    });
  };
}

module.exports = { voiceUpload, removeFile, looksLikeAudio, MIME_EXT, baseMime, MAX_BYTES };
