// Maps database rows into the shape the UI was built around in the prototype.
// Pure – no network – so it can be tested with plain Node.
import { fmtDbDate, timeOf } from '../lib/format.js';

const NO_COMPONENT = '__none';

function systemText(meta, t, actorName, nameOf) {
  const label = t ? `${t.id} ${t.title}` : '';
  switch (meta.event) {
    case 'closed': return `✔ ${label} uzavretá${meta.applause ? ' 👏' : ''} · ${actorName}${meta.note ? ` – „${meta.note}“` : ''}`;
    case 'review': return `${label} → na kontrolu · ${actorName}${meta.note ? ` – „${meta.note}“` : ''}`;
    case 'returned': return `↩ ${t ? t.id : ''} vrátená (${nameOf(meta.to)}): „${meta.reason}“ · ${actorName}`;
    case 'due_changed': return `${label}: termín ${fmtDbDate(meta.to) || 'zrušený'}${meta.from ? ` (predtým ${fmtDbDate(meta.from)})` : ''} · ${actorName}`;
    case 'member_added': return `${actorName} pridal(a) do témy: ${nameOf(meta.user)}`;
    case 'member_removed': return `${nameOf(meta.user)} už nie je členom témy · ${actorName}`;
    default: return `${meta.event || 'udalosť'} · ${actorName}`;
  }
}

function notifText(n, t, actorName, topicName) {
  const label = t ? `${t.id} ${t.title}` : '';
  switch (n.type) {
    case 'mention': return `${actorName} ťa označil(a) v ${t ? t.id : topicName}`;
    case 'assigned': return `${actorName} ti priradil(a) ${label}`;
    case 'task_message': return `Nová správa v ${label}`;
    case 'review': return `${actorName} posiela na kontrolu ${label}`;
    case 'returned': return `${actorName} ti vrátil(a) ${t ? t.id : ''}: ${n.body || ''}`;
    case 'closed': return `👏 ${actorName} uzavrel(a) ${label}`;
    case 'due_changed': return `${actorName} zmenil(a) termín ${label}`;
    default: return `${actorName}: ${n.body || n.type}`;
  }
}

export function mapData(raw, meId) {
  const people = {};
  for (const p of raw.profiles) people[p.id] = { id: p.id, name: p.display_name, email: p.email, color: p.color };
  const nameOf = id => (people[id] ? people[id].name : 'Neznámy');

  const project = raw.projects[0] || null;

  const components = raw.components.map(c => ({ id: c.id, name: c.name }));
  if (raw.topics.some(t => !t.component_id)) components.push({ id: NO_COMPONENT, name: 'Bez komponentu' });

  const topics = {};
  for (const t of raw.topics) {
    topics[t.id] = { id: t.id, name: t.name, componentId: t.component_id || NO_COMPONENT, founder: t.founder_id, members: [], joinedAt: 0, lastReadAt: 0 };
  }
  for (const m of raw.members.slice().sort((a, b) => (a.added_at < b.added_at ? -1 : 1))) {
    if (!topics[m.topic_id]) continue;
    topics[m.topic_id].members.push(m.user_id);
    if (m.user_id === meId) topics[m.topic_id].joinedAt = new Date(m.added_at).getTime();
  }
  for (const r of raw.reads || []) {
    if (topics[r.topic_id]) topics[r.topic_id].lastReadAt = new Date(r.last_read_at).getTime();
  }

  // task id in the UI = its key (FD-12); keep the uuid for later writes
  const keyOf = {};
  for (const t of raw.tasks) keyOf[t.id] = t.key;
  const tasks = {};
  for (const t of raw.tasks) {
    tasks[t.key] = {
      id: t.key, uuid: t.id, topicId: t.topic_id, title: t.title,
      owner: t.owner_id, creator: t.creator_id, closer: t.closer_id,
      status: t.status, due: fmtDbDate(t.due_date), dueDate: t.due_date,
      parentId: t.parent_id ? keyOf[t.parent_id] : null, color: t.color,
      returnReason: t.status === 'open' ? t.return_reason : null, returnedBy: t.returned_by,
      applause: t.applause, closeNote: t.close_note, closedBy: t.closed_by,
      reviewAt: t.review_at ? new Date(t.review_at).getTime() : null,
      closedAt: t.closed_at ? new Date(t.closed_at).getTime() : null,
    };
  }

  const messages = raw.messages.map(m => {
    const at = new Date(m.created_at).getTime();
    const base = { id: m.id, topicId: m.topic_id, author: m.author_id, at, time: timeOf(at), taskId: m.task_id ? keyOf[m.task_id] || null : null };
    if (m.kind === 'task_created') return { ...base, kind: 'created', text: '', refId: m.ref_task_id ? keyOf[m.ref_task_id] : null };
    if (m.kind === 'system') {
      const ref = m.ref_task_id ? tasks[keyOf[m.ref_task_id]] : null;
      return { ...base, kind: 'system', event: m.meta.event, text: systemText(m.meta || {}, ref, nameOf(m.author_id), nameOf) };
    }
    return { ...base, kind: 'msg', text: m.body };
  });

  const notifications = raw.notifications.map(n => {
    const t = n.task_id ? tasks[keyOf[n.task_id]] : null;
    const at = new Date(n.created_at).getTime();
    return {
      id: n.id, userId: n.user_id, topicId: n.topic_id, taskId: t ? t.id : null, silent: n.silent,
      read: !!n.read_at, at, time: timeOf(at),
      text: notifText(n, t, nameOf(n.actor_id), topics[n.topic_id] ? topics[n.topic_id].name : ''),
    };
  }).reverse(); // oldest first, like the prototype

  return { people, project, components, topics, tasks, messages, notifications, me: meId };
}

