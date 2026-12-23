// The weekly post-event write-up, built from the event's results in Darren's usual order:
// intro (weather, funny moments, theme), team game, individual, skins, handicap changes, sign-off.
// Pure text only, so it is easy to check and change. The page that uses it is in app.js.

const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const listAnd = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

// "Walker,P" -> "P Walker", "Brown,Al" -> "Al Brown", "Dufosee" -> "Dufosee".
export function displayName(name) {
  const [surname, first] = String(name || '?').split(',').map((s) => s.trim());
  return first ? `${first} ${surname}` : surname;
}

// The whole-number handicap players play off, rounding .5 up as the society does.
const whole = (x) => Math.floor(Number(x) + 0.5);
const showWhole = (x) => (whole(x) < 0 ? `+${-whole(x)}` : String(whole(x)));
const showExact = (x) => (Number(x) < 0 ? `+${Math.abs(Number(x)).toFixed(1)}` : Number(x).toFixed(1));

// Shots a player gets on a hole: playing handicap h, stroke index si. Plus handicaps give
// shots back on the easiest holes.
export function shotsOn(h, si) {
  if (h >= 0) return Math.floor(h / 18) + (si <= h % 18 ? 1 : 0);
  return si > 18 + h ? -1 : 0;
}

// "4-point birdie", worked out from the points, the hole's par and stroke index and the
// player's handicap. "4-pointer" if the course card isn't there.
// `shown` is the points to quote, if not `pts` (e.g. one-shot skins points); null for just the score.
export function holeScore(pts, { par, si, hcap, shown = pts } = {}) {
  if (!par || !si || hcap == null || !pts) return `${shown ?? pts}-pointer`;
  const gross = par + 2 + shotsOn(whole(hcap), si) - pts;
  pts = shown;
  if (gross === 1) return shown == null ? 'hole in one' : `${pts}-point hole in one`;
  const names = { '-3': 'albatross', '-2': 'eagle', '-1': 'birdie', 0: 'par', 1: 'bogey', 2: 'double bogey' };
  if (shown == null) return names[gross - par] || `${gross} on a par ${par}`;
  return names[gross - par] ? `${pts}-point ${names[gross - par]}` : `${pts}-pointer`;
}

// Places 1st to `places`, with ties grouped: [{ pos, total, names }].
function leaderboard(scores, places) {
  const sorted = [...scores].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const out = [];
  for (let i = 0; i < sorted.length && i < places;) {
    let j = i;
    while (j < sorted.length && sorted[j].total === sorted[i].total) j++;
    out.push({ pos: i + 1, joint: j - i > 1, total: sorted[i].total, names: sorted.slice(i, j).map((s) => displayName(s.name)) });
    i = j;
  }
  return out;
}

function teamPara({ game, teams }) {
  if (!teams?.length) return `[Team game: ${game?.name || 'no team scores yet'}]`;
  const [first, second] = teams;
  const who = (t) => listAnd(t.names.map(displayName));
  const winners = teams.filter((t) => t.won);
  const top = winners.length ? winners : teams.filter((t) => t.total === first.total);
  const lines = [`This week's team game was ${game.name}.`];
  if (teams.length > 2) lines.push(`The scores from the ${teams.length} teams: ${teams.map((t) => t.total).join(', ')}.`);
  if (top.length > 1) {
    lines.push(`It couldn't be split, with ${top.map(who).join(' and ')} sharing the team prize on ${first.total}.`);
  } else {
    const w = top[0];
    const runner = w === first ? second : first;
    const margin = runner ? w.total - runner.total : null;
    lines.push(`Congratulations to ${who(w)}, who took the team prize with ${w.total}${runner
      ? margin > 0 ? `, ${margin} clear of ${who(runner)} on ${runner.total}.` : `, just edging out ${who(runner)}, also on ${runner.total}.`
      : '.'}`);
  }
  const last = teams[teams.length - 1];
  if (teams.length > 2 && last !== first) lines.push(`Bringing up the rear were ${who(last)} with ${last.total}.`);
  return lines.join(' ');
}

function individualPara(scores, places) {
  if (!scores.length) return '[No scores yet]';
  const board = leaderboard(scores, places);
  const [win, ...rest] = board;
  const lines = [win.joint
    ? `${listAnd(win.names)} shared the honours in the individual with ${win.total} points.`
    : `The individual was won by ${win.names[0]} with ${win.total} points.`];
  const said = rest.map((p) => (p.joint
    ? `${listAnd(p.names)} tied ${ordinal(p.pos)} on ${p.total}`
    : `${p.names[0]} took ${ordinal(p.pos)} with ${p.total}`));
  const last = rest.length > 1 ? rest[rest.length - 1] : null;
  if (last && !last.joint) said[said.length - 1] = `the final slice of the winners' money went to ${last.names[0]} with ${last.total}`;
  if (said.length) lines.push(`${said[0][0].toUpperCase()}${said[0].slice(1)}${said.length > 1 ? `, ${said.slice(1, -1).map((x) => `${x}, `).join('')}${said.length > 2 ? 'and ' : 'while '}${said[said.length - 1]}` : ''}.`);
  return lines.join(' ');
}

