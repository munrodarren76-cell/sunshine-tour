/**
 * Sunshine Tour: copy every past round out of "Sunshine Tour (Charts) 2026" into a CSV file
 * that can be imported into the app's history_rounds table.
 *
 * It only READS the Charts spreadsheet. It doesn't change it. The CSV is saved as a new file
 * in the top of your Google Drive.
 *
 * How to run it (once):
 *   1. Go to https://script.google.com and click "New project".
 *   2. Delete what's there, paste this whole file, click Save.
 *   3. Choose "exportHistory" in the function list at the top and click Run. Allow the permissions it asks for.
 *   4. When it finishes, open Google Drive: there's a file called sunshine_history_rounds.csv.
 *      Download it (right click > Download).
 *   5. In Supabase: Table Editor > history_rounds > Insert > Import data from CSV, and pick that file.
 */

const CHARTS_ID = '1EwcIZ8r9DyEMEOOr8JQeZFVoXUQxragvomkAx0P75Ds'; // Sunshine Tour (Charts) 2026
const HOLE_DATA_FROM = '2020-09-03'; // first round with points for each hole (DataCleansed)
const APP_FROM = '2026-11-01';       // rounds from here on are entered in the app, so leave them out

function exportHistory() {
  const ss = SpreadsheetApp.openById(CHARTS_ID);
  const out = new Map(); // "date|player" -> row, so nobody appears twice on one day
  let skipped = 0;

  // Rounds before 3 September 2020: totals only.
  // HistoricData columns: Date, Tourist, Course, Total, New HCap, Earnings
  const hist = ss.getSheetByName('HistoricData');
  hist.getRange(2, 1, hist.getLastRow() - 1, 6).getValues().forEach((r) => {
    const date = toIsoDate_(r[0]); const player = String(r[1]).trim();
    if (!date || !player || r[3] === '' || isNaN(Number(r[3]))) { if (r[0] !== '' || r[1] !== '') skipped++; return; }
    if (date >= HOLE_DATA_FROM || date >= APP_FROM) return;
    out.set(date + '|' + player.toLowerCase(), {
      round_date: date, player, team: '', course: String(r[2] || 'WWGC').trim(), holes: [],
      total: Number(r[3]), new_hcap: num_(r[4]), earnings: money_(r[5]), team_win: false, prev_hcap: '', source: 'HistoricData',
    });
  });

  // From 3 September 2020: points on each hole.
  // DataCleansed columns: Round Date, Name, Team, Course, 1..18, Total, New HCap, Earnings, Team Win, Previous Hcap
  const dc = ss.getSheetByName('DataCleansed');
  dc.getRange(2, 1, dc.getLastRow() - 1, 27).getValues().forEach((r) => {
    const date = toIsoDate_(r[0]); const player = String(r[1]).trim();
    if (!date || !player) { if (r[0] !== '' || r[1] !== '') skipped++; return; }
    if (date >= APP_FROM) return;
    const holes = r.slice(4, 22).map((x) => (x === '' || isNaN(Number(x)) ? null : Number(x)));
    const complete = holes.every((x) => x !== null);
    const total = r[22] !== '' && !isNaN(Number(r[22])) ? Number(r[22]) : complete ? holes.reduce((a, b) => a + b, 0) : null;
    if (total === null) { skipped++; return; }
    out.set(date + '|' + player.toLowerCase(), {
      round_date: date, player, team: String(r[2] || '').trim(), course: String(r[3] || 'WWGC').trim(), holes: complete ? holes : [],
      total, new_hcap: num_(r[23]), earnings: money_(r[24]), team_win: Number(r[25]) > 0, prev_hcap: num_(r[26]), source: 'DataCleansed',
    });
  });

  const head = ['round_date', 'player', 'team', 'course'];
  for (let i = 1; i <= 18; i++) head.push('h' + i);
  head.push('total', 'new_hcap', 'earnings', 'team_win', 'prev_hcap', 'source');
  const rows = [...out.values()].sort((a, b) => a.round_date.localeCompare(b.round_date) || a.player.localeCompare(b.player));
  const lines = [head.join(',')].concat(rows.map((x) => {
    const holes = x.holes.length ? x.holes : Array(18).fill('');
    return [x.round_date, x.player, x.team, x.course, ...holes, x.total, x.new_hcap, x.earnings, x.team_win, x.prev_hcap, x.source].map(csv_).join(',');
  }));

  const file = DriveApp.createFile('sunshine_history_rounds.csv', lines.join('\n'), MimeType.CSV);
  const withHoles = rows.filter((x) => x.holes.length).length;
  Logger.log(`Saved ${rows.length} rounds (${withHoles} with hole-by-hole points, ${rows[0] && rows[0].round_date} to ${rows.length && rows[rows.length - 1].round_date}). Skipped ${skipped} rows that had no date, name or total.`);
  Logger.log('File: ' + file.getUrl());
}

// Dates come through as real dates, or as text like 06/08/26 or 06/08/2026 (day first).
function toIsoDate_(v) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, 'Europe/London', 'yyyy-MM-dd');
  const m = String(v).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}
function num_(v) { const n = Number(String(v).replace(/[^0-9.\-]/g, '')); return v === '' || isNaN(n) ? '' : n; }
function money_(v) { const n = num_(v); return n === '' ? 0 : n; }
function csv_(v) { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
