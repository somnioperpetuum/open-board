// Turns repertoire lines into review cards: one per move of yours in each position.
import { Chess } from '../vendor/chess.js';
import { fresh } from './srs.js';

export const posKey = (color, fen) => `${color}|${fen.split(' ').slice(0, 4).join(' ')}`;

// Checks a line and returns its moves as SAN, or throws on an illegal move.
export function parseMoves(text) {
  const chess = new Chess();
  return text.replace(/\d+\.(\.\.)?/g, ' ').split(/\s+/).filter(Boolean).map((t) => chess.move(t).san);
}

// Your moves in a line, in order: [{ key, san, ply }]
const seen = new WeakMap(); // a line's moves never change
export function positionsOf(line) {
  const known = seen.get(line);
  if (known) return known;
  const chess = new Chess();
  const out = [];
  line.moves.forEach((san, ply) => {
    if (chess.turn() === line.color) out.push({ key: `${posKey(line.color, chess.fen())}|${san}`, san, ply });
    chess.move(san);
  });
  seen.set(line, out);
  return out;
}

// Adds cards for new moves. A card you have already practised is never thrown away,
// even if its line is gone, so bringing the line back brings the progress back.
export function syncCards(state) {
  const next = {};
  for (const line of state.lines) for (const p of positionsOf(line)) next[p.key] = state.cards[p.key] || fresh(p.san);
  for (const [k, c] of Object.entries(state.cards)) if (c.seen) next[k] ||= c;
  state.cards = next;
}

// The cards that belong to the current lines.
export function activeCards(state) {
  const keys = new Set(state.lines.flatMap((l) => positionsOf(l).map((p) => p.key)));
  return [...keys].map((k) => state.cards[k]).filter(Boolean);
}

// New lines from your games, plus everything you chose, made or already practised.
export function mergeLines(state, found) {
  const id = (l) => `${l.color} ${l.moves.join(' ')} `;
  const keep = state.lines.filter((l) => l.from !== 'games' || positionsOf(l).some((p) => state.cards[p.key]?.reps > 0));
  const extra = found.filter((n) => !keep.some((o) => id(o).startsWith(id(n)) || (o.from !== 'games' && id(n).startsWith(id(o)))));
  const old = keep.filter((o) => o.from !== 'games' || !extra.some((n) => id(n).startsWith(id(o))));
  return [...old, ...extra.map((l) => ({ id: Math.random().toString(36).slice(2), ...l }))];
}

export function moveText(moves, upto) {
  const parts = [];
  for (let i = 0; i < Math.min(upto, moves.length); i++) parts.push(i % 2 === 0 ? `${i / 2 + 1}. ${moves[i]}` : moves[i]);
  return parts.join(' ');
}
