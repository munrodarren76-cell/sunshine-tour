// Sunshine Tour society handicap rules (2021 onwards), checked against all 1,071
// automatic adjustments in the 2026 workbook.

const INCREASE = [ // [lowest points, increase]
  [32, 0], [28, 0.1], [24, 0.2], [20, 0.3], [16, 0.4], [12, 0.5], [-Infinity, 0.6],
];
const CUT_PER_POINT = [ // [lowest handicap, cut per point over 36]
  [24.5, 0.5], [18.5, 0.4], [11.5, 0.3], [4.5, 0.2], [-Infinity, 0.1],
];

const round1 = (x) => Math.round(x * 10) / 10;

export function weeklyChange(points, handicap) {
  const up = INCREASE.find(([min]) => points >= min)[1];
  const factor = CUT_PER_POINT.find(([min]) => handicap >= min)[1];
  const down = Math.max(0, (points - 36) * factor);
  return round1(up - down);
}

export function newHandicap(points, handicap) {
  return round1(handicap + weeklyChange(points, handicap));
}

// Extra rules the organiser confirms. `recent` is the player's totals, newest first,
// including this round.
export function extraRule(recent) {
  const last4 = recent.slice(0, 4);
  if (recent.length && recent[0] >= 40 && last4.filter((p) => p >= 40).length >= 2) {
    return { change: -1.0, reason: '40+ points twice in 4 appearances' };
  }
  if (recent.length >= 4 && last4.every((p) => p < 30)) {
    return { change: 1.0, reason: 'Under 30 points 4 rounds in a row' };
  }
  return null;
}

export function formatHandicap(h) {
  if (h == null) return '';
  const v = round1(Number(h));
  return v < 0 ? '+' + Math.abs(v).toFixed(1) : v.toFixed(1);
}
