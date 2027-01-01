import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { newHandicap, extraRule, formatHandicap } from './handicap.js';
import { TEAM_GAMES, DEFAULT_GAME, teamGame, teamScore, ghostCard } from './teamgames.js';
import { PAYSHEET, TEAM_PRIZE, paysheet, sharePrizes, splitMoney, playSkins, randomHole, holesLeft, canDraw, shuffledHoles, SKINS_ALLOWANCES, skinsAllowance, skinsHoles } from './winnings.js';
import { buildWriteUp, holeScore, mergeWords } from './writeup.js';
import { HONOURS, REPORTS, RYDER_STATS_SHEET, RYDER_SCORE, RYDER_CUP, SUMMER_TOURS, GALLERY, SPREADSHEETS, MONEY_LIST_URL, sheet, drive } from './archive.js';
import { CALENDAR } from './calendar.js';
import { displayName } from './writeup.js';
import { parseCalls, applyCalls, listen, canListen, refusedAdvice } from './voice.js';

const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const app = document.getElementById('app');

// ---------- small helpers ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
function fill(el, ...nodes) { el.replaceChildren(...nodes.flat(Infinity).filter((n) => n != null && n !== false)); }
function show(...nodes) { fill(app, ...nodes); }
let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}
function fail(err) { console.error(err); toast(err?.message || String(err)); }
async function q(promise) { const { data, error } = await promise; if (error) throw error; return data; }
// Every row of a query. The database sends at most 1000 rows at a time, so this asks for them a page
// at a time. build() makes the query afresh for each page, and must put the rows in a fixed order
// (ending in something unique, such as id) so no row is missed or repeated between pages.
const PAGE = 1000;
async function qAll(build) {
  const page = (k) => q(build().range(k * PAGE, (k + 1) * PAGE - 1));
  const out = [...await page(0)];
  if (out.length < PAGE) return out;
  for (let k = 1; ; k += 4) {
    const pages = await Promise.all([k, k + 1, k + 2, k + 3].map(page));
    pages.forEach((p) => out.push(...p));
    if (pages.some((p) => p.length < PAGE)) return out;
  }
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
// Slots 0..groups-1 go off the 1st tee, the rest off the 10th.
const totalSlots = (ev) => ev.groups + (ev.groups_10 || 0);
const isTenth = (ev, slot) => slot >= ev.groups;
const teeName = (ev, slot) => (isTenth(ev, slot) ? '10th' : '1st');
const teeLabel = (ev, slot) => `${teeTime(ev, slot)} (${teeName(ev, slot)} tee)`;
function teeTime(ev, slot) {
  const tenth = isTenth(ev, slot);
  const [hh, mm] = (tenth ? ev.first_tee_10 || ev.first_tee : ev.first_tee).split(':').map(Number);
  const m = hh * 60 + mm + (tenth ? slot - ev.groups : slot) * ev.interval_min;
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}
// Slots in tee-time order: earliest first, and at the same time the 1st tee before the 10th.
const slotsInTeeOrder = (ev) => Array.from({ length: totalSlots(ev) }, (_, s) => s)
  .sort((a, b) => teeTime(ev, a).localeCompare(teeTime(ev, b)) || isTenth(ev, a) - isTenth(ev, b) || a - b);
// Group letters follow tee-time order, so A is the first group out.
const groupLetter = (ev, slot) => LETTERS[slotsInTeeOrder(ev).indexOf(slot)] || '';
function fmtDate(d) {
  return new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}
// A season runs from 1 December to 10 November and is named after the year it ends in.
// Anything played in the gap (11 to 30 November) counts towards the season about to start.
const SEASON_END = '11-10';
function seasonOf(d) { const y = Number(d.slice(0, 4)); return d.slice(5) > SEASON_END ? y + 1 : y; }
function seasonRange(season) { return [`${season - 1}-11-11`, `${season}-${SEASON_END}`]; }
const today = () => new Date().toISOString().slice(0, 10);

// Team game standings for an event: one entry per tee-time group, best first.
// cards: the courses table by code (for each hole's par).
function teamStandings(ev, bks, scores, cards = {}) {
  const game = teamGame(ev.team_game);
  const course = cards[ev.course] || null;
  const missing = game.needs && !course?.[game.needs] ? (game.needs === 'si' ? 'stroke index' : 'par') : null;
  if (missing) return { game, list: [], missing };
  const slotOf = Object.fromEntries(bks.map((b) => [b.player_id, b.slot]));
  const groups = {};
  for (const b of bks) if (b.slot != null) (groups[b.slot] ||= { slot: b.slot, booked: 0, scores: [] }).booked++;
  for (const s of scores) { const g = slotOf[s.player_id]; if (g != null && groups[g]) groups[g].scores.push(s); }
  // A 3-ball plays with an imaginary 4th player when other groups are 4-balls.
  const has4 = Object.values(groups).some((g) => g.booked >= 4);
  const list = Object.values(groups).filter((g) => g.scores.length).map((g) => {
    const cards = g.scores.map((s) => s.holes);
    const ghost = game.players === 4 && has4 && g.booked === 3 && cards.length === 3;
    return { ...g, ghost, ...teamScore(game, ghost ? [...cards, ghostCard(cards)] : cards, course) };
  });
  list.sort((a, b) => b.total - a.total || a.slot - b.slot);
  return { game, list };
}
// The winning team slots: the organiser's own pick if they made one (winnings.teamSet), else the
// leading group, or every group sharing the top score. Winnings saved before all the cards were
// in can hold an old leader, so a saved team without teamSet is ignored. Without team scores
// (standings.list is empty), it's whoever was last saved as the winner.
function teamWinners(ev, standings, results, slotOf) {
  const w = ev.winnings || {};
  if (w.teamSet && w.team != null) return [].concat(w.team);
  if (standings.list.length) return standings.list.filter((t) => t.total === standings.list[0].total).map((t) => t.slot);
  return [...new Set(results.filter((r) => r.team_win).map((r) => slotOf[r.player_id]).filter((x) => x != null))];
}
// Cards for the skins draw under the event's shot allowance (events.skins_shots: full, one or gross).
// hc(player_id) is the handicap played off. Needs the course's stroke index unless it's full shots.
function skinsScores(ev, scores, hc, cards = {}) {
  const allowance = ev.skins_shots || 'full';
  const si = cards[ev.course]?.si;
  if (allowance === 'full') return { scores, allowance };
  if (!si) return { scores, allowance, missing: true };
  return { scores: scores.map((s) => ({ ...s, holes: skinsHoles(s.holes, hc(s.player_id), si, allowance) })), allowance };
}
const skinsNote = (sk, course) => sk.allowance === 'full' ? null
  : sk.missing ? h('p', { class: 'flag' }, `Skins are ${skinsAllowance(sk.allowance).name.toLowerCase()} this week, but ${course} has no stroke index in the courses table, so the draw is using full-handicap points.`)
  : h('p', { class: 'muted' }, `Skins this week: ${skinsAllowance(sk.allowance).name.toLowerCase()}. The points shown are skins points.`);
const gameSelect = (cur) => h('select', {}, TEAM_GAMES.map((g) => h('option', { value: g.id, selected: (cur || DEFAULT_GAME) === g.id }, g.name)));

// Order for every results list: most points first, then level scores by the handicap played off that
// day, lowest first (plus handicaps are stored as negatives, so they lead), then by name. A player
// with no handicap on record goes after those with one. Only the listing: positions are still shared.
// `of` turns a list item into { total, hc, name }.
const byPoints = (of) => (a, b) => {
  const x = of(a), y = of(b);
  const hc = (v) => (v == null ? 999 : Number(v));
  return y.total - x.total || hc(x.hc) - hc(y.hc) || (x.name || '').localeCompare(y.name || '');
};

// The player using this phone, remembered between visits.
const me = {
  get id() { return Number(localStorage.getItem('sst_me')) || null; },
  set id(v) { v ? localStorage.setItem('sst_me', v) : localStorage.removeItem('sst_me'); },
};

let playersCache = null;
async function players(force) {
  if (!playersCache || force) playersCache = await q(db.from('players').select('*').order('name'));
  return playersCache;
}
const byId = (list) => Object.fromEntries(list.map((p) => [p.id, p]));

// Name picker: a search box and a grid of names.
function namePicker(list, onPick, { prompt = 'Find your name' } = {}) {
  const grid = h('div', { class: 'picker' });
  const input = h('input', { type: 'search', placeholder: prompt, autocomplete: 'off', style: 'width:100%' });
  function render() {
    const s = input.value.trim().toLowerCase();
    grid.replaceChildren(...list.filter((p) => p.active && p.name.toLowerCase().includes(s))
      .map((p) => h('button', { type: 'button', onclick: () => onPick(p) }, p.name)));
  }
  input.addEventListener('input', render);
  render();
  setTimeout(() => input.focus(), 50);
  return h('div', { class: 'card' }, input, grid);
}

// Tee-time groups of the app's events between two dates, up to today: [{ date, ids }].
async function appGroups(from, to, excludeEventId) {
  const evs = (await q(db.from('events').select('id,event_date').gte('event_date', from).lte('event_date', to).lte('event_date', today())))
    .filter((e) => e.id !== excludeEventId);
  if (!evs.length) return [];
  const dateOf = Object.fromEntries(evs.map((e) => [e.id, e.event_date]));
  const bks = await qAll(() => db.from('bookings').select('event_id,player_id,slot').in('event_id', evs.map((e) => e.id)).not('slot', 'is', null)
    .order('event_id').order('player_id'));
  const groups = new Map();
  for (const b of bks) {
    const k = b.event_id + ':' + b.slot;
    if (!groups.has(k)) groups.set(k, { date: dateOf[b.event_id], ids: [] });
    groups.get(k).ids.push(b.player_id);
  }
  return [...groups.values()];
}

// Who has played with whom this season, from tee-time groups of past events.
async function partnerCounts(season, excludeEventId) {
  const counts = new Map(); const played = new Set();
  for (const { ids } of await appGroups(...seasonRange(season), excludeEventId)) {
    for (const a of ids) {
      played.add(a);
      for (const b of ids) if (a !== b) {
        const k = a + ':' + b; counts.set(k, (counts.get(k) || 0) + 1);
      }
    }
  }
  return { counts, played };
}

// ---------- pages ----------
// What players see first: a welcome, the four things they use most, then the photo from the old
// website's front page.
function welcomePage() {
  const [year, name] = HONOURS.money?.[0] || [];
  const tab = (icon, label, about, attrs) => h('a', { class: 'home-tab', ...attrs },
    h('span', { class: 'icon', 'aria-hidden': 'true' }, icon), h('strong', {}, label), h('span', { class: 'about' }, about));
  show(h('div', { class: 'welcome' },
    h('h1', {}, 'Welcome to the Sunshine 🌞 Tour'),
    h('div', { class: 'home-tabs' },
      tab('📅', 'Events & sign-up', 'Book your tee time', { href: '#/events' }),
      tab('✏️', 'Enter score', 'Send in your card', { href: '#/score' }),
      tab('🏆', 'Results', 'See who won', { href: '#/history' }),
      tab('📖', 'How to Use the New Web App', 'A quick guide', { href: '#/guide' })),
    h('img', { src: 'img/welcome.jpg', alt: name ? `${name}, ${year} leading money winner` : 'Sunshine Tour presentation' }),
    name ? h('p', { class: 'caption' }, `${year} Leading Money Winner: ${name}`) : null));
}

// The app's own PDFs and photos are shown on pages of the app, never opened by themselves: opened from
// the home screen, the app has no browser buttons, so there would be no way back from them.
let cameFromApp = false;
window.addEventListener('hashchange', () => { cameFromApp = true; });
const backButton = () => h('button', { class: 'ghost small', onclick: () => (cameFromApp ? history.back() : location.hash = '#/') }, '‹ Back');
const homeScreenApp = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

// The how-to guide. Its words and pictures come from guide/guide.html, which the PDF is made from too.
async function guidePage() {
  const res = await fetch('guide/guide.html');
  if (!res.ok) throw new Error('The guide couldn\'t be loaded.');
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  const parts = [...doc.querySelectorAll('.page')].map((page) => {
    page.querySelectorAll('img').forEach((img) => { img.setAttribute('src', 'guide/' + img.getAttribute('src')); });
    return h('section', { class: 'card' }, [...page.childNodes]);
  });
  const jump = parts.slice(1).map((part) => h('button', { class: 'ghost small', onclick: () => part.scrollIntoView({ behavior: 'smooth' }) }, part.querySelector('h2').textContent));
  show(backButton(), h('div', { class: 'guide' }, parts[0], h('div', { class: 'row' }, jump), parts.slice(1)),
    h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/' }, 'Back to the home page'),
      homeScreenApp() ? null : h('a', { class: 'btn ghost', href: 'files/how-to-guide.pdf', target: '_blank', rel: 'noopener' }, 'PDF to print')));
  window.scrollTo(0, 0);
}

// One of the app's photos, full width.
const photoLink = (src) => '#/photo/' + encodeURIComponent(src);
function photoPage(src) {
  if (!/^img\/[\w/-]+\.jpg$/.test(src)) { location.replace('#/'); return; }
  show(backButton(), h('img', { src, class: 'photo', alt: 'Photo' }));
  window.scrollTo(0, 0);
}

// "Enter score" on the front page. Goes straight to the score page of the event just played, or
// asks which one if there are several still waiting for scores.
async function enterScorePage() {
  const waiting = (await eventList()).filter((e) => e.status !== 'final');
  const played = waiting.filter((e) => e.event_date <= today());
  if (played.length === 1) return location.replace(`#/e/${played[0].id}/score`);
  const next = waiting.filter((e) => e.event_date > today()).pop();
  const link = (e) => h('a', { href: `#/e/${e.id}/score`, class: 'card row spread', style: 'text-decoration:none;color:inherit' },
    h('div', {}, h('strong', {}, e.title || fmtDate(e.event_date)), h('div', { class: 'muted' }, `${fmtDate(e.event_date)} · ${e.course}`)),
    h('span', { class: 'pill open' }, 'Enter score'));
  show(h('h1', {}, 'Enter score'),
    played.length ? [h('p', {}, 'Which event is your score for?'), played.map(link)]
      : [h('p', {}, 'There are no scores to enter at the moment. On the day of an event, this button takes you straight to your card.'),
        next ? [h('h2', {}, 'Next event'), link(next)] : null]);
}

// Every event, newest first, with just the columns the lists show.
const eventList = () => qAll(() => db.from('events').select('id,event_date,title,course,status').order('event_date', { ascending: false }).order('id', { ascending: false }));
// Events under a heading for each season, newest first. This season (or the newest one listed) shows
// in full; the others open with a tap, and stay open when you come back from an event.
const openSeasons = new Set();
function bySeason(evs, item) {
  const seasons = [...new Set(evs.map((e) => seasonOf(e.event_date)))].sort((a, b) => b - a);
  const main = seasons.includes(seasonOf(today())) ? seasonOf(today()) : seasons[0];
  return seasons.map((y) => {
    const list = evs.filter((e) => seasonOf(e.event_date) === y);
    if (y === main) return [h('h2', {}, seasonLabel(y)), list.map(item)];
    return h('details', { class: 'season', open: openSeasons.has(y), ontoggle: (e) => { e.target.open ? openSeasons.add(y) : openSeasons.delete(y); } },
      h('summary', {}, seasonLabel(y), h('span', { class: 'muted' }, ` · ${list.length} event${list.length === 1 ? '' : 's'}`)), list.map(item));
  });
}

async function homePage() {
  const evs = await eventList();
  const upcoming = evs.filter((e) => e.event_date >= today()).reverse();
  const past = evs.filter((e) => e.event_date < today());
  const item = (e) => h('a', { href: `#/e/${e.id}`, class: 'card row spread', style: 'text-decoration:none;color:inherit' },
    h('div', {}, h('strong', {}, e.title || fmtDate(e.event_date)), h('div', { class: 'muted' }, `${fmtDate(e.event_date)} · ${e.course}`)),
    h('span', { class: 'pill ' + (e.status === 'open' ? 'open' : '') }, e.status === 'open' ? 'Sign-up open' : e.status === 'final' ? 'Results' : 'Sign-up closed'));
  show(
    h('h1', {}, 'Events'),
    upcoming.length ? upcoming.map(item) : h('p', { class: 'muted' }, 'No events coming up yet.'),
    past.length ? [h('h1', { style: 'margin-top:1.4em' }, 'Past events'), bySeason(past, item)] : null,
  );
}

// Photos shown at the top of an event page, keyed by event date. To add more, put the
// pictures in docs/img/ and add an entry here.
const EVENT_PHOTOS = {
  '2026-12-23': {
    title: '🏛️ Centurions',
    photos: [
      { src: 'img/centurions/ray-white-200.jpg', caption: 'Ray White: Double Centurion, 200 appearances' },
      { src: 'img/centurions/steve-hunt-100.jpg', caption: 'Steve Hunt: Centurion, 100 appearances' },
      { src: 'img/centurions/jim-dufosee-100.jpg', caption: 'Jim Dufosee: Centurion, 100 appearances' },
    ],
  },
  '2026-12-31': {
    title: '🏛️ Double Centurion',
    photos: [
      { src: 'img/centurions/bert-weedon-200.jpg', caption: 'Bert Weedon: Double Centurion, 200 appearances' },
    ],
  },
};

function eventPhotos(ev) {
  const set = EVENT_PHOTOS[ev.event_date];
  if (!set) return null;
  return h('section', { class: 'event-photos' },
    set.title ? h('h2', {}, set.title) : null,
    h('div', { class: set.photos.length === 1 ? 'photo-row one' : 'photo-row' }, set.photos.map((p) =>
      h('figure', {},
        h('a', { href: photoLink(p.src) }, h('img', { src: p.src, alt: p.caption, loading: 'lazy' })),
        h('figcaption', {}, p.caption)))));
}

// The write-up the organiser has shown to players, once the event is final. It is a copy kept with
// the event's other messages to players (events.sendout), so changing the draft doesn't change it.
const playersReport = (ev) => (ev.status === 'final' && !resultsHidden(ev) && ev.sendout?.report) || '';
function reportView(ev, text, root) {
  fill(root, h('div', { class: 'card writeup' }, text.trim().split(/\n\s*\n/).map((para, i) => {
    // The headline and each section's title ("Team Game", "Skins"…) stand out from the text.
    const [first, ...rest] = para.split('\n');
    const marked = first.match(/^#{1,6}\s+(.+)/);
    if (marked) return [h(i ? 'h3' : 'h2', {}, reportWords(marked[1])), rest.length ? reportPara(rest) : null];
    if (!i && !rest.length && first.length <= 80) return h('h2', {}, reportWords(first));
    if (i && rest.length && first.length <= 40 && !/[.:!?*]$/.test(first) && !/^[-*]\s/.test(first)) return [h('h3', {}, reportWords(first)), reportPara(rest)];
    return reportPara([first, ...rest]);
  }).flat(Infinity)), shareReport(ev, text));
}
// One line of a report, with **bold**, *italic* and web links shown as such.
const reportWords = (line) => line.split(/(https?:\/\/\S+|\*\*.+?\*\*|\*[^*\s](?:[^*]*[^*\s])?\*)/).map((bit, j) => {
  if (j % 2 === 0) return bit;
  if (bit.startsWith('**')) return h('strong', {}, bit.slice(2, -2));
  return bit.startsWith('*') ? h('em', {}, bit.slice(1, -1)) : ext(bit, bit);
});
// A paragraph of a report: lines starting "- " become a bullet list, the rest keep their line breaks.
function reportPara(lines) {
  const out = [];
  for (const line of lines) {
    const bullet = line.match(/^\s*[-*]\s+(.+)/);
    const tag = bullet ? 'UL' : 'P';
    let block = out[out.length - 1];
    const same = block?.tagName === tag;
    if (!same) out.push(block = h(tag.toLowerCase()));
    if (bullet) block.append(h('li', {}, reportWords(bullet[1])));
    else block.append(...(same ? [h('br')] : []), ...reportWords(line));
  }
  return out;
}
// The report's text with its headings (###) and bold (**) marks changed for where it is going:
// WhatsApp's own marks (*bold*, _italic_), or none at all for a plain email.
const reportMarks = (text, whatsApp) => text.trim().split('\n').map((line) => {
  const heading = /^#{1,6}\s+/.test(line);
  const plain = line.replace(/^#{1,6}\s+/, '');
  if (heading) return whatsApp ? `*${plain.replace(/\*/g, '')}*` : plain.replace(/\*/g, '');
  return plain.replace(/\*\*(.+?)\*\*|\*([^*\s](?:[^*]*[^*\s])?)\*/g, (_, bold, it) => (whatsApp ? (bold ? `*${bold}*` : `_${it}_`) : bold || it));
}).join('\n');
// Email and WhatsApp open with the headline, the opening paragraph and a link to the rest. A whole
// report is too long for some email apps to accept from a link, so that has its own copy button.
function shareReport(ev, text) {
  const link = `${location.origin}${location.pathname}#/e/${ev.id}/report`;
  const [headline, intro] = text.trim().split(/\n\s*\n/);
  const teaser = (whatsApp) => {
    const top = reportMarks(headline, whatsApp).trim();
    const first = whatsApp && !/^\*.*\*$/.test(top) && !top.includes('\n') && top.length <= 80 ? `*${top}*` : top;
    return [first, intro ? reportMarks(intro, whatsApp) : null, `Read the full report: ${link}`].filter(Boolean).join('\n\n');
  };
  const subject = `Sunshine Tour report: ${ev.title || ev.course}, ${fmtDate(ev.event_date)}`;
  const mail = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(teaser(false).replace(/\r?\n/g, '\r\n'))}`;
  async function copyAll() {
    try { await navigator.clipboard.writeText(reportMarks(text, true)); toast('Full report copied – paste it into WhatsApp'); }
    catch { toast('Couldn\'t copy. Select the text and copy it instead.'); }
  }
  return h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Share this report'),
    h('div', { class: 'row' },
      h('a', { class: 'btn', href: `https://wa.me/?text=${encodeURIComponent(teaser(true))}`, target: '_blank', rel: 'noopener' }, '💬 WhatsApp'),
      h('a', { class: 'btn', href: mail }, '✉️ Email'),
      h('button', { class: 'ghost', onclick: copyAll }, '📋 Copy full report')),
    h('p', { class: 'muted', style: 'font-size:.9rem;margin-bottom:0' }, 'WhatsApp and Email send the opening and a link to the full report.'));
}

async function eventPage(id, tab = null, playerId = null) {
  const ev = (await q(db.from('events').select('*').eq('id', id)))[0];
  if (!ev) return show(h('p', {}, 'Event not found.'));
  // A finished event opens on its report, or on the results until there is one.
  const report = playersReport(ev);
  if (!tab || (tab === 'report' && !report)) tab = report ? 'report' : ev.status === 'final' ? 'results' : 'signup';
  const tabList = [['signup', 'Sign up'], ['score', 'Enter score'], ['results', 'Results']];
  if (report) tabList.unshift(['report', 'Report']);
  if (DIVISION_DATES.includes(ev.event_date)) tabList.push(['divisions', 'Divisions']);
  if (SPOT_PRIZES[ev.event_date]) tabList.push(['prizes', 'Spot prizes']);
  const tabs = h('div', { class: 'tabs' },
    tabList.map(([k, label]) =>
      h('a', { href: `#/e/${id}/${k}`, class: k === tab ? 'on' : '' }, label)));
  const title = [h('h1', {}, ev.title || 'Sunshine Tour'), h('div', { class: 'muted' }, `${fmtDate(ev.event_date)} · ${ev.course}`)];
  const body = h('div');
  // The report comes straight after the title, with any photos below it.
  if (tab === 'report') { show(title, tabs, body, eventPhotos(ev)); return reportView(ev, report, body); }
  show(title, eventPhotos(ev), ev.notes ? h('p', {}, ev.notes) : null, tabs, body);
  if (tab === 'signup') return signupView(ev, body);
  if (tab === 'score') return scoreView(ev, body, playerId);
  if (tab === 'divisions' && DIVISION_DATES.includes(ev.event_date)) return divisionsView(ev, body);
  if (tab === 'prizes' && SPOT_PRIZES[ev.event_date]) return spotPrizesView(ev, body);
  return resultsView(ev, body);
}

async function signupView(ev, root) {
  const [plist, bks, partners] = await Promise.all([
    players(), q(db.from('bookings').select('*').eq('event_id', ev.id)), partnerCounts(seasonOf(ev.event_date), ev.id),
  ]);
  const P = byId(plist);
  const mine = bks.find((b) => b.player_id === me.id);
  const open = ev.status === 'open';

  async function book(slot, player) {
    try {
      const existing = bks.find((b) => b.player_id === player.id);
      if (existing) await q(db.from('bookings').update({ slot }).eq('id', existing.id));
      else await q(db.from('bookings').insert({ event_id: ev.id, player_id: player.id, slot }));
      me.id = player.id;
      toast(slot == null ? `${player.name}: any time` : `${player.name}: ${teeLabel(ev, slot)}`);
      route();
    } catch (e) { fail(e.message?.includes('full') ? new Error('Sorry, that tee time has just filled up') : e); }
  }
  function choose(slot) {
    if (!open) return;
    const who = me.id && P[me.id];
    if (who) return book(slot, who);
    fill(root, h('p', {}, 'Who are you? We\'ll remember on this phone.'),
      namePicker(plist, (p) => book(slot, p)), h('button', { class: 'ghost', onclick: route }, 'Back'));
  }
  async function cancel(b) {
    try { await q(db.from('bookings').delete().eq('id', b.id)); me.id = me.id || b.player_id; toast('Booking cancelled'); route(); } catch (e) { fail(e); }
  }
  // For a phone that doesn't know the player, or knows someone else: pick from the names booked in,
  // then confirm. Looking a booking up changes nothing.
  function findBooking() {
    const back = () => h('button', { class: 'ghost', onclick: route }, 'Back');
    const booked = bks.map((b) => P[b.player_id]).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name)).map((p) => ({ ...p, active: true }));
    fill(root, h('p', {}, 'Whose booking do you want to cancel?'), namePicker(booked, (p) => {
      const b = bks.find((x) => x.player_id === p.id);
      fill(root, h('div', { class: 'card' },
        h('p', { style: 'margin-top:0' }, h('strong', {}, p.name), ' · ', b.slot == null ? 'booked: any time' : `booked: ${teeLabel(ev, b.slot)}`),
        h('div', { class: 'row' }, h('button', { class: 'danger', onclick: () => cancel(b) }, 'Yes, cancel this booking'), back())));
    }), back());
  }
  // Always on show while sign-up is open, so nobody has to hunt for it.
  const cancelBtn = () => (bks.length ? h('button', { class: 'danger small', onclick: () => (mine ? cancel(mine) : findBooking()) }, 'Cancel my booking') : null);

  const status = h('div', { class: 'card' });
  if (me.id && P[me.id]) {
    status.append(h('div', { class: 'row spread' },
      h('div', {}, h('strong', {}, P[me.id].name), ' · ',
        mine ? (mine.slot == null ? 'booked: any time' : `booked: ${teeLabel(ev, mine.slot)}`) : 'not booked yet'),
      h('button', { class: 'ghost small', onclick: () => { me.id = null; route(); } }, 'Not you?')));
    if (open) status.append(h('div', { class: 'row', style: 'margin-top:8px' },
      mine?.slot !== null ? h('button', { class: 'ghost small', onclick: () => choose(null) }, 'I can play any time') : null,
      cancelBtn()));
  } else {
    status.append(h('div', {}, open ? 'Tap a free spot to book. You\'ll be asked for your name the first time.' : 'Sign-up is closed.'));
    if (open) status.append(h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'ghost small', onclick: () => choose(null) }, 'I can play any time'), cancelBtn()));
  }
  if (open) status.append(h('p', { class: 'muted', style: 'margin:.5em 0 0' }, 'Green tags show players you haven\'t played with yet this season.'));

  const slots = [];
  for (const s of slotsInTeeOrder(ev)) {
    const inSlot = bks.filter((b) => b.slot === s);
    const seats = inSlot.map((b) => {
      const p = P[b.player_id];
      const fresh = me.id && b.player_id !== me.id && !partners.counts.get(me.id + ':' + b.player_id);
      return h('div', { class: 'seat' + (b.player_id === me.id ? ' me' : '') }, h('span', {}, p?.name || '?', fresh ? h('span', { class: 'new' }, 'new partner') : null));
    });
    for (let i = inSlot.length; i < 4; i++) {
      seats.push(open && mine?.slot !== s
        ? h('div', { class: 'seat free', onclick: () => choose(s) }, 'Free – tap to book')
        : h('div', { class: 'seat muted' }, 'Free'));
    }
    slots.push(h('div', { class: 'slot' }, h('h3', {}, h('span', {}, `${teeTime(ev, s)} off the ${teeName(ev, s)}`), h('span', { class: 'muted' }, `Group ${groupLetter(ev, s)}`)), seats));
  }
  const anyTime = bks.filter((b) => b.slot == null);
  const game = teamGame(ev.team_game);
  const gameCard = h('div', { class: 'card game' }, h('div', {}, '🏆 Team game this week: ', h('strong', {}, game.name)),
    h('div', { class: 'muted', style: 'font-size:.9rem;margin-top:4px' }, game.rules));
  const spot = SPOT_PRIZES[ev.event_date];
  const spotCard = spot ? h('div', { class: 'card game' }, h('div', {}, '🎯 ', h('strong', {}, spot.title)),
    h('div', { class: 'muted', style: 'font-size:.9rem;margin-top:4px' }, spotPrizeLine(spot))) : null;
  fill(root, gameCard, spotCard, status, slots,
    h('div', { class: 'slot' }, h('h3', {}, 'Any time (organiser will place)'),
      anyTime.length ? anyTime.map((b) => h('div', { class: 'seat' + (b.player_id === me.id ? ' me' : '') }, P[b.player_id]?.name)) : h('div', { class: 'muted' }, 'Nobody yet')),
    h('p', { class: 'muted' }, `${bks.length} booked`));
}

