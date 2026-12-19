// Weekly team games. A team is a tee-time group, and every score is Stableford
// points per hole, so the "best" scores on a hole are the most points.
//
// To add a new game, add one entry to TEAM_GAMES:
//   id    – short code saved on the event (never change it once used)
//   name  – what the organiser and players see
//   rules – one or two plain sentences shown on the results page
//   hole  – takes the team's points on one hole (one number per player) and
//           { hole, par, si } for that hole (hole number 1–18, par and stroke
//           index), and returns the team's score for that hole
//   needs – 'par' or 'si' if the game depends on each hole's par or stroke
//           index (from the courses table)
//   players  – 4 if the game is meant for 4-balls. When the day has 4-balls and
//              3-balls, each 3-ball gets an imaginary 4th player (see ghostCard)
// The team's total is the hole scores added up.

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const product = (xs) => xs.reduce((a, b) => a * b, 1);
const best = (xs, n) => [...xs].sort((a, b) => b - a).slice(0, n);
const worst = (xs, n) => [...xs].sort((a, b) => a - b).slice(0, n);
// Add up the best N scores, where N depends on the hole's par: { 5: 1, 4: 2, 3: 3 }.
const bestByPar = (counts) => (pts, { par }) => sum(best(pts, counts[par] ?? counts[4]));
// Add up the best N scores, where N follows a pattern repeating every 3 holes.
const bestByHole = (pattern) => (pts, { hole }) => sum(best(pts, pattern[(hole - 1) % pattern.length]));

export const TEAM_GAMES = [
  {
    id: 'total',
    name: 'Total points',
    rules: 'Every player\'s points on every hole added together.',
    hole: (pts) => sum(pts),
  },
  {
    id: 'multiply3',
    name: '3x Multiplier',
    rules: 'On each hole the best 3 scores in the team are multiplied together and the worst score is ignored. The hole totals are added together.',
    players: 4,
    hole: (pts) => product(best(pts, 3)),
  },
  {
    id: 'multiply4',
    name: '4x Multiplier',
    rules: 'On each hole all 4 scores in the team are multiplied together. The hole totals are added together.',
    players: 4,
    hole: (pts) => product(pts),
  },
  {
    id: '543',
    players: 4,
    name: '543',
    rules: 'Best score counts on the par 5s, best 2 scores added on the par 4s and best 3 scores added on the par 3s. The hole totals are added together.',
    needs: 'par',
    hole: bestByPar({ 5: 1, 4: 2, 3: 3 }),
  },
  {
    id: 'upbeat543',
    players: 4,
    name: 'Upbeat 543',
    rules: 'Best 2 scores added on the par 5s, best 3 on the par 4s and all 4 on the par 3s. The hole totals are added together.',
    needs: 'par',
    hole: bestByPar({ 5: 2, 4: 3, 3: 4 }),
  },
  {
    id: 'chachacha',
    name: 'Cha Cha Cha',
    rules: 'Best score counts on hole 1, best 2 scores added on hole 2 and best 3 added on hole 3. The pattern repeats every 3 holes to the 18th, and the hole totals are added together.',
    players: 4,
    hole: bestByHole([1, 2, 3]),
  },
  {
    id: 'upbeatchachacha',
    name: 'Upbeat Cha Cha Cha',
    rules: 'Best 2 scores added on hole 1, best 3 on hole 2 and all 4 on hole 3. The pattern repeats every 3 holes to the 18th, and the hole totals are added together.',
    players: 4,
    hole: bestByHole([2, 3, 4]),
  },
  {
    id: 'irishrumble',
    name: 'Irish Rumble',
    rules: 'Best score counts on holes 1 to 6, best 2 scores added on holes 7 to 12 and best 3 added on holes 13 to 18. The hole totals are added together.',
    players: 4,
    hole: (pts, { hole }) => sum(best(pts, hole <= 6 ? 1 : hole <= 12 ? 2 : 3)),
  },
  {
    id: 'sumstroke',
    name: 'Sumstroke',
    rules: 'Best 3 scores added on stroke index 1 to 6, best 2 on stroke index 7 to 12 and best score counts on stroke index 13 to 18. The hole totals are added together.',
    players: 4,
    needs: 'si',
    hole: (pts, { si }) => sum(best(pts, si <= 6 ? 3 : si <= 12 ? 2 : 1)),
  },  {
    id: 'best2',
    name: '2 to Count',
    rules: 'The best 2 scores in the team are added together on each hole. The hole totals are added together.',
    players: 4,
    hole: (pts) => sum(best(pts, 2)),
  },  {
    id: 'lessismore',
    name: 'Less is More',
    rules: 'The lowest 2 scores in the team are added together on each hole. The hole totals are added together.',
    players: 4,
    hole: (pts) => sum(worst(pts, 2)),
  },  {
    id: 'dustybin',
    name: 'Dusty Bin',
    rules: 'Cha Cha Cha in reverse: best 3 scores added on hole 1, best 2 on hole 2 and best score counts on hole 3. The pattern repeats every 3 holes, and the hole totals are added together.',
    players: 4,
    hole: bestByHole([3, 2, 1]),
  },
  {
    // Created by Bert, the treasurer, for his 200th appearance (31 Dec 2026).
    id: 'bertsdoublebarrel',
    name: 'Bert\'s Par Double Barrel',
    rules: 'On each hole the best 2 scores in the team are added together, then multiplied by the par of the hole. The hole totals are added together.',
    players: 4,
    needs: 'par',
    hole: (pts, { par }) => sum(best(pts, 2)) * par,
  },
];

// The imaginary 4th player for a 3-ball: on each hole, the middle (median)
// of the 3 players' points.
export function ghostCard(cards) {
  return Array.from({ length: 18 }, (_, i) => [...cards.map((c) => Number(c[i]) || 0)].sort((a, b) => a - b)[1]);
}

export const DEFAULT_GAME = 'total';

export function teamGame(id) {
  return TEAM_GAMES.find((g) => g.id === id) || TEAM_GAMES.find((g) => g.id === DEFAULT_GAME);
}

// cards: one array of 18 hole points per player in the team.
// course: the course's row from the courses table, with 18 pars (par) and
// stroke indexes (si), needed when game.needs is set.
// Returns the team's score on each hole and the total.
export function teamScore(game, cards, course = null) {
  if (!cards.length) return { holes: Array(18).fill(0), total: 0 };
  const holes = Array.from({ length: 18 }, (_, i) => game.hole(cards.map((c) => Number(c[i]) || 0),
    { hole: i + 1, par: course?.par ? Number(course.par[i]) : null, si: course?.si ? Number(course.si[i]) : null }));
  return { holes, total: sum(holes) };
}
