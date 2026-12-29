/**
 * StrollGrid website forms (strollgrid.com): "Join the list" and "Add your restaurant".
 *
 *   Join the list        emails the team the person's email and ZIP code, and sends the person a confirmation.
 *   Add your restaurant  emails the team everything the restaurant filled in. Replying to that email writes back to the restaurant.
 *
 * It runs in Daniel's Google account as a web app, so the emails come from daniel@strollgrid.com. Nothing is stored anywhere
 * else: the list is these emails.
 *
 * Who gets the form answers: gems@strollgrid.com, the address Daniel and Tony share, plus a copy straight to Daniel (before this
 * version, written Dec 29, 2026, they went to Daniel alone). The direct copy is on purpose. Gmail keeps out of your inbox whatever
 * your own account sends to a group or an alias you belong to (it shows only in Sent and All Mail), and this script sends as
 * Daniel: without the copy, Tony would get the form answers and Daniel would stop seeing them.
 *
 * Two ways of sending, on purpose:
 *   The emails to the team go through MailApp (Google's mail service for scripts).
 *   The confirmation goes through GmailApp, which sends it from Daniel's own Gmail like an email he writes himself. It is the only
 *   email that leaves strollgrid.com, and on a new Google Workspace account Google stops MailApp's email to outside addresses:
 *   with MailApp the confirmation sat in Sent and never arrived, while the emails to Daniel did (Dec 10, 2026). Don't move it
 *   back to MailApp.
 *
 * Setup (once): paste this file into a new project at script.google.com, run checkSetup, then
 * Deploy > New deployment > Web app, "Execute as: Me", "Who has access: Anyone", and send the Web app URL to the website team.
 * After any change to this file: run checkSetup again (Google asks for permission if the change needs a new one), then
 * Deploy > Manage deployments > edit > Version: New version > Deploy (the URL stays the same; "New deployment" would make a new one).
 */

const TEAM = "gems@strollgrid.com";         // the team's shared address: the one on the website, and where replies to the confirmation go
const OWNER = "daniel@strollgrid.com";      // the Google account this script runs in
const ANSWERS_TO = TEAM + ", " + OWNER;     // who gets the form answers: the shared address, and the owner directly (see the note above)
const SENDER_NAME = "StrollGrid";           // the name the confirmation comes from
const TIME_ZONE = "America/Denver";
const MAX_PER_HOUR = 150;                   // a guard against floods: more submissions than this in one hour are turned away
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ZIP_RE = /^\d{5}$/;


/** Run this from the editor after pasting the file (pick checkSetup at the top, click Run): Google asks for permission to send
 *  email as you and to use your Gmail, then you get two test emails, one for each way of sending. */
function checkSetup() {
  const next = "First setup: Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone. Then send the Web app URL " +
    "to the website team.\n" +
    "After an update: Deploy > Manage deployments > edit (the pencil) > Version: New version > Deploy. The URL stays the same.";
  MailApp.sendEmail(ANSWERS_TO, "StrollGrid website forms: ready (1 of 2)",
    "The StrollGrid website forms can email you the sign-ups and the restaurant requests.\n\n" + next);
  GmailApp.sendEmail(ANSWERS_TO, "StrollGrid website forms: ready (2 of 2)",
    "The StrollGrid website forms can send the confirmation through your Gmail.\n\n" + next, { name: SENDER_NAME });
  console.log("Two test emails sent to " + ANSWERS_TO + ". Emails this account can still send today: " + MailApp.getRemainingDailyQuota());
}


/** The website sends each form here. It answers {"ok": true}, or {"ok": false, "problem": "..."} so the page can say it didn't go through. */
function doPost(e) {
  let data;
  try {
    data = JSON.parse((e && e.postData && e.postData.contents) || "{}");
  } catch (err) {
    return reply_("bad request");
  }
  try {
    if (!underHourlyLimit_()) return reply_("busy");
    if (data.form === "stroller") return reply_(joinList_(data));
    if (data.form === "restaurant") return reply_(addRestaurant_(data));
    return reply_("unknown form");
  } catch (err) {
    console.error(err);
    return reply_("error");
  }
}


/** Opening the Web app URL in a browser shows that it's running. */
function doGet() {
  return ContentService.createTextOutput("The StrollGrid website forms are running.");
}


// ---------------------------------------------------------------- Join the list
function joinList_(d) {
  const email = oneLine_(d.email, 254).toLowerCase();
  const zip = oneLine_(d.zip, 5);
  if (!EMAIL_RE.test(email) || !ZIP_RE.test(zip)) return "check the email and ZIP code";
  const key = "list:" + email;
  if (sentRecently_(key)) return "";        // the same address a moment ago (a double click or a retry): no second email
  const inValley = d.where !== "outside";

  MailApp.sendEmail({
    to: ANSWERS_TO,
    subject: "StrollGrid sign-up: " + email + " (" + zip + ")",
    body: [
      "Someone joined the list on the StrollGrid website.",
      "",
      "Email: " + email,
      "ZIP code: " + zip + (inValley ? " (in the Salt Lake Valley)" : " (outside the Salt Lake Valley)"),
      "Form: " + (d.spot === "bottom" ? "bottom of the page" : "top of the page"),
      "Sent: " + now_(),
      "",
      "They were sent a confirmation from this address.",
    ].join("\n"),
  });

  // Through Gmail itself, not MailApp: this is the one email that goes to an outside address (see the note at the top).
  const c = confirmation_(zip, inValley);
  GmailApp.sendEmail(email, c.subject, c.text, { htmlBody: c.html, name: SENDER_NAME, replyTo: TEAM });
  markSent_(key);
  return "";
}


