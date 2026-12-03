// utils/emailNotifications.js - the emails Found IT! sends.
//
// Each function is "fire and forget": call it without await. It looks up the
// person's email, builds the message and sends it, and any failure is only
// logged, so a mail problem can never break approving a report or a claim.
const userModel = require('../models/userModel');
const { sendMail, appUrl } = require('./mailer');

function esc(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// One branded layout for every email (navy header, white card).
function layout({ heading, paragraphs, buttonText, buttonUrl, footnote }) {
  const body = paragraphs
    .map((p) => '<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#334155;">' + p + '</p>')
    .join('');

  const button = buttonUrl
    ? '<p style="margin:22px 0 6px;"><a href="' + esc(buttonUrl) + '" style="display:inline-block;padding:12px 22px;' +
      'background:#1766b1;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:15px;">' +
      esc(buttonText) + '</a></p>'
    : '';

  return (
    '<!doctype html><html><body style="margin:0;padding:24px;background:#f4f8fc;font-family:Segoe UI,Roboto,Arial,sans-serif;">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">' +
    '<table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">' +
    '<tr><td style="background:#092e59;padding:20px 28px;color:#ffffff;font-size:20px;font-weight:800;">Found IT! ' +
    '<span style="font-size:11px;font-weight:600;letter-spacing:.12em;opacity:.8;">CSPC LOST &amp; FOUND</span></td></tr>' +
    '<tr><td style="padding:28px;">' +
    '<h1 style="margin:0 0 16px;font-size:21px;color:#0f172a;">' + esc(heading) + '</h1>' +
    body + button +
    (footnote ? '<p style="margin:20px 0 0;font-size:12px;line-height:1.5;color:#64748b;">' + footnote + '</p>' : '') +
    '</td></tr></table>' +
    '<p style="margin:14px 0 0;font-size:11px;color:#94a3b8;">Camarines Sur Polytechnic Colleges · Nabua, Camarines Sur</p>' +
    '</td></tr></table></body></html>'
  );
}

function plain(lines, buttonUrl) {
  return lines.concat(buttonUrl ? ['', buttonUrl] : []).join('\n');
}

async function emailUser(userId, build) {
  try {
    const user = await userModel.findById(userId);
    if (!user || !user.email) return false;
    const mail = build(user);
    return await sendMail({ to: user.email, ...mail });
  } catch (err) {
    console.error('Email notification failed:', err.message);
    return false;
  }
}

function itemLink(itemId) {
  return appUrl() + '/items/' + Number(itemId);
}

// 1. A staff member approved or rejected the student's new report.
function reportReviewed({ userId, decision, kind, title, note, itemId }) {
  const approved = decision === 'approved';
  return emailUser(userId, (user) => {
    const heading = approved ? 'Your report was approved' : 'Your report was not approved';
    const paragraphs = [
      'Hi ' + esc(user.display_name) + ',',
      approved
        ? 'Your ' + esc(kind) + ' report <strong>' + esc(title) + '</strong> was approved and is now on the campus board.'
        : 'Your ' + esc(kind) + ' report <strong>' + esc(title) + '</strong> was reviewed but not approved.' +
          (note ? ' Reason: ' + esc(note) : ''),
    ];
    const url = approved ? itemLink(itemId) : appUrl() + '/items/new';
    return {
      subject: approved ? 'Your report was approved: ' + title : 'Your report was not approved: ' + title,
      html: layout({ heading, paragraphs, buttonText: approved ? 'View your report' : 'Submit a new report', buttonUrl: url }),
      text: plain(
        ['Hi ' + user.display_name + ',',
         approved
           ? 'Your ' + kind + ' report "' + title + '" was approved and is now on the campus board.'
           : 'Your ' + kind + ' report "' + title + '" was not approved.' + (note ? ' Reason: ' + note : '')],
        url
      ),
    };
  });
}

// 2a. Someone sent a claim for an item the student found (email the finder).
function claimOnYourItem({ userId, title, itemId }) {
  return emailUser(userId, (user) => {
    const url = itemLink(itemId);
    return {
      subject: 'Someone claimed the item you found: ' + title,
      html: layout({
        heading: 'A claim was submitted',
        paragraphs: [
          'Hi ' + esc(user.display_name) + ',',
          'Someone submitted a claim for the item you reported: <strong>' + esc(title) + '</strong>. Staff will review it, and you will be notified of the result.',
        ],
        buttonText: 'View the item',
        buttonUrl: url,
      }),
      text: plain(['Hi ' + user.display_name + ',', 'Someone submitted a claim for your found item "' + title + '". Staff will review it.'], url),
    };
  });
}

// 2b. Confirmation to the person who submitted the claim.
function claimReceived({ userId, title, claimId }) {
  return emailUser(userId, (user) => {
    const url = appUrl() + '/items/claims/' + Number(claimId) + '/receipt';
    return {
      subject: 'We received your claim: ' + title,
      html: layout({
        heading: 'Your claim was received',
        paragraphs: [
          'Hi ' + esc(user.display_name) + ',',
          'We received your claim for <strong>' + esc(title) + '</strong>. Our staff will review it and email you once there is a decision.',
        ],
        buttonText: 'View your claim receipt',
        buttonUrl: url,
      }),
      text: plain(['Hi ' + user.display_name + ',', 'We received your claim for "' + title + '". Staff will review it shortly.'], url),
    };
  });
}

// 3. Staff approved the claim: the item is ready to be picked up.
// Rejected claims get a short, kind notice instead.
function claimDecision({ userId, decision, title, itemId }) {
  const approved = decision === 'approved';
  return emailUser(userId, (user) => {
    const place = process.env.PICKUP_LOCATION || 'the campus Lost and Found desk';
    const url = itemLink(itemId);
    const paragraphs = approved
      ? [
          'Hi ' + esc(user.display_name) + ',',
          'Good news! Your claim for <strong>' + esc(title) + '</strong> was approved. The item is ready to be picked up at <strong>' + esc(place) + '</strong>.',
          'Please bring your school ID so staff can confirm it is yours.',
        ]
      : [
          'Hi ' + esc(user.display_name) + ',',
          'Your claim for <strong>' + esc(title) + '</strong> was not approved. If you think this is a mistake, you can contact the staff or submit a new claim with more details.',
        ];
    return {
      subject: approved ? 'Ready for pick-up: ' + title : 'Your claim was not approved: ' + title,
      html: layout({
        heading: approved ? 'Your item is ready for pick-up' : 'Your claim was not approved',
        paragraphs,
        buttonText: 'Open in Found IT!',
        buttonUrl: url,
      }),
      text: plain(
        ['Hi ' + user.display_name + ',',
         approved
           ? 'Your claim for "' + title + '" was approved. It is ready to be picked up at ' + place + '. Please bring your school ID.'
           : 'Your claim for "' + title + '" was not approved.'],
        url
      ),
    };
  });
}

// 4. May posibleng match ang nawalang item ng student (auto-match).
function possibleMatch({ userId, lostTitle, foundTitle, foundLocation, foundItemId }) {
  return emailUser(userId, (user) => {
    const url = itemLink(foundItemId);
    const where = foundLocation ? ' sa <strong>' + esc(foundLocation) + '</strong>' : '';
    return {
      subject: 'May posibleng match ang nawala mong item: ' + lostTitle,
      html: layout({
        heading: 'May posibleng match ang nawala mong item!',
        paragraphs: [
          'Hi ' + esc(user.display_name) + ',',
          'May nag-report ng nakitang item na mukhang tugma sa nawala mong <strong>' + esc(lostTitle) + '</strong>: <strong>' + esc(foundTitle) + '</strong>' + where + '.',
          'Tingnan ang detalye at kung sa iyo ito, mag-submit ng claim. Maaaring hindi ito eksaktong tugma, kaya i-check muna ang litrato at description.',
        ],
        buttonText: 'Tingnan ang nakitang item',
        buttonUrl: url,
      }),
      text: plain(
        ['Hi ' + user.display_name + ',',
         'May posibleng match ang nawala mong item! Ang "' + lostTitle + '" mo ay mukhang tugma sa nakitang "' + foundTitle + '"' + (foundLocation ? ' sa ' + foundLocation : '') + '.',
         'Tingnan at mag-claim kung sa iyo ito.'],
        url
      ),
    };
  });
}

// 4b. May nag-post ng nawalang item na mukhang tugma sa nakita ng student.
function possibleOwner({ userId, foundTitle, lostTitle, foundItemId }) {
  return emailUser(userId, (user) => {
    const url = itemLink(foundItemId);
    return {
      subject: 'May posibleng may-ari ng nakita mong item: ' + foundTitle,
      html: layout({
        heading: 'May posibleng may-ari ang nakita mong item!',
        paragraphs: [
          'Hi ' + esc(user.display_name) + ',',
          'May nag-report ng nawalang item na mukhang tugma sa nakita mong <strong>' + esc(foundTitle) + '</strong>: <strong>' + esc(lostTitle) + '</strong>.',
          'Buksan ang item para tingnan ang detalye at kausapin ang may-ari sa message box o voice message. Maaaring hindi ito eksaktong tugma, kaya i-verify muna.',
        ],
        buttonText: 'Tingnan ang posibleng match',
        buttonUrl: url,
      }),
      text: plain(
        ['Hi ' + user.display_name + ',',
         'May nag-report ng nawalang item na mukhang tugma sa nakita mong "' + foundTitle + '": "' + lostTitle + '".',
         'Buksan ang item para kausapin ang may-ari.'],
        url
      ),
    };
  });
}

// 4c. Bagong mensahe sa usapan ng match.
function matchMessage({ userId, itemTitle, fromName, matchId, voice }) {
  return emailUser(userId, (user) => {
    const url = appUrl() + '/matches/' + Number(matchId);
    return {
      subject: 'Bagong mensahe tungkol sa: ' + itemTitle,
      html: layout({
        heading: 'May bagong mensahe ka',
        paragraphs: [
          'Hi ' + esc(user.display_name) + ',',
          esc(fromName) + (voice ? ' ay nagpadala ng voice message' : ' ay nagpadala ng mensahe') + ' tungkol sa <strong>' + esc(itemTitle) + '</strong>.',
        ],
        buttonText: 'Buksan ang usapan',
        buttonUrl: url,
      }),
      text: plain(['Hi ' + user.display_name + ',', fromName + ' sent you a message about "' + itemTitle + '".'], url),
    };
  });
}

// Password reset link (the caller already has the person's email and name).
async function passwordReset({ email, name, link, minutes }) {
  try {
    return await sendMail({
      to: email,
      subject: 'Reset your Found IT! password',
      html: layout({
        heading: 'Reset your password',
        paragraphs: [
          'Hi ' + esc(name) + ',',
          'We received a request to reset your Found IT! password. Click the button below to choose a new one. The link works for ' + Number(minutes) + ' minutes and can be used once.',
        ],
        buttonText: 'Choose a new password',
        buttonUrl: link,
        footnote: 'If you did not ask for this, you can ignore this email. Your password will stay the same.',
      }),
      text: plain(
        ['Hi ' + name + ',',
         'We received a request to reset your Found IT! password. Open this link to choose a new one (valid for ' + minutes + ' minutes, one use):',
         '',
         link,
         '',
         'If you did not ask for this, ignore this email.'],
        null
      ),
    });
  } catch (err) {
    console.error('Password reset email failed:', err.message);
    return false;
  }
}

module.exports = { reportReviewed, claimOnYourItem, claimReceived, claimDecision, possibleMatch, possibleOwner, matchMessage, passwordReset };