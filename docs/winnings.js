// Event winnings: team game, individual prizes and skins.
// Pure sums only, so the rules are easy to check and change in one place.

// The paysheet (Sunshine Tour Paysheet.xlsx): how the £3 a head is shared out, by the number
// of players and the size of the winning team (4-ball, 3-ball or 2-ball). Each list is
// [team game pot, 1st, 2nd, 3rd, ...]. The skins get £1 a head on top (see skinValues).
// The team pot is shared equally by the winning group, so £12 for a 4-ball is £3 each.
export const PAYSHEET = {
  5: { 3: [6, 3, 1], 2: [4, 4, 2] },
  6: { 3: [6, 4, 2] },
  7: { 4: [8, 4, 2], 3: [6, 5, 3] },
  8: { 4: [8, 5, 3] },
  9: { 3: [9, 6, 3] },
  10: { 4: [12, 5, 3], 3: [9, 6, 4, 1] },
  11: { 4: [12, 5, 3, 2], 3: [9, 7, 4, 2] },
  12: { 4: [12, 6, 4, 2], 3: [9, 7, 5, 3] },
  13: { 4: [12, 7, 5, 2], 3: [9, 8, 6, 3] },
  14: { 4: [12, 8, 5, 3], 3: [9, 9, 6, 4] },
  15: { 4: [12, 9, 6, 3], 3: [9, 10, 7, 4] },
  16: { 4: [12, 9, 7, 4], 3: [9, 10, 8, 5] },
  17: { 4: [12, 10, 7, 5], 3: [9, 11, 8, 6] },
  18: { 4: [12, 10, 7, 5, 2], 3: [9, 10, 8, 6, 3] },
  19: { 4: [12, 10, 8, 5, 3], 3: [9, 11, 8, 6, 4] },
  20: { 4: [12, 10, 8, 6, 4], 3: [9, 11, 9, 7, 4] },
  21: { 4: [12, 11, 9, 6, 4], 3: [9, 11, 9, 7, 6] },
  22: { 4: [12, 11, 9, 7, 5], 3: [9, 12, 10, 8, 5] },
  23: { 4: [12, 12, 10, 7, 5], 3: [9, 12, 10, 7, 5, 3] },
  24: { 4: [12, 12, 10, 7, 5, 2], 3: [9, 12, 10, 8, 6, 3] },
  25: { 4: [12, 12, 10, 8, 5, 3], 3: [9, 13, 11, 8, 6, 3] },
  26: { 4: [12, 13, 10, 8, 6, 3], 3: [9, 13, 11, 9, 6, 4] },
  27: { 4: [12, 13, 11, 8, 6, 4], 3: [9, 14, 12, 9, 6, 4] },
  28: { 4: [12, 14, 11, 9, 6, 4], 3: [9, 15, 12, 9, 7, 4] },
  29: { 4: [12, 15, 12, 9, 6, 4], 3: [9, 15, 12, 10, 7, 5] },
  30: { 4: [12, 15, 12, 9, 7, 5], 3: [9, 15, 12, 10, 8, 5, 1] },
  31: { 4: [12, 15, 12, 10, 8, 5], 3: [9, 15, 12, 10, 8, 5, 3] },
  32: { 4: [12, 15, 12, 10, 7, 5, 3], 3: [9, 15, 13, 10, 8, 6, 3] },
  33: { 4: [12, 15, 13, 10, 8, 5, 3], 3: [9, 16, 13, 10, 8, 6, 4] },
  34: { 4: [12, 16, 13, 10, 8, 6, 3], 3: [9, 16, 13, 11, 9, 6, 4] },
  35: { 4: [12, 16, 13, 11, 8, 6, 4], 3: [9, 17, 13, 11, 9, 7, 4] },
  36: { 4: [12, 17, 13, 11, 9, 6, 4], 3: [9, 17, 14, 12, 9, 7, 4] },
  37: { 4: [12, 17, 14, 11, 9, 7, 4], 3: [9, 17, 15, 12, 10, 7, 4] },
  38: { 4: [12, 17, 15, 12, 9, 7, 4], 3: [9, 18, 15, 12, 10, 7, 5] },
  39: { 4: [12, 17, 15, 12, 10, 7, 5], 3: [9, 18, 15, 13, 10, 8, 5] },
  40: { 4: [12, 18, 15, 12, 10, 8, 5], 3: [9, 18, 15, 13, 11, 9, 5] },
  41: { 4: [12, 18, 15, 13, 11, 8, 5], 3: [9, 18, 16, 13, 11, 9, 6] },
  42: { 4: [12, 18, 15, 13, 11, 9, 6], 3: [9, 18, 16, 14, 12, 9, 6] },
  43: { 4: [12, 18, 16, 14, 11, 9, 6], 3: [9, 18, 16, 14, 12, 9, 6, 2] },
  44: { 4: [12, 18, 16, 14, 12, 9, 5, 2], 3: [9, 19, 16, 14, 12, 9, 6, 3] },
  45: { 4: [12, 18, 16, 14, 12, 9, 6, 3], 3: [9, 19, 17, 14, 12, 9, 7, 3] },
  46: { 4: [12, 19, 16, 14, 12, 9, 7, 3], 3: [9, 19, 17, 15, 12, 9, 7, 4] },
  47: { 4: [12, 19, 17, 14, 12, 9, 7, 4], 3: [9, 20, 18, 15, 12, 9, 7, 4] },
  48: { 4: [12, 20, 17, 15, 12, 9, 7, 4], 3: [9, 20, 18, 15, 13, 10, 7, 4] },
  49: { 4: [12, 20, 18, 15, 13, 9, 7, 4], 3: [9, 20, 18, 16, 13, 10, 8, 4] },
  50: { 4: [12, 20, 18, 15, 13, 11, 7, 4], 3: [9, 21, 18, 16, 13, 10, 8, 5] },
  51: { 4: [12, 21, 18, 15, 13, 10, 8, 5], 3: [9, 21, 19, 16, 13, 11, 8, 5] },
  52: { 4: [12, 21, 18, 16, 14, 10, 8, 5], 3: [9, 21, 19, 16, 14, 11, 9, 5] },
};

