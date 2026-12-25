// Your games: import from Lichess and Chess.com, opening statistics, repertoire suggestions,
// and puzzles made from your own mistakes.
import { Chess } from '../vendor/chess.js';
import { app, persist, el, quiet, text, actions, begin, setBoard, openSheet, closeSheet, pause } from './core.js';
import { get, put } from './store.js';
import { analyse, chances, engine } from './engine.js';
import { posKey, positionsOf, syncCards, mergeLines } from './repertoire.js';
import { todayScreen } from './session.js';
import { chooser, habits, sortLines } from './openings.js';

const LIMIT = 600; // newest games per site
const OPENING_PLIES = 14;
const LINE_PLIES = 12; // six moves each: enough to reach a sound position, short enough to remember

let stats = {}; // position -> { move: [games, points] }
export const ready = get('stats', {}).then((s) => { stats = s || {}; });
export const cellAt = (color, fen) => stats[posKey(color, fen)];

// ---------- download ----------
// Gives up when a site stays silent for 20 seconds, or when the import is cancelled.
let cancel;
async function request(url, headers) {
  const ctl = new AbortController();
  cancel?.signal.addEventListener('abort', () => ctl.abort());
  let timer;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(), 20000); };
  alive();
  const res = await fetch(url, { headers, signal: ctl.signal, credentials: 'omit' });
  return { res, alive, end: () => clearTimeout(timer) };
}
const refusal = (status, site, user) => new Error(
  status === 404 ? `${site} has no player called ${user}.`
    : status === 429 ? `${site} asks for a short break. Try again in a minute.`
      : `${site} did not answer. Try again later.`,
);

// Both return { games, whole }. whole = false means something was missing, so the next update starts over.
async function fromLichess(user, since, progress) {
  const { res, alive, end } = await request(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?max=${LIMIT}&opening=true&perfType=bullet,blitz,rapid,classical,correspondence${since ? `&since=${since + 1}` : ''}`, { Accept: 'application/x-ndjson' });
  if (!res.ok) { end(); throw refusal(res.status, 'Lichess', user); }
  const games = [];
  let whole = true;
  const add = (row) => {
    if (!row.trim()) return;
    try {
      const g = JSON.parse(row);
      if (typeof g.moves !== 'string' || !g.moves || (g.variant && g.variant !== 'standard')) return;
      const c = g.players.white.user?.id === user.toLowerCase() ? 'w' : 'b';
      const other = g.players[c === 'w' ? 'black' : 'white'];
      games.push({
        id: String(g.id), site: 'lichess', c, m: g.moves, o: String(g.opening?.name || ''), t: +g.createdAt || 0, p: String(g.speed),
        r: !g.winner ? 0.5 : (g.winner === 'white') === (c === 'w') ? 1 : 0,
        v: String(other.user?.name || (other.aiLevel ? 'Stockfish' : 'Anonymous')), url: `https://lichess.org/${encodeURIComponent(g.id)}`,
      });
    } catch { whole = false; }
  };
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      alive();
      buf += dec.decode(value, { stream: true });
      const rows = buf.split('\n');
      buf = rows.pop();
      rows.forEach(add);
      progress(games.length);
    }
    add(buf);
  } catch { whole = false; } // the connection broke: keep what arrived
  end();
  return { games, whole };
}

const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];
export const movesOfPgn = (pgn) => pgn.replace(/\[[^\]]*\]\s*/g, ' ').replace(/\{[^}]*\}/g, ' ')
  .replace(/\d+\.(\.\.)?/g, ' ').replace(/(1-0|0-1|1\/2-1\/2|\*)\s*$/, '').trim().split(/\s+/).filter(Boolean).join(' ');

async function getJson(url, user) {
  const { res, end } = await request(url);
  try {
    if (!res.ok) throw refusal(res.status, 'Chess.com', user);
    return await res.json();
  } finally { end(); }
}

