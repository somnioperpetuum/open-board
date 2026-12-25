import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeStates, mergeBooks, shared, stable } from '../docs/js/merge.js';
import { emptyState } from '../docs/js/store.js';

const line = (id, at, moves = ['e4', 'e5', 'Nf3'], extra = {}) => ({ id, at, color: 'w', name: id, moves, from: 'pick', ...extra });
const card = (at, reps, seen = true) => ({ san: 'e4', due: at, ivl: 1, ease: 2.5, reps, lapses: 0, seen, at });
const make = (f) => { const s = emptyState(); f(s); return s; };
const same = (x, y) => assert.equal(stable(shared(x)), stable(shared(y)));

const A = make((s) => {
  s.lines = [line('a', 10), line('both', 5, ['d4', 'd5', 'c4']), line('dead', 5, ['c4'])];
  s.cards = { k1: card(100, 1), k2: card(50, 4), k3: card(0, 0, false) };
  s.gone = { other: 99 };
  Object.assign(s.puz, { rating: 1500, at: 200, n: 2, done: { p: 0, q: 1 }, again: { p: { p: { id: 'p' }, card: card(1, 0) } }, themes: { fork: [1, 3] } });
  s.lessons = { l1: 5 }; s.days = { d: [1, 20] }; s.users.lichess = 'x';
});
const B = make((s) => {
  s.lines = [line('b', 11, ['e4', 'c5', 'c3']), line('both', 5, ['d4', 'd5', 'c4']), line('other', 50, ['Nf3'])];
  s.cards = { k1: card(200, 0), k2: card(40, 9), k3: card(7, 1) };
  s.gone = { dead: 6 };
  Object.assign(s.puz, { rating: 1300, at: 100, n: 5, done: { p: 2, r: 0 }, themes: { fork: [2, 2], pin: [1, 1] } });
  s.lessons = { l2: 6 }; s.days = { d: [2, 10], e: [1, 5] };
});

test('nothing practised is lost, and the last practice wins', () => {
  const m = mergeStates(A, B, '');
  assert.deepEqual(m.lines.map((l) => l.id).sort(), ['a', 'b', 'both']);
  assert.equal(m.cards.k1.at, 200);
  assert.equal(m.cards.k2.reps, 4);
  assert.equal(m.cards.k3.seen, true);
  assert.equal(m.puz.rating, 1500);
  assert.deepEqual(m.puz.done, { p: 2, q: 1, r: 0 });
  assert.deepEqual(m.puz.again, {});
  assert.deepEqual(m.puz.themes, { fork: [2, 3], pin: [1, 1] });
  assert.deepEqual(m.days, { d: [2, 20], e: [1, 5] });
  assert.deepEqual(Object.keys(m.lessons).sort(), ['l1', 'l2']);
});

test('order does not matter and repeating changes nothing', () => {
  const m = mergeStates(A, B, '');
  same(m, mergeStates(B, A, ''));
  same(m, mergeStates(m, B, ''));
  same(m, mergeStates(m, A, ''));
});

test('a line removed and chosen again later stays', () => {
  const removed = make((s) => { s.gone = { a: 50 }; });
  const back = make((s) => { s.lines = [line('a', 60)]; });
  assert.equal(mergeStates(removed, back, '').lines.length, 1);
  assert.equal(mergeStates(A, removed, '').lines.some((l) => l.id === 'a'), false);
});

test('books join by name and can be removed', () => {
  const x = [{ name: 'One', at: 5, lessons: [] }];
  const y = [{ name: 'Two', at: 6, lessons: [] }];
  assert.equal(mergeBooks(x, y, {}).length, 2);
  assert.equal(mergeBooks(x, y, { 'book:One': 9 }).length, 1);
});
