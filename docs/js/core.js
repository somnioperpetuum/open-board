// Shared pieces: state, small DOM helpers, the board, and the "find the move" player.
import { Chessground } from '../vendor/chessground.min.js';
import { Chess } from '../vendor/chess.js';
import { load, save, KEY, trouble } from './store.js';

export const $ = (id) => document.getElementById(id);
export const COLOR = { w: 'white', b: 'black' };
export const app = { state: load(), run: 0, mode: 'today', session: null };

// Saves, and notes when lines were added or removed, so that devices can be joined later.
let ids = new Set(app.state.lines.map((l) => l.id));
export function rebase() { ids = new Set(app.state.lines.map((l) => l.id)); }
export function persist() {
  const { lines, gone } = app.state;
  const now = Date.now();
  const have = new Set(lines.map((l) => l.id));
  for (const l of lines) l.at ||= Math.max(now, (gone[l.id] || 0) + 1);
  for (const id of ids) if (!have.has(id)) gone[id] = now;
  ids = have;
  const ok = save(app.state);
  app.onsave?.();
  return ok;
}

// Another tab saved something: carry on from its state instead of overwriting it.
addEventListener('storage', (e) => { if (e.key === KEY && e.newValue) { app.state = load(); rebase(); } });
trouble.storage = () => { $('ctx').textContent = 'Storage is full: progress is not being saved'; };

// Links may only lead to these sites, whatever the data says.
export const safeUrl = (u) => (/^https:\/\/(lichess\.org|www\.chess\.com)\//.test(u || '') ? u : '');

// ---------- DOM ----------
export function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'onclick') e.addEventListener('click', v);
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.filter((k) => k != null));
  return e;
}
export const quiet = (label, onclick, extra = '') => el('button', { type: 'button', className: `quiet ${extra}`.trim(), textContent: label, onclick });

export function text(title, sub = '', ctx) {
  $('title').textContent = title;
  $('sub').textContent = sub;
  if (ctx !== undefined) $('ctx').textContent = ctx;
}
export function actions(...list) {
  $('actions').replaceChildren(...list.filter(Boolean).map((a) => (a instanceof Node ? a : quiet(...a))));
}

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
export const wait = (ms) => new Promise((r) => setTimeout(r, reduced.matches ? Math.min(ms, 60) : ms));