async function fromChessCom(user, since, progress) {
  const { archives } = await getJson(`https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}/games/archives`, user);
  const months = (Array.isArray(archives) ? archives : []).filter((u) => /^https:\/\/api\.chess\.com\/pub\/player\/.+\/games\/\d{4}\/\d{2}$/.test(u)).reverse();
  const games = [];
  let whole = true;
  for (const month of months) {
    const [y, m] = month.split('/').slice(-2).map(Number);
    if (games.length >= LIMIT || (since && Date.UTC(y, m, 1) < since) || cancel?.signal.aborted) break;
    let list;
    try { list = (await getJson(month, user)).games.reverse(); } catch { whole = false; continue; }
    for (const g of list) {
      try {
        if (g.rules !== 'chess' || !g.pgn || g.end_time * 1000 <= since || /\[SetUp "1"\]/.test(g.pgn)) continue;
        const c = g.white.username.toLowerCase() === user.toLowerCase() ? 'w' : 'b';
        const [me, other] = c === 'w' ? [g.white, g.black] : [g.black, g.white];
        const moves = movesOfPgn(g.pgn);
        if (!moves) continue;
        const eco = String(g.eco || /\[ECOUrl "([^"]+)"/.exec(g.pgn)?.[1] || '').split('/').pop();
        games.push({
          id: String(g.url).split('/').pop(), site: 'chess.com', c, m: moves, t: g.end_time * 1000, p: String(g.time_class),
          o: eco.replace(/%[0-9A-F]{2}/gi, '').replace(/-\d.*$/, '').replace(/-/g, ' '),
          r: me.result === 'win' ? 1 : DRAWS.includes(me.result) ? 0.5 : 0, v: String(other.username), url: String(g.url),
        });
      } catch { whole = false; }
      if (games.length >= LIMIT) break;
    }
    progress(games.length);
  }
  return { games, whole };
}

// ---------- statistics ----------
async function buildStats(games) {
  const root = { fen: new Chess().fen(), next: new Map() };
  const all = Object.create(null);
  let n = 0;
  for (const g of games) {
    let node = root;
    for (const san of g.m.split(' ', OPENING_PLIES)) {
      let child = node.next.get(san);
      if (!child) {
        const c = new Chess(node.fen);
        try { c.move(san); } catch { break; }
        child = { fen: c.fen(), next: new Map() };
        node.next.set(san, child);
      }
      const cell = ((all[posKey(g.c, node.fen)] ||= Object.create(null))[san] ||= [0, 0]);
      cell[0] += 1; cell[1] += g.r;
      node = child;
    }
    if (++n % 25 === 0) await new Promise((r) => setTimeout(r));
  }
  for (const k of Object.keys(all)) {
    if (Object.values(all[k]).reduce((s, c) => s + c[0], 0) < 2) delete all[k];
  }
  return all;
}