// ---------- hidden results ----------
// The organiser can hide an event's results until a moment of their choosing. While hidden,
// the database only gives scores to the organiser, so players see a holding message instead.
const resultsHidden = (ev) => !!ev.results_hidden;
// Who has sent a score (no points), for the "12 of 36 scores in" count while results are hidden.
async function scoresIn(evId) {
  const rows = await q(db.rpc('scores_in', { p_event: evId }));
  return new Set(rows.map((x) => Number(typeof x === 'object' && x ? Object.values(x)[0] : x)));
}
function hiddenNotice(ev, bks, sent) {
  return h('div', { class: 'card hidden-results' }, h('div', { class: 'big' }, '🤫'),
    h('h2', {}, 'Results are under wraps'),
    h('p', {}, 'The organiser is keeping the scores secret until the big reveal. Check back here when they give the word.'),
    h('p', { class: 'muted' }, `${sent.size} of ${bks.length} scores in`));
}
const hiddenBanner = () => h('p', { class: 'flag' }, '🤫 Hidden from players. Only you can see these results until you press "Reveal results" on the organiser\'s event page.');

async function scoreView(ev, root, playerId = null) {
  const [plist, bks, scores, cards] = await Promise.all([
    players(), q(db.from('bookings').select('*').eq('event_id', ev.id)), q(db.from('scores').select('*').eq('event_id', ev.id)),
    courseCards().catch(() => ({})),
  ]);
  const P = byId(plist);
  // While results are hidden players can't read cards, so we only know who has sent one.
  const sent = resultsHidden(ev) && !scores.length ? await scoresIn(ev.id).catch(() => new Set()) : new Set();
  // On divisions days players also give their distance from the pin on each par 3 they hit,
  // and on spot prize days on each nearest the pin in two hole.
  const spot = SPOT_PRIZES[ev.event_date];
  const pinHoles = spot ? spot.pinInTwo : DIVISION_DATES.includes(ev.event_date) ? par3Holes(cards, ev.course) : [];
  if (ev.status === 'final' && !playerId) return fill(root, h('p', {}, 'Scores for this event are finalised. See Results.'));
  if (ev.winnings?.order?.length && !playerId) return fill(root, h('p', {}, 'Cards are locked: the skins draw has started. Ask the organiser if your card needs a correction.'));

  function pick() {
    const booked = bks.map((b) => P[b.player_id]).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    fill(root, h('p', {}, 'Whose score is this?'), namePicker(booked.length ? booked : plist, (p) => { me.id = me.id || p.id; card(p); }));
  }
  function card(player) {
    const prev = scores.find((s) => s.player_id === player.id);
    const resent = !prev && sent.has(player.id);
    const holes = prev ? [...prev.holes] : Array(18).fill(null);
    const pin = { ...(prev?.pin || {}) };
    const pinBox = (hole) => {
      if (spot?.shoes) {
        const n = h('input', { type: 'number', min: 0, max: 200, step: 'any', inputmode: 'decimal', 'aria-label': `Hole ${hole} shoes from the pin`, style: 'width:4.5em', value: pin[hole] != null ? pinShoes(pin[hole]) : '' });
        n.addEventListener('input', () => { if (n.value === '') delete pin[hole]; else pin[hole] = shoesToPin(Math.max(0, Number(n.value))); });
        return h('div', { class: 'muted', style: 'grid-column:1 / -1;font-size:.9rem' }, '🎯 On the green in two? Shoes from the pin: ', n, ' 👞');
      }
      const v = pin[hole] != null ? pinCm(pin[hole]) : null;
      const m = h('input', { type: 'number', min: 0, max: 99, inputmode: 'numeric', 'aria-label': `Hole ${hole} metres from the pin`, style: 'width:4.5em', value: v != null ? Math.floor(v / 100) : '' });
      const cm = h('input', { type: 'number', min: 0, max: 99, inputmode: 'numeric', 'aria-label': `Hole ${hole} centimetres from the pin`, style: 'width:4.5em', value: v != null ? v % 100 : '' });
      const set = () => {
        if (m.value === '' && cm.value === '') delete pin[hole];
        else pin[hole] = cmToPin(Math.max(0, Number(m.value || 0) * 100 + Number(cm.value || 0)));
      };
      m.addEventListener('input', set); cm.addEventListener('input', set);
      return h('div', { class: 'muted', style: 'grid-column:1 / -1;font-size:.9rem' }, spot ? '🎯 On the green in two? Distance from the pin: ' : 'On the green? Distance from the pin: ', m, ' m ', cm, ' cm');
    };
    const totalEl = h('strong');
    const save = h('button', {}, 'Submit score');
    const update = () => {
      const done = holes.filter((x) => x != null).length;
      totalEl.textContent = `${holes.reduce((a, b) => a + (b || 0), 0)} points`;
      save.disabled = done < 18;
      save.textContent = done < 18 ? `${18 - done} holes to go` : prev || resent ? 'Update score' : 'Submit score';
    };
    const grid = pointsGrid(holes, update, (hole) => [pinHoles.includes(hole) ? pinBox(hole) : null,
      spot?.longestDrive.includes(hole) ? h('div', { class: 'muted', style: 'grid-column:1 / -1;font-size:.9rem' }, '🎯 Longest drive hole. The organiser records the winner.') : null]);
    save.addEventListener('click', async () => {
      save.disabled = true;
      try {
        const row = { event_id: ev.id, player_id: player.id, holes, total: holes.reduce((a, b) => a + b, 0) };
        if (pinHoles.length) row.pin = pin;
        await saveScore(row);
        toast(`Saved: ${player.name}, ${holes.reduce((a, b) => a + b, 0)} points`);
        location.hash = playerId ? `#/admin/e/${ev.id}` : `#/e/${ev.id}/results`;
      } catch (e) { fail(e); save.disabled = false; }
    });
    fill(root, 
      h('div', { class: 'row spread' }, h('h2', { style: 'margin:0' }, player.name), h('button', { class: 'ghost small', onclick: pick }, 'Someone else')),
      prev ? h('p', { class: 'muted' }, 'You\'ve already sent a score. Change it below if needed.')
        : resent ? h('p', { class: 'flag' }, 'You\'ve already sent a score. Results are hidden until the organiser reveals them, so to change it, tap in your whole card again.')
        : h('p', { class: 'muted' }, 'Tap the Stableford points for each hole.'),
      voiceTrial.on ? voicePanel(holes, grid, update) : null,
      h('div', { class: 'holes' }, grid.rows),
      h('div', { class: 'total row spread' }, totalEl, save));
    update();
  }
  const who = (playerId && P[playerId]) || (me.id && P[me.id]);
  who ? card(who) : pick();
}

// The 0 to 5 buttons for all 18 holes. holes is changed in place. extras(hole) adds lines under a hole.
// paint(filled, blanks) redraws the buttons from holes and marks the holes voice has just dealt with.
function pointsGrid(holes, onChange, extras = () => null) {
  const rows = holes.map((_, i) => h('div', { class: 'hole' }, h('strong', {}, `Hole ${i + 1}`),
    h('div', { class: 'pts' }, [0, 1, 2, 3, 4, 5].map((n) => h('button', { type: 'button', onclick: () => {
      holes[i] = n; rows[i].classList.remove('heard', 'missed'); paintRow(i); onChange();
    } }, n))), extras(i + 1)));
  const paintRow = (i) => [...rows[i].querySelector('.pts').children].forEach((b, n) => b.classList.toggle('on', holes[i] === n));
  const paint = (filled = [], blanks = []) => rows.forEach((row, i) => {
    paintRow(i); row.classList.toggle('heard', filled.includes(i + 1)); row.classList.toggle('missed', blanks.includes(i + 1));
  });
  paint();
  return { rows, paint };
}

// ---------- calling out scores (trial) ----------
// Only shows on phones that have opened the trial page (#/voice), until they turn it off there.
const voiceTrial = {
  get on() { return localStorage.getItem('sst_voice') === '1'; },
  set on(v) { v ? localStorage.setItem('sst_voice', '1') : localStorage.removeItem('sst_voice'); },
};
let listening = null;
window.addEventListener('hashchange', () => { listening?.cancel(); listening = null; });

function voicePanel(holes, grid, onChange) {
  listening?.cancel(); listening = null;
  let last = 0, named = null, before = null;
  const said = h('div', { class: 'voice-said', role: 'status', 'aria-live': 'polite' });
  const mic = h('button', { type: 'button', class: 'voice-mic' });
  const idle = () => { listening = null; mic.textContent = '🎤 Call out scores'; mic.classList.remove('live'); };

  function take(text) {
    const { calls, unclear } = parseCalls(text);
    const done = applyCalls(holes, calls, last, named);
    const changed = done.filled.length > 0;
    if (changed || done.blanks.length) before = { was: done.filled.map((n) => [n, holes[n - 1]]), last, named };
    holes.splice(0, 18, ...done.holes); ({ last, named } = done);
    grid.paint(done.filled, done.blanks); onChange();
    fill(said,
      h('div', { class: 'muted' }, `Heard: “${text}”`),
      done.blanks.length ? h('div', { class: 'flag' }, `Not sure about hole ${done.blanks.join(', ')}. Tap the points in yourself.`) : null,
      unclear.length ? h('div', { class: 'flag' }, `Didn’t understand: ${unclear.map((t) => `“${t}”`).join(', ')}. Check no hole was missed.`) : null,
      changed ? h('div', { class: 'voice-chips' }, done.filled.map((n) => h('span', { class: 'pill open' }, `Hole ${n}: `, h('strong', {}, holes[n - 1])))) : null,
      changed ? h('div', {}, 'Check these against your card before you submit.')
        : !named ? h('div', { class: 'flag' }, done.extra ? 'All 18 holes are filled in. To change one, say its number first, like “hole 7, two”.' : 'No scores filled in. Call out points from 0 to 5, like “two, three, blob”.') : null,
      changed && done.extra ? h('div', { class: 'flag' }, 'You called out more scores than there were empty holes, so check for an extra one.') : null,
      named ? h('div', { class: 'flag' }, `Hole ${named}: now call out its points.`) : null,
      before && (changed || done.blanks.length) ? h('button', { type: 'button', class: 'ghost small', onclick: () => {
        before.was.forEach(([n, v]) => { holes[n - 1] = v; }); ({ last, named } = before); before = null;
        grid.paint(); onChange(); fill(said, h('div', { class: 'muted' }, 'Undone. Those scores have been taken off.'));
      } }, 'Undo') : null);
  }

  const typed = h('input', { type: 'text', autocomplete: 'off', placeholder: 'two three blob…', 'aria-label': 'Scores from your keyboard microphone' });
  const keyboard = h('details', { open: !canListen() }, h('summary', {}, 'Use the keyboard’s microphone instead'),
    h('p', { class: 'muted' }, 'Tap the box, tap the microphone on your phone’s keyboard, call out your scores, then press Fill in. No microphone on an iPhone keyboard? Turn on Enable Dictation in Settings > General > Keyboard.'),
    h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); if (typed.value.trim()) { take(typed.value.trim()); typed.value = ''; typed.blur(); } } },
      typed, h('button', {}, 'Fill in')));
  const problem = (error, detail) => {
    const blocked = error === 'not-allowed' || error === 'service-not-allowed';
    const [why, fix] = blocked ? refusedAdvice(error, detail) : [];
    fill(said, h('div', { class: 'flag' }, blocked ? [h('strong', {}, why), ' ', fix]
      : error === 'network' ? 'Calling out scores needs a signal. Try again, or tap your points in.'
      : 'Didn’t hear anything. Try again closer to the phone, or use the keyboard’s microphone below.'),
      // For screenshots: says exactly what the phone objected to.
      h('div', { class: 'muted', style: 'font-size:.85rem' }, `Phone’s reason: ${error}${detail ? ` (${detail})` : ''}`));
    keyboard.open = true;
    said.scrollIntoView({ block: 'start' });
  };
  mic.addEventListener('click', () => {
    if (listening) { listening.stop(); mic.textContent = 'Working it out…'; return; }
    mic.textContent = '🔴 Listening… tap when done'; mic.classList.add('live');
    fill(said, h('div', { class: 'muted' }, named ? `Call out the points for hole ${named}.` : 'Call out your points now.'));
    listening = listen({
      onText: (t) => fill(said, h('div', { class: 'muted' }, `“${t}”`)),
      onDone: ({ text, error, detail }) => { idle(); text ? take(text) : problem(error, detail); },
    });
  });
  idle();
  return h('div', { class: 'card voice' },
    h('div', { class: 'row spread' }, h('strong', {}, 'Call out your scores'), h('a', { href: '#/voice', class: 'pill' }, 'Trial · help')),
    h('p', { class: 'muted' }, 'Say your Stableford points in hole order, like “two, three, blob, one”. To pick a hole, say “hole 7, two”.'),
    canListen() ? mic : null, said, keyboard);
}

// The trial page sent to testers. Opening it turns voice on for that phone and gives them a practice card.
function voicePage(off) {
  if (off) {
    voiceTrial.on = false;
    return show(h('h1', {}, 'Voice trial turned off'), h('p', {}, 'The microphone has gone from Enter score on this phone. Thanks for trying it.'),
      h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/' }, 'Home'), h('a', { class: 'btn ghost', href: '#/voice' }, 'Turn it back on')));
  }
  voiceTrial.on = true;
  const holes = Array(18).fill(null);
  const totalEl = h('strong');
  const update = () => { totalEl.textContent = `${holes.reduce((a, b) => a + (b || 0), 0)} points · ${holes.filter((x) => x != null).length} of 18 holes`; };
  const grid = pointsGrid(holes, update);
  show(h('h1', {}, '🎤 Voice scoring trial'),
    h('p', {}, 'Practise here as often as you like. ', h('strong', {}, 'Nothing on this page is saved or sent in.')),
    voicePanel(holes, grid, update),
    h('div', { class: 'holes' }, grid.rows),
    h('div', { class: 'total row spread' }, totalEl, h('button', { class: 'ghost', onclick: () => voicePage() }, 'Clear the card')),
    h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Using it for a real round'),
      h('p', {}, 'The same microphone is now on ', h('a', { href: '#/score' }, 'Enter score'), ' in this browser. Check every hole before you press Submit score.'),
      h('p', {}, 'If you normally open the app from an icon on your home screen, it may not show there. Open the trial link again instead.'),
      h('p', {}, 'If it gets a score wrong, screenshot the “Heard” line and send it to Darren with the make of your phone.'),
      h('p', { class: 'muted' }, 'Your phone turns speech into words, and may send the sound to Apple or Google to do it. The app doesn’t keep any recording.'),
      h('a', { href: '#/voice/off' }, 'Turn the trial off on this phone')));
  update();
}

// Saves through the save_score database function, which still works while results are hidden.
// Falls back to a plain upsert if hide-results.sql hasn't been run yet.
async function saveScore(row) {
  const { error } = await db.rpc('save_score', { p_event: row.event_id, p_player: row.player_id, p_holes: row.holes, p_pin: row.pin ?? null });
  if (!error) return;
  if (error.code === 'PGRST202' || /save_score/.test(error.message || '')) return q(db.from('scores').upsert(row, { onConflict: 'event_id,player_id' }));
  throw error;
}

async function resultsView(ev, root) {
  const [plist, bks, scores, results, cards] = await Promise.all([
    players(), q(db.from('bookings').select('*').eq('event_id', ev.id)), q(db.from('scores').select('*').eq('event_id', ev.id)),
    q(db.from('results').select('*').eq('event_id', ev.id)), courseCards().catch(() => ({})),
  ]);
  const admin = resultsHidden(ev) && await isAdmin().catch(() => false);
  if (resultsHidden(ev) && !admin) return fill(root, hiddenNotice(ev, bks, await scoresIn(ev.id).catch(() => new Set())));
  const P = byId(plist); const R = Object.fromEntries(results.map((r) => [r.player_id, r]));
  const slotOf = Object.fromEntries(bks.map((b) => [b.player_id, b.slot]));
  const final = ev.status === 'final';
  const paid = results.some((r) => Number(r.earnings));
  const sorted = [...scores].sort(byPoints((s) => ({ total: s.total, hc: R[s.player_id]?.prev_hcap ?? P[s.player_id]?.handicap, name: P[s.player_id]?.name })));
  let pos = 0, last = null;
  const rows = sorted.map((s, i) => {
    if (s.total !== last) { pos = i + 1; last = s.total; }
    const r = R[s.player_id];
    return h('tr', {}, h('td', { class: 'num' }, pos), h('td', {}, P[s.player_id]?.name, r?.team_win ? ' 🏆' : ''),
      h('td', {}, slotOf[s.player_id] != null ? groupLetter(ev, slotOf[s.player_id]) : ''), h('td', { class: 'num' }, s.total),
      final ? h('td', { class: 'num' }, r ? `${formatHandicap(r.prev_hcap)} → ${formatHandicap(r.new_hcap)}` : '') : null,
      paid ? h('td', { class: 'num' }, r && Number(r.earnings) ? [money(r.earnings), winningsDetail(r)] : '') : null);
  });
  const wrap = h('div', {}, admin ? hiddenBanner() : null,
    h('div', { class: 'row spread' }, h('p', { class: 'muted', style: 'margin:0' }, `${scores.length} of ${bks.length} scores in${final ? ' · final' : ''}`),
      h('button', { class: 'ghost small', onclick: () => wrap.classList.toggle('present') }, 'Big screen')),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '#'), h('th', {}, 'Player'), h('th', {}, 'Grp'), h('th', { class: 'num' }, 'Pts'),
      final ? h('th', { class: 'num' }, 'Handicap') : null, paid ? h('th', { class: 'num' }, 'Winnings') : null)), h('tbody', {}, rows)),
    skinsDraw(ev, scores, P, R, cards),
    teamGameSection(ev, bks, scores, results, P, cards));
  fill(root, wrap);
}

// The team game for an event: every group's score by that week's game, best first, and hole by hole.
// Shown on the event's results tab and on the Results by date page.
function teamGameSection(ev, bks, scores, results, P, cards) {
  const slotOf = Object.fromEntries(bks.map((b) => [b.player_id, b.slot]));
  const { game, list: teams, missing } = teamStandings(ev, bks, scores, cards);
  const teamName = (t) => `Group ${groupLetter(ev, t.slot)} (${teeLabel(ev, t.slot)})`;
  const groupRows = teams.map((t, i) => h('tr', {}, h('td', { class: 'num' }, i + 1),
    h('td', {}, teamName(t), results.some((r) => r.team_win && slotOf[r.player_id] === t.slot) ? ' 🏆' : '',
      h('div', { class: 'muted', style: 'font-size:.85rem' }, t.scores.map((s) => P[s.player_id]?.name).join(', '))),
    h('td', { class: 'num' }, t.scores.length < t.booked ? h('span', { class: 'flag' }, `${t.scores.length} of ${t.booked}`) : t.scores.length,
      t.ghost ? h('div', { class: 'muted', style: 'font-size:.8rem' }, '3-ball + median') : game.players && t.booked && t.booked !== game.players ? h('div', { class: 'muted', style: 'font-size:.8rem' }, `${t.booked}-ball`) : null),
    h('td', { class: 'num' }, h('strong', {}, t.total))));
  const holeTable = teams.length ? h('details', { style: 'margin-top:8px' }, h('summary', {}, 'Team scores hole by hole'),
    h('div', { class: 'scroll', style: 'overflow-x:auto' }, h('table', { class: 'cards' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Group'), Array.from({ length: 18 }, (_, i) => h('th', { class: 'num' }, i + 1)), h('th', { class: 'num' }, 'Total'))),
      h('tbody', {}, teams.map((t) => h('tr', {}, h('td', {}, groupLetter(ev, t.slot)), t.holes.map((x) => h('td', { class: 'num' }, x)), h('td', { class: 'num' }, h('strong', {}, t.total)))))))) : null;
  return [
    missing && scores.length ? [h('h2', {}, `Team game: ${game.name}`), h('p', { class: 'flag' }, `Team scores need the ${missing} for each hole at ${ev.course}. The organiser can add it in the courses table.`)] : null,
    groupRows.length ? [h('h2', {}, `Team game: ${game.name}`), h('p', { class: 'muted', style: 'margin-top:0' }, game.rules, teams.some((t) => t.ghost) ? ' A 3-ball gets an imaginary 4th player whose score on each hole is the middle of the 3 scores.' : ''),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '#'), h('th', {}, 'Group'), h('th', { class: 'num' }, 'Cards'), h('th', { class: 'num' }, 'Team score'))), h('tbody', {}, groupRows)),
      holeTable] : null,
  ].flat();
}

// What a player's winnings were made of, from the winnings page.
function winningsDetail(r) {
  const w = r.winnings;
  if (!w) return r.skins ? h('div', { class: 'muted', style: 'font-size:.8rem' }, `${r.skins} skin${r.skins > 1 ? 's' : ''}`) : null;
  const bits = [w.team ? 'team' : null, w.prize ? w.pos : null, w.skins ? `${r.skins} skin${r.skins > 1 ? 's' : ''}` : null, w.other ? 'other' : null].filter(Boolean);
  return h('div', { class: 'muted', style: 'font-size:.8rem;white-space:nowrap' }, bits.join(' · '));
}
// The skins draw so far, for players to follow along.
function skinsDraw(ev, scores, P, R = {}, cards = {}) {
  const w = ev.winnings;
  if (!w?.order?.length) return null;
  const sk = skinsScores(ev, scores, (id) => Number(R[id]?.prev_hcap ?? P[id]?.handicap ?? 0), cards);
  const { draws, carry } = playSkins(w.order, sk.scores, w.players ?? scores.length, w.manual || {});
  const name = (pid) => P[pid]?.name || '?';
  return [h('h2', {}, `🎲 Skins (${draws.length > 18 ? `18 holes + ${draws.length - 18} extra` : `${draws.length} of 18 holes`} drawn)`),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', { class: 'num' }, 'Draw'), h('th', { class: 'num' }, 'Hole'), h('th', { class: 'num' }, 'Pot'), h('th', {}, 'Won by'))),
      h('tbody', {}, draws.map((d, i) => h('tr', {}, h('td', { class: 'num' }, i + 1), h('td', { class: 'num' }, d.hole), h('td', { class: 'num' }, `£${d.pot}`),
        h('td', {}, d.winner ? [h('strong', {}, name(d.winner)), d.manual ? '' : h('span', { class: 'muted' }, ` (${d.best} pts)`)] : h('span', { class: 'muted' }, 'Rolls on')))).reverse())),
    skinsNote(sk, ev.course),
    draws.length >= 18 && carry ? h('p', { class: 'muted' }, `£${carry} still to be won: more holes are being drawn.`) : null];
}

// Events that also get a Divisions results page: the field split into two equal halves
// by the handicap played off, with a Stableford leaderboard for each half.
const DIVISION_DATES = ['2026-12-23'];

// The field is everyone booked in (plus anyone with a score but no booking), so the
// divisions stay put while scores come in. Lowest handicaps go in Division 1; with an
// odd number the extra player goes in Division 1. Equal handicaps on the line are split by name.
function splitDivisions(bks, scores, P, R) {
  const ids = [...new Set([...bks.map((b) => b.player_id), ...scores.map((s) => s.player_id)])].filter((id) => P[id]);
  const hc = (id) => Number(R[id]?.prev_hcap ?? P[id].handicap ?? 0);
  ids.sort((a, b) => hc(a) - hc(b) || P[a].name.localeCompare(P[b].name));
  const half = Math.ceil(ids.length / 2);
  return { hc, divs: [ids.slice(0, half), ids.slice(half)] };
}

// Prizes for each division: 1st to 4th, a booby for last, and nearest the pin on every par 3.
// Nearest the pin comes from the distances players enter with their score, hole by hole in
// order; nobody wins more than one, so a player already holding one is skipped for the next
// nearest. The organiser can override any hole. A player can win a place and a nearest the pin.
const PLACE_PRIZES = 4;
const par3Holes = (cards, course) => (cards[course]?.par || []).map((p, i) => (Number(p) === 3 ? i + 1 : null)).filter(Boolean);
// Distances are entered and shown in metres and centimetres but stored in inches, as they were
// when players entered feet and inches, so older entries and new ones compare correctly.
const pinCm = (inches) => Math.round(Number(inches) * 2.54);
const cmToPin = (cm) => Math.round((cm / 2.54) * 10000) / 10000;
const fmtPin = (inches) => { const cm = pinCm(inches); return `${Math.floor(cm / 100)}m ${cm % 100}cm`; };
// For days with no tape measures (shoes: true in SPOT_PRIZES), distances are counted in shoes.
// A shoe is stored as 12 inches, whatever its size, so the numbers come back just as typed.
const SHOE_INCHES = 12;
const pinShoes = (inches) => Math.round((Number(inches) / SHOE_INCHES) * 10) / 10;
const shoesToPin = (n) => Math.round(n * 10) / 10 * SHOE_INCHES;
const fmtShoes = (inches) => { const n = pinShoes(inches); return `${n} shoe${n === 1 ? '' : 's'}`; };
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
function divisionPrizes(ids, S, P, ntp, par3s, hc) {
  // No countback: equal points share the position (two on 40 are joint 1st, the next is 3rd).
  const ranked = ids.filter((id) => S[id]).sort(byPoints((id) => ({ total: S[id].total, hc: hc(id), name: P[id].name })));
  const pos = (id) => 1 + ranked.filter((x) => S[x].total > S[id].total).length;
  const tied = (id) => ranked.filter((x) => S[x].total === S[id].total).length > 1;
  const prize = {}; const problems = []; const pins = {};
  const add = (id, label) => { (prize[id] ||= []).push(label); };
  ranked.filter((id) => pos(id) <= PLACE_PRIZES).forEach((id) => add(id, `${tied(id) ? 'Joint ' : ''}${ordinal(pos(id))}`));
  const lastId = ranked[ranked.length - 1];
  if (lastId && pos(lastId) > PLACE_PRIZES) ranked.filter((id) => S[id].total === S[lastId].total).forEach((id) => add(id, tied(id) ? 'Joint booby prize' : 'Booby prize'));
  const ntpWon = new Set();
  for (const hole of par3s) {
    const list = ids.filter((id) => S[id]?.pin?.[hole] != null).map((id) => ({ id, d: Number(S[id].pin[hole]) }))
      .sort((a, b) => a.d - b.d || P[a.id].name.localeCompare(P[b.id].name));
    const chosen = ntp[hole] && ids.includes(ntp[hole]) ? ntp[hole] : null;
    let winner = chosen;
    if (chosen && ntpWon.has(chosen)) { problems.push(`${P[chosen].name} is picked for nearest the pin on hole ${hole} but already has one.`); winner = null; }
    if (!chosen) winner = list.find((x) => !ntpWon.has(x.id))?.id || null;
    pins[hole] = { list, winner, manual: !!chosen };
    if (winner) { ntpWon.add(winner); add(winner, `Nearest the pin, hole ${hole}`); }
  }
  return { ranked, prize, problems, pins };
}

