// routes/auth.js - register, login, logout
const express = require('express');
const bcrypt = require('bcrypt');
const router = express.Router();
const userModel = require('../models/userModel');
const { safeNext } = require('../utils/safeRedirect');
const { DOMAIN_ERROR, isAllowedEmail } = require('../utils/emailDomain');
const passwordResetModel = require('../models/passwordResetModel');
const emailNotifications = require('../utils/emailNotifications');
const { appUrl } = require('../utils/mailer');
 
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);
 
router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('auth/login', { title: 'Log in', next: safeNext(req.query.next, '') });
});
 
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const nextUrl = safeNext(req.body.next, '');
    const errors = [];
 
    if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) {
      errors.push('A valid email is required.');
    }
    // Only require *something* here: accounts made under older, shorter
    // password rules must still be able to log in.
    if (typeof password !== 'string' || password.length === 0) {
      errors.push('Password is required.');
    }
 
    if (errors.length) {
      req.flash('error', errors.join(' '));
      return res.status(400).render('auth/login', { title: 'Log in', next: nextUrl });
    }
 
    const normalised = email.trim().toLowerCase();
    const user = await userModel.findByEmail(normalised);
 
    // Only @my.cspc.edu.ph may log in. Existing staff accounts are exempt so
    // admins with other addresses are not locked out.
    if (!isAllowedEmail(normalised) && !(user && user.role === 'staff')) {
      req.flash('error', DOMAIN_ERROR);
      return res.status(400).render('auth/login', { title: 'Log in', next: nextUrl });
    }
 
    const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
 
    if (!user || !ok) {
      req.flash('error', 'Incorrect email or password.');
      return res.status(401).render('auth/login', { title: 'Log in', next: nextUrl });
    }
 
    const sessionUser = {
      id: user.id,
      email: user.email,
      displayName: user.display_name,
      profileImage: user.profile_image,
      role: user.role,
    };
 
    // New session id on login prevents session fixation.
    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.user = sessionUser;
      req.session.save((saveErr) => {
        if (saveErr) return next(saveErr);
        return res.redirect(303, nextUrl || (sessionUser.role === 'staff' ? '/admin' : '/items'));
      });
    });
  } catch (err) {
    next(err);
  }
});
 
router.get('/signup', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('auth/signup', { title: 'Sign up' });
});
 
router.post('/signup', async (req, res, next) => {
  try {
    const { email, password, confirm, displayName } = req.body;
    const errors = [];
 
    const name = typeof displayName === 'string' ? displayName.trim() : '';
    if (name.length < 2) errors.push('Name is too short.');
    if (name.length > 100) errors.push('Name is too long.');
    if (typeof email !== 'string' || !EMAIL_RE.test(email.trim()) || email.length > 255) {
      errors.push('A valid email is required.');
    }
    if (typeof email === 'string' && EMAIL_RE.test(email.trim()) && !isAllowedEmail(email)) {
      errors.push(DOMAIN_ERROR);
    }
    if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
      errors.push(`Password must be at least ${MIN_PASSWORD} characters.`);
    }
    // bcrypt only uses the first 72 bytes; refuse longer ones instead of silently truncating.
    if (typeof password === 'string' && Buffer.byteLength(password) > 72) {
      errors.push('Password is too long (72 characters maximum).');
    }
    if (password !== confirm) errors.push('Passwords do not match.');
 
    if (errors.length) {
      req.flash('error', errors.join(' '));
      return res.status(400).render('auth/signup', { title: 'Sign up' });
    }
 
    const normalised = email.trim().toLowerCase();
    if (await userModel.findByEmail(normalised)) {
      req.flash('error', 'That email is already registered.');
      return res.status(409).render('auth/signup', { title: 'Sign up' });
    }
 
    const hash = await bcrypt.hash(password, 12);
    try {
      await userModel.create({ email: normalised, passwordHash: hash, displayName: name });
    } catch (err) {
      // Two sign-ups with the same email at the same instant: the UNIQUE index wins.
      if (err && err.code === 'ER_DUP_ENTRY') {
        req.flash('error', 'That email is already registered.');
        return res.status(409).render('auth/signup', { title: 'Sign up' });
      }
      throw err;
    }
 
    req.flash('success', 'Your account has been created. Please log in.');
    return res.redirect(303, '/login');
  } catch (err) {
    next(err);
  }
});
 
