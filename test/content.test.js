// Every bundled line must be legal, and every note must sit on a move the learner plays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Chess } from '../docs/vendor/chess.js';
import { positionsOf } from '../docs/js/repertoire.js';
import { fresh, grade } from '../docs/js/srs.js';
import { stamp } from '../tools/stamp.js';

const data = (n) => JSON.parse(readFileSync(new URL(`../docs/data/${n}.json`, import.meta.url)));

test('lessons and miniatures are legal', () => {
  const { stages, lessons } = data('lessons');
  const ids = new Set();
  for (const l of [...lessons, ...data('miniatures')]) {
    assert.ok(!ids.has(l.id), `duplicate id ${l.id}`);
    ids.add(l.id);
    if (l.st) assert.ok(stages.some((s) => s.id === l.st), l.id);
    const c = l.fen ? new Chess(l.fen) : new Chess();
    l.m.split(' ').forEach((san, i) => {
      if (i === (l.f || 0) || l.n?.[i]) assert.equal(c.turn(), l.s, `${l.id} ply ${i}`);
      if (i >= (l.f || 0)) for (const a of l.a?.[i] || []) { c.move(a); c.undo(); }
      assert.equal(c.move(san).san, san, `${l.id} ply ${i}`);
    });
  }
});

test('puzzles are legal', () => {
  for (const [id, fen, moves] of data('puzzles')) {
    const c = new Chess(`${fen} 0 1`);
    for (const m of moves.split(' ')) assert.ok(c.move(m), id);
  }
});

test('opening ideas start with legal moves', () => {
  for (const i of data('ideas')) { const c = new Chess(); i.m.split(' ').forEach((m) => c.move(m)); assert.ok(i.w && i.b && i.a, i.t); }
});

test('openings: every variation is legal, short, ends on your move and never contradicts itself', () => {
  const { groups, openings } = data('openings');
  for (const o of openings) {
    const color = o.g[0] === 'w' ? 'w' : 'b';
    assert.ok(groups.some((g) => g.id === o.g), o.id);
    new Chess(); o.b.split(' ').reduce((c, m) => { c.move(m); return c; }, new Chess());
    const book = new Map();
    for (const [name, line, note] of o.l) {
      const moves = line.split(' ');
      assert.ok(moves.length <= 12 && note, `${o.id} ${name}`);
      assert.equal(moves.length % 2 === 1, color === 'w', `${o.id} ${name}`);
      for (const p of positionsOf({ color, moves })) {
        const pos = p.key.slice(0, p.key.lastIndexOf('|'));
        assert.equal(book.get(pos) || p.san, p.san, `${o.id} ${name}`);
        book.set(pos, p.san);
      }
    }
  }
});

test('spaced repetition grows on success and resets on a miss', () => {
  const c = fresh('e4');
  assert.deepEqual([grade(c, true).ivl, grade(c, true).ivl], [1, 3]);
  assert.ok(grade(c, true).ivl > 3);
  assert.equal(grade(c, false).ivl, 0);
  assert.equal(c.reps, 0);
});

test('sw.js is stamped (run: npm run stamp)', () => {
  assert.equal(readFileSync(new URL('../docs/sw.js', import.meta.url), 'utf8'), stamp());
});
