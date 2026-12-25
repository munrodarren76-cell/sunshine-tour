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

// While the write-up is being put together, a name that may become a nickname is held as the
// official name between two marker characters. useNicknames then turns each one into words.
const tag = (name) => `\uE000${name || '?'}\uE001`;

// mode: 'few' (each player's nickname once, at their last mention, so the official name comes
// first), 'all' (every mention) or 'none'. nicknames: { official name: nickname }.
function useNicknames(text, nicknames = {}, mode = 'few') {
  const tags = /\uE000([^\uE001]*)\uE001/g;
  const left = {};
  for (const [, name] of text.matchAll(tags)) left[name] = (left[name] || 0) + 1;
  return text.replace(tags, (_, name) => {
    left[name]--;
    const nick = nicknames[name]?.trim();
    return nick && (mode === 'all' || (mode === 'few' && !left[name])) ? nick : displayName(name);
  });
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
    out.push({ pos: i + 1, joint: j - i > 1, total: sorted[i].total, names: sorted.slice(i, j).map((s) => tag(s.name)) });
    i = j;
  }
  return out;
}

function teamPara({ game, teams }) {
  if (!teams?.length) return `[Team game: ${game?.name || 'no team scores yet'}]`;
  const [first, second] = teams;
  const who = (t) => listAnd(t.names.map(tag));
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
    const who = tag(name(d.winner));
    lines.push(lines.length === 0 ? `${who} got us started with ${money} for ${how}.` : `${who} took ${money} for ${how}.`);
  }
  const multi = {};
  for (const d of wins) multi[d.winner] = (multi[d.winner] || 0) + d.pot;
  const big = Object.entries(multi).sort((a, b) => b[1] - a[1])[0];
  if (wins.length > 2) lines.push(`Biggest winner on the night was ${tag(name(Number(big[0])))} with £${big[1]}.`);
  if (carry > 0) lines.push(`£${carry} is still to be won.`);
  return lines.join('\n');
}

// A division on a divisions day: places 1st to 4th, the booby prize and nearest the pins.
function divisionPara(v) {
  const lines = [individualPara(v.scores, 4)];
  if (v.booby?.length) lines.push(`The booby prize went to ${listAnd(v.booby.map(tag))}.`);
  if (v.pins?.length) lines.push(`Nearest the pin: ${v.pins.map((x) => `${tag(x.name)} on the ${ordinal(x.hole)}`).join(', ')}.`);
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

// d: { style, seed, headline, field, otherPrizes, course, title, intro, teamNotes, outro, link, headings, skinsTitle,
//      team: { game, teams: [{ names, total, won }] }, scores: [{ name, total }], places,
//      divisions (divisions days only): [{ title, scores, booby: [names], pins: [{ hole, name }] }],
//      skins: { draws, carry, scoreFor(pid, hole), name(pid) }, changes: [{ name, prev, next }],
//      nicknames: { official name: nickname }, nicknameMode: 'few' (the default), 'all' or 'none' }

// ---------- the lively style ----------
// Same facts and order, fewer numbers, more fun. Each line has a few wordings; which one is used
// comes from `seed`, so a rebuild gives the same text and "Different wording" picks again.
function picker(seed) {
  // `turn` moves on to the next wording, so a line that comes up twice doesn't repeat itself.
  return (key, options, turn = 0) => {
    let x = 2166136261;
    for (const c of `${seed}|${key}`) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
    return options[((x >>> 0) + turn) % options.length];
  };
}
const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const inWords = (n) => words[n] || String(n);
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const an = (t) => (/^[aeiou]/i.test(t) ? `an ${t}` : `a ${t}`);

function livelyOpener(d, pick) {
  const n = d.field;
  const crowd = n >= 36 ? pick('crowd', [`A bumper field of ${n} Tourists`, `No fewer than ${n} Tourists`, `A cracking turnout of ${n} Tourists`])
    : n >= 24 ? pick('crowd', [`A healthy ${n} Tourists`, `${cap(inWords(n))} keen Tourists`, `${n} Tourists`])
    : pick('crowd', [`${cap(inWords(n))} hardy Tourists`, `A select band of ${n} Tourists`, `${n} brave Tourists`]);
  const verb = pick('verb', ['descended on', 'took on', 'braved', 'rocked up at']);
  return `${crowd} ${verb} ${d.course}${d.title ? ` for the ${d.title}` : ''}.`;
}

function livelyTeam({ game, teams }, pick) {
  if (!teams?.length) return `[Team game: ${game?.name || 'no team scores yet'}]`;
  const who = (t) => listAnd(t.names.map(tag));
  const [first] = teams;
  const winners = teams.filter((t) => t.won);
  const top = winners.length ? winners : teams.filter((t) => t.total === first.total);
  const lines = [pick('tgame', [`The team game was ${game.name}, and ${inWords(teams.length)} teams went at it.`,
    `${game.name} was the team game this week, with ${inWords(teams.length)} teams chasing the pot.`,
    `${inWords(teams.length) === 'no' ? 'No' : cap(inWords(teams.length))} teams lined up for ${game.name}.`])];
  if (top.length > 1) {
    lines.push(pick('ttie', [`Nothing could separate ${top.map(who).join(' and ')}, who shared the spoils on ${first.total}.`,
      `A dead heat at the top: ${top.map(who).join(' and ')} both finished on ${first.total} and split the pot.`]));
  } else {
    const w = top[0];
    const runner = teams.find((t) => t !== w);
    const m = runner ? w.total - runner.total : 0;
    const W = who(w), R = runner ? who(runner) : '';
    lines.push(!runner ? `${W} took the team prize with ${w.total}.`
      : m <= 0 ? `${W} took the team prize with ${w.total}, level with ${R}, but the pot was theirs.`
      : m <= 2 ? pick('tclose', [`${W} pipped ${R} by ${m} to take it with ${w.total}. Tight as you like.`,
        `${W} edged it with ${w.total}, just ${m} clear of ${R}, who'll be replaying every putt.`,
        `${W} sneaked home with ${w.total}, ${m} ahead of ${R}. Fine margins.`])
      : m <= 6 ? pick('tmid', [`${W} took the honours with ${w.total}, ${m} clear of ${R}.`,
        `Top of the pile were ${W} on ${w.total}, with ${R} ${m} back in second.`,
        `${W} did the business with ${w.total}, ${m} better than ${R}.`])
      : pick('tbig', [`${W} romped home with ${w.total}, a whopping ${m} clear of ${R}. Card check, anyone?`,
        `${W} ran away with it on ${w.total}, ${m} clear of the rest. Nothing to see here.`]));
  }
  const counts = {};
  for (const t of teams) counts[t.total] = (counts[t.total] || 0) + 1;
  const crowded = Object.entries(counts).filter(([, c]) => c >= 3).sort((a, b) => b[1] - a[1])[0];
  if (crowded && Number(crowded[0]) !== first.total) lines.push(`${cap(inWords(crowded[1]))} teams finished level on ${crowded[0]}, which tells you how tight it was.`);
  const last = teams[teams.length - 1];
  if (teams.length >= 4 && last.total < first.total) lines.push(pick('tlast', [`Spare a thought for ${who(last)}, who propped up the table on ${last.total}. There's always next week.`,
    `At the other end, ${who(last)} brought up the rear with ${last.total}, but by all accounts enjoyed the walk.`,
    `And bringing up the rear on ${last.total}: ${who(last)}. We'll say no more.`]));
  return lines.join(' ');
}

// "A on 38, B and C on 36": everyone in the paid places after the winners, in one line.
const restLine = (rest) => rest.map((p) => `${listAnd(p.names)} on ${p.total}`).join(', then ');

function livelyIndividual(scores, places, pick, cuts = new Set()) {
  if (!scores.length) return '[No scores yet]';
  const [win, ...rest] = leaderboard(scores, places);
  const next = leaderboard(scores, 99)[1];
  const m = next ? win.total - next.total : 0;
  let text;
  if (win.joint) {
    text = pick('ijoint', [`It was ${an(inWords(win.names.length))}-way tie at the top, with ${listAnd(win.names)} all on ${win.total}. No countback on the Sunshine Tour, so they split the spoils.`,
      `${listAnd(win.names)} couldn't be separated on ${win.total} points and shared the honours.`]);
  } else if (m >= 3) {
    text = pick('ibig', [`${win.names[0]} ran away with the individual on ${win.total} points, ${m} clear of the field.`,
      `${win.names[0]} was in a league of one with ${win.total} points, ${m} clear.`]);
  } else {
    text = pick('iwin', [`${win.names[0]} took the individual with ${win.total} points${m ? `, just ${m} clear` : ''}.`,
      `Top of the shop was ${win.names[0]} with ${win.total} points.`,
      `${win.names[0]} landed the individual win on ${win.total}.`]);
  }
  if (rest.length) text += ` ${pick('irest', ['Behind them came', 'Next up were', 'Close behind:'])} ${restLine(rest)}.`;
  if (win.total <= 33) text += ' Tough going out there, by the look of it.';
  else if (win.names.some((n) => cuts.has(n))) text += pick('icut', [' The handicap committee has noticed (see below).', ' Cue a trip to the handicap committee (see below).']);
  return text;
}

function livelyDivision(v, pick, cuts) {
  const lines = [livelyIndividual(v.scores, 4, (k, o) => pick(`${v.title}${k}`, o), cuts)];
  if (v.booby?.length) lines.push(pick(`${v.title}booby`, [`The booby prize, and our sympathy, goes to ${listAnd(v.booby.map(tag))}.`,
    `${listAnd(v.booby.map(tag))} collected the booby prize, which is at least a prize.`]));
  if (v.pins?.length) lines.push(`Nearest the pins: ${v.pins.map((x) => `${tag(x.name)} (${ordinal(x.hole)})`).join(', ')}.`);
  return lines.join(' ');
}

function livelySkins({ draws = [], carry = 0, scoreFor = () => null, name = (x) => x }, pick) {
  if (!draws.length) return '[Skins: no holes drawn yet]';
  const wins = draws.filter((d) => d.winner);
  if (!wins.length) return `Not a single skin won all night, so £${carry} rolls on to next week. Ouch.`;
  const lines = [];
  let shared = 0, rolls = 0, plain = 0;
  draws.forEach((d, i) => {
    if (!d.winner) { shared++; return; }
    const W = tag(name(d.winner));
    const sc = scoreFor(d.winner, d.hole);
    const how = sc ? `${an(sc)} on the ${ordinal(d.hole)}` : `the ${ordinal(d.hole)}`;
    const k = `s${i}`;
    if (i >= 18 && shared >= 1) lines.push(`With money still on the table, extra holes were drawn until ${W} mopped up the last £${d.pot} with ${how}.`);
    else if (shared >= 3) lines.push(pick('sroll', [`Then ${inWords(shared)} holes in a row were shared and the pot swelled to £${d.pot}, until ${W} scooped the lot with ${how}.`,
      `${cap(inWords(shared))} holes came and went without a winner, building the pot to £${d.pot}. Step forward ${W}, with ${how}.`,
      `The pot grew to £${d.pot} over ${inWords(shared)} shared holes before ${W} cashed in with ${how}.`], rolls++));
    else if (shared) lines.push(pick(k, [`${W} picked up £${d.pot}, rollover and all, with ${how}.`, `A rollover made it £${d.pot} for ${W}'s ${sc || 'score'} on the ${ordinal(d.hole)}.`]));
    else if (!lines.length) lines.push(pick(k, [`${W} got the skins rolling with ${how}, worth £${d.pot}.`, `${W} opened the skins with ${how} for £${d.pot}.`]));
    else lines.push(pick('splain', [`${W} took £${d.pot} with ${how}.`, `£${d.pot} went to ${W} for ${how}.`, `${W} chipped in with ${how} for £${d.pot}.`], plain++));
    shared = 0;
  });
  const tally = {};
  for (const d of wins) (tally[d.winner] ||= { amount: 0, count: 0 }), tally[d.winner].amount += d.pot, tally[d.winner].count++;
  const [bigId, big] = Object.entries(tally).sort((a, b) => b[1].amount - a[1].amount)[0];
  const B = tag(name(Number(bigId)));
  if (wins.length > 1 && big.amount >= 10) lines.push(pick('sbig', [`${B} goes home £${big.amount} richer${big.count > 1 ? ` from ${inWords(big.count)} skins` : ''}. First round's on ${B}.`,
    `Biggest winner: ${B} with £${big.amount}. Drinks are on ${B}.`]));
  else if (wins.length > 1 && big.count > 1) lines.push(`${B} won ${inWords(big.count)} skins for £${big.amount}. Greedy.`);
  if (carry > 0) lines.push(`£${carry} is still up for grabs.`);
  return lines.join(' ');
}

function livelyHandicaps(changes, pick) {
  const moved = changes.filter((c) => c.prev != null && c.next != null && whole(c.prev) !== whole(c.next));
  if (!moved.length) return pick('hnone', ['No handicap changes this week. The handicap committee is having a quiet one.', 'Not a single handicap change this week. As you were.']);
  const line = (c) => `* Mr ${displayName(c.name)} ${showWhole(c.prev)} (${showExact(c.prev)}) → ${showWhole(c.next)} (${showExact(c.next)})`;
  const sort = (a, b) => a.name.localeCompare(b.name);
  const down = moved.filter((c) => c.next < c.prev).sort(sort);
  const up = moved.filter((c) => c.next > c.prev).sort(sort);
  const intro = moved.length === 1 ? 'Just the one handicap change this week:'
    : moved.length >= 8 ? pick('hmany', [`The handicap committee has been busy: ${moved.length} changes this week.`, `Brace yourselves, ${moved.length} handicap changes this week.`])
    : `${cap(inWords(moved.length))} handicap changes this week:`;
  const parts = [intro];
  if (down.length) parts.push([pick('hdown', ['⬇️ Heading down (well played, and sorry):', '⬇️ Going down:']), ...down.map(line)].join('\n'));
  if (up.length) parts.push([pick('hup', ['⬆️ Heading up (every cloud…):', '⬆️ A few more shots for next week:']), ...up.map(line)].join('\n'));
  return parts.join('\n\n');
}

function livelyWriteUp(d) {
  const pick = picker(`${d.seed ?? ''}`);
  const head = (emoji, text) => (d.headings === false ? '' : `${emoji} ${text}\n`);
  const cuts = new Set((d.changes || []).filter((c) => c.prev != null && c.next != null && whole(c.next) < whole(c.prev)).map((c) => tag(c.name)));
  return [
    d.headline?.trim() || null,
    `${livelyOpener(d, pick)}\n${d.intro?.trim() || '[Weather, funny moments and this week\'s theme]'}`,
    head('🤝', 'Team Game') + livelyTeam(d.team, pick) + (d.teamNotes?.trim() ? `\n${d.teamNotes.trim()}` : ''),
    d.divisions?.length
      ? d.divisions.map((v) => head('🏆', v.title) + livelyDivision(v, pick, cuts)).join('\n\n')
      : head('🏆', 'Individual') + livelyIndividual(d.scores, d.places || 4, pick, cuts),
    head('💰', d.skinsTitle || 'Skins') + livelySkins(d.skins, pick),
    d.otherPrizes?.trim() ? head('📍', 'Other Prizes') + d.otherPrizes.trim() : null,
    head('📉', 'Handicap Changes') + livelyHandicaps(d.changes, pick),
    d.outro?.trim() || null,
    d.link ? `All booking sheets, reports and statistics are on the website: ${d.link}` : null,
  ].filter(Boolean).join('\n\n');
}

// d.style: 'lively' (the default) or 'plain', the original straight-facts wording.
// The handicap changes always use official names.
export function buildWriteUp(d) {
  return useNicknames(d.style === 'plain' ? plainWriteUp(d) : livelyWriteUp(d), d.nicknames, d.nicknameMode);
}

function plainWriteUp(d) {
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