// Every screen starts with begin(). The returned function says whether that screen is still open.
export function begin(mode) {
  app.run += 1;
  app.mode = mode;
  onMove = null;
  cg.set({ drawable: { autoShapes: [] } });
  actions();
  app.paint?.();
  for (const b of document.querySelectorAll('.modes button')) {
    if (b.dataset.mode === mode) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  const run = app.run;
  return () => app.run === run;
}

// ---------- study sessions ----------
// Inside a session the way on is always the next step; outside it, whatever the screen offers.
export const inSession = () => !!app.session?.active;
export const onward = (label, fn) => (inSession() ? quiet('Continue', () => app.advance(), 'strong') : quiet(label, fn, 'strong'));
export function pause() { if (app.session) app.session.active = false; }
export function tally(ok) { if (inSession()) { app.session.all += 1; app.session.ok += ok ? 1 : 0; } }

// ---------- board ----------
export let chess = new Chess();
let onMove = null;
let lastMove;
export const setOnMove = (fn) => { onMove = fn; };

export const cg = Chessground($('board'), {
  coordinates: false,
  animation: { duration: 220 },
  highlight: { lastMove: true, check: true },
  movable: { free: false, showDests: true, events: { after: (from, to) => onMove?.(from, to) } },
  premovable: { enabled: false },
  drawable: { enabled: false, brushes: { hint: { key: 'hint', color: '#3F6188', opacity: 0.9, lineWidth: 9 } } },
});

export function setBoard(fen, side = 'w') {
  chess = fen ? new Chess(fen) : new Chess();
  lastMove = undefined;
  cg.set({ orientation: COLOR[side] });
  draw();
}

export function draw(movable) {
  const dests = new Map();
  if (movable) {
    for (const m of chess.moves({ verbose: true })) {
      if (!dests.has(m.from)) dests.set(m.from, []);
      dests.get(m.from).push(m.to);
    }
  }
  cg.set({
    fen: chess.fen(),
    turnColor: COLOR[chess.turn()],
    lastMove,
    check: chess.inCheck(),
    movable: { color: movable ? COLOR[chess.turn()] : undefined, dests },
  });
}

export function play(san) {
  const mv = chess.move(san);
  lastMove = [mv.from, mv.to];
  draw();
  return mv;
}

export function undo() {
  chess.undo();
  const h = chess.history({ verbose: true }).at(-1);
  lastMove = h ? [h.from, h.to] : undefined;
}

export function shake() {
  const b = $('board');
  b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
}

// Makes the dragged move in `chess`. Asks for the piece when a pawn promotes.
export async function attempt(from, to) {
  const options = chess.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
  if (!options.length) return null;
  let promotion;
  if (options[0].promotion) {
    const run = app.run;
    const before = [...$('actions').childNodes];
    promotion = await new Promise((done) => {
      actions(...[['Queen', 'q'], ['Rook', 'r'], ['Bishop', 'b'], ['Knight', 'n']].map(([n, p]) => [n, () => done(p)]));
    });
    if (run !== app.run) return null;
    $('actions').replaceChildren(...before);
  }
  const mv = chess.move({ from, to, promotion });
  lastMove = [mv.from, mv.to];
  return mv;
}

// ---------- find the move ----------
// Waits until the learner plays `san`. Resolves to { clean, mate }:
// clean = right on the first try, without help. mate = found another checkmate.
export function findMove(san, { alts = [], live, extra = [], wrongText = () => 'Try once more.', altText = (m) => `${m} works too. The idea here is a different move.` }) {
  return new Promise((resolve) => {
    let clean = true;
    let hinted = false;
    let busy = false;

    const finish = (mate) => { onMove = null; cg.set({ drawable: { autoShapes: [] } }); draw(); resolve({ clean, mate }); };
    const target = () => { const m = chess.move(san); chess.undo(); return m; };
    const show = async () => {
      if (busy) return;
      busy = true; clean = false;
      const m = target();
      draw();
      cg.set({ drawable: { autoShapes: [{ orig: m.from, dest: m.to, brush: 'hint' }] } });
      text(san, '');
      actions();
      await wait(1100);
      if (!live()) return;
      play(san);
      finish(false);
    };
    const hint = () => {
      if (hinted) return show();
      hinted = true; clean = false;
      cg.set({ drawable: { autoShapes: [{ orig: target().from, brush: 'hint' }] } });
      menu();
    };
    const menu = () => actions([hinted ? 'Show the move' : 'Hint', hint], ...extra);

    menu();
    draw(true);
    onMove = async (from, to) => {
      if (busy) return;
      busy = true;
      const mv = await attempt(from, to);
      if (!live()) return;
      busy = false;
      if (!mv) return draw(true);
      if (mv.san === san) return finish(false);
      if (chess.isCheckmate()) return finish(true);
      undo();
      draw(true);
      if (alts.includes(mv.san)) return text('Also good', altText(mv.san));
      clean = false;
      shake();
      text('Not quite', wrongText(mv.san));
    };
  });
}

// Lets the learner play any move and asks `judge` what it is worth.
// judge(move) resolves to { ok, title, sub }. Not ok = take it back and try again.
export function askMove({ live, judge, hint, extra = [] }) {
  return new Promise((resolve, reject) => {
    let clean = true;
    let busy = false;
    let hints = 0;
    const fail = (e) => { onMove = null; reject(e); };
    const menu = () => actions([hints ? 'Show a good move' : 'Hint', async () => {
      if (busy) return;
      busy = true; clean = false;
      let u;
      try { u = await hint(); } catch (e) { fail(e); return; }
      if (!live()) return;
      busy = false;
      cg.set({ drawable: { autoShapes: [{ orig: u.slice(0, 2), dest: hints ? u.slice(2, 4) : undefined, brush: 'hint' }] } });
      hints += 1;
      menu();
    }], ...extra);
    menu();
    draw(true);
    onMove = async (from, to) => {
      if (busy) return;
      busy = true;
      const mv = await attempt(from, to);
      if (!live()) return;
      if (!mv) { busy = false; draw(true); return; }
      cg.set({ drawable: { autoShapes: [] } });
      draw();
      let v;
      try { v = await judge(mv); } catch (e) { fail(e); return; }
      if (!live()) return;
      if (v.ok) { onMove = null; resolve({ ...v, clean, san: mv.san }); return; }
      undo();
      draw(true);
      clean = false;
      busy = false;
      shake();
      text(v.title, v.sub);
    };
  });
}

// Plays through a line. The learner finds the moves of `side` from ply `from` on.
export async function guide({ fen, moves, side, from = 0, alts = {}, notes = {}, title, sub, extra = [], live }) {
  setBoard(fen, side);
  text(title, sub);
  if (from > 1) {
    let skip = false;
    actions(['Skip to the key moment', () => { skip = true; }], ...extra);
    await wait(700);
    for (let i = 0; i < from; i++) {
      if (!live()) return null;
      play(moves[i]);
      if (!skip) await wait(420);
    }
  } else if (from === 1) {
    await wait(500);
    if (!live()) return null;
    play(moves[0]);
  }
  let clean = true;
  let last = '';
  for (let i = from; i < moves.length; i++) {
    if (!live()) return null;
    if (chess.turn() !== side) {
      await wait(420);
      if (!live()) return null;
      play(moves[i]);
      last = moves[i];
      continue;
    }
    if (i > from) text('Your move', last ? `${side === 'w' ? 'Black' : 'White'} played ${last}.` : '');
    const r = await findMove(moves[i], { alts: alts[i], live, extra });
    if (!live()) return null;
    clean &&= r.clean;
    if (r.mate) return { clean, note: 'Another way to mate. Well seen.' };
    if (notes[i] && i < moves.length - 1) {
      text(moves[i], notes[i]);
      await new Promise((go) => actions(quiet('Continue', go, 'strong')));
    } else if (i < moves.length - 1) {
      text('Correct', '');
      actions();
      await wait(250);
    }
  }
  return live() ? { clean, note: notes[moves.length - 1] || '' } : null;
}

// A small still board for lists.
const ROLE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export function miniBoard(fen, side = 'w') {
  const box = el('span', { className: 'cg-wrap mini' });
  box.setAttribute('aria-hidden', 'true');
  fen.split(' ')[0].split('/').forEach((rank, y) => {
    let x = 0;
    for (const ch of rank) {
      if (/\d/.test(ch)) { x += +ch; continue; }
      const p = document.createElement('piece');
      p.className = `${ROLE[ch.toLowerCase()]} ${ch === ch.toLowerCase() ? 'black' : 'white'}`;
      p.style.left = `${(side === 'w' ? x : 7 - x) * 12.5}%`;
      p.style.top = `${(side === 'w' ? y : 7 - y) * 12.5}%`;
      box.append(p);
      x += 1;
    }
  });
  return box;
}

// ---------- sheet ----------
export function openSheet(title, fill) {
  $('sheetTitle').textContent = title;
  const body = $('sheetBody');
  body.replaceChildren();
  fill(body);
  const sheet = $('sheet');
  if (sheet.hidden) { sheet.hidden = false; sheet.scrollTop = 0; $('sheetClose').focus(); }
}
export function closeSheet() { $('sheet').hidden = true; }
