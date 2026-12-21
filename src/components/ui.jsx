import React, { useEffect } from 'react';
import { person } from '../lib/people.js';
import { STATUS } from '../lib/format.js';

export function Avatar({ id, size = 28 }) {
  const u = person(id);
  if (!u) return null;
  return <span className="avatar" title={u.name} style={{ width: size, height: size, background: u.color, fontSize: size * 0.42 }}>{u.name[0]}</span>;
}
export function StatusPill({ status }) {
  const s = STATUS[status] || STATUS.open;
  return <span className={`pill pill-${s.cls}`}>{s.label}</span>;
}
export function StatusDot({ status }) {
  return <span className={`sdot st-${status}`} title={(STATUS[status] || STATUS.open).label} />;
}
export function Icon({ name, size = 16 }) {
  const p = {
    hash: 'M5 9h14M5 15h14M10 3 8 21M16 3l-2 18',
    check: 'M5 12l5 5L20 7',
    close: 'M6 6l12 12M18 6 6 18',
    bell: 'M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4',
    tasks: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
    review: 'M12 8v4l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',
    plus: 'M12 5v14M5 12h14',
    back: 'M15 6l-6 6 6 6',
    menu: 'M4 7h16M4 12h16M4 17h16',
    send: 'M4 12l16-8-6 16-2-7-8-1z',
    ret: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
    help: 'M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',
    folder: 'M3 7h6l2 2h10v10H3z',
    calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
    up: 'M6 15l6-6 6 6',
    down: 'M6 9l6 6 6-6',
    archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
    chevron: 'M8 10l4 4 4-4',
    clip: 'M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4L15.5 7.4',
  }[name];
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 3.2 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={p} /></svg>;
}

/* renders text with @mentions and #task links */
export function RichText({ text, tasks, onTask }) {
  const parts = text.split(/(@[\p{L}]+|#[A-Z]{1,6}-\d+(?:\.\d+)?)/u);
  return parts.map((p, i) => {
    if (/^@[\p{L}]+$/u.test(p)) return <span key={i} className="mention">{p}</span>;
    if (/^#[A-Z]{1,6}-\d/.test(p)) {
      const id = p.slice(1); const t = tasks[id];
      if (t) return <button key={i} className="tasklink" style={{ '--c': t.color }} onClick={() => onTask(id)}>{p}</button>;
    }
    return <React.Fragment key={i}>{p}</React.Fragment>;
  });
}

export function Modal({ title, children, onClose, wide }) {
  useEffect(() => {
    const h = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head"><h2>{title}</h2><button className="icon-btn" aria-label="Zavrieť" onClick={onClose}><Icon name="close" /></button></div>
        {children}
      </div>
    </div>
  );
}
