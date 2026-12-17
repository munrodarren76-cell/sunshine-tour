// Weekly team games. A team is a tee-time group, and every score is Stableford
// points per hole, so the "best" scores on a hole are the most points.
//
// To add a new game, add one entry to TEAM_GAMES:
//   id    – short code saved on the event (never change it once used)
//   name  – what the organiser and players see
//   rules – one or two plain sentences shown on the results page
//   hole  – takes the team's points on one hole (one number per player)
//           and returns the team's score for that hole
// The team's total is the hole scores added up.

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const product = (xs) => xs.reduce((a, b) => a * b, 1);
const best = (xs, n) => [...xs].sort((a, b) => b - a).slice(0, n);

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
];

export const DEFAULT_GAME = 'total';

export function teamGame(id) {
  return TEAM_GAMES.find((g) => g.id === id) || TEAM_GAMES.find((g) => g.id === DEFAULT_GAME);
}

// cards: one array of 18 hole points per player in the team.
// Returns the team's score on each hole and the total.
export function teamScore(game, cards) {
  if (!cards.length) return { holes: Array(18).fill(0), total: 0 };
  const holes = Array.from({ length: 18 }, (_, i) => game.hole(cards.map((c) => Number(c[i]) || 0)));
  return { holes, total: sum(holes) };
}