// ---------- repertoire from your games ----------
async function suggest(color, games, step, book) {
  const mine = games.filter((g) => g.c === color);
  const lines = [];
  let improved = 0;
  const checked = new Map();

  // Your usual move, unless the engine says it costs too much.
  async function choose(fen, cell, ply) {
    // Shallow search undervalues sound but modest openings such as the Caro-Kann, so be lenient early on.
    const tolerance = ply < 8 ? 16 : 11;
    const key = posKey(color, fen);
    if (book.has(key)) return book.get(key); // what you chose comes first
    if (checked.has(key)) return checked.get(key);
    const ranked = Object.entries(cell).sort((a, b) => b[1][0] * (0.5 + b[1][1] / b[1][0]) - a[1][0] * (0.5 + a[1][1] / a[1][0]));
    let pick = ranked[0][0];
    step();
    try {
      const top = (await analyse(fen, { depth: 13, multipv: 3 }));
      const best = chances(top[0]);
      const value = async (san) => {
        const c = new Chess(fen);
        const m = c.move(san);
        const seen = top.find((l) => l.pv[0] === m.lan);
        return seen ? chances(seen) : 100 - chances((await analyse(c.fen(), { depth: 12 }))[0]);
      };
      let ok = null;
      for (const [san, [n]] of ranked.slice(0, 3)) {
        if (n >= 2 && best - (await value(san)) <= tolerance) { ok = san; break; }
      }
      if (!ok) { ok = new Chess(fen).move(top[0].pv[0]).san; improved += 1; }
      pick = ok;
    } catch { /* no engine: trust the habit */ }
    checked.set(key, pick);
    return pick;
  }

  async function walk(fen, moves, weight) {
    const cell = stats[posKey(color, fen)];
    const c = new Chess(fen);
    const keep = () => { const m = moves.slice(); while (m.length && (m.length % 2 === 1) !== (color === 'w')) m.pop(); if (m.length > 2) lines.push({ moves: m, weight }); };
    if (!cell || moves.length >= LINE_PLIES) return keep();
    if (c.turn() === color) {
      const san = await choose(fen, cell, moves.length);
      c.move(san);
      return walk(c.fen(), [...moves, san], weight);
    }
    const floor = Math.max(3, mine.length * 0.025);
    const replies = Object.entries(cell).filter(([, v]) => v[0] >= floor).sort((a, b) => b[1][0] - a[1][0]).slice(0, moves.length < 6 ? 4 : 2);
    if (!replies.length) return keep();
    for (const [san, [n]] of replies) {
      const d = new Chess(fen);
      d.move(san);
      await walk(d.fen(), [...moves, san], n);
    }
  }
  if (mine.length) await walk(new Chess().fen(), [], mine.length);

  // Drop duplicates and prefixes, keep the lines you meet most, and name them.
  const strs = new Set();
  const names = new Map();
  const out = lines.sort((a, b) => b.weight - a.weight).filter((l) => {
    const s = l.moves.join(' ');
    if ([...strs].some((t) => t.startsWith(s) || s.startsWith(t))) return false;
    strs.add(s);
    return true;
  }).slice(0, 8);
  for (const l of out) {
    let name = '';
    for (let k = l.moves.length; k >= 2 && !name; k--) {
      const pre = `${l.moves.slice(0, k).join(' ')} `;
      const count = Object.create(null);
      for (const g of mine) if (g.o && `${g.m} `.startsWith(pre)) count[g.o] = (count[g.o] || 0) + 1;
      name = Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    }
    l.name = name.replace(/: /, ' · ') || `1. ${l.moves.slice(0, 2).join(' ')}`;
    names.set(l.name, (names.get(l.name) || 0) + 1);
  }
  const seen = new Map();
  for (const l of out) {
    if (names.get(l.name) < 2) continue;
    seen.set(l.name, (seen.get(l.name) || 0) + 1);
    l.name += ` (${seen.get(l.name)})`;
  }
  return { lines: out.map((l) => ({ color, name: l.name, moves: l.moves, from: 'games' })), improved };
}

// ---------- import ----------
let importing = false;

export async function importGames() {
  if (importing) return;
  importing = true;
  closeSheet();
  pause();
  const live = begin('openings');
  setBoard();
  cancel = new AbortController();
  const stop = cancel;
  const say = (sub) => { if (live()) text('Reading your games', sub, 'Import'); };
  say('This takes a minute the first time.');
  actions(['Cancel', () => { stop.abort(); todayScreen(); }]);
  try {
    await runImport(live, say, stop.signal);
  } catch (e) {
    if (live() && !stop.signal.aborted) {
      text('The import stopped', 'Nothing was lost. Your lines and progress are as before.', 'Import');
      actions(['Try again', openImport], ['Back', todayScreen]);
    }
  } finally { importing = false; }
}

