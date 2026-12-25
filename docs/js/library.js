// Miniatures (short famous games and traps) and lessons (the staged course and your own PGN files).
import { Chess } from '../vendor/chess.js';
import { $, app, persist, el, quiet, text, actions, begin, setBoard, guide, openSheet, closeSheet, inSession, onward, pause } from './core.js';
import { get, put } from './store.js';
import { moveText } from './repertoire.js';
import { puzzles, themeName } from './puzzles.js';

const cache = {};
const load = (name) => (cache[name] ||= fetch(`data/${name}.json`).then((r) => r.json()).catch((e) => { delete cache[name]; throw e; }));

const row = (title, sub, done, onclick) => el('button', { type: 'button', className: 'row pick', onclick },
  el('span', {}, el('span', { className: 'rt', textContent: title }), el('span', { className: 'mute small', textContent: sub })),
  el('span', { className: done ? 'dot on' : 'dot', title: done ? 'Done' : '' }));

function offline(what) {
  text(`${what} could not load`, 'Connect once so they can be saved for offline use.');
}

// ---------- miniatures ----------
// How many opening moves a game shares with your own lines.
function shared(m) {
  const moves = m.split(' ');
  let best = 0;
  for (const l of app.state.lines) {
    let i = 0;
    while (i < moves.length && moves[i] === l.moves[i]) i++;
    best = Math.max(best, i);
  }
  return best;
}

async function ownMiniatures() {
  const games = await get('games', []);
  return games.filter((g) => g.r === 1 && g.m.endsWith('#') && g.m.split(' ').length <= 50 && g.m.split(' ').length >= 14 && (g.m.split(' ').length % 2 === 1) === (g.c === 'w'))
    .sort((a, b) => a.m.length - b.m.length).slice(0, 12)
    .map((g) => {
      const n = g.m.split(' ').length;
      let f = Math.max(g.c === 'w' ? 6 : 7, n - 9);
      if ((f % 2 === 0) !== (g.c === 'w')) f += 1;
      return { id: `own-${g.id}`, t: `You against ${g.v}`, w: `${g.o || 'Your game'}, ${new Date(g.t).getFullYear()}`, i: 'You won this one. Can you find the finish again?', m: g.m, s: g.c, f, own: true };
    });
}

async function allMiniatures() {
  const list = (await load('miniatures')).map((m, i) => ({ ...m, near: shared(m.m), idx: i }));
  // Games in your own openings come first.
  list.sort((a, b) => (b.near >= 5 ? b.near : 0) - (a.near >= 5 ? a.near : 0) || a.idx - b.idx);
  return [...list, ...await ownMiniatures()];
}

// A trap or short game that starts like this line, unseen ones first.
export async function trapFor(line) {
  const common = (m) => { const x = m.split(' '); let i = 0; while (i < x.length && x[i] === line.moves[i]) i++; return i; };
  return (await load('miniatures')).filter((m) => common(m.m) >= 5)
    .sort((a, b) => !!app.state.mini[a.id] - !!app.state.mini[b.id] || common(b.m) - common(a.m))[0];
}

export async function miniatures(id) {
  const live = begin('miniatures');
  setBoard();
  text('One moment', '', 'Miniatures');
  let list;
  try { list = await allMiniatures(); } catch { if (live()) offline('Miniatures'); return; }
  if (!live()) return;
  const m = list.find((x) => x.id === id) || list.find((x) => !app.state.mini[x.id]);
  if (!m && inSession()) { app.advance(true); return; }
  if (!m) {
    text('You know them all', 'Every miniature is worth a second look.', 'Miniatures');
    actions(['All miniatures', miniatureList]);
    return;
  }
  const more = inSession() ? null : ['All miniatures', miniatureList];
  text(m.t, m.i, m.w);
  const res = await guide({ moves: m.m.split(' '), side: m.s, from: m.f || 0, alts: m.a, notes: m.n, title: m.t, sub: m.i, extra: more ? [more] : [], live });
  if (!res) return;
  app.state.mini[m.id] = Date.now();
  persist();
  text(res.clean ? 'Beautiful' : m.t, [res.note, !m.k && `${Math.ceil(m.m.split(' ').length / 2)} moves.`].filter(Boolean).join(' '));
  actions(onward('Next', () => miniatures()), ['Again', () => miniatures(m.id)], more);
}

