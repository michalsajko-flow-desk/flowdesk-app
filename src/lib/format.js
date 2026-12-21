// Pure helpers shared by the UI (dates, statuses, timeline grouping).

export const pad2 = n => String(n).padStart(2, '0');
export const timeOf = at => { const d = new Date(at); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };

export const DAYS = ['ne', 'po', 'ut', 'st', 'št', 'pi', 'so'];
export const fmtDate = d => `${DAYS[d.getDay()]} ${d.getDate()}. ${d.getMonth() + 1}.`;
// 'YYYY-MM-DD' from the database → 'pi 20. 11.' (local date, no timezone shift)
export const fmtDbDate = s => {
  if (!s) return null;
  const [y, m, d] = s.split('-').map(Number);
  return fmtDate(new Date(y, m - 1, d));
};

// Due-date token from the composer ('dnes', 'zajtra', 'pi', '20.11.') → Date or null
export function parseDueDate(tok) {
  const t = tok.toLowerCase();
  const d = new Date(); d.setHours(0, 0, 0, 0);
  if (t === 'dnes') return d;
  if (t === 'zajtra') { d.setDate(d.getDate() + 1); return d; }
  const idx = DAYS.indexOf(t === 'sr' ? 'st' : t);
  if (idx >= 0) { let delta = (idx - d.getDay() + 7) % 7; if (delta === 0) delta = 7; d.setDate(d.getDate() + delta); return d; }
  const m = t.match(/^(\d{1,2})\.(\d{1,2})\.?$/);
  if (m) return new Date(d.getFullYear(), Number(m[2]) - 1, Number(m[1]));
  return null;
}
export const parseDue = tok => { const d = parseDueDate(tok); return d ? fmtDate(d) : null; };

export const STATUS = {
  open: { label: 'Otvorená', cls: 'open' },
  review: { label: 'Na kontrolu', cls: 'review' },
  closed: { label: 'Uzavretá', cls: 'closed' },
  cancelled: { label: 'Zrušená', cls: 'cancelled' },
};
export const STATUS_ORDER = { review: 0, open: 1, closed: 2, cancelled: 3 };
// still being worked on (not closed, not cancelled)
export const isOpen = t => t.status === 'open' || t.status === 'review';
export const isDone = t => t.status === 'closed' || t.status === 'cancelled';
export const byKey = (a, b) => a.id.localeCompare(b.id, undefined, { numeric: true });

export const rootId = t => t.parentId || t.id;
export const childrenOf = (s, id) => Object.values(s.tasks).filter(t => t.parentId === id).sort(byKey);
// closer_id is maintained by the database (creator / parent owner / topic founder)
export const closerOf = t => t.closer;

export const plural = (n, one, few, many) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many);

/* ---------- timeline: day separators, grouping ---------- */
const DAYS_LONG = ['nedeľa', 'pondelok', 'utorok', 'streda', 'štvrtok', 'piatok', 'sobota'];
const sameDay = (a, b) => a.toDateString() === b.toDateString();
export function dayLabel(at) {
  const d = new Date(at); const today = new Date(); const yday = new Date(); yday.setDate(today.getDate() - 1);
  if (sameDay(d, today)) return 'Dnes';
  if (sameDay(d, yday)) return 'Včera';
  return `${DAYS_LONG[d.getDay()]} ${d.getDate()}. ${d.getMonth() + 1}.`;
}
const GROUP_MS = 5 * 60 * 1000;
const isNear = (a, b) => Math.abs(b.at - a.at) <= GROUP_MS;

// Status events stay visible; the rest are "minor" (termín, členovia, premenovanie…) and get bundled.
export const KEY_EVENTS = new Set(['review', 'closed', 'returned', 'cancelled', 'reopened']);
// Edits right after creation are already shown by the creation row (it shows the current title and due date).
const ABSORBED_AFTER_CREATE = new Set(['due_changed', 'renamed']);
const refOf = m => m.refId || m.taskId || null;

/*
 * Turns raw messages into rows of the main chat:
 *  - day separators (only for days that have something to show)
 *  - task creations by one author close together → one row
 *  - termín / premenovanie right after creation → hidden (the creation row shows the result)
 *  - closed / cancelled task → its whole history collapses into one summary row (expandable)
 *  - consecutive events of one task within 5 min → one row with steps (na kontrolu → uzavretá)
 *  - 2+ minor events in a row → one bundle row (expandable)
 *  - mode 'messages' → only people's messages
 * opts: { tasks: { [key]: task }, mode: 'all' | 'messages', focus: task key whose history stays expanded }
 */