// Events with spot prizes for the whole field: nearest the pin in two shots, and longest drive.
const SPOT_PRIZES = {
  '2026-12-31': { title: 'Bert\'s spot prizes', pinInTwo: [1, 6, 10, 14, 18], longestDrive: [15], shoes: true,
    rule: 'You can win more than one, but you must stay for the presentation to win a prize.' },
};
const holeList = (holes) => `hole${holes.length > 1 ? 's' : ''} ${holes.length > 1 ? `${holes.slice(0, -1).join(', ')} and ${holes[holes.length - 1]}` : holes[0]}`;
const spotPrizeLine = (spot) => `Nearest the pin in two on ${holeList(spot.pinInTwo)}. Longest drive on ${holeList(spot.longestDrive)}. ${spot.rule}`;
// Nearest the pin in two comes from the distances players enter with their score; an equal
// nearest is shared. The organiser can pick any winner instead, and always picks the longest
// drive. Picks are kept in events.ntp.spot, by prize: {"pin1": player_id, "drive15": player_id}.
function spotPrizes(ev, scores, P) {
  const spot = SPOT_PRIZES[ev.event_date];
  if (!spot) return [];
  const picks = ev.ntp?.spot || {};
  const row = (key, hole, label, list) => {
    const picked = P[picks[key]] ? picks[key] : null;
    return { key, hole, label, list, picked, winners: picked ? [picked] : list.filter((x) => pinCm(x.d) === pinCm(list[0].d)).map((x) => x.id) };
  };
  return [
    ...spot.pinInTwo.map((hole) => row(`pin${hole}`, hole, 'Nearest the pin in two', scores
      .filter((s) => P[s.player_id] && s.pin?.[hole] != null).map((s) => ({ id: s.player_id, d: Number(s.pin[hole]) }))
      .sort((a, b) => a.d - b.d || P[a.id].name.localeCompare(P[b.id].name)))),
    ...spot.longestDrive.map((hole) => row(`drive${hole}`, hole, 'Longest drive', [])),
  ];
}

async function spotPrizesView(ev, root) {
  const [plist, bks, scores, admin] = await Promise.all([
    players(), q(db.from('bookings').select('*').eq('event_id', ev.id)), q(db.from('scores').select('*').eq('event_id', ev.id)), isAdmin().catch(() => false),
  ]);
  const P = byId(plist); const spot = SPOT_PRIZES[ev.event_date];
  const intro = h('p', {}, h('strong', {}, `${spot.title}: `), spotPrizeLine(spot));
  if (resultsHidden(ev) && !admin) return fill(root, intro, hiddenNotice(ev, bks, await scoresIn(ev.id).catch(() => new Set())));
  const rows = spotPrizes(ev, scores, P);
  const field = [...new Set([...bks, ...scores].map((x) => x.player_id))].filter((id) => P[id]).sort((a, b) => P[a].name.localeCompare(P[b].name));
  async function pick(key, value) {
    const picks = { ...(ev.ntp?.spot || {}) };
    if (value) picks[key] = Number(value); else delete picks[key];
    try { await q(db.from('events').update({ ntp: { ...(ev.ntp || {}), spot: picks } }).eq('id', ev.id)); toast('Spot prize saved'); route(); } catch (e) { fail(e); }
  }
  const pins = rows.filter((r) => r.key.startsWith('pin')); const drives = rows.filter((r) => !r.key.startsWith('pin'));
  const names = (r) => r.winners.map((id) => P[id].name).join(' and ');
  const wrap = h('div', {}, resultsHidden(ev) ? hiddenBanner() : null,
    h('div', { class: 'row spread' }, h('p', { class: 'muted', style: 'margin:0' }, `${scores.length} of ${bks.length} scores in${ev.status === 'final' ? ' · final' : ''}`),
      h('button', { class: 'ghost small', onclick: () => wrap.classList.toggle('present') }, 'Big screen')),
    intro,
    h('h2', {}, 'Nearest the pin in two'),
    h('p', { class: 'muted', style: 'margin-top:0' }, spot.shoes
      ? 'No tape measures today, so measure in shoes 👞: if you\'re on the green in two, count the shoes from your ball to the pin, heel to toe, and enter the number with your score. Halves are fine, like 6.5.'
      : 'If you\'re on the green in two, enter your distance from the pin with your score.'),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Hole'), h('th', {}, 'Nearest'), h('th', {}, '2nd'), h('th', {}, '3rd'))),
      h('tbody', {}, pins.map((r) => h('tr', {}, h('td', {}, r.hole), [0, 1, 2].map((k) => h('td', {}, r.list[k]
        ? [r.winners.includes(r.list[k].id) ? h('strong', {}, `🏅 ${P[r.list[k].id].name}`) : P[r.list[k].id].name, ' ', h('span', { class: 'muted' }, (spot.shoes ? fmtShoes : fmtPin)(r.list[k].d))] : '')))))),
    pins.some((r) => r.picked) ? h('p', {}, 'Picked by the organiser: ', pins.filter((r) => r.picked).map((r) => `hole ${r.hole}, ${names(r)}`).join(' · ')) : null,
    h('h2', {}, 'Longest drive'),
    drives.map((r) => h('p', {}, `Hole ${r.hole}: `, r.winners.length ? h('strong', {}, `🏅 ${names(r)}`) : h('span', { class: 'muted' }, 'no winner recorded yet'))),
    admin ? h('details', { class: 'card', open: true }, h('summary', {}, 'Pick the winners (organiser)'),
      h('p', { class: 'muted' }, 'Pick the longest drive here. Leave a nearest the pin on "From distances" to use what players entered. If a winner hasn\'t stayed for the presentation, pick the next nearest instead.'),
      h('div', { class: 'row', style: 'flex-wrap:wrap;gap:8px' }, rows.map((r) => h('label', {}, `${r.label}, hole ${r.hole} `,
        h('select', { onchange: (e) => pick(r.key, e.target.value) }, h('option', { value: '' }, r.key.startsWith('pin') ? 'From distances' : 'Not picked yet'),
          field.map((id) => h('option', { value: id, selected: r.picked === id }, P[id].name))))))) : null);
  fill(root, wrap);
}

async function divisionsView(ev, root) {
  const [plist, bks, scores, results, cards, admin] = await Promise.all([
    players(), q(db.from('bookings').select('*').eq('event_id', ev.id)), q(db.from('scores').select('*').eq('event_id', ev.id)),
    q(db.from('results').select('*').eq('event_id', ev.id)), courseCards().catch(() => ({})), isAdmin().catch(() => false),
  ]);
  const P = byId(plist); const R = Object.fromEntries(results.map((r) => [r.player_id, r]));
  if (resultsHidden(ev) && !admin) return fill(root, hiddenNotice(ev, bks, await scoresIn(ev.id).catch(() => new Set())));
  const S = Object.fromEntries(scores.map((s) => [s.player_id, s]));
  const slotOf = Object.fromEntries(bks.map((b) => [b.player_id, b.slot]));
  const { hc, divs } = splitDivisions(bks, scores, P, R);
  const par3s = par3Holes(cards, ev.course);
  const allNtp = ev.ntp || {};
  const final = ev.status === 'final';
  async function saveNtp(n, hole, value) {
    const next = { ...allNtp, [n]: { ...(allNtp[n] || {}) } };
    if (value === '') delete next[n][hole]; else next[n][hole] = Number(value);
    try { await q(db.from('events').update({ ntp: next }).eq('id', ev.id)); toast('Nearest the pin saved'); route(); }
    catch (e) {
      fail(/ntp/.test(e?.message || '') ? new Error('Run this once in Supabase > SQL Editor first: alter table events add column if not exists ntp jsonb not null default \'{}\';') : e);
    }
  }
  const board = (ids, n) => {
    if (!ids.length) return null;
    const ntp = allNtp[n] || {};
    const { ranked, prize, problems, pins } = divisionPrizes(ids, S, P, ntp, par3s, hc);
    const pinTable = par3s.length ? h('div', {}, h('h3', {}, `Division ${n} nearest the pin`),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Hole'), h('th', {}, 'Nearest'), h('th', {}, '2nd'), h('th', {}, '3rd'))),
        h('tbody', {}, par3s.map((hole) => {
          const { list, winner } = pins[hole];
          return h('tr', {}, h('td', {}, hole), [0, 1, 2].map((k) => h('td', {}, list[k]
            ? [list[k].id === winner ? h('strong', {}, `🏅 ${P[list[k].id].name}`) : P[list[k].id].name, ' ', h('span', { class: 'muted' }, fmtPin(list[k].d))] : '')));
        }))),
      par3s.some((hole) => pins[hole].manual || (pins[hole].winner && !pins[hole].list.slice(0, 3).some((x) => x.id === pins[hole].winner)))
        ? h('p', { class: 'muted' }, par3s.filter((hole) => pins[hole].winner).map((hole) => `Hole ${hole}: ${P[pins[hole].winner].name}${pins[hole].manual ? ' (organiser)' : ''}`).join(' · ')) : null) : null;
    const range = `Handicaps ${formatHandicap(hc(ids[0]))} to ${formatHandicap(hc(ids[ids.length - 1]))}`;
    const waiting = ids.filter((id) => !S[id]).sort((a, b) => P[a].name.localeCompare(P[b].name));
    let pos = 0, last = null;
    const rows = ranked.map((id, i) => {
      if (S[id].total !== last) { pos = i + 1; last = S[id].total; }
      return h('tr', {}, h('td', { class: 'num' }, pos), h('td', {}, P[id].name), h('td', {}, slotOf[id] != null ? LETTERS[slotOf[id]] : ''),
        h('td', { class: 'num' }, formatHandicap(hc(id))), h('td', { class: 'num' }, h('strong', {}, S[id].total)), h('td', {}, prize[id] ? `🏅 ${prize[id].join(' · ')}` : ''));
    }).concat(waiting.map((id) => h('tr', { class: 'muted' }, h('td', { class: 'num' }, ''), h('td', {}, P[id].name),
      h('td', {}, slotOf[id] != null ? LETTERS[slotOf[id]] : ''), h('td', { class: 'num' }, formatHandicap(hc(id))), h('td', { class: 'num' }, '–'), h('td', {}, ''))));
    const order = (label) => (/^(Joint )?\d/.test(label) ? Number.parseInt(label.replace(/^Joint /, ''), 10) : /booby/i.test(label) ? 50 : 100 + Number.parseInt(label.replace(/\D/g, ''), 10));
    const winners = Object.entries(prize).flatMap(([id, labels]) => labels.map((l) => [id, l])).sort((a, b) => order(a[1]) - order(b[1]));
    const ntpPicker = admin && par3s.length ? h('details', { style: 'margin-top:8px' }, h('summary', {}, `Change a nearest the pin winner, Division ${n} (organiser)`),
      h('p', { class: 'muted' }, 'Leave a hole on "From distances" to use what players entered.'),
      h('div', { class: 'row', style: 'flex-wrap:wrap;gap:8px;margin-top:8px' }, par3s.map((hole) => h('label', {}, `Hole ${hole} `,
        h('select', { onchange: (e) => saveNtp(n, hole, e.target.value) }, h('option', { value: '' }, 'From distances'),
          [...ids].sort((a, b) => P[a].name.localeCompare(P[b].name)).map((id) => h('option', { value: id, selected: ntp[hole] === id }, P[id].name))))))) : null;
    return [h('h2', {}, `Division ${n}`), h('p', { class: 'muted', style: 'margin-top:0' }, `${range} · ${ids.length} players`),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '#'), h('th', {}, 'Player'), h('th', {}, 'Grp'),
        h('th', { class: 'num' }, 'Hcap'), h('th', { class: 'num' }, 'Pts'), h('th', {}, 'Prize'))), h('tbody', {}, rows)),
      pinTable,
      h('div', {}, problems.map((t) => h('p', { class: 'flag' }, t))),
      winners.length ? h('div', {}, h('h3', {}, `Division ${n} prizes${final ? '' : ' (provisional)'}`),
        h('ul', {}, winners.map(([id, label]) => h('li', {}, `${label}: ${P[id].name}`)))) : null,
      ntpPicker];
  };
  const wrap = h('div', {}, resultsHidden(ev) ? hiddenBanner() : null,
    h('div', { class: 'row spread' }, h('p', { class: 'muted', style: 'margin:0' }, `${scores.length} of ${bks.length} scores in${final ? ' · final' : ''}`),
      h('button', { class: 'ghost small', onclick: () => wrap.classList.toggle('present') }, 'Big screen')),
    h('p', { class: 'muted' }, 'This week the field is split into two equal divisions by the handicap played off, lowest handicaps in Division 1. ',
      `Each division has prizes for 1st to ${ordinal(PLACE_PRIZES)}, a booby prize for last and nearest the pin on every par 3${par3s.length ? ` (holes ${par3s.join(', ')})` : ''}. `,
      'Players enter their distance from the pin on each par 3 with their score. A player can win a place and a nearest the pin, but only one nearest the pin: if the nearest already has one, it goes to the next nearest. There is no countback: equal points share the position.'),
    divs[0].length ? divs.flatMap((ids, i) => board(ids, i + 1) || []) : h('p', { class: 'muted' }, 'Nobody is booked in yet.'));
  fill(root, wrap);
}

// Every group on record as { date, names }: the old score sheets (groups were noted from
// September 2020) plus the app. In the sheets, more than 4 players under one letter is a
// Ryder Cup or two-team day, or a mistyped letter, so it doesn't show who played together.
async function partnerGroups(plist) {
  const [rounds, app] = await Promise.all([allRounds(), appGroups('2013-01-01', today())]);
  const old = new Map();
  for (const r of rounds) {
    if (r.live || !r.team) continue;
    const k = r.round_date + ':' + r.team;
    if (!old.has(k)) old.set(k, { date: r.round_date, names: [] });
    old.get(k).names.push(r.player);
  }
  const people = byId(plist);
  return [...[...old.values()].filter((g) => g.names.length <= 4),
    ...app.map((g) => ({ date: g.date, names: g.ids.map((id) => people[id]?.name).filter(Boolean) }))];
}

// Top 10 for playing with the most different people.
async function mostPartners(root, plist) {
  const groups = await partnerGroups(plist);
  const period = periodPicker(groups.map((g) => ({ round_date: g.date })), render);
  const box = h('div');
  function render() {
    const [from, to] = period.range();
    const met = new Map();
    for (const g of groups) {
      if (g.date < from || g.date > to) continue;
      for (const a of g.names) {
        if (!met.has(a)) met.set(a, new Set());
        for (const b of g.names) if (a !== b) met.get(a).add(b);
      }
    }
    const all = [...met].map(([name, set]) => ({ name, n: set.size })).filter((r) => r.n)
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
    const top = all.slice(0, 10);
    const level = top.length ? all.slice(10).filter((r) => r.n === top[top.length - 1].n).length : 0;
    const meName = plist.find((p) => p.id === me.id)?.name;
    fill(box, top.length ? h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Player'), h('th', { class: 'num' }, 'Different partners'))),
      h('tbody', {}, top.map((r) => h('tr', { class: r.name === meName ? 'me' : '' },
        h('td', {}, `${all.findIndex((x) => x.n === r.n) + 1}. `, playerLink(r.name)), h('td', { class: 'num' }, h('strong', {}, r.n))))))
      : h('p', { class: 'muted' }, 'No groups in these dates.'),
    level ? h('p', { class: 'muted' }, `${level} more ${level === 1 ? 'player is' : 'players are'} level with ${top[top.length - 1].n}.`) : null);
  }
  fill(root, h('div', { class: 'row', style: 'margin-bottom:10px' }, period.el), box,
    h('p', { class: 'muted', style: 'font-size:.85rem' }, 'Groups have been recorded since September 2020. Ryder Cup and other big team days are left out, as the sheets don\'t show who played with whom.'));
  render();
}

async function partnersPage() {
  const plist = await players();
  const season = seasonOf(today());
  const { counts, played } = await partnerCounts(season);
  const root = h('div');
  function view(p) {
    me.id = me.id || p.id;
    const others = plist.filter((o) => o.id !== p.id && played.has(o.id));
    const withN = others.map((o) => [o, counts.get(p.id + ':' + o.id) || 0]);
    const yet = withN.filter(([, n]) => !n).map(([o]) => o.name);
    const done = withN.filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
    fill(root, 
      h('div', { class: 'row spread' }, h('h2', { style: 'margin:0' }, p.name), h('button', { class: 'ghost small', onclick: () => pick() }, 'Someone else')),
      h('p', {}, `Still to play with this season: ${yet.length} of ${others.length}`),
      h('div', { class: 'card' }, yet.length ? yet.join(', ') : 'Everyone! 🎉'),
      h('h2', {}, 'Played with'),
      done.length ? h('table', {}, h('tbody', {}, done.map(([o, n]) => h('tr', {}, h('td', {}, o.name), h('td', { class: 'num' }, `${n}×`))))) : h('p', { class: 'muted' }, 'No rounds yet this season.'));
  }
  function pick() { fill(root, namePicker(plist, view)); }
  const top = h('div', {}, h('p', { class: 'muted' }, 'Loading…'));
  show(h('h1', {}, 'Most different playing partners: top 10'), top,
    h('h1', { style: 'margin-top:1.4em' }, `Playing partners ${season}`), h('p', { class: 'muted' }, 'Worked out from the tee-time groups of each event this season.'), root);
  const who = me.id && plist.find((p) => p.id === me.id);
  who ? view(who) : pick();
  // The rest of the page works without the top 10, so it doesn't wait for it or fail with it.
  mostPartners(top, plist).catch((err) => { console.error(err); fill(top, h('p', { class: 'muted' }, 'The top 10 couldn\'t be loaded. Refresh the page to try again.')); });
}

// ---------- history and charts (all rounds: the old spreadsheets plus the app) ----------
let roundsCache = null, coursesCache = null;
async function allRounds() {
  if (roundsCache) return roundsCache;
  const out = await qAll(() => db.from('all_rounds').select('*').order('round_date').order('key'));
  out.forEach((r) => { r.earnings = Number(r.earnings || 0); r.new_hcap = r.new_hcap == null ? null : Number(r.new_hcap); });
  return (roundsCache = out);
}
async function courseCards() {
  if (!coursesCache) coursesCache = Object.fromEntries((await q(db.from('courses').select('*'))).map((c) => [c.code, c]));
  return coursesCache;
}
const avgOf = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const money = (n) => '£' + Number(n || 0).toFixed(2);
const shortDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: '2-digit' });
const seasonLabel = (y) => `${y} season`;
const playerLink = (name) => h('a', { href: '#/stats/' + encodeURIComponent(name) }, name);

// A "which rounds" picker shared by the chart pages: a season, the last 12 months, all time, a start date or one day.
function periodPicker(rounds, onChange, { initial = 'season', days = false } = {}) {
  const seasons = [...new Set(rounds.map((r) => seasonOf(r.round_date)))].sort((a, b) => b - a);
  const sel = h('select', {},
    h('option', { value: 'season' }, 'This season'), h('option', { value: '12m' }, 'Last 12 months'),
    seasons.map((y) => h('option', { value: 's' + y }, seasonLabel(y))), h('option', { value: 'all' }, 'All time'),
    h('option', { value: 'since' }, 'Since a date…'), days ? h('option', { value: 'day' }, 'One day…') : null);
  sel.value = initial;
  const since = h('input', { type: 'date', value: seasonRange(seasonOf(today()))[0] });
  const daySel = h('select', {});
  const extra = h('span');
  const fillDays = (course) => {
    const ds = [...new Set(rounds.filter((r) => !course || r.course === course).map((r) => r.round_date))].sort().reverse();
    const keep = daySel.value;
    fill(daySel, ds.map((d) => h('option', { value: d }, fmtDate(d))));
    if (ds.includes(keep)) daySel.value = keep;
  };
  fillDays();
  function range() {
    const v = sel.value;
    if (v === 'season') return seasonRange(seasonOf(today()));
    if (v === '12m') { const d = new Date(); d.setFullYear(d.getFullYear() - 1); return [d.toISOString().slice(0, 10), '9999-12-31']; }
    if (v === 'all') return ['0000-01-01', '9999-12-31'];
    if (v === 'since') return [since.value || '0000-01-01', '9999-12-31'];
    if (v === 'day') return [daySel.value, daySel.value];
    return seasonRange(Number(v.slice(1)));
  }
  const describe = () => {
    const v = sel.value;
    return v === 'since' ? `since ${fmtDate(since.value)}` : v === 'day' ? `on ${fmtDate(daySel.value)}` : v === 'all' ? 'all time'
      : v === '12m' ? 'in the last 12 months' : v === 'season' ? `in the ${seasonLabel(seasonOf(today()))}` : `in the ${seasonLabel(Number(v.slice(1)))}`;
  };
  const sync = () => { fill(extra, sel.value === 'since' ? since : sel.value === 'day' ? daySel : null); onChange(); };
  sel.addEventListener('change', sync); since.addEventListener('change', onChange); daySel.addEventListener('change', onChange);
  fill(extra, sel.value === 'since' ? since : sel.value === 'day' ? daySel : null);
  return { el: h('span', { class: 'row' }, sel, extra), range, describe, fillDays };
}
function courseSelect(rounds, { all = true, initial = 'WWGC', holesOnly = false } = {}) {
  const courses = [...new Set(rounds.filter((r) => !holesOnly || r.holes).map((r) => r.course))].sort();
  return h('select', {}, all ? h('option', { value: '' }, 'All courses') : null,
    courses.map((c) => h('option', { value: c, selected: c === initial }, c)));
}
function loading(title) { show(h('h1', {}, title), h('p', { class: 'muted' }, 'Loading every round since the first Sunshine Tour…')); }

// Points by date: every card from one day, best score on each hole picked out.
// Tabs across the top of Results. The spreadsheet lives in Google Drive, so its tab opens it there.
const resultsTabs = (on) => h('div', { class: 'tabs results-tabs' },
  h('a', { href: '#/history', class: on === 'date' ? 'on' : '' }, 'By date'),
  h('a', { href: '#/money', class: on === 'money' ? 'on' : '' }, 'Money winners'),
  MONEY_LIST_URL ? h('a', { href: MONEY_LIST_URL, target: '_blank', rel: 'noopener' }, '2027 spreadsheet ↗') : null);
async function historyPage(date) {
  loading('Results by date');
  const rounds = await allRounds();
  const dates = [...new Set(rounds.map((r) => r.round_date))].sort().reverse();
  if (!dates.length) return show(h('h1', {}, 'Results by date'), h('p', { class: 'muted' }, 'No rounds yet. The organiser needs to import the history (see the README).'));
  const sel = h('select', {}, dates.map((d) => h('option', { value: d }, fmtDate(d) + ' · ' + rounds.find((r) => r.round_date === d).course)));
  sel.value = dates.includes(date) ? date : dates[0];
  const root = h('div');
  // Rounds played in the app get the week's own team game and the start list's group letters, from
  // the event itself. Older rounds only have a team letter, so theirs is points added together.
  const played = {};
  const playedOn = (d) => (played[d] ||= (async () => {
    const evs = await q(db.from('events').select('*').eq('event_date', d));
    const [plist, cards] = await Promise.all([players(), courseCards().catch(() => ({}))]);
    const P = byId(plist);
    return Promise.all(evs.map(async (ev) => {
      const [bks, scores, results] = await Promise.all(['bookings', 'scores', 'results'].map((t) => q(db.from(t).select('*').eq('event_id', ev.id))));
      const slotOf = Object.fromEntries(bks.map((b) => [b.player_id, b.slot]));
      return { letters: Object.fromEntries(scores.map((s) => ['s' + s.id, slotOf[s.player_id] != null ? groupLetter(ev, slotOf[s.player_id]) : ''])),
        section: () => teamGameSection(ev, bks, scores, results, P, cards) };
    }));
  })().catch((e) => { delete played[d]; throw e; }));
  const go = (step) => { const i = dates.indexOf(sel.value) + step; if (i >= 0 && i < dates.length) { sel.value = dates[i]; render(); } };
  async function render() {
    const d = sel.value;
    history.replaceState(null, '', '#/history/' + d);
    let evs = [];
    if (rounds.some((r) => r.round_date === d && r.live)) {
      try { evs = await playedOn(d); } catch (e) { fail(e); }
      if (sel.value !== d) return; // another date was picked meanwhile
    }
    const letters = Object.assign({}, ...evs.map((x) => x.letters));
    const teamOf = (r) => (r.live ? letters[r.key] : r.team) || '';
    const day = rounds.filter((r) => r.round_date === sel.value).sort(byPoints((r) => ({ total: r.total, hc: r.prev_hcap ?? r.new_hcap, name: r.player })));
    const withHoles = day.filter((r) => r.holes);
    const best = Array.from({ length: 18 }, (_, i) => Math.max(...withHoles.map((r) => r.holes[i])));
    const holeAvg = Array.from({ length: 18 }, (_, i) => avgOf(withHoles.map((r) => r.holes[i])));
    const teams = {};
    day.forEach((r) => { if (r.team && !r.live) (teams[r.team] ||= []).push(r); });
    let pos = 0, last = null;
    const showHoles = withHoles.length > 0;
    fill(root,
      h('p', { class: 'muted' }, `${day.length} players · ${day[0].course} · winner ${day.filter((r) => r.total === day[0].total).map((r) => r.player).join(' & ')} with ${day[0].total} pts`),
      h('div', { style: 'overflow-x:auto' }, h('table', { class: 'scroll cards' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Player'), h('th', {}, 'Team'), showHoles ? best.map((_, i) => h('th', { class: 'num' }, i + 1)) : null,
          h('th', { class: 'num' }, 'Pts'), h('th', { class: 'num' }, 'H\'cap'), h('th', { class: 'num' }, 'Won'))),
        h('tbody', {}, day.map((r, i) => {
          if (r.total !== last) { pos = i + 1; last = r.total; }
          return h('tr', {}, h('td', {}, `${pos}. `, playerLink(r.player), r.team_win ? ' 🏆' : ''), h('td', {}, teamOf(r)),
            showHoles ? (r.holes || Array(18).fill('')).map((x, k) => h('td', { class: 'num' + (r.holes && x === best[k] ? ' best' : '') }, x)) : null,
            h('td', { class: 'num' }, h('strong', {}, r.total)), h('td', { class: 'num' }, r.new_hcap != null ? formatHandicap(r.new_hcap) : ''),
            h('td', { class: 'num' }, r.earnings ? money(r.earnings) : ''));
        }),
        showHoles ? h('tr', { class: 'avg' }, h('td', {}, 'Average'), h('td', {}), holeAvg.map((x) => h('td', { class: 'num' }, x.toFixed(1))),
          h('td', { class: 'num' }, avgOf(day.map((r) => r.total)).toFixed(1)), h('td', {}), h('td', {})) : null))),
      showHoles ? h('p', { class: 'muted', style: 'font-size:.85rem' }, 'Highlighted: the best score on each hole that day.') : null,
      evs.map((x) => x.section()),
      Object.keys(teams).length > 1 ? [h('h2', {}, 'Teams'), h('p', { class: 'muted', style: 'margin-top:0' }, 'The week\'s team game wasn\'t recorded for this round, so these are the players\' points added together. 🏆 marks the winning team on the night.'), h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Team'), h('th', {}, 'Players'), h('th', { class: 'num' }, 'Total pts'))),
        h('tbody', {}, Object.entries(teams).sort((a, b) => b[1].reduce((n, r) => n + r.total, 0) - a[1].reduce((n, r) => n + r.total, 0))
          .map(([t, rs]) => h('tr', {}, h('td', {}, t, rs.some((r) => r.team_win) ? ' 🏆' : ''), h('td', {}, rs.map((r) => r.player).join(', ')), h('td', { class: 'num' }, rs.reduce((n, r) => n + r.total, 0))))))] : null);
  }
  sel.addEventListener('change', render);
  show(h('h1', {}, 'Results by date'), resultsTabs('date'),
    h('div', { class: 'row' }, h('button', { class: 'ghost small', onclick: () => go(1) }, '‹ Older'), sel, h('button', { class: 'ghost small', onclick: () => go(-1) }, 'Newer ›')), root);
  render();
}

