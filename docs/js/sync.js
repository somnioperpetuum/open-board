// Keeps your devices together through a private Firebase project. No library: a few plain requests.
// Every device writes only its own copy and reads the others, so no device can overwrite another.
import { CONFIG } from './config.js';
import { app, persist, rebase, el, quiet, openSheet, closeSheet } from './core.js';
import { get, put, normalise, cleanBooks, today } from './store.js';
import { syncCards } from './repertoire.js';
import { mergeStates, mergeBooks, shared, stable } from './merge.js';
import { importGames } from './games.js';
import { todayScreen } from './session.js';

const KEY = 'openboard.sync';
export const enabled = !!(CONFIG.key && CONFIG.db);
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const write = (a) => { try { if (a) localStorage.setItem(KEY, JSON.stringify(a)); else localStorage.removeItem(KEY); } catch { /* blocked */ } };
let auth = enabled ? read() : null;
let token = { id: '', until: 0 };
export const signedIn = () => !!auth?.refresh;
export const status = { text: '', at: 0 };

async function request(url, options = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(url, { ...options, credentials: 'omit', signal: ctl.signal });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw Object.assign(new Error(data?.error?.message || data?.error || `HTTP ${res.status}`), { status: res.status });
    return data;
  } finally { clearTimeout(timer); }
}
const account = (what, body) => request(`https://identitytoolkit.googleapis.com/v1/accounts:${what}?key=${CONFIG.key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function explain(e) {
  const m = String(e.message);
  if (/INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND|INVALID_EMAIL|MISSING_PASSWORD/.test(m)) return 'Email or password is not right.';
  if (/TOO_MANY_ATTEMPTS/.test(m)) return 'Too many tries. Wait a few minutes.';
  if (/USER_DISABLED/.test(m)) return 'This account is switched off.';
  if (e.status === 401 || e.status === 403) return 'The database refused access.';
  return 'No connection. Your progress is safe here and will be sent later.';
}

async function idToken() {
  if (token.until > Date.now()) return token.id;
  const r = await request(`https://securetoken.googleapis.com/v1/token?key=${CONFIG.key}`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(auth.refresh)}`,
  }).catch((e) => {
    if (e.status === 400) { write(null); auth = null; e.out = true; } // password changed or account gone
    throw e;
  });
  token = { id: r.id_token, until: Date.now() + (Number(r.expires_in) - 120) * 1000 };
  if (r.refresh_token !== auth.refresh) { auth.refresh = r.refresh_token; write(auth); }
  return token.id;
}
const place = async (path) => `${CONFIG.db.replace(/\/$/, '')}/users/${encodeURIComponent(auth.uid)}${path}.json?auth=${await idToken()}`;

// ---------- the exchange ----------
let sent = ''; // what this device last wrote
async function push() {
  const data = shared(app.state);
  const books = await get('books', []);
  const now = stable([data, books]);
  if (now === sent) return;
  const body = JSON.stringify({ t: Date.now(), s: JSON.stringify({ ...data, books }) });
  await request(await place(`/${auth.dev}`), { method: 'PUT', body, keepalive: body.length < 60000 });
  sent = now;
}

// Returns true when something new arrived.
async function pull() {
  const all = await request(await place(''));
  let next = app.state;
  let books = await get('books', []);
  const before = stable([shared(next), books]);
  for (const [dev, copy] of Object.entries(all || {})) {
    if (dev === auth.dev) continue;
    let d;
    try { d = JSON.parse(copy.s); } catch { continue; }
    const other = normalise(d);
    next = mergeStates(next, other, today());
    books = mergeBooks(books, cleanBooks(d.books), next.gone);
  }
  if (stable([shared(next), books]) === before) return false;
  app.state = next;
  syncCards(app.state);
  rebase();
  await put('books', books);
  persist();
  return true;
}

let running = null;
export function sync() {
  if (!signedIn()) return Promise.resolve(false);
  running ||= (async () => {
    try {
      const news = await pull();
      await push();
      status.text = ''; status.at = Date.now();
      return news;
    } catch (e) {
      status.text = e.out ? 'Please sign in again.' : explain(e);
      return false;
    } finally { running = null; }
  })();
  return running;
}

let timer;
export function start() {
  if (!enabled) return;
  // A few seconds after each change, and whenever you leave or come back.
  app.onsave = () => { if (!signedIn()) return; clearTimeout(timer); timer = setTimeout(() => push().then(() => { status.text = ''; status.at = Date.now(); }).catch((e) => { status.text = explain(e); }), 4000); };
  const refresh = async () => { if (await sync() && app.mode === 'today' && !app.session) todayScreen(); };
  document.addEventListener('visibilitychange', () => {
    if (!signedIn()) return;
    if (document.visibilityState === 'visible') refresh();
    else push().catch(() => {});
  });
  addEventListener('online', refresh);
  refresh();
}

// ---------- signing in ----------
async function signIn(email, password) {
  const r = await account('signInWithPassword', { email, password, returnSecureToken: true });
  auth = { email: r.email, uid: r.localId, refresh: r.refreshToken, dev: read()?.dev || `d${Math.random().toString(36).slice(2, 10)}` };
  write(auth);
  token = { id: r.idToken, until: Date.now() + (Number(r.expiresIn) - 120) * 1000 };
  sent = '';
}

const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `at ${new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`; };

export function syncForm(done = () => {}) {
  if (signedIn()) {
    const line = el('p', { className: 'mute', textContent: `Signed in as ${auth.email}. ${status.text || (status.at ? `Synced ${ago(status.at)}.` : 'Syncing.')}` });
    return [line, el('div', { className: 'btns' },
      quiet('Sync now', async () => { line.textContent = 'Syncing.'; await sync(); line.textContent = status.text || `Signed in as ${auth?.email}. Synced just now.`; }),
      quiet('Sign out', () => { write(null); auth = null; token = { id: '', until: 0 }; done(); }))];
  }
  const email = el('input', { id: 'syncEmail', type: 'email', name: 'email', autocomplete: 'username', required: true });
  const pass = el('input', { id: 'syncPass', type: 'password', name: 'password', autocomplete: 'current-password', required: true });
  const msg = el('p', { className: 'mute small', textContent: status.text });
  const form = el('form', {},
    el('label', { className: 'field' }, el('span', { textContent: 'Email' }), email),
    el('label', { className: 'field' }, el('span', { textContent: 'Password' }), pass),
    el('div', { className: 'btns' }, el('button', { type: 'submit', className: 'quiet strong', textContent: 'Sign in' }),
      quiet('Forgot password', async () => {
        if (!email.value) { msg.textContent = 'Type your email first.'; return; }
        await account('sendOobCode', { requestType: 'PASSWORD_RESET', email: email.value.trim() }).catch(() => {});
        msg.textContent = 'If that account exists, a message is on its way.';
      })), msg);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.textContent = 'Signing in.';
    try { await signIn(email.value.trim(), pass.value); } catch (err) { msg.textContent = explain(err).replace(/ Your progress.*/, ''); return; }
    pass.value = '';
    msg.textContent = 'Bringing your progress over.';
    await sync();
    done(true);
  });
  return [el('p', { className: 'mute', textContent: 'Sign in on each device once. From then on your openings and progress are the same everywhere.' }), form];
}

export function openSync() {
  openSheet('Sync', (body) => body.append(...syncForm((ok) => {
    closeSheet();
    const { users, gameCount } = app.state;
    // A new device has your progress now, but not your games yet.
    if (ok && !gameCount && (users.lichess || users.chesscom)) importGames();
    else todayScreen();
  })));
}