// With no paysheet row (fewer than 5 or more than 52 players) the team game pays this much
// a player and the organiser types in the prize amounts.
export const TEAM_PRIZE = 3;

// The paysheet row for this many players and this size of winning team: { team, prizes, size }.
// If the sheet has no row for that team size, the nearest size it has is used.
export function paysheet(players, teamSize) {
  const row = PAYSHEET[players];
  if (!row) return null;
  const sizes = Object.keys(row).map(Number);
  const size = sizes.includes(teamSize) ? teamSize : sizes.sort((a, b) => Math.abs(a - (teamSize || 4)) - Math.abs(b - (teamSize || 4)) || b - a)[0];
  const [team, ...prizes] = row[size];
  return { team, prizes, size };
}

const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

// Share money between players to the penny, so the shares always add up to exactly the pot.
// Everyone gets the same whole pennies; any pennies left over go one each to the lowest
// handicaps, so the highest handicaps round down. £2 between three: 67p, 67p and 66p.
// hc(player_id) is the handicap played off. Returns { player_id: amount in pounds }.
export function splitMoney(total, ids, hc = () => 0) {
  const out = {};
  if (!ids.length) return out;
  const p = Math.round((Number(total) || 0) * 100);
  const each = Math.floor(p / ids.length);
  let left = p - each * ids.length;
  const byHc = [...ids].sort((a, b) => (Number(hc(a)) || 0) - (Number(hc(b)) || 0) || a - b);
  for (const id of byHc) { out[id] = (each + (left > 0 ? 1 : 0)) / 100; left--; }
  return out;
}

// Individual prizes by Stableford total. No countback: tied players share the money for
// the places they cover, so two on the top score split 1st and 2nd and the next player is 3rd.
// A share that doesn't divide to the penny is settled by splitMoney (highest handicaps round down).
// scores: [{ player_id, total }]; amounts: [1st, 2nd, ...]; hc(player_id) the handicap played off.
// Returns { player_id: { pos, amount } }.
export function sharePrizes(scores, amounts, hc = () => 0) {
  const sorted = [...scores].sort((a, b) => b.total - a.total);
  const out = {};
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j < sorted.length && sorted[j].total === sorted[i].total) j++;
    const pool = amounts.slice(i, j).reduce((n, x) => n + (Number(x) || 0), 0);
    const tied = j - i > 1;
    const split = splitMoney(pool, sorted.slice(i, j).map((x) => x.player_id), hc);
    for (let k = i; k < j; k++) out[sorted[k].player_id] = { pos: (tied ? '=' : '') + ordinal(i + 1), amount: split[sorted[k].player_id] };
    i = j;
  }
  return out;
}

// The skins pot is £1 a player, in whole pounds spread over the 18 holes, with the bigger
// amounts on the first holes drawn. 24 players: £2 on the first 6 drawn, £1 on the other 12.
// 40 players: £3 on the first 4, £2 on the other 14. Returns the value of each draw in order.
export function skinValues(players) {
  const n = Math.max(0, Math.floor(players || 0));
  const base = Math.floor(n / 18), extra = n % 18;
  return Array.from({ length: 18 }, (_, i) => base + (i < extra ? 1 : 0));
}

