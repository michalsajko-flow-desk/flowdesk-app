// node test/timeline.test.mjs – main chat grouping (scenario from the screenshot of „Testovacia tema“, 21. 12. 2026)
import assert from 'node:assert/strict';
import { buildTimeline } from '../src/lib/format.js';

const day = new Date(); day.setHours(0, 0, 0, 0);
const at = (h, m, s = 0) => day.getTime() + ((h * 60 + m) * 60 + s) * 1000;
let n = 0;
const msg = (author, h, m, text, taskId = null) => ({ id: 'm' + n++, kind: 'msg', author, at: at(h, m), text, taskId });
const created = (author, h, m, refId) => ({ id: 'c' + n++, kind: 'created', author, at: at(h, m), refId, taskId: null });
const sys = (author, h, m, event, refId, s = 0) => ({ id: 's' + n++, kind: 'system', author, at: at(h, m, s), event, refId, taskId: refId, text: event, short: refId ? event : null });

const tasks = {
  'PT-1': { id: 'PT-1', status: 'closed' },
  'PT-2': { id: 'PT-2', status: 'open' },
  'PT-3': { id: 'PT-3', status: 'closed' },
};
const msgs = [
  msg('S', 0, 40, 'Ahoj'),
  created('S', 0, 41, 'PT-1'),
  sys('S', 0, 41, 'due_changed', 'PT-1', 30),
  msg('S', 0, 42, 'Vyriesene', 'PT-1'),
  sys('S', 0, 42, 'closed', 'PT-1', 30),
  created('S', 11, 43, 'PT-2'),
  sys('S', 11, 44, 'renamed', 'PT-2'),
  sys('S', 11, 44, 'due_changed', 'PT-2', 10),
  sys('S', 12, 53, 'member_added', null),
  msg('S', 12, 53, '@Michal skuska notifikacie'),
  created('M', 12, 54, 'PT-3'),
  sys('S', 12, 55, 'review', 'PT-3'),
  sys('M', 12, 55, 'closed', 'PT-3', 20),
];

// default view
const rows = buildTimeline(msgs, { tasks });
const shape = rows.map(r => r.type + (r.ref ? ':' + r.ref : '') + (r.type === 'created' ? ':' + r.items[0].refId : ''));
assert.deepEqual(shape, ['day', 'msg', 'msg', 'summary:PT-1', 'created:PT-2', 'sys', 'msg', 'summary:PT-3']);
assert.equal(rows.find(r => r.ref === 'PT-1').history.length, 2, 'PT-1: vytvorenie + termín v histórii');
assert.equal(rows.find(r => r.ref === 'PT-3').history.length, 2, 'PT-3: vytvorenie + kontrola v histórii');
console.log('✓ zo 14 riadkov ostane', rows.length - 1, '(+ oddeľovač dňa); uzavreté úlohy zbalené, úpravy po vytvorení pohltené');

// "Ahoj" and "Vyriesene" from Samo within 5 min → grouped under one header (hidden events don't break it)
assert.equal(rows[2].cont, true);

// focus on a closed task → its history is shown in full
const focused = buildTimeline(msgs, { tasks, focus: 'PT-3' });
assert.ok(!focused.some(r => r.ref === 'PT-3' && r.type === 'summary'));
assert.ok(focused.some(r => r.type === 'sys' && r.ref === 'PT-3' && r.items.length === 2), 'kontrola → uzavretie v jednom riadku');
console.log('✓ fokus na úlohu ukáže celú históriu, nadväzujúce zmeny sú v jednom riadku');

// open task: on review + returned close together → one row with steps
const t2 = { 'PT-9': { id: 'PT-9', status: 'open' } };
const chain = buildTimeline([sys('A', 9, 0, 'review', 'PT-9'), sys('B', 9, 2, 'returned', 'PT-9')], { tasks: t2 });
assert.equal(chain.filter(r => r.type === 'sys').length, 1);
assert.equal(chain[1].minor, false);

// minor events in a row → bundle; a single one stays as is
const minor = buildTimeline([
  sys('A', 9, 0, 'due_changed', 'PT-9'), sys('A', 9, 30, 'member_added', null), sys('B', 10, 0, 'renamed', 'PT-9'),
  msg('A', 10, 5, 'ok'), sys('A', 10, 10, 'member_added', null),
], { tasks: t2 });
assert.deepEqual(minor.map(r => r.type), ['day', 'bundle', 'msg', 'sys']);
assert.equal(minor[1].rows.length, 3);
console.log('✓ drobné zmeny za sebou sa zbalia, jedna ostane viditeľná');

// "Len správy"
const only = buildTimeline(msgs, { tasks, mode: 'messages' });
assert.deepEqual(only.map(r => r.type), ['day', 'msg', 'msg', 'msg']);
console.log('✓ režim „Len správy“');

// a day separator only for days with something visible
const yday = { ...sys('A', 9, 0, 'member_added', null), at: at(9, 0) - 86400000 };
assert.equal(buildTimeline([yday, msg('A', 9, 0, 'x')], { mode: 'messages' }).filter(r => r.type === 'day').length, 1);
console.log('OK');
