// Writes. Everything except "read" markers goes through RPC functions in the database,
// which enforce the rules, write the system trail and create notifications.
import { supabase } from '../lib/supabase.js';

// Database error → understandable message (RPCs raise Slovak texts already)
export function errText(error) {
  const msg = (error && error.message) || String(error || '');
  if (/fetch|network|failed to fetch/i.test(msg)) return 'Nedá sa spojiť so serverom. Skontroluj pripojenie a skús znova.';
  if (/JWT|jwt expired|not authenticated/i.test(msg)) return 'Prihlásenie vypršalo. Obnov stránku a prihlás sa znova.';
  return msg;
}

const call = async (fn, args) => {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(errText(error));
  return data;
};

export const postMessage = (topicId, taskUuid, body, mentionIds) =>
  call('post_message', { p_topic: topicId, p_task: taskUuid || null, p_body: body, p_mentions: mentionIds || [] });

export const createTopic = (projectId, name, componentId, memberIds) =>
  call('create_topic', { p_project: projectId, p_name: name, p_component: componentId || null, p_members: memberIds || [] });

export const addTopicMember = (topicId, userId) => call('add_topic_member', { p_topic: topicId, p_user: userId });
export const removeTopicMember = (topicId, userId) => call('remove_topic_member', { p_topic: topicId, p_user: userId });

// topic_reads: update first, insert when the row does not exist yet
// (an upsert would also try to update topic_id, which the grants do not allow)
export async function markTopicRead(topicId) {
  const now = new Date().toISOString();
  const { data, error } = await supabase.from('topic_reads').update({ last_read_at: now }).eq('topic_id', topicId).select('topic_id');
  if (error) { console.warn('topic_reads:', error.message); return; }
  if (data && data.length) return;
  const { error: e2 } = await supabase.from('topic_reads').insert({ topic_id: topicId, last_read_at: now });
  if (e2 && !/duplicate/i.test(e2.message)) console.warn('topic_reads:', e2.message);
}

// date → 'YYYY-MM-DD' in local time (the database column is a plain date)
export const toDbDate = d => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null);

export const createTask = (topicId, title, ownerId, dueDate, parentUuid, sourceMessageId) =>
  call('create_task', {
    p_topic: topicId, p_title: title, p_owner: ownerId, p_due: dueDate || null,
    p_parent: parentUuid || null, p_source_message: sourceMessageId || null,
  });

export const changeDue = (taskUuid, dueDate) => call('change_due', { p_task: taskUuid, p_due: dueDate || null });

// ✅ / „/hotovo“ by the owner → 'review' (or 'closed' when the owner also closes it)
export const markDone = (taskUuid, note) => call('mark_done', { p_task: taskUuid, p_note: note || null });

// Close by the assigner (or the topic founder). Throws { openSubtasks: n } when subtasks are still open.
export async function closeTask(taskUuid, note, closeSubtasks = false) {
  const { error } = await supabase.rpc('close_task', { p_task: taskUuid, p_note: note || null, p_close_subtasks: closeSubtasks });
  if (error) {
    const m = (error.message || '').match(/OPEN_SUBTASKS:(\d+)/);
    if (m) { const e = new Error('open subtasks'); e.openSubtasks = Number(m[1]); throw e; }
    throw new Error(errText(error));
  }
}

export const returnTask = (taskUuid, newOwnerId, reason) =>
  call('return_task', { p_task: taskUuid, p_new_owner: newOwnerId, p_reason: reason });
