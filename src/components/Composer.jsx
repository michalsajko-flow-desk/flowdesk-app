import React, { useEffect, useMemo, useRef, useState } from 'react';
import { uname } from '../lib/people.js';
import { ACCEPT, MAX_FILES, prepareFile } from '../lib/files.js';
import { Avatar, Icon, StatusPill } from './ui.jsx';
import { PendingFiles } from './Files.jsx';

/* ---------- composer ---------- */
// allowFiles: 📎 (one button – on a phone it offers the camera, photo library and files)
// onSend(text, files, onStep) → true (clear) | false (keep) | Promise of that (while uploading)
export default function Composer({ members, taskList, draft, setDraft, onSend, context, contextFixed, onClearContext, placeholder, disabled, inputRef, allowFiles, onFileError }) {
  const [caret, setCaret] = useState(0);
  const [sel, setSel] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [files, setFiles] = useState([]);           // { key, name, status: 'prep' | 'ready', item }
  const [sending, setSending] = useState(null);     // progress text while uploading
  const fileInput = useRef(null);

  const addFiles = list => {
    const picked = Array.from(list || []);
    if (!picked.length) return;
    const room = MAX_FILES - files.length;
    if (picked.length > room) onFileError && onFileError(`Naraz sa dá poslať najviac ${MAX_FILES} príloh.`);
    for (const file of picked.slice(0, Math.max(0, room))) {
      const key = Math.random().toString(36).slice(2);
      setFiles(f => [...f, { key, name: file.name, status: 'prep' }]);
      prepareFile(file)
        .then(item => setFiles(f => f.map(x => (x.key === key ? { ...x, status: 'ready', item, name: item.name } : x))))
        .catch(e => { setFiles(f => f.filter(x => x.key !== key)); onFileError && onFileError(e.message); });
    }
  };
  const removeFile = key => setFiles(f => {
    const gone = f.find(x => x.key === key);
    if (gone && gone.item && gone.item.preview) URL.revokeObjectURL(gone.item.preview);
    return f.filter(x => x.key !== key);
  });
  const clearFiles = () => setFiles(f => { f.forEach(x => x.item && x.item.preview && URL.revokeObjectURL(x.item.preview)); return []; });
  const preparing = files.some(f => f.status === 'prep');

  const trig = useMemo(() => {
    const before = draft.slice(0, caret);
    const m = before.match(/(^|\s)([@#])([\p{L}\d.\-]*)$/u);
    if (!m) return null;
    return { ch: m[2], q: m[3], start: before.length - m[3].length - 1 };
  }, [draft, caret]);

  const items = useMemo(() => {
    if (!trig || dismissed) return [];
    const q = trig.q.toLowerCase();
    if (trig.ch === '@') return members.filter(id => uname(id).toLowerCase().startsWith(q)).map(id => ({ key: id, user: id, label: uname(id), insert: '@' + uname(id) }));
    return taskList.filter(t => t.id.toLowerCase().includes(q) || t.title.toLowerCase().includes(q)).slice(0, 8)
      .map(t => ({ key: t.id, label: t.id, sub: t.title, color: t.color, status: t.status, insert: '#' + t.id }));
  }, [trig, dismissed, members, taskList]);

  useEffect(() => { setSel(0); }, [trig && trig.ch, trig && trig.q]);
  useEffect(() => {
    const el = inputRef.current; if (!el) return;
    el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 140) + 'px';
  }, [draft, inputRef]);

  const setCaretTo = pos => requestAnimationFrame(() => { const el = inputRef.current; if (el) { el.focus(); el.setSelectionRange(pos, pos); setCaret(pos); } });

  const pick = it => {
    const before = draft.slice(0, trig.start);
    const after = draft.slice(caret).replace(/^[\p{L}\d.\-]*/u, '').trimStart();
    const nt = before + it.insert + ' ' + after;
    setDraft(nt);
    setCaretTo((before + it.insert + ' ').length);
  };

  const insertChar = ch => {
    if (ch === '+') {
      const nt = draft.startsWith('+') ? draft : '+ ' + draft;
      setDraft(nt); setDismissed(false); setCaretTo(nt.length); return;
    }
    const el = inputRef.current; const pos = el ? el.selectionStart : draft.length;
    const pre = draft.slice(0, pos); const needSpace = pre && !/\s$/.test(pre);
    const nt = pre + (needSpace ? ' ' : '') + ch + draft.slice(pos);
    setDraft(nt); setDismissed(false); setCaretTo(pre.length + (needSpace ? 1 : 0) + 1);
  };

  const send = () => {
    if (sending || preparing) return;
    const ready = files.map(f => f.item);
    const r = onSend(draft, ready, (i, n) => setSending(n > 1 ? `Nahrávam ${i}/${n}…` : 'Nahrávam…'));
    if (r && typeof r.then === 'function') {
      setSending('Nahrávam…');
      r.then(ok => { if (ok) { setDraft(''); setCaret(0); clearFiles(); } }).finally(() => setSending(null));
    } else if (r) { setDraft(''); setCaret(0); clearFiles(); }
  };

  const onKeyDown = e => {
    if (items.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSel((sel + 1) % items.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSel((sel - 1 + items.length) % items.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(items[sel]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setDismissed(true); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); return; }
    if (e.key === 'Escape' && !contextFixed && onClearContext) onClearContext();
  };

  return (
    <div className={`composer ${disabled ? 'is-disabled' : ''}`}
      onDragOver={allowFiles ? e => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault(); } : undefined}
      onDrop={allowFiles ? e => { if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files); } } : undefined}>
      {items.length > 0 && (
        <div className="suggest" role="listbox">
          <div className="suggest-head">{trig.ch === '@' ? 'Členovia témy' : 'Úlohy v téme'}</div>
          {items.map((it, i) => (
            <button key={it.key} className={`suggest-item ${i === sel ? 'is-sel' : ''}`} onMouseDown={e => { e.preventDefault(); pick(it); }} onMouseEnter={() => setSel(i)}>
              {it.user ? <Avatar id={it.user} size={22} /> : <span className="dot" style={{ background: it.color }} />}
              <span className={it.user ? '' : 'mono'}>{it.label}</span>
              {it.sub && <span className="muted ellipsis">{it.sub}</span>}
              {it.status && <StatusPill status={it.status} />}
            </button>
          ))}
        </div>
      )}
      {context && (
        <div className="ctx-row">
          <span className="ctx-chip" style={{ '--c': context.color }}>
            → <span className="mono">{context.id}</span> {context.title}
            {!contextFixed && <button aria-label="Zrušiť kontext" onClick={onClearContext}><Icon name="close" size={12} /></button>}
          </span>
          {!contextFixed && <span className="hint">Správy idú k úlohe · Esc zruší</span>}
        </div>
      )}
      <PendingFiles items={files} onRemove={removeFile} disabled={!!sending} />
      {sending && <div className="upload-state">{sending}</div>}
      <div className="composer-box">
        <textarea
          ref={inputRef} rows={1} value={draft} disabled={disabled} placeholder={placeholder}
          onChange={e => { setDraft(e.target.value); setCaret(e.target.selectionStart); setDismissed(false); }}
          onKeyDown={onKeyDown}
          onKeyUp={e => { if (!['ArrowUp', 'ArrowDown'].includes(e.key)) setCaret(e.target.selectionStart); }}
          onClick={e => setCaret(e.target.selectionStart)}
          onPaste={allowFiles ? e => { const fl = e.clipboardData && e.clipboardData.files; if (fl && fl.length) { e.preventDefault(); addFiles(fl); } } : undefined}
        />
        <div className="composer-tools">
          {allowFiles && (
            <>
              <button title="Priložiť súbor alebo fotku" aria-label="Priložiť súbor alebo fotku" disabled={disabled || !!sending} onClick={() => fileInput.current && fileInput.current.click()}><Icon name="clip" size={17} /></button>
              <input ref={fileInput} type="file" multiple accept={ACCEPT} hidden onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
            </>
          )}
          <button title="Označiť člena" onClick={() => insertChar('@')}>@</button>
          <button title="Odkaz na úlohu" onClick={() => insertChar('#')}>#</button>
          <button title={contextFixed ? 'Nová podúloha' : 'Nová úloha'} onClick={() => insertChar('+')}>+</button>
          <button className="send" title="Odoslať (Enter)" onClick={send} disabled={disabled || !!sending || preparing}><Icon name="send" size={16} /></button>
        </div>
      </div>
    </div>
  );
}