// ---- Forgot / reset password (link sent by email) --------------------------
const TOKEN_RE = /^[a-f0-9]{64}$/;

function resetUnavailable(req, res, err) {
  console.error('Password reset is unavailable:', err.message);
  req.flash('error', 'Password reset is not available right now. Please try again later.');
  return res.redirect(303, '/login');
}

router.get('/forgot-password', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('auth/forgot-password', { title: 'Forgot password' });
});

router.post('/forgot-password', async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';

    if (!EMAIL_RE.test(email) || email.length > 255) {
      req.flash('error', 'Please enter a valid email address.');
      return res.status(400).render('auth/forgot-password', { title: 'Forgot password' });
    }

    const user = await userModel.findByEmail(email);

    // Same answer whether or not the email exists, so nobody can use this
    // form to find out who has an account.
    if (
      user &&
      (isAllowedEmail(email) || user.role === 'staff') &&
      !(await passwordResetModel.recentlyRequested(user.id))
    ) {
      const token = await passwordResetModel.create(user.id);
      const emailSent = await emailNotifications.passwordReset({
        email: user.email,
        name: user.display_name,
        link: appUrl() + '/reset-password/' + token,
        minutes: passwordResetModel.EXPIRY_MINUTES,
      });
      if (!emailSent) {
        console.error('Password reset email delivery failed.');
        await passwordResetModel.invalidate(token);
      }
    }

    req.flash(
      'success',
      "If that email is registered, a reset link will be sent. Please check your inbox and spam folder; if it doesn't arrive, contact support."
    );
    return res.redirect(303, '/login');
  } catch (err) {
    if (err && err.code === 'ER_NO_SUCH_TABLE') return resetUnavailable(req, res, err);
    return next(err);
  }
});

router.get('/reset-password/:token', async (req, res, next) => {
  try {
    const token = String(req.params.token || '');
    const valid = TOKEN_RE.test(token) && (await passwordResetModel.findValid(token));

    if (!valid) {
      req.flash('error', 'That reset link is invalid or has expired. Please request a new one.');
      return res.redirect(303, '/forgot-password');
    }

    return res.render('auth/reset-password', { title: 'Choose a new password', token });
  } catch (err) {
    if (err && err.code === 'ER_NO_SUCH_TABLE') return resetUnavailable(req, res, err);
    return next(err);
  }
});

router.post('/reset-password/:token', async (req, res, next) => {
  try {
    const token = String(req.params.token || '');
    const valid = TOKEN_RE.test(token) && (await passwordResetModel.findValid(token));

    if (!valid) {
      req.flash('error', 'That reset link is invalid or has expired. Please request a new one.');
      return res.redirect(303, '/forgot-password');
    }

    const { password, confirm } = req.body;
    const errors = [];

    if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
      errors.push(`Password must be at least ${MIN_PASSWORD} characters.`);
    }
    if (typeof password === 'string' && Buffer.byteLength(password) > 72) {
      errors.push('Password is too long (72 characters maximum).');
    }
    if (password !== confirm) errors.push('Passwords do not match.');

    if (errors.length) {
      req.flash('error', errors.join(' '));
      return res.status(400).render('auth/reset-password', { title: 'Choose a new password', token });
    }

    const hash = await bcrypt.hash(password, 12);
    await userModel.updatePasswordHash(valid.user_id, hash);
    await passwordResetModel.closeAllForUser(valid.user_id);

    req.flash('success', 'Your password was changed. Please log in with your new password.');
    return res.redirect(303, '/login');
  } catch (err) {
    if (err && err.code === 'ER_NO_SUCH_TABLE') return resetUnavailable(req, res, err);
    return next(err);
  }
});

router.post('/logout', (req, res, next) => {
  const userId = req.session.user && req.session.user.id;
  if (userId) {
    // Best effort: drop off the "Online now" list right away.
    userModel.clearLastSeen(userId).catch(() => {});
  }
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('connect.sid');
    return res.redirect(303, '/');
  });
});
 
module.exports = router;