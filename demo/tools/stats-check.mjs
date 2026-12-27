// Checks the counting of the personal page (src/stats.js) on made-up results. node tools/stats-check.mjs
import assert from 'node:assert/strict';
import { daily, dayOf, games, lately, missed, records, seconds, sum, trend, weeks } from '../src/stats.js';
import { points } from '../src/points.js';

const DAY = 86400000, NOW = Date.parse('2026-12-27T10:00:00Z');
const r = (at, more) => ({ at, area: 'א', mode: 'training', level: null, hit: 1, seconds: 20, camera: 'day', craft: 'plane', game: null, distance: null, ...more });
const many = (n, days, hits, more) => Array.from({ length: n }, (_, i) => r(NOW - days * DAY + i * 1000, { hit: i < hits ? 1 : 0, ...more }));
const game = (days, hits, more) => many(5, days, hits, { mode: 'game', game: NOW - days * DAY, ...more });
const challenge = (days, more) => many(5, days, 5, { mode: 'daily', game: (dayOf(NOW) - days) * DAY, ...more });

assert.deepEqual(sum([r(1, { seconds: 10 }), r(2, { seconds: 40 }), r(3, { hit: 0, seconds: 900 })]), { n: 3, hits: 2, percent: 67, time: 25 }, 'the mean over the hits only');
assert.equal(sum(many(3, 0, 0)).time, null);
assert.deepEqual([null, 1.2, 59.6, 119.6, 125].map(seconds), ['–', 'שנייה אחת', '60 שניות', '2:00 דקות', '2:05 דקות']);
assert.equal(dayOf(Date.parse('2026-12-26T22:30:00Z')), dayOf(NOW), 'after midnight in Israel');

const span = (n, step = 1) => Array.from({ length: n }, (_, i) => many(4, i * step, 2)).flat();
assert.equal(trend(span(1)).points.length, 0);
assert.deepEqual([trend(span(14)).weeks, trend(span(14)).points.length, trend(span(14)).points[0].n], [false, 14, 4]);
assert.deepEqual([trend(span(15)).weeks, trend(span(15)).points.map((p) => p.n)], [true, [28, 28, 4]], '27.12.2026 is a Sunday: a new week');
assert.equal(trend(span(40, 7)).points.length, 14);

const mixed = [...game(3, 5, { seconds: 10 }), ...game(2, 4, { seconds: 6 }), ...game(1, 5, { seconds: 5 }).slice(0, 4), ...challenge(0, { seconds: 30 })];
assert.deepEqual(games(mixed).map((g) => [g.mode, g.hits]), [['daily', 5], ['game', 4], ['game', 5]], 'a game that was left is out');
assert.equal(games(mixed)[2].points, 5 * points({ hit: 1, time: 10 }));
assert.equal(records(mixed).game.hits, 5);
assert.equal(records(mixed).fastest.seconds, 5);
assert.equal(records(mixed).longest, 9);
assert.deepEqual(records(many(3, 0, 0)), { game: null, fastest: null, longest: 0 });
assert.equal(games([...challenge(0), ...challenge(0).map((x) => ({ ...x, at: x.at + 9000 }))])[0].hits, 5, 'played in two browsers');

assert.equal(weeks([...many(9, 1, 9), ...many(10, 8, 5)], NOW), null);
const w = weeks([...many(10, 6, 9, { seconds: 30 }), ...many(10, 7, 5), ...many(10, 14, 0)], NOW);
assert.deepEqual([w.now.percent, w.before.percent, w.percent, w.time], [90, 50, 1, -1]);

assert.equal(lately(many(19, 0, 19)), null);
assert.equal(lately([...many(30, 9, 6), ...many(10, 0, 8)]), 1);
assert.equal(lately([...many(30, 9, 30), ...many(10, 0, 5)]), -1);
assert.equal(lately([...many(30, 9, 24), ...many(10, 0, 9)]), 0);
assert.equal(lately([...many(30, 9, 30), ...many(10, 0, 10, { seconds: 12 })]), 1, 'the same hits, faster');

assert.deepEqual(daily([...challenge(1), ...challenge(2), ...challenge(4)], NOW), { row: 2, points: 5 * points({ hit: 1, time: 20 }) }, 'today is still open');
assert.equal(daily([...challenge(0), ...challenge(1)], NOW).row, 2);
assert.equal(daily(challenge(2), NOW).row, 0);
assert.equal(daily(mixed.slice(0, 5), NOW), null);
assert.equal(missed(many(2, 0, 0, { distance: 9 })), null);
assert.equal(missed([10, 20, 90].map((distance) => r(1, { hit: 0, distance }))), 40);
console.log('all passed');