// A small line chart: points in each round, with the 9-round average.
function pointsChart(rounds) {
  const xs = [...rounds].sort((a, b) => a.round_date.localeCompare(b.round_date));
  if (xs.length < 2) return null;
  const W = 700, H = 220, L = 34, R = 10, T = 12, B = 26;
  const pts = xs.map((r) => r.total);
  const lo = Math.min(...pts) - 2, hi = Math.max(...pts) + 2;
  const x = (i) => L + (i * (W - L - R)) / (xs.length - 1);
  const y = (v) => T + ((hi - v) * (H - T - B)) / (hi - lo);
  const mov = pts.map((_, i) => (i >= 8 ? avgOf(pts.slice(i - 8, i + 1)) : null));
  const line = mov.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(' ');
  const ns = 'http://www.w3.org/2000/svg';
  const s = (tag, attrs, text) => { const e = document.createElementNS(ns, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; };
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'Points in each round' });
  const step = Math.max(2, Math.ceil((hi - lo) / 5 / 2) * 2);
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    svg.append(s('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }), s('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, v));
  }
  const years = [];
  xs.forEach((r, i) => { const yr = r.round_date.slice(0, 4); if (!years.length || years[years.length - 1].yr !== yr) years.push({ yr, i }); });
  const every = Math.ceil(years.length / 8);
  years.forEach((yy, k) => { if (k % every === 0) svg.append(s('text', { x: x(yy.i), y: H - 6, 'text-anchor': 'start' }, yy.yr)); });
  xs.forEach((r, i) => { const c = s('circle', { cx: x(i), cy: y(r.total), r: xs.length > 150 ? 2 : 3.5, class: 'dot' }); c.append(s('title', {}, `${fmtDate(r.round_date)}: ${r.total} pts`)); svg.append(c); });
  if (line) svg.append(s('polyline', { points: line, class: 'trend' }));
  return h('div', { class: 'card' }, h('div', { class: 'row', style: 'font-size:.85rem;gap:14px' },
    h('span', {}, h('span', { class: 'key dot' }), ' Points each round'), line ? h('span', {}, h('span', { class: 'key trend' }), ' 9-round average') : null), svg);
}

// Player history: every round a player has played, with filters like the Charts sheet.
async function statsPage(name) {
  loading('Player history');
  const [rounds, plist, apps] = await Promise.all([allRounds(), players(), seasonAppearances().catch(() => ({}))]);
  const known = new Set(plist.map((p) => p.name));
  const everyone = [...new Set([...plist.map((p) => p.name), ...rounds.map((r) => r.player)])].sort((a, b) => a.localeCompare(b))
    .map((n) => ({ name: n, active: true, current: plist.find((p) => p.name === n) }));
  const courseSel = courseSelect(rounds, { initial: '' });
  const orderSel = h('select', {}, h('option', { value: 'recent' }, 'Most recent first'), h('option', { value: 'best' }, 'Best first'));
  const period = periodPicker(rounds, () => current && view(current), { initial: 'all' });
  const root = h('div'); let current = null, showAll = false;
  const meName = me.id && plist.find((p) => p.id === me.id)?.name;
  function view(p) {
    if (current !== p) showAll = false;
    current = p;
    history.replaceState(null, '', '#/stats/' + encodeURIComponent(p.name));
    const [from, to] = period.range();
    const mine = rounds.filter((r) => r.player === p.name);
    const allTime = Object.values(apps[p.name] || {}).reduce((a, b) => a + b, 0);
    const sel = mine.filter((r) => r.round_date >= from && r.round_date <= to && (!courseSel.value || r.course === courseSel.value));
    const chrono = [...sel].sort((a, b) => a.round_date.localeCompare(b.round_date));
    const hc9 = new Map(chrono.map((r, i) => {
      const hs = chrono.slice(Math.max(0, i - 8), i + 1).map((x) => x.new_hcap).filter((v) => v != null);
      return [r.key, i >= 8 && hs.length ? avgOf(hs) : null];
    }));
    const list = orderSel.value === 'best' ? [...sel].sort((a, b) => b.total - a.total || b.round_date.localeCompare(a.round_date)) : [...chrono].reverse();
    const holeRounds = chrono.filter((r) => r.holes);
    const last = holeRounds[holeRounds.length - 1];
    const holes = Array.from({ length: 18 }, (_, i) => ({ hole: i + 1, avg: avgOf(holeRounds.map((r) => r.holes[i])), last: last?.holes[i] })).sort((a, b) => b.avg - a.avg);
    const best = sel.reduce((b, r) => (!b || r.total > b.total ? r : b), null);
    const earnings = sel.reduce((n, r) => n + r.earnings, 0);
    const tile = (label, value) => h('div', { class: 'card', style: 'flex:1;min-width:120px;margin:0' }, h('div', { class: 'muted', style: 'font-size:.85rem' }, label), h('div', { style: 'font-size:1.4rem;font-weight:700' }, value));
    fill(root,
      h('div', { class: 'row spread' }, h('h2', { style: 'margin:0' }, p.name), h('button', { class: 'ghost small', onclick: pick }, 'Someone else')),
      h('p', { class: 'muted', style: 'margin:4px 0' }, [
        allTime ? `${allTime} all-time appearances` : null,
        mine.length ? `${mine.length} rounds with scores recorded since ${fmtDate(mine[0].round_date)}` : 'No scored rounds yet',
      ].filter(Boolean).join(' · ') + '.'),
      h('div', { class: 'row', style: 'margin:10px 0' },
        tile('Rounds recorded', sel.length), tile('Average points', sel.length ? avgOf(sel.map((r) => r.total)).toFixed(1) : '–'),
        tile('Best round', best ? `${best.total} (${shortDate(best.round_date)})` : '–'), tile('Earnings', money(earnings)),
        tile('Handicap now', p.current ? formatHandicap(p.current.handicap) : mine.length && mine[mine.length - 1].new_hcap != null ? formatHandicap(mine[mine.length - 1].new_hcap) : '–')),
      sel.length ? [
        pointsChart(sel),
        holeRounds.length ? [
          h('h2', {}, 'Points per hole'),
          h('p', { class: 'muted', style: 'margin-top:0' }, `Average Stableford points on each hole ${period.describe()}${courseSel.value ? ' at ' + courseSel.value : ''}, best first, against the last round (${fmtDate(last.round_date)}).`),
          h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Hole'), h('th', { class: 'num' }, 'Average'), h('th', { class: 'num' }, 'Last round'), h('th', { class: 'num' }, 'Vs average'))),
            h('tbody', {}, holes.map((x) => h('tr', {}, h('td', {}, x.hole), h('td', { class: 'num' }, x.avg.toFixed(2)), h('td', { class: 'num' }, x.last ?? ''),
              h('td', { class: 'num', style: `color:${x.last - x.avg >= 0 ? 'var(--green)' : 'var(--red)'}` }, (x.last - x.avg >= 0 ? '+' : '') + (x.last - x.avg).toFixed(2)))))),
        ] : null,
        h('h2', {}, 'Rounds'),
        h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Date'), h('th', {}, 'Course'), h('th', { class: 'num' }, 'Pts'), h('th', { class: 'num' }, 'New H\'cap'), h('th', { class: 'num' }, '9-game avg'), h('th', { class: 'num' }, 'Earnings'))),
          h('tbody', {}, list.slice(0, showAll ? list.length : 40).map((r) => h('tr', {}, h('td', {}, h('a', { href: '#/history/' + r.round_date }, shortDate(r.round_date))), h('td', {}, r.course),
            h('td', { class: 'num' }, r.total, r.team_win ? ' 🏆' : ''), h('td', { class: 'num' }, r.new_hcap != null ? formatHandicap(r.new_hcap) : ''),
            h('td', { class: 'num muted' }, hc9.get(r.key) != null ? hc9.get(r.key).toFixed(1) : ''), h('td', { class: 'num' }, r.earnings ? money(r.earnings) : ''))))),
        !showAll && list.length > 40 ? h('button', { class: 'ghost small', style: 'margin-top:8px', onclick: () => { showAll = true; view(p); } }, `Show all ${list.length} rounds`) : null,
      ] : h('p', { class: 'muted' }, 'No rounds for this choice.'));
  }
  function pick() {
    current = null;
    const showAll = h('input', { type: 'checkbox' });
    const box = h('div');
    const draw = () => fill(box, namePicker(everyone.filter((p) => showAll.checked || known.has(p.name)), view, { prompt: 'Find a player' }));
    showAll.addEventListener('change', draw);
    fill(root, h('label', {}, showAll, ' Include past members'), box);
    draw();
  }
  [courseSel, orderSel].forEach((el) => el.addEventListener('change', () => current && view(current)));
  show(h('h1', {}, 'Player history'), h('div', { class: 'row' }, period.el, courseSel, orderSel), root);
  const want = name ? everyone.find((p) => p.name.toLowerCase() === name.toLowerCase()) : meName && everyone.find((p) => p.name === meName);
  want ? view(want) : pick();
}

// Course stats: "Best on each hole" (Score by hole) and "How the course played" (Hole by Pts).
async function holesPage(tab = 'best') {
  loading('Course stats');
  const [rounds, cards] = await Promise.all([allRounds(), courseCards()]);
  const hr = rounds.filter((r) => r.holes);
  // Hole 1 at one course has nothing to do with hole 1 at another, so only Blobs & points can add courses together.
  const courseSel = courseSelect(hr, { all: tab === 'dots', holesOnly: true });
  const root = h('div');
  const tabs = h('div', { class: 'tabs' }, [['best', 'Best on each hole'], ['played', 'How the course played'], ['dots', 'Blobs & points']].map(([k, label]) =>
    h('a', { href: `#/holes/${k}`, class: k === tab ? 'on' : '' }, label)));
  // Always opens on 1: the number isn't remembered, so an old choice can't hide players next time.
  const minApps = h('input', { type: 'number', min: '1', value: '1', 'aria-label': 'Minimum rounds', style: 'width:5em' });
  const period = periodPicker(hr, render, { initial: 'season', days: tab === 'played' });
  period.fillDays(courseSel.value);
  courseSel.addEventListener('change', () => { period.fillDays(courseSel.value); render(); });
  minApps.addEventListener('change', render);
  let sortBy = 'avg';
  let dotSort = 'total', dotAsc = false;
  // Which points score the Blobs tab counts: 0 is a blob, like the editable 0 at the top of the old DotHoles tab.
  const ptsSel = h('select', { 'aria-label': 'Points scored' }, [['0', '0 points (blobs)'], ['1', '1 point'], ['2', '2 points'], ['3', '3 points'], ['4', '4 points'], ['5', '5 points or more']]
    .map(([v, t]) => h('option', { value: v }, t)));
  ptsSel.value = localStorage.getItem('sst_dotpts') || '0';
  ptsSel.addEventListener('change', () => { localStorage.setItem('sst_dotpts', ptsSel.value); render(); });
  function render() {
    const [from, to] = period.range();
    const allCourses = !courseSel.value;
    const min = Number(minApps.value) || 1;
    const sel = hr.filter((r) => (allCourses || r.course === courseSel.value) && r.round_date >= from && r.round_date <= to);
    const card = cards[courseSel.value];
    if (!sel.length) return fill(root, h('p', { class: 'muted' }, 'No hole-by-hole scores for this choice.'));
    const holeAvg = Array.from({ length: 18 }, (_, i) => avgOf(sel.map((r) => r.holes[i])));
    const info = (i) => (card?.par ? ` · par ${card.par[i]} · SI ${card.si[i]}` : '');
    if (tab === 'best') {
      const byPlayer = {};
      sel.forEach((r) => (byPlayer[r.player] ||= []).push(r));
      const qualified = Object.entries(byPlayer).filter(([, rs]) => rs.length >= min);
      fill(root,
        h('p', { class: 'muted' }, `${sel.length} rounds ${period.describe()} · ${qualified.length} players with at least ${min} ${min === 1 ? 'round' : 'rounds'} at ${courseSel.value}.`),
        h('div', { class: 'holegrid' }, holeAvg.map((a, i) => {
          const top = qualified.map(([n, rs]) => ({ n, apps: rs.length, avg: avgOf(rs.map((r) => r.holes[i])) })).sort((x, y) => y.avg - x.avg || y.apps - x.apps).slice(0, 5);
          return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('strong', {}, `Hole ${i + 1}`), h('span', { class: 'muted', style: 'font-size:.85rem' }, `avg ${a.toFixed(2)}${info(i)}`)),
            h('table', { class: 'mini' }, h('tbody', {}, top.map((t, k) => h('tr', { class: k === 0 ? 'lead' : '' }, h('td', {}, k === 0 ? '🥇 ' : '', playerLink(t.n)),
              h('td', { class: 'num' }, t.avg.toFixed(2)), h('td', { class: 'num muted' }, `${t.apps}`))))));
        })),
        h('p', { class: 'muted', style: 'font-size:.85rem' }, 'Each line: average Stableford points on the hole, then the number of rounds played. Only players with at least the minimum number of rounds count.'));
    } else if (tab === 'dots') {
      // Blobs (dot holes): how many times each player scored 0 points on each hole (the DotHoles tab of the season sheet).
      const want = Number(ptsSel.value);
      const hit = want === 5 ? (p) => p >= 5 : (p) => p === want;
      const one = want === 0 ? 'blob' : want === 5 ? '5-pointer' : `${want}-pointer`, many = one + 's';
      const Many = many[0].toUpperCase() + many.slice(1);
      const mostHole = want === 0 ? 'Most blobbed hole' : `Most ${many}`;
      const byPlayer = {};
      sel.forEach((r) => { const d = (byPlayer[r.player] ||= { n: r.player, rounds: 0, holes: Array(18).fill(0) }); d.rounds++; r.holes.forEach((p, i) => { if (p != null && hit(p)) d.holes[i]++; }); });
      const rows = Object.values(byPlayer).map((d) => ({ ...d, total: d.holes.reduce((a, b) => a + b, 0) }));
      if (allCourses && typeof dotSort === 'number') { dotSort = 'total'; dotAsc = false; } // no hole columns to sort by
      const key = (d) => (dotSort === 'total' ? d.total : dotSort === 'avg' ? d.total / d.rounds : dotSort === 'rounds' ? d.rounds : d.holes[dotSort]);
      // The minimum only decides which players are listed; the hole and course totals count every round.
      const listed = rows.filter((d) => d.rounds >= min), isListed = new Set(listed.map((d) => d.n));
      const sorted = dotSort === 'name' ? [...listed].sort((x, y) => x.n.localeCompare(y.n) * (dotAsc ? -1 : 1))
        : [...listed].sort((x, y) => (dotAsc ? key(x) - key(y) : key(y) - key(x)) || y.rounds - x.rounds || x.n.localeCompare(y.n));
      const holeTotals = Array.from({ length: 18 }, (_, i) => rows.reduce((a, d) => a + d.holes[i], 0));
      const grand = holeTotals.reduce((a, b) => a + b, 0);
      const worst = Math.max(...holeTotals);
      const sortBy = (k) => { dotAsc = dotSort === k ? !dotAsc : false; dotSort = k; render(); };
      const arrow = (k) => (dotSort === k ? (dotAsc ? ' ▲' : ' ▼') : '');
      const th = (label, k, title) => h('th', { class: 'num' + (dotSort === k ? ' on' : ''), title }, h('a', { href: 'javascript:void 0', onclick: () => sortBy(k) }, label + arrow(k)));
      const order = holeTotals.map((c, i) => i).sort((a, b) => holeTotals[b] - holeTotals[a] || a - b);
      const info = (i) => (card?.par ? ` · par ${card.par[i]} · SI ${card.si[i]}` : '');
      const pct = (c, of = sel.length) => { const v = (100 * c) / of; return (v && v < 1 ? v.toFixed(1) : Math.round(v)) + '%'; };
      const playerTable = () => [
        h('h2', {}, `${Many} by player`),
        h('div', { class: 'scroll', style: 'overflow-x:auto' }, h('table', { class: 'cards dots' },
          h('thead', {}, h('tr', {}, h('th', {}, h('a', { href: 'javascript:void 0', onclick: () => sortBy('name') }, 'Player' + arrow('name'))),
            th(Many.replace('-pointers', 's'), 'total'), th('Rds', 'rounds', 'Rounds played'), th('Per rd', 'avg', `${Many} per round`),
            allCourses ? null : holeTotals.map((_, i) => th(String(i + 1), i, card?.par ? `Par ${card.par[i]}, SI ${card.si[i]}` : '')))),
          h('tbody', {},
            sorted.map((d) => h('tr', {}, h('td', {}, playerLink(d.n)), h('td', { class: 'num' }, h('strong', {}, d.total)),
              h('td', { class: 'num muted' }, d.rounds), h('td', { class: 'num' }, (d.total / d.rounds).toFixed(2)), allCourses ? null : d.holes.map((c) => h('td', { class: 'num' + (c ? '' : ' muted') }, c)))),
            h('tr', { class: 'avg' }, h('td', {}, min > 1 ? 'Everyone' : 'Totals'), h('td', { class: 'num' }, grand), h('td', { class: 'num muted' }, sel.length), h('td', { class: 'num' }, (grand / sel.length).toFixed(2)),
              allCourses ? null : holeTotals.map((c) => h('td', { class: 'num' + (c === worst && c ? ' best' : '') }, c)))))),
        h('p', { class: 'muted', style: 'font-size:.85rem' }, `${min > 1 ? `Only players with at least ${min} rounds are listed, but the totals count everyone. ` : ''}${want === 0 ? 'A blob is a hole scored 0 points (the dot holes in the old sheet). ' : ''}Most ${many} first. Tap a heading to sort by it, and tap it again to turn the order round. Per rd is ${many} per round played. ${allCourses ? '' : 'The highlighted total is the hole with the most. '}Change the points scored at the top to count 1, 2, 3, 4 or 5-pointers instead.`)];
      // All courses together: the worst holes anywhere, then each course, then the players (without hole columns).
      const allCoursesDots = () => {
        const byCourse = {};
        sel.forEach((r) => (byCourse[r.course] ||= []).push(r));
        const list = Object.entries(byCourse).map(([course, rs]) => {
          const holes = Array.from({ length: 18 }, (_, i) => rs.filter((r) => r.holes[i] != null && hit(r.holes[i])).length);
          return { course, rs, holes, total: holes.reduce((a, b) => a + b, 0), top: holes.indexOf(Math.max(...holes)) };
        }).sort((a, b) => b.total / b.rs.length - a.total / a.rs.length || a.course.localeCompare(b.course));
        const spots = list.flatMap((c) => c.holes.map((count, i) => ({ c, i, count, rate: count / c.rs.length })))
          .filter((x) => x.count).sort((a, b) => b.rate - a.rate || b.count - a.count).slice(0, 12);
        const open = (course) => { courseSel.value = course; render(); window.scrollTo(0, 0); };
        const courseLink = (course) => h('a', { href: 'javascript:void 0', onclick: () => open(course) }, course);
        return [
          h('p', {}, `${grand} ${grand === 1 ? one : many} in ${sel.length} rounds ${period.describe()} at ${list.length} ${list.length === 1 ? 'course' : 'courses'}. `,
            spots.length ? h('strong', {}, `${mostHole}: hole ${spots[0].i + 1} at ${spots[0].c.course} (${pct(spots[0].count, spots[0].c.rs.length)} of rounds there).`) : null),
          ...playerTable(),
          h('h2', {}, `${Many} by course`),
          h('div', { class: 'scroll', style: 'overflow-x:auto' }, h('table', {},
            h('thead', {}, h('tr', {}, h('th', {}, 'Course'), h('th', { class: 'num' }, 'Rds'), h('th', { class: 'num' }, 'Total'), h('th', { class: 'num' }, 'Per rd'), h('th', { class: 'num' }, 'Top hole'))),
            h('tbody', {}, list.map((c) => h('tr', {}, h('td', {}, courseLink(c.course)), h('td', { class: 'num muted' }, c.rs.length), h('td', { class: 'num' }, h('strong', {}, c.total)),
              h('td', { class: 'num' }, (c.total / c.rs.length).toFixed(2)), h('td', { class: 'num' }, c.total ? c.top + 1 : '–')))))),
          h('p', { class: 'muted', style: 'font-size:.85rem' }, `Most ${many} per round first. Tap a course to see it hole by hole.`),
          spots.length ? h('h2', {}, want === 0 ? 'Most blobbed holes anywhere' : `Holes with the most ${many} anywhere`) : null,
          h('div', { class: 'holegrid' }, spots.map(({ c, i, count }) => {
            const who = {};
            c.rs.forEach((r) => { const d = (who[r.player] ||= { n: r.player, hits: 0, rounds: 0 }); d.rounds++; if (r.holes[i] != null && hit(r.holes[i])) d.hits++; });
            const top = Object.values(who).filter((d) => d.hits && isListed.has(d.n)).sort((x, y) => y.hits - x.hits || x.rounds - y.rounds || x.n.localeCompare(y.n)).slice(0, 5);
            const cc = cards[c.course];
            return h('div', { class: 'card' }, h('strong', {}, `${c.course}, hole ${i + 1}`),
              h('div', { class: 'muted', style: 'font-size:.85rem' }, `${count} in ${c.rs.length} rounds · ${pct(count, c.rs.length)}${cc?.par ? ` · par ${cc.par[i]} · SI ${cc.si[i]}` : ''}`),
              h('table', { class: 'mini' }, h('tbody', {}, top.map((t, k) => h('tr', { class: k === 0 ? 'lead' : '' }, h('td', {}, playerLink(t.n)),
                h('td', { class: 'num' }, t.hits), h('td', { class: 'num muted' }, `${t.rounds}`))))));
          })),
          spots.length ? h('p', { class: 'muted', style: 'font-size:.85rem' }, `Ranked by share of the rounds played at that course. Each line: ${many} on the hole, then rounds played there.`) : null,
        ];
      };
      if (allCourses) return fill(root, ...allCoursesDots());
      fill(root,
        h('p', {}, `${grand} ${grand === 1 ? one : many} in ${sel.length} rounds ${period.describe()} at ${courseSel.value}. `,
          grand ? h('strong', {}, `${mostHole}: hole ${order[0] + 1} (${holeTotals[order[0]]}, ${pct(holeTotals[order[0]])} of rounds).`) : null),
        h('h2', {}, want === 0 ? 'Most blobbed holes' : `Holes with the most ${many}`),
        h('div', { class: 'holegrid' }, order.map((i) => {
          const top = listed.filter((d) => d.holes[i]).sort((x, y) => y.holes[i] - x.holes[i] || x.rounds - y.rounds || x.n.localeCompare(y.n)).slice(0, 5);
          return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('strong', {}, `Hole ${i + 1}`),
              h('span', { class: 'muted', style: 'font-size:.85rem' }, `${holeTotals[i]} ${holeTotals[i] === 1 ? one : many} · ${pct(holeTotals[i])}${info(i)}`)),
            top.length ? h('table', { class: 'mini' }, h('tbody', {}, top.map((t, k) => h('tr', { class: k === 0 ? 'lead' : '' }, h('td', {}, playerLink(t.n)),
              h('td', { class: 'num' }, t.holes[i]), h('td', { class: 'num muted' }, `${t.rounds}`)))))
              : h('p', { class: 'muted', style: 'margin:4px 0 0' }, holeTotals[i] ? `Nobody with ${min} rounds` : `No ${many}`));
        })),
        h('p', { class: 'muted', style: 'font-size:.85rem' }, `Each line: ${many} on the hole, then rounds played in this time. % is the share of all rounds.`),
        ...playerTable());
    } else {
      const parTotal = card?.par ? card.par.reduce((a, b) => a + b, 0) : null;
      const rows = holeAvg.map((a, i) => ({ hole: i + 1, a, par: card?.par?.[i], si: card?.si?.[i] }));
      rows.sort(sortBy === 'avg' ? (x, y) => y.a - x.a : (x, y) => x.hole - y.hole);
      const max = Math.max(...holeAvg, 3);
      const th = (label, key, cls) => h('th', { class: cls }, key ? h('a', { href: 'javascript:void 0', onclick: () => { sortBy = key; render(); } }, label) : label);
      fill(root,
        h('p', { class: 'muted' }, `${sel.length} rounds ${period.describe()} at ${courseSel.value}. Average total ${avgOf(sel.map((r) => r.total)).toFixed(2)} pts${parTotal ? `, par ${parTotal}` : ''}.`),
        h('table', {}, h('thead', {}, h('tr', {}, th('Hole', 'hole'), h('th', { class: 'num' }, 'Par'), h('th', { class: 'num' }, 'SI'), th('Average', 'avg', 'num'), h('th', { style: 'width:40%' }, ''))),
          h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, r.hole), h('td', { class: 'num' }, r.par ?? ''), h('td', { class: 'num' }, r.si ?? ''), h('td', { class: 'num' }, r.a.toFixed(2)),
            h('td', {}, h('div', { class: 'bar' + (r.a >= 2 ? ' good' : '') , style: `width:${(r.a / max) * 100}%` })))))),
        h('p', { class: 'muted', style: 'font-size:.85rem' }, 'Easiest holes first. Tap Hole or Average to change the order. 2 points is net par.'));
    }
  }
  show(h('h1', {}, 'Course stats'), tabs,
    h('div', { class: 'row' }, courseSel, period.el, tab === 'dots' ? ptsSel : null, tab !== 'played' ? h('span', { class: 'row' }, 'Min rounds', minApps) : null), root);
  render();
}

// All-time appearances: seasons up to 2026 from the old sheet, later seasons counted from the app.
// Appearances by player and season: { player: { season: count } }.
async function seasonAppearances() {
  const [seed, live] = await Promise.all([
    qAll(() => db.from('season_appearances').select('*').order('player').order('season')),
    qAll(() => db.from('all_rounds').select('player,round_date').eq('live', true).order('key')),
  ]);
  const lastSeeded = Math.max(2026, ...seed.map((r) => r.season));
  const apps = {};
  const add = (p, y, n) => { (apps[p] ||= {})[y] = (apps[p][y] || 0) + n; };
  seed.forEach((r) => add(r.player, r.season, r.apps));
  live.forEach((r) => { const y = seasonOf(r.round_date); if (y > lastSeeded) add(r.player, y, 1); });
  return apps;
}

// ---------- leading money winners ----------
// Same sums as the handicaps and earnings spreadsheet: net profit is money won less £3 for each round.
// Only days with money recorded count, so rounds before 2016 and events without saved winnings are left out.
const ENTRY_FEE = 3;
const MIN_ROUNDS = 5; // to be ranked on £ for £
const sinceNote = (y) => h('p', {}, `All-time figures start from the ${y} season, because no money winnings were recorded before ${y}.`);
// The all-time top 10, shown in the Hall of Fame.
function allTimeMoney(rounds) {
  const won = {};
  rounds.forEach((r) => { if (r.earnings) won[r.player] = (won[r.player] || 0) + r.earnings; });
  const list = Object.entries(won).map(([player, n]) => ({ player, won: Math.round(n * 100) / 100 }))
    .sort((a, b) => b.won - a.won || a.player.localeCompare(b.player)).slice(0, 10);
  if (!list.length) return null;
  const since = rounds.reduce((y, r) => (r.earnings ? Math.min(y, seasonOf(r.round_date)) : y), Infinity);
  return h('div', { class: 'card' }, h('h2', {}, 'All-time top 10 money winners'), sinceNote(since),
    h('ol', { class: 'topmoney' }, list.map((p) => h('li', {},
      h('span', {}, `${list.findIndex((x) => x.won === p.won) + 1}. `, playerLink(p.player)), h('strong', {}, money(p.won))))),
    h('p', {}, h('a', { href: '#/money/all' }, 'See the full all-time list')));
}
async function moneyPage(season) {
  loading('Leading money winners');
  const all = await allRounds();
  const paidDays = new Set(all.filter((r) => r.earnings).map((r) => r.round_date));
  const rounds = all.filter((r) => paidDays.has(r.round_date));
  const seasons = [...new Set(rounds.map((r) => seasonOf(r.round_date)))].sort((a, b) => b - a);
  if (!seasons.length) return show(h('h1', {}, 'Leading money winners'), h('p', { class: 'muted' }, 'No winnings have been saved yet.'));
  const meName = me.id && (await players()).find((p) => p.id === me.id)?.name;
  const seasonSel = h('select', { 'aria-label': 'Season' }, seasons.map((y) => h('option', { value: y }, seasonLabel(y))), h('option', { value: 'all' }, `All time (since ${seasons[seasons.length - 1]})`));
  seasonSel.value = season === 'all' || seasons.includes(Number(season)) ? season : seasons[0];
  // Tap a column heading to sort by it; tap it again to turn the order round.
  let sort = 'won', asc = false;
  const sortBy = (k) => { asc = sort === k ? !asc : false; sort = k; render(); };
  const root = h('div');
  const signed = (n) => (n < 0 ? '-' : '') + money(Math.abs(n));
  function render() {
    history.replaceState(null, '', '#/money/' + seasonSel.value);
    const sel = seasonSel.value === 'all' ? rounds : rounds.filter((r) => seasonOf(r.round_date) === Number(seasonSel.value));
    const by = {};
    sel.forEach((r) => { const p = (by[r.player] ||= { player: r.player, n: 0, won: 0 }); p.n += 1; p.won += r.earnings; });
    const everyone = Object.values(by).map((p) => {
      const won = Math.round(p.won * 100) / 100;
      return { ...p, won, per: won / p.n, net: Math.round((won - ENTRY_FEE * p.n) * 100) / 100 };
    });
    const key = sort;
    // £ for £ means little after a round or two, so once somebody has played enough, the rest are listed below, unranked.
    const enough = (p) => key !== 'per' || p.n >= MIN_ROUNDS;
    const someUnranked = everyone.some(enough) && !everyone.every(enough);
    const ranked = everyone.filter((p) => (key === 'won' ? p.won > 0 : !someUnranked || enough(p)))
      .sort((a, b) => b[key] - a[key] || b.won - a.won || a.player.localeCompare(b.player));
    ranked.forEach((p, i) => { p.pos = i && ranked[i - 1][key] === p[key] ? ranked[i - 1].pos : i + 1; });
    if (asc) ranked.reverse();
    const unranked = someUnranked ? everyone.filter((p) => !enough(p)).sort((a, b) => (asc ? a.per - b.per : b.per - a.per) || a.player.localeCompare(b.player)) : [];
    const list = [...ranked, ...unranked];
    const without = everyone.filter((p) => !p.won).length;
    const events = new Set(sel.map((r) => r.round_date)).size;
    const cell = (k, text) => h('td', { class: 'num' }, k === key ? h('strong', {}, text) : text);
    const th = (k, label) => h('th', { class: 'num' + (sort === k ? ' on' : ''), 'aria-sort': sort === k ? (asc ? 'ascending' : 'descending') : null },
      h('a', { href: 'javascript:void 0', onclick: () => sortBy(k) }, label + (sort === k ? (asc ? ' ▲' : ' ▼') : '')));
    fill(root,
      seasonSel.value === 'all' ? sinceNote(seasons[seasons.length - 1]) : null,
      h('p', { class: 'muted' }, `${money(everyone.reduce((n, p) => n + p.won, 0))} won over ${events} event${events === 1 ? '' : 's'}, up to ${fmtDate(sel.reduce((d, r) => (r.round_date > d ? r.round_date : d), ''))}.`),
      h('p', { class: 'muted' }, 'Tap a column heading to sort by it. Tap it again to turn the order round.'),
      h('div', { style: 'overflow-x:auto' }, h('table', { class: 'scroll cards money' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Player'), th('won', 'Won'), th('n', 'Rds'), th('per', '£ for £'), th('net', 'Profit'))),
        h('tbody', {}, list.map((p) => h('tr', { class: p.player === meName ? 'me' : '' }, h('td', {}, p.pos ? `${p.pos}. ` : '– ', playerLink(p.player)),
          cell('won', money(p.won)), cell('n', p.n), cell('per', money(p.per)), cell('net', signed(p.net))))))),
      unranked.length ? h('p', { class: 'muted' }, `Players with fewer than ${MIN_ROUNDS} rounds are listed at the bottom without a place.`) : null,
      key === 'won' && without ? h('p', { class: 'muted' }, `${without} other player${without === 1 ? ' has' : 's have'} played without winning any money.`) : null,
      h('p', { class: 'muted', style: 'font-size:.85rem' }, `£ for £ is the average won per round. Net profit takes off the £${ENTRY_FEE} entry for each round.`));
  }
  seasonSel.addEventListener('change', render);
  show(h('h1', {}, 'Leading money winners'), resultsTabs('money'), h('div', { class: 'row' }, seasonSel), root);
  render();
}

async function appearancesPage() {
  loading('All-time appearances');
  const apps = await seasonAppearances();
  const seasons = [...new Set(Object.values(apps).flatMap((o) => Object.keys(o).map(Number)))].sort((a, b) => b - a);
  const rows = Object.entries(apps).map(([p, o]) => ({ p, o, total: Object.values(o).reduce((a, b) => a + b, 0), n: Object.values(o).filter((x) => x > 0).length }))
    .sort((a, b) => b.total - a.total || a.p.localeCompare(b.p));
  const meName = me.id && (await players()).find((p) => p.id === me.id)?.name;
  const search = h('input', { type: 'search', placeholder: 'Find a player', style: 'width:100%;max-width:320px' });
  const box = h('div', { style: 'overflow-x:auto' });
  function render() {
    const s = search.value.trim().toLowerCase();
    let pos = 0, last = null;
    const ranked = rows.map((r, i) => { if (r.total !== last) { pos = i + 1; last = r.total; } return { ...r, pos }; });
    fill(box, h('table', { class: 'scroll cards' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Player'), h('th', { class: 'num' }, 'Total'), h('th', { class: 'num' }, 'Seasons'), seasons.map((y) => h('th', { class: 'num' }, y)))),
      h('tbody', {}, ranked.filter((r) => !s || r.p.toLowerCase().includes(s)).map((r) => h('tr', { class: r.p === meName ? 'me' : '' },
        h('td', {}, `${r.pos}. `, playerLink(r.p)), h('td', { class: 'num' }, h('strong', {}, r.total)), h('td', { class: 'num muted' }, r.n),
        seasons.map((y) => h('td', { class: 'num' + (r.o[y] ? '' : ' muted') }, r.o[y] || '')))))));
  }
  search.addEventListener('input', render);
  show(h('h1', {}, 'All-time appearances'),
    h('p', { class: 'muted' }, `${rows.length} players have played on the Sunshine Tour since ${seasons[seasons.length - 1]}, with ${rows.reduce((n, r) => n + r.total, 0)} appearances between them.`),
    search, box);
  render();
}

async function handicapsPage() {
  const plist = (await players(true)).filter((p) => p.active);
  // Tap a column heading to sort by it; tap it again to turn the order round. Starts in name order.
  let sort = 'name', asc = true;
  const sortBy = (k) => { asc = sort === k ? !asc : true; sort = k; render(); };
  const root = h('div');
  const none = (p) => p.handicap == null;
  function render() {
    const way = asc ? 1 : -1;
    const byName = (a, b) => a.name.localeCompare(b.name);
    // Plus handicaps are stored as negatives, so they come out lowest. Level players go by name, and
    // anyone without a handicap stays at the bottom whichever way round the list is.
    const list = [...plist].sort(sort === 'name' ? (a, b) => way * byName(a, b)
      : (a, b) => none(a) - none(b) || way * (Number(a.handicap) - Number(b.handicap)) || byName(a, b));
    const th = (k, label, cls) => h('th', { class: cls, 'aria-sort': sort === k ? (asc ? 'ascending' : 'descending') : null },
      h('a', { href: 'javascript:void 0', onclick: () => sortBy(k) }, label + (sort === k ? (asc ? ' ▲' : ' ▼') : '')));
    fill(root, h('table', {}, h('thead', {}, h('tr', {}, th('name', 'Player'), th('handicap', 'Handicap', 'num'))),
      h('tbody', {}, list.map((p) => h('tr', { class: p.id === me.id ? 'me' : '' }, h('td', {}, p.name), h('td', { class: 'num' }, formatHandicap(p.handicap)))))));
  }
  show(h('h1', {}, 'Handicaps'),
    h('p', {}, h('a', { href: '#/handicaps/review' }, '2026 End of Season Handicap Review'), h('span', { class: 'muted' }, ' – where handicaps are assessed ahead of the new season.')),
    h('p', { class: 'muted' }, 'Tap Handicap to list players from lowest to highest. Tap it again to turn the order round, or tap Player to go back to A to Z.'),
    root);
  render();
}

// The two pages of files/2026-handicap-review.pdf as pictures. They slide sideways on a phone.
function handicapReviewPage() {
  show(backButton(), h('h1', {}, '2026 End of Season Handicap Review'), h('p', { class: 'muted' }, 'Slide sideways to see the whole table.'),
    [1, 2].map((n) => h('div', { class: 'wide-page' }, h('img', { src: `img/2026-handicap-review-${n}.jpg`, alt: `Handicap review, page ${n} of 2` }))));
  window.scrollTo(0, 0);
}

// ---------- organiser ----------
async function isAdmin() {
  const { data: { session } } = await db.auth.getSession();
  if (!session) return false;
  const rows = await q(db.from('admins').select('email'));
  return rows.length > 0;
}

async function adminPage(sub, id, extra) {
  if (!(await isAdmin())) return loginView();
  if (sub === 'e' && id) return adminEvent(Number(id));
  if (sub === 'players') return adminPlayers();
  if (sub === 'calendar') return adminCalendar();
  if (sub === 'w' && id) return winningsPage(Number(id), extra === 'print');
  if (sub === 'r' && id) return writeUpPage(Number(id));
  const evs = await eventList();
  const f = {
    date: h('input', { type: 'date', value: today() }), course: h('input', { value: 'WWGC' }), title: h('input', { placeholder: 'e.g. Christmas Meet' }),
    tee: h('input', { type: 'time', value: '09:30' }), interval: h('input', { type: 'number', value: 8, min: 5, max: 15 }),
    groups: h('input', { type: 'number', value: 6, min: 0, max: 26 }),
    tee10: h('input', { type: 'time', value: '09:30' }), groups10: h('input', { type: 'number', value: 0, min: 0, max: 26 }), notes: h('input', { placeholder: 'Optional message for players' }),
    game: gameSelect(DEFAULT_GAME),
  };
  // The event the organiser is most likely to edit goes first: the soonest one still to come,
  // or the most recent if nothing is booked yet. The new event form sits at the bottom.
  const next = evs.filter((e) => e.event_date >= today()).pop() || evs[0];
  const others = evs.filter((e) => e !== next);
  const eventLink = (e, big) => h('a', { href: `#/admin/e/${e.id}`, class: 'card row spread', style: 'text-decoration:none;color:inherit' + (big ? ';border:2px solid var(--green)' : '') },
    h('span', {}, big ? h('strong', {}, `${fmtDate(e.event_date)} · ${e.title || e.course}`) : `${fmtDate(e.event_date)} · ${e.title || e.course}`), h('span', { class: 'pill' }, e.status));
  async function create() {
    try {
      const [row] = await q(db.from('events').insert({ event_date: f.date.value, course: f.course.value.trim() || 'WWGC', title: f.title.value.trim() || null,
        first_tee: f.tee.value, interval_min: Number(f.interval.value), groups: Number(f.groups.value),
        first_tee_10: f.tee10.value || null, groups_10: Number(f.groups10.value || 0), notes: f.notes.value.trim() || null, team_game: f.game.value }).select());
      toast('Event created'); location.hash = `#/admin/e/${row.id}`;
    } catch (e) { fail(e); }
  }
  show(
    h('div', { class: 'row spread' }, h('h1', {}, 'Organiser'), h('div', { class: 'row' },
      h('a', { class: 'btn ghost small', href: '#/admin/players' }, 'Players'),
      h('a', { class: 'btn ghost small', href: '#/admin/calendar' }, 'Calendar'),
      h('button', { class: 'ghost small', onclick: async () => { await db.auth.signOut(); route(); } }, 'Log out'))),
    next ? [h('h2', {}, next.event_date >= today() ? 'Next event' : 'Latest event'), eventLink(next, true)] : null,
    others.length ? [h('h1', { style: 'margin-top:1.4em' }, 'Other events'), bySeason(others, (e) => eventLink(e))] : null,
    h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'New event'),
      h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Date'), f.date), h('div', {}, h('label', {}, 'Course'), f.course), h('div', {}, h('label', {}, 'Title'), f.title)),
      h('div', { class: 'row' }, h('div', {}, h('label', {}, '1st tee: first time'), f.tee), h('div', {}, h('label', {}, '1st tee: tee times'), f.groups), h('div', {}, h('label', {}, 'Minutes apart'), f.interval)),
      h('div', { class: 'row' }, h('div', {}, h('label', {}, '10th tee: first time'), f.tee10), h('div', {}, h('label', {}, '10th tee: tee times (0 = not used)'), f.groups10)),
      h('label', {}, 'Team game'), f.game,
      h('label', {}, 'Notes'), f.notes, h('div', { style: 'margin-top:10px' }, h('button', { onclick: create }, 'Create event'))),
    h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Copy for Google Sheets'),
      h('p', { class: 'muted', style: 'margin-top:0' }, 'Downloads a file of every score (same columns as the old results sheet) or every player\'s handicap. In Google Sheets use File, Import, Upload.'),
      h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: exportScores }, 'Download all scores'), h('button', { class: 'ghost', onclick: exportPlayers }, 'Download players and handicaps'))));
}

// ---------- export for Google Sheets ----------
function downloadCsv(filename, rows) {
  const cell = (v) => { const t = v == null ? '' : String(v); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const blob = new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = h('a', { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a); a.click(); a.remove();
}
async function exportScores() {
  try {
    const [plist, evs, bks, scores, results] = await Promise.all([players(true), qAll(() => db.from('events').select('*').order('id')),
      qAll(() => db.from('bookings').select('*').order('id')), qAll(() => db.from('scores').select('*').order('id')),
      qAll(() => db.from('results').select('*').order('event_id').order('player_id'))]);
    const P = byId(plist); const E = byId(evs);
    const B = Object.fromEntries(bks.map((b) => [b.event_id + ':' + b.player_id, b]));
    const R = Object.fromEntries(results.map((r) => [r.event_id + ':' + r.player_id, r]));
    const head = ['Date', 'Name', 'Team', 'Tee time', 'Course', ...Array.from({ length: 18 }, (_, i) => String(i + 1)), 'Total', 'Previous Hcap', 'New HCap', 'Earnings', 'Skins', 'Team Win', 'Event', 'Note'];
    const rows = scores.map((s) => {
      const ev = E[s.event_id]; const b = B[s.event_id + ':' + s.player_id]; const r = R[s.event_id + ':' + s.player_id];
      return [ev?.event_date, P[s.player_id]?.name, ev && b?.slot != null ? groupLetter(ev, b.slot) : '', b?.slot != null ? teeLabel(ev, b.slot) : '', ev?.course, ...s.holes, s.total,
        r?.prev_hcap ?? '', r?.new_hcap ?? '', r ? r.earnings : '', r ? r.skins : '', r ? (r.team_win ? 1 : 0) : '', ev?.title || '', r?.note || ''];
    }).sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[1]).localeCompare(String(b[1])));
    downloadCsv(`sunshine-tour-scores-${today()}.csv`, [head, ...rows]);
  } catch (e) { fail(e); }
}
async function exportPlayers() {
  try {
    const plist = await players(true);
    downloadCsv(`sunshine-tour-players-${today()}.csv`, [['Name', 'Handicap', 'Active'], ...plist.map((p) => [p.name, p.handicap, p.active ? 'Yes' : 'No'])]);
  } catch (e) { fail(e); }
}

function loginView() {
  const email = h('input', { type: 'email', placeholder: 'Email', autocomplete: 'username' });
  const pw = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password' });
  async function go() {
    const { error } = await db.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
    if (error) return fail(error);
    if (!(await isAdmin())) { await db.auth.signOut(); return toast('That account isn\'t set up as an organiser'); }
    route();
  }
  show(h('h1', {}, 'Organiser login'), h('div', { class: 'card' }, h('label', {}, 'Email'), email, h('label', {}, 'Password'), pw,
    h('div', { style: 'margin-top:10px' }, h('button', { onclick: go }, 'Log in'))));
}

