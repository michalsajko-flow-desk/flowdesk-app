import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSession, signOut } from './hooks/useSession.js';
import { markNotificationsRead } from './api/load.js';
import {
  postMessage, createTopic, addTopicMember, removeTopicMember, markTopicRead, createTask, changeDue, toDbDate, markDone, closeTask, returnTask,
  createProject, renameProject, inviteMember, revokeInvite, setMemberRole, removeProjectMember,
  createComponent, renameComponent, moveComponent, deleteComponent, updateTopic, archiveTopic, deleteTopic,
  editMessage, deleteMessage, renameTask, reassignTask, cancelTask, reopenTask, withdrawReview, updateProfile,
  postFiles, removeFiles,
} from './api/actions.js';
import { useViewportVars } from './hooks/useViewportVars.js';
import { useLiveData } from './hooks/useLiveData.js';
import { isConfigured } from './lib/supabase.js';
import { uname, projectPeople } from './lib/people.js';
import { STATUS_ORDER, byKey, rootId, childrenOf, closerOf, plural, buildTimeline, parseTaskLine, whenLabel, isOpen, isDone } from './lib/format.js';
import { Avatar, StatusPill, StatusDot, Icon, RichText, Modal } from './components/ui.jsx';
import Composer from './components/Composer.jsx';
import { FileList, PhotoViewer } from './components/Files.jsx';
import { TopicModal, MembersModal, ReturnModal, TopicEditModal, DeleteTopicModal, TextModal, ReassignModal } from './components/modals.jsx';
import { ProjectModal, NewProjectModal, ProfileModal } from './components/settings.jsx';
import Login from './Login.jsx';
import { APP_NAME, APP_INITIAL } from './lib/brand.js';

// Writes are switched on phase by phase (all go through RPC functions):
const CAN_MESSAGE = true;   // phase 2: messages, @mentions, topics, members
const CAN_TASKS = true;     // phase 3: + task / subtask, due date
const CAN_STATES = true;    // phase 4: done, close, return
const SOON = { tasks: 'Vytváranie úloh príde vo fáze 3.', states: 'Hotovo, uzavretie a vrátenie prídu vo fáze 4.' };

const HELP_KEY = 'fd-help-seen-v3';
const PROJECT_KEY = 'cd-project';
const FEED_KEY = 'cd-feed-mode';
const savedFeedMode = () => { try { return localStorage.getItem(FEED_KEY) === 'messages' ? 'messages' : 'all'; } catch (e) { return 'all'; } };
const rememberFeedMode = v => { try { localStorage.setItem(FEED_KEY, v); } catch (e) { /* ignore */ } };
const lastProject = () => { try { return localStorage.getItem(PROJECT_KEY); } catch (e) { return null; } };
const rememberProject = id => { try { localStorage.setItem(PROJECT_KEY, id); } catch (e) { /* ignore */ } };
const helpSeen = () => { try { return !!localStorage.getItem(HELP_KEY); } catch (e) { return true; } };
const setHelpSeen = () => { try { localStorage.setItem(HELP_KEY, '1'); } catch (e) { /* ignore */ } };
const EV_KIND = { closed: 'closed', returned: 'returned', review: 'review', cancelled: 'cancelled', reopened: 'returned' };
const EV_ICON = {
  closed: 'check', returned: 'ret', review: 'review', due_changed: 'calendar', member_added: 'plus', member_removed: 'close',
  cancelled: 'close', reopened: 'ret', withdrawn: 'ret', renamed: 'edit', handed_over: 'ret', reassigned: 'ret',
  topic_renamed: 'edit', topic_moved: 'folder', topic_archived: 'archive', topic_restored: 'archive',
};
let uidC = 0;
const newId = p => `${p}${Date.now().toString(36)}${(uidC++).toString(36)}`;

/* ---------- root: session gate → data → workspace ---------- */
export default function App() {
  if (!isConfigured) return <Splash text="Chýba nastavenie Supabase (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY)." />;
  return <Root />;
}

function Root() {
  const session = useSession();
  const userId = session ? session.user.id : null;
  const { state, setState, reload, live } = useLiveData(userId);
  useViewportVars();

  if (session === undefined) return <Splash text="Načítavam…" />;
  if (!session) return <Login />;
  if (state.status === 'error') return (
    <Splash text="Dáta sa nepodarilo načítať.">
      <p className="muted small">{state.error}</p>
      <div className="modal-actions"><button className="btn" onClick={() => signOut()}>Odhlásiť sa</button><button className="btn btn-primary" onClick={reload}>Skúsiť znova</button></div>
    </Splash>
  );
  if (state.status !== 'ready') return <Splash text="Načítavam dáta…" />;
  if (!state.data.people[userId]) return (
    <Splash text={`Tvoj účet nemá profil v aplikácii ${APP_NAME}.`}>
      <p className="muted small">Prihlásenie prebehlo, ale chýba profil alebo členstvo v projekte. Napíš správcovi.</p>
      <div className="modal-actions"><button className="btn" onClick={() => signOut()}>Odhlásiť sa</button></div>
    </Splash>
  );
  const setData = fn => setState(prev => (prev.status === 'ready' ? { ...prev, data: fn(prev.data) } : prev));
  return <Workspace key={userId} data={state.data} setData={setData} reload={reload} live={live} stale={state.stale} session={session} />;
}

function Splash({ text, children }) {
  return (
    <div className="login"><div className="login-card">
      <div className="brand login-brand"><span className="logo">{APP_INITIAL}</span> {APP_NAME}</div>
      <p>{text}</p>{children}
    </div></div>
  );
}

