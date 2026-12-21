// Maps database rows into the shape the UI was built around in the prototype.
// Pure – no network – so it can be tested with plain Node.
import { fmtDbDate, timeOf } from '../lib/format.js';

export const NO_COMPONENT = '__none';

function systemText(meta, t, actorName, nameOf) {
  const label = t ? `${t.id} ${t.title}` : '';
  switch (meta.event) {
    case 'closed': return `✔ ${label} uzavretá${meta.applause ? ' 👏' : ''} · ${actorName}${meta.note ? ` – „${meta.note}“` : ''}`;
    case 'review': return `${label} → na kontrolu · ${actorName}${meta.note ? ` – „${meta.note}“` : ''}`;
    case 'returned': return `↩ ${t ? t.id : ''} vrátená (${nameOf(meta.to)}): „${meta.reason}“ · ${actorName}`;
    case 'due_changed': return `${label}: termín ${fmtDbDate(meta.to) || 'zrušený'}${meta.from ? ` (predtým ${fmtDbDate(meta.from)})` : ''} · ${actorName}`;
    case 'member_added': return `${actorName} pridal(a) do témy: ${nameOf(meta.user)}`;
    case 'member_removed': return `${nameOf(meta.user)} už nie je členom témy · ${actorName}`;
    case 'topic_renamed': return `${actorName} premenoval(a) tému: ${meta.from} → ${meta.to}`;
    case 'topic_moved': return `${actorName} presunul(a) tému do komponentu ${meta.to || 'Bez komponentu'}`;
    case 'topic_archived': return `${actorName} archivoval(a) tému`;
    case 'topic_restored': return `${actorName} obnovil(a) tému z archívu`;
    case 'renamed': return `${t ? t.id : ''} premenovaná: „${meta.from}“ → „${meta.to}“ · ${actorName}`;
    case 'cancelled': return `${label} zrušená: „${meta.reason}“ · ${actorName}`;
    case 'reopened': return `${label} znovu otvorená: „${meta.reason}“ · ${actorName}`;
    case 'withdrawn': return `${label} stiahnutá z kontroly · ${actorName}`;
    case 'handed_over': return `${actorName} odovzdal(a) ${t ? t.id : ''} → ${nameOf(meta.to)}${meta.note ? ` – „${meta.note}“` : ''}`;
    case 'reassigned': return `${actorName} preradil(a) ${t ? t.id : ''}: ${nameOf(meta.from)} → ${nameOf(meta.to)}${meta.note ? ` – „${meta.note}“` : ''}`;
    default: return `${meta.event || 'udalosť'} · ${actorName}`;
  }
}

// Same event without the task reference – the UI shows the task as a chip in front of it.
function systemShort(meta, actorName, nameOf) {
  const note = meta.note ? ` – „${meta.note}“` : '';
  switch (meta.event) {
    case 'closed': return `uzavretá${meta.applause ? ' 👏' : ''} · ${actorName}${note}`;
    case 'review': return `na kontrolu · ${actorName}${note}`;
    case 'returned': return `vrátená → ${nameOf(meta.to)}: „${meta.reason}“ · ${actorName}`;
    case 'due_changed': return `termín ${fmtDbDate(meta.to) || 'zrušený'}${meta.from ? ` (predtým ${fmtDbDate(meta.from)})` : ''} · ${actorName}`;
    case 'renamed': return `premenovaná na „${meta.to}“ · ${actorName}`;
    case 'cancelled': return `zrušená: „${meta.reason}“ · ${actorName}`;
    case 'reopened': return `znovu otvorená: „${meta.reason}“ · ${actorName}`;
    case 'withdrawn': return `stiahnutá z kontroly · ${actorName}`;
    case 'handed_over': return `odovzdaná → ${nameOf(meta.to)} · ${actorName}${note}`;
    case 'reassigned': return `preradená: ${nameOf(meta.from)} → ${nameOf(meta.to)} · ${actorName}${note}`;
    default: return null;
  }
}

function notifText(n, t, actorName, topicName, nameOf) {
  const label = t ? `${t.id} ${t.title}` : '';
  switch (n.type) {
    case 'mention': return `${actorName} ťa označil(a) v ${t ? t.id : topicName}`;
    case 'assigned': return `${actorName} ti priradil(a) ${label}`;
    case 'task_message': return `Nová správa v ${label}`;
    case 'review': return `${actorName} posiela na kontrolu ${label}`;
    case 'returned': return `${actorName} ti vrátil(a) ${t ? t.id : ''}: ${n.body || ''}`;
    case 'closed': return `👏 ${actorName} uzavrel(a) ${label}`;
    case 'due_changed': return `${actorName} zmenil(a) termín ${label}`;
    case 'cancelled': return `${actorName} zrušil(a) ${label}: ${n.body || ''}`;
    case 'reopened': return `${actorName} znovu otvoril(a) ${label}: ${n.body || ''}`;
    case 'withdrawn': return `${actorName} stiahol/stiahla z kontroly ${label}`;
    case 'reassigned':
      if (t && t.owner === n.userId) return `${actorName} ti odovzdal(a) ${label}${n.body ? ` – ${n.body}` : ''}`;
      return `${actorName} odovzdal(a) ${label}${t ? ` → ${nameOf(t.owner)}` : ''}${n.body ? ` – ${n.body}` : ''}`;
    default: return `${actorName}: ${n.body || n.type}`;
  }
}

