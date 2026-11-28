import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSession, signOut } from './hooks/useSession.js';
import { loadAll, markNotificationsRead } from './api/load.js';
import { isConfigured } from './lib/supabase.js';
import { setPeople, uname } from './lib/people.js';
import { STATUS_ORDER, byKey, rootId, childrenOf, closerOf, plural, buildTimeline } from './lib/format.js';
import { Avatar, StatusPill, StatusDot, Icon, RichText, Modal } from './components/ui.jsx';
import Composer from './components/Composer.jsx';
import Login from './Login.jsx';

// Phase 1: read-only. Phases 2–4 switch writes on via RPC functions.
const CAN_WRITE = false;

const HELP_KEY = 'fd-help-seen-v1';
const helpSeen = () => { try { return !!localStorage.getItem(HELP_KEY); } catch (e) { return true; } };
const setHelpSeen = () => { try { localStorage.setItem(HELP_KEY, '1'); } catch (e) { /* ignore */ } };
let uidC = 0;
const newId = p => `${p}${Date.now().toString(36)}${(uidC++).toString(36)}`;

/* ---------- root: session gate → data → workspace ---------- */
export default function App() {
  if (!isConfigured) return <Splash text="Chýba nastavenie Supabase (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY)." />;
  return <Root />;
}

function Root() {
  const session = useSession();
  const [state, setState] = useState({ status: 'idle' });
  const userId = session ? session.user.id : null;

  const load = useCallback(async () => {
    if (!userId) return;
    setState({ status: 'loading' });
    try {
      const data = await loadAll(userId);
      setPeople(data.people);
      setState({ status: 'ready', data });
    } catch (e) {
      setState({ status: 'error', error: e.message || String(e) });
    }
  }, [userId]);

  useEffect(() => { if (userId) load(); else setState({ status: 'idle' }); }, [userId, load]);

  if (session === undefined) return <Splash text="Načítavam…" />;
  if (!session) return <Login />;
  if (state.status === 'error') return (
    <Splash text="Dáta sa nepodarilo načítať.">
      <p className="muted small">{state.error}</p>
      <div className="modal-actions"><button className="btn" onClick={() => signOut()}>Odhlásiť sa</button><button className="btn btn-primary" onClick={load}>Skúsiť znova</button></div>
    </Splash>
  );
  if (state.status !== 'ready') return <Splash text="Načítavam dáta…" />;
  if (!state.data.people[userId]) return (
    <Splash text="Tvoj účet nemá profil vo FlowDesku.">
      <p className="muted small">Prihlásenie prebehlo, ale chýba profil alebo členstvo v projekte. Napíš správcovi.</p>
      <div className="modal-actions"><button className="btn" onClick={() => signOut()}>Odhlásiť sa</button></div>
    </Splash>
  );
  return <Workspace key={userId} initial={state.data} session={session} />;
}

function Splash({ text, children }) {
  return (
    <div className="login"><div className="login-card">
      <div className="brand login-brand"><span className="logo">F</span> FlowDesk</div>
      <p>{text}</p>{children}
    </div></div>
  );
}

