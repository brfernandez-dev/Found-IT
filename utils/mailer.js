// utils/mailer.js - sends email through Nodemailer (SMTP).
//
// Email is a bonus on top of the in-app notifications, so nothing in here may
// ever break a page: sendMail never throws and resolves to true/false.
//
// Set these in .env (see .env.example):
//   SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM, APP_URL
//
// If SMTP is not configured, the email is printed in the server console in
// development (handy for testing the password-reset link without a mail account).

let nodemailer = null;
try {
  nodemailer = require('nodemailer');
} catch (err) {
  nodemailer = null; // package not installed yet: run `npm install nodemailer`
}

let transporter = null;
let warnedMissing = false;

function isConfigured() {
  return Boolean(nodemailer && process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function getTransporter() {
  if (transporter) return transporter;

  const port = Number(process.env.SMTP_PORT) || 587;
  const secure =
    process.env.SMTP_SECURE !== undefined
      ? String(process.env.SMTP_SECURE).toLowerCase() === 'true'
      : port === 465;

  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transporter;
}

// Public base URL used for links inside emails.
function appUrl() {
  const base = process.env.APP_URL || 'http://localhost:' + (process.env.PORT || 3000);
  return base.replace(/\/+$/, '');
}

function cleanSubject(subject) {
  return String(subject || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
}

async function sendMail({ to, subject, html, text }) {
  if (!to) return false;

  if (!isConfigured()) {
    if (!warnedMissing) {
      warnedMissing = true;
      console.warn(
        nodemailer
          ? 'Email is off: set SMTP_HOST, SMTP_USER and SMTP_PASS in .env to send real emails.'
          : 'Email is off: run `npm install nodemailer` and set the SMTP_* values in .env.'
      );
    }
    if (process.env.NODE_ENV !== 'production') {
      console.log('\n--- EMAIL (not sent: SMTP not configured) ---');
      console.log('To:     ' + to);
      console.log('Subject: ' + cleanSubject(subject));
      console.log(text || '');
      console.log('---------------------------------------------\n');
    }
    return false;
  }

  try {
    await getTransporter().sendMail({
      from: process.env.MAIL_FROM || '"Found IT!" <' + process.env.SMTP_USER + '>',
      to,
      subject: cleanSubject(subject),
      text,
      html,
    });
    return true;
  } catch (err) {
    console.error('Email could not be sent to ' + to + ':', err.message);
    return false;
  }
}

module.exports = { sendMail, isConfigured, appUrl };