async function adminEvent(id) {
  const [ev] = await q(db.from('events').select('*').eq('id', id));
  if (!ev) return show(h('p', {}, 'Event not found.'));
  const [plist, bks, scores, results, allScores, cards] = await Promise.all([
    players(true), q(db.from('bookings').select('*').eq('event_id', id)), q(db.from('scores').select('*').eq('event_id', id)),
    q(db.from('results').select('*').eq('event_id', id)), qAll(() => db.from('scores').select('player_id,total,events!inner(event_date)').lte('events.event_date', ev.event_date).order('id')),
    courseCards().catch(() => ({})),
  ]);
  const P = byId(plist); const R = Object.fromEntries(results.map((r) => [r.player_id, r]));
  const slotOf = Object.fromEntries(bks.map((b) => [b.player_id, b.slot]));

  // --- status
  const statusSel = h('select', {}, ['open', 'closed', 'final'].map((s) => h('option', { value: s, selected: ev.status === s }, { open: 'Sign-up open', closed: 'Sign-up closed', final: 'Final' }[s])));
  statusSel.addEventListener('change', async () => {
    if (statusSel.value === 'final') { statusSel.value = ev.status; return toast('Use "Finalise" at the bottom to make results final'); }
    try { await q(db.from('events').update({ status: statusSel.value }).eq('id', id)); toast('Status updated'); route(); } catch (e) { fail(e); }
  });

  // --- team game
  const gameSel = gameSelect(ev.team_game);
  gameSel.addEventListener('change', async () => {
    try { await q(db.from('events').update({ team_game: gameSel.value }).eq('id', id)); toast(`Team game: ${teamGame(gameSel.value).name}`); route(); } catch (e) { fail(e); gameSel.value = ev.team_game || DEFAULT_GAME; }
  });

  // --- title and message, both shown at the top of the players' page
  const titleBox = h('input', { value: ev.title, placeholder: 'e.g. Christmas Meet', style: 'width:100%' });
  const notesBox = h('input', { value: ev.notes, placeholder: 'No message', style: 'width:100%' });
  async function saveWording() {
    try {
      await q(db.from('events').update({ title: titleBox.value.trim() || null, notes: notesBox.value.trim() || null }).eq('id', id));
      toast('Title and message saved'); route();
    } catch (e) { fail(e); }
  }
  const wordingSection = h('div', { class: 'card' },
    h('label', {}, 'Event title', titleBox),
    h('label', {}, 'Message for players (leave empty for none)', notesBox),
    h('div', { style: 'margin-top:10px' }, h('button', { class: 'small', onclick: saveWording }, 'Save title and message')));

  // --- hide or reveal results
  async function setHidden(hide) {
    if (!hide && !confirm('Reveal the results to everyone now?')) return;
    try {
      await q(db.from('events').update({ results_hidden: hide }).eq('id', id));
      toast(hide ? 'Results hidden. Only you can see them.' : 'Results revealed to everyone! 🎉');
      if (hide) route(); else location.hash = `#/e/${id}/results`;
    } catch (e) {
      fail(/results_hidden/.test(e?.message || '') ? new Error('Run hide-results.sql once in Supabase > SQL Editor first (see the README).') : e);
    }
  }
  const hideSection = resultsHidden(ev)
    ? h('div', { class: 'card hidden-results', style: 'text-align:left' },
      h('div', { class: 'row spread' }, h('div', {}, h('strong', {}, '🤫 Results are hidden'),
        h('div', { class: 'muted', style: 'font-size:.9rem' }, 'Players can still send scores but can\'t see anyone\'s. Only you can see the leaderboard.')),
      h('button', { onclick: () => setHidden(false) }, '🎉 Reveal results')))
    : h('div', { class: 'row', style: 'margin:10px 0' }, h('button', { class: 'ghost', onclick: () => setHidden(true) }, '🤫 Hide results from players'),
      h('span', { class: 'muted', style: 'font-size:.9rem' }, 'Keep the winner a surprise until you reveal them.'));

  // --- start list
  function startList() {
    const lines = [`Sunshine 🌞 Tour – ${fmtDate(ev.event_date)} – ${ev.course}`];
    for (const s of slotsInTeeOrder(ev)) {
      const names = bks.filter((b) => b.slot === s).map((b) => P[b.player_id]?.name);
      if (names.length) lines.push(`${teeLabel(ev, s)} (${groupLetter(ev, s)}): ${names.join(', ')}`);
    }
    const any = bks.filter((b) => b.slot == null).map((b) => P[b.player_id]?.name);
    if (any.length) lines.push(`Still to place: ${any.join(', ')}`);
    lines.push('', `Scores: ${location.origin}${location.pathname}#/e/${id}/score`);
    return lines.join('\n');
  }
  async function sendText(text, what) {
    // On a phone this opens the share menu (pick WhatsApp); on a computer it copies the text.
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(text); toast(`${what} copied – paste it into WhatsApp`); }
    catch { window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank'); }
  }
  const signupLink = `${location.origin}${location.pathname}#/e/${id}`;
  // Start list as a picture in the society's usual layout: boxes of players with
  // handicaps and a coloured tee-time cell (blue 1st tee, yellow 10th tee).
  const roundH = (x) => { const v = Math.round(Math.abs(Number(x))) * Math.sign(Number(x)); return v === 0 ? 0 : v; };
  // Groups with players in, in tee-time order, players by name.
  function startGroups() {
    const groups = [];
    for (let s = 0; s < totalSlots(ev); s++) {
      const names = bks.filter((b) => b.slot === s).map((b) => P[b.player_id]).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
      if (names.length) groups.push({ s, time: teeTime(ev, s), tenth: isTenth(ev, s), players: names });
    }
    return groups.sort((a, b) => a.time.localeCompare(b.time) || a.tenth - b.tenth);
  }
  function startListImage() {
    const groups = startGroups();
    const unplaced = bks.filter((b) => b.slot == null).map((b) => P[b.player_id]?.name).filter(Boolean);
    const cols = 3, rows = Math.max(1, Math.ceil(groups.length / cols));
    const maxP = Math.max(3, ...groups.map((g) => g.players.length));
    const S = 2, rowH = 24, colW = [118, 42, 84], boxW = colW[0] + colW[1] + colW[2], gapX = 14, gapY = 18, pad = 16, top = 52;
    const boxH = rowH * (maxP + 1);
    const W = pad * 2 + cols * boxW + (cols - 1) * gapX;
    const H = top + rows * (boxH + gapY) + rowH * 2 + (unplaced.length ? rowH : 0) + pad;
    const c = document.createElement('canvas'); c.width = W * S; c.height = H * S;
    const g = c.getContext('2d'); g.scale(S, S);
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#000'; g.font = '15px Calibri, Arial, sans-serif'; g.textBaseline = 'middle';
    g.fillText(`Teams, Handicaps and approx times as follows:  ${ev.title ? ev.title + ', ' : ''}${fmtDate(ev.event_date)}, ${ev.course}`, pad, 22);
    const cell = (x, y, w, hgt, text, align = 'left', bg = null) => {
      if (bg) { g.fillStyle = bg; g.fillRect(x, y, w, hgt); }
      g.strokeStyle = '#000'; g.lineWidth = 1; g.strokeRect(x + .5, y + .5, w, hgt);
      if (text != null && text !== '') { g.fillStyle = '#000'; g.textAlign = align; g.fillText(String(text), align === 'right' ? x + w - 5 : align === 'center' ? x + w / 2 : x + 5, y + hgt / 2); g.textAlign = 'left'; }
    };
    groups.forEach((gr, i) => {
      const col = Math.floor(i / rows), row = i % rows;
      const x = pad + col * (boxW + gapX), y = top + row * (boxH + gapY);
      g.font = '14px Calibri, Arial, sans-serif';
      cell(x, y, colW[0], rowH, 'Player'); cell(x + colW[0], y, colW[1], rowH, "H'Cap"); cell(x + colW[0] + colW[1], y, colW[2], rowH, 'Tee Time');
      for (let k = 0; k < maxP; k++) {
        const p = gr.players[k];
        cell(x, y + rowH * (k + 1), colW[0], rowH, p?.name || '');
        cell(x + colW[0], y + rowH * (k + 1), colW[1], rowH, p ? roundH(p.handicap) : '', 'right');
      }
      const tx = x + colW[0] + colW[1], ty = y + rowH;
      g.fillStyle = gr.tenth ? '#ffd966' : '#d9e1f2'; g.fillRect(tx, ty, colW[2], rowH * maxP);
      g.strokeRect(tx + .5, ty + .5, colW[2], rowH * maxP);
      g.fillStyle = '#000'; g.textAlign = 'center'; g.font = '15px Calibri, Arial, sans-serif';
      g.fillText(gr.time.replace(':', ''), tx + colW[2] / 2, ty + rowH * maxP / 2 - 9);
      g.fillText(gr.tenth ? '10th Tee' : '1st Tee', tx + colW[2] / 2, ty + rowH * maxP / 2 + 9); g.textAlign = 'left';
    });
    const ty = top + rows * (boxH + gapY);
    g.font = '14px Calibri, Arial, sans-serif';
    cell(pad, ty, colW[0], rowH, 'Total'); cell(pad, ty + rowH, colW[0], rowH, groups.reduce((n, gr) => n + gr.players.length, 0), 'right');
    if (unplaced.length) { g.fillStyle = '#000'; g.fillText(`Still to place: ${unplaced.join(', ')}`, pad, ty + rowH * 2.6); }
    return new Promise((res) => c.toBlob(res, 'image/png'));
  }
  async function share() {
    try {
      const blob = await startListImage();
      const file = new File([blob], `start-list-${ev.event_date}.png`, { type: 'image/png' });
      const text = `Sunshine 🌞 Tour ${fmtDate(ev.event_date)} – scores here: ${location.origin}${location.pathname}#/e/${id}/score`;
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], text }); return; } catch (e) { if (e.name === 'AbortError') return; }
      }
      const a = h('a', { href: URL.createObjectURL(blob), download: file.name }); document.body.append(a); a.click(); a.remove();
      try { await navigator.clipboard.writeText(startList()); } catch {}
      toast('Start list picture downloaded – attach it in WhatsApp');
    } catch (e) { fail(e); }
  }
  const shareSignup = () => sendText(`Sunshine 🌞 Tour sign-up for ${ev.title ? ev.title + ', ' : ''}${fmtDate(ev.event_date)} at ${ev.course}. Team game: ${teamGame(ev.team_game).name}. Pick your tee time here:\n${signupLink}`, 'Sign-up link');

  // --- the night-before send-out: an email with the start list as a table, and a WhatsApp
  // message to go with the start list picture. Built from the team game, the week's skins
  // allowance and a couple of lines the organiser can add. Saved on the event as they go.
  const so = { intro: '', game_note: '', pace: true, ...(ev.sendout || {}) };
  const scoreUrl = `${location.origin}${location.pathname}#/e/${id}/score`;
  const needsSendoutSql = (e) => /skins_shots|sendout/.test(e?.message || '') ? new Error('Run sendout.sql once in Supabase > SQL Editor first (see the README).') : e;
  async function saveEvent(patch) {
    try { await q(db.from('events').update(patch).eq('id', id)); Object.assign(ev, patch); return true; } catch (e) { fail(needsSendoutSql(e)); return false; }
  }
  const BALLS = { 2: 'twoball', 3: 'threeball', 4: 'fourball', 5: 'fiveball' };
  function fieldLine() {
    const groups = startGroups();
    const n = groups.reduce((k, g) => k + g.players.length, 0);
    const sizes = {};
    for (const g of groups) sizes[g.players.length] = (sizes[g.players.length] || 0) + 1;
    const keys = Object.keys(sizes).map(Number).sort((a, b) => b - a);
    const ball = (k) => BALLS[k] || `${k}-ball`;
    const how = keys.length === 1 ? `${ball(keys[0])}s` : keys.map((k) => `${sizes[k]} ${ball(k)}${sizes[k] > 1 ? 's' : ''}`).join(' and ');
    return n ? `This week sees a field of ${n} go out in ${how}.` : '';
  }
  // Each paragraph is a list of pieces: plain text, { b } for bold, { link } for a link.
  function sendoutParas() {
    const g = teamGame(ev.team_game);
    const rules = g.rules.replace(/,? and the hole totals are added together\./, '.').replace(/\s*The hole totals are added together\./, '');
    const allowance = skinsAllowance(ev.skins_shots);
    return [
      [so.intro.trim() || fieldLine()],
      ['Team game: ', { b: g.name }, `. ${rules}${so.game_note.trim() ? ' ' + so.game_note.trim() : ''}`],
      SPOT_PRIZES[ev.event_date] ? [{ b: SPOT_PRIZES[ev.event_date].title }, ': ', spotPrizeLine(SPOT_PRIZES[ev.event_date])] : null,
      [{ b: allowance.line }, allowance.id === 'full' ? '' : ' Individual scores and the team game are on full handicap as usual.'],
      ['Please enter scores here: ', { link: scoreUrl }],
      so.pace ? ['Please do get going as soon as possible and play at a decent pace!'] : null,
      ['Teams, Handicaps and approximate times as follows:'],
    ].filter((p) => p && p.some((x) => typeof x === 'string' ? x.trim() : x));
  }
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const FONT = 'font-family:Calibri,Arial,sans-serif;font-size:11pt;';
  const paraHtml = (p) => `<p style="${FONT}margin:0 0 12px">${p.map((x) => typeof x === 'string' ? esc(x).replace(/\n/g, '<br>') : x.b ? `<b>${esc(x.b)}</b>` : `<a href="${esc(x.link)}">${esc(x.link)}</a>`).join('')}</p>`;
  const paraText = (p) => p.map((x) => typeof x === 'string' ? x : x.b ? `*${x.b}*` : x.link).join('');
  // The start list in the usual boxes, as an email-friendly table: 3 columns, filled top to bottom.
  function startTableHtml() {
    const groups = startGroups();
    if (!groups.length) return '';
    const cols = Math.min(3, groups.length), rows = Math.ceil(groups.length / cols);
    const maxP = Math.max(3, ...groups.map((g) => g.players.length));
    const td = `border:1px solid #000;padding:1px 5px;${FONT}`;
    const box = (gr) => {
      const head = `<tr><td style="${td}width:90px">Player</td><td style="${td}">H'Cap</td><td style="${td}white-space:nowrap">Tee Time</td></tr>`;
      const body = Array.from({ length: maxP }, (_, k) => {
        const p = gr.players[k];
        const tee = k === 0 ? `<td rowspan="${maxP}" style="${td}text-align:center;vertical-align:middle;background:${gr.tenth ? '#ffd966' : '#d9e1f2'}">${gr.time.replace(':', '')}<br>${gr.tenth ? '10th' : '1st'} Tee</td>` : '';
        return `<tr><td style="${td}white-space:nowrap">${p ? esc(p.name) : '&nbsp;'}</td><td style="${td}text-align:right">${p ? roundH(p.handicap) : ''}</td>${tee}</tr>`;
      }).join('');
      return `<table cellspacing="0" cellpadding="0" style="border-collapse:collapse">${head}${body}</table>`;
    };
    const trs = Array.from({ length: rows }, (_, r) => `<tr>${Array.from({ length: cols }, (_, c) => {
      const gr = groups[c * rows + r];
      return `<td style="padding:0 16px 16px 0;vertical-align:top">${gr ? box(gr) : ''}</td>`;
    }).join('')}</tr>`).join('');
    const n = groups.reduce((k, g) => k + g.players.length, 0);
    return `<table cellspacing="0" cellpadding="0" style="border-collapse:collapse">${trs}</table><p style="${FONT}margin:0">Total: ${n}</p>`;
  }
  const emailSubject = () => `Sunshine Tour ${fmtDate(ev.event_date)}${ev.title ? ` – ${ev.title}` : ''}: teams and tee times`;
  const emailHtml = () => `<div>${sendoutParas().map(paraHtml).join('')}${startTableHtml()}</div>`;
  const emailText = () => [...sendoutParas().map((p) => paraText(p).replace(/\*/g, '')), '', startList()].join('\n\n');
  const whatsAppText = () => sendoutParas().map(paraText).join('\n\n');
  const unplacedNames = () => bks.filter((b) => b.slot == null).map((b) => P[b.player_id]?.name).filter(Boolean);

  const preview = h('div', { class: 'sendout-email' });
  const waPreview = h('div', { class: 'sendout-wa' });
  const subjectBox = h('div', { class: 'muted', style: 'font-size:.9rem;margin-bottom:6px' });
  const warnBox = h('div');
  function renderSendout() {
    preview.innerHTML = emailHtml();
    waPreview.textContent = whatsAppText();
    subjectBox.textContent = `Subject: ${emailSubject()}`;
    const left = unplacedNames();
    fill(warnBox, left.length ? h('p', { class: 'flag' }, `Still to place in a tee time: ${left.join(', ')}. They won't be in the start list until you place them.`) : null);
  }
  async function copyEmail() {
    const html = emailHtml(), text = emailText();
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
    } catch {
      // Older browsers: copy the preview itself, which keeps the table.
      const r = document.createRange(); r.selectNodeContents(preview);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); document.execCommand('copy'); sel.removeAllRanges();
    }
    toast('Email copied – paste it into a new email');
  }
  async function copyText(text, what) {
    try { await navigator.clipboard.writeText(text); toast(`${what} copied`); } catch { fail(new Error('Couldn\'t copy. Select the text and copy it instead.')); }
  }
  async function sendWhatsApp() {
    try {
      const text = whatsAppText();
      const blob = await startListImage();
      const file = new File([blob], `start-list-${ev.event_date}.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file], text })) {
        try { await navigator.share({ files: [file], text }); return; } catch (e) { if (e.name === 'AbortError') return; }
      }
      const a = h('a', { href: URL.createObjectURL(blob), download: file.name }); document.body.append(a); a.click(); a.remove();
      try { await navigator.clipboard.writeText(text); } catch {}
      toast('Message copied and start list picture downloaded – paste the message into WhatsApp and attach the picture');
    } catch (e) { fail(e); }
  }
  const skinsSel = h('select', {}, SKINS_ALLOWANCES.map((a) => h('option', { value: a.id, selected: (ev.skins_shots || 'full') === a.id }, a.name)));
  skinsSel.addEventListener('change', async () => {
    const was = ev.skins_shots || 'full';
    if (await saveEvent({ skins_shots: skinsSel.value })) { toast(`Skins: ${skinsAllowance(skinsSel.value).name}`); renderSendout(); } else skinsSel.value = was;
  });
  const introBox = h('textarea', { rows: 2, placeholder: fieldLine() || 'Your opening line' });
  introBox.value = so.intro;
  const noteBox = h('input', { placeholder: 'e.g. Declare in 9\'s', style: 'width:100%', value: so.game_note });
  const paceBox = h('input', { type: 'checkbox', checked: so.pace });
  const keepSendout = async () => {
    // The players' report is kept here too and is changed on the write-up page, so take the latest.
    try { so.report = (await q(db.from('events').select('sendout').eq('id', id)))[0]?.sendout?.report; } catch (e) { return fail(needsSendoutSql(e)); }
    await saveEvent({ sendout: { ...so } });
  };
  introBox.addEventListener('input', () => { so.intro = introBox.value; renderSendout(); });
  noteBox.addEventListener('input', () => { so.game_note = noteBox.value; renderSendout(); });
  introBox.addEventListener('change', keepSendout); noteBox.addEventListener('change', keepSendout);
  paceBox.addEventListener('change', () => { so.pace = paceBox.checked; renderSendout(); keepSendout(); });
  renderSendout();
  const sendoutSection = h('details', { class: 'card sendout' },
    h('summary', {}, h('strong', {}, '📣 Night-before email and WhatsApp')),
    h('p', { class: 'muted', style: 'margin-top:8px' }, 'Pick the skins allowance and add anything you want to say. The team game, score link and start list fill themselves in.'),
    h('label', {}, 'Skins this week (individual scores and the team game are always full handicap)'), skinsSel,
    h('label', {}, 'Opening line (leave blank to use the one shown)'), introBox,
    h('label', {}, `Anything to add about ${teamGame(ev.team_game).name}`), noteBox,
    h('label', { style: 'display:flex;gap:8px;align-items:center;color:var(--ink)' }, paceBox, 'Ask everyone to get going promptly and play at a decent pace'),
    warnBox,
    h('h3', {}, 'Email'), subjectBox, preview,
    h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { onclick: copyEmail }, '📋 Copy email'),
      h('button', { class: 'ghost', onclick: () => copyText(emailSubject(), 'Subject') }, 'Copy subject'),
      h('a', { class: 'btn ghost', href: `mailto:?subject=${encodeURIComponent(emailSubject())}` }, '✉️ New email')),
    h('p', { class: 'muted', style: 'font-size:.9rem' }, 'Copy the email, then paste it into a new email in Outlook or Gmail: the start list comes through as the usual table.'),
    h('h3', {}, 'WhatsApp'), waPreview,
    h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { onclick: sendWhatsApp }, '💬 Send with start list picture'),
      h('button', { class: 'ghost', onclick: () => copyText(whatsAppText(), 'WhatsApp message') }, 'Copy message only')),
    h('p', { class: 'muted', style: 'font-size:.9rem' }, 'On a phone, pick WhatsApp and the group: the picture goes with the message as its caption. On a computer the message is copied and the picture downloaded for you to attach.'));

  // --- bookings: move, add, remove
  const slotOptions = (cur) => [h('option', { value: '', selected: cur == null }, 'Any time'),
    ...slotsInTeeOrder(ev).map((s) => h('option', { value: s, selected: cur === s }, `${teeLabel(ev, s)} ${groupLetter(ev, s)} (${bks.filter((b) => b.slot === s).length})`))];
  const bookingRows = [...bks].sort((a, b) => (a.slot ?? 99) - (b.slot ?? 99) || (P[a.player_id]?.name || '').localeCompare(P[b.player_id]?.name || '')).map((b) => {
    const sel = h('select', {}, slotOptions(b.slot));
    sel.addEventListener('change', async () => {
      try { await q(db.from('bookings').update({ slot: sel.value === '' ? null : Number(sel.value) }).eq('id', b.id)); route(); } catch (e) { fail(e); route(); }
    });
    return h('tr', {}, h('td', {}, P[b.player_id]?.name), h('td', {}, sel),
      h('td', {}, h('button', { class: 'danger small', onclick: async () => { try { await q(db.from('bookings').delete().eq('id', b.id)); route(); } catch (e) { fail(e); } } }, 'Remove')));
  });
  const addSel = h('select', {}, h('option', { value: '' }, 'Add a player…'),
    plist.filter((p) => p.active && !bks.some((b) => b.player_id === p.id)).map((p) => h('option', { value: p.id }, p.name)));
  const addSlot = h('select', {}, slotOptions(null));
  async function addBooking() {
    if (!addSel.value) return;
    try { await q(db.from('bookings').insert({ event_id: id, player_id: Number(addSel.value), slot: addSlot.value === '' ? null : Number(addSlot.value) })); route(); } catch (e) { fail(e); }
  }

  // --- tee times: add one at the end of either tee, or take one away.
  // Times are worked out from each booking's group number, so groups after a removed
  // tee time move up one place and keep their players together.
  const total = totalSlots(ev);
  const inSlot = (s) => bks.filter((b) => b.slot === s);
  async function shiftSlots(from, to, step) {
    const order = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    if (step > 0) order.reverse();
    for (const s of order) if (inSlot(s).length) await q(db.from('bookings').update({ slot: s + step }).eq('event_id', id).eq('slot', s));
  }
  async function addTeeTime(tenth) {
    try {
      if (tenth) {
        await q(db.from('events').update({ groups_10: (ev.groups_10 || 0) + 1, first_tee_10: ev.first_tee_10 || ev.first_tee }).eq('id', id));
      } else {
        await shiftSlots(ev.groups, total - 1, 1); // 10th tee groups are numbered after the 1st tee ones
        await q(db.from('events').update({ groups: ev.groups + 1 }).eq('id', id));
      }
      toast(`Tee time ${teeTime({ ...ev, groups: ev.groups + (tenth ? 0 : 1), groups_10: (ev.groups_10 || 0) + (tenth ? 1 : 0) }, tenth ? total : ev.groups)} added`);
      route();
    } catch (e) { fail(e); route(); }
  }
  async function removeTeeTime(s) {
    if (total <= 1) return toast('An event needs at least one tee time');
    const tenth = isTenth(ev, s);
    const lastOnTee = tenth ? total - 1 : ev.groups - 1;
    const names = inSlot(s).map((b) => P[b.player_id]?.name).filter(Boolean);
    const moved = [];
    for (let k = s + 1; k <= lastOnTee; k++) if (inSlot(k).length) moved.push(`${teeTime(ev, k)} → ${teeTime(ev, k - 1)}`);
    const msg = [`Remove the ${teeLabel(ev, s)} tee time?`,
      names.length ? `${names.join(', ')} will be moved to "Any time" for you to place.` : 'Nobody is booked in it.',
      moved.length ? `Later groups on the ${teeName(ev, s)} tee move up one tee time with their players: ${moved.join(', ')}.` : ''].filter(Boolean).join('\n\n');
    if (!confirm(msg)) return;
    try {
      if (names.length) await q(db.from('bookings').update({ slot: null }).eq('event_id', id).eq('slot', s));
      await shiftSlots(s + 1, total - 1, -1);
      await q(db.from('events').update(tenth ? { groups_10: ev.groups_10 - 1 } : { groups: ev.groups - 1 }).eq('id', id));
      toast('Tee time removed'); route();
    } catch (e) { fail(e); route(); }
  }
  const teeRows = Array.from({ length: total }, (_, s) => {
    const n = inSlot(s).length;
    return h('tr', {}, h('td', {}, teeLabel(ev, s)), h('td', {}, `Group ${LETTERS[s]}`), h('td', { class: 'muted' }, n ? `${n} booked` : 'empty'),
      h('td', {}, h('button', { class: 'danger small', onclick: () => removeTeeTime(s) }, 'Remove')));
  });
  const teeTimesSection = [
    h('h2', {}, `Tee times (${total})`),
    h('div', { class: 'row' }, h('button', { class: 'small', onclick: () => addTeeTime(false) }, '+ Add a 1st tee time'),
      h('button', { class: 'ghost small', onclick: () => addTeeTime(true) }, '+ Add a 10th tee time')),
    h('table', { style: 'margin-top:8px' }, h('tbody', {}, teeRows)),
  ];

  // --- results and handicaps
  const recentTotals = (pid) => allScores.filter((s) => s.player_id === pid && s.events)
    .sort((a, b) => b.events.event_date.localeCompare(a.events.event_date)).map((s) => s.total);
  // The same winner as the winnings page: the organiser's pick there, else the leader. A shared
  // win is one option, so finalising marks every group in it.
  const standings = teamStandings(ev, bks, scores, cards);
  const winners = teamWinners(ev, standings, results, slotOf);
  const winSel = h('select', {}, h('option', { value: '' }, 'Winning group…'),
    winners.length > 1 ? h('option', { value: winners.join(), selected: true }, `Shared: Groups ${winners.map((s) => groupLetter(ev, s)).join(' and ')}`) : null,
    [...new Set(bks.filter((b) => b.slot != null).map((b) => b.slot))].sort((a, b) => a - b).map((s) => {
      const t = standings.list.find((x) => x.slot === s);
      return h('option', { value: s, selected: winners.length === 1 && winners[0] === s },
        `Group ${groupLetter(ev, s)} (${teeLabel(ev, s)})${t ? ` – ${t.total}` : ''}`);
    }));
  const lines = [...scores].sort(byPoints((s) => ({ total: s.total, hc: R[s.player_id]?.prev_hcap ?? P[s.player_id]?.handicap, name: P[s.player_id]?.name }))).map((s) => {
    const p = P[s.player_id]; const r = R[s.player_id];
    const prev = r?.prev_hcap != null ? Number(r.prev_hcap) : Number(p.handicap);
    const rule = newHandicap(s.total, prev);
    const extra = extraRule(recentTotals(s.player_id));
    const extraBox = extra ? h('input', { type: 'checkbox', checked: true }) : null;
    const override = h('input', { type: 'number', step: '0.1', style: 'width:5.5em', placeholder: 'override' });
    const del = async () => {
      if (!confirm(`Delete ${p.name}'s score of ${s.total} points?`)) return;
      try {
        if (r?.prev_hcap != null && Number(p.handicap) === Number(r.new_hcap)) await q(db.from('players').update({ handicap: r.prev_hcap }).eq('id', p.id));
        await q(db.from('scores').delete().eq('id', s.id)); await q(db.from('results').delete().eq('event_id', id).eq('player_id', p.id)); toast('Score deleted'); route(); } catch (e) { fail(e); }
    };
    const row = h('tr', {}, h('td', {}, p.name, h('div', { class: 'row', style: 'margin-top:4px;flex-wrap:nowrap' },
        h('a', { class: 'btn ghost small', href: `#/e/${id}/score/${p.id}` }, 'Edit'), h('button', { class: 'danger small', onclick: del }, 'Delete'))), h('td', { class: 'num' }, s.total), h('td', { class: 'num' }, `${formatHandicap(prev)} → ${formatHandicap(rule)}`),
      h('td', {}, extra ? h('label', { class: 'flag', style: 'margin:0' }, extraBox, ` ${extra.change > 0 ? '+' : ''}${extra.change.toFixed(1)} (${extra.reason})`) : '', override),
      h('td', { class: 'num' }, r?.earnings ? money(r.earnings) : ''));
    return { s, p, prev, rule, extra, extraBox, override, row };
  });
  async function finalise() {
    if (!confirm(`Finalise ${scores.length} scores and update handicaps?`)) return;
    try {
      const win = winSel.value === '' ? [] : winSel.value.split(',').map(Number);
      const rows = lines.map((l) => {
        let nh = l.rule + (l.extra && l.extraBox.checked ? l.extra.change : 0);
        let note = l.extra && l.extraBox.checked ? l.extra.reason : null;
        if (l.override.value !== '') { nh = Number(l.override.value); note = 'Manual change'; }
        // Winnings are set on the winnings page, so finalising leaves them as they are.
        return { event_id: id, player_id: l.p.id, prev_hcap: l.prev, new_hcap: Math.round(nh * 10) / 10, note,
          team_win: win.includes(slotOf[l.p.id]) };
      });
      await q(db.from('results').upsert(rows, { onConflict: 'event_id,player_id' }));
      // A different winner picked here is kept for the winnings page too, so the money follows it.
      if (win.length && win.join() !== winners.join()) await q(db.from('events').update({ winnings: { ...(ev.winnings || {}), team: win.length === 1 ? win[0] : win, teamSet: true } }).eq('id', id));
      for (const r of rows) await q(db.from('players').update({ handicap: r.new_hcap }).eq('id', r.player_id));
      await q(db.from('events').update({ status: 'final' }).eq('id', id));
      toast(resultsHidden(ev) ? 'Results final and handicaps updated. They stay hidden until you reveal them.' : 'Results final and handicaps updated'); location.hash = `#/e/${id}/results`;
    } catch (e) { fail(e); }
  }

  async function removeEvent() {
    const final = ev.status === 'final';
    const msg = `Delete "${ev.title || ev.course}" on ${fmtDate(ev.event_date)}? This removes its ${bks.length} bookings and ${scores.length} scores and can't be undone.`
      + (final ? ' Handicaps changed by this event will be put back, unless a player has played since.' : '');
    if (!confirm(msg)) return;
    try {
      if (final) {
        for (const r of results) {
          const p = P[r.player_id];
          if (p && r.prev_hcap != null && Number(p.handicap) === Number(r.new_hcap)) await q(db.from('players').update({ handicap: r.prev_hcap }).eq('id', p.id));
        }
      }
      await q(db.from('events').delete().eq('id', id));
      toast('Event deleted'); location.hash = '#/admin';
    } catch (e) { fail(e); }
  }

  show(
    h('a', { href: '#/admin' }, '← All events'),
    h('h1', {}, ev.title || ev.course), h('div', { class: 'muted' }, `${fmtDate(ev.event_date)} · ${ev.course} · 1st tee from ${ev.first_tee}${ev.groups_10 ? `, 10th tee from ${ev.first_tee_10 || ev.first_tee}` : ''}, every ${ev.interval_min} min`),
    h('div', { class: 'row', style: 'margin:10px 0' }, statusSel, h('button', { onclick: shareSignup }, 'Share sign-up link'), h('button', { class: 'ghost', onclick: share }, 'Share start list'),
      h('a', { class: 'btn ghost', href: `#/e/${id}` }, 'Players\' view'), h('a', { class: 'btn ghost', href: `#/admin/w/${id}` }, '💷 Winnings and skins'), h('a', { class: 'btn ghost', href: `#/admin/r/${id}` }, '📝 Write-up')),
    h('div', { class: 'row' }, h('span', {}, 'Team game:'), gameSel),
    wordingSection,
    sendoutSection,
    hideSection,
    teeTimesSection,
    h('h2', {}, `Bookings (${bks.length})`),
    h('div', { class: 'row' }, addSel, addSlot, h('button', { class: 'small', onclick: addBooking }, 'Add')),
    h('table', { style: 'margin-top:8px' }, h('tbody', {}, bookingRows)),
    h('h2', {}, `Scores and results (${scores.length})`),
    ev.status === 'final' ? h('p', { class: 'flag' }, 'This event is final. Finalising again recalculates from the handicaps before this event.') : null,
    scores.length ? [
      h('div', { class: 'row' }, h('span', {}, 'Team win:'), winSel, h('span', { class: standings.missing ? 'flag' : 'muted' }, standings.missing ? `${standings.game.name} needs the ${standings.missing} for each hole at ${ev.course} (courses table)` : `scored by ${standings.game.name}`)),
      h('div', { class: 'scroll', style: 'overflow-x:auto' }, h('table', { style: 'margin-top:8px' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Player'), h('th', { class: 'num' }, 'Pts'), h('th', { class: 'num' }, 'Handicap'), h('th', {}, 'Extra / override'), h('th', { class: 'num' }, 'Winnings'))),
        h('tbody', {}, lines.map((l) => l.row)))),
      h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { onclick: finalise }, ev.status === 'final' ? 'Finalise again' : 'Finalise and update handicaps'),
        h('a', { class: 'btn ghost', href: `#/admin/w/${id}` }, '💷 Winnings and skins')),
    ] : h('p', { class: 'muted' }, 'No scores yet.'),
    h('div', { style: 'margin-top:28px;border-top:1px solid var(--line);padding-top:14px' }, h('button', { class: 'danger', onclick: removeEvent }, 'Delete this event')));
}

// ---------- winnings ----------
// The organiser's winnings page for one event: team game, individual prizes, the skins draw
// and anything else, added up per player and saved into results.earnings.
// The draw, prize amounts and extras are kept on the event (events.winnings) as they go.
const needsWinningsSql = (e) => /winnings/.test(e?.message || '') ? new Error('Run winnings.sql once in Supabase > SQL Editor first (see the README).') : e;

