// The menu: games, repertoire, progress, backup.
import { app, persist, el, quiet, openSheet, closeSheet, COLOR, pause } from './core.js';
import { get, put, normalise, cleanBooks, isBackup, keepUndo, readUndo, dropUndo } from './store.js';
import { positionsOf, syncCards, activeCards, moveText } from './repertoire.js';
import { engine } from './engine.js';
import { importForm, scan, scanState } from './games.js';
import { build } from './review.js';
import { chooser } from './openings.js';
import { todayScreen, history } from './session.js';
import { enabled, syncForm } from './sync.js';
import { weakest, themeName, puzzles } from './puzzles.js';

const changed = () => { syncCards(app.state); persist(); app.session = null; if (app.mode === 'today' || app.mode === 'openings') todayScreen(); };

async function swap(next, books) {
  app.state = next;
  for (const l of next.lines) delete l.at; // restored now
  if (Array.isArray(books)) await put('books', cleanBooks(books));
  changed();
  menu();
}

// Opponents' names and game links are left out.
export async function backupText() {
  const s = structuredClone(app.state);
  for (const a of Object.values(s.puz.again)) { delete a.p.v; delete a.p.url; }
  return JSON.stringify({ ...s, books: await get('books', []) });
}

export async function menu() {
  const own = await get('own', []);
  const scanned = (await get('scanned', [])).length;
  openSheet('Open Board', (body) => {
    const { state } = app;
    // Games
    body.append(el('h2', { textContent: 'Your games' }), ...importForm());
    if (state.gameCount) {
      const left = own.filter((p) => !(p.id in state.puz.done)).length;
      const line = el('p', { className: 'mute small', textContent: scanState.running
        ? `Looking for mistakes: game ${scanState.done + 1} of ${scanState.of}. You can keep playing.`
        : `${state.gameCount} games read, ${scanned} searched for mistakes, ${left} puzzles waiting.` });
      body.append(line);
      if (engine.off) line.textContent += ' The engine could not start on this visit.';
      else if (!scanState.running) body.append(quiet('Search 24 more games', () => { scan(24); line.textContent = 'Searching in the background. You can keep playing.'; }));
    }

    // Sync
    if (enabled) body.append(el('h2', { textContent: 'Sync' }), ...syncForm(() => menu()));

    // Progress
    const cards = activeCards(state);
    const facts = [
      ['Moves learned', `${cards.filter((c) => c.reps > 0).length} of ${cards.length}`],
      ['Puzzles solved', `${Object.values(state.puz.done).filter(Boolean).length} of ${state.puz.n}`],
      ['Puzzle rating', state.puz.rating || 'not yet'],
      ['Lessons done', Object.keys(state.lessons).length],
      ['Miniatures seen', Object.keys(state.mini).length],
    ];
    body.append(el('h2', { textContent: 'Progress' }), ...facts.map(([k, v]) => el('div', { className: 'row' }, el('span', { textContent: k }), el('span', { className: 'num', textContent: v }))));
    body.append(quiet('My sessions', history));
    const weak = weakest();
    if (weak) body.append(quiet(`Practise your weak spot: ${themeName(weak)}`, () => { closeSheet(); pause(); puzzles(weak); }));

    // Repertoire
    const groups = new Map();
    for (const l of state.lines) { const k = l.op || l.id; groups.set(k, [...(groups.get(k) || []), l]); }
    body.append(el('h2', { textContent: 'My openings' }));
    if (!groups.size) body.append(el('p', { className: 'mute', textContent: 'Nothing chosen yet.' }));
    for (const [k, ls] of groups) {
      const ps = new Set(ls.flatMap((l) => positionsOf(l).map((p) => p.key)));
      const learned = [...ps].filter((p) => state.cards[p]?.reps > 0).length;
      const del = quiet('Remove', () => {
        if (!del.dataset.armed) { del.dataset.armed = '1'; del.textContent = 'Remove?'; return; }
        app.state.lines = app.state.lines.filter((x) => (x.op || x.id) !== k);
        changed();
        menu();
      }, 'danger');
      body.append(el('div', { className: 'row' }, el('span', {},
        el('span', { className: 'rt', textContent: ls[0].op ? ls[0].name.split(' · ')[0] : ls[0].name }),
        el('span', { className: 'mute small', textContent: `${COLOR[ls[0].color][0].toUpperCase()}${COLOR[ls[0].color].slice(1)}. ${ls[0].op ? `${ls.length} variations` : moveText(ls[0].moves, ls[0].moves.length)}, ${learned} of ${ps.size} moves learned` })), del));
    }
    body.append(el('div', { className: 'btns' }, quiet('Choose openings', () => chooser(), 'strong'), quiet('Write my own line', () => build('w'))));

    // Backup
    const area = el('textarea', { id: 'backup', rows: 3, spellcheck: false, placeholder: 'Paste a backup here to restore it' });
    area.setAttribute('aria-label', 'Backup text');
    const msg = el('p', { className: 'mute small' });
    let checked = '';
    const restore = quiet('Restore', async () => {
      let d;
      try { d = JSON.parse(area.value); } catch { d = null; }
      if (!isBackup(d)) { msg.textContent = 'That is not a valid backup.'; return; }
      const next = normalise(d);
      if (checked !== area.value) {
        checked = area.value;
        restore.textContent = 'Yes, replace';
        msg.textContent = `This replaces everything here with ${next.lines.length} lines, ${Object.keys(next.cards).length} moves and ${Object.keys(next.puz.done).length} puzzles.`;
        return;
      }
      keepUndo();
      await swap(next, d.books);
    });
    const undo = readUndo();
    body.append(el('h2', { textContent: 'Backup' }),
      el('p', { className: 'mute small', textContent: enabled ? 'With sync on you rarely need this. A backup holds your usernames, lines, progress and books, so keep it to yourself. Games are not included.' : 'Your progress is saved in this browser by itself. Copy a backup now and then, or to move to another device. It holds your usernames, lines, progress and books, so keep it to yourself. Games are not included: import them again.' }), area,
      el('div', { className: 'btns' },
        quiet('Copy backup', async () => {
          area.value = await backupText();
          try { await navigator.clipboard.writeText(area.value); msg.textContent = 'Copied.'; } catch { area.select(); msg.textContent = 'Select the text and copy it.'; }
        }), restore,
        isBackup(undo) ? quiet('Undo last restore', async () => { dropUndo(); await swap(normalise(undo)); }) : null), msg);

    // Sources
    body.append(el('h2', { textContent: 'Privacy' }), el('p', { className: 'mute small', textContent: 'No tracking. The app only contacts Lichess and Chess.com, for your public games and for fresh puzzles, and the sync service if you sign in. Those sites see your IP address, as with any visit.' }), el('h2', { textContent: 'Made with' }), el('p', { className: 'mute small', textContent: 'Puzzles from the Lichess open database (public domain). Board: chessground. Rules: chess.js. Engine: Stockfish 10. Pieces: mpchess by Maxime Chupin. Free software under the GPL, version 3 or later.' }));
  });
}