/* ---------- workspace (UI from the prototype) ---------- */
export function Workspace({ data, setData, reload = () => {}, live = 'live', stale = null, session }) {
  const [view, setView] = useState('topic');
  const [projectId, setProjectId] = useState(() => {
    const saved = lastProject();
    return data.projects.some(p => p.id === saved) ? saved : (data.projects[0] ? data.projects[0].id : null);
  });
  const project = data.projects.find(p => p.id === projectId) || data.projects[0] || null;
  const [activeTopic, setActiveTopic] = useState(() => {
    const pid = project ? project.id : null;
    const mine = Object.values(data.topics).filter(t => t.members.includes(data.me) && !t.archived && t.projectId === pid);
    return mine.length ? mine[0].id : null;
  });
  const [msgMenu, setMsgMenu] = useState(null);     // own message whose actions are open
  const [msgEdit, setMsgEdit] = useState(null);     // { id, text }
  const [pending, setPending] = useState([]); // own messages on their way to the server
  const [sourceMsg, setSourceMsg] = useState(null); // message turned into a task via „+ úloha“
  const [dueEdit, setDueEdit] = useState(null);     // task key whose due date is being edited
  const [celebrate, setCelebrate] = useState(null); // { kind: 'review' | 'closed', text }
  const [panelId, setPanelId] = useState(null);
  const [viewer, setViewer] = useState(null);       // attachment shown full size
  const closeViewer = useCallback(() => setViewer(null), []);
  const [ctxId, setCtxId] = useState(null);
  const [draft, setDraft] = useState('');
  const [panelDraft, setPanelDraft] = useState('');
  const [toasts, setToasts] = useState([]);
  const [modal, setModal] = useState(null);
  const [menu, setMenu] = useState(null);
  const [drawer, setDrawer] = useState(false);
  const [flash, setFlash] = useState(null);
  const [showClosed, setShowClosed] = useState(false);
  const [feedMode, setFeedMode] = useState(savedFeedMode);              // 'all' | 'messages'
  const [openRows, setOpenRows] = useState(() => new Set());           // expanded summaries / bundles
  const toggleRow = key => setOpenRows(prev => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const toggleFeedMode = () => setFeedMode(v => { const n = v === 'all' ? 'messages' : 'all'; rememberFeedMode(n); return n; });
  const mainInput = useRef(null);
  const panelInput = useRef(null);
  const listRef = useRef(null);

  useEffect(() => { if (!helpSeen()) setModal({ type: 'help' }); }, []);

  const me = data.me;
  const topic = data.topics[activeTopic];
  const isMember = topic && topic.members.includes(me);
  const canWrite = isMember && !topic.archived;       // archived topics are read-only
  const isAdmin = !!project && project.role === 'admin';
  const projectComponents = project ? data.components.filter(c => c.projectId === project.id) : [];
  const realComponents = projectComponents.filter(c => !c.virtual).sort((a, b) => a.sort - b.sort);
  const people = project ? projectPeople(data, project.id) : [];
  const projectOf = id => data.projects.find(p => p.id === id) || null;
  const canManageTopic = tp => !!tp && (tp.founder === me || (projectOf(tp.projectId) || {}).role === 'admin');
  const panelTask = panelId ? data.tasks[panelId] : null;
  const ctxTask = ctxId ? data.tasks[ctxId] : null;

  const update = fn => setData(prev => { const d = structuredClone(prev); fn(d); return d; });
  const [busy, setBusy] = useState(false);
  const toast = (text, kind = 'info') => {
    const id = newId('t');
    setToasts(ts => [...ts.slice(-2), { id, text, kind }]);
    setTimeout(() => setToasts(ts => ts.filter(t => t.id !== id)), 3800);
  };
  const soon = what => toast(SOON[what], 'warn');

  /* --- navigation --- */
  const myTopics = Object.values(data.topics).filter(t => t.members.includes(me) && !t.archived && project && t.projectId === project.id);
  const switchProject = id => {
    setProjectId(id); rememberProject(id); setMenu(null);
    const first = Object.values(data.topics).find(t => t.members.includes(me) && !t.archived && t.projectId === id);
    setActiveTopic(first ? first.id : null); setView('topic'); setPanelId(null); setCtxId(null); setShowClosed(false);
  };
  const followTopic = id => { const tp = data.topics[id]; if (tp && project && tp.projectId !== project.id) { setProjectId(tp.projectId); rememberProject(tp.projectId); } };
  const openTopic = id => { followTopic(id); setActiveTopic(id); setView('topic'); setPanelId(null); setCtxId(null); setDrawer(false); setShowClosed(false); setMsgMenu(null); };
  const openTask = (id, opts = {}) => {
    const t = data.tasks[id]; if (!t) return;
    const r = rootId(t);
    if (t.topicId !== activeTopic) { followTopic(t.topicId); setActiveTopic(t.topicId); setCtxId(null); }
    setView('topic'); setPanelId(r); setDrawer(false);
    if (data.topics[t.topicId].members.includes(me) && !data.topics[t.topicId].archived && !opts.noCtx) setCtxId(r);
    if (t.parentId) { setFlash(t.id); setTimeout(() => setFlash(null), 1600); }
  };

  // project removed / left → fall back to another one
  useEffect(() => {
    if (project && project.id !== projectId) { setProjectId(project.id); rememberProject(project.id); }
  }, [project && project.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (activeTopic && data.topics[activeTopic] && data.topics[activeTopic].members.includes(me)) return;
    const first = myTopics[0];
    if (activeTopic && !first) { setActiveTopic(null); return; }
    if (first && first.id !== activeTopic) {
      if (activeTopic) toast('Téma už nie je dostupná – nie si v nej členom.', 'warn');
      setActiveTopic(first.id); setPanelId(null); setCtxId(null);
    }
  }, [data.topics]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (view === 'topic' && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [data.messages.length, pending.length, activeTopic, view]);

  /* --- derived --- */
  const myNotifs = data.notifications.filter(n => n.userId === me).slice().reverse();
  // 👏 notifications are silent: listed, but they do not light up the bell
  const unread = myNotifs.filter(n => !n.read && !n.silent).length;
  // unread = messages from others after the later of: last read, joining the topic
  const unreadByTopic = id => {
    const tp = data.topics[id]; if (!tp) return 0;
    const since = Math.max(tp.lastReadAt || 0, tp.joinedAt || 0);
    return data.messages.filter(m => m.topicId === id && m.author !== me && m.kind !== 'system' && m.at > since).length;
  };
  const topicTasks = topic ? Object.values(data.tasks).filter(t => t.topicId === topic.id).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true })) : [];
  const topicMessages = topic ? [...data.messages.filter(m => m.topicId === topic.id), ...pending.filter(m => m.topicId === topic.id)] : [];

  // Moje úlohy: across all projects; archived topics do not count
  const visibleTasks = Object.values(data.tasks).filter(t => data.topics[t.topicId] && data.topics[t.topicId].members.includes(me) && !data.topics[t.topicId].archived);
  const col = {
    working: visibleTasks.filter(t => t.owner === me && t.status === 'open' && !t.returnReason),
    review: visibleTasks.filter(t => t.status === 'review' && closerOf(t, data) === me).sort((a, b) => (a.reviewAt || 0) - (b.reviewAt || 0)),
    returned: visibleTasks.filter(t => t.owner === me && t.status === 'open' && t.returnReason),
    waiting: visibleTasks.filter(t => t.owner === me && t.status === 'review'),
    // 👏 the owner got in the last 7 days (spec: the owner sees it in Moje úlohy too)
    applauded: visibleTasks.filter(t => t.owner === me && t.status === 'closed' && t.applause && t.closedAt > Date.now() - 7 * 86400000)
      .sort((a, b) => b.closedAt - a.closedAt),
  };

  const markRead = pred => {
    const ids = data.notifications.filter(n => n.userId === me && !n.read && pred(n)).map(n => n.id);
    if (!ids.length) return;
    const set = new Set(ids);
    update(d => d.notifications.forEach(n => { if (set.has(n.id)) n.read = true; }));
    markNotificationsRead(ids);
  };
  const markNotifRead = n => { markRead(x => x.id === n.id); setMenu(null); if (n.taskId && data.tasks[n.taskId]) openTask(n.taskId); else if (data.topics[n.topicId]) openTopic(n.topicId); };
  const markAllRead = () => markRead(() => true);

  // mark topic notifications read when viewing
  useEffect(() => {
    if (view !== 'topic' || !topic) return;
    markRead(n => n.topicId === topic.id && !n.taskId);
  }, [activeTopic, view, me]); // eslint-disable-line react-hooks/exhaustive-deps
  // unread badge: viewing a topic (app in the foreground) marks it read
  const unreadHere = topic && isMember ? unreadByTopic(topic.id) : 0;
  useEffect(() => {
    if (view !== 'topic' || !topic || !isMember || !unreadHere) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    const id = topic.id;
    update(d => { if (d.topics[id]) d.topics[id].lastReadAt = Date.now(); });
    markTopicRead(id);
  }, [activeTopic, view, unreadHere]); // eslint-disable-line react-hooks/exhaustive-deps

  /* --- notifications (phase 5) --- */
  // tab title shows the unread count; a toast announces new notifications while the app is open
  useEffect(() => { document.title = unread ? `(${unread}) ${APP_NAME}` : APP_NAME; }, [unread]);
  const seenNotifs = useRef(null);
  useEffect(() => {
    const ids = new Set(myNotifs.map(n => n.id));
    if (seenNotifs.current) {
      const fresh = myNotifs.filter(n => !n.read && !n.silent && !seenNotifs.current.has(n.id));
      if (fresh.length === 1) toast(fresh[0].text);
      else if (fresh.length > 1) toast(`${fresh.length} nové notifikácie – pozri zvonček.`);
    }
    seenNotifs.current = ids;
  }, [data.notifications]); // eslint-disable-line react-hooks/exhaustive-deps

  /* --- writes --- */
  const findMember = (name, members) => members.find(id => uname(id).toLowerCase() === name.toLowerCase());

  // parses a composer line; returns true when the draft can be cleared
  function handleSend(raw, ctx, inPanel, files = [], onStep) {
    const text = raw.trim();
    if (!text && !files.length) return false;
    if (!isMember) { toast('Nie si členom tejto témy.', 'warn'); return false; }
    if (topic.archived) { toast('Téma je archivovaná – najprv ju obnov.', 'warn'); return false; }
    if (files.length) return sendFiles(text, ctx, files, onStep);
    const parsed = parseTaskLine(text);
    if (parsed) return handleCreate(parsed, text, ctx, inPanel);
    if (/^(\/hotovo|✅)/i.test(text)) {
      const ref = text.match(/#([A-Z]{1,6}-\d+(?:\.\d+)?)/);
      const target = ref ? ref[1] : ctx;
      const t = target && data.tasks[target];
      if (!t) { toast('Nie je jasné, ktorá položka je hotová. Otvor úlohu alebo pridaj #FD-…', 'warn'); return false; }
      const note = text.replace(/^(\/hotovo|✅)/i, '').replace(/#[A-Z]{1,6}-\d+(?:\.\d+)?/, '').trim();
      if (t.status === 'review' && canClose(t)) doClose(t, note);
      else if (t.status === 'open' && t.owner === me) doMarkDone(t, note);
      else if (t.status === 'closed') { toast(`${t.id} je už uzavretá.`, 'warn'); return false; }
      else if (t.status === 'cancelled') { toast(`${t.id} je zrušená.`, 'warn'); return false; }
      else if (t.status === 'review') { toast(`${t.id} čaká na kontrolu – uzatvára ${uname(closerOf(t))}.`, 'warn'); return false; }
      else { toast(`Hotovo označuje vlastník (${uname(t.owner)}).`, 'warn'); return false; }
      return true;
    }
    if (/^(↩|\/vrat)/i.test(text)) {
      const ref = text.match(/#([A-Z]{1,6}-\d+(?:\.\d+)?)/);
      const target = ref ? ref[1] : ctx;
      const t = target && data.tasks[target];
      if (!t) { toast('Pridaj #FD-… alebo otvor úlohu, ktorú vraciaš.', 'warn'); return false; }
      if (t.status !== 'review' || !canClose(t)) { toast('Vrátiť môže ten, kto položku uzatvára, keď je na kontrole.', 'warn'); return false; }
      const mm = text.match(/@([\p{L}]+)/u);
      const to = mm ? findMember(mm[1], topic.members) : t.owner;
      const reason = text.replace(/^(↩|\/vrat)/i, '').replace(/@[\p{L}]+/u, '').replace(/#[A-Z]{1,6}-\d+(?:\.\d+)?/, '').trim();
      if (!to) { toast('Tento človek nie je členom témy.', 'warn'); return false; }
      if (!reason) { toast('Pri vrátení napíš dôvod, napr. „↩ @Jana chýba DPH“.', 'warn'); return false; }
      doReturn(t, to, reason);
      return true;
    }

    const mentions = [];
    for (const mm of text.matchAll(/@([\p{L}]+)/gu)) {
      const u = findMember(mm[1], topic.members);
      if (u && !mentions.includes(u)) mentions.push(u);
    }
    const task = ctx ? data.tasks[ctx] : null;
    const temp = { id: newId('tmp'), topicId: topic.id, author: me, at: Date.now(), time: new Date().toTimeString().slice(0, 5), text, taskId: task ? rootId(task) : null, kind: 'msg', pending: true };
    setPending(p => [...p, temp]);
    postMessage(topic.id, task ? task.uuid : null, text, mentions)
      .then(() => reload())
      .catch(e => { toast(`Správa sa neodoslala: ${e.message}`, 'warn'); if (inPanel) setPanelDraft(text); else setDraft(text); })
      .finally(() => setTimeout(() => setPending(p => p.filter(x => x.id !== temp.id)), 1500));
    return true;
  }
  // message with attachments → always to a task chat (the text is sent as is, no commands)
  function sendFiles(text, ctx, files, onStep) {
    const task = ctx ? data.tasks[ctx] : null;
    if (!task) { toast('Prílohu pridáš v úlohe – otvor ju alebo ju vyber cez #.', 'warn'); return false; }
    const mentions = [];
    for (const mm of text.matchAll(/@([\p{L}]+)/gu)) {
      const u = findMember(mm[1], topic.members);
      if (u && !mentions.includes(u)) mentions.push(u);
    }
    return postFiles(topic.id, task.uuid, text, mentions, files, onStep)
      .then(() => { reload(); return true; })
      .catch(e => { toast(`Príloha sa neodoslala: ${e.message}`, 'warn'); return false; });
  }

  // "+ názov @meno termín" → task (main chat) or subtask (panel, only the task owner)
  function handleCreate({ title, who, due }, text, ctx, inPanel) {
    let owner = me;
    if (who) {
      const found = findMember(who, topic.members);
      if (!found) { toast(`${who} nie je členom témy – vlastník musí byť člen.`, 'warn'); return false; }
      owner = found;
    }
    if (!title) { toast('Napíš názov úlohy, napr. „+ Pripraviť ponuku @Jana pi“.', 'warn'); return false; }

    let parent = null;
    if (inPanel) {
      parent = data.tasks[ctx];
      if (!parent || parent.parentId) { toast('Podúlohu pridáš v paneli hlavnej úlohy.', 'warn'); return false; }
      if (parent.owner !== me) { toast(`Podúlohy vytvára vlastník úlohy (${uname(parent.owner)}).`, 'warn'); return false; }
      if (!isOpen(parent)) { toast('Úloha je uzavretá alebo zrušená.', 'warn'); return false; }
    }
    const src = !inPanel && sourceMsg && sourceMsg.topicId === topic.id ? sourceMsg.id : null;
    setBusy(true);
    createTask(topic.id, title, owner, toDbDate(due), parent ? parent.uuid : null, src)
      .then(() => {
        reload();
        toast(`${parent ? 'Podúloha' : 'Úloha'} „${title}“ vytvorená – ${parent ? 'rieši' : 'vlastník'} ${uname(owner)}${due ? `, termín ${due.toLocaleDateString('sk-SK')}` : ''}.`, 'ok');
      })
      .catch(e => { toast(e.message, 'warn'); if (inPanel) setPanelDraft(text); else setDraft(text); })
      .finally(() => setBusy(false));
    if (!inPanel) setSourceMsg(null);
    return true;
  }

  /* --- states (phase 4) --- */
  const founderOf = t => (data.topics[t.topicId] ? data.topics[t.topicId].founder : null);
  // the assigner closes; the topic founder is the stand-in (enforced again by the database)
  const canClose = t => isOpen(t) && (closerOf(t) === me || founderOf(t) === me);
  const isAssigner = t => closerOf(t) === me || founderOf(t) === me;
  const topicActive = t => data.topics[t.topicId] && data.topics[t.topicId].members.includes(me) && !data.topics[t.topicId].archived;
  const cheer = (kind, text) => { setCelebrate({ kind, text, id: newId('c') }); setTimeout(() => setCelebrate(null), kind === 'closed' ? 1800 : 1300); };

  async function doMarkDone(t, note) {
    setBusy(true);
    try {
      const status = await markDone(t.uuid, note);
      reload();
      if (status === 'closed') { cheer('closed', `${t.id} uzavretá`); toast(`${t.id} uzavretá – zadal(a) si ju sám/sama, preto bez 👏.`, 'ok'); }
      else { cheer('review', `${t.id} na kontrolu`); toast(`${t.id} je na kontrole. Uzatvára ${uname(closerOf(t))}.`, 'ok'); }
    } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  }
  async function doClose(t, note, force = false) {
    setBusy(true);
    try {
      await closeTask(t.uuid, note, force);
      setModal(null); reload();
      const self = t.owner === me;
      cheer('closed', `${t.id} uzavretá${self ? '' : ' 👏'}`);
      toast(`${t.id} uzavretá.${self ? '' : ` ${uname(t.owner)} dostane 👏.`}`, 'ok');
    } catch (e) {
      if (e.openSubtasks) setModal({ type: 'confirmClose', id: t.id, count: e.openSubtasks, note });
      else toast(e.message, 'warn');
    } finally { setBusy(false); }
  }
  async function doReturn(t, to, reason) {
    setBusy(true);
    try { await returnTask(t.uuid, to, reason); setModal(null); reload(); toast(`${t.id} vrátená – rieši ${uname(to)}.`, 'ok'); }
    catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  }
  // days on review → "čaká N dní" (instead of reminders in the MVP)
  const waitDays = t => (t.status === 'review' && t.reviewAt ? Math.floor((Date.now() - t.reviewAt) / 86400000) : 0);
  const waitLabel = t => { const d = waitDays(t); return d >= 1 ? `čaká ${d} ${plural(d, 'deň', 'dni', 'dní')}` : null; };

  async function saveDue(t, value) {
    setBusy(true);
    try { await changeDue(t.uuid, value || null); setDueEdit(null); reload(); toast(value ? `Termín ${t.id} zmenený.` : `Termín ${t.id} zrušený.`, 'ok'); }
    catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  }
  const canChangeDue = t => isOpen(t) && topicActive(t) && [t.creator, t.owner, t.closer, data.topics[t.topicId] && data.topics[t.topicId].founder].includes(me);
  // plain function (not a component) so the date input is not remounted on every render
  const dueField = (t, compact = false) => {
    if (dueEdit === t.id) return (
      <DueEditor key={t.id} t={t} busy={busy} onCancel={() => setDueEdit(null)} onSave={v => saveDue(t, v)} />
    );
    const can = canChangeDue(t);
    const label = t.due ? (compact ? `do ${t.due}` : t.due) : (compact ? (can ? '+ termín' : '') : '—');
    if (!label) return null;
    return can
      ? <button className={`due-btn can ${compact ? 'sub-due' : ''}`} title="Zmeniť termín" onClick={e => { e.stopPropagation(); setDueEdit(t.id); }}>{!compact && <Icon name="calendar" size={14} />} {label}</button>
      : <span className={`due-btn ${compact ? 'sub-due' : ''}`}>{!compact && <Icon name="calendar" size={14} />} {label}</span>;
  };

  useEffect(() => { if (sourceMsg && !draft.trim().startsWith('+')) setSourceMsg(null); }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  // pending messages disappear once the real ones are loaded
  useEffect(() => {
    if (!pending.length) return;
    setPending(p => p.filter(x => !data.messages.some(m => m.author === me && m.text === x.text && m.topicId === x.topicId && m.at >= x.at - 60000)));
  }, [data.messages]); // eslint-disable-line react-hooks/exhaustive-deps

  // runs one write; toast on success, readable error on failure; returns the result (or false)
  async function run(fn, okMsg) {
    setBusy(true);
    try {
      const r = await fn();
      reload();
      if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg, 'ok');
      return r === undefined || r === null ? true : r;
    } catch (e) { toast(e.message, 'warn'); return false; } finally { setBusy(false); }
  }
  const closeModal = r => { if (r) setModal(null); return r; };
  const copyText = async text => {
    try { await navigator.clipboard.writeText(text); toast('Skopírované do schránky.', 'ok'); }
    catch (e) { toast('Kopírovanie nefunguje – označ text a skopíruj ho ručne.', 'warn'); }
  };

  /* --- project settings (admin), project, profile --- */
  const projAct = {
    invite: (pid, email, name, role) => run(() => inviteMember(pid, email, name, role),
      r => (r === 'added' ? `${email} už má účet – je teraz členom projektu.` : `Pozvánka pre ${email} vytvorená. Pošli mu text pozvánky.`)),
    revokeInvite: (pid, email) => run(() => revokeInvite(pid, email), 'Pozvánka zrušená.'),
    setRole: (pid, uid, role) => run(() => setMemberRole(pid, uid, role), `${uname(uid)} je teraz ${role === 'admin' ? 'admin' : 'člen'}.`),
    removeMember: async (pid, uid) => {
      const r = await run(() => removeProjectMember(pid, uid), uid === me ? 'Odišiel(a) si z projektu.' : `${uname(uid)} odobratý(á) z projektu.`);
      if (r && uid === me) setModal(null);
      return r;
    },
    renameProject: (pid, name) => run(() => renameProject(pid, name), 'Názov projektu uložený.'),
    compCreate: (pid, name) => run(() => createComponent(pid, name), `Komponent „${name}“ pridaný.`),
    compRename: (id, name) => run(() => renameComponent(id, name), 'Komponent premenovaný.'),
    compMove: (id, dir) => run(() => moveComponent(id, dir)),
    compDelete: (id, moveTo) => run(() => deleteComponent(id, moveTo), 'Komponent zmazaný.'),
    archive: (id, on) => run(() => archiveTopic(id, on), on ? 'Téma archivovaná.' : 'Téma obnovená.'),
    openTopic: id => { setModal(null); openTopic(id); },
    copy: copyText,
  };
  async function doCreateProject(name, prefix) {
    const id = await run(() => createProject(name, prefix), `Projekt „${name}“ vytvorený. Pozvi doň ľudí a pridaj komponenty.`);
    if (id) { setModal({ type: 'project', tab: 'members' }); switchProject(id); }
  }
  const doProfile = (name, color) => run(() => updateProfile(name, color), 'Profil uložený.').then(closeModal);

  /* --- topic: edit, archive, delete --- */
  const doTopicEdit = (name, comp) => run(() => updateTopic(topic.id, name, comp), 'Téma upravená.').then(closeModal);
  async function doTopicArchive(on) {
    const r = await run(() => archiveTopic(topic.id, on), on ? `Téma „${topic.name}“ archivovaná – nájdeš ju v nastaveniach projektu → Archív tém.` : 'Téma obnovená.');
    if (r) { setModal(null); setMenu(null); setPanelId(null); setCtxId(null); }
  }
  async function doTopicDelete(confirm) {
    const name = topic.name;
    const r = await run(() => deleteTopic(topic.id, confirm), `Téma „${name}“ zmazaná.`);
    if (r) { setModal(null); setActiveTopic(null); setPanelId(null); setCtxId(null); }
  }

  /* --- task: rename, reassign, cancel, reopen, withdraw --- */
  const taskPerms = t => {
    if (!t || !topicActive(t)) return {};
    const open = isOpen(t);
    return {
      rename: [t.creator, t.owner, t.closer, founderOf(t)].includes(me),
      reassign: open && [t.owner, t.closer, founderOf(t)].includes(me),
      withdraw: t.status === 'review' && t.owner === me,
      cancel: open && isAssigner(t),
      reopen: isDone(t) && isAssigner(t),
    };
  };
  const doRename = (t, title) => run(() => renameTask(t.uuid, title), `${t.id} premenovaná.`).then(closeModal);
  const doReassign = (t, to, note, moveSubs) => run(() => reassignTask(t.uuid, to, note, moveSubs),
    `${t.id} ${t.owner === me ? 'odovzdaná' : 'preradená'} – rieši ${uname(to)}.`).then(closeModal);
  async function doCancel(t, reason, force = false) {
    setBusy(true);
    try { await cancelTask(t.uuid, reason, force); setModal(null); reload(); toast(`${t.id} zrušená.`, 'ok'); }
    catch (e) {
      if (e.openSubtasks) setModal({ type: 'confirmCancel', id: t.id, count: e.openSubtasks, reason });
      else toast(e.message, 'warn');
    } finally { setBusy(false); }
  }
  const doReopen = (t, reason) => run(() => reopenTask(t.uuid, reason), `${t.id} znovu otvorená – rieši ${uname(t.owner)}.`).then(closeModal);
  const doWithdraw = t => run(() => withdrawReview(t.uuid), `${t.id} stiahnutá z kontroly – je znova otvorená.`);

  /* --- own messages: edit, delete --- */
  async function doMsgSave() {
    if (!msgEdit) return;
    const r = await run(() => editMessage(msgEdit.id, msgEdit.text.trim()));
    if (r) setMsgEdit(null);
  }
  const doMsgDelete = id => {
    const msg = data.messages.find(x => x.id === id);
    const files = (msg && msg.files) || [];
    return run(async () => { await deleteMessage(id); await removeFiles(files); }, files.length ? 'Správa aj prílohy zmazané.' : 'Správa zmazaná.')
      .then(r => { if (r) setModal(null); });
  };

  async function doCreateTopic(name, comp, members) {
    setBusy(true);
    try {
      const id = await createTopic(project.id, name, !comp || comp === '__none' ? null : comp, members.filter(u => u !== me));
      setModal(null); reload();
      setActiveTopic(id); setView('topic'); setPanelId(null); setCtxId(null);
      toast(`Téma „${name}“ vytvorená.`, 'ok');
    } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  }
  async function doMember(kind, userId) {
    setBusy(true);
    try {
      if (kind === 'add') { await addTopicMember(topic.id, userId); toast(`${uname(userId)} pridaný(á) do témy.`, 'ok'); }
      else {
        await removeTopicMember(topic.id, userId);
        toast(userId === me ? 'Odišiel(a) si z témy.' : `${uname(userId)} odobratý(á) z témy. Jeho/jej otvorené položky sa vrátili zadávateľom.`, 'ok');
        if (userId === me) setModal(null);
      }
      reload();
    } catch (e) { toast(e.message, 'warn'); } finally { setBusy(false); }
  }
  useEffect(() => {
    if (!panelId) return;
    const ids = new Set([panelId, ...childrenOf(data, panelId).map(c => c.id)]);
    markRead(n => ids.has(n.taskId));
  }, [panelId, me, data.notifications.length]); // eslint-disable-line react-hooks/exhaustive-deps

  /* --- render pieces --- */
  const ItemActions = ({ t, compact }) => {
    const closer = closerOf(t);
    const btns = [];
    if (t.status === 'open' && t.owner === me) {
      btns.push(<button key="d" className="btn btn-primary btn-sm" disabled={busy} onClick={e => { e.stopPropagation(); doMarkDone(t); }}><Icon name="check" size={14} /> {closer === me ? 'Hotovo a uzavrieť' : 'Hotovo'}</button>);
    }
    if (t.status === 'review' && canClose(t)) {
      btns.push(<button key="c" className="btn btn-good btn-sm" disabled={busy} onClick={e => { e.stopPropagation(); doClose(t); }}><Icon name="check" size={14} /> Uzavrieť{t.owner !== me ? ' 👏' : ''}</button>);
      btns.push(<button key="r" className="btn btn-sm" disabled={busy} onClick={e => { e.stopPropagation(); setModal({ type: 'return', id: t.id }); }}><Icon name="ret" size={14} /> Vrátiť</button>);
    }
    if (!btns.length) {
      if (compact) return null;
      let note = null;
      if (t.status === 'review') note = `Čaká na kontrolu – uzatvára ${uname(closer)}${waitLabel(t) ? ` (${waitLabel(t)})` : ''}`;
      else if (t.status === 'cancelled') note = null;
      else if (t.status === 'open') note = `Rieši ${uname(t.owner)}`;
      return note ? <span className="muted small">{note}</span> : null;
    }
    return <div className="actions">{btns}{t.status === 'review' && closer !== me && founderOf(t) === me && <span className="muted small">ako zakladateľ témy (zastupuješ {uname(closer)})</span>}</div>;
  };

  /* „⋯“ menu of a task / subtask – offers only what the signed-in person may do */
  const TaskMenu = ({ t, small }) => {
    const p = taskPerms(t);
    const items = [];
    if (p.rename) items.push(['Premenovať', () => setModal({ type: 'renameTask', id: t.id })]);
    if (p.reassign) items.push([t.owner === me ? 'Odovzdať inému…' : 'Preradiť inému…', () => setModal({ type: 'reassign', id: t.id })]);
    if (p.withdraw) items.push(['Stiahnuť z kontroly', () => doWithdraw(t)]);
    if (p.reopen) items.push(['Znovu otvoriť…', () => setModal({ type: 'reopen', id: t.id })]);
    if (p.cancel) items.push(['Zrušiť úlohu…', () => setModal({ type: 'cancel', id: t.id }), true]);
    if (!items.length) return null;
    const key = 'task:' + t.id;
    return (
      <div className="menu-wrap">
        <button className={`icon-btn ${small ? 'sm' : ''}`} aria-label={`Akcie ${t.id}`} onClick={e => { e.stopPropagation(); setMenu(menu === key ? null : key); }}><Icon name="more" size={small ? 16 : 18} /></button>
        {menu === key && (
          <div className="dropdown dd-right" onClick={e => e.stopPropagation()}>
            {items.map(([label, fn, danger]) => (
              <button key={label} className={`dd-item ${danger ? 'danger' : ''}`} disabled={busy} onClick={() => { setMenu(null); fn(); }}>{label}</button>
            ))}
          </div>
        )}
      </div>
    );
  };

  /* task chip used inside event rows */
  const EventTask = ({ t, withTitle }) => (
    <button className="ev-task" style={{ '--c': t.color }} onClick={() => openTask(t.id)}>
      <StatusDot status={t.status} /><span className="mono">{t.id}</span>{withTitle && <span className="ev-title">{t.title}</span>}
    </button>
  );

  /* one row of the main chat timeline */
  const TimelineRow = ({ row, focus }) => {
    if (row.type === 'day') return <div className="day-sep"><span>{row.label}</span></div>;

    if (row.type === 'created') {
      const tasks = row.items.map(m => data.tasks[m.refId]).filter(Boolean);
      if (!tasks.length) return null;
      const dim = focus && row.items.every(m => m.taskId !== focus);
      const first = tasks[0];
      return (
        <div className={`event is-key ${dim ? 'is-dim' : ''}`}>
          <span className="ev-ic ev-ic-new"><Icon name="plus" size={12} /></span>
          <div className="ev-body">
            {tasks.length === 1 ? (
              <>
                <span>{uname(row.author)} vytvoril(a)</span> <EventTask t={first} withTitle />
                <span className="ev-meta">{first.parentId ? 'rieši' : 'vlastník'} {uname(first.owner)}{first.due ? ` · do ${first.due}` : ''}</span>
              </>
            ) : (
              <>
                <span>{uname(row.author)} vytvoril(a) {tasks.length} {plural(tasks.length, 'úlohu', 'úlohy', 'úloh')}:</span>{' '}
                {tasks.map(t => <EventTask key={t.id} t={t} withTitle />)}
              </>
            )}
            <span className="ev-time">{row.items[0].time}</span>
          </div>
        </div>
      );
    }

    if (row.type === 'sys') {
      const items = row.items;
      const lastEv = items[items.length - 1];
      const t = row.ref ? data.tasks[row.ref] : null;
      const dim = focus && row.ref !== focus;
      const kind = EV_KIND[lastEv.event] || 'review';
      return (
        <div className={`event ${row.minor ? 'is-minor' : 'is-key'} ${dim ? 'is-dim' : ''}`}>
          <span className={`ev-ic ev-ic-${kind}`}><Icon name={EV_ICON[lastEv.event] || 'review'} size={12} /></span>
          <div className="ev-body">
            {t && items.every(x => x.short) ? (
              <><EventTask t={t} withTitle /> {items.map((x, i) => <span key={x.id} className="ev-step">{i > 0 && <span className="ev-arrow"> → </span>}{x.short}</span>)}</>
            ) : items.map(x => <span key={x.id}>{x.text.replace(/^(✔|↩)\s*/, '')}</span>)}
            <span className="ev-time">{items[0].time}</span>
          </div>
        </div>
      );
    }

    if (row.type === 'summary') {
      const m = row.m;
      const t = data.tasks[row.ref];
      if (!t) return null;
      const open = openRows.has(row.key);
      const dim = focus && row.ref !== focus;
      return (
        <div className={`event is-key is-summary ${dim ? 'is-dim' : ''}`}>
          <span className={`ev-ic ev-ic-${m.event === 'cancelled' ? 'cancelled' : 'closed'}`}><Icon name={m.event === 'cancelled' ? 'close' : 'check'} size={12} /></span>
          <div className="ev-body">
            <EventTask t={t} withTitle /> {m.short || m.text}
            <span className="ev-time">{m.time}</span>
            {row.history.length > 0 && (
              <button className="ev-toggle" onClick={() => toggleRow(row.key)} aria-expanded={open}>
                {open ? 'skryť históriu' : `história (${row.history.length})`}<Icon name={open ? 'up' : 'down'} size={12} />
              </button>
            )}
            {open && (
              <ul className="ev-history">
                {row.history.map(h => (
                  <li key={h.id}><span className="ev-time">{h.time}</span> {h.kind === 'created'
                    ? `vytvoril(a) ${uname(h.author)}${t.id === h.refId ? '' : ` (${h.refId})`}`
                    : (h.short || h.text)}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      );
    }

    if (row.type === 'bundle') {
      const open = openRows.has(row.key);
      const n = row.rows.reduce((s, r) => s + r.items.length, 0);
      if (open) return (
        <div className="ev-bundle is-open">
          {row.rows.map(r => <TimelineRow key={r.key} row={r} focus={focus} />)}
          <button className="ev-toggle ev-bundle-close" onClick={() => toggleRow(row.key)}>zbaliť<Icon name="up" size={12} /></button>
        </div>
      );
      const dim = focus && row.rows.every(r => r.ref !== focus);
      return (
        <div className={`event is-minor ${dim ? 'is-dim' : ''}`}>
          <span className="ev-ic"><Icon name="more" size={12} /></span>
          <div className="ev-body">
            <button className="ev-toggle ev-toggle-bundle" onClick={() => toggleRow(row.key)}>
              {n} {plural(n, 'drobná zmena', 'drobné zmeny', 'drobných zmien')}<Icon name="down" size={12} />
            </button>
            <span className="ev-time">{row.rows[0].items[0].time}</span>
          </div>
        </div>
      );
    }

    const { m, cont } = row;
    const dim = focus && m.taskId !== focus;
    const t = m.taskId ? data.tasks[m.taskId] : null;
    const mine = m.author === me && !m.pending && !m.deleted && canWrite;
    let text;
    if (m.deleted) text = <div className="msg-text msg-deleted">Správa bola zmazaná.</div>;
    else if (msgEdit && msgEdit.id === m.id) text = (
      <div className="msg-edit">
        <textarea autoFocus rows={Math.min(6, msgEdit.text.split('\n').length + 1)} value={msgEdit.text}
          onChange={e => setMsgEdit({ ...msgEdit, text: e.target.value })}
          onKeyDown={e => { if (e.key === 'Escape') setMsgEdit(null); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (msgEdit.text.trim()) doMsgSave(); } }} />
        <div className="msg-edit-actions"><button className="link" onClick={() => setMsgEdit(null)}>Zrušiť</button>
          <button className="btn btn-primary btn-sm" disabled={busy || !msgEdit.text.trim()} onClick={doMsgSave}>Uložiť</button></div>
      </div>
    );
    else text = (
      <>
        {(m.text || m.edited) && <div className="msg-text"><RichText text={m.text} tasks={data.tasks} onTask={openTask} />{m.edited && <span className="edited"> (upravené)</span>}</div>}
        <FileList files={m.files || []} onPhoto={setViewer} />
      </>
    );
    return (
      <div className={`msg ${cont ? 'is-cont' : ''} ${dim ? 'is-dim' : ''} ${m.pending ? 'is-pending' : ''} ${mine ? 'has-more' : ''}`}>
        {cont ? <span className="av-space" /> : <Avatar id={m.author} />}
        <div className="msg-body">
          {!cont && <div className="msg-meta"><b>{uname(m.author)}</b> <span className="muted">{m.time}</span></div>}
          {t ? (
            <div className="linked" style={{ '--c': t.color }}>
              <button className="task-label" onClick={() => openTask(t.id)}><span className="mono">{t.id}</span> <span className="ellipsis">{t.title}</span></button>
              {text}
            </div>
          ) : text}
        </div>
        {mine && !(msgEdit && msgEdit.id === m.id) && (
          <button className="msg-more" aria-label="Akcie správy" onClick={() => setMsgMenu(msgMenu === m.id ? null : m.id)}><Icon name="more" size={16} /></button>
        )}
        {msgMenu === m.id && mine && (
          <div className="msg-menu">
            <button className="btn btn-sm" onClick={() => { setMsgEdit({ id: m.id, text: m.text }); setMsgMenu(null); }}><Icon name="edit" size={13} /> Upraviť</button>
            <button className="btn btn-sm danger" onClick={() => { setModal({ type: 'deleteMsg', id: m.id }); setMsgMenu(null); }}><Icon name="trash" size={13} /> Zmazať</button>
          </div>
        )}
        {CAN_TASKS && canWrite && !t && !panelId && !m.pending && !m.deleted && !(msgEdit && msgEdit.id === m.id) && msgMenu !== m.id && (
          <button className="msg-action" title="Vytvoriť z tejto správy úlohu" onClick={() => { setDraft('+ ' + m.text.replace(/@[\p{L}]+/gu, '').trim() + ' '); setSourceMsg({ id: m.id, topicId: m.topicId }); setCtxId(null); requestAnimationFrame(() => mainInput.current && mainInput.current.focus()); }}>+ úloha</button>
        )}
      </div>
    );
  };

  /* „Len správy“ – hides task activity in the main chat (remembered per browser) */
  const FeedToggle = () => (
    <button className={`strip-toggle ${feedMode === 'messages' ? 'is-on' : ''}`} onClick={toggleFeedMode} aria-pressed={feedMode === 'messages'}
      title={feedMode === 'messages' ? 'Zobraziť aj aktivitu úloh' : 'Skryť aktivitu úloh, nechať len správy'}>
      Len správy
    </button>
  );

  /* strip of the topic's tasks under the header + progress (closed / all tasks) */
  const TaskStrip = () => {
    const all = topicTasks.filter(t => !t.parentId);
    if (!all.length) return topicMessages.some(m => m.kind === 'system') ? <div className="task-strip"><FeedToggle /></div> : null;
    const roots = all.filter(t => t.status !== 'cancelled');   // cancelled tasks do not count towards progress
    const closed = roots.filter(t => t.status === 'closed').length;
    const shown = all.filter(t => showClosed || isOpen(t))
      .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || byKey(a, b));
    return (
      <div className="task-strip">
        <button className={`strip-progress ${showClosed ? 'is-on' : ''}`} onClick={() => setShowClosed(v => !v)}
          title={showClosed ? 'Skryť uzavreté a zrušené' : 'Zobraziť aj uzavreté a zrušené'}>
          <span className="prog"><span style={{ width: `${roots.length ? Math.round((closed / roots.length) * 100) : 0}%` }} /></span>
          {closed}/{roots.length}
        </button>
        {shown.map(t => (
          <button key={t.id} className={`strip-chip ${panelId === t.id ? 'is-active' : ''} ${isDone(t) ? 'is-closed' : ''} ${t.status === 'cancelled' ? 'is-cancelled' : ''}`}
            style={{ '--c': t.color }} onClick={() => openTask(t.id)}>
            <StatusDot status={t.status} /><span className="mono">{t.id}</span><span className="strip-title">{t.title}</span>
          </button>
        ))}
        {!shown.length && <span className="strip-empty">Všetko uzavreté</span>}
        <FeedToggle />
      </div>
    );
  };

  const TaskCard = ({ t, kind }) => {
    const tp = data.topics[t.topicId];
    const comp = data.components.find(c => c.id === tp.componentId && c.projectId === tp.projectId) || { name: '' };
    return (
      <div className={`card card-${kind}`} style={{ '--c': t.color }} onClick={() => openTask(t.id)} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') openTask(t.id); }}>
        <div className="card-top">
          <div>
            <div className="card-title"><span className="mono key">{t.id}</span> {t.title}</div>
            <div className="muted small">{project && tp.projectId !== project.id ? `${(projectOf(tp.projectId) || {}).name} · ` : ''}{comp.name} / {tp.name}</div>
          </div>
          <Avatar id={t.owner} size={26} />
        </div>
        {t.parentId && <div className="muted small">Podúloha k {t.parentId} {data.tasks[t.parentId].title}</div>}
        {t.due && <div className="muted small row-ic"><Icon name="calendar" size={13} /> {t.due}</div>}
        {kind === 'returned' && <div className="reason">↩ {t.returnReason} <span className="muted">– {uname(t.returnedBy)}</span></div>}
        {kind === 'waiting' && <div className="muted small">Uzatvára {uname(closerOf(t, data))}</div>}
        {(kind === 'review' || kind === 'waiting') && waitLabel(t) && <div className="wait-tag">⏳ {waitLabel(t)}</div>}
        {kind === 'applauded' && <div className="closed-note has-applause small">👏 {uname(t.closedBy)}{t.closeNote ? <> – „{t.closeNote}“</> : ''}</div>}
        {(kind === 'review' || kind === 'working' || kind === 'returned') && <ItemActions t={t} compact />}
      </div>
    );
  };

  const focus = panelId;
  const memberIds = topic ? topic.members : [];

  return (
    <div className={`app ${panelTask ? 'with-panel' : ''}`}>
      {/* ---------- sidebar ---------- */}
      <aside className={`sidebar ${drawer ? 'is-open' : ''}`}>
        <div className="brand"><span className="logo">{APP_INITIAL}</span> {APP_NAME}</div>
        <div className="side-label">Projekt</div>
        <div className="project-row menu-wrap">
          <button className="project project-btn" onClick={() => setMenu(menu === 'projects' ? null : 'projects')} aria-label="Prepnúť projekt">
            {project ? <><span className="proj-badge">{project.key_prefix}</span> <span className="ellipsis">{project.name}</span></> : <span className="muted">Žiadny projekt</span>}
            <Icon name="chevron" size={14} />
          </button>
          {project && <button className="icon-btn sm" aria-label="Nastavenia projektu" title="Nastavenia projektu" onClick={() => setModal({ type: 'project' })}><Icon name="gear" size={16} /></button>}
          {menu === 'projects' && (
            <div className="dropdown dd-left">
              {data.projects.map(p => (
                <button key={p.id} className={`dd-item ${project && p.id === project.id ? 'is-active' : ''}`} onClick={() => switchProject(p.id)}>
                  <span className="proj-badge">{p.key_prefix}</span> <span className="ellipsis">{p.name}</span>
                  {p.role === 'admin' && <span className="muted small">admin</span>}
                </button>
              ))}
              <div className="dd-sep" />
              <button className="dd-item" onClick={() => { setMenu(null); setModal({ type: 'newProject' }); }}><Icon name="plus" size={14} /> Nový projekt</button>
            </div>
          )}
        </div>
        <nav className="tree">
          {projectComponents.slice().sort((a, b) => (a.virtual ? 1 : b.virtual ? -1 : a.sort - b.sort)).map(c => {
            const ts = myTopics.filter(t => t.componentId === c.id);
            if (!ts.length) return null;
            return (
              <div key={c.id} className="comp">
                <div className="comp-name"><Icon name="folder" size={14} /> {c.name}</div>
                {ts.map(t => {
                  const n = unreadByTopic(t.id);
                  return (
                    <button key={t.id} className={`topic-link ${view === 'topic' && activeTopic === t.id ? 'is-active' : ''}`} onClick={() => openTopic(t.id)}>
                      <Icon name="hash" size={14} /> <span className="ellipsis">{t.name}</span>
                      {n > 0 && <span className="badge">{n}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
          {!myTopics.length && <div className="muted small pad">{project ? 'V tomto projekte zatiaľ nie si v žiadnej téme.' : 'Zatiaľ nie si v žiadnom projekte.'}</div>}
          {CAN_MESSAGE && project && <button className="new-topic" onClick={() => setModal({ type: 'topic' })}><Icon name="plus" size={14} /> Nová téma</button>}
          {isAdmin && <button className="new-topic" onClick={() => setModal({ type: 'project', tab: 'members' })}><Icon name="plus" size={14} /> Pozvať ľudí</button>}
        </nav>
        <div className="side-bottom">
          {(live !== 'live' || stale) && (
            <button className="conn-warn" onClick={reload} title="Obnoviť">
              {stale ? 'Nepodarilo sa obnoviť dáta – ťukni pre nový pokus' : live === 'offline' ? 'Spojenie prerušené – ťukni pre obnovenie' : 'Pripájam sa…'}
            </button>
          )}
          <button className={`filter ${view === 'mytasks' ? 'is-active' : ''}`} onClick={() => { setView('mytasks'); setPanelId(null); setDrawer(false); }}>
            <Icon name="tasks" /> Moje úlohy <span className="count">{col.working.length + col.returned.length}</span>
          </button>
          <button className="filter" onClick={() => { setView('mytasks'); setPanelId(null); setDrawer(false); }}>
            <Icon name="review" /> Na moju kontrolu {col.review.length > 0 && <span className="badge badge-amber">{col.review.length}</span>}
          </button>
        </div>
      </aside>
      {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}

      {/* ---------- main ---------- */}
      <main className="main">
        <header className="topbar">
          <button className="icon-btn only-mobile" aria-label="Menu" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
          {view === 'topic' && topic ? (
            <div className="title-block">
              <div className="crumb">{(projectOf(topic.projectId) || {}).name || ''} / {(data.components.find(c => c.id === topic.componentId && c.projectId === topic.projectId) || { name: '' }).name}{topic.archived ? ' · archivovaná' : ''}</div>
              <h1>{topic.name}</h1>
            </div>
          ) : view === 'mytasks' ? (
            <div className="title-block"><div className="crumb">Naprieč všetkými témami{data.projects.length > 1 ? ' a projektmi' : ''}</div><h1>Moje úlohy</h1></div>
          ) : (
            <div className="title-block"><div className="crumb">{project ? project.name : ''}</div><h1>Vitaj, {uname(me)}</h1></div>
          )}
          <div className="topbar-right">
            {view === 'topic' && topic && (
              <button className="members" title={`Členovia témy · zakladateľ ${uname(topic.founder)}`} onClick={() => setModal({ type: 'members' })}>
                {topic.members.slice(0, 5).map(id => <Avatar key={id} id={id} size={28} />)}
                {topic.members.length > 5 && <span className="more">+{topic.members.length - 5}</span>}
              </button>
            )}
            {view === 'topic' && topic && isMember && canManageTopic(topic) && (
              <div className="menu-wrap">
                <button className="icon-btn" aria-label="Akcie témy" onClick={() => setMenu(menu === 'topic' ? null : 'topic')}><Icon name="more" /></button>
                {menu === 'topic' && (
                  <div className="dropdown">
                    {!topic.archived && <button className="dd-item" onClick={() => { setMenu(null); setModal({ type: 'topicEdit' }); }}><Icon name="edit" size={14} /> Upraviť tému</button>}
                    <button className="dd-item" onClick={() => { setMenu(null); setModal({ type: 'members' }); }}><Icon name="plus" size={14} /> Členovia témy</button>
                    <button className="dd-item" disabled={busy} onClick={() => doTopicArchive(!topic.archived)}><Icon name="archive" size={14} /> {topic.archived ? 'Obnoviť z archívu' : 'Archivovať'}</button>
                    <div className="dd-sep" />
                    <button className="dd-item danger" onClick={() => { setMenu(null); setModal({ type: 'topicDelete' }); }}><Icon name="trash" size={14} /> Zmazať tému…</button>
                  </div>
                )}
              </div>
            )}
            <button className="icon-btn hide-mobile" aria-label="Pomocník" onClick={() => setModal({ type: 'help' })}><Icon name="help" /></button>
            <div className="menu-wrap">
              <button className="icon-btn" aria-label="Notifikácie" onClick={() => setMenu(menu === 'bell' ? null : 'bell')}>
                <Icon name="bell" />{unread > 0 && <span className="bell-dot">{unread}</span>}
              </button>
              {menu === 'bell' && (
                <div className="dropdown notif-dd">
                  <div className="dd-head"><b>Notifikácie · {uname(me)}</b>{unread > 0 && <button className="link" onClick={markAllRead}>Označiť prečítané</button>}</div>
                  {myNotifs.length === 0 && <div className="muted small pad">Zatiaľ nič.</div>}
                  {myNotifs.slice(0, 25).map(n => (
                    <button key={n.id} className={`notif ${n.read ? '' : n.silent ? 'is-silent' : 'is-unread'}`} onClick={() => markNotifRead(n)}>
                      <span>{n.text}</span><span className="muted small">{data.topics[n.topicId] ? data.topics[n.topicId].name + ' · ' : ''}{whenLabel(n.at)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="menu-wrap">
              <button className="user-btn" onClick={() => setMenu(menu === 'user' ? null : 'user')}>
                <Avatar id={me} size={28} /><span className="hide-mobile">{uname(me)}</span>
              </button>
              {menu === 'user' && (
                <div className="dropdown">
                  <div className="dd-head"><span><b>{uname(me)}</b><br /><span className="muted small">{session.user.email}</span></span></div>
                  <div className="dd-sep" />
                  <button className="dd-item" onClick={() => { setMenu(null); setModal({ type: 'profile' }); }}>Môj profil</button>
                  {project && <button className="dd-item" onClick={() => { setMenu(null); setModal({ type: 'project' }); }}>Nastavenia projektu</button>}
                  <button className="dd-item" onClick={() => { setMenu(null); setModal({ type: 'newProject' }); }}>Nový projekt</button>
                  <button className="dd-item" onClick={() => { setMenu(null); setModal({ type: 'help' }); }}>Pomocník</button>
                  <div className="dd-sep" />
                  <button className="dd-item" onClick={() => { setMenu(null); signOut(); }}>Odhlásiť sa</button>
                </div>
              )}
            </div>
          </div>
        </header>
        {menu && <div className="menu-scrim" onClick={() => setMenu(null)} />}

        {view === 'topic' && !topic && (
          <section className="chat"><div className="empty big-empty">
            <p><b>Zatiaľ tu nie je žiadna téma, v ktorej si členom.</b></p>
            {project
              ? <p>Založ ju tlačidlom <b>+ Nová téma</b> vľavo, alebo počkaj, kým ťa niekto pridá.{isAdmin && <> Kolegov pozveš cez <button className="link" onClick={() => setModal({ type: 'project', tab: 'members' })}>Pozvať ľudí</button>.</>}</p>
              : <p>Založ si <button className="link" onClick={() => setModal({ type: 'newProject' })}>nový projekt</button> alebo počkaj, kým ťa niekto pozve.</p>}
          </div></section>
        )}

        {view === 'topic' && topic && (
          <section className="chat">
            <TaskStrip />
            {focus && panelTask && (
              <div className="focus-bar" style={{ '--c': panelTask.color }}>
                Fokus: <span className="mono">{panelTask.id}</span> {panelTask.title}
                <button className="link" onClick={() => setPanelId(null)}>Zobraziť všetko</button>
              </div>
            )}
            <div className="messages" ref={listRef}>
              {topicMessages.length === 0 && (
                <div className="empty big-empty">
                  <p><b>Téma je zatiaľ prázdna.</b></p>
                  <p>Napíš prvú správu alebo rovno zadaj úlohu, napr. <code>+ Pripraviť podklady @meno pi</code>.</p>
                </div>
              )}
              {buildTimeline(topicMessages, { tasks: data.tasks, mode: feedMode, focus }).map(row => <TimelineRow key={row.key} row={row} focus={focus} />)}
            </div>
            {topic.archived ? (
              <div className="readonly archived-bar">
                <span>Téma je archivovaná – dá sa len čítať.</span>
                {isMember && canManageTopic(topic) && <button className="btn btn-sm" disabled={busy} onClick={() => doTopicArchive(false)}>Obnoviť</button>}
              </div>
            ) : isMember ? (
              <Composer
                members={memberIds} taskList={topicTasks} draft={draft} setDraft={setDraft} inputRef={mainInput}
                context={ctxTask} onClearContext={() => setCtxId(null)} disabled={!CAN_MESSAGE}
                placeholder={ctxTask ? `Píšeš k ${ctxTask.id}…` : 'Napíš správu…'}
                allowFiles={!!ctxTask && isOpen(ctxTask)} onFileError={m => toast(m, 'warn')}
                onSend={(txt, files, step) => handleSend(txt, ctxId, false, files, step)}
              />
            ) : (
              <div className="readonly">Nie si členom tejto témy, môžeš ju len čítať.</div>
            )}
          </section>
        )}

        {view === 'mytasks' && (
          <section className="mytasks">
            <div className="columns">
              <div className="column">
                <div className="col-head"><span className="dot" style={{ background: 'var(--teal)' }} /> Riešim <span className="muted">{col.working.length}</span></div>
                {col.working.map(t => <TaskCard key={t.id} t={t} kind="working" />)}
                {!col.working.length && <div className="empty">Nič otvorené.</div>}
                {col.applauded.length > 0 && <>
                  <div className="col-head sub"><span className="dot" style={{ background: 'var(--green)' }} /> Uzavreté s 👏 (7 dní) <span className="muted">{col.applauded.length}</span></div>
                  {col.applauded.map(t => <TaskCard key={t.id} t={t} kind="applauded" />)}
                </>}
              </div>
              <div className="column">
                <div className="col-head"><span className="dot" style={{ background: 'var(--amber)' }} /> Na moju kontrolu <span className="muted">{col.review.length}</span></div>
                {col.review.map(t => <TaskCard key={t.id} t={t} kind="review" />)}
                {!col.review.length && <div className="empty">Nič nečaká na tvoju kontrolu.</div>}
              </div>
              <div className="column">
                <div className="col-head"><span className="dot" style={{ background: 'var(--violet)' }} /> Vrátené mne <span className="muted">{col.returned.length}</span></div>
                {col.returned.map(t => <TaskCard key={t.id} t={t} kind="returned" />)}
                {!col.returned.length && <div className="empty">Nič vrátené.</div>}
                {col.waiting.length > 0 && <>
                  <div className="col-head sub"><span className="dot" style={{ background: 'var(--muted)' }} /> Čakám na iných <span className="muted">{col.waiting.length}</span></div>
                  {col.waiting.map(t => <TaskCard key={t.id} t={t} kind="waiting" />)}
                </>}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* ---------- task panel ---------- */}
      {panelTask && (() => {
        const t = panelTask;
        const kids = childrenOf(data, t.id);
        const conv = [...data.messages, ...pending].filter(m => m.topicId === t.topicId && m.taskId === t.id);
        const panelFiles = conv.flatMap(m => m.files || []).reverse();   // newest first
        const closer = closerOf(t, data);
        const canAddSub = CAN_TASKS && t.owner === me && isOpen(t) && canWrite;
        return (
          <aside className="panel" style={{ '--c': t.color }}>
            <div className="panel-head">
              <button className="icon-btn only-mobile" aria-label="Späť" onClick={() => setPanelId(null)}><Icon name="back" /></button>
              <span className="swatch" />
              <div className={`panel-title ${t.status === 'cancelled' ? 'is-cancelled' : ''}`}><span className="mono">{t.id}</span> {t.title}</div>
              <TaskMenu t={t} />
              <button className="icon-btn hide-mobile" aria-label="Zavrieť" onClick={() => setPanelId(null)}><Icon name="close" /></button>
            </div>
            <div className="panel-scroll">
              <div className="facts">
                <div><div className="fact-l">Stav</div><StatusPill status={t.status} /></div>
                <div><div className="fact-l">Termín</div><div className="row-ic">{dueField(t)}</div></div>
                <div><div className="fact-l">Vlastník</div><div className="row-ic"><Avatar id={t.owner} size={22} /> {uname(t.owner)}</div></div>
                <div><div className="fact-l">Zadal(a) a uzatvára</div><div className="row-ic"><Avatar id={closer} size={22} /> {uname(closer)}</div></div>
              </div>
              {t.returnReason && t.status === 'open' && <div className="reason big">↩ Vrátené: {t.returnReason} <span className="muted">– {uname(t.returnedBy)}</span></div>}
              {t.status === 'review' && waitLabel(t) && <div className="wait-tag big">⏳ {waitLabel(t)} na kontrole</div>}
              {t.status === 'cancelled' && (
                <div className="closed-note is-cancelled">✕ Zrušil(a) {uname(t.cancelledBy)}{t.cancelReason ? <> – „{t.cancelReason}“</> : ''}</div>
              )}
              {t.status === 'closed' && (
                <div className={`closed-note ${t.applause ? 'has-applause' : ''}`}>
                  {t.applause ? '👏 ' : '✔ '}Uzavrel(a) {uname(t.closedBy)}{t.closeNote ? <> – „{t.closeNote}“</> : ''}
                </div>
              )}
              <div className="panel-actions"><ItemActions t={t} /></div>

              <div className="sec-head">
                <span>Podúlohy ({kids.length})</span>
                {canAddSub && <button className="link" onClick={() => { setPanelDraft('+ '); requestAnimationFrame(() => panelInput.current && panelInput.current.focus()); }}><Icon name="plus" size={13} /> Pridať</button>}
              </div>
              {kids.length === 0 && <div className="muted small">Žiadne podúlohy. {canAddSub ? 'Napíš „+ názov @meno“ do poľa nižšie.' : ''}</div>}
              <div className="subs">
                {kids.map(k => (
                  <div key={k.id} className={`sub ${isDone(k) ? 'is-closed' : ''} ${flash === k.id ? 'is-flash' : ''}`}>
                    <span className={`sub-ic st-${k.status}`}>{k.status === 'closed' ? <Icon name="check" size={12} /> : k.status === 'cancelled' ? <Icon name="close" size={12} /> : null}</span>
                    <div className="sub-main">
                      <div className="sub-title"><span className="mono">{k.id}</span> {k.title}</div>
                      <div className="muted small row-ic">@{uname(k.owner)} {dueField(k, true)}</div>
                      {k.returnReason && k.status === 'open' && <div className="reason">↩ {k.returnReason} <span className="muted">– {uname(k.returnedBy)}</span></div>}
                      {k.status === 'cancelled' && k.cancelReason && <div className="muted small">✕ {k.cancelReason}</div>}
                      <ItemActions t={k} compact />
                    </div>
                    <div className="sub-side"><StatusPill status={k.status} /><TaskMenu t={k} small /></div>
                  </div>
                ))}
              </div>

              {panelFiles.length > 0 && (
                <>
                  <div className="sec-head"><span>Prílohy ({panelFiles.length})</span></div>
                  <FileList files={panelFiles} onPhoto={setViewer} compact />
                </>
              )}

              <div className="sec-head"><span>Konverzácia</span></div>
              <div className="conv">
                {conv.length === 0 && <div className="muted small">Zatiaľ bez správ.</div>}
                {conv.map(m => {
                  if (m.kind === 'system') return <div key={m.id} className="sysline small">{m.time} · {m.text}</div>;
                  if (m.kind === 'created') {
                    const c = data.tasks[m.refId];
                    if (!c) return null;
                    return <div key={m.id} className="sysline small">{m.time} · {uname(m.author)} vytvoril(a) {c.id} {c.title} → {uname(c.owner)}</div>;
                  }
                  return (
                    <div key={m.id} className="conv-msg">
                      <Avatar id={m.author} size={24} />
                      <div><div className="msg-meta"><b>{uname(m.author)}</b> <span className="muted">{m.time}</span></div>
                        {m.deleted ? <div className="msg-text msg-deleted">Správa bola zmazaná.</div>
                          : <>
                            {(m.text || m.edited) && <div className="msg-text"><RichText text={m.text} tasks={data.tasks} onTask={openTask} />{m.edited && <span className="edited"> (upravené)</span>}</div>}
                            <FileList files={m.files || []} onPhoto={setViewer} />
                          </>}</div>
                    </div>
                  );
                })}
              </div>
            </div>
            {canWrite && isOpen(t) && (
              <Composer
                members={memberIds} taskList={topicTasks} draft={panelDraft} setDraft={setPanelDraft} inputRef={panelInput}
                context={t} contextFixed disabled={!CAN_MESSAGE}
                placeholder={`Napíš k ${t.id}…`}
                allowFiles onFileError={m => toast(m, 'warn')}
                onSend={(txt, files, step) => handleSend(txt, t.id, true, files, step)}
              />
            )}
          </aside>
        );
      })()}

      {viewer && <PhotoViewer file={viewer} onClose={closeViewer} />}

      {/* ---------- modals ---------- */}
      {modal && modal.type === 'return' && data.tasks[modal.id] && (
        <ReturnModal t={data.tasks[modal.id]} members={data.topics[data.tasks[modal.id].topicId].members} busy={busy}
          onCancel={() => setModal(null)} onReturn={(to, r) => doReturn(data.tasks[modal.id], to, r)} />
      )}
      {modal && modal.type === 'confirmClose' && data.tasks[modal.id] && (
        <Modal onClose={() => setModal(null)} title={`Uzavrieť ${modal.id}?`}>
          <p>Úloha má {modal.count} {plural(modal.count, 'otvorenú podúlohu', 'otvorené podúlohy', 'otvorených podúloh')}. Uzavretím sa uzavrú aj {modal.count === 1 ? 'ona' : 'ony'}.</p>
          <div className="modal-actions"><button className="btn" onClick={() => setModal(null)}>Zrušiť</button>
            <button className="btn btn-good" disabled={busy} onClick={() => doClose(data.tasks[modal.id], modal.note, true)}>Uzavrieť všetko</button></div>
        </Modal>
      )}
      {celebrate && (
        <div key={celebrate.id} className={`celebrate celebrate-${celebrate.kind}`} aria-live="polite">
          <span className="celebrate-ic">{celebrate.kind === 'closed' ? '👏' : '✓'}</span>
          <span>{celebrate.text}</span>
        </div>
      )}
      {modal && modal.type === 'topic' && (
        <TopicModal me={me} components={realComponents} people={people} busy={busy} onCancel={() => setModal(null)} onCreate={doCreateTopic} />
      )}
      {modal && modal.type === 'members' && topic && (
        <MembersModal topic={topic} me={me} people={projectPeople(data, topic.projectId)} canManage={canManageTopic(topic)} busy={busy}
          onClose={() => setModal(null)} onAdd={u => doMember('add', u)} onRemove={u => doMember('remove', u)} />
      )}
      {modal && modal.type === 'topicEdit' && topic && (
        <TopicEditModal topic={topic} components={data.components.filter(c => c.projectId === topic.projectId && !c.virtual).sort((a, b) => a.sort - b.sort)}
          busy={busy} onCancel={() => setModal(null)} onSave={doTopicEdit} />
      )}
      {modal && modal.type === 'topicDelete' && topic && (
        <DeleteTopicModal topic={topic} openCount={topicTasks.filter(isOpen).length} busy={busy}
          onCancel={() => setModal(null)} onArchive={() => doTopicArchive(true)} onDelete={doTopicDelete} />
      )}
      {modal && modal.type === 'project' && project && (
        <ProjectModal key={project.id} project={project} data={data} me={me} busy={busy} act={projAct} initialTab={modal.tab}
          onClose={() => setModal(null)} />
      )}
      {modal && modal.type === 'newProject' && (
        <NewProjectModal busy={busy} existing={data.projects.map(p => p.key_prefix)} onCancel={() => setModal(null)} onCreate={doCreateProject} />
      )}
      {modal && modal.type === 'profile' && (
        <ProfileModal me={me} email={session.user.email} busy={busy} onCancel={() => setModal(null)} onSave={doProfile} />
      )}
      {modal && modal.type === 'renameTask' && data.tasks[modal.id] && (
        <TextModal title={`Premenovať ${modal.id}`} label="Názov" initial={data.tasks[modal.id].title} busy={busy}
          onCancel={() => setModal(null)} onSave={v => doRename(data.tasks[modal.id], v)} />
      )}
      {modal && modal.type === 'reassign' && data.tasks[modal.id] && (() => {
        const t = data.tasks[modal.id];
        const mySubs = t.parentId ? 0 : childrenOf(data, t.id).filter(k => isOpen(k) && k.owner === t.owner).length;
        return <ReassignModal t={t} me={me} members={data.topics[t.topicId].members} mySubs={mySubs} busy={busy}
          onCancel={() => setModal(null)} onSave={(to, note, mv) => doReassign(t, to, note, mv)} />;
      })()}
      {modal && modal.type === 'cancel' && data.tasks[modal.id] && (
        <TextModal title={`Zrušiť ${modal.id} ${data.tasks[modal.id].title}?`} label="Dôvod (povinný)" placeholder="Napr. už netreba, duplicitné s FD-8" danger
          hint={`Zrušená úloha sa neráta do pokroku témy a ${uname(data.tasks[modal.id].owner)} dostane notifikáciu. Neskôr ju môžeš znovu otvoriť.`}
          submitLabel="Zrušiť úlohu" busy={busy} onCancel={() => setModal(null)} onSave={v => doCancel(data.tasks[modal.id], v)} />
      )}
      {modal && modal.type === 'confirmCancel' && data.tasks[modal.id] && (
        <Modal onClose={() => setModal(null)} title={`Zrušiť ${modal.id}?`}>
          <p>Úloha má {modal.count} {plural(modal.count, 'otvorenú podúlohu', 'otvorené podúlohy', 'otvorených podúloh')}. Zrušia sa spolu s ňou.</p>
          <div className="modal-actions"><button className="btn" onClick={() => setModal(null)}>Späť</button>
            <button className="btn btn-danger" disabled={busy} onClick={() => doCancel(data.tasks[modal.id], modal.reason, true)}>Zrušiť všetko</button></div>
        </Modal>
      )}
      {modal && modal.type === 'reopen' && data.tasks[modal.id] && (
        <TextModal title={`Znovu otvoriť ${modal.id} ${data.tasks[modal.id].title}`} label="Dôvod (povinný)" placeholder="Napr. chyba sa vrátila"
          hint={`Úlohu bude znova riešiť ${uname(data.tasks[modal.id].owner)} – uvidí ju v Moje úlohy → Vrátené mne.`}
          submitLabel="Znovu otvoriť" busy={busy} onCancel={() => setModal(null)} onSave={v => doReopen(data.tasks[modal.id], v)} />
      )}
      {modal && modal.type === 'deleteMsg' && (
        <Modal onClose={() => setModal(null)} title="Zmazať správu?">
          <p>V chate ostane len poznámka „Správa bola zmazaná“.{(() => { const mm = data.messages.find(x => x.id === modal.id); const n = mm && mm.files ? mm.files.length : 0; return n ? ` Zmaže sa aj ${n} ${plural(n, 'príloha', 'prílohy', 'príloh')}.` : ''; })()}</p>
          <div className="modal-actions"><button className="btn" onClick={() => setModal(null)}>Zrušiť</button>
            <button className="btn btn-danger" disabled={busy} onClick={() => doMsgDelete(modal.id)}>Zmazať</button></div>
        </Modal>
      )}
      {modal && modal.type === 'help' && (
        <Modal wide onClose={() => { setModal(null); setHelpSeen(); }} title={`Ako funguje ${APP_NAME}`}>
          <ol className="steps">
            <li><b>Témy</b> vľavo sú hlavné chaty. Vidíš len tie, v ktorých si členom.</li>
            <li>V lište pod názvom témy sú jej <b>úlohy</b>. Ťuknutím otvoríš panel úlohy s podúlohami a konverzáciou, ostatné správy sa stlmia (fokus). Číslo vľavo (napr. 1/3) je pokrok témy.</li>
            <li><b>Moje úlohy</b> vľavo dole: čo riešiš, čo čaká na tvoju kontrolu, čo ti vrátili a na čo čakáš.</li>
            <li><b>Uzatvára ten, kto zadal:</b> riešiteľ označí Hotovo → úloha ide na kontrolu zadávateľovi, ten ju uzavrie (riešiteľ dostane 👏) alebo vráti s dôvodom – tomu istému alebo inému členovi. Zakladateľ témy môže zastúpiť.</li>
            <li><b>Zvonček</b> ukazuje, čo sa týka teba: označenie, priradenie, správa k tvojej úlohe, úloha na tvoju kontrolu, vrátenie, zmena termínu. 👏 príde potichu.</li>
            <li><b>Menu ⋯</b> pri úlohe: premenovať, odovzdať inému, stiahnuť z kontroly, zrušiť (už netreba) alebo znovu otvoriť – ponúkne len to, čo smieš. Pri vlastnej správe ⋯ → upraviť / zmazať.</li>
            <li><b>Projekty</b> prepneš vľavo hore. ⚙ otvorí nastavenia projektu: členovia a pozvánky, komponenty, archív tém. Pozývať ľudí a spravovať komponenty môže admin projektu.</li>
            <li>Na mobile si aplikáciu pridaj na plochu: Safari → Zdieľať → <b>Pridať na plochu</b> (Android: menu → Inštalovať aplikáciu).</li>
          </ol>
          <table className="cheat"><tbody>
            <tr><td><code>@</code></td><td>označí člena témy, dostane notifikáciu</td></tr>
            <tr><td><code>#</code></td><td>odkaz na úlohu</td></tr>
            <tr><td><code>+ názov @meno pi</code></td><td>nová úloha (v paneli podúloha); termín: dnes, zajtra, po–ne, 20.11.</td></tr>
            <tr><td><code>/hotovo</code></td><td>riešiteľ: pošle na kontrolu · zadávateľ: uzavrie (<code>/hotovo vďaka, super</code> pridá poznámku k 👏)</td></tr>
            <tr><td><code>↩ @meno dôvod</code></td><td>vráti položku na kontrole (alebo <code>/vrat</code>)</td></tr>
            <tr><td><code>Esc</code></td><td>zruší lepkavý kontext úlohy</td></tr>
          </tbody></table>
          <div className="modal-actions"><button className="btn btn-primary" onClick={() => { setModal(null); setHelpSeen(); }}>Rozumiem</button></div>
        </Modal>
      )}

      <div className="toasts">{toasts.map(t => <div key={t.id} className={`toast toast-${t.kind}`}>{t.text}</div>)}</div>
    </div>
  );
}

function DueEditor({ t, busy, onCancel, onSave }) {
  const [v, setV] = useState(t.dueDate || '');
  return (
    <span className="due-edit" onClick={e => e.stopPropagation()}>
      <input type="date" value={v} autoFocus onChange={e => setV(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') onCancel(); if (e.key === 'Enter') onSave(v); }} />
      <button className="btn btn-primary btn-sm" disabled={busy || v === (t.dueDate || '')} onClick={() => onSave(v)}>Uložiť</button>
      {t.dueDate && <button className="btn btn-sm" disabled={busy} onClick={() => onSave('')}>Bez termínu</button>}
      <button className="link" onClick={onCancel}>Zrušiť</button>
    </span>
  );
}