async function runImport(live, say, signal) {
  const users = { ...app.state.users };
  const since = { ...app.state.since };
  const last = await get('importedFor', {});
  const old = await get('games', []);
  const fresh = [];
  const notes = [];
  const same = {};
  for (const [site, key, label, load] of [['lichess', 'lichess', 'Lichess', fromLichess], ['chess.com', 'chesscom', 'Chess.com', fromChessCom]]) {
    same[site] = users[key] && last[key] === users[key].toLowerCase();
    if (!users[key]) continue;
    const from = same[site] && old.some((g) => g.site === site) ? since[key] || 0 : 0;
    try {
      const { games, whole } = await load(users[key], from, (n) => say(`${n} games from ${label}`));
      fresh.push(...games);
      same[site] = same[site] || games.length > 0;
      last[key] = users[key].toLowerCase();
      if (whole) since[key] = Math.max(from, ...games.map((g) => g.t));
      else { since[key] = 0; notes.push(`Some ${label} games are missing. Update again later.`); }
    } catch (e) {
      same[site] = true; // keep what we had
      notes.push(e instanceof TypeError || e.name === 'AbortError' ? `${label} could not be reached.` : e.message);
    }
    if (signal.aborted) return;
  }
  const map = new Map([...old.filter((g) => same[g.site]), ...fresh].map((g) => [g.site + g.id, g]));
  const games = [...map.values()].sort((a, b) => b.t - a.t).slice(0, LIMIT * 2);
  if (!games.length) {
    if (!live()) return;
    text('No games yet', notes.join(' ') || 'I found no standard games for that name.', 'Import');
    actions(['Try again', openImport], ['Back', todayScreen]);
    return;
  }
  await put('games', games);
  await put('importedFor', last);
  say(`Sorting ${games.length} games`);
  stats = await buildStats(games);
  await put('stats', stats);

  const { state } = app; // read again: other tabs or screens may have changed it
  state.since = since;
  state.gameCount = games.length;
  persist();
  const chosen = state.lines.some((l) => l.op);
  const known = chosen ? [] : await habits();
  let better = 0;
  if (chosen || !known.length) {
    let n = 0;
    better = await refine(() => { say(`Checking your openings with the engine: ${++n} positions`); if (signal.aborted) throw new Error('cancelled'); });
  }
  scan(24);
  if (!live()) return;
  const off = engine.off && 'The engine could not start, so moves were not checked.';
  if (known.length) {
    const say2 = { w: 'As White you mostly play the', be: 'Against 1.e4 it is the', bd: 'Against 1.d4 it is the' };
    text('Your games are in', [`${games.length} games.`, ...known.filter((h) => say2[h.group.id]).map((h) => `${say2[h.group.id]} ${h.opening.t}.`), off, ...notes].filter(Boolean).join(' '), 'Import');
    actions(quiet('Choose my openings', () => chooser(), 'strong'));
    return;
  }
  text('Your games are in', [`${games.length} games. The replies you meet most are now in your lines.`, better && `The engine improved ${better} of your usual moves.`, off, ...notes].filter(Boolean).join(' '), 'Import');
  actions(quiet('Start a session', todayScreen, 'strong'), ['My openings', () => chooser()]);
}

// Adds the replies you really meet to the openings you chose. Without a choice, it uses your habits.
let refining = false;
export async function refine(step = () => {}) {
  if (refining) return 0;
  refining = true;
  try {
    const games = await get('games', []);
    if (!games.length) return 0;
    const book = new Map();
    for (const l of app.state.lines) if (l.from !== 'games') for (const p of positionsOf(l)) book.set(p.key.slice(0, p.key.lastIndexOf('|')), p.san);
    const w = await suggest('w', games, step, book);
    const b = await suggest('b', games, step, book);
    const { state } = app;
    const picks = state.lines.filter((l) => l.op);
    const found = [...w.lines, ...b.lines].map((l) => {
      const like = (k) => picks.find((p) => p.color === l.color && p.moves.slice(0, k).every((m, i) => l.moves[i] === m));
      const near = like(4) || like(l.color === 'w' ? 3 : 2);
      return near ? { ...l, op: near.op, name: `${near.name.split(' · ')[0]} · ${l.moves.filter((_, i) => (i % 2 === 0) !== (l.color === 'w')).at(-1)}, from your games` } : l;
    });
    state.lines = mergeLines(state, found);
    sortLines();
    syncCards(state);
    persist();
    return w.improved + b.improved;
  } finally { refining = false; }
}

export function openImport() {
  openSheet('Your games', (body) => body.append(...importForm()));
}