/** The confirmation, in the website's words: the card on the page says the same. */
function confirmation_(zip, inValley) {
  const paras = [
    "Thanks for joining the StrollGrid list.",
    "StrollGrid is a live map of the hidden gems and hole-in-the-wall spots near you that can seat you now, with a perk waiting " +
      "when you walk in.",
    inValley
      ? "We'll email you when StrollGrid opens near " + zip + ". The first 150 people on the list get the app early, so if you're " +
        "one of them, you'll hear from us sooner."
      : "StrollGrid starts in the Salt Lake Valley, Utah. We'll email you again only if it comes to " + zip + ".",
  ];
  const off = "mailto:" + TEAM + "?subject=" + encodeURIComponent("Unsubscribe") +
    "&body=" + encodeURIComponent("Please take me off the StrollGrid list.");
  const text = paras.join("\n\n") + "\n\nStrollGrid\n\n" +
    "Didn't sign up, or changed your mind? Reply to this email with \"unsubscribe\" and we'll take you off the list.\n";
  const p = 'style="margin: 0 0 16px;"';
  const html =
    '<div style="font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Helvetica, Arial, sans-serif; font-size: 16px; ' +
    'line-height: 24px; color: #1E242C; max-width: 520px;">' +
    paras.map(function (t) { return "<p " + p + ">" + esc_(t) + "</p>"; }).join("") +
    '<p style="margin: 24px 0 0; font-weight: 700;">StrollGrid</p>' +
    '<p style="margin: 32px 0 0; font-size: 13px; line-height: 20px; color: #62666C;">Didn\'t sign up, or changed your mind? ' +
    '<a href="' + off + '" style="color: #C8422D;">Unsubscribe</a></p></div>';
  return { subject: "You're on the StrollGrid list", text: text, html: html };
}


// ---------------------------------------------------------------- Add your restaurant
function addRestaurant_(d) {
  const name = oneLine_(d.name, 100);
  const venue = oneLine_(d.venue, 120);
  const email = oneLine_(d.email, 254).toLowerCase();
  const phone = oneLine_(d.phone, 40);
  const zip = oneLine_(d.zip, 5);
  const question = manyLines_(d.question, 3000);
  if (!name || !venue || !EMAIL_RE.test(email) || !ZIP_RE.test(zip)) return "check the form";
  const key = "venue:" + email + "|" + venue.toLowerCase();
  if (sentRecently_(key)) return "";
  const inValley = d.where !== "outside";

  MailApp.sendEmail({
    to: ANSWERS_TO,
    replyTo: email,
    subject: "StrollGrid restaurant: " + venue + " (" + name + ")",
    body: [
      "A restaurant wrote in through the StrollGrid website. Reply to this email to write back to them.",
      "",
      "Name: " + name,
      "Restaurant: " + venue,
      "Email: " + email,
      "Phone: " + (phone || "not given"),
      "ZIP code: " + zip + (inValley ? " (in the Salt Lake Valley)" : " (outside the Salt Lake Valley)"),
      "Question: " + (question || "none"),
      "Sent: " + now_(),
      "",
      "What the website told them: " + (inValley
        ? "\"We'll write to " + email + " with answers to your questions and what happens next. Nothing is signed up and nothing is charged.\""
        : "\"We'll write to " + email + " if StrollGrid comes to " + zip + ". Nothing is signed up and nothing is charged.\""),
    ].join("\n"),
  });
  markSent_(key);
  return "";
}


// ---------------------------------------------------------------- helpers
function reply_(problem) {
  return ContentService.createTextOutput(JSON.stringify(problem ? { ok: false, problem: problem } : { ok: true }))
    .setMimeType(ContentService.MimeType.JSON);
}

function oneLine_(v, max) {
  return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
}

function manyLines_(v, max) {
  return String(v == null ? "" : v).replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, max);
}

function esc_(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function now_() {
  return Utilities.formatDate(new Date(), TIME_ZONE, "EEE MMM d, yyyy 'at' h:mm a") + " (Utah time)";
}

/** True if the same form was emailed in the last 10 minutes (then it isn't emailed again). Marked only once the emails went out,
 *  so a send that failed can be tried again. */
function sentRecently_(key) {
  return !!CacheService.getScriptCache().get(key);
}

function markSent_(key) {
  CacheService.getScriptCache().put(key, "1", 600);
}

/** Counts submissions per hour; false once MAX_PER_HOUR is reached. */
function underHourlyLimit_() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return true;      // can't count right now: let it through rather than lose a sign-up
  try {
    const cache = CacheService.getScriptCache();
    const key = "count:" + Utilities.formatDate(new Date(), "UTC", "yyyyMMddHH");
    const n = Number(cache.get(key) || 0);
    if (n >= MAX_PER_HOUR) return false;
    cache.put(key, String(n + 1), 3700);
    return true;
  } finally {
    lock.releaseLock();
  }
}
