// Loads everything the signed-in user may see (RLS filters it in the database).
import { supabase } from '../lib/supabase.js';
import { mapData } from './map.js';

const must = ({ data, error }, what) => {
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
};

export async function fetchAll() {
  const [profiles, projects, projectMembers, invites, components, topics, members, tasks, messages, notifications, reads, attachments] = await Promise.all([
    supabase.from('profiles').select('id, email, display_name, color'),
    supabase.from('projects').select('id, name, key_prefix').order('created_at'),
    supabase.from('project_members').select('project_id, user_id, role'),
    // RLS: only admins see their project's pending invites (others get an empty list)
    supabase.from('project_invites').select('email, project_id, display_name, color, role, created_at').order('created_at'),
    supabase.from('components').select('id, project_id, name, sort').order('sort'),
    supabase.from('topics').select('id, project_id, component_id, name, founder_id, created_at, archived_at').order('created_at'),
    supabase.from('topic_members').select('topic_id, user_id, added_at'),
    supabase.from('tasks').select('*'),
    supabase.from('messages').select('id, topic_id, task_id, ref_task_id, author_id, kind, body, meta, created_at, edited_at, deleted_at').order('created_at').limit(5000),
    supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(200),
    supabase.from('topic_reads').select('topic_id, last_read_at'),
    // migration 007; before it runs the table is missing → no attachments, the app still works
    supabase.from('attachments').select('id, message_id, topic_id, path, thumb_path, name, mime, size, width, height, created_by, created_at').order('created_at').limit(5000),
  ]);
  return {
    profiles: must(profiles, 'profily'),
    projects: must(projects, 'projekty'),
    projectMembers: must(projectMembers, 'členovia projektu'),
    invites: invites.error ? [] : invites.data,
    components: must(components, 'komponenty'),
    topics: must(topics, 'témy'),
    members: must(members, 'členovia tém'),
    tasks: must(tasks, 'úlohy'),
    messages: must(messages, 'správy'),
    notifications: must(notifications, 'notifikácie'),
    reads: must(reads, 'prečítané témy'),
    attachments: attachments.error ? [] : attachments.data,
  };
}

export async function loadAll(meId) {
  return mapData(await fetchAll(), meId);
}

export async function markNotificationsRead(ids) {
  if (!ids.length) return;
  const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids);
  if (error) console.warn('notifikácie:', error.message);
}
