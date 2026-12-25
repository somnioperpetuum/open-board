// Study sessions: a short, mixed plan for today. Each step hands over to the next one.
import { app, persist, el, quiet, text, actions, begin, setBoard, openSheet, closeSheet } from './core.js';
import { get, today } from './store.js';
import { review, dueKeys, nextText } from './review.js';
import { vary } from './vary.js';
import { puzzles } from './puzzles.js';
import { lessons, miniatures, nextLesson } from './library.js';
import { chooser } from './openings.js';
import { openImport } from './games.js';
import { engine } from './engine.js';
import { enabled, signedIn, openSync } from './sync.js';

const LENGTHS = {
  short: { t: 'Short', min: 10, lines: 2, vary: 1, puzzles: 2, lesson: 0, mini: 0 },
  normal: { t: 'Normal', min: 20, lines: 3, vary: 1, puzzles: 4, lesson: 1, mini: 0 },
  long: { t: 'Long', min: 40, lines: 5, vary: 2, puzzles: 7, lesson: 1, mini: 1 },
};
const size = () => LENGTHS[app.state.length] || LENGTHS.normal;
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

async function plan() {
  const s = size();
  const due = dueKeys().size;
  const steps = [];
  if (due) steps.push({ t: 'Openings', n: Math.min(s.lines, app.state.lines.length), run: (n) => review({ lines: n }) });
  if (app.state.lines.length && !engine.off) for (let i = 0; i < s.vary; i++) steps.push({ t: 'Variation', n: 1, run: () => vary() });
  const lesson = s.lesson ? await nextLesson() : null;
  if (lesson) steps.push({ t: 'Lesson', n: 1, run: () => lessons(lesson.id), what: lesson.t });
  // The first puzzles follow the theme of the lesson.
  const themed = lesson?.th ? Math.min(2, s.puzzles) : 0;
  if (themed) steps.push({ t: 'Puzzles', n: themed, run: () => puzzles(lesson.th) });
  if (s.puzzles - themed) steps.push({ t: 'Puzzles', n: s.puzzles - themed, run: () => puzzles() });
  if (s.mini) steps.push({ t: 'Miniature', n: 1, run: () => miniatures() });
  return steps;
}

function describe(steps) {
  const n = (t) => steps.filter((x) => x.t === t).reduce((a, x) => a + x.n, 0);
  const lesson = steps.find((x) => x.what);
  return [n('Openings') && many(n('Openings'), 'opening line'), n('Variation') && many(n('Variation'), 'variation'), lesson && `the lesson “${lesson.what}”`,
    n('Puzzles') && many(n('Puzzles'), 'puzzle'), n('Miniature') && 'a miniature'].filter(Boolean).join(', ');
}

// ---------- today ----------
export async function todayScreen() {
  const live = begin('today');
  const { state } = app;
  setBoard(null, 'w');
  if (app.session) {
    text('Session paused', `You are at step ${app.session.i + 1} of ${app.session.steps.length}: ${app.session.steps[app.session.i].t.toLowerCase()}.`, 'Today');
    actions(quiet('Carry on', () => step(), 'strong'), ['New session', () => { app.session = null; todayScreen(); }]);
    return;
  }
  if (!state.lines.length) {
    text('What do you want to play?', 'Choose your openings, or bring in your games and I will find what you already play.', 'Open Board');
    actions(quiet('Choose my openings', () => chooser(), 'strong'), ['Import my games', openImport], enabled && !signedIn() && ['Sign in', openSync]);
    return;
  }
  const steps = await plan();
  if (!live()) return;
  const doneToday = state.days[today()]?.[0] || 0;
  const s = size();
  const what = describe(steps);
  text(doneToday ? 'Another session?' : 'Today’s session', `${what[0].toUpperCase()}${what.slice(1)}. About ${s.min} minutes.`, doneToday ? `Today · ${many(doneToday, 'session')} done` : 'Today');
  actions(quiet('Start', () => begin2(steps), 'strong'), ...Object.entries(LENGTHS).filter(([, l]) => l !== s).map(([k, l]) => [l.t, () => { state.length = k; persist(); todayScreen(); }]));
}

function begin2(steps) {
  app.session = { steps, i: 0, left: steps[0].n, start: Date.now(), ok: 0, all: 0 };
  step();
}

function step() {
  const s = app.session;
  if (!s) { todayScreen(); return; }
  s.active = true;
  paint();
  s.steps[s.i].run(s.left);
}

// Called by every mode when one item is finished.
export function advance(whole = false) {
  const s = app.session;
  if (!s) { todayScreen(); return; }
  s.left -= whole ? s.left : 1;
  if (s.left <= 0) {
    s.i += 1;
    if (s.i >= s.steps.length) { finish(); return; }
    s.left = s.steps[s.i].n;
  }
  step();
}
app.advance = advance;

export function paint() {
  const bar = document.getElementById('steps');
  const s = app.session?.active ? app.session : null;
  bar.replaceChildren(...(s ? s.steps.map((x, i) => el('i', { className: i < s.i ? 'done' : i === s.i ? 'now' : '', title: x.t })) : []));
  bar.hidden = !s;
}
app.paint = paint;

function finish() {
  const s = app.session;
  const minutes = Math.max(1, Math.round((Date.now() - s.start) / 60000));
  app.session = null;
  begin('today');
  setBoard(null, 'w');
  const d = (app.state.days[today()] ||= [0, 0]);
  d[0] += 1; d[1] += minutes;
  persist();
  const week = lastDays(7).filter((k) => app.state.days[k]).length;
  text('Session done', `${s.all ? `${s.ok} of ${s.all} right at the first try, in` : 'You took'} ${many(minutes, 'minute')}. ${week > 1 ? `You studied on ${week} of the last 7 days. ` : ''}${nextText()}`, 'Today');
  actions(['Another one', todayScreen], ['How it adds up', history], ['Openings', () => chooser()]);
}

export function lastDays(n) {
  return Array.from({ length: n }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - i); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; });
}

export function history() {
  openSheet('Your sessions', (body) => {
    const days = lastDays(28).reverse();
    const total = days.reduce((a, k) => a + (app.state.days[k]?.[1] || 0), 0);
    body.append(el('p', { className: 'mute', textContent: `${many(days.filter((k) => app.state.days[k]).length, 'day')} and ${many(total, 'minute')} in the last four weeks.` }),
      el('div', { className: 'days' }, ...days.map((k) => { const m = app.state.days[k]?.[1] || 0; return el('i', { className: m >= 30 ? 'd3' : m >= 12 ? 'd2' : m ? 'd1' : '', title: `${k}: ${many(m, 'minute')}` }); })),
      el('div', { className: 'btns' }, quiet('Close', closeSheet)));
  });
}
