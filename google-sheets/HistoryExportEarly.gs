/**
 * Sunshine Tour: copy the rounds from the old "Traditional" Excel spreadsheets (2013 to 2018)
 * into a CSV file that can be imported into the app's history_rounds table, just like
 * sunshine_history_rounds.csv.
 *
 * It only READS your files. It makes a temporary Google Sheets copy of each Excel file to read it,
 * then puts that copy in the bin. The result is saved as sunshine_early_rounds.csv in your Drive.
 *
 * Names in the old sheets were sometimes shorter ("Walker", "Brown", "Greatley Snr"). The script
 * matches each one to the name used in "Sunshine Tour All Time Appearances", picking the person
 * with the closest number of appearances that year. The Execution log lists every match it made.
 *
 * How to run it (once):
 *   1. Go to https://script.google.com and click "New project".
 *   2. Delete what's there, paste this whole file, click Save.
 *   3. On the left, next to "Services", click +, choose "Drive API", and click Add.
 *   4. Choose "exportEarlyHistory" in the function list at the top and click Run. Allow the permissions.
 *   5. Download sunshine_early_rounds.csv from Google Drive and import it into history_rounds in
 *      Supabase (Table Editor > history_rounds > Insert > Import data from CSV).
 */

const EARLY_FILES = [
  '1-4NR4V2q7QBzC450h6dDrAIbcMMekWP5', // Golf Handicaps Early Years.xls
  '1Od-kRU2MNvh_RTjlCmU8nwp76HIwH7JV', // Golf Handicaps_Earnings 2016.xls
  '1Ri1KLvxTNQs2SAn3GrFQ_nMknEiDkgcg', // Golf Handicaps_Earnings 2017.xls
  '1Qh8HzRHD4NJ-A9GahVjwezIiEuKC_J7U', // Golf Handicaps_Earnings 2018.xls
];
const APPEARANCES_ID = '1dUWOycBXhtcLVCpBwav5wiYq635kZVR2wZdla8Ebipg'; // Sunshine Tour All Time Appearances
const BEFORE = '2019-01-01'; // rounds from 2019 on came from the Charts sheet already
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function exportEarlyHistory() {
  const rounds = [];
  for (const id of EARLY_FILES) {
    const file = DriveApp.getFileById(id);
    const copy = Drive.Files.copy({ name: 'TEMP ' + file.getName(), mimeType: MimeType.GOOGLE_SHEETS }, id);
    try {
      const ss = SpreadsheetApp.openById(copy.id);
      for (const sh of ss.getSheets()) {
        const found = readTab_(sh, file.getName());
        Logger.log(`${file.getName()} / ${sh.getName()}: ${found.length} rounds`);
        rounds.push(...found);
      }
    } finally {
      DriveApp.getFileById(copy.id).setTrashed(true);
    }
  }

  // Match old names to the names used now.
  const apps = readAppearances_();
  const counts = {};
  rounds.forEach((r) => { const k = r.player + '|' + r.season; counts[k] = (counts[k] || 0) + 1; });
  const matched = {};
  rounds.forEach((r) => {
    const k = r.player + '|' + r.season;
    if (!(k in matched)) matched[k] = matchName_(r.player, r.season, counts[k], apps);
    r.oldName = r.player; r.player = matched[k];
  });
  const shown = {};
  Object.keys(matched).sort().forEach((k) => {
    const [old, season] = k.split('|');
    const tag = old === matched[k] ? '' : ` -> ${matched[k]}`;
    const known = apps[matched[k]] ? '' : '   (NOT in All Time Appearances, check this one)';
    if (tag || known) Logger.log(`${season} ${old}${tag}${known}`);
    shown[k] = true;
  });

  const out = new Map();
  rounds.forEach((r) => out.set(r.round_date + '|' + r.player.toLowerCase(), r));
  const head = ['round_date', 'player', 'team', 'course'];
  for (let i = 1; i <= 18; i++) head.push('h' + i);
  head.push('total', 'new_hcap', 'earnings', 'team_win', 'prev_hcap', 'source');
  const rows = [...out.values()].sort((a, b) => a.round_date.localeCompare(b.round_date) || a.player.localeCompare(b.player));
  const lines = [head.join(',')].concat(rows.map((x) =>
    [x.round_date, x.player, '', x.course, ...Array(18).fill(''), x.total, x.new_hcap, x.earnings, false, '', 'Traditional ' + x.season].map(csv_).join(',')));
  const file = DriveApp.createFile('sunshine_early_rounds.csv', lines.join('\n'), MimeType.CSV);
  Logger.log(`Saved ${rows.length} rounds from ${rows[0] && rows[0].round_date} to ${rows.length && rows[rows.length - 1].round_date}.`);
  Logger.log('File: ' + file.getUrl());
}

