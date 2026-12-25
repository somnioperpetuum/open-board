// Everything stays on this device: small state in localStorage, games and puzzles in IndexedDB.
// Nothing read from storage or from a backup is trusted: it is checked piece by piece first.
import { Chess } from '../vendor/chess.js';

export const KEY = 'openboard.v1';

export function emptyState() {
  return {
    v: 1, lines: [], cards: {}, newToday: { day: '', n: 0 },
    users: { lichess: '', chesscom: '' }, since: {}, gameCount: 0,
    puz: { rating: 0, n: 0, done: {}, again: {}, themes: {} },
    mini: {}, lessons: {}, days: {}, gone: {}, length: 'normal',
  };
}

// ---------- checking ----------
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const num = (x, d = 0) => (Number.isFinite(x) ? x : d);
const str = (x, max = 200) => (typeof x === 'string' ? x.slice(0, max) : '');
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);

// Keeps the entries that `check` accepts. `check` returns the cleaned value, or undefined to drop it.
function cleanMap(x, check, max = 20000) {
  const out = {};
  if (!isObj(x)) return out;
  for (const [k, v] of Object.entries(x).slice(0, max)) {
    if (UNSAFE.has(k)) continue;
    const c = check(v);
    if (c !== undefined) out[k] = c;
  }
  return out;
}

export function legalLine(moves, fen) {
  if (!Array.isArray(moves) || !moves.length || moves.length > 400) return false;
  try {
    const c = fen ? new Chess(fen) : new Chess();
    for (const m of moves) { if (typeof m !== 'string') return false; c.move(m); }
    return true;
  } catch { return false; }
}

const cleanCard = (c) => (isObj(c) ? {
  san: str(c.san, 12), due: num(c.due), ivl: num(c.ivl), ease: Math.min(3, Math.max(1.3, num(c.ease, 2.5))),
  reps: num(c.reps), lapses: num(c.lapses), seen: !!c.seen, at: num(c.at),
} : undefined);

function cleanAgain(a) {
  if (!isObj(a) || !isObj(a.p) || !isObj(a.card)) return undefined;
  const { p } = a;
  if (typeof p.fen !== 'string' || typeof p.m !== 'string' || !legalLine(p.m.split(' '), p.fen)) return undefined;
  const q = { id: str(p.id), fen: str(p.fen), m: p.m };
  if (Number.isFinite(p.r)) q.r = p.r;
  if (Number.isFinite(p.n)) q.n = p.n;
  for (const k of ['th', 'o', 'played', 'v', 'url']) if (typeof p[k] === 'string') q[k] = str(p[k]);
  return { p: q, card: cleanCard(a.card) };
}

export function normalise(d) {
  const e = emptyState();
  if (!isObj(d)) return e;
  const stamp = (v) => (Number.isFinite(v) ? v : undefined);
  const puz = isObj(d.puz) ? d.puz : {};
  const lines = (Array.isArray(d.lines) ? d.lines : []).slice(0, 500)
    .filter((l) => isObj(l) && (l.color === 'w' || l.color === 'b') && legalLine(l.moves))
    .map((l) => ({ id: str(l.id, 90) || Math.random().toString(36).slice(2), color: l.color, name: str(l.name) || 'Line', moves: l.moves, from: ['games', 'pick', 'own'].includes(l.from) ? l.from : 'own', ...(Number.isFinite(l.at) ? { at: l.at } : {}), ...(typeof l.op === 'string' ? { op: str(l.op, 40) } : {}), ...(typeof l.note === 'string' ? { note: str(l.note, 300) } : {}) }));
  return {
    ...e,
    lines,
    cards: cleanMap(d.cards, cleanCard),
    newToday: { day: str(d.newToday?.day, 12), n: num(d.newToday?.n) },
    users: { lichess: str(d.users?.lichess, 40), chesscom: str(d.users?.chesscom, 40) },
    since: cleanMap(d.since, stamp),
    gameCount: num(d.gameCount),
    puz: {
      rating: Math.min(3200, Math.max(0, num(puz.rating))), n: num(puz.n),
      at: num(puz.at),
      done: cleanMap(puz.done, (v) => (v === 2 ? 2 : v ? 1 : 0)),
      again: cleanMap(puz.again, cleanAgain, 500),
      themes: cleanMap(puz.themes, (v) => (Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1]) ? [v[0], v[1]] : undefined)),
    },
    mini: cleanMap(d.mini, stamp),
    lessons: cleanMap(d.lessons, stamp),
    days: cleanMap(d.days, (v) => (Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1]) ? [v[0], v[1]] : undefined)),
    gone: cleanMap(d.gone, (v) => (Number.isFinite(v) && v > Date.now() - 180 * 864e5 ? v : undefined)),
    length: ['short', 'normal', 'long'].includes(d.length) ? d.length : 'normal',
  };
}

export const cleanBooks = (books) => (Array.isArray(books) ? books : []).filter((b) => isObj(b) && typeof b.name === 'string' && Array.isArray(b.lessons)
  && b.lessons.every((l) => isObj(l) && typeof l.t === 'string' && typeof l.i === 'string' && typeof l.m === 'string' && (l.s === 'w' || l.s === 'b') && legalLine(l.m.split(' '), l.fen)));

export const isBackup = (d) => isObj(d) && d.v === 1 && Array.isArray(d.lines);

// ---------- localStorage ----------
export const trouble = { storage: () => {} };

export function load() {
  let raw;
  try { raw = localStorage.getItem(KEY); } catch { return emptyState(); }
  if (!raw) return emptyState();
  try {
    const d = JSON.parse(raw);
    if (isBackup(d)) return normalise(d);
  } catch { /* fall through */ }
  // Unreadable: keep a copy before anything overwrites it.
  try { localStorage.setItem(`${KEY}.damaged`, raw); } catch { /* full */ }
  return emptyState();
}

export function save(state) {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch { trouble.storage(); return false; }
}
export const keepUndo = () => { try { localStorage.setItem(`${KEY}.undo`, localStorage.getItem(KEY) || ''); } catch { /* full */ } };
export const readUndo = () => { try { return JSON.parse(localStorage.getItem(`${KEY}.undo`)); } catch { return null; } };
export const dropUndo = () => { try { localStorage.removeItem(`${KEY}.undo`); } catch { /* blocked */ } };

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

// ---------- IndexedDB, as a tiny key-value store ----------
const within = (ms, p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('Storage did not answer')), ms))]);
let db;
function open() {
  db ||= within(3000, new Promise((ok, no) => {
    const r = indexedDB.open('openboard', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  }));
  return db;
}
const memory = new Map(); // used when the database is blocked, so the session still works

export async function get(key, fallback) {
  if (memory.has(key)) return memory.get(key);
  try {
    const d = await open();
    return await within(5000, new Promise((ok, no) => {
      const r = d.transaction('kv').objectStore('kv').get(key);
      r.onsuccess = () => ok(r.result === undefined ? fallback : r.result);
      r.onerror = () => no(r.error);
    }));
  } catch { return fallback; }
}
export async function put(key, value) {
  try {
    const d = await open();
    await within(10000, new Promise((ok, no) => {
      const t = d.transaction('kv', 'readwrite');
      t.objectStore('kv').put(value, key);
      t.oncomplete = ok;
      t.onerror = () => no(t.error);
      t.onabort = () => no(t.error);
    }));
    memory.delete(key);
    return true;
  } catch { memory.set(key, value); return false; }
}