export function mapData(raw, meId) {
  const people = {};
  for (const p of raw.profiles) people[p.id] = { id: p.id, name: p.display_name, email: p.email, color: p.color };
  const nameOf = id => (people[id] ? people[id].name : 'Neznámy');

  const projectMembers = (raw.projectMembers || []).map(m => ({ projectId: m.project_id, userId: m.user_id, role: m.role }));
  const projects = raw.projects.map(p => ({
    id: p.id, name: p.name, key_prefix: p.key_prefix,
    role: (projectMembers.find(m => m.projectId === p.id && m.userId === meId) || {}).role || 'member',
  }));
  // first project = default; the workspace switches between projects
  const project = projects[0] || null;
  const invites = (raw.invites || []).map(i => ({ email: i.email, projectId: i.project_id, name: i.display_name, color: i.color, role: i.role }));

  // components carry their project; „Bez komponentu“ is a virtual group per project
  const components = raw.components.map(c => ({ id: c.id, projectId: c.project_id, name: c.name, sort: c.sort }));
  for (const p of projects) {
    if (raw.topics.some(t => t.project_id === p.id && !t.component_id)) components.push({ id: NO_COMPONENT, projectId: p.id, name: 'Bez komponentu', virtual: true });
  }

  const topics = {};
  for (const t of raw.topics) {
    topics[t.id] = {
      id: t.id, name: t.name, projectId: t.project_id, componentId: t.component_id || NO_COMPONENT, founder: t.founder_id,
      archived: !!t.archived_at, members: [], joinedAt: 0, lastReadAt: 0,
    };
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
      cancelReason: t.cancel_reason || null, cancelledBy: t.cancelled_by || null,
      applause: t.applause, closeNote: t.close_note, closedBy: t.closed_by,
      reviewAt: t.review_at ? new Date(t.review_at).getTime() : null,
      closedAt: t.closed_at ? new Date(t.closed_at).getTime() : null,
    };
  }

  // attachments grouped by message, in upload order
  const filesOf = {};
  for (const a of raw.attachments || []) {
    (filesOf[a.message_id] = filesOf[a.message_id] || []).push({
      id: a.id, path: a.path, thumb: a.thumb_path, name: a.name, mime: a.mime, size: Number(a.size) || 0,
      width: a.width, height: a.height, by: a.created_by,
    });
  }

  const messages = raw.messages.map(m => {
    const at = new Date(m.created_at).getTime();
    const base = { id: m.id, topicId: m.topic_id, author: m.author_id, at, time: timeOf(at), taskId: m.task_id ? keyOf[m.task_id] || null : null };
    if (m.kind === 'task_created') return { ...base, kind: 'created', text: '', refId: m.ref_task_id ? keyOf[m.ref_task_id] : null };
    if (m.kind === 'system') {
      const ref = m.ref_task_id ? tasks[keyOf[m.ref_task_id]] : null;
      const meta = m.meta || {};
      return {
        ...base, kind: 'system', event: meta.event, refId: ref ? ref.id : null,
        text: systemText(meta, ref, nameOf(m.author_id), nameOf),
        short: ref ? systemShort(meta, nameOf(m.author_id), nameOf) : null,
      };
    }
    return { ...base, kind: 'msg', text: m.body, edited: !!m.edited_at, deleted: !!m.deleted_at, files: m.deleted_at ? [] : filesOf[m.id] || [] };
  });

  const notifications = raw.notifications.map(n => {
    const t = n.task_id ? tasks[keyOf[n.task_id]] : null;
    const at = new Date(n.created_at).getTime();
    return {
      id: n.id, userId: n.user_id, topicId: n.topic_id, taskId: t ? t.id : null, silent: n.silent,
      read: !!n.read_at, at, time: timeOf(at),
      text: notifText(n, t, nameOf(n.actor_id), topics[n.topic_id] ? topics[n.topic_id].name : '', nameOf),
    };
  }).reverse(); // oldest first, like the prototype

  return { people, project, projects, projectMembers, invites, components, topics, tasks, messages, notifications, me: meId };
}