export async function miniatureList() {
  const list = await allMiniatures().catch(() => []);
  openSheet('Miniatures', (body) => {
    const add = (title, items) => {
      if (!items.length) return;
      body.append(el('h2', { textContent: title }));
      for (const m of items) body.append(row(m.t, `${m.w} · ${Math.ceil(m.m.split(' ').length / 2)} moves`, app.state.mini[m.id], () => { closeSheet(); pause(); miniatures(m.id); }));
    };
    add('In your openings', list.filter((m) => m.near >= 5 && !m.own));
    add('Famous and forgotten games', list.filter((m) => !m.k && !m.own && m.near < 5));
    add('Opening traps', list.filter((m) => m.k && m.near < 5));
    add('Your own', list.filter((m) => m.own));
  });
}

// ---------- lessons ----------
async function course() {
  const { stages, lessons } = await load('lessons');
  const books = await get('books', []);
  return { stages, lessons, books };
}

export async function nextLesson() {
  const c = await course().catch(() => null);
  return c?.lessons.find((x) => !app.state.lessons[x.id]) || null;
}

export async function lessons(id) {
  const live = begin('lessons');
  setBoard();
  text('One moment', '', 'Lessons');
  let c;
  try { c = await course(); } catch { if (live()) offline('Lessons'); return; }
  if (!live()) return;
  const mine = c.books.flatMap((b) => b.lessons);
  const l = [...c.lessons, ...mine].find((x) => x.id === id) || c.lessons.find((x) => !app.state.lessons[x.id]);
  const more = inSession() ? null : ['All lessons', lessonList];
  if (!l) {
    text('Course complete', 'Every stage is done. Come back to any lesson, or add a book of your own.', 'Lessons');
    actions(more);
    return;
  }
  const stage = c.stages.findIndex((s) => s.id === l.st);
  const peers = c.lessons.filter((x) => x.st === l.st);
  const ctx = stage < 0 ? l.w : `Stage ${stage + 1} · ${c.stages[stage].t} · ${peers.indexOf(l) + 1} of ${peers.length}`;
  text(l.t, l.i, ctx);
  const know = ['I know this', () => { app.state.lessons[l.id] = Date.now(); persist(); if (inSession()) nextLesson().then((n) => (n ? lessons(n.id) : app.advance(true))); else lessons(); }];
  const res = await guide({ fen: l.fen, moves: l.m.split(' '), side: l.s, from: l.f || 0, alts: l.a, notes: l.n, title: l.t, sub: l.i, extra: [app.state.lessons[l.id] ? null : know, more].filter(Boolean), live });
  if (!res) return;
  app.state.lessons[l.id] = Date.now();
  persist();
  text(res.clean ? 'Well done' : l.t, [res.note, l.src && `${l.src}.`].filter(Boolean).join(' '));
  const order = stage < 0 ? mine : c.lessons;
  const next = order[order.indexOf(l) + 1];
  actions(inSession() || next ? onward('Next lesson', () => lessons(next.id)) : null, l.th && !inSession() && [`Practise: ${themeName(l.th)}`, () => puzzles(l.th)], ['Again', () => lessons(l.id)], more);
}

export async function lessonList() {
  let c;
  try { c = await course(); } catch { return; }
  openSheet('Lessons', (body) => {
    c.stages.forEach((s, i) => {
      const items = c.lessons.filter((l) => l.st === s.id);
      const done = items.filter((l) => app.state.lessons[l.id]).length;
      body.append(el('h2', { textContent: `${i + 1}. ${s.t}` }), el('p', { className: 'mute small', textContent: `${s.d} · ${done} of ${items.length} done` }));
      for (const l of items) body.append(row(l.t, l.src || l.i.split('. ')[0].replace(/\.$/, ''), app.state.lessons[l.id], () => { closeSheet(); pause(); lessons(l.id); }));
    });
    c.books.forEach((b) => {
      const del = quiet('Remove', async () => {
        if (!del.dataset.armed) { del.dataset.armed = '1'; del.textContent = 'Remove?'; return; }
        app.state.gone[`book:${b.name}`] = Date.now();
        await put('books', c.books.filter((x) => x !== b));
        persist();
        lessonList();
      }, 'danger');
      body.append(el('div', { className: 'headrow' }, el('h2', { textContent: b.name }), del));
      for (const l of b.lessons) body.append(row(l.t, moveText(l.m.split(' '), 6), app.state.lessons[l.id], () => { closeSheet(); pause(); lessons(l.id); }));
    });
    body.append(...bookForm(), ...reading());
  });
}