// One tab: a row of headers with Date / Score / New H'Cap / Earnings repeated for each week,
// then one row per player.
function readTab_(sh, fileName) {
  const values = sh.getDataRange().getValues();
  const text = (v) => String(v).trim().toLowerCase();
  let hr = -1;
  for (let i = 0; i < Math.min(15, values.length); i++) {
    if (values[i].filter((v) => text(v) === 'date').length >= 3) { hr = i; break; }
  }
  if (hr < 0) return [];
  const head = values[hr].map(text);
  const season = yearOf_(sh.getName()) || yearOf_(values.slice(0, hr).map((r) => r.join(' ')).join(' ')) || yearOf_(fileName);
  if (!season) return [];
  const nameCol = Math.max(0, head.findIndex((h) => /tourist|name|player/.test(h)));
  const dateCols = head.map((h, i) => (h === 'date' ? i : -1)).filter((i) => i >= 0);
  const groups = dateCols.map((d, g) => {
    const end = g + 1 < dateCols.length ? dateCols[g + 1] : d + 5;
    const find = (re) => { for (let c = d + 1; c < end; c++) if (re.test(head[c])) return c; return -1; };
    return { d, score: find(/score|pts|points/), hcap: find(/h.?cap/), earn: find(/earn|winn|£/) };
  }).filter((g) => g.score > 0);

  const out = [];
  for (let i = hr + 1; i < values.length; i++) {
    const name = String(values[i][nameCol]).trim();
    if (!name || /tourist|stats|name/i.test(name)) continue;
    let seenNonDec = false;
    for (const g of groups) {
      const raw = String(values[i][g.score]);
      const score = Number(raw.replace(/[^0-9.]/g, ''));
      if (String(values[i][g.score]).trim() === '' || isNaN(score) || score < 5 || score > 60) continue;
      const md = monthDay_(values[i][g.d]);
      if (!md) continue;
      let year = md.year || season;
      if (!md.year && md.m === 12 && !seenNonDec) year = season - 1; // a December round at the start of the season
      if (md.m !== 12) seenNonDec = true;
      const date = `${year}-${String(md.m).padStart(2, '0')}-${String(md.d).padStart(2, '0')}`;
      if (date >= BEFORE) continue;
      out.push({ round_date: date, player: name.replace(/\s+/g, ' '), season, total: score,
        course: raw.includes('*') ? 'Away day' : 'WWGC', // a * against a score marks the away-trip rounds
        new_hcap: g.hcap > 0 ? hcap_(values[i][g.hcap]) : '', earnings: g.earn > 0 ? money_(values[i][g.earn]) : 0 });
    }
  }
  return out;
}

function monthDay_(v) {
  if (v instanceof Date && !isNaN(v)) {
    const y = v.getFullYear();
    return { d: v.getDate(), m: v.getMonth() + 1, year: y >= 2012 && y <= 2019 ? y : null };
  }
  const m = String(v).trim().match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\-\/]*([A-Za-z]{3})/);
  if (!m || !MONTHS[m[2].toLowerCase()]) return null;
  return { d: Number(m[1]), m: MONTHS[m[2].toLowerCase()], year: null };
}
function yearOf_(s) { const m = String(s).match(/\b(201[2-9])\b/); return m ? Number(m[1]) : null; }

function readAppearances_() {
  const v = SpreadsheetApp.openById(APPEARANCES_ID).getSheets()[0].getDataRange().getValues();
  const years = v[0].map((h) => Number(h));
  const apps = {};
  for (let i = 1; i < v.length; i++) {
    const name = String(v[i][1]).trim(); if (!name) continue;
    apps[name] = {};
    years.forEach((y, c) => { if (y > 2000) apps[name][y] = Number(v[i][c]) || 0; });
  }
  return apps;
}

// "Walker" in 2016 -> "Walker,T" (the Walker who played that year); "Brown" -> "Browner"; "Greatley Snr" -> the Greatley with that many games.
function matchName_(old, season, count, apps) {
  const FIXES = { ewan: 'Kent', wurtz: 'Worts' }; // confirmed by Darren
  if (FIXES[old.toLowerCase().trim()]) return FIXES[old.toLowerCase().trim()];
  const norm = (s) => s.toLowerCase().replace(/\b(snr|jnr|sr|jr)\b/g, '').replace(/[^a-z]/g, '');
  const names = Object.keys(apps);
  const exact = names.filter((n) => n.toLowerCase().replace(/[^a-z]/g, '') === old.toLowerCase().replace(/[^a-z]/g, ''));
  if (exact.length === 1 && (apps[exact[0]][season] || 0) > 0) return exact[0];
  const o = norm(old);
  const cands = names.filter((n) => { const x = norm(n); return x === o || x.startsWith(o) || (o.startsWith(x) && x.length >= 4); });
  const played = cands.filter((n) => (apps[n][season] || 0) > 0);
  const pool = played.length ? played : exact.length ? exact : cands;
  if (!pool.length) return old;
  return pool.sort((a, b) => Math.abs((apps[a][season] || 0) - count) - Math.abs((apps[b][season] || 0) - count))[0];
}

function num_(v) { const n = Number(String(v).replace(/[^0-9.\-+]/g, '')); return v === '' || isNaN(n) ? '' : n; }
// A plus handicap ("+1.0") is stored as a negative number, like the app does.
function hcap_(v) { const s = String(v).trim(); const n = num_(s.replace(/^\+/, '')); return n === '' ? '' : s.startsWith('+') ? -n : n; }
function money_(v) { const n = num_(v); return n === '' ? 0 : n; }
function csv_(v) { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