async function winningsPage(id, print = false) {
  const [ev] = await q(db.from('events').select('*').eq('id', id));
  if (!ev) return show(h('p', {}, 'Event not found.'));
  const [plist, bks, scores, results, cards] = await Promise.all([
    players(true), q(db.from('bookings').select('*').eq('event_id', id)), q(db.from('scores').select('*').eq('event_id', id)),
    q(db.from('results').select('*').eq('event_id', id)), courseCards().catch(() => ({})),
  ]);
  const P = byId(plist);
  const name = (pid) => P[pid]?.name || '?';
  const slotOf = Object.fromEntries(bks.map((b) => [b.player_id, b.slot]));
  const saved = ev.winnings || {};
  const st = {
    // Everyone signed up (or everyone with a card, if more), unless the organiser has typed a number in.
    playersSet: !!saved.playersSet,
    players: saved.playersSet ? saved.players : Math.max(scores.length, bks.length),
    // Prize amounts come from the paysheet unless the organiser has typed their own in.
    custom: !!saved.custom,
    prizes: saved.prizes?.length ? [...saved.prizes] : [0, 0, 0, 0],
    order: [...(saved.order || [])],
    manual: { ...(saved.manual || {}) },
    other: { ...(saved.other || {}) },
    // Team game money a winning player, when the organiser changes it (e.g. £5 at the finale).
    teamPer: Number(saved.teamPer) > 0 ? Number(saved.teamPer) : null,
  };
  // Team winners (see teamWinners). Saved as one slot, or a list of slots when it's shared, with
  // teamSet when the organiser picked someone other than the leading group.
  const standings = teamStandings(ev, bks, scores, cards);
  const leaders = teamWinners({}, standings, results, slotOf);
  const R = Object.fromEntries(results.map((r) => [r.player_id, r]));
  const hcOf = (pid) => Number(R[pid]?.prev_hcap ?? P[pid]?.handicap ?? 0);
  const skinCards = skinsScores(ev, scores, hcOf, cards);
  st.team = teamWinners(ev, standings, results, slotOf);
  if (!st.team.length) st.team = null;
  st.teamSet = !!saved.teamSet && saved.team != null;
  const winSlots = () => (st.team == null ? [] : [].concat(st.team));
  // The pre-drawn order of the 18 skins holes. Kept in its own table that only the organiser can
  // read, so players can't see which holes count, and drawing it doesn't lock their cards.
  let plan = null, planReady = true;
  try { plan = (await q(db.from('skins_plans').select('holes').eq('event_id', id)))[0]?.holes || null; } catch { planReady = false; }
  async function savePlan(holes) {
    try { await q(db.from('skins_plans').upsert({ event_id: id, holes }, { onConflict: 'event_id' })); plan = holes; toast('18 holes drawn. Only you can see them.'); render(); }
    catch (e) { fail(/skins_plans/.test(e?.message || '') ? new Error('Run skins-plan.sql once in Supabase > SQL Editor first (see the README).') : e); }
  }
  // Pre-drawn holes not played yet, in order.
  const planLeft = () => (plan || []).filter((x) => !st.order.slice(0, 18).includes(x));

  async function keep() {
    try { await q(db.from('events').update({ winnings: { ...st } }).eq('id', id)); } catch (e) { fail(needsWinningsSql(e)); }
  }
  // The winning team's size (cards in), which picks the 4-ball, 3-ball or 2-ball row of the paysheet.
  const teamIds = () => scores.filter((s) => winSlots().includes(slotOf[s.player_id])).map((s) => s.player_id);
  // The winning team's size (the biggest, if shared) picks the paysheet row.
  const teamSize = () => Math.max(0, ...winSlots().map((slot) => scores.filter((s) => slotOf[s.player_id] === slot).length));
  // The team game pays a set amount a winning player (£3: the paysheet pot over the team size).
  // When teams tie they share it: two teams get £1.50 each, three teams £1 each. Any odd penny
  // comes off the highest handicaps (splitMoney), so the total is exact.
  // teamEach is how it reads: "£3.00", or "£0.43 / £0.42" when the shares differ by a penny.
  function pay() {
    const sheet = paysheet(st.players, teamSize() || null);
    const amounts = sheet && !st.custom ? sheet.prizes : st.prizes;
    const ids = teamIds();
    const perPlayer = st.teamPer || (sheet ? sheet.team / sheet.size : TEAM_PRIZE);
    const teamShare = splitMoney((perPlayer * ids.length) / Math.max(1, winSlots().length), ids, hcOf);
    const vals = [...new Set(Object.values(teamShare))].sort((a, b) => b - a);
    const teamEach = vals.length ? vals.map(money).join(' / ') : '';
    return { sheet, amounts, teamShare, teamEach };
  }
  function calc() {
    const skins = playSkins(st.order, skinCards.scores, st.players, st.manual);
    const { amounts, teamShare } = pay();
    const prizes = sharePrizes(scores, amounts, hcOf);
    const rows = [...scores].sort(byPoints((s) => ({ total: s.total, hc: hcOf(s.player_id), name: name(s.player_id) }))).map((s) => {
      const pid = s.player_id;
      const team = teamShare[pid] || 0;
      const prize = prizes[pid]?.amount || 0;
      const sk = skins.won[pid] || { amount: 0, count: 0, holes: [] };
      const other = Number(st.other[pid]) || 0;
      return { s, pid, pos: prizes[pid]?.pos, team, prize, skins: sk, other, total: Math.round((team + prize + sk.amount + other) * 100) / 100 };
    });
    return { skins, rows };
  }

  // --- players paying in and the skins pot
  const playersBox = h('input', { type: 'number', min: 0, step: 1, style: 'width:5em', value: st.players });
  playersBox.addEventListener('change', () => { st.players = Number(playersBox.value) || 0; st.playersSet = true; keep(); render(); });
  const prizeBox = h('div');
  const skinsBox = h('div');
  const tableBox = h('div');
  const teamInfo = h('div');
  const staleBox = h('div');
  // Money already saved for each player, to spot when the figures have changed since.
  let savedMoney = results.some((r) => r.winnings) ? Object.fromEntries(results.map((r) => [r.player_id, Number(r.earnings) || 0])) : null;

  // --- team game
  const groupSlots = [...new Set(bks.filter((b) => b.slot != null).map((b) => b.slot))].sort((a, b) => a - b);
  // The team prize a winning player: the paysheet's £3 unless the organiser types another amount.
  const sheetPer = () => { const sh = paysheet(st.players, teamSize() || null); return sh ? sh.team / sh.size : TEAM_PRIZE; };
  const teamPerBox = h('input', { type: 'number', min: 0, step: 0.5, style: 'width:5em', value: st.teamPer ?? sheetPer() });
  teamPerBox.addEventListener('change', () => {
    const v = Number(teamPerBox.value);
    st.teamPer = v > 0 && v !== sheetPer() ? v : null;
    if (!st.teamPer) teamPerBox.value = sheetPer();
    keep(); render();
  });
  // Tick the winning group, or every group that shares the win.
  const teamSel = h('div', { class: 'row', style: 'flex-wrap:wrap;gap:4px 14px' }, groupSlots.map((s) => {
    const t = standings.list.find((x) => x.slot === s);
    const box = h('input', { type: 'checkbox', checked: winSlots().includes(s) });
    box.addEventListener('change', () => {
      const now = groupSlots.filter((x) => (x === s ? box.checked : winSlots().includes(x)));
      st.team = !now.length ? null : now.length === 1 ? now[0] : now;
      st.teamSet = now.length > 0 && [...now].sort().join() !== [...leaders].sort().join();
      render();
    });
    return h('label', { style: 'display:flex;align-items:center;gap:4px;font-weight:normal' }, box, `Group ${groupLetter(ev, s)} (${teeLabel(ev, s)})${t ? ` – ${t.total}` : ''}`);
  }));

  // --- skins draw
  async function draw(...holes) {
    holes = holes.filter((x) => x != null);
    if (!holes.length || !canDraw(st.order, calc().skins.carry) || holes.some((x) => !holesLeft([...st.order, ...holes.slice(0, holes.indexOf(x))]).includes(x))) return;
    if (!st.order.length && !confirm(`Start the skins draw? Players won't be able to send or change their cards after this (you still can). ${scores.length} cards are in.`)) return;
    st.order.push(...holes); await keep(); render();
  }
  const callSel = h('select', {});
  function skinsSection(skins) {
    const left = holesLeft(st.order);
    fill(callSel, h('option', { value: '' }, 'Hole called…'), left.map((x) => h('option', { value: x }, `Hole ${x}`)));
    const last = skins.draws[skins.draws.length - 1];
    const headline = last ? h('div', { class: 'card skins-now' },
      h('div', { class: 'muted' }, skins.draws.length > 18 ? `Extra draw ${skins.draws.length - 18}` : `Draw ${skins.draws.length} of 18`),
      h('div', { class: 'big' }, `Hole ${last.hole}`),
      last.winner ? h('div', {}, h('strong', {}, name(last.winner)), ` wins £${last.pot}`, last.manual ? '' : ` with ${last.best} pts`)
        : h('div', {}, last.leaders.length > 1 && !last.manual ? `Tie on ${last.best} pts (${last.leaders.map(name).join(', ')}). ` : 'No winner. ', h('strong', {}, `£${last.pot} rolls on`))) : null;
    const pick = (d) => {
      const sel = h('select', { class: 'small' }, h('option', { value: '' }, 'Worked out from cards'), h('option', { value: '0', selected: st.manual[d.hole] === 0 }, 'No winner (rolls on)'),
        scores.map((s) => s.player_id).sort((a, b) => name(a).localeCompare(name(b))).map((pid) => h('option', { value: pid, selected: Number(st.manual[d.hole]) === pid }, name(pid))));
      sel.addEventListener('change', () => { if (sel.value === '') delete st.manual[d.hole]; else st.manual[d.hole] = Number(sel.value); keep(); render(); });
      return sel;
    };
    const rows = skins.draws.map((d, i) => h('tr', {}, h('td', { class: 'num' }, i + 1), h('td', { class: 'num' }, d.hole), h('td', { class: 'num' }, `£${d.value}`), h('td', { class: 'num' }, `£${d.pot}`),
      h('td', {}, d.winner ? h('strong', {}, name(d.winner)) : h('span', { class: 'muted' }, d.leaders.length > 1 && !d.manual ? `Tie on ${d.best}: ${d.leaders.length > 3 ? `${d.leaders.length} players` : d.leaders.map(name).join(', ')}` : 'No winner'),
        d.winner && !d.manual ? h('span', { class: 'muted' }, ` (${d.best} pts)`) : null),
      h('td', {}, pick(d))));
    const done = !canDraw(st.order, skins.carry);
    const ahead = st.order.length < 18 ? planLeft() : [];
    const planBox = st.order.length >= 18 || !planReady && !st.order.length ? null
      : !plan ? (!st.order.length ? h('div', { class: 'card' }, h('p', { style: 'margin-top:0' }, 'Pre-draw the 18 holes now to save time on the evening. Only you can see the order, players\' cards stay open, and it shows on the printable sheet.'),
        h('button', { onclick: () => savePlan(shuffledHoles()) }, '🎲 Pre-draw all 18 holes')) : null)
      : h('div', { class: 'card' },
        h('p', { style: 'margin-top:0' }, h('strong', {}, 'Pre-drawn order: '), plan.join(', '), h('span', { class: 'muted' }, ' (only you can see this)')),
        ahead.length ? h('div', { class: 'row' },
          h('button', { onclick: () => draw(...ahead) }, st.order.length ? `Reveal the other ${ahead.length} holes` : 'Reveal all 18 holes'),
          h('button', { class: 'ghost', onclick: () => draw(ahead[0]) }, 'Reveal the next hole')) : null,
        !st.order.length ? h('button', { class: 'ghost small', style: 'margin-top:8px', onclick: () => { if (confirm('Throw away this order and draw 18 new holes?')) savePlan(shuffledHoles()); } }, 'Draw a new order') : null);
    fill(skinsBox,
      h('p', { class: 'muted', style: 'margin-top:0' }, potText(skins.values)),
      skinsNote(skinCards, ev.course),
      planBox,
      headline,
      !done ? h('div', { class: 'row' },
        h('button', { class: ahead.length ? 'ghost' : null, onclick: () => draw(randomHole(st.order)) }, ahead.length ? 'Draw a random hole instead' : '🎲 Draw a hole'),
        h('span', { class: 'muted' }, 'or'), callSel, h('button', { class: 'ghost small', onclick: () => draw(callSel.value ? Number(callSel.value) : null) }, 'Add')) : null,
      st.order.length >= 18 && skins.carry ? h('p', { class: 'flag' }, `£${skins.carry} still to be won. Keep drawing holes until someone has the only top score.`) : null,
      rows.length ? [
        h('div', { class: 'scroll', style: 'overflow-x:auto;margin-top:8px' }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', { class: 'num' }, 'Draw'), h('th', { class: 'num' }, 'Hole'), h('th', { class: 'num' }, 'Worth'), h('th', { class: 'num' }, 'With roll-on'), h('th', {}, 'Result'), h('th', {}, 'Change'))),
          h('tbody', {}, rows.reverse()))),
        h('div', { class: 'row', style: 'margin-top:8px' },
          h('button', { class: 'ghost small', onclick: async () => { const x = st.order.pop(); delete st.manual[x]; await keep(); render(); } }, 'Undo last draw'),
          h('button', { class: 'danger small', onclick: async () => { if (!confirm('Clear the whole skins draw and start again?')) return; st.order = []; st.manual = {}; await keep(); render(); } }, 'Start the draw again'))] : null);
  }
  function potText(values) {
    const total = values.reduce((a, b) => a + b, 0);
    if (!total) return 'Enter how many players are in to set the skins pot.';
    const hi = values[0], lo = values[17], nHi = values.filter((v) => v === hi).length;
    return `Skins pot £${total}: ` + (hi === lo ? `£${hi} on every hole.` : `£${hi} a hole for the first ${nHi} holes drawn, then £${lo} a hole for the other ${18 - nHi}.`)
      + ' Highest Stableford score on the hole drawn wins if nobody else has it; otherwise the money rolls on to the next hole drawn.';
  }

  // --- individual prizes
  function prizeSection() {
    const { sheet, amounts } = pay();
    const ties = h('p', { class: 'muted' }, 'Ties share the money for the places they cover (no countback): two on the top score each get half of 1st plus 2nd, and the next player is 3rd.');
    if (sheet && !st.custom) {
      return fill(prizeBox, h('p', { style: 'margin-top:0' }, `From the paysheet for ${st.players} players with a ${sheet.size}-ball team winner: `,
        h('strong', {}, amounts.map((a, i) => `${ordinal(i + 1)} £${a}`).join(', '))),
        h('button', { class: 'ghost small', onclick: () => { st.custom = true; st.prizes = [...amounts]; keep(); render(); } }, 'Change the amounts by hand'), ties);
    }
    const boxes = st.prizes.map((v, i) => {
      const box = h('input', { type: 'number', min: 0, step: '0.5', style: 'width:5.5em', value: v || '' });
      box.addEventListener('change', () => { st.prizes[i] = Number(box.value) || 0; render(); });
      return h('div', {}, h('label', {}, ordinal(i + 1)), box);
    });
    fill(prizeBox, h('div', { class: 'row', style: 'align-items:flex-end' }, boxes,
      h('button', { class: 'ghost small', onclick: () => { st.prizes.push(0); render(); } }, '+ Place'),
      st.prizes.length > 1 ? h('button', { class: 'ghost small', onclick: () => { st.prizes.pop(); render(); } }, '− Place') : null,
      sheet ? h('button', { class: 'ghost small', onclick: () => { st.custom = false; keep(); render(); } }, 'Use the paysheet') : null),
      !sheet ? h('p', { class: 'flag' }, `The paysheet covers 5 to 52 players, so type in the prize amounts for ${st.players}.`) : null, ties);
  }

  // --- totals per player
  function tableSection({ skins, rows }) {
    const sum = (k) => rows.reduce((n, r) => n + (k === 'skins' ? r.skins.amount : r[k]), 0);
    const otherBox = (r) => {
      const box = h('input', { type: 'number', step: '0.5', style: 'width:5em', value: st.other[r.pid] || '' });
      box.addEventListener('change', () => { if (Number(box.value)) st.other[r.pid] = Number(box.value); else delete st.other[r.pid]; render(); });
      return box;
    };
    const m = (n) => (n ? money(n) : '');
    fill(tableBox, h('div', { class: 'scroll', style: 'overflow-x:auto' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Player'), h('th', { class: 'num' }, 'Pts'), h('th', { class: 'num' }, 'Team'), h('th', { class: 'num' }, 'Prize'), h('th', { class: 'num' }, 'Skins'), h('th', {}, 'Other'), h('th', { class: 'num' }, 'Total'))),
      h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, name(r.pid)), h('td', { class: 'num' }, r.s.total), h('td', { class: 'num' }, m(r.team)),
        h('td', { class: 'num' }, r.prize ? [m(r.prize), h('div', { class: 'muted', style: 'font-size:.8rem' }, r.pos)] : ''),
        h('td', { class: 'num' }, r.skins.count ? [m(r.skins.amount), h('div', { class: 'muted', style: 'font-size:.8rem' }, `hole${r.skins.count > 1 ? 's' : ''} ${r.skins.holes.join(', ')}`)] : ''),
        h('td', {}, otherBox(r)), h('td', { class: 'num' }, h('strong', {}, m(r.total))))),
      h('tr', { class: 'avg' }, h('td', {}, 'Total'), h('td', {}), h('td', { class: 'num' }, m(sum('team'))), h('td', { class: 'num' }, m(sum('prize'))), h('td', { class: 'num' }, m(sum('skins'))),
        h('td', { class: 'num' }, m(sum('other'))), h('td', { class: 'num' }, h('strong', {}, money(sum('total')))))))),
      h('p', { class: 'muted' }, `Collected: £3 × ${st.players} = ${money(3 * st.players)}. Team, prizes and skins paid out: ${money(sum('team') + sum('prize') + sum('skins'))}${skins.carry || canDraw(st.order, skins.carry) ? ' so far' : ''}.`),
      canDraw(st.order, skins.carry) && skins.total ? h('p', { class: 'muted' }, `Skins: ${Math.min(st.order.length, 18)} of 18 holes drawn so far, £${skins.total - skins.draws.reduce((n, d) => n + d.value, 0) + skins.carry} still to play for.`) : null);
  }

  async function save() {
    const { skins, rows } = calc();
    if (canDraw(st.order, skins.carry) && skins.total && !confirm(st.order.length < 18 ? `Only ${st.order.length} of 18 skins holes have been drawn. Save the winnings so far?` : `£${skins.carry} of skins money is still to be won. Save the winnings so far?`)) return;
    try {
      await q(db.from('events').update({ winnings: { ...st } }).eq('id', id));
      const out = rows.map((r) => ({ event_id: id, player_id: r.pid, earnings: r.total, skins: r.skins.count, team_win: r.team > 0,
        winnings: { team: r.team, prize: r.prize, pos: r.pos || null, skins: r.skins.amount, skin_holes: r.skins.holes, other: r.other } }));
      await q(db.from('results').upsert(out, { onConflict: 'event_id,player_id' }));
      savedMoney = Object.fromEntries(rows.map((r) => [r.pid, r.total]));
      roundsCache = null; // so the money list and results pick up the new winnings
      toast('Winnings saved'); render();
    } catch (e) { fail(needsWinningsSql(e)); }
  }

  function render() {
    const c = calc();
    const { sheet, teamEach } = pay();
    const nWin = winSlots().length;
    fill(teamInfo, !nWin ? h('p', { class: 'muted' }, 'No team winner ticked.') : h('p', { class: 'muted' }, `${teamEach} each to the ${teamIds().length} players in the winning ${nWin > 1 ? `${nWin} groups (the prize is shared ${nWin} ways)` : 'group'}${teamEach.includes('/') ? '; the odd penny comes off the highest handicaps' : ''}.`));
    fill(staleBox, savedMoney && c.rows.some((r) => (savedMoney[r.pid] || 0) !== r.total)
      ? h('p', { class: 'flag' }, 'These figures have changed since you last saved. Press "Save winnings" to update the Results page.') : null);
    prizeSection(); skinsSection(c.skins); tableSection(c);
  }

  // A sheet to print and take to the event, laid out like the old Skins Payout tab: the skins
  // money for each draw, the groups for the team game, and the prize places. Anything the app
  // already knows is filled in; the rest is left blank to write on.
  function printSheet() {
    const { skins, rows } = calc();
    const { sheet, amounts, teamEach } = pay();
    const blank = (n) => Array.from({ length: n }, () => h('td', {}, ''));
    const drawRows = skins.values.map((v, i) => {
      const d = skins.draws[i];
      const planned = !d && st.order.length < 18 ? planLeft()[i - st.order.length] : null;
      return h('tr', {}, h('td', { class: 'num' }, i + 1), h('td', { class: 'num' }, `£${v}`),
        !d && planned ? [h('td', { class: 'num' }, planned), ...blank(3)] : d ? [h('td', { class: 'num' }, d.hole), h('td', { class: 'num' }, d.best), h('td', {}, d.winner ? name(d.winner) : 'Rolls on'), h('td', { class: 'num' }, d.winner ? `£${d.pot}` : '')] : blank(4));
    });
    const extra = skins.draws.slice(18).map((d, i) => h('tr', {}, h('td', { class: 'num' }, `+${i + 1}`), h('td', { class: 'num' }, '£0'),
      h('td', { class: 'num' }, d.hole), h('td', { class: 'num' }, d.best), h('td', {}, d.winner ? name(d.winner) : 'Rolls on'), h('td', { class: 'num' }, d.winner ? `£${d.pot}` : '')));
    const wonTotal = Object.values(skins.won).reduce((n, w) => n + w.amount, 0);
    // One line per player, grouped by tee time, with the group's team score alongside.
    const cardOf = Object.fromEntries(scores.map((x) => [x.player_id, x]));
    const groupRows = (slot, list, label) => {
      const t = slot == null ? null : standings.list.find((x) => x.slot === slot);
      const won = slot != null && winSlots().includes(slot);
      return list.map((b, i) => h('tr', { class: i === 0 ? 'grp' : null },
        i === 0 ? h('td', { rowspan: list.length }, label) : null,
        h('td', {}, name(b.player_id)), h('td', { class: 'num' }, cardOf[b.player_id]?.total ?? ''),
        i === 0 ? h('td', { rowspan: list.length, class: 'num' }, t ? t.total : '') : null,
        i === 0 ? h('td', { rowspan: list.length, class: 'num' }, won && teamEach ? `${teamEach} each` : '') : null));
    };
    const teams = [
      ...slotsInTeeOrder(ev).filter((x) => groupSlots.includes(x)).map((slot) =>
        groupRows(slot, bks.filter((b) => b.slot === slot), [teeTime(ev, slot), h('div', { class: 'muted' }, `Group ${groupLetter(ev, slot)}${isTenth(ev, slot) ? ' · 10th' : ''}`)])),
      groupRows(null, bks.filter((b) => b.slot == null), h('span', { class: 'muted' }, 'Not in a group yet')),
    ].flat();
    // Until the team winner is known, show the prize amounts for a 4-ball and a 3-ball winner.
    const both = !winSlots().length && PAYSHEET[st.players] ? Object.keys(PAYSHEET[st.players]).map(Number).sort((a, b) => b - a) : null;
    const placed = rows.filter((r) => r.prize).sort((a, b) => b.prize - a.prize || b.s.total - a.s.total);
    const nPlaces = both ? Math.max(...both.map((n) => PAYSHEET[st.players][n].length - 1)) : amounts.length;
    const places = Array.from({ length: nPlaces }, (_, i) => {
      const r = placed[i];
      return h('tr', {}, h('td', {}, ordinal(i + 1)),
        both ? both.map((n) => h('td', { class: 'num' }, PAYSHEET[st.players][n][i + 1] ? `£${PAYSHEET[st.players][n][i + 1]}` : '')) : h('td', { class: 'num' }, `£${amounts[i]}`),
        r ? [h('td', {}, name(r.pid), r.pos.startsWith('=') ? ' (tie)' : ''), h('td', { class: 'num' }, r.s.total), h('td', { class: 'num' }, money(r.prize))] : blank(3));
    });
    const teamTitle = `Team game: ${standings.game.name}`;
    const teamHead = st.teamPer ? `${teamTitle} (${money(st.teamPer)} a winning player)` : both ? `${teamTitle} (pot ${both.map((n) => `£${PAYSHEET[st.players][n][0]} for a ${n}-ball`).join(', ')})` : `${teamTitle}${sheet ? ` (pot £${sheet.team} for a ${sheet.size}-ball)` : ''}`;
    const preDraw = !plan && !st.order.length && planReady ? h('div', { class: 'card noprint' }, 'The holes haven\'t been drawn yet. ',
      h('button', { class: 'small', onclick: async () => { await savePlan(shuffledHoles()); printSheet(); } }, '🎲 Pre-draw all 18 holes')) : null;
    const countBox = h('input', { type: 'number', min: 0, style: 'width:5em', value: st.players });
    countBox.addEventListener('change', async () => { st.players = Number(countBox.value) || 0; st.playersSet = true; await keep(); printSheet(); });
    // Fit the whole sheet on one side of A4 (portrait): share the page height out between the
    // rows of the taller column, so a big field gets shorter rows rather than a second page.
    const leftRows = drawRows.length + extra.length + 2 + places.length + 1, rightRows = teams.length + 1;
    const rowMm = Math.min(7.5, (240 - 16) / leftRows, (240 - 8) / rightRows);
    const fit = `--rowh:${rowMm.toFixed(2)}mm;--sheetpt:${Math.min(9.5, Math.max(6.5, rowMm * 1.7)).toFixed(1)}pt`;
    show(h('div', { class: 'printsheet', style: fit },
      h('div', { class: 'row noprint', style: 'margin-bottom:10px' }, h('a', { class: 'btn ghost', href: `#/admin/w/${id}` }, '← Back to winnings'), h('button', { onclick: () => window.print() }, '🖨 Print'),
        h('span', {}, 'Players:'), countBox, h('span', { class: 'muted' }, `${bks.length} signed up, ${scores.length} cards in`)),
      preDraw,
      h('h1', {}, `Skins Payout · ${ev.title || ev.course}`),
      h('p', {}, `${fmtDate(ev.event_date)} · ${st.players} players · £3 × ${st.players} = ${money(3 * st.players)} · skins pot £${skins.total}`),
      h('div', { class: 'sheetcols' },
        h('div', {}, h('h2', {}, 'Skins'),
          h('table', { class: 'lined' }, h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '#'), h('th', { class: 'num' }, 'Money'), h('th', { class: 'num' }, 'Hole'), h('th', { class: 'num' }, 'Score'), h('th', {}, 'Winner'), h('th', { class: 'num' }, 'Won'))),
            h('tbody', {}, drawRows, extra, h('tr', {}, h('td', {}), h('td', { class: 'num' }, h('strong', {}, `£${skins.total}`)), h('td', { colspan: 3 }, h('strong', {}, 'Total')), h('td', { class: 'num' }, h('strong', {}, wonTotal ? `£${wonTotal}` : ''))))),
          h('h2', {}, 'Prizes'),
          h('table', { class: 'lined' }, h('thead', {}, h('tr', {}, h('th', {}, 'Place'), both ? both.map((n) => h('th', { class: 'num' }, `${n}-ball wins`)) : h('th', { class: 'num' }, 'Prize'), h('th', {}, 'Player'), h('th', { class: 'num' }, 'Pts'), h('th', { class: 'num' }, 'Paid'))), h('tbody', {}, places))),
        h('div', {}, h('h2', {}, teamHead),
          h('table', { class: 'lined teams' }, h('thead', {}, h('tr', {}, h('th', {}, 'Tee'), h('th', {}, 'Player'), h('th', { class: 'num' }, 'Pts'), h('th', { class: 'num' }, 'Team'), h('th', { class: 'num' }, 'Money'))), h('tbody', {}, teams)))),
      h('p', { class: 'muted' }, 'Ties share the money for the places they cover, no countback. Skins: a unique highest Stableford score on the hole drawn wins; otherwise the money rolls on.')));
  }
  if (print) return printSheet();

  const wrap = h('div', {},
    h('div', { class: 'row spread' }, h('a', { href: `#/admin/e/${id}` }, '← Back to the event'), h('div', { class: 'row' }, h('a', { class: 'btn ghost small', href: `#/admin/r/${id}` }, '📝 Write-up'), h('a', { class: 'btn ghost small', href: `#/admin/w/${id}/print` }, '🖨 Printable sheet'))),
    h('div', { class: 'row spread' }, h('h1', {}, `Winnings · ${ev.title || ev.course}`), h('button', { class: 'ghost small', onclick: () => wrap.classList.toggle('present') }, 'Big screen')),
    h('div', { class: 'muted' }, `${fmtDate(ev.event_date)} · ${scores.length} scores in`),
    resultsHidden(ev) ? hiddenBanner() : null,
    h('div', { class: 'row', style: 'margin-top:10px' }, h('span', {}, 'Players paying in (£3 each):'), playersBox),
    h('h2', {}, '🎲 Skins'), skinsBox,
    h('h2', {}, 'Team game'), h('div', { class: 'row' }, teamSel, h('span', { class: 'muted' }, `scored by ${standings.game.name}`)),
    h('div', { class: 'row', style: 'margin-top:6px' }, h('span', {}, 'Prize for each winning player £'), teamPerBox, h('span', { class: 'muted' }, 'shared between the teams if they tie')), teamInfo,
    h('h2', {}, 'Individual prizes'), prizeBox,
    h('h2', {}, 'Winnings'), staleBox, tableBox,
    h('div', { style: 'margin-top:12px' }, h('button', { onclick: save }, 'Save winnings')),
    h('p', { class: 'muted' }, 'Saving puts each player\'s total on the Results page and in their season earnings. You can come back and change it at any time.'));
  show(wrap);
  render();
}

async function adminPlayers() {
  const plist = await players(true);
  const name = h('input', { placeholder: 'Name as used on scores, e.g. Smith,J' });
  const hc = h('input', { type: 'number', step: '0.1', value: '28.0', style: 'width:6em' });
  async function add() {
    if (!name.value.trim()) return;
    try { await q(db.from('players').insert({ name: name.value.trim(), handicap: Number(hc.value) })); toast('Player added'); route(); } catch (e) { fail(e); }
  }
  // Nicknames are only for the write-ups. The column comes from nicknames.sql.
  const nicksOn = plist.some((p) => 'nickname' in p);
  async function saveNick(p, el) {
    const nickname = el.value.trim() || null;
    try {
      const done = await q(db.from('players').update({ nickname }).eq('id', p.id).select('id'));
      if (!done.length) throw new Error('Not saved. Log in as the organiser and try again.');
      p.nickname = nickname;
      const twin = nickname && plist.find((x) => x !== p && x.nickname?.toLowerCase() === nickname.toLowerCase());
      toast(twin ? `Saved, but ${twin.name} has the same nickname` : nickname ? `${p.name} is now "${nickname}" in write-ups` : `${p.name}'s nickname removed`);
    } catch (e) { fail(e); }
  }
  show(h('a', { href: '#/admin' }, '← Organiser'), h('h1', {}, 'Players'),
    h('div', { class: 'card row' }, name, hc, h('button', { onclick: add }, 'Add player')),
    nicksOn ? h('p', { class: 'muted' }, 'Add a nickname to use it in the write-ups. Scores, results and handicaps always use the official name.')
      : h('p', { class: 'flag' }, 'To add nicknames for the write-ups, run nicknames.sql once in Supabase > SQL Editor.'),
    h('table', {}, h('tbody', {}, plist.map((p) => {
      const inp = h('input', { type: 'number', step: '0.1', value: p.handicap, style: 'width:6em' });
      const act = h('input', { type: 'checkbox', checked: p.active });
      const save = async () => { try { await q(db.from('players').update({ handicap: Number(inp.value), active: act.checked }).eq('id', p.id)); toast(`${p.name} saved`); } catch (e) { fail(e); } };
      inp.addEventListener('change', save); act.addEventListener('change', save);
      const nick = nicksOn ? h('input', { class: 'nick', placeholder: 'Nickname', 'aria-label': `Nickname for ${p.name}`, value: p.nickname }) : null;
      nick?.addEventListener('change', () => saveNick(p, nick));
      return h('tr', {}, h('td', {}, p.name, nick), h('td', {}, inp), h('td', {}, h('label', { style: 'margin:0' }, act, ' active')));
    }))));
}

