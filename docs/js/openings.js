// Choosing what you play: the catalogue, one switch per opening, and each variation on the board.
import { app, persist, el, quiet, text, actions, begin, wait, setBoard, play, openSheet, closeSheet, miniBoard } from './core.js';
import { posKey, positionsOf, syncCards, moveText } from './repertoire.js';
import { Chess } from '../vendor/chess.js';
import { cellAt, refine, openImport } from './games.js';
import { practise } from './review.js';
import { vary } from './vary.js';

let cache;
export const catalogue = () => (cache ||= fetch('data/openings.json').then((r) => r.json()).catch((e) => { cache = null; throw e; }));
let ideaCache;
const ideas = () => (ideaCache ||= fetch('data/ideas.json').then((r) => r.json()).catch(() => { ideaCache = null; return []; }));

// The idea behind a line: { t, w, b, a }
export async function ideaFor(moves) {
  const s = `${moves.join(' ')} `;
  return (await ideas()).find((i) => s.startsWith(`${i.m} `));
}

const colorOf = (o) => (o.g[0] === 'w' ? 'w' : 'b');
export const isOn = (o) => app.state.lines.some((l) => l.op === o.id);

function fenAfter(moves) {
  const c = new Chess();
  for (const m of moves.split(' ')) c.move(m);
  return c.fen();
}

// How often this opening came up in your own games: { n, score }
export function usage(o) {
  const cell = cellAt(colorOf(o), fenAfter(o.b));
  if (!cell) return { n: 0, score: 0 };
  const all = Object.values(cell);
  const n = all.reduce((s, c) => s + c[0], 0);
  return { n, score: Math.round((100 * all.reduce((s, c) => s + c[1], 0)) / n) };
}

// Imported lines that would tell you to play something else in the same position have to go.
function clearConflicts(color) {
  const book = new Map();
  for (const l of app.state.lines) if (l.op && l.color === color) for (const p of positionsOf(l)) book.set(p.key.slice(0, p.key.lastIndexOf('|')), p.san);
  app.state.lines = app.state.lines.filter((l) => l.op || l.from === 'own' || l.color !== color
    || positionsOf(l).every((p) => { const b = book.get(p.key.slice(0, p.key.lastIndexOf('|'))); return !b || b === p.san; }));
}

// Most met variations first.
export function sortLines() {
  const weight = (l) => {
    const c = new Chess();
    let w = 0;
    l.moves.slice(0, 7).forEach((m, i) => { const cell = cellAt(l.color, c.fen()); if (i >= 3 && cell?.[m]) w = cell[m][0]; c.move(m); });
    return w;
  };
  const w = new Map(app.state.lines.map((l) => [l, weight(l)]));
  app.state.lines.sort((a, b) => w.get(b) - w.get(a));
}

function addVariation(o, v) {
  const [name, moves, note] = v;
  const id = `${o.id}:${name}`;
  if (app.state.lines.some((l) => l.id === id)) return;
  app.state.lines.push({ id, color: colorOf(o), name: `${o.t.replace(/^Against (the )?/, '')} · ${name}`, moves: moves.split(' '), from: 'pick', op: o.id, note });
}

const done = () => { sortLines(); syncCards(app.state); persist(); refineSoon(); };
let timer;
// Afterwards, add the replies you really meet in your games.
function refineSoon() { clearTimeout(timer); if (app.state.gameCount) timer = setTimeout(() => refine().catch(() => {}), 4000); }

export function turnOff(o) {
  app.state.lines = app.state.lines.filter((l) => l.op !== o.id);
  done();
}

// Returns the names of the extra answers it switched on, if any.
export async function turnOn(o) {
  const { openings } = await catalogue();
  for (const v of o.l) addVariation(o, v);
  const extra = [];
  if (o.g === 'w' && o.b.startsWith('e4') && !openings.some((x) => x.g === 'we' && isOn(x))) {
    const mine = openings.filter((x) => x.g === 'we');
    const first = ['alapin', 'french-advance', 'caro-advance', 'anti-scandi', 'anti-pirc', ...(o.b.startsWith('e4 e5 Nf3') ? ['petrov-philidor'] : [])];
    for (const [id, other] of first.map((f) => [f, { alapin: 'open-sicilian', 'french-advance': 'french-exchange', 'caro-advance': 'caro-exchange' }[f]])) {
      const a = mine.find((x) => x.id === id);
      const b = mine.find((x) => x.id === other);
      const x = b && usage(b).n > usage(a).n ? b : a;
      for (const v of x.l) addVariation(x, v);
      extra.push(x.t.replace(/^Against (the )?/, ''));
    }
  }
  clearConflicts(colorOf(o));
  done();
  return extra;
}

// The opening you already play most, for each group.
export async function habits() {
  const { groups, openings } = await catalogue();
  return groups.map((g) => {
    const best = openings.filter((o) => o.g === g.id).map((o) => [usage(o).n, o]).sort((a, b) => b[0] - a[0])[0];
    return best[0] >= 5 ? { group: g, opening: best[1], n: best[0] } : null;
  }).filter(Boolean);
}

