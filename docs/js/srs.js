// Spaced repetition, a small SM-2 variant.
// A card is one position in your repertoire where it is your move.
const MIN = 60e3;
const DAY = 864e5;

export const NEW_PER_DAY = 12;
// A line starts with your first four moves. The rest opens up once those sit well.
export const FIRST_MOVES = 4;
export const SITS = 2;

export function fresh(san) {
  return { san, due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0, seen: false };
}

// ok = played the right move on the first try
export function grade(card, ok, now = Date.now()) {
  if (ok) {
    card.ivl = card.reps === 0 ? 1 : card.reps === 1 ? 3 : Math.round(card.ivl * card.ease);
    card.reps += 1;
    card.ease = Math.min(3, card.ease + 0.05);
    card.due = now + card.ivl * DAY;
  } else {
    card.lapses += 1;
    card.reps = 0;
    card.ivl = 0;
    card.ease = Math.max(1.3, card.ease - 0.2);
    card.due = now + 10 * MIN;
  }
  card.seen = true;
  card.at = now;
  return card;
}

export function untilText(ms) {
  if (ms <= 0) return 'now';
  const m = Math.round(ms / MIN);
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h`;
  const d = Math.round(h / 24);
  return `${d} day${d > 1 ? 's' : ''}`;
}