// ---------- post-event write-up ----------
// Drafts the weekly report from the results in the usual order: intro, team game, individual,
// skins, handicap changes. The organiser types the chatty bits (saved per event and shared
// between their devices), then copies the text into WhatsApp or an email and adds the colour.
async function writeUpPage(id) {
  const [ev] = await q(db.from('events').select('*').eq('id', id));
  if (!ev) return show(h('p', {}, 'Event not found.'));
  const [plist, bks, scores, results, cards] = await Promise.all([
    players(true), q(db.from('bookings').select('*').eq('event_id', id)), q(db.from('scores').select('*').eq('event_id', id)),
    q(db.from('results').select('*').eq('event_id', id)), courseCards().catch(() => ({})),
  ]);
  const P = byId(plist); const R = Object.fromEntries(results.map((r) => [r.player_id, r]));
  const name = (pid) => P[pid]?.name || '?';
  const slotOf = Object.fromEntries(bks.map((b) => [b.player_id, b.slot]));
  const w = ev.winnings || {};
  const field = scores.length || bks.length;

  // Team game: the organiser's pick, else whoever is top.
  const standings = teamStandings(ev, bks, scores, cards);
  const winSlots = teamWinners(ev, standings, results, slotOf);
  const teams = standings.list.map((t) => ({ names: t.scores.map((x) => name(x.player_id)), total: t.total, won: winSlots.includes(t.slot) }));

  // Individual places paid, from the paysheet (or the organiser's own prize amounts).
  const teamSize = !winSlots.length ? null : Math.max(...winSlots.map((slot) => scores.filter((x) => slotOf[x.player_id] === slot).length));
  const sheetRow = paysheet(w.players ?? Math.max(scores.length, bks.length), teamSize);
  const places = (w.custom ? (w.prizes || []).filter((x) => Number(x)).length : sheetRow?.prizes.length) || 4;

  // Skins, with each winning score turned into birdie, par and so on from the course card.
  const course = cards[ev.course] || {};
  const S = Object.fromEntries(scores.map((x) => [x.player_id, x]));
  // The draw uses the week's skins shot allowance, as on the winnings page.
  const hcOf = (pid) => Number(R[pid]?.prev_hcap ?? P[pid]?.handicap ?? 0);
  const sk = skinsScores(ev, scores, hcOf, cards);
  const SK = Object.fromEntries(sk.scores.map((x) => [x.player_id, x]));
  const skins = w.order?.length ? playSkins(w.order, sk.scores, w.players ?? scores.length, w.manual || {}) : { draws: [], carry: 0 };
  const scoreFor = (pid, hole) => {
    const pts = Number(S[pid]?.holes?.[hole - 1]);
    if (!pts) return null;
    return holeScore(pts, { par: Number(course.par?.[hole - 1]), si: Number(course.si?.[hole - 1]), hcap: hcOf(pid), shown: sk.allowance === 'gross' && !sk.missing ? null : Number(SK[pid]?.holes?.[hole - 1]) || pts });
  };

  // Divisions days: each half of the field gets its own places, booby and nearest the pins.
  let divisions = null;
  if (DIVISION_DATES.includes(ev.event_date)) {
    const { divs } = splitDivisions(bks, scores, P, R);
    divisions = divs.map((ids, i) => {
      const { ranked, prize, pins } = divisionPrizes(ids, S, P, (ev.ntp || {})[i + 1] || {}, par3Holes(cards, ev.course), hcOf);
      return { title: `Division ${i + 1}`, scores: ranked.map((pid) => ({ name: name(pid), total: S[pid].total })),
        booby: ranked.filter((pid) => (prize[pid] || []).some((x) => /booby/i.test(x))).map(name),
        pins: Object.entries(pins).filter(([, x]) => x.winner).map(([hole, x]) => ({ hole: Number(hole), name: name(x.winner) })) };
    });
  }

  const changes = results.map((r) => ({ name: name(r.player_id), prev: r.prev_hcap == null ? null : Number(r.prev_hcap), next: r.new_hcap == null ? null : Number(r.new_hcap) }));

  // The organiser's own words, by box, plus `draft` when they've changed the draft by hand.
  // Kept on this device straight away, then in the writeups table, which only the organiser can
  // read, so they can carry on from another device. `base` is that shared copy as last seen here.
  const key = `sst_writeup_${id}`; const baseKey = `sst_writeup_base_${id}`;
  let saved = JSON.parse(localStorage.getItem(key) || '{}');
  let base = JSON.parse(localStorage.getItem(baseKey) || '{}');
  // This device's words for boxes another device changed too, kept until the organiser picks.
  const clashKey = `sst_writeup_clash_${id}`;
  const clashes = JSON.parse(localStorage.getItem(clashKey) || '{}');
  const keepHere = () => { for (const [k, v] of [[key, saved], [baseKey, base], [clashKey, clashes]]) localStorage.setItem(k, JSON.stringify(v)); };
  const status = h('p', { class: 'muted', role: 'status' });
  const clashBox = h('div', {});
  let saveTimer, syncing = false, again = false;
  function changed(k, v) {
    saved[k] = v; keepHere();
    status.textContent = 'Saving…';
    clearTimeout(saveTimer); saveTimer = setTimeout(sync, 700);
  }
  async function sync() {
    clearTimeout(saveTimer);
    if (syncing) { again = true; return; }
    syncing = true;
    try {
      const [row] = await q(db.from('writeups').select('words').eq('event_id', id));
      const merged = mergeWords(saved, base, row?.words || null);
      saved = merged.words; Object.assign(clashes, merged.clashes);
      if (row) base = row.words;
      keepHere(); showWords(); showClashes();
      const sent = { ...saved };
      if (Object.keys(sent).some((k) => sent[k] !== row?.words[k])) {
        await q(db.from('writeups').upsert({ event_id: id, words: sent }, { onConflict: 'event_id' }));
        base = sent; keepHere();
      }
      status.className = 'muted'; status.textContent = '✓ Saved. You can carry on from any device where you\'re logged in as the organiser.';
    } catch (e) {
      console.error(e);
      status.className = 'flag';
      status.textContent = /writeups/.test(e?.message || '') && !/row-level security/.test(e.message)
        ? 'Saved on this device only. To share it with your other devices, run writeup.sql once in Supabase > SQL Editor (see the README).'
        : 'Saved on this device only for now. It will be shared when you\'re back online and logged in.';
    }
    syncing = false;
    if (again) { again = false; sync(); }
  }
  const field_ = (k, label, hint, rows = 3, value = '') => {
    const el = rows ? h('textarea', { rows, placeholder: hint }) : h('input', { placeholder: hint });
    el.value = saved[k] ?? value;
    el.addEventListener('input', () => { changed(k, el.value); build(); });
    return { k, el, value, label, box: h('label', {}, label, el) };
  };
  const site = `${location.origin}${location.pathname}`;
  // Spot prize winners so far, to start off the other prizes box.
  const spotWords = spotPrizes(ev, scores, P).filter((x) => x.winners.length)
    .map((x) => `${x.label} on the ${ordinal(x.hole)}: ${x.winners.map((pid) => displayName(name(pid))).join(' and ')}`).join('\n');
  const f = [
    field_('headline', 'Headline', 'e.g. Another Glorious Autumn Evening', 0),
    field_('intro', 'Intro: weather, funny moments, this week\'s theme', 'Another glorious autumn evening greeted the Sunshine Tour…', 5),
    field_('teamNotes', 'Team game colour (optional)', 'e.g. who led after 6 holes, lost pink balls…', 3),
    field_('skinsTitle', 'Skins heading', 'Skins', 0, { one: 'One-Shot Skins', gross: 'No-Shot Skins' }[sk.allowance] || 'Skins'),
    field_('otherPrizes', 'Other prizes (optional)', 'e.g. Nearest the pin: Mike W on the 3rd, Johnny A on the 11th…', 3, spotWords),
    field_('outro', 'Looking ahead (optional)', 'e.g. The Road to Wareham is hotting up!…', 3),
    field_('link', 'Website link', site, 0, site),
  ];
  const val = (k) => f.find((x) => x.k === k).el.value;
  // Wording: lively (default) or the plain facts, and which of the lively wordings to use.
  const styleSel = h('select', {}, [['lively', 'Lively'], ['plain', 'Plain facts']].map(([v, t]) => h('option', { value: v }, t)));
  styleSel.value = saved.style || 'lively';
  styleSel.addEventListener('change', () => { changed('style', styleSel.value); build(); });
  // Nicknames: each player's once (default), every time, or not at all. Set on the Players page.
  const nicknames = Object.fromEntries(plist.filter((p) => p.nickname).map((p) => [p.name, p.nickname]));
  const nickSel = h('select', { 'aria-label': 'Nicknames' }, [['few', 'A few'], ['all', 'Every time'], ['none', 'None']].map(([v, t]) => h('option', { value: v }, t)));
  nickSel.value = saved.nicknames || 'few';
  nickSel.addEventListener('change', () => { changed('nicknames', nickSel.value); build(); });
  const reword = h('button', { class: 'ghost small', onclick: () => {
    if (saved.draft && !confirm('Replace the changes you made in the draft with new wording?')) return;
    if (saved.draft) changed('draft', '');
    changed('seed', String((Number(saved.seed) || 0) + 1)); build();
  } }, '🎲 Different wording');
  const out = h('textarea', { rows: 24, style: 'width:100%;font-family:inherit' });
  const handNote = h('p', { class: 'flag' }, 'You\'ve changed this draft by hand, so it stays as you left it. New words in the boxes above and new results won\'t go in unless you press Rebuild, which replaces your changes.');
  out.addEventListener('input', () => { changed('draft', out.value); handNote.hidden = !saved.draft; showReportBox(); });
  // Puts the latest words on the page, leaving alone any box that already matches.
  function showWords() {
    for (const x of f) { const v = saved[x.k] ?? x.value; if (x.el.value !== v) x.el.value = v; }
    styleSel.value = saved.style || 'lively';
    nickSel.value = saved.nicknames || 'few';
    build();
  }
  // Boxes changed on two devices: the shared words are in the box, this device's are offered here.
  function showClashes() {
    const settle = (k) => { delete clashes[k]; keepHere(); showClashes(); };
    fill(clashBox, Object.entries(clashes).map(([k, text]) => h('div', { class: 'card' },
      h('p', { class: 'flag' }, `"${f.find((x) => x.k === k)?.label || 'Draft'}" was also changed on another device. The other device's words are showing. This device had:`),
      h('p', { style: 'white-space:pre-wrap' }, text),
      h('div', { class: 'row' },
        h('button', { class: 'small', onclick: () => { changed(k, text); showWords(); settle(k); } }, 'Use these words instead'),
        h('button', { class: 'ghost small', onclick: () => settle(k) }, 'Leave it')))));
  }
  function rebuild() {
    if (saved.draft && !confirm('Replace the changes you made in the draft with a fresh one?')) return;
    if (saved.draft) changed('draft', '');
    build();
  }
  function build() {
    handNote.hidden = !saved.draft;
    if (saved.draft) { if (out.value !== saved.draft) out.value = saved.draft; return showReportBox(); }
    out.value = buildWriteUp({
      style: saved.style || 'lively', seed: `${id}-${saved.seed || 0}`,
      nicknames, nicknameMode: saved.nicknames || 'few',
      headline: val('headline'), intro: val('intro'), teamNotes: val('teamNotes'), otherPrizes: val('otherPrizes'), outro: val('outro'), link: val('link'),
      skinsTitle: val('skinsTitle') || 'Skins',
      field, course: ev.course, title: ev.title,
      team: { game: standings.game, teams }, places, divisions,
      scores: scores.map((x) => ({ name: name(x.player_id), total: x.total })),
      skins: { ...skins, scoreFor, name },
      changes,
    });
    showReportBox();
  }
  async function copy() {
    try { await navigator.clipboard.writeText(out.value); toast('Write-up copied'); }
    catch { out.select(); document.execCommand('copy'); toast('Write-up copied'); }
  }
  async function share() {
    if (navigator.share) { try { await navigator.share({ text: out.value }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    copy();
  }
  // Showing the write-up to players: they get a copy of the draft as it is when the button is pressed.
  const reportBox = h('div', { class: 'card' });
  async function setReport(text) {
    try {
      const [now] = await q(db.from('events').select('*').eq('id', id));
      if (text && (now.status !== 'final' || resultsHidden(now))) { Object.assign(ev, now); showReportBox(); return toast('Finalise the event and reveal the results first'); }
      const sendout = { ...(now.sendout || {}) };
      if (text) sendout.report = text; else delete sendout.report;
      const done = await q(db.from('events').update({ sendout }).eq('id', id).select('id'));
      if (!done.length) throw new Error('Not saved. Log in as the organiser and try again.');
      Object.assign(ev, now, { sendout });
      showReportBox(); toast(text ? 'Players now see this report first' : 'Report taken down');
    } catch (e) { fail(e); }
  }
  function showReport() {
    const text = out.value.trim();
    if (!text) return toast('The draft is empty');
    if (/\[[^\]]+\]/.test(text) && !confirm('There are still words in [square brackets] to fill in. Show it to players anyway?')) return;
    setReport(text);
  }
  function showReportBox() {
    const live = ev.sendout?.report; const ready = ev.status === 'final' && !resultsHidden(ev);
    const same = live === out.value.trim();
    fill(reportBox, h('h2', { style: 'margin-top:0' }, '📣 Report for players'),
      h('p', {}, !ready ? 'Once the event is final and its results are showing, you can put this write-up on the event page for players.'
        : !live ? 'Players can\'t see this write-up yet. Press the button and it\'s the first thing they see when they open the event.'
          : same ? '✓ Players see this write-up first when they open the event.'
            : 'Players see the report you showed them earlier. The draft above is different: press Update to show them this one.'),
      h('div', { class: 'row' },
        ready && !same ? h('button', { onclick: showReport }, live ? 'Update players\' report' : 'Show to players') : null,
        ready && live ? h('a', { class: 'btn ghost', href: `#/e/${id}` }, 'See it as a player') : null,
        live ? h('button', { class: 'ghost', onclick: () => { if (confirm('Take the report off the event page?')) setReport(''); } }, 'Take it down') : null));
  }
  const warnings = [
    ev.status !== 'final' ? 'Handicap changes appear once you press "Finalise and update handicaps" on the event page.' : null,
    !w.order?.length ? 'No skins drawn yet: draw them on the Winnings and skins page.' : null,
    w.order?.length && !(course.par && course.si) ? `No par and stroke index for ${ev.course}, so skins say "4-pointer" rather than birdie or par.` : null,
    standings.missing ? `The team game needs the ${standings.missing} for each hole at ${ev.course}.` : null,
  ].filter(Boolean);
  show(
    h('div', { class: 'row spread' }, h('a', { href: `#/admin/e/${id}` }, '← Back to the event'), h('a', { class: 'btn ghost small', href: `#/admin/w/${id}` }, '💷 Winnings and skins')),
    h('h1', {}, `Write-up · ${ev.title || ev.course}`),
    h('div', { class: 'muted' }, `${fmtDate(ev.event_date)} · ${scores.length} scores`),
    warnings.map((x) => h('p', { class: 'flag' }, x)),
    h('p', { class: 'muted' }, 'The results, skins and handicap changes are filled in for you. Add your own words below; the draft updates as you type. Anything in [square brackets] is still to fill in. You can also edit the draft directly before copying.'),
    status, clashBox,
    h('div', { class: 'card writeup-form' }, f.map((x) => x.box)),
    h('div', { class: 'row spread' }, h('h2', {}, 'Draft'), h('div', { class: 'row' }, h('span', {}, 'Style:'), styleSel, reword)),
    h('div', { class: 'row', style: 'margin-bottom:10px' }, h('span', {}, 'Nicknames:'), nickSel, h('a', { href: '#/admin/players' }, 'Add or change nicknames')),
    handNote, out,
    h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { onclick: copy }, '📋 Copy'), h('button', { class: 'ghost', onclick: share }, 'Share'),
      h('button', { class: 'ghost', onclick: rebuild }, '↻ Rebuild from results')),
    reportBox);
  build();
  // Fetch the latest on opening, on coming back to the page and on reconnecting; save on leaving it.
  const resync = () => {
    if (out.isConnected) return sync();
    document.removeEventListener('visibilitychange', resync); window.removeEventListener('online', resync);
  };
  document.addEventListener('visibilitychange', resync); window.addEventListener('online', resync);
  await sync();
}

// ---------- Hall of Fame and club history (moved from the old Google Site) ----------
const ext = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
const moneyListLink = () => h('p', {}, '💷 ', h('a', { href: '#/money' }, 'Leading money winners'),
  MONEY_LIST_URL ? [' · ', ext(MONEY_LIST_URL, '2027 earnings spreadsheet')] : null);
function writeUp(text) {
  return text.split(/\n\s*\n/).map((para) => h('p', {}, para.split('\n').flatMap((line, i) => [
    i ? h('br') : null,
    ...line.split(/(https?:\/\/\S+)/).map((bit, j) => (j % 2 ? ext(bit, bit) : bit)),
  ])));
}
function clubPage(tab = 'honours', item) {
  const tabs = [['honours', 'Honours'], ['ryder', 'Ryder Cup'], ['tour', 'Summer Tour'], ['gallery', 'Gallery'], ['sheets', 'Old sheets']];
  const nav = h('div', { class: 'tabs wrap' }, tabs.map(([k, t]) => h('a', { href: `#/club/${k}`, class: k === tab ? 'on' : '' }, t)));
  const honourTable = (title, rows, venue) => h('div', { class: 'card' }, h('h2', {}, title),
    h('table', {}, h('tbody', {}, rows.map(([y, who, where]) => h('tr', {}, h('td', { class: 'num', style: 'width:4em' }, y), h('td', {}, who), venue ? h('td', { class: 'muted' }, where) : null)))));
  let body;
  if (tab === 'ryder' && item) {
    const r = RYDER_CUP.find((x) => x.id === item);
    if (!r) { location.hash = '#/club/ryder'; return; }
    body = [h('p', {}, h('a', { href: '#/club/ryder' }, '← All Ryder Cup events')), h('h2', {}, `SST Ryder Cup ${r.title}`),
      r.sheet ? h('p', {}, ext(sheet(r.sheet), 'Open the scoring spreadsheet')) : null,
      h('div', { class: 'card writeup' }, writeUp(r.text)),
      r.photos.map((src) => h('a', { href: photoLink(src) }, h('img', { src, class: 'photo', loading: 'lazy', alt: `${r.title} photo` })))];
  } else if (tab === 'ryder') {
    body = [h('div', { class: 'card ryder-score' }, RYDER_SCORE.map(([team, dot, score]) => h('div', {}, `${team} ${dot} ${score}`))),
      h('p', {}, ext(sheet(RYDER_STATS_SHEET), 'All Time SST Ryder Cup Statistics (spreadsheet)')),
      h('div', { class: 'holegrid' }, RYDER_CUP.map((r) => h('a', { href: `#/club/ryder/${r.id}`, class: 'card tile' },
        h('img', { src: r.photos[0], loading: 'lazy', alt: '' }), h('strong', {}, r.title))))];
  } else if (tab === 'tour' && item) {
    const t = SUMMER_TOURS.find((x) => x.id === item);
    if (!t) { location.hash = '#/club/tour'; return; }
    body = [h('p', {}, h('a', { href: '#/club/tour' }, '← All Summer Tours')), h('h2', {}, t.title),
      h('p', {}, ext(sheet(t.sheet), 'Open the scoresheet')), t.text ? h('div', { class: 'card writeup' }, writeUp(t.text)) : null];
  } else if (tab === 'tour') {
    body = [h('table', {}, h('tbody', {}, SUMMER_TOURS.map((t) => h('tr', {}, h('td', {}, t.text ? h('a', { href: `#/club/tour/${t.id}` }, t.title) : t.title),
      h('td', {}, ext(sheet(t.sheet), 'Scoresheet')), h('td', {}, t.text ? h('a', { href: `#/club/tour/${t.id}` }, 'Write-up') : ''))))),
      honourTable('Summer Tour winners', HONOURS.summer, true)];
  } else if (tab === 'gallery') {
    body = [h('p', { class: 'muted' }, 'Photo albums from the end-of-season dinners. They open in Google Photos.'),
      h('div', { class: 'holegrid' }, GALLERY.map(([t, href]) => h('a', { href, target: '_blank', rel: 'noopener', class: 'card tile' }, h('span', { class: 'big' }, '📸'), h('strong', {}, t))))];
  } else if (tab === 'sheets') {
    body = [h('p', { class: 'muted' }, 'The traditional handicap and earnings spreadsheets, season by season. They open in Google Drive.'),
      h('table', {}, h('tbody', {}, SPREADSHEETS.map(([y, id, hasNotes]) => h('tr', {}, h('td', {}, String(y)), h('td', {}, ext(hasNotes ? sheet(id) : drive(id), 'Open')))))) ];
  } else {
    // The all-time list needs every round, so it drops in once they have loaded.
    const allTime = h('div');
    allRounds().then((rounds) => fill(allTime, allTimeMoney(rounds))).catch(console.error);
    body = [h('div', { class: 'card' }, h('h2', {}, 'Season reports'), REPORTS.map((r) => h('p', {}, ext(drive(r.file), r.title)))),
      moneyListLink(),
      allTime,
      honourTable('Leading money winners', HONOURS.money),
      honourTable("Road to 'Bramshaw' champions", HONOURS.bramshaw)];
  }
  show(h('h1', {}, 'Hall of Fame'), nav, body);
}

// ---------- season calendar ----------
// Dates live in the calendar table (calendar.sql); the organiser edits them at #/admin/calendar.
// Until that table is set up, the dates in calendar.js are shown instead.
async function calendarRows() {
  try {
    const rows = await q(db.from('calendar').select('*').order('cal_date'));
    if (rows.length) return { rows, live: true };
  } catch (e) { console.error(e); }
  const rows = Object.values(CALENDAR).flat().map(([cal_date, venue, note]) => ({ cal_date, venue, note }));
  return { rows, live: false };
}
const venueName = (v) => (!v || v === 'WWGC' ? 'West Wilts' : v);

async function calendarPage(yearArg) {
  const [{ rows: all }, admin] = await Promise.all([calendarRows(), isAdmin().catch(() => false)]);
  const years = [...new Set(all.map((r) => seasonOf(r.cal_date)))].sort((a, b) => b - a);
  const year = years.includes(Number(yearArg)) ? Number(yearArg) : years.includes(seasonOf(today())) ? seasonOf(today()) : years[0];
  const rows = all.filter((r) => seasonOf(r.cal_date) === year);
  // Link a date to its event page once the organiser has created it.
  let byDate = {};
  if (rows.length) {
    try {
      const evs = await q(db.from('events').select('id,event_date,status').gte('event_date', rows[0].cal_date).lte('event_date', rows[rows.length - 1].cal_date));
      byDate = Object.fromEntries(evs.map((e) => [e.event_date, e]));
    } catch (e) { console.error(e); }
  }
  const now = today();
  const next = rows.find((r) => r.cal_date >= now)?.cal_date;
  const months = [];
  for (const r of rows) {
    const m = new Date(r.cal_date + 'T12:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    if (!months.length || months[months.length - 1].m !== m) months.push({ m, rows: [] });
    months[months.length - 1].rows.push(r);
  }
  const line = ({ cal_date: d, venue, note }) => {
    const x = new Date(d + 'T12:00:00');
    const ev = byDate[d];
    const special = (venue && venue !== 'WWGC') || note;
    const cls = ['cal-row', d < now ? 'past' : '', d === next ? 'next' : '', special ? 'special' : ''].filter(Boolean).join(' ');
    const body = [
      h('div', { class: 'cal-date' }, h('span', { class: 'cal-day' }, x.toLocaleDateString('en-GB', { weekday: 'short' })), h('strong', {}, x.getDate())),
      h('div', { class: 'cal-what' },
        h('div', {}, h('strong', {}, venueName(venue)), d === next ? h('span', { class: 'new' }, 'Next') : null),
        note ? h('div', { class: 'muted' }, note) : null),
      ev ? h('span', { class: 'pill ' + (ev.status === 'open' ? 'open' : '') }, ev.status === 'open' ? 'Sign up' : ev.status === 'final' ? 'Results' : 'Details') : null,
    ];
    return ev ? h('a', { href: `#/e/${ev.id}`, class: cls }, body) : h('div', { class: cls }, body);
  };
  show(
    h('div', { class: 'row spread' }, h('h1', {}, year ? `${year} season calendar` : 'Calendar'), admin ? h('a', { class: 'btn ghost small', href: '#/admin/calendar' }, 'Edit calendar') : null),
    years.length > 1 ? h('div', { class: 'tabs' }, years.map((y) => h('a', { href: `#/calendar/${y}`, class: y === year ? 'on' : '' }, seasonLabel(y)))) : null,
    h('p', { class: 'muted' }, 'Thursdays at West Wilts unless shown otherwise. Away days and special events are highlighted. More dates will be added through the season.'),
    rows.length ? months.map(({ m, rows: rs }) => [h('h2', {}, m), h('div', { class: 'card cal' }, rs.map(line))]) : h('p', {}, 'No dates yet.'),
  );
}

async function adminCalendar() {
  const { rows, live } = await calendarRows();
  if (!live) {
    return show(h('h1', {}, 'Edit calendar'),
      h('p', {}, 'The calendar isn\'t set up in the database yet. In Supabase, open SQL Editor, paste in calendar.sql and press Run. Then come back to this page.'),
      h('a', { class: 'btn ghost', href: '#/admin' }, 'Back'));
  }
  const save = async (id, date, venue, note) => {
    if (!date.value) return toast('Pick a date');
    try {
      const row = { cal_date: date.value, venue: venue.value.trim() || 'WWGC', note: note.value.trim() || null };
      if (id) await q(db.from('calendar').update(row).eq('id', id)); else await q(db.from('calendar').insert(row));
      toast(id ? 'Date saved' : 'Date added'); route();
    } catch (e) { fail(e); }
  };
  const editor = (r) => {
    const date = h('input', { type: 'date', value: r?.cal_date || '' });
    const venue = h('input', { value: r?.venue || 'WWGC', placeholder: 'WWGC', size: 14 });
    const note = h('input', { value: r?.note || '', placeholder: 'e.g. Away day', size: 24 });
    return h('div', { class: 'row cal-edit' }, date, venue, note,
      h('button', { class: 'small', onclick: () => save(r?.id, date, venue, note) }, r ? 'Save' : 'Add date'),
      r ? h('button', { class: 'danger small', onclick: async () => {
        try { await q(db.from('calendar').delete().eq('id', r.id)); toast('Date removed'); route(); } catch (e) { fail(e); }
      } }, 'Remove') : null);
  };
  const now = today();
  const upcoming = rows.filter((r) => r.cal_date >= now);
  const past = rows.filter((r) => r.cal_date < now);
  show(
    h('div', { class: 'row spread' }, h('h1', {}, 'Edit calendar'), h('div', { class: 'row' },
      h('a', { class: 'btn ghost small', href: '#/calendar' }, 'View calendar'), h('a', { class: 'btn ghost small', href: '#/admin' }, 'Organiser'))),
    h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Add a date'),
      h('p', { class: 'muted', style: 'margin-top:0' }, 'Date, venue (leave as WWGC for home) and an optional note such as "Away day" or "Ryder Cup Doubles". Put "provisional" in the note if it isn\'t confirmed.'),
      editor(null)),
    h('h2', {}, 'Coming up'), h('div', { class: 'card' }, upcoming.length ? upcoming.map(editor) : h('p', { class: 'muted' }, 'No dates to come.')),
    past.length ? [h('h2', {}, 'Already played'), h('div', { class: 'card' }, past.map(editor))] : null,
  );
}

// ---------- router ----------
async function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  try {
    if (parts[0] === 'e' && parts[1]) await eventPage(Number(parts[1]), parts[2] || null, parts[3] ? Number(parts[3]) : null);
    else if (parts[0] === 'partners') await partnersPage();
    else if (parts[0] === 'guide') await guidePage();
    else if (parts[0] === 'photo' && parts[1]) photoPage(decodeURIComponent(parts[1]));
    else if (parts[0] === 'handicaps' && parts[1] === 'review') handicapReviewPage();
    else if (parts[0] === 'handicaps') await handicapsPage();
    else if (parts[0] === 'stats') await statsPage(parts[1] ? decodeURIComponent(parts[1]) : null);
    else if (parts[0] === 'money') await moneyPage(parts[1]);
    else if (parts[0] === 'appearances') await appearancesPage();
    else if (parts[0] === 'history') await historyPage(parts[1]);
    else if (parts[0] === 'holes') await holesPage(parts[1] || 'best');
    else if (parts[0] === 'club') clubPage(parts[1], parts[2]);
    else if (parts[0] === 'admin') await adminPage(parts[1], parts[2], parts[3]);
    else if (parts[0] === 'events') await homePage();
    else if (parts[0] === 'score') await enterScorePage();
    else if (parts[0] === 'voice') voicePage(parts[1] === 'off');
    else if (parts[0] === 'calendar') await calendarPage(parts[1]);
    else welcomePage();
  } catch (e) {
    fail(e);
    const msg = e?.message || String(e);
    const hint = /does not exist|schema cache|Could not find the table/i.test(msg)
      ? 'The database tables are not set up yet. Run schema.sql in the Supabase SQL Editor.'
      : /Invalid API key|JWT|apikey/i.test(msg) ? 'The Supabase key in config.js looks wrong.'
      : 'Check your connection and try again.';
    show(h('p', {}, 'Something went wrong loading this page. ' + hint), h('p', { class: 'muted' }, 'Details: ' + msg));
  }
}
window.addEventListener('hashchange', route);
route();
