// Calling out scores by voice (trial). Turned on for one phone at a time from the #/voice page.
// parseCalls and applyCalls turn what the phone heard into points for holes; listen() runs the microphone.

const WORDS = {
  zero: 0, nought: 0, naught: 0, nil: 0, nothing: 0, oh: 0, o: 0, blob: 0, blobs: 0, blobbed: 0, blog: 0,
  one: 1, won: 1, two: 2, to: 2, too: 2, three: 3, four: 4, for: 4, fore: 4, five: 5,
};
const BIG = { six: 6, seven: 7, eight: 8, ate: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18 };
const HOLE = new Set(['hole', 'holes', 'whole']);
// Words people say around the scores. Anything else that isn't a score is reported back.
const FILLER = new Set('a an and the um er erm uh then with points point pointer pointers pts got i had is was on at my please next score scores number okay ok'.split(' '));

// "two, three, hole 7, blob" -> { calls: [{ n: 2 }, { n: 3 }, { hole: 7 }, { n: 0 }], unclear: [] }
// { n: null } is something that sounded like a number but can't be a score: its hole is left
// blank, so the scores after it still land on the right holes.
export function parseCalls(text) {
  const tokens = String(text).toLowerCase().replace(/['’]/g, '').match(/\d+(?:st|nd|rd|th)\b|\d+|[a-z]+/g) || [];
  const calls = [], unclear = [];
  const bad = (t) => { calls.push({ n: null }); unclear.push(t); };
  // Phones often run called-out numbers together: "two three two" comes back as 232.
  const digits = (t) => { for (const c of t) Number(c) <= 5 ? calls.push({ n: Number(c) }) : bad(c); };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (HOLE.has(t)) {
      if (tokens[i + 1] === 'number') i++;
      const next = tokens[i + 1];
      const word = WORDS[next] || BIG[next];
      if (word) { calls.push({ hole: word }); i++; }
      else if (/^\d+$/.test(next || '')) {
        // "hole 12", or "hole 7 2" run together as "hole 72".
        const len = [2, 1].find((k) => next.length >= k && next[0] !== '0' && Number(next.slice(0, k)) <= 18);
        if (len) { calls.push({ hole: Number(next.slice(0, len)) }); digits(next.slice(len)); } else unclear.push(`hole ${next}`);
        i++;
        if (!len) skipScore();
      } else if (!/^\d+(st|nd|rd|th)$/.test(next || '')) { unclear.push(next ? `hole ${next}` : 'hole'); if (next) i++; skipScore(); }
    } else if (/^\d+(st|nd|rd|th)$/.test(t)) {
      const hole = parseInt(t, 10);
      if (hole >= 1 && hole <= 18) calls.push({ hole }); else unclear.push(t);
    } else if (/^\d+$/.test(t)) digits(t);
    else if (t in WORDS) calls.push({ n: WORDS[t] });
    else if (t in BIG) bad(t);
    else if (!FILLER.has(t)) unclear.push(t);

    // The hole number wasn't heard properly, so the score after it has no home. Drop it.
    function skipScore() {
      while (FILLER.has(tokens[i + 1])) i++;
      const s = tokens[i + 1];
      if (s != null && (s in WORDS || s in BIG || /^\d+$/.test(s))) { unclear.push(s); i++; }
    }
  }
  return { calls, unclear };
}

// Puts the calls on a copy of the card. A score goes on the hole just named, otherwise on the next
// empty hole after `last` (the last hole dealt with, 0 to start), so nothing already on the card
// changes unless its hole is named. next: the hole named with no score yet, if any.
export function applyCalls(holes, calls, last = 0, named = null) {
  const out = [...holes], filled = [], blanks = [];
  let extra = 0;
  const nextEmpty = () => {
    for (let k = 1; k <= 18; k++) { const i = (last + k - 1) % 18; if (out[i] == null && !blanks.includes(i + 1)) return i + 1; }
    return null;
  };
  for (const c of calls) {
    if (c.hole) { named = c.hole; continue; }
    const hole = named ?? nextEmpty();
    const wasNamed = named != null;
    named = null;
    if (!hole) { extra++; continue; }
    last = hole;
    if (c.n == null) { if (!wasNamed || out[hole - 1] == null) blanks.push(hole); continue; }
    out[hole - 1] = c.n;
    if (blanks.includes(hole)) blanks.splice(blanks.indexOf(hole), 1);
    if (!filled.includes(hole)) filled.push(hole);
  }
  return { holes: out, filled, blanks, extra, last, named };
}

// The phone can offer several guesses. Take the first one that reads cleanly as scores.
export function bestGuess(list) {
  return list.find((t) => { const p = parseCalls(t); return p.calls.some((c) => c.n != null) && !p.unclear.length; }) ?? list[0] ?? '';
}

const Recogniser = () => window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = () => !!Recogniser();

// What to tell a player whose phone refused. Safari says service-not-allowed when Apple's speech
// service is the problem, and not-allowed when it is the microphone itself that is blocked. Its
// wording (detail) tells the two service problems apart: "permission check has failed" means Speech
// Recognition is switched off for Safari, and "not available" usually means Dictation is off.
export function refusedAdvice(error, detail = '', nav = navigator) {
  const ua = nav.userAgent || '';
  const apple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
  if (!apple) return ['This phone isn’t letting the app use the microphone.', 'Tap the icon next to the web address, allow the microphone, then try again.'];
  if (nav.standalone) return ['Calling out scores may not work from a home screen icon on an iPhone.', 'Open the trial link in Safari instead.'];
  if (/CriOS|FxiOS|EdgiOS|GSA\//.test(ua)) return ['This browser isn’t letting the app listen.', 'Open the trial link in Safari instead.'];
  if (error === 'service-not-allowed' && /permission/i.test(detail)) return ['Speech Recognition is switched off for Safari on this iPhone.',
    'Go to Settings > Privacy & Security > Speech Recognition and switch Safari on. Then come back to Safari, reload this page and try again.'];
  if (error === 'service-not-allowed') return ['Your iPhone’s speech service isn’t available, which usually means Dictation is switched off.',
    'Go to Settings > General > Keyboard and turn on Enable Dictation, then come back to Safari and try again. Already on? Restart the phone, and if it still refuses, send Darren a screenshot of this.'];
  return ['Your iPhone is blocking the microphone for this page.',
    'Go to Settings > Apps > Safari > Microphone (on older iPhones, Settings > Safari > Microphone) and choose Allow. Then reload this page and try again.'];
}

const QUIET = 3000;      // stop this long after the last word
const NOTHING = 10000;   // give up if nothing has been heard at all
const WRAP_UP = 1500;    // wait this long for the phone's final version after stopping

// One go at listening. onText(text) shows words as they arrive; onDone({ text, error, detail }) comes exactly
// once. detail is the
// phone's own wording of the error. Some iPhones open the microphone and then never answer, so timers always bring it to an end.
// Returns { stop, cancel }.
export function listen({ onText, onDone }) {
  const rec = new (Recogniser())();
  rec.lang = 'en-GB';
  rec.continuous = false;
  rec.interimResults = true;
  rec.maxAlternatives = 3;
  let text = '', error = null, detail = '', over = false, stopping = false, timer;
  const wait = (ms, fn) => { clearTimeout(timer); timer = setTimeout(fn, ms); };
  const finish = (silent) => {
    if (over) return;
    over = true; clearTimeout(timer);
    try { rec.abort(); } catch { /* already stopped */ }
    if (!silent) onDone({ text: text.trim(), error: text.trim() ? null : error || 'no-speech', detail });
  };
  const stop = () => {
    if (over || stopping) return;
    stopping = true;
    try { rec.stop(); } catch { /* already stopped */ }
    wait(WRAP_UP, () => finish());
  };
  rec.onresult = (e) => {
    if (over) return;
    const results = [...e.results];
    const final = results.every((r) => r.isFinal);
    text = final && results.length === 1 ? bestGuess([...results[0]].map((a) => a.transcript)) : results.map((r) => r[0].transcript).join(' ');
    onText(text.trim());
    if (final) wait(stopping ? 300 : WRAP_UP, () => finish()); else if (!stopping) wait(QUIET, stop);
  };
  rec.onerror = (e) => { error = e.error; detail = e.message || ''; if (e.error !== 'no-speech') finish(); };
  rec.onend = () => finish();
  wait(NOTHING, stop);
  try { rec.start(); } catch (e) { error = e.name; setTimeout(() => finish()); }
  return { stop, cancel: () => finish(true) };
}