function skinsPara({ draws = [], carry = 0, scoreFor = () => null, name = (x) => x }) {
  if (!draws.length) return '[Skins: no holes drawn yet]';
  const wins = draws.filter((d) => d.winner);
  if (!wins.length) return `Nobody won a skin this week, so £${carry} rolls on.`;
  const lines = [];
  let shared = [];
  for (const d of draws) {
    if (!d.winner) { shared.push(d); continue; }
    if (shared.length > 1) lines.push(`Then came a build-up to £${d.pot}, with ${listAnd(shared.map((x) => `the ${ordinal(x.hole)}`))} all shared.`);
    shared = [];
    const sc = scoreFor(d.winner, d.hole);
    const how = sc ? `${/^[aeiou]/.test(sc) ? 'an' : 'a'} ${sc} on the ${ordinal(d.hole)}` : `the ${ordinal(d.hole)}`;
    const extra = d.pot - d.value;
    const money = extra > 0 ? (d.value ? `£${d.value}, plus the £${extra} rollover,` : `the £${extra} rollover`) : `£${d.pot}`;
    const who = displayName(name(d.winner));
    lines.push(lines.length === 0 ? `${who} got us started with ${money} for ${how}.` : `${who} took ${money} for ${how}.`);
  }
  const multi = {};
  for (const d of wins) multi[d.winner] = (multi[d.winner] || 0) + d.pot;
  const big = Object.entries(multi).sort((a, b) => b[1] - a[1])[0];
  if (wins.length > 2) lines.push(`Biggest winner on the night was ${displayName(name(Number(big[0])))} with £${big[1]}.`);
  if (carry > 0) lines.push(`£${carry} is still to be won.`);
  return lines.join('\n');
}

// A division on a divisions day: places 1st to 4th, the booby prize and nearest the pins.
function divisionPara(v) {
  const lines = [individualPara(v.scores, 4)];
  if (v.booby?.length) lines.push(`The booby prize went to ${listAnd(v.booby.map(displayName))}.`);
  if (v.pins?.length) lines.push(`Nearest the pin: ${v.pins.map((x) => `${displayName(x.name)} on the ${ordinal(x.hole)}`).join(', ')}.`);
  return lines.join(' ');
}

function handicapPara(changes) {
  const moved = changes.filter((c) => c.prev != null && c.next != null && whole(c.prev) !== whole(c.next));
  if (!moved.length) return 'No changes to anyone\'s playing handicap this week.';
  const line = (c) => `* Mr ${displayName(c.name)} ${showWhole(c.prev)} (${showExact(c.prev)}) → ${showWhole(c.next)} (${showExact(c.next)})`;
  const sort = (a, b) => a.name.localeCompare(b.name);
  const down = moved.filter((c) => c.next < c.prev).sort(sort).map(line);
  const up = moved.filter((c) => c.next > c.prev).sort(sort).map(line);
  const words = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const n = words[moved.length] || String(moved.length);
  const intro = moved.length === 1 ? 'There was just one handicap change this week:' : moved.length <= 4 ? `There were just ${n} handicap changes this week:` : `There were ${n} handicap changes this week:`;
  return [intro, [...down, ...up].join('\n')].join('\n\n');
}

// d: { headline, field, otherPrizes, course, title, intro, teamNotes, outro, link, headings, skinsTitle,
//      team: { game, teams: [{ names, total, won }] }, scores: [{ name, total }], places,
//      divisions (divisions days only): [{ title, scores, booby: [names], pins: [{ hole, name }] }],
//      skins: { draws, carry, scoreFor(pid, hole), name(pid) }, changes: [{ name, prev, next }] }
export function buildWriteUp(d) {
  const head = (text) => (d.headings === false ? '' : `${text}\n`);
  const opener = `${d.field} Tourists took on ${d.course}${d.title ? ` for the ${d.title}` : ''}.`;
  const parts = [
    d.headline?.trim() || null,
    `${opener}\n${d.intro?.trim() || '[Weather, funny moments and this week\'s theme]'}`,
    head('Team Game') + teamPara(d.team) + (d.teamNotes?.trim() ? `\n${d.teamNotes.trim()}` : ''),
    d.divisions?.length
      ? d.divisions.map((v) => head(v.title) + divisionPara(v)).join('\n\n')
      : head('Individual') + individualPara(d.scores, d.places || 4),
    head(d.skinsTitle || 'Skins') + skinsPara(d.skins),
    d.otherPrizes?.trim() ? head('Other Prizes') + d.otherPrizes.trim() : null,
    head('Handicap Changes') + handicapPara(d.changes),
    d.outro?.trim() || null,
    d.link ? `All booking sheets, reports and statistics available on the website here: ${d.link}` : null,
  ];
  return parts.filter(Boolean).join('\n\n');
}

// Brings together the organiser's words on this device and the shared copy in the database.
// `base` is the shared copy as this device last saw it, which shows who changed what since.
// A box changed on one side only takes that change. If both sides changed it, the shared words
// are used and this device's are returned in `clashes`, so nothing is lost without asking.
// `shared` is null when there is no shared copy yet.
export function mergeWords(mine, base, shared) {
  if (!shared) return { words: { ...mine }, clashes: {} };
  const words = {}; const clashes = {};
  for (const k of new Set([...Object.keys(mine), ...Object.keys(shared)])) {
    const changedHere = mine[k] !== undefined && mine[k] !== base[k];
    const changedThere = shared[k] !== undefined && shared[k] !== base[k];
    words[k] = changedHere && !changedThere ? mine[k] : shared[k] ?? mine[k];
    if (changedHere && changedThere && mine[k] !== shared[k] && mine[k].trim()) clashes[k] = mine[k];
  }
  return { words, clashes };
}
