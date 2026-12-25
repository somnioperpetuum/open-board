// Puzzles: your own mistakes first, then the Lichess library at your level.
import { Chess } from '../vendor/chess.js';
import { app, persist, el, text, actions, begin, setBoard, guide, safeUrl, inSession, onward, tally } from './core.js';
import { get, put } from './store.js';
import { fresh, grade } from './srs.js';
import { scan } from './games.js';

let pack; // bundled puzzles: [id, fen, moves, rating, themes, opening]
const bundled = () => (pack ||= fetch('data/puzzles.json').then((r) => r.json()).catch(() => { pack = null; return []; }));

const NAMES = {
  attackingF2F7: 'attack on f2 or f7', xRayAttack: 'x-ray', enPassant: 'en passant', hangingPiece: 'loose piece',
  crushing: '', advantage: '', equality: '', opening: '', middlegame: '', endgame: '', mate: '', short: '', long: '', veryLong: '', oneMove: '', master: '', masterVsMaster: '', superGM: '',
};
export const themeName = (t) => NAMES[t] ?? t.replace(/([A-Z0-9])/g, ' $1').toLowerCase();
const SKILLS = ['fork', 'pin', 'skewer', 'discoveredAttack', 'deflection', 'attraction', 'sacrifice', 'backRankMate', 'mateIn1', 'mateIn2', 'mateIn3', 'pawnEndgame', 'rookEndgame', 'promotion', 'defensiveMove', 'trappedPiece', 'quietMove', 'kingsideAttack'];

const rating = () => app.state.puz.rating || 1400;

// The skill you miss most often, once there is enough to go on.
export function weakest() {
  return Object.entries(app.state.puz.themes)
    .filter(([t, [ok, n]]) => SKILLS.includes(t) && n >= 4 && ok / n < 0.7)
    .sort((a, b) => a[1][0] / a[1][1] - b[1][0] / b[1][1])[0]?.[0];
}

