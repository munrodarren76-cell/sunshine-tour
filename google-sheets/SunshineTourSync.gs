/**
 * Sunshine Tour: copy the app's data into this Google Sheet.
 *
 * Set up once:
 *   1. Create a Google Sheet called "Sunshine Tour 2027 (charts)".
 *   2. Extensions > Apps Script. Delete what's there, paste this whole file, click Save.
 *   3. Choose "setup" in the function list at the top and click Run. Allow the permissions it asks for.
 * After that the sheet refreshes itself every hour, and there's a "Sunshine Tour" menu
 * in the sheet with "Refresh now".
 *
 * It only reads from the app. Changes made in this sheet don't go back into the app.
 */

const SUPABASE_URL = 'https://xfkxauhaenazqfazwkrb.supabase.co';
const SUPABASE_KEY = 'sb_publishable_fa64Vf3vvLFyVCezTmjkiQ_VMCPt6CM';
const SEASON_FROM = '2026-11-11'; // 2027 season: 1 December 2026 to 10 November 2027 (anything after 10 November 2026 counts)
const SEASON_TO = '2027-11-10';

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Sunshine Tour').addItem('Refresh now', 'refresh').addToUi();
}

function setup() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('refresh').timeBased().everyHours(1).create();
  refresh();
}

function fetchTable_(table, query) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const res = UrlFetchApp.fetch(`${SUPABASE_URL}/rest/v1/${table}?${query || 'select=*'}`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, Range: `${from}-${from + 999}` },
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() >= 300) throw new Error(`${table}: ${res.getContentText()}`);
    const page = JSON.parse(res.getContentText());
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

function writeSheet_(name, rows) {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.clearContents();
  if (rows.length) sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  sh.setFrozenRows(1);
}

// Group letters follow tee-time order (1st tee before 10th at the same time), as in the app.
function letter_(ev, slot) {
  const n = ev.groups + (ev.groups_10 || 0);
  const order = Array.from({ length: n }, (_, s) => s).sort((a, b) =>
    teeLabel_(ev, a).slice(0, 5).localeCompare(teeLabel_(ev, b).slice(0, 5)) || (a >= ev.groups) - (b >= ev.groups) || a - b);
  return 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.charAt(order.indexOf(slot));
}
function teeLabel_(ev, slot) {
  const tenth = slot >= ev.groups;
  const [h, m] = ((tenth && ev.first_tee_10) || ev.first_tee).split(':').map(Number);
  const mins = h * 60 + m + (tenth ? slot - ev.groups : slot) * ev.interval_min;
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')} (${tenth ? '10th' : '1st'} tee)`;
}

function refresh() {
  const players = fetchTable_('players', 'select=*&order=name');
  const events = fetchTable_('events', `select=*&event_date=gte.${SEASON_FROM}&event_date=lte.${SEASON_TO}`);
  const ids = events.map((e) => e.id);
  const inEvents = ids.length ? `event_id=in.(${ids.join(',')})` : 'event_id=eq.-1';
  const scores = fetchTable_('scores', `select=*&${inEvents}`);
  const bookings = fetchTable_('bookings', `select=*&${inEvents}`);
  const results = fetchTable_('results', `select=*&${inEvents}`);

  const P = {}; players.forEach((p) => (P[p.id] = p));
  const E = {}; events.forEach((e) => (E[e.id] = e));
  const B = {}; bookings.forEach((b) => (B[b.event_id + ':' + b.player_id] = b));
  const R = {}; results.forEach((r) => (R[r.event_id + ':' + r.player_id] = r));

  const head = ['Date', 'Name', 'Team', 'Tee time', 'Course'];
  for (let i = 1; i <= 18; i++) head.push(String(i));
  head.push('Total', 'Previous Hcap', 'New HCap', 'Earnings', 'Skins', 'Team Win', 'Event', 'Note');
  const data = scores.map((s) => {
    const ev = E[s.event_id], b = B[s.event_id + ':' + s.player_id], r = R[s.event_id + ':' + s.player_id];
    return [new Date(ev.event_date + 'T12:00:00'), P[s.player_id] ? P[s.player_id].name : '', b && b.slot != null ? letter_(ev, b.slot) : '',
      b && b.slot != null ? teeLabel_(ev, b.slot) : '', ev.course, ...s.holes, s.total,
      r ? r.prev_hcap : '', r ? r.new_hcap : '', r ? Number(r.earnings) : '', r ? r.skins : '', r ? (r.team_win ? 1 : 0) : '', ev.title || '', r && r.note ? r.note : ''];
  }).sort((a, b) => a[0] - b[0] || String(a[1]).localeCompare(String(b[1])));
  writeSheet_('DataCleansed', [head, ...data]);

  // One row per hole per round, like the Data_Hole tab.
  const holes = [['Date', 'Name', 'Team', 'Course', 'Hole', 'Score']];
  data.forEach((r) => { for (let i = 0; i < 18; i++) holes.push([r[0], r[1], r[2], r[4], i + 1, r[5 + i]]); });
  writeSheet_('Data_Hole', holes);

  writeSheet_('Players', [['Name', 'Handicap', 'Active'], ...players.map((p) => [p.name, Number(p.handicap), p.active ? 'Yes' : 'No'])]);
  writeSheet_('Events', [['Date', 'Title', 'Course', 'Status', 'Bookings', 'Scores'],
    ...events.sort((a, b) => a.event_date.localeCompare(b.event_date)).map((e) => [new Date(e.event_date + 'T12:00:00'), e.title || '', e.course, e.status,
      bookings.filter((b) => b.event_id === e.id).length, scores.filter((s) => s.event_id === e.id).length])]);
  SpreadsheetApp.getActive().toast(`Updated: ${data.length} rounds`, 'Sunshine Tour');
}
