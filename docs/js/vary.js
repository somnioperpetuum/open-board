// Variations: the other side leaves your lines, and you find a sound answer.
// Real replies from your own games come first, then moves the engine finds reasonable.
import { Chess } from '../vendor/chess.js';
import { app, persist, text, actions, begin, wait, setBoard, play, chess, askMove, quiet, onward, inSession, tally } from './core.js';
import { analyse, chances, engine } from './engine.js';
import { posKey, syncCards, moveText } from './repertoire.js';
import { cellAt } from './games.js';
import { chooser, ideaFor } from './openings.js';

const ROUNDS = 4;
let lastKey = '';
const pickFrom = (a) => a[Math.floor(Math.random() * a.length)];
const sanOf = (fen, uci) => new Chess(fen).move(uci).san;

// Where the other side leaves your lines: { line, ply, san, met } or null.
async function surprise(lines, book) {
  const spots = [];
  for (const line of lines) {
    const c = new Chess();
    line.moves.forEach((m, ply) => {
      if (ply >= 3 && c.turn() !== line.color) spots.push({ line, ply, fen: c.fen() });
      c.move(m);
    });
  }
  const known = (s, san) => book.get(posKey(s.line.color, s.fen))?.has(san);
  const real = spots.flatMap((s) => Object.entries(cellAt(s.line.color, s.fen) || {}).filter(([san]) => !known(s, san)).map(([san, [n]]) => ({ ...s, san, met: n })))
    .filter((x) => `${x.fen}${x.san}` !== lastKey);
  if (real.length && Math.random() < 0.65) return pickFrom(real.sort((a, b) => b.met - a.met).slice(0, 8));
  for (let i = 0; i < 5 && spots.length; i++) {
    const s = pickFrom(spots);
    const top = await analyse(s.fen, { depth: 11, multipv: 6 });
    const ok = top.filter((l) => chances(top[0]) - chances(l) <= 9).map((l) => sanOf(s.fen, l.pv[0])).filter((san) => !known(s, san) && `${s.fen}${san}` !== lastKey);
    if (ok.length) return { ...s, san: pickFrom(ok), met: 0 };
  }
  return real[0] || null;
}

export async function vary({ op } = {}) {
  const live = begin('openings');
  const lines = app.state.lines.filter((l) => !op || l.op === op);
  if (!lines.length) { chooser(); return; }
  const line0 = pickFrom(lines);
  setBoard(null, line0.color);
  text('Variations', 'Looking for something that is not in your lines.', 'Variations');
  const book = new Map();
  for (const l of app.state.lines) {
    const c = new Chess();
    for (const m of l.moves) {
      const k = posKey(l.color, c.fen());
      if (!book.has(k)) book.set(k, new Set());
      book.get(k).add(m);
      c.move(m);
    }
  }
  let s = null;
  try { s = await surprise(lines.filter((l) => l.color === line0.color), book); } catch { /* handled below */ }
  if (!live()) return;
  if (!s) {
    text('No variation this time', engine.off ? 'The engine could not start on this visit, and it is needed here.' : 'Try again in a moment.');
    actions(onward('Openings', chooser));
    return;
  }
  const { line } = s;
  const { color } = line;
  lastKey = `${s.fen}${s.san}`;
  const them = color === 'w' ? 'Black' : 'White';
  setBoard(null, color);
  text(line.name.split(' · ')[0], 'Your usual moves.', `Variation · ${line.name.split(' · ')[0]}`);
  for (let i = 0; i < s.ply; i++) { await wait(260); if (!live()) return; play(line.moves[i]); }
  await wait(500);
  if (!live()) return;
  play(s.san);
  const idea = await ideaFor(line.moves);
  let sub = `${s.met ? `You met this in ${s.met} of your games.` : `Your line has ${line.moves[s.ply]} here.`} ${idea ? `Remember the plan. ${idea[color]}` : ''}`;
  let title = `${them} plays ${s.san}`;
  let sound = 0;
  let first = null; // your answer to the surprise

  for (let round = 0; round < ROUNDS; round++) {
    if (!live()) return;
    if (chess.isGameOver()) break;
    const fen = chess.fen();
    text(title, sub);
    const thinking = analyse(fen, { depth: 13, multipv: 4 });
    thinking.catch(() => {});
    let reply = null;
    const r = await askMove({
      live,
      hint: async () => (await thinking)[0].pv[0],
      extra: inSession() ? [] : [['Openings', () => chooser()]],
      judge: async (mv) => {
        const top = await thinking;
        const best = chances(top[0]);
        const bestSan = sanOf(fen, top[0].pv[0]);
        const same = top.find((l) => l.pv[0] === mv.lan);
        let after = null;
        if (!chess.isGameOver()) after = await analyse(chess.fen(), { depth: 12, multipv: 3 });
        const value = same ? chances(same) : after ? 100 - chances(after[0]) : 50;
        const loss = chess.isCheckmate() ? 0 : best - value;
        if (loss > 15) return { ok: false, title: 'Careful', sub: after?.[0] ? `After ${mv.san} there is ${sanOf(chess.fen(), after[0].pv[0])}. Look again.` : 'Look again.' };
        const near = after?.filter((l) => chances(after[0]) - chances(l) <= 6);
        reply = near?.length ? sanOf(chess.fen(), pickFrom(near).pv[0]) : null;
        if (round === 0) first = bestSan === mv.san || loss <= 5 ? mv.san : bestSan;
        return { ok: true, title: loss <= 4 ? 'Strong' : loss <= 9 ? 'Solid' : 'Playable', sub: loss <= 4 ? '' : `${bestSan} was ${loss <= 9 ? 'a little' : 'clearly'} better.` };
      },
    }).catch(() => null);
    if (!live()) return;
    if (!r) break; // engine gone
    if (r.clean) sound += 1;
    tally(r.clean);
    text(r.title, r.sub);
    actions();
    await wait(r.sub ? 1500 : 800);
    if (!live()) return;
    if (!reply) break;
    if (round < ROUNDS - 1) {
      play(reply);
      title = 'Your move';
      sub = `${them} played ${reply}.${r.sub ? ` Before that, ${r.sub}` : ''}`;
    }
  }

  const path = [...line.moves.slice(0, s.ply), s.san];
  text(sound >= ROUNDS - 1 ? 'You handled it' : 'Worth another look', `${sound} of ${ROUNDS} moves were sound at the first try.${first ? ` Against ${s.san}, ${first} is a good answer.` : ''}`);
  const learn = first && quiet('Add it to my lines', () => {
    app.state.lines.push({ id: Math.random().toString(36).slice(2), color, name: `${line.name.split(' · ')[0]} · ${s.san}`, moves: [...path, first], from: 'own', op: line.op, note: idea ? idea[color] : '' });
    syncCards(app.state);
    persist();
    text('Added', `${moveText([...path, first], path.length + 1)}. It will come up in your reviews.`);
    actions(onward('Another variation', () => vary({ op })), ['Openings', () => chooser()]);
  });
  actions(onward('Another variation', () => vary({ op })), learn, ['Openings', () => chooser()]);
}