const families = () => new Set(app.state.lines.map((l) => l.name.split(/ · |:| \(|,/)[0].trim().toLowerCase()));

// ---------- choosing the next puzzle ----------
let turn = 0;
async function pick(theme) {
  const { puz } = app.state;
  turn += 1;
  if (!theme) {
    const now = Date.now();
    const due = Object.entries(puz.again).find(([, a]) => a.card.due <= now);
    if (due) return { ...due[1].p, again: true };
    const own = (await get('own', [])).filter((p) => !(p.id in puz.done));
    if (own.length && turn % 2 === 1) return { ...own[0], own: true };
  }
  const lib = [...await bundled(), ...await get('lib', [])].filter((p) => !(p[0] in puz.done));
  let pool = theme ? lib.filter((p) => p[4].split(' ').includes(theme)) : lib;
  if (theme && !pool.length) {
    const extra = await download(theme, 1);
    pool = extra.filter((p) => !(p[0] in puz.done));
  }
  if (!pool.length) return null;
  const fam = families();
  const weak = weakest();
  const best = pool.map((p) => {
    let d = Math.abs(p[3] - (rating() + 25)) + Math.random() * 90;
    if (p[5] && [...fam].some((f) => f.length > 3 && p[5].toLowerCase().startsWith(f))) d -= 110;
    if (weak && p[4].includes(weak)) d -= 70;
    return [d, p];
  }).sort((a, b) => a[0] - b[0])[0][1];
  return { id: best[0], fen: `${best[1]} 0 1`, m: best[2], r: best[3], th: best[4], o: best[5] };
}

// Fresh puzzles from Lichess, kept for offline use.
async function download(angle, count) {
  const got = [];
  const level = rating() < 1100 ? 'easiest' : rating() < 1350 ? 'easier' : rating() < 1700 ? 'normal' : rating() < 2000 ? 'harder' : 'hardest';
  for (let i = 0; i < count; i++) {
    try {
      const res = await fetch(`https://lichess.org/api/puzzle/next?difficulty=${level}${angle ? `&angle=${angle}` : ''}`, { credentials: 'omit', signal: AbortSignal.timeout?.(10000) });
      if (!res.ok) break;
      const { game, puzzle } = await res.json();
      const c = new Chess();
      const moves = game.pgn.split(' ');
      const last = moves.pop();
      for (const m of moves) c.move(m);
      const fen = c.fen().split(' ').slice(0, 4).join(' ');
      got.push([puzzle.id, fen, [c.move(last).lan, ...puzzle.solution].join(' '), puzzle.rating, puzzle.themes.join(' '), '']);
    } catch { break; }
    if (i < count - 1) await new Promise((r) => setTimeout(r, 1500));
  }
  if (got.length) {
    const lib = await get('lib', []);
    const have = new Set(lib.map((p) => p[0]));
    await put('lib', [...got.filter((p) => !have.has(p[0])), ...lib].slice(0, 500));
  }
  return got;
}

// ---------- playing ----------
export async function puzzles(theme) {
  if (typeof theme !== 'string') theme = undefined;
  const live = begin('puzzles');
  setBoard();
  text('One moment', '', 'Puzzles');
  const p = await pick(theme);
  if (!live()) return;
  if (!p && inSession()) { app.advance(true); return; }
  if (!p) {
    text('No more puzzles', theme ? 'You have solved every one of these I have here.' : 'Connect to the internet to get fresh ones.', 'Puzzles');
    actions(theme && ['All puzzles', () => puzzles()], !theme && ['Try again', () => puzzles()]);
    return;
  }
  let moves;
  try {
    const c = new Chess(p.fen);
    moves = p.m.split(' ').map((u) => c.move(u).san);
  } catch { // not playable: drop it for good
    delete app.state.puz.again[p.id];
    app.state.puz.done[p.id] = 0;
    persist();
    return puzzles(theme);
  }
  const side = p.fen.split(' ')[1] === 'w' ? 'b' : 'w';
  const colour = side === 'w' ? 'White' : 'Black';
  const mine = !!p.n; // made from one of your games
  const sub = mine ? `From your game${p.v ? ` against ${p.v}` : ''}, move ${p.n}.${p.again ? ' Once more.' : ''}` : p.again ? 'You missed this one before.' : '';
  const ctx = theme ? `Practice · ${themeName(theme)}` : mine ? 'Puzzle · your own game' : `Puzzle · ${rating()}`;
  text(`${colour} to move`, sub, ctx);
  const res = await guide({ fen: p.fen, moves, side, from: 1, title: `${colour} to move`, sub, live });
  if (!res) return;

  score(p, res.clean);
  tally(res.clean);
  const themes = (p.th || '').split(' ').map(themeName).filter(Boolean).slice(0, 3).join(', ');
  const bits = [res.note, p.played && `In the game you played ${p.played}.`, themes && `${themes[0].toUpperCase()}${themes.slice(1)}.`, !res.clean && 'It will come back.'];
  text(res.clean ? 'Solved' : 'Solved with help', bits.filter(Boolean).join(' '), theme || mine ? ctx : `Puzzle · ${rating()}`);
  const href = mine ? safeUrl(p.url) : `https://lichess.org/training/${encodeURIComponent(p.id)}`;
  actions(onward('Next', () => puzzles(theme)), href && el('a', { className: 'quiet', href, target: '_blank', rel: 'noopener', textContent: 'See on the web' }), theme && !inSession() && ['All puzzles', () => puzzles()]);
  if (!theme && app.state.puz.n % 5 === 0) { download(null, 3); if (app.state.gameCount) scan(6); }
}

function score(p, ok) {
  const { puz } = app.state;
  puz.at = Date.now();
  if (p.again) {
    if (!puz.again[p.id]) return; // changed in another tab
    grade(puz.again[p.id].card, ok);
    if (puz.again[p.id].card.reps >= 3) { delete puz.again[p.id]; puz.done[p.id] = 2; }
  } else {
    puz.done[p.id] = ok ? 1 : 0;
    puz.n += 1;
    if (p.r) {
      const expected = 1 / (1 + 10 ** ((p.r - rating()) / 400));
      puz.rating = Math.round(rating() + (puz.n < 30 ? 40 : 20) * ((ok ? 1 : 0) - expected));
    }
    for (const t of (p.th || '').split(' ')) {
      if (!SKILLS.includes(t)) continue;
      const s = (puz.themes[t] ||= [0, 0]);
      s[0] += ok ? 1 : 0; s[1] += 1;
    }
    if (!ok) {
      const { own, again, ...keep } = p;
      puz.again[p.id] = { p: keep, card: grade(fresh(''), false) };
    }
  }
  persist();
}

