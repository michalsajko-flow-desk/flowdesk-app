// Writes. Everything except "read" markers goes through RPC functions in the database,
// which enforce the rules, write the system trail and create notifications.
import { supabase } from '../lib/supabase.js';
import { safeName } from '../lib/files.js';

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

// ---------- migration 006: projects, members, components, topics, tasks, messages, profile ----------
export const createProject = (name, prefix) => call('create_project', { p_name: name, p_prefix: prefix });
export const renameProject = (projectId, name) => call('rename_project', { p_project: projectId, p_name: name });
// → 'added' (existing account joined right away) | 'invited' (signs in later with the e-mail)
export const inviteMember = (projectId, email, name, role) =>
  call('invite_member', { p_project: projectId, p_email: email, p_name: name || null, p_role: role || 'member', p_color: null });
export const revokeInvite = (projectId, email) => call('revoke_invite', { p_project: projectId, p_email: email });
export const setMemberRole = (projectId, userId, role) => call('set_member_role', { p_project: projectId, p_user: userId, p_role: role });
export const removeProjectMember = (projectId, userId) => call('remove_project_member', { p_project: projectId, p_user: userId });

export const createComponent = (projectId, name) => call('create_component', { p_project: projectId, p_name: name });
export const renameComponent = (id, name) => call('rename_component', { p_component: id, p_name: name });
export const moveComponent = (id, dir) => call('move_component', { p_component: id, p_dir: dir });
export const deleteComponent = (id, moveTo) => call('delete_component', { p_component: id, p_move_to: moveTo || null });

export const updateTopic = (topicId, name, componentId) => call('update_topic', { p_topic: topicId, p_name: name, p_component: componentId || null });
export const archiveTopic = (topicId, archive) => call('archive_topic', { p_topic: topicId, p_archive: archive });
export const deleteTopic = (topicId, confirmName) => call('delete_topic', { p_topic: topicId, p_confirm: confirmName });

export const editMessage = (id, body) => call('edit_message', { p_message: id, p_body: body });
export const deleteMessage = id => call('delete_message', { p_message: id });

export const renameTask = (taskUuid, title) => call('rename_task', { p_task: taskUuid, p_title: title });
export const reassignTask = (taskUuid, newOwnerId, note, moveMySubtasks) =>
  call('reassign_task', { p_task: taskUuid, p_new_owner: newOwnerId, p_note: note || null, p_move_my_subtasks: !!moveMySubtasks });
export async function cancelTask(taskUuid, reason, cancelSubtasks = false) {
  const { error } = await supabase.rpc('cancel_task', { p_task: taskUuid, p_reason: reason, p_cancel_subtasks: cancelSubtasks });
  if (error) {
    const m = (error.message || '').match(/OPEN_SUBTASKS:(\d+)/);
    if (m) { const e = new Error('open subtasks'); e.openSubtasks = Number(m[1]); throw e; }
    throw new Error(errText(error));
  }
}
export const reopenTask = (taskUuid, reason) => call('reopen_task', { p_task: taskUuid, p_reason: reason });
export const withdrawReview = taskUuid => call('withdraw_review', { p_task: taskUuid });

export const updateProfile = (name, color) => call('update_profile', { p_name: name, p_color: color });

// ---------- migration 007: attachments ----------
const BUCKET = 'attachments';

// Uploads prepared files (lib/files.js prepareFile) and posts one message with them to the task chat.
// onStep(i, total) reports progress. If posting fails, the uploaded files are removed again.
export async function postFiles(topicId, taskUuid, body, mentionIds, items, onStep = () => {}) {
  const store = supabase.storage.from(BUCKET);
  const uploaded = [];
  const files = [];
  try {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      onStep(i + 1, items.length);
      const dir = `${topicId}/${it.id}/`;
      const path = dir + safeName(it.name);
      const { error } = await store.upload(path, it.file, { contentType: it.mime, upsert: false, cacheControl: '31536000' });
      if (error) throw new Error(`${it.name}: ${uploadErr(error)}`);
      uploaded.push(path);
      let thumb = null;
      if (it.thumb) {
        const { error: e2 } = await store.upload(dir + 'thumb.jpg', it.thumb, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' });
        if (!e2) { thumb = dir + 'thumb.jpg'; uploaded.push(thumb); }
      }
      files.push({ id: it.id, path, thumb, name: it.name, width: it.width || null, height: it.height || null });
    }
    return await call('post_files', { p_topic: topicId, p_task: taskUuid, p_body: body || '', p_mentions: mentionIds || [], p_files: files });
  } catch (e) {
    if (uploaded.length) store.remove(uploaded).catch(() => {});
    throw e;
  }
}

function uploadErr(error) {
  const m = (error && (error.message || error.error)) || '';
  if (/bucket not found/i.test(m)) return 'prílohy ešte nie sú zapnuté – v Supabase treba spustiť migráciu 007_prilohy.sql';
  if (/exceeded|too large|413/i.test(m)) return 'súbor je väčší ako 10 MB';
  if (/mime|type/i.test(m)) return 'tento typ súboru sa nedá priložiť';
  if (/row-level|security|403|unauthorized/i.test(m)) return 'do tejto témy nemôžeš nahrávať';
  return errText(error);
}

// after deleting own message: remove its files from storage (best effort – the database rows are gone already)
export async function removeFiles(files) {
  const paths = files.flatMap(f => [f.path, f.thumb].filter(Boolean));
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths).catch(() => {});
}

// Signed links (private bucket), cached until shortly before they expire.
const urlCache = new Map(); // key → { url, exp }
const TTL = 3600;
export async function signedUrls(paths, download = false) {
  const now = Date.now();
  const key = p => (download ? 'dl:' : '') + p;
  const need = [...new Set(paths)].filter(p => { const c = urlCache.get(key(p)); return !c || c.exp < now + 60000; });
  if (need.length) {
    const store = supabase.storage.from(BUCKET);
    if (download) {
      // one by one: the download name differs per file
      await Promise.all(need.map(async p => {
        const { data } = await store.createSignedUrl(p, TTL, { download: download === true ? true : download[p] || true });
        if (data && data.signedUrl) urlCache.set(key(p), { url: data.signedUrl, exp: now + TTL * 1000 });
      }));
    } else {
      const { data } = await store.createSignedUrls(need, TTL);
      for (const r of data || []) if (r.signedUrl) urlCache.set(key(r.path), { url: r.signedUrl, exp: now + TTL * 1000 });
    }
  }
  const out = {};
  for (const p of paths) { const c = urlCache.get(key(p)); if (c) out[p] = c.url; }
  return out;
}
