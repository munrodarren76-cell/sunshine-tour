// Picks the groups for a day so that players go out with people they haven't played with.
//
// history    – [{ date, ids }], every group on record
// from       – first day of the season: meeting someone again this season is what matters most
const pairKey = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);

// How often each pair has played together: this season, and ever.
export function pairHistory(history, from) {
  const season = new Map(), ever = new Map();
  const add = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  for (const { date, ids } of history) {
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      if (ids[i] === ids[j]) continue;
      const k = pairKey(ids[i], ids[j]);
      add(ever, k);
      if (date >= from) add(season, k);
    }
  }
  return { season: (a, b) => season.get(pairKey(a, b)) || 0, ever: (a, b) => ever.get(pairKey(a, b)) || 0 };
}

// How many go in each tee time: fourballs, with threeballs first out when the numbers don't divide by 4.
// order  – tee times, earliest first
// placed – { slot: how many players are staying put in it }
// Returns { slot: size }, or null if there aren't enough tee times.
export function groupSizes(n, order, placed = {}) {
  if (n > order.length * 4) return null;
  const used = new Set(order.filter((s) => placed[s]));
  for (const s of order) { if (used.size * 4 >= n) break; used.add(s); }
  const slots = order.filter((s) => used.has(s));
  const size = Object.fromEntries(slots.map((s) => [s, 4]));
  let spare = slots.length * 4 - n;
  while (spare > 0) {
    // Take from the biggest group that has room to give, earliest first.
    const s = slots.filter((x) => size[x] > (placed[x] || 0)).sort((a, b) => size[b] - size[a])[0];
    size[s]--; spare--;
  }
  return size;
}

// players – ids to place; order – tee times, earliest first; fixed – { slot: [ids staying put] }
// Returns { slot: [ids] }, or null if there aren't enough tee times.
export function pickGroups(players, order, pairs, fixed = {}, { random = Math.random, tries = 40 } = {}) {
  const staying = Object.fromEntries(order.map((s) => [s, fixed[s] || []]));
  const n = players.length + order.reduce((t, s) => t + staying[s].length, 0);
  const size = groupSizes(n, order, Object.fromEntries(order.map((s) => [s, staying[s].length])));
  if (!size) return null;
  const slots = order.filter((s) => size[s] > 0);
  // A repeat this season outweighs everything else, and a third meeting is worse than two second
  // ones. After that, pairs who have never met come first, then those who have met least.
  const memo = new Map();
  const cost = (a, b) => {
    const k = pairKey(a, b);
    if (!memo.has(k)) {
      const s = pairs.season(a, b), e = pairs.ever(a, b);
      memo.set(k, 1000 * s * s + (e ? 5 + Math.min(e, 20) : 0));
    }
    return memo.get(k);
  };
  const withGroup = (p, group, except) => group.reduce((t, x) => (x === except || x === p ? t : t + cost(p, x)), 0);
  let best = null, bestCost = Infinity;
  for (let t = 0; t < tries && bestCost > 0; t++) {
    const pool = [...players];
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const groups = slots.map((s) => { const g = [...staying[s]]; while (g.length < size[s]) g.push(pool.pop()); return g; });
    const held = slots.map((s) => staying[s].length);
    // Keep swapping two players in different groups while it helps.
    for (let better = true; better;) {
      better = false;
      for (let a = 0; a < groups.length; a++) for (let b = a + 1; b < groups.length; b++) {
        for (let i = held[a]; i < groups[a].length; i++) for (let j = held[b]; j < groups[b].length; j++) {
          const x = groups[a][i], y = groups[b][j];
          const now = withGroup(x, groups[a]) + withGroup(y, groups[b]);
          const then = withGroup(y, groups[a], x) + withGroup(x, groups[b], y);
          if (then < now) { groups[a][i] = y; groups[b][j] = x; better = true; }
        }
      }
    }
    const total = groups.reduce((sum, g) => sum + g.reduce((u, p) => u + withGroup(p, g), 0) / 2, 0);
    if (total < bestCost) { bestCost = total; best = groups; }
  }
  return Object.fromEntries(slots.map((s, i) => [s, best[i]]));
}
