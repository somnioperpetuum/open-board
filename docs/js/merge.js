// Joins the progress of two devices. The order does not matter, and doing it twice changes nothing.
const later = (a = {}, b = {}) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = Math.max(out[k] ?? 0, v);
  return out;
};
const pairs = (a = {}, b = {}) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = out[k] ? [Math.max(out[k][0], v[0]), Math.max(out[k][1], v[1])] : v;
  return out;
};
// The card that was practised last wins.
function newer(a, b) {
  if (!a || !b) return a || b;
  if (a.seen !== b.seen) return a.seen ? a : b;
  if ((a.at || 0) !== (b.at || 0)) return (a.at || 0) > (b.at || 0) ? a : b;
  return a.reps >= b.reps ? a : b;
}
const lineKey = (l) => `${l.color} ${l.op || ''} ${l.moves.join(' ')}`;
const alive = (gone, id, at) => (at || 1) > (gone[id] || 0);

export function mergeStates(a, b, today) {
  const gone = later(a.gone, b.gone);

  const lines = [];
  const ids = new Set();
  const keys = new Set();
  for (const l of [...a.lines, ...b.lines]) {
    if (ids.has(l.id) || keys.has(lineKey(l))) continue;
    const at = Math.max(...[...a.lines, ...b.lines].filter((x) => x.id === l.id).map((x) => x.at || 1));
    if (!alive(gone, l.id, at)) continue;
    ids.add(l.id); keys.add(lineKey(l));
    lines.push(l.at === at ? l : { ...l, at });
  }

  const cards = { ...a.cards };
  for (const [k, c] of Object.entries(b.cards)) cards[k] = newer(cards[k], c);

  const done = later(a.puz.done, b.puz.done); // 0 missed, 1 solved, 2 missed once and learned since
  const again = {};
  for (const id of new Set([...Object.keys(a.puz.again), ...Object.keys(b.puz.again)])) {
    if (done[id] === 2) continue;
    const x = a.puz.again[id];
    const y = b.puz.again[id];
    again[id] = x && y ? (newer(x.card, y.card) === x.card ? x : y) : x || y;
  }
  const recent = (b.puz.at || 0) > (a.puz.at || 0) ? b.puz : a.puz;

  const newToday = a.newToday.day === b.newToday.day ? { day: a.newToday.day, n: Math.max(a.newToday.n, b.newToday.n) }
    : b.newToday.day === today ? b.newToday : a.newToday;

  return {
    ...a, // what belongs to this device stays: imported games, session length
    lines, cards, gone, newToday,
    users: { lichess: a.users.lichess || b.users.lichess, chesscom: a.users.chesscom || b.users.chesscom },
    puz: {
      rating: recent.rating, at: recent.at || 0, done, again,
      n: Math.max(a.puz.n, b.puz.n, Object.keys(done).length), themes: pairs(a.puz.themes, b.puz.themes),
    },
    mini: later(a.mini, b.mini), lessons: later(a.lessons, b.lessons), days: pairs(a.days, b.days),
  };
}

export function mergeBooks(a, b, gone) {
  const out = new Map();
  for (const x of [...a, ...b]) {
    if (!alive(gone, `book:${x.name}`, x.at)) continue;
    const have = out.get(x.name);
    if (!have || (x.at || 0) > (have.at || 0)) out.set(x.name, x);
  }
  return [...out.values()];
}

// The part of the state worth sending. Cards nobody has practised yet can be rebuilt from the lines.
export function shared(state) {
  const { lines, gone, newToday, users, puz, mini, lessons, days } = state;
  return { v: 1, lines, cards: Object.fromEntries(Object.entries(state.cards).filter(([, c]) => c.seen)), gone, newToday, users, puz, mini, lessons, days };
}

// Same content gives the same text, whatever the order.
export function stable(x) {
  if (Array.isArray(x)) return `[${x.map(stable).sort().join()}]`;
  if (x && typeof x === 'object') return `{${Object.keys(x).sort().map((k) => `${k}:${stable(x[k])}`).join()}}`;
  return JSON.stringify(x) ?? '';
}
