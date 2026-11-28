import assert from 'node:assert/strict';
import { parseTaskLine, fmtDate } from '../src/lib/format.js';
const p = s => { const r = parseTaskLine(s); return r && { ...r, due: r.due ? fmtDate(r.due) : null }; };
const fri = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); let x = (5 - d.getDay() + 7) % 7; if (!x) x = 7; d.setDate(d.getDate() + x); return fmtDate(d); })();
assert.deepEqual(p('+ Pripraviť ponuku @Jana pi'), { title: 'Pripraviť ponuku', who: 'Jana', due: fri });
assert.deepEqual(p('@Jana + Pripraviť ponuku pi'), { title: 'Pripraviť ponuku', who: 'Jana', due: fri });
assert.deepEqual(p('@Jana  +Pripraviť ponuku'), { title: 'Pripraviť ponuku', who: 'Jana', due: null });
assert.deepEqual(p('+ Ponuka'), { title: 'Ponuka', who: null, due: null });           // single word is a title, not a date
assert.equal(p('+ Export 20.12.').due.endsWith('20. 12.'), true);
assert.equal(p('+ @Peter').title, '');                                                  // title missing → caller warns
assert.equal(p('Ahoj @Jana'), null);
assert.equal(p('+ Ťažká úloha @Ľubo dnes').who, 'Ľubo');
console.log('OK');