export function importForm() {
  const field = (key, label) => el('label', { className: 'field' }, el('span', { textContent: label }),
    el('input', { id: `u-${key}`, value: app.state.users[key], placeholder: 'username', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, maxLength: 40, oninput: (e) => { app.state.users[key] = e.target.value.trim(); persist(); } }));
  const msg = el('p', { className: 'mute small' });
  return [
    el('p', { className: 'mute', textContent: 'Only public games are read, straight from your browser. No password needed.' }),
    field('lichess', 'Lichess'), field('chesscom', 'Chess.com'),
    el('div', { className: 'btns' }, quiet(app.state.gameCount ? 'Update my games' : 'Import', () => {
      const { users } = app.state;
      if (importing) { msg.textContent = 'An import is already running.'; return; }
      if (!users.lichess && !users.chesscom) { msg.textContent = 'Type at least one username.'; return; }
      importGames();
    }, 'strong')), msg,
  ];
}

// ---------- puzzles from your own mistakes ----------
export const scanState = { running: false, done: 0, of: 0 };

export async function scan(count = 24) {
  if (scanState.running || engine.off) return;
  scanState.running = true;
  const games = await get('games', []);
  const seen = new Set(await get('scanned', []));
  const order = { classical: 0, rapid: 0, correspondence: 0, daily: 0, blitz: 1, bullet: 2 };
  const todo = games.filter((g) => !seen.has(g.site + g.id) && g.m.length > 60)
    .sort((a, b) => (order[a.p] ?? 1) - (order[b.p] ?? 1) || b.t - a.t).slice(0, count);
  Object.assign(scanState, { done: 0, of: todo.length });
  try {
    for (const g of todo) {
      let found = [];
      try { found = await mistakes(g); } catch (e) { if (engine.off) throw e; }
      if (found.length) await put('own', [...found, ...await get('own', [])].slice(0, 400));
      seen.add(g.site + g.id);
      await put('scanned', [...seen]);
      scanState.done += 1;
    }
  } catch { /* engine unavailable: try again next time */ }
  scanState.running = false;
}

async function mistakes(g) {
  const c = new Chess();
  const moves = g.m.split(' ').slice(0, 90);
  const fens = [c.fen()];
  const lan = [];
  for (const san of moves) {
    try { lan.push(c.move(san).lan); } catch { break; }
    fens.push(c.fen());
  }
  const out = [];
  let after = null; // evaluation of the current position, carried over from the previous step
  for (let i = 6; i < lan.length && out.length < 3; i++) {
    const before = after ?? chances((await analyse(fens[i], { depth: 9 }))[0]);
    after = null;
    const over = new Chess(fens[i + 1]).isGameOver();
    if (over) break;
    after = chances((await analyse(fens[i + 1], { depth: 9 }))[0]);
    const mine = (i % 2 === 0) === (g.c === 'w');
    if (!mine || before < 40 || before - (100 - after) < 20) continue;
    // Looks like a mistake. Look deeper, and only keep it if there is one clear best move.
    const sol = [];
    const p = new Chess(fens[i]);
    for (let k = 0; k < 3; k++) {
      const top = await analyse(p.fen(), { depth: 14, multipv: 2 });
      const best = chances(top[0]);
      if (!top[0] || best < 55 || (top[1] && best - chances(top[1]) < 14)) break;
      if (k === 0 && top[0].pv[0] === lan[i]) break;
      sol.push(top[0].pv[0]);
      p.move(top[0].pv[0]);
      if (p.isGameOver() || !top[0].pv[1]) break;
      sol.push(top[0].pv[1]);
      p.move(top[0].pv[1]);
      if (p.isGameOver()) break;
    }
    if (sol.length % 2 === 0) sol.pop();
    if (!sol.length) continue;
    out.push({ id: `${g.site}-${g.id}-${i}`, fen: fens[i - 1], m: [lan[i - 1], ...sol].join(' '), played: moves[i], n: Math.floor(i / 2) + 1, v: g.v, t: g.t, url: g.url });
  }
  return out;
}