export function buildTimeline(msgs, opts = {}) {
  const { tasks = {}, mode = 'all', focus = null } = opts;

  // 1) edits absorbed by the creation row
  const createdOf = {};
  for (const m of msgs) if (m.kind === 'created' && m.refId) createdOf[m.refId] = m;
  const absorbed = new Set();
  for (const m of msgs) {
    if (m.kind !== 'system' || !ABSORBED_AFTER_CREATE.has(m.event)) continue;
    const c = createdOf[refOf(m)];
    if (c && c.author === m.author && m.at >= c.at && m.at - c.at <= GROUP_MS) absorbed.add(m.id);
  }

  // 2) finished tasks: the last closing event stands for the whole history
  const finalOf = {};
  for (const m of msgs) {
    const ref = refOf(m);
    if (m.kind !== 'system' || !ref || !(m.event === 'closed' || m.event === 'cancelled')) continue;
    const t = tasks[ref];
    if (t && t.status === m.event) finalOf[ref] = m;
  }
  const history = {};
  const hidden = new Set();
  for (const m of msgs) {
    if (m.kind !== 'created' && m.kind !== 'system') continue;
    const ref = refOf(m);
    if (!ref || !finalOf[ref] || finalOf[ref] === m || ref === focus) continue;
    hidden.add(m.id);
    (history[ref] = history[ref] || []).push(m);
  }

  // 3) rows
  const rows = [];
  let lastDay = null;
  let prevMsg = null;
  const push = (m, row) => {
    const day = new Date(m.at).toDateString();
    if (day !== lastDay) { rows.push({ type: 'day', key: 'day-' + day, label: dayLabel(m.at) }); lastDay = day; prevMsg = null; }
    rows.push(row);
  };
  for (const m of msgs) {
    if (m.kind === 'msg') {
      const day = new Date(m.at).toDateString();
      const cont = !!(day === lastDay && prevMsg && prevMsg.author === m.author && isNear(prevMsg, m));
      push(m, { type: 'msg', key: m.id, m, cont });
      prevMsg = m;
      continue;
    }
    if (mode === 'messages' || hidden.has(m.id) || absorbed.has(m.id)) continue;   // hidden events don't break message grouping
    const last = rows[rows.length - 1];
    const sameDay = new Date(m.at).toDateString() === lastDay;
    if (m.kind === 'created') {
      if (sameDay && last && last.type === 'created' && last.author === m.author && isNear(last.items[last.items.length - 1], m)) last.items.push(m);
      else push(m, { type: 'created', key: m.id, author: m.author, items: [m] });
    } else {
      const ref = refOf(m);
      if (ref && finalOf[ref] === m && ref !== focus) {
        push(m, { type: 'summary', key: m.id, m, ref, history: history[ref] || [] });
      } else if (sameDay && ref && last && last.type === 'sys' && last.ref === ref && isNear(last.items[last.items.length - 1], m)) {
        last.items.push(m);
        last.minor = last.minor && !KEY_EVENTS.has(m.event);
      } else {
        push(m, { type: 'sys', key: m.id, ref, items: [m], minor: !KEY_EVENTS.has(m.event) });
      }
    }
    prevMsg = null;
  }

  // 4) bundle runs of minor events
  const out = [];
  for (let i = 0; i < rows.length;) {
    let j = i;
    while (j < rows.length && rows[j].type === 'sys' && rows[j].minor) j++;
    if (j - i >= 2) { out.push({ type: 'bundle', key: 'b-' + rows[i].key, rows: rows.slice(i, j) }); i = j; }
    else { out.push(rows[i]); i++; }
  }
  return out;
}

// "+ Pripraviť ponuku @Jana pi" / "@Jana + Pripraviť ponuku pi"
// → { title: 'Pripraviť ponuku', who: 'Jana', due: Date|null }  (who = first @name or null)
export function parseTaskLine(raw) {
  let text = raw.trim();
  const lead = text.match(/^((?:@[\p{L}]+\s+)+)\+\s*/u);
  if (lead) text = '+ ' + text.slice(lead[0].length) + ' ' + lead[1].trim();
  if (!text.startsWith('+')) return null;
  let body = text.slice(1).trim();
  let who = null;
  const m = body.match(/@([\p{L}]+)/u);
  if (m) { who = m[1]; body = body.replace(m[0], ' '); }
  const words = body.trim().split(/\s+/).filter(Boolean);
  let due = null;
  if (words.length > 1) { const d = parseDueDate(words[words.length - 1]); if (d) { due = d; words.pop(); } }
  return { title: words.join(' ').trim(), who, due };
}

// time for lists: "14:05" today, "včera 14:05", otherwise "3. 12. 14:05"
export function whenLabel(at) {
  const d = new Date(at); const now = new Date();
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return hm;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `včera ${hm}`;
  return `${d.getDate()}. ${d.getMonth() + 1}. ${hm}`;
}
