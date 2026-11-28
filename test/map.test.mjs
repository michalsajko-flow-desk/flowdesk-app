// node test/map.test.mjs <json files...> – checks mapData on real query output from local Postgres
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { mapData } from '../src/api/map.js';
import { buildTimeline } from '../src/lib/format.js';

for (const f of process.argv.slice(2)) {
  const raw = JSON.parse(readFileSync(f, 'utf8'));
  const d = mapData(raw, raw.me);
  assert.ok(d.people[raw.me], 'me has a profile');
  assert.ok(d.project && d.project.key_prefix === 'FD');
  for (const t of Object.values(d.tasks)) {
    assert.match(t.id, /^FD-\d+(\.\d+)?$/);
    if (t.parentId) assert.ok(d.tasks[t.parentId], `parent of ${t.id} present`);
    assert.ok(d.topics[t.topicId], `topic of ${t.id} present`);
    assert.ok(d.topics[t.topicId].members.includes(t.owner), `owner of ${t.id} is member`);
  }
  for (const m of d.messages) {
    assert.ok(d.topics[m.topicId]);
    if (m.kind === 'created') assert.ok(d.tasks[m.refId], 'created → task');
    if (m.kind === 'system') assert.ok(m.text && !m.text.includes('undefined'), m.text);
    if (m.taskId) assert.ok(d.tasks[m.taskId], 'msg task present');
  }
  for (const n of d.notifications) { assert.equal(n.userId, raw.me); assert.ok(!n.text.includes('undefined'), n.text); }
  const rows = Object.values(d.topics).flatMap(tp => buildTimeline(d.messages.filter(m => m.topicId === tp.id)));
  if (process.env.VERBOSE) console.log(`\n== ${f}: ${d.people[raw.me].name} | témy: ${Object.values(d.topics).map(t => t.name).join(', ')}`);
  if (process.env.VERBOSE) console.log('úlohy:', Object.values(d.tasks).map(t => `${t.id}[${t.status}${t.returnReason ? ' ↩' : ''}${t.due ? ' ' + t.due : ''}]`).join(' '));
  if (process.env.VERBOSE) console.log('systém:', d.messages.filter(m => m.kind === 'system').map(m => m.text).join(' || '));
  if (process.env.VERBOSE) console.log('notifikácie:', d.notifications.map(n => n.text).join(' || '));
  if (process.env.VERBOSE) console.log('riadky timeline:', rows.map(r => r.type).join(','));
}
console.log('OK');