/* ---------- workspace (UI from the prototype) ---------- */
export function Workspace({ initial, session }) {
  const [data, setData] = useState(initial);
  const [view, setView] = useState('topic');
  const [activeTopic, setActiveTopic] = useState(() => {
    const mine = Object.values(initial.topics).filter(t => t.members.includes(initial.me));
    return mine.length ? mine[0].id : null;
  });
  const [panelId, setPanelId] = useState(null);
  const [ctxId, setCtxId] = useState(null);
  const [draft, setDraft] = useState('');
  const [panelDraft, setPanelDraft] = useState('');
  const [toasts, setToasts] = useState([]);
  const [modal, setModal] = useState(null);
  const [menu, setMenu] = useState(null);
  const [drawer, setDrawer] = useState(false);
  const [flash, setFlash] = useState(null);
  const [showClosed, setShowClosed] = useState(false);
  const mainInput = useRef(null);
  const panelInput = useRef(null);
  const listRef = useRef(null);

  useEffect(() => { if (!helpSeen()) setModal({ type: 'help' }); }, []);

  const me = data.me;
  const topic = data.topics[activeTopic];
  const isMember = topic && topic.members.includes(me);
  const panelTask = panelId ? data.tasks[panelId] : null;
  const ctxTask = ctxId ? data.tasks[ctxId] : null;

  const update = fn => setData(prev => { const d = structuredClone(prev); fn(d); return d; });
  const toast = (text, kind = 'info') => {
    const id = newId('t');
    setToasts(ts => [...ts.slice(-2), { id, text, kind }]);
    setTimeout(() => setToasts(ts => ts.filter(t => t.id !== id)), 3800);
  };
  // Phase 1 is read-only: writes come with RPC calls in phases 2–4
  const readOnly = () => toast('Písanie, úlohy a zmeny stavov prídu vo fáze 2–4. Teraz sa dá len čítať.', 'warn');

  /* --- navigation --- */
  const myTopics = Object.values(data.topics).filter(t => t.members.includes(me));
  const openTopic = id => { setActiveTopic(id); setView('topic'); setPanelId(null); setCtxId(null); setDrawer(false); setShowClosed(false); };
  const openTask = (id, opts = {}) => {
    const t = data.tasks[id]; if (!t) return;
    const r = rootId(t);
    if (t.topicId !== activeTopic) { setActiveTopic(t.topicId); setCtxId(null); }
    setView('topic'); setPanelId(r); setDrawer(false);
    if (data.topics[t.topicId].members.includes(me) && !opts.noCtx) setCtxId(r);
    if (t.parentId) { setFlash(t.id); setTimeout(() => setFlash(null), 1600); }
  };

  useEffect(() => {
    if (view === 'topic' && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [data.messages.length, activeTopic, view]);

  /* --- derived --- */
  const myNotifs = data.notifications.filter(n => n.userId === me).slice().reverse();
  const unread = myNotifs.filter(n => !n.read).length;
  const unreadByTopic = id => myNotifs.filter(n => !n.read && n.topicId === id).length;
  const topicTasks = topic ? Object.values(data.tasks).filter(t => t.topicId === topic.id).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true })) : [];
  const topicMessages = topic ? data.messages.filter(m => m.topicId === topic.id) : [];

  const visibleTasks = Object.values(data.tasks).filter(t => data.topics[t.topicId].members.includes(me));
  const col = {
    working: visibleTasks.filter(t => t.owner === me && t.status === 'open' && !t.returnReason),
    review: visibleTasks.filter(t => t.status === 'review' && closerOf(t, data) === me),
    returned: visibleTasks.filter(t => t.owner === me && t.status === 'open' && t.returnReason),
    waiting: visibleTasks.filter(t => t.owner === me && t.status === 'review'),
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
  useEffect(() => {
    if (!panelId) return;
    const ids = new Set([panelId, ...childrenOf(data, panelId).map(c => c.id)]);
    markRead(n => ids.has(n.taskId));
  }, [panelId, me, data.notifications.length]); // eslint-disable-line react-hooks/exhaustive-deps

  /* --- render pieces --- */
  const ItemActions = ({ t, compact }) => {
    const closer = closerOf(t, data);
    const btns = [];
    if (!CAN_WRITE) {
      if (compact) return null;
      const note = t.status === 'review' ? `Čaká na kontrolu – uzatvára ${uname(closer)}` : t.status === 'open' ? `Rieši ${uname(t.owner)}` : null;
      return note ? <span className="muted small">{note}</span> : null;
    }
    if (t.status === 'open' && t.owner === me) {
      btns.push(<button key="d" className="btn btn-primary btn-sm" onClick={e => { e.stopPropagation(); readOnly(); }}><Icon name="check" size={14} /> {closer === me ? 'Hotovo a uzavrieť' : 'Hotovo'}</button>);
    }
    if (t.status === 'review' && closer === me) {
      btns.push(<button key="c" className="btn btn-good btn-sm" onClick={e => { e.stopPropagation(); readOnly(); }}><Icon name="check" size={14} /> Uzavrieť</button>);
      btns.push(<button key="r" className="btn btn-sm" onClick={e => { e.stopPropagation(); readOnly(); }}><Icon name="ret" size={14} /> Vrátiť</button>);
    }
    if (!btns.length) {
      if (compact) return null;
      let note = null;
      if (t.status === 'review') note = `Čaká na kontrolu – uzatvára ${uname(closer)}`;
      else if (t.status === 'open') note = `Rieši ${uname(t.owner)}`;
      return note ? <span className="muted small">{note}</span> : null;
    }
    return <div className="actions">{btns}</div>;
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
        <div className={`event ${dim ? 'is-dim' : ''}`}>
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
          </div>
          <span className="ev-time">{row.items[0].time}</span>
        </div>
      );
    }

    if (row.type === 'system') {
      const m = row.m;
      const dim = focus && m.taskId !== focus;
      const kind = { closed: 'closed', returned: 'returned', review: 'review', due_changed: 'review' }[m.event] || 'review';
      const icon = { closed: 'check', returned: 'ret', review: 'review', due_changed: 'calendar', member_added: 'plus', member_removed: 'close' }[m.event] || 'review';
      const t = m.taskId ? data.tasks[m.taskId] : null;
      return (
        <div className={`event ${dim ? 'is-dim' : ''} ${t ? 'is-link' : ''}`} onClick={t ? () => openTask(t.id) : undefined}>
          <span className={`ev-ic ev-ic-${kind}`}><Icon name={icon} size={12} /></span>
          <div className="ev-body">{m.text.replace(/^(✔|↩)\s*/, '')}</div>
          <span className="ev-time">{m.time}</span>
        </div>
      );
    }

    const { m, cont } = row;
    const dim = focus && m.taskId !== focus;
    const t = m.taskId ? data.tasks[m.taskId] : null;
    const text = <div className="msg-text"><RichText text={m.text} tasks={data.tasks} onTask={openTask} /></div>;
    return (
      <div className={`msg ${cont ? 'is-cont' : ''} ${dim ? 'is-dim' : ''}`}>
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
        {CAN_WRITE && isMember && !t && !panelId && (
          <button className="msg-action" title="Vytvoriť z tejto správy úlohu" onClick={() => { setDraft('+ ' + m.text.replace(/@[\p{L}]+/gu, '').trim() + ' '); requestAnimationFrame(() => mainInput.current && mainInput.current.focus()); }}>+ úloha</button>
        )}
      </div>
    );
  };

  /* strip of the topic's tasks under the header + progress (closed / all tasks) */
  const TaskStrip = () => {
    const roots = topicTasks.filter(t => !t.parentId);
    if (!roots.length) return null;
    const closed = roots.filter(t => t.status === 'closed').length;
    const shown = roots.filter(t => showClosed || t.status !== 'closed')
      .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || byKey(a, b));
    return (
      <div className="task-strip">
        <button className={`strip-progress ${showClosed ? 'is-on' : ''}`} onClick={() => setShowClosed(v => !v)}
          title={showClosed ? 'Skryť uzavreté' : 'Zobraziť aj uzavreté'}>
          <span className="prog"><span style={{ width: `${Math.round((closed / roots.length) * 100)}%` }} /></span>
          {closed}/{roots.length}
        </button>
        {shown.map(t => (
          <button key={t.id} className={`strip-chip ${panelId === t.id ? 'is-active' : ''} ${t.status === 'closed' ? 'is-closed' : ''}`}
            style={{ '--c': t.color }} onClick={() => openTask(t.id)}>
            <StatusDot status={t.status} /><span className="mono">{t.id}</span><span className="strip-title">{t.title}</span>
          </button>
        ))}
        {!shown.length && <span className="strip-empty">Všetko uzavreté</span>}
      </div>
    );
  };

  const TaskCard = ({ t, kind }) => {
    const tp = data.topics[t.topicId];
    const comp = data.components.find(c => c.id === tp.componentId) || { name: '' };
    return (
      <div className={`card card-${kind}`} style={{ '--c': t.color }} onClick={() => openTask(t.id)} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') openTask(t.id); }}>
        <div className="card-top">
          <div>
            <div className="card-title"><span className="mono key">{t.id}</span> {t.title}</div>
            <div className="muted small">{comp.name} / {tp.name}</div>
          </div>
          <Avatar id={t.owner} size={26} />
        </div>
        {t.parentId && <div className="muted small">Podúloha k {t.parentId} {data.tasks[t.parentId].title}</div>}
        {t.due && <div className="muted small row-ic"><Icon name="calendar" size={13} /> {t.due}</div>}
        {kind === 'returned' && <div className="reason">↩ {t.returnReason} <span className="muted">– {uname(t.returnedBy)}</span></div>}
        {kind === 'waiting' && <div className="muted small">Uzatvára {uname(closerOf(t, data))}</div>}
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
        <div className="brand"><span className="logo">F</span> FlowDesk</div>
        <div className="side-label">Projekt</div>
        {data.project && <div className="project"><span className="proj-badge">{data.project.key_prefix}</span> {data.project.name}</div>}
        <nav className="tree">
          {data.components.map(c => {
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
          {!myTopics.length && <div className="muted small pad">Zatiaľ nie si v žiadnej téme.</div>}
          {CAN_WRITE && <button className="new-topic" onClick={() => setModal({ type: 'topic' })}><Icon name="plus" size={14} /> Nová téma</button>}
        </nav>
        <div className="side-bottom">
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
              <div className="crumb">{data.project ? data.project.name : ''} / {(data.components.find(c => c.id === topic.componentId) || { name: '' }).name}</div>
              <h1>{topic.name}</h1>
            </div>
          ) : view === 'mytasks' ? (
            <div className="title-block"><div className="crumb">Naprieč všetkými témami</div><h1>Moje úlohy</h1></div>
          ) : (
            <div className="title-block"><div className="crumb">{data.project ? data.project.name : ''}</div><h1>Vitaj, {uname(me)}</h1></div>
          )}
          <div className="topbar-right">
            {view === 'topic' && topic && (
              <div className="members" title={`Zakladateľ: ${uname(topic.founder)}`}>
                {topic.members.map(id => <Avatar key={id} id={id} size={28} />)}
              </div>
            )}
            <button className="icon-btn" aria-label="Pomocník" onClick={() => setModal({ type: 'help' })}><Icon name="help" /></button>
            <div className="menu-wrap">
              <button className="icon-btn" aria-label="Notifikácie" onClick={() => setMenu(menu === 'bell' ? null : 'bell')}>
                <Icon name="bell" />{unread > 0 && <span className="bell-dot">{unread}</span>}
              </button>
              {menu === 'bell' && (
                <div className="dropdown notif-dd">
                  <div className="dd-head"><b>Notifikácie · {uname(me)}</b>{unread > 0 && <button className="link" onClick={markAllRead}>Označiť prečítané</button>}</div>
                  {myNotifs.length === 0 && <div className="muted small pad">Zatiaľ nič.</div>}
                  {myNotifs.slice(0, 12).map(n => (
                    <button key={n.id} className={`notif ${n.read ? '' : 'is-unread'}`} onClick={() => markNotifRead(n)}>
                      <span>{n.text}</span><span className="muted small">{data.topics[n.topicId] ? data.topics[n.topicId].name + ' · ' : ''}{n.time}</span>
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
            <p>Témy sa budú dať zakladať vo fáze 2. Na test fázy 1 ich pridá SQL skript s ukážkovými dátami.</p>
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
              {buildTimeline(topicMessages).map(row => <TimelineRow key={row.key} row={row} focus={focus} />)}
            </div>
            {isMember ? (
              <Composer
                members={memberIds} taskList={topicTasks} draft={draft} setDraft={setDraft} inputRef={mainInput}
                context={ctxTask} onClearContext={() => setCtxId(null)} disabled={!CAN_WRITE}
                placeholder={!CAN_WRITE ? 'Písanie príde vo fáze 2 – zatiaľ len čítanie' : ctxTask ? `Píšeš k ${ctxTask.id}…` : 'Napíš správu…'}
                onSend={() => { readOnly(); return false; }}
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
        const conv = data.messages.filter(m => m.topicId === t.topicId && m.taskId === t.id);
        const closer = closerOf(t, data);
        const canAddSub = CAN_WRITE && t.owner === me && t.status !== 'closed';
        return (
          <aside className="panel" style={{ '--c': t.color }}>
            <div className="panel-head">
              <button className="icon-btn only-mobile" aria-label="Späť" onClick={() => setPanelId(null)}><Icon name="back" /></button>
              <span className="swatch" />
              <div className="panel-title"><span className="mono">{t.id}</span> {t.title}</div>
              <button className="icon-btn hide-mobile" aria-label="Zavrieť" onClick={() => setPanelId(null)}><Icon name="close" /></button>
            </div>
            <div className="panel-scroll">
              <div className="facts">
                <div><div className="fact-l">Stav</div><StatusPill status={t.status} /></div>
                <div><div className="fact-l">Termín</div><div className="row-ic"><Icon name="calendar" size={14} /> {t.due || '—'}</div></div>
                <div><div className="fact-l">Vlastník</div><div className="row-ic"><Avatar id={t.owner} size={22} /> {uname(t.owner)}</div></div>
                <div><div className="fact-l">Zadal(a) a uzatvára</div><div className="row-ic"><Avatar id={closer} size={22} /> {uname(closer)}</div></div>
              </div>
              {t.returnReason && t.status === 'open' && <div className="reason big">↩ Vrátené: {t.returnReason} <span className="muted">– {uname(t.returnedBy)}</span></div>}
              <div className="panel-actions"><ItemActions t={t} /></div>

              <div className="sec-head">
                <span>Podúlohy ({kids.length})</span>
                {canAddSub && <button className="link" onClick={() => { setPanelDraft('+ '); requestAnimationFrame(() => panelInput.current && panelInput.current.focus()); }}><Icon name="plus" size={13} /> Pridať</button>}
              </div>
              {kids.length === 0 && <div className="muted small">Žiadne podúlohy. {canAddSub ? 'Napíš „+ názov @meno“ do poľa nižšie.' : ''}</div>}
              <div className="subs">
                {kids.map(k => (
                  <div key={k.id} className={`sub ${k.status === 'closed' ? 'is-closed' : ''} ${flash === k.id ? 'is-flash' : ''}`}>
                    <span className={`sub-ic st-${k.status}`}>{k.status === 'closed' ? <Icon name="check" size={12} /> : null}</span>
                    <div className="sub-main">
                      <div className="sub-title"><span className="mono">{k.id}</span> {k.title}</div>
                      <div className="muted small">@{uname(k.owner)}{k.due ? ` · do ${k.due}` : ''}</div>
                      {k.returnReason && k.status === 'open' && <div className="reason">↩ {k.returnReason} <span className="muted">– {uname(k.returnedBy)}</span></div>}
                      <ItemActions t={k} compact />
                    </div>
                    <StatusPill status={k.status} />
                  </div>
                ))}
              </div>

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
                        <div className="msg-text"><RichText text={m.text} tasks={data.tasks} onTask={openTask} /></div></div>
                    </div>
                  );
                })}
              </div>
            </div>
            {isMember && t.status !== 'closed' && (
              <Composer
                members={memberIds} taskList={topicTasks} draft={panelDraft} setDraft={setPanelDraft} inputRef={panelInput}
                context={t} contextFixed disabled={!CAN_WRITE}
                placeholder={!CAN_WRITE ? 'Písanie príde vo fáze 2' : `Napíš k ${t.id}…`}
                onSend={() => { readOnly(); return false; }}
              />
            )}
          </aside>
        );
      })()}

      {/* ---------- modals ---------- */}
      {modal && modal.type === 'help' && (
        <Modal wide onClose={() => { setModal(null); setHelpSeen(); }} title="Ako funguje FlowDesk">
          <ol className="steps">
            <li><b>Témy</b> vľavo sú hlavné chaty. Vidíš len tie, v ktorých si členom.</li>
            <li>V lište pod názvom témy sú jej <b>úlohy</b>. Ťuknutím otvoríš panel úlohy s podúlohami a konverzáciou, ostatné správy sa stlmia (fokus). Číslo vľavo (napr. 1/3) je pokrok témy.</li>
            <li><b>Moje úlohy</b> vľavo dole: čo riešiš, čo čaká na tvoju kontrolu, čo ti vrátili a na čo čakáš.</li>
            <li><b>Uzatvára ten, kto zadal:</b> riešiteľ označí Hotovo → úloha ide na kontrolu zadávateľovi, ten ju uzavrie alebo vráti s dôvodom.</li>
          </ol>
          <table className="cheat"><tbody>
            <tr><td><code>@</code></td><td>označí člena témy, dostane notifikáciu</td></tr>
            <tr><td><code>#</code></td><td>odkaz na úlohu</td></tr>
            <tr><td><code>+ názov @meno pi</code></td><td>nová úloha (v paneli podúloha); termín: dnes, zajtra, po–ne, 20.11.</td></tr>
            <tr><td><code>/hotovo</code></td><td>riešiteľ: pošle na kontrolu · zadávateľ: uzavrie</td></tr>
            <tr><td><code>↩ @meno dôvod</code></td><td>vráti položku na kontrole (alebo <code>/vrat</code>)</td></tr>
            <tr><td><code>Esc</code></td><td>zruší lepkavý kontext úlohy</td></tr>
          </tbody></table>
          <p className="muted small">Stav vývoja: fáza 1 – prihlásenie a čítanie. Písanie správ a úloh príde vo fázach 2–4.</p>
          <div className="modal-actions"><button className="btn btn-primary" onClick={() => { setModal(null); setHelpSeen(); }}>Rozumiem</button></div>
        </Modal>
      )}

      <div className="toasts">{toasts.map(t => <div key={t.id} className={`toast toast-${t.kind}`}>{t.text}</div>)}</div>
    </div>
  );
}
