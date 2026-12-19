// Event winnings: team game, individual prizes and skins.
// Pure sums only, so the rules are easy to check and change in one place.

// Every player in the winning team game group gets this much.
export const TEAM_PRIZE = 3;

// Individual prize money for a field of this many players: 1st, 2nd, 3rd, ...
// Fill this in from the prize money sheet. Until then the organiser types the amounts in
// on the winnings page, and they are kept with the event.
export function prizeSheet(players) { // eslint-disable-line no-unused-vars
  return null;
}

const pennies = (n) => Math.round(n * 100) / 100;
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

// Individual prizes by Stableford total. No countback: tied players share the money for
// the places they cover, so two on the top score split 1st and 2nd and the next player is 3rd.
// scores: [{ player_id, total }]; amounts: [1st, 2nd, ...]. Returns { player_id: { pos, amount } }.
export function sharePrizes(scores, amounts) {
  const sorted = [...scores].sort((a, b) => b.total - a.total);
  const out = {};
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j < sorted.length && sorted[j].total === sorted[i].total) j++;
    const pool = amounts.slice(i, j).reduce((n, x) => n + (Number(x) || 0), 0);
    const tied = j - i > 1;
    for (let k = i; k < j; k++) out[sorted[k].player_id] = { pos: (tied ? '=' : '') + ordinal(i + 1), amount: pennies(pool / (j - i)) };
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

// A random hole that hasn't been drawn yet in this round.
export function randomHole(order) {
  const left = holesLeft(order);
  if (!left.length) return null;
  const r = new Uint32Array(1); crypto.getRandomValues(r);
  return left[r[0] % left.length];
}