// ---------- the list ----------
export async function chooser(note = '') {
  let data;
  try { data = await catalogue(); } catch { return; }
  const mine = await habits();
  openSheet('Openings', (body) => {
    body.append(el('p', { className: 'mute', id: 'pickNote', textContent: note || 'Switch on what you want to play. Tap a name to see it on the board.' }));
    if (mine.length && !data.openings.some(isOn)) {
      body.append(quiet('Use what I already play', async () => {
        for (const h of mine) if (h.group.id !== 'we') await turnOn(h.opening);
        chooser('These come from your own games. Change anything you like.');
      }, 'strong'));
    } else if (!app.state.gameCount) body.append(quiet('Import my games to see what I play', openImport));
    for (const g of data.groups) {
      body.append(el('h2', { textContent: g.t }), el('p', { className: 'mute small', textContent: g.d }));
      const list = data.openings.filter((o) => o.g === g.id).map((o) => [o, usage(o)]).sort((a, b) => b[1].n - a[1].n);
      for (const [o, u] of list) {
        const sw = el('button', { type: 'button', className: 'switch', role: 'switch' });
        const paint = () => { sw.setAttribute('aria-checked', isOn(o)); };
        sw.setAttribute('aria-label', o.t);
        sw.addEventListener('click', async () => {
          if (isOn(o)) { turnOff(o); paint(); return; }
          const extra = await turnOn(o);
          const top = body.closest('.sheet').scrollTop;
          await chooser(extra.length ? `I also switched on simple answers for when Black does not play e5: ${extra.join(', ')}.` : '');
          body.closest('.sheet').scrollTop = extra.length ? 0 : top;
        });
        paint();
        const open = el('button', { type: 'button', className: 'open', onclick: () => { closeSheet(); preview(o); } },
          miniBoard(fenAfter(o.b), colorOf(o)),
          el('span', { className: 'col' }, el('span', { className: 'rt', textContent: o.t }), el('span', { className: 'mute small', textContent: o.c }),
            el('span', { className: 'small acc', textContent: u.n >= 3 ? `Your games: ${u.n}, score ${u.score}%` : '' })));
        body.append(el('div', { className: 'row' }, open, sw));
      }
    }
  });
}

// ---------- one opening on the board ----------
export async function preview(o, v) {
  const live = begin('openings');
  const color = colorOf(o);
  const moves = (v ? v[1] : o.b).split(' ');
  setBoard(null, color);
  text(v ? v[0] : o.t, '', o.t);
  const idea = await ideaFor(o.l[0][1].split(' '));
  if (!live()) return;
  text(v ? v[0] : o.t, v ? `${moveText(moves, moves.length)}. ${v[2]}` : `${o.c}. ${idea ? idea[color] : ''}`);
  const on = isOn(o);
  actions(
    on ? null : quiet('Play this opening', async () => {
      const extra = await turnOn(o);
      await preview(o, v);
      if (extra.length) text(o.t, `Switched on. I also added simple answers to: ${extra.join(', ')}.`);
    }, 'strong'),
    on && quiet('Practise', () => practise(o.id), 'strong'),
    on && ['Try a variation', () => vary({ op: o.id })],
    [`Variations (${o.l.length})`, () => variations(o)],
    ['All openings', () => chooser()],
  );
  await wait(350);
  for (const m of moves) {
    if (!live()) return;
    play(m);
    await wait(330);
  }
}

export function variations(o) {
  openSheet(o.t, (body) => {
    body.append(el('p', { className: 'mute', textContent: 'What the other side can try, and your answer. Tap one to watch it.' }));
    for (const v of o.l) {
      const id = `${o.id}:${v[0]}`;
      const on = () => app.state.lines.some((l) => l.id === id);
      const sw = el('button', { type: 'button', className: 'switch', role: 'switch' });
      sw.setAttribute('aria-label', v[0]);
      sw.setAttribute('aria-checked', on());
      sw.addEventListener('click', () => {
        if (on()) app.state.lines = app.state.lines.filter((l) => l.id !== id);
        else { addVariation(o, v); clearConflicts(colorOf(o)); }
        done();
        sw.setAttribute('aria-checked', on());
      });
      const mv = v[1].split(' ');
      body.append(el('div', { className: 'row' }, el('button', { type: 'button', className: 'open', onclick: () => { closeSheet(); preview(o, v); } },
        miniBoard(fenAfter(v[1]), colorOf(o)),
        el('span', { className: 'col' }, el('span', { className: 'rt', textContent: v[0] }), el('span', { className: 'mute small', textContent: moveText(mv, mv.length) }), el('span', { className: 'small', textContent: v[2] }))), sw));
    }
    body.append(el('div', { className: 'btns' }, quiet('Back to all openings', () => chooser())));
  });
}
