/**
 * Sunshine Tour: email the organiser when a player books in or cancels.
 *
 * Set up once:
 *   1. Go to https://script.new, delete what's there, paste this whole file and click Save.
 *   2. Choose "setup" in the function list at the top and click Run. Allow the permissions it asks for.
 * A test email arrives straight away. After that it looks for changes every 5 minutes.
 *
 * Keep it in a project of its own: running "setup" in SunshineTourSync.gs removes that project's timers.
 * It only reads from the app. To stop the emails, choose "stop" and click Run.
 */

const SEND_TO = ''; // blank sends to the Google account running this; or put another address between the quotes
const SUPABASE_URL = 'https://xfkxauhaenazqfazwkrb.supabase.co';
const SUPABASE_KEY = 'sb_publishable_fa64Vf3vvLFyVCezTmjkiQ_VMCPt6CM';
const APP_URL = 'https://munrodarren76-cell.github.io/sunshine-tour/';

function setup() {
  stop();
  check_(true); // remember who is already booked in, without emailing about them
  ScriptApp.newTrigger('checkBookings').timeBased().everyMinutes(5).create();
  send_('Sunshine Tour alerts are working', "You'll get an email like this when a player books in or cancels.");
}

function stop() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
}

function checkBookings() {
  check_(false);
}

function check_(quiet) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return; // the last check is still running
  try {
    const store = PropertiesService.getScriptProperties();
    const today = Utilities.formatDate(new Date(), 'Europe/London', 'yyyy-MM-dd');
    const events = fetch_(`events?select=*&event_date=gte.${today}&order=event_date`);
    const bookings = events.length ? fetch_(`bookings?select=event_id,player_id,slot&event_id=in.(${events.map((e) => e.id).join(',')})&order=id`) : [];
    let names = null;

    events.forEach((ev) => {
      const key = `event_${ev.id}`;
      const before = JSON.parse(store.getProperty(key) || '{}'); // player id -> tee time slot
      const now = {};
      bookings.filter((b) => b.event_id === ev.id).forEach((b) => (now[b.player_id] = b.slot));
      const added = Object.keys(now).filter((p) => !(p in before));
      const gone = Object.keys(before).filter((p) => !(p in now));
      if (!quiet && added.length + gone.length) {
        if (!names) {
          names = {};
          fetch_('players?select=id,name').forEach((p) => (names[p.id] = p.name));
        }
        const name = (p) => names[p] || 'A player';
        const lines = [...added.map((p) => `${name(p)} has booked in: ${teeLabel_(ev, now[p])}`),
          ...gone.map((p) => `${name(p)} has cancelled (was ${teeLabel_(ev, before[p])})`)];
        const count = Object.keys(now).length;
        const day = Utilities.formatDate(new Date(`${ev.event_date}T12:00:00Z`), 'Europe/London', 'EEE d MMM');
        send_(lines.length === 1 ? lines[0] : `${lines.length} booking changes for ${day}`,
          `${lines.join('\n')}\n\n${ev.title || ev.course}, ${day}\n${count} ${count === 1 ? 'player' : 'players'} booked in\n\n${APP_URL}#/e/${ev.id}/signup`);
      }
      store.setProperty(key, JSON.stringify(now)); // only after the email has gone, so a failure is tried again
    });

    const current = events.map((e) => `event_${e.id}`);
    store.getKeys().filter((k) => k.startsWith('event_') && !current.includes(k)).forEach((k) => store.deleteProperty(k));
  } finally {
    lock.releaseLock();
  }
}

function send_(subject, body) {
  MailApp.sendEmail({ to: SEND_TO || Session.getEffectiveUser().getEmail(), subject, body, name: 'Sunshine Tour' });
}

function fetch_(path) {
  const res = UrlFetchApp.fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_KEY }, muteHttpExceptions: true });
  if (res.getResponseCode() >= 300) throw new Error(`${path}: ${res.getContentText()}`);
  return JSON.parse(res.getContentText());
}

function teeLabel_(ev, slot) {
  if (slot == null) return 'any time';
  const tenth = slot >= ev.groups;
  const [h, m] = ((tenth && ev.first_tee_10) || ev.first_tee).split(':').map(Number);
  const mins = h * 60 + m + (tenth ? slot - ev.groups : slot) * ev.interval_min;
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')} (${tenth ? '10th' : '1st'} tee)`;
}