// ---------- your own books (PGN) ----------
export function parseBook(name, pgn) {
  // A new game starts where a header block follows moves.
  const games = pgn.replace(/^\uFEFF/, '').replace(/\r/g, '').split(/\n\s*\n(?=\s*\[[A-Za-z]+ ")/).filter((g) => g.trim());
  const out = [];
  for (const g of games.slice(0, 300)) {
    const c = new Chess();
    try { c.loadPgn(g); } catch { continue; }
    const h = c.header?.() || c.getHeaders();
    const verbose = c.history({ verbose: true });
    if (!verbose.length) continue;
    const by = Object.fromEntries(c.getComments().map((x) => [x.fen, x.comment.replace(/\[%[^\]]*\]/g, '').trim()]));
    const start = verbose[0].before;
    const black = h.Orientation?.toLowerCase() === 'black' || (h.Orientation === undefined && (h.FEN ? start.split(' ')[1] === 'b' : h.Result === '0-1'));
    const side = black ? 'b' : 'w';
    const first = verbose.findIndex((m) => m.color === side);
    if (first < 0) continue;
    const n = {};
    verbose.forEach((m, i) => { if (m.color === side && by[m.after]) n[i] = by[m.after]; });
    const who = [h.White, h.Black].filter((x) => x && x !== '?').join(' – ');
    const title = who || (h.Event && h.Event !== '?' ? h.Event : `Chapter ${out.length + 1}`);
    out.push({ id: `b${Date.now().toString(36)}-${out.length}`, t: title, i: by[start] || 'Find the moves of this game.', fen: h.FEN ? start : undefined, m: verbose.map((m) => m.san).join(' '), s: side, f: first, n, w: name });
  }
  return { name, lessons: out, skipped: games.length - out.length };
}

function bookForm() {
  const msg = el('p', { className: 'mute small' });
  const file = el('input', { type: 'file', accept: '.pgn,text/plain', id: 'pgnFile', className: 'visually-hidden' });
  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    const book = parseBook(f.name.replace(/\.pgn$/i, ''), await f.text());
    if (!book.lessons.length) { msg.textContent = 'I could not read any games in that file.'; return; }
    const { skipped, ...keep } = book;
    keep.at = Date.now();
    const saved = await put('books', [...await get('books', []), keep]);
    persist();
    await lessonList();
    if (skipped || !saved) $('sheetBody').prepend(el('p', { className: 'mute small', textContent: [skipped && `${skipped} games could not be read or were past the limit of 300.`, !saved && 'There is no room to save this book, so it will be gone after you close the app.'].filter(Boolean).join(' ') }));
  });
  return [
    el('h2', { textContent: 'Your own books' }),
    el('p', { className: 'mute small', textContent: 'Add a PGN file, for example an exported Lichess study or a book you own. Each game becomes a lesson, and its comments become the notes.' }),
    el('div', { className: 'btns' }, el('label', { className: 'quiet filebtn', htmlFor: 'pgnFile', textContent: 'Choose a PGN file' }), file), msg,
  ];
}

const READING = [
  ['Chess Fundamentals, Capablanca', 'Project Gutenberg', 'https://www.gutenberg.org/ebooks/33870'],
  ['The Blue Book of Chess, Staunton', 'Project Gutenberg', 'https://www.gutenberg.org/ebooks/16377'],
  ['More old chess books, with Philidor’s Analysis', 'Project Gutenberg', 'https://www.gutenberg.org/ebooks/subject/1677'],
  ['Puzzle themes explained', 'Lichess', 'https://lichess.org/training/themes'],
];
function reading() {
  return [el('h2', { textContent: 'Free to read' }), ...READING.map(([t, s, href]) => el('a', { className: 'row pick', href, target: '_blank', rel: 'noopener' },
    el('span', {}, el('span', { className: 'rt', textContent: t }), el('span', { className: 'mute small', textContent: s }))))];
}
