// Openings: spaced repetition of the lines you chose.
import { app, persist, el, quiet, text, actions, begin, wait, setBoard, draw, play, findMove, chess, attempt, setOnMove, undo, cg, COLOR, closeSheet, inSession, pause, tally } from './core.js';
import { today } from './store.js';
import { grade, NEW_PER_DAY, FIRST_MOVES, SITS, untilText } from './srs.js';
import { positionsOf, syncCards, activeCards, moveText, posKey } from './repertoire.js';
import { cellAt, openImport } from './games.js';
import { trapFor, miniatures } from './library.js';
import { chooser, ideaFor } from './openings.js';
import { vary } from './vary.js';

function budgetLeft() {
  if (app.state.newToday.day !== today()) app.state.newToday = { day: today(), n: 0 };
  return Math.max(0, NEW_PER_DAY - app.state.newToday.n);
}

// Seen cards past their time, plus new ones within today's budget.
export function dueKeys() {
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

export function nextText() {
  const now = Date.now();
  const cards = activeCards(app.state);
  const min = Math.min(...cards.filter((c) => c.seen).map((c) => c.due));
  if (min === Infinity) return cards.length ? 'New moves tomorrow.' : '';
  return `Next review in ${untilText(min - now)}.`;
}

let lastColor = 'b';
// Practised lines that are due come first, then new ones. White and Black take turns.
function nextLine(due) {
  const has = (l, test) => positionsOf(l).some((p) => due.has(p.key) && test(app.state.cards[p.key]));
  const lines = app.state.lines;
  const seen = lines.filter((l) => has(l, (c) => c.seen));
  const from = seen.length ? seen : lines.filter((l) => has(l, () => true));
  return from.find((l) => l.color !== lastColor) || from[0];
}

export async function review() {
  const live = begin('openings');
  if (!app.state.lines.length) { setBoard(); text('No openings yet', 'Choose what you want to play first.', 'Openings'); actions(quiet('Choose my openings', () => chooser(), 'strong'), ['Import my games', openImport]); return; }
  const due = dueKeys();
  const line = nextLine(due);
  if (!line) {
    if (inSession()) { app.advance(true); return; }
    setBoard();
    text('All done', `${nextText()} Variations are always open.`, 'Openings');
    actions(quiet('Try a variation', () => vary(), 'strong'), ['My openings', () => chooser()], ['Add a line', () => build('w')]);
    return;
  }
  lastColor = line.color;
  await drill(line, live, due);
}

// Practice outside the schedule: every move of one opening, without changing when it comes back.
export function practise(op) {
  pause();
  const live = begin('openings');
  const lines = app.state.lines.filter((l) => l.op === op);
  if (!lines.length) { chooser(); return; }
  drill(lines[Math.floor(Math.random() * lines.length)], live, null, () => practise(op));
}

async function drill(line, live, due, again = review) {
  const [opening, variation] = line.name.split(' · ');
  const ctx = (t) => { document.getElementById('ctx').textContent = t; };
  const left = () => (due ? ` · ${due.size} to review` : ' · practice');
  const mine = new Map(positionsOf(line).map((p) => [p.ply, p.key]));
  const plies = [...mine].filter(([, k]) => !due || due.has(k)).map(([p]) => p);
  const lastPly = Math.max(...plies);
  // The variation gets its name once the other side has shown it.
  const others = app.state.lines.filter((l) => l !== line && l.color === line.color);
  const shown = (ply) => !others.some((l) => line.moves.slice(0, ply).every((m, i) => l.moves[i] === m));
  setBoard(null, line.color);
  text('Your move', '', opening + left());
  let clean = true;
  for (let ply = 0; ply <= lastPly; ply++) {
    const san = line.moves[ply];
    const key = mine.get(ply);
    if (shown(ply) && variation) ctx(`${opening} · ${variation}`);
    if (!key || (due && !due.has(key))) {
      await wait(ply ? 380 : 500);
      if (!live()) return;
      play(san);
      continue;
    }
    text('Your move', ply ? `${moveText(line.moves, ply)} …` : 'You start.');
    const usual = cellAt(line.color, chess.fen());
    const here = chess.fen();
    const r = await findMove(san, {
      live,
      extra: inSession() ? [] : [['My openings', () => chooser()]],
      alts: [...new Set(others.filter((l) => positionsOf(l).some((p) => p.key === `${posKey(line.color, here)}|${l.moves[ply]}`)).map((l) => l.moves[ply]))].filter((m) => m !== san),
      altText: (m) => `${m} is in your lines too, but this is the ${opening}.`,
      wrongText: (played) => {
        const h = usual?.[played];
        return h ? `You played ${played} here in ${h[0]} of your games and scored ${Math.round((100 * h[1]) / h[0])}%. Your line has a different move.` : 'Try once more.';
      },
    });
    if (!live()) return;
    clean &&= r.clean;
    if (due) {
      const c = app.state.cards[key];
      if (!c) { review(); return; } // the lines changed meanwhile
      if (!c.seen) app.state.newToday.n += 1;
      grade(c, r.clean);
      tally(r.clean);
      due.delete(key);
      persist();
    }
    if (r.mate) break;
    text(r.clean ? 'Correct' : san, moveText(line.moves, ply + 1), shown(ply + 1) ? undefined : opening + left());
    actions();
    await wait(380);
    if (!live()) return;
  }

  // The point of the opening matters more than the moves: say it once per visit.
  const goOn = () => (due && inSession() ? app.advance() : again());
  const idea = await ideaFor(line.moves);
  if (!live()) return;
  const whole = lastPly >= line.moves.length - 1;
  if (idea && !told.has(idea.t + line.color)) {
    told.add(idea.t + line.color);
    const trap = await trapFor(line).catch(() => null);
    if (!live()) return;
    text(idea.t, `${idea[line.color]} Typical mistake: ${idea.a[0].toLowerCase()}${idea.a.slice(1)}`);
    actions(quiet('Continue', goOn, 'strong'), trap && !inSession() && [`Trap: ${trap.t}`, () => miniatures(trap.id)]);
  } else if (whole && line.note && !told.has(line.id)) {
    told.add(line.id);
    text(variation || 'Line complete', line.note);
    actions(quiet('Continue', goOn, 'strong'), !inSession() && line.op && ['Try a variation', () => vary({ op: line.op })]);
  } else {
    text(clean ? 'Line complete' : 'Line done', moveText(line.moves, lastPly + 1));
    await wait(900);
    if (live()) goOn();
  }
}
const told = new Set();

// ---------- lines ----------
export function addLines(list) {
  for (const l of list) app.state.lines.push({ id: Math.random().toString(36).slice(2), ...l });
  syncCards(app.state);
  persist();
}

export function build(color) {
  closeSheet();
  pause();
  const live = begin('openings');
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

