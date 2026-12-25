// Review: spaced repetition of your opening lines.
import { app, persist, el, quiet, text, actions, begin, wait, setBoard, draw, play, findMove, chess, attempt, setOnMove, undo, cg, COLOR, closeSheet } from './core.js';
import { today } from './store.js';
import { grade, NEW_PER_DAY, FIRST_MOVES, SITS, untilText } from './srs.js';
import { positionsOf, syncCards, activeCards, parseMoves, moveText } from './repertoire.js';
import { STARTER } from './starter.js';
import { habit, openImport } from './games.js';
import { puzzles } from './puzzles.js';
import { trapFor, miniatures } from './library.js';

function budgetLeft() {
  if (app.state.newToday.day !== today()) app.state.newToday = { day: today(), n: 0 };
  return Math.max(0, NEW_PER_DAY - app.state.newToday.n);
}

// Seen cards past their time, plus new ones within today's budget.
function dueKeys() {
  const now = Date.now();
  const due = new Set();
  let budget = budgetLeft();
  for (const line of app.state.lines) {
    let ready = true; // the moves so far sit well
    for (const [i, p] of positionsOf(line).entries()) {
      const c = app.state.cards[p.key];
      const open = i < FIRST_MOVES || ready;
      ready &&= !!c && c.reps >= SITS;
      if (!c || due.has(p.key)) continue;
      if (c.seen && c.due <= now) due.add(p.key);
      else if (!c.seen && open && budget > 0) { due.add(p.key); budget--; }
    }
  }
  return due;
}

function nextText() {
  const now = Date.now();
  const cards = activeCards(app.state);
  const min = Math.min(...cards.filter((c) => c.seen).map((c) => c.due));
  if (min === Infinity) return cards.length ? 'New moves tomorrow.' : '';
  return `Next review in ${untilText(min - now)}.`;
}

export async function review() {
  const live = begin('review');
  const { lines } = app.state;
  if (!lines.length) {
    setBoard();
    text('An empty board', 'Bring in your games and I will work out your openings from them.', 'Open Board');
    actions(['Import my games', openImport], ['Use sample lines', useStarter], ['Add a line', () => build('w')]);
    return;
  }
  const due = dueKeys();
  const line = lines.find((l) => positionsOf(l).some((p) => due.has(p.key)));
  if (!line) {
    setBoard();
    text('All done', nextText(), `${lines.length} lines in your repertoire`);
    actions(['On to puzzles', puzzles], ['Add a line', () => build('w')]);
    return;
  }

  const ctx = () => text2ctx(`${line.name} · ${due.size} to review`);
  const mine = new Map(positionsOf(line).map((p) => [p.ply, p.key]));
  const lastDue = Math.max(...[...mine].filter(([, k]) => due.has(k)).map(([p]) => p));
  setBoard(null, line.color);
  text('Your move', '');
  ctx();
  for (let ply = 0; ply <= lastDue; ply++) {
    const san = line.moves[ply];
    const key = mine.get(ply);
    if (!key || !due.has(key)) {
      // The other side, or a move you already know.
      await wait(ply ? 380 : 500);
      if (!live()) return;
      play(san);
      continue;
    }
    text('Your move', ply ? `${moveText(line.moves, ply)} …` : 'You start.');
    const usual = habit(line.color, chess.fen());
    const r = await findMove(san, {
      live,
      wrongText: (played) => {
        const h = usual?.[played];
        return h ? `You played ${played} here in ${h[0]} of your games and scored ${Math.round((100 * h[1]) / h[0])}%. Your line has a different move.` : 'Try once more.';
      },
    });
    if (!live()) return;
    const c = app.state.cards[key];
    if (!c) return review(); // the lines changed meanwhile
    if (!c.seen) app.state.newToday.n += 1;
    grade(c, r.clean);
    due.delete(key);
    persist();
    if (r.mate) break;
    text(r.clean ? 'Correct' : san, moveText(line.moves, ply + 1));
    ctx();
    actions();
    await wait(380);
    if (!live()) return;
  }
  // The point of the opening matters more than the moves: say it once per visit.
  const idea = await ideaFor(line);
  if (!live()) return;
  if (!idea || told.has(idea.t + line.color)) {
    text('Line complete', moveText(line.moves, lastDue + 1));
    await wait(1000);
    if (live()) review();
    return;
  }
  told.add(idea.t + line.color);
  const trap = await trapFor(line).catch(() => null);
  if (!live()) return;
  text(idea.t, `${idea[line.color]} Typical mistake: ${idea.a[0].toLowerCase()}${idea.a.slice(1)}`);
  actions(['Continue', review], trap && [`Trap: ${trap.t}`, () => miniatures(trap.id)]);
}

const told = new Set();
let ideas;
async function ideaFor(line) {
  ideas ||= fetch('data/ideas.json').then((r) => r.json()).catch(() => { ideas = null; return []; });
  const moves = `${line.moves.join(' ')} `;
  return (await ideas).find((i) => moves.startsWith(`${i.m} `));
}
const text2ctx = (t) => { document.getElementById('ctx').textContent = t; };

// ---------- lines ----------
export function addLines(list) {
  for (const l of list) app.state.lines.push({ id: Math.random().toString(36).slice(2), ...l });
  syncCards(app.state);
  persist();
}

export function useStarter() {
  addLines(STARTER.map((l) => ({ color: l.color, name: l.name, moves: parseMoves(l.moves), from: 'sample' })));
  closeSheet();
  review();
}

export function build(color) {
  closeSheet();
  const live = begin('review');
  let name = '';
  const moves = [];
  setBoard(null, color);

  const input = el('input', { id: 'lineName', placeholder: 'Name (optional)', autocomplete: 'off', oninput: () => { name = input.value; } });
  input.setAttribute('aria-label', 'Line name');
  const show = (msg) => {
    draw(true);
    text('New line', msg || (moves.length ? moveText(moves, moves.length) : 'Play the moves for both sides.'), `You play ${COLOR[color]}`);
    actions(
      [`Play as ${color === 'w' ? 'Black' : 'White'}`, () => { color = color === 'w' ? 'b' : 'w'; cg.set({ orientation: COLOR[color] }); show(); }],
      moves.length && ['Undo', () => { undo(); moves.pop(); show(); }],
      input,
      quiet('Save', save, 'strong'),
      ['Cancel', review],
    );
  };
  const save = () => {
    if (!positionsOf({ color, moves }).length) return show('Add at least one of your own moves first.');
    addLines([{ color, name: name.trim() || `Line ${app.state.lines.length + 1}`, moves, from: 'own' }]);
    review();
  };
  setOnMove(async (from, to) => {
    const mv = await attempt(from, to);
    if (!live()) return;
    if (mv) moves.push(mv.san);
    show();
  });
  show();
}

