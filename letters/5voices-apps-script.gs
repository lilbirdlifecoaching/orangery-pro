/**
 * Orangery Letters: 5 Voices → newsletter
 *
 * Watches this Gmail account for GiANT's "5 Voices Assessment Completion"
 * emails and adds each person to the Orangery Letters list. Each email is
 * labelled "Added to Orangery Letters" once handled, so nobody is added twice.
 * People who have unsubscribed are never re-added (the Worker checks).
 * Each person's voice order is sent too, so their welcome email can include a
 * short synopsis of their results.
 *
 * Setup (once):
 *   1. Project Settings (gear icon) → Script properties → Add property:
 *        Property: INGEST_TOKEN   Value: the key in letters/5voices-key.txt
 *   2. Back in the Editor, pick "setup" in the function menu and click Run.
 *      Approve the permissions Google asks for (Gmail + connect to an external service).
 * After that it runs by itself every 15 minutes.
 *
 * Once, after updating this script: pick "backfillVoiceOrders" and click Run.
 * It records the voice order for people already on the list. It never adds
 * anyone or sends any email.
 */

var LETTERS_URL = 'https://orangery-letters.cwwq46sn7m.workers.dev/ingest';
var LABEL_NAME = 'Added to Orangery Letters';
var SEARCH = 'from:no-reply@mail.giantos.com subject:"Assessment Completion" -label:added-to-orangery-letters';

function setup() {
  token_(); // fails early with a clear message if the key isn't set
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'addNewAssessmentTakers') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('addNewAssessmentTakers').timeBased().everyMinutes(15).create();
  addNewAssessmentTakers();
  Logger.log('Set up. It will now check every 15 minutes.');
}

function addNewAssessmentTakers() {
  var label = GmailApp.getUserLabelByName(LABEL_NAME) || GmailApp.createLabel(LABEL_NAME);
  var threads = GmailApp.search(SEARCH, 0, 50);
  if (!threads.length) return;

  var people = [];
  var seen = {};
  threads.forEach(function (thread) {
    thread.getMessages().forEach(function (message) {
      var person = parseCompletion_(message);
      if (person && !seen[person.email]) {
        seen[person.email] = true;
        people.push(person);
      }
    });
  });

  if (people.length) {
    var response = UrlFetchApp.fetch(LETTERS_URL, {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + token_() },
      payload: JSON.stringify({ people: people, source: '5 Voices assessment' }),
      muteHttpExceptions: true
    });
    if (response.getResponseCode() !== 200) {
      // Leave the emails unlabelled so the next run tries again.
      throw new Error('Orangery Letters said ' + response.getResponseCode() + ': ' + response.getContentText().slice(0, 200));
    }
    Logger.log('Sent ' + people.length + ' → ' + response.getContentText());
  }

  threads.forEach(function (thread) { thread.addLabel(label); });
}

// Pulls "Dave Smith - dave@example.com" from the CUSTOMER line of a GiANT email.
function parseCompletion_(message) {
  var body = message.getPlainBody() || '';
  var match = body.match(/CUSTOMER[\s\S]{0,40}?\n\s*([^\n]*?)\s*[-–]\s*<?([A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i);
  var name = match ? match[1].trim() : '';
  var email = match ? match[2] : '';

  if (!email) {
    // Fallback: first address in the email that isn't GiANT's or this account's.
    var me = Session.getActiveUser().getEmail().toLowerCase();
    var all = body.match(/[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
    email = all.filter(function (e) { e = e.toLowerCase(); return e.indexOf('giantos.com') === -1 && e !== me; })[0] || '';
    var subject = message.getSubject().match(/Completion for (.+)$/i);
    name = subject ? subject[1].trim() : '';
  }
  return email ? { email: email.toLowerCase(), name: name, voiceOrder: voiceOrder_(body) } : null;
}

// Records voice orders for everyone already on the list, from all past
// GiANT emails (labelled or not). Adds no one and sends nothing.
function backfillVoiceOrders() {
  var query = 'from:no-reply@mail.giantos.com subject:"Assessment Completion"';
  var people = [];
  var seen = {};
  for (var start = 0; start < 500; start += 100) {
    var threads = GmailApp.search(query, start, 100);
    if (!threads.length) break;
    threads.forEach(function (thread) {
      thread.getMessages().forEach(function (message) {
        var person = parseCompletion_(message);
        if (person && person.voiceOrder && !seen[person.email]) {
          seen[person.email] = true;
          people.push(person);
        }
      });
    });
  }
  if (!people.length) { Logger.log('No voice orders found in GiANT emails.'); return; }
  var response = UrlFetchApp.fetch(LETTERS_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token_() },
    payload: JSON.stringify({ people: people, updateOnly: true }),
    muteHttpExceptions: true
  });
  Logger.log('Found ' + people.length + ' voice orders → ' + response.getResponseCode() + ' ' + response.getContentText());
}

// The person's voice order from the RESULTS part of the email, e.g.
// "Pioneer,Connector,Guardian,Creative,Nurturer". '' if it can't be found.
var VOICE_RE_ = /nurturer|creative|guardian|connector|pioneer/gi;
function voiceOrder_(body) {
  var section = '';
  // GiANT writes it as "RESULTS" then "Pioneer / Connector / Guardian / ..." then "View".
  var results = body.match(/RESULTS\s+([\s\S]{0,200}?)(?:\n\s*View|$)/i);
  if (results) section = results[1];
  else {
    // No RESULTS heading: use the first line that names at least three voices.
    section = body.split('\n').filter(function (line) { return (line.match(VOICE_RE_) || []).length >= 3; })[0] || '';
  }
  var found = [];
  (section.match(VOICE_RE_) || []).forEach(function (v) {
    v = v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();
    if (found.indexOf(v) === -1 && found.length < 5) found.push(v);
  });
  return found.join(',');
}

function token_() {
  var token = PropertiesService.getScriptProperties().getProperty('INGEST_TOKEN');
  if (!token) throw new Error('Add INGEST_TOKEN under Project Settings → Script properties first.');
  return token.trim();
}