// Play the skins draw. order: holes in the order they were called (1-18).
// scores: [{ player_id, holes: [18 Stableford points] }].
// manual: { hole: player_id } to set a hole's winner by hand, or 0 for no winner.
// A hole is won by a unique highest score; otherwise its money rolls on to the next hole drawn.
// Draws after the 18th add no new money: they only carry on until the rolled-on pot is won.
export function playSkins(order, scores, players, manual = {}) {
  const values = skinValues(players);
  const draws = [];
  const won = {};
  let carry = 0;
  order.forEach((hole, i) => {
    const value = values[i] || 0;
    const pot = carry + value;
    const pts = scores.map((s) => ({ id: s.player_id, p: Number(s.holes?.[hole - 1]) || 0 }));
    const best = pts.length ? Math.max(...pts.map((x) => x.p)) : 0;
    const leaders = pts.filter((x) => x.p === best).map((x) => x.id);
    const set = manual[hole];
    const winner = set != null && set !== '' ? (Number(set) || null) : leaders.length === 1 ? leaders[0] : null;
    if (winner) {
      (won[winner] ||= { amount: 0, count: 0, holes: [] });
      won[winner].amount += pot; won[winner].count++; won[winner].holes.push(hole);
      carry = 0;
    } else carry = pot;
    draws.push({ hole, value, pot, best, leaders, winner, manual: set != null && set !== '' });
  });
  return { values, draws, won, carry, total: values.reduce((a, b) => a + b, 0) };
}

// If the last of the 18 holes drawn is tied, holes are drawn again (worth nothing more)
// until the money is won. Holes left to draw in the current round of 18:
export function holesLeft(order) {
  const round = order.slice(Math.floor(order.length / 18) * 18);
  return Array.from({ length: 18 }, (_, i) => i + 1).filter((x) => !round.includes(x));
}
// Another hole can be drawn while there are holes still to play for, or money still unwon.
export const canDraw = (order, carry) => order.length < 18 || carry > 0;

// All 18 holes in a random order, for pre-drawing before the event.
export function shuffledHoles() {
  const holes = Array.from({ length: 18 }, (_, i) => i + 1);
  const r = new Uint32Array(18); crypto.getRandomValues(r);
  for (let i = 17; i > 0; i--) { const j = r[i] % (i + 1); [holes[i], holes[j]] = [holes[j], holes[i]]; }
  return holes;
}

// A random hole that hasn't been drawn yet in this round.
export function randomHole(order) {
  const left = holesLeft(order);
  if (!left.length) return null;
  const r = new Uint32Array(1); crypto.getRandomValues(r);
  return left[r[0] % left.length];
}

// Skins shot allowance, chosen each week. Individual scores and the team game are always
// on full handicap; only the skins draw changes.
//   full  – full handicap, the points on the card
//   one   – at most one shot a hole (stops two-shot holes deciding every skin)
//   gross – no shots at all
export const SKINS_ALLOWANCES = [
  { id: 'full', name: 'Full shot allowance', line: 'Skins this week will be full shot allowance.' },
  { id: 'one', name: 'Maximum of one shot a hole', line: 'Skins this week will be a maximum of one shot a hole.' },
  { id: 'gross', name: 'No shots (gross skins)', line: 'No shot skins this week! Let\'s see the birdies rain in.' },
];
export const skinsAllowance = (id) => SKINS_ALLOWANCES.find((a) => a.id === id) || SKINS_ALLOWANCES[0];

// Shots a player gets on a hole of this stroke index, off this handicap (rounded to whole shots).
// A plus handicap gives a shot back on the easiest holes, shown as -1.
export function shotsOnHole(handicap, si) {
  const hc = Math.round(Number(handicap) || 0);
  if (hc >= 0) return Math.floor(hc / 18) + (si <= hc % 18 ? 1 : 0);
  return -(Math.floor(-hc / 18) + (si > 18 - (-hc % 18) ? 1 : 0)) || 0;
}

// A card's Stableford points for the skins, given the week's allowance. Cards hold points at full
// handicap, so the shots that don't count this week are taken back off each hole (a plus handicap
// gets back the shot it gave). A blob stays a blob, since the card can't show how far over it was.
export function skinsHoles(holes, handicap, si, allowance) {
  if (!si || allowance === 'full' || !allowance) return holes;
  return holes.map((p, i) => {
    const pts = Number(p) || 0;
    if (!pts) return pts;
    const shots = shotsOnHole(handicap, si[i]);
    const back = allowance === 'gross' ? shots : Math.max(0, shots - 1);
    return Math.max(0, pts - back);
  });
}
