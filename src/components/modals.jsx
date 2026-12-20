import React, { useState } from 'react';
import { uname } from '../lib/people.js';
import { Avatar, Icon, Modal } from './ui.jsx';

export function ReturnModal({ t, members, busy, onCancel, onReturn }) {
  const [to, setTo] = useState(t.owner);
  const [reason, setReason] = useState('');
  return (
    <Modal title={`Vrátiť ${t.id} ${t.title}`} onClose={onCancel}>
      <label className="field"><span>Komu</span>
        <div className="chips">{members.map(id => (
          <button key={id} className={`chip ${to === id ? 'is-sel' : ''}`} onClick={() => setTo(id)}><Avatar id={id} size={20} /> {uname(id)}</button>
        ))}</div>
      </label>
      <label className="field"><span>Dôvod (povinný)</span>
        <textarea autoFocus rows={3} value={reason} onChange={e => setReason(e.target.value)} placeholder="Napr. chýba DPH v cenníku" />
      </label>
      <div className="modal-actions"><button className="btn" onClick={onCancel}>Zrušiť</button>
        <button className="btn btn-primary" disabled={!reason.trim() || busy} onClick={() => onReturn(to, reason.trim())}><Icon name="ret" size={14} /> Vrátiť</button></div>
    </Modal>
  );
}

export function TopicModal({ me, components, people, busy, onCancel, onCreate }) {
  const [name, setName] = useState('');
  const [comp, setComp] = useState(components[0] ? components[0].id : null);
  const [members, setMembers] = useState([me]);
  const toggle = id => { if (id === me) return; setMembers(m => (m.includes(id) ? m.filter(x => x !== id) : [...m, id])); };
  return (
    <Modal title="Nová téma" onClose={onCancel}>
      <label className="field"><span>Názov</span><input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="Napr. Napojenie na NASES" onKeyDown={e => { if (e.key === 'Enter' && name.trim() && !busy) onCreate(name.trim(), comp, members); }} /></label>
      <label className="field"><span>Komponent</span>
        <div className="chips">
          {components.map(c => <button key={c.id} className={`chip ${comp === c.id ? 'is-sel' : ''}`} onClick={() => setComp(c.id)}>{c.name}</button>)}
          <button className={`chip ${!comp || comp === '__none' ? 'is-sel' : ''}`} onClick={() => setComp(null)}>Bez komponentu</button>
        </div>
      </label>
      <label className="field"><span>Členovia</span>
        <div className="chips">{people.map(u => <button key={u.id} className={`chip ${members.includes(u.id) ? 'is-sel' : ''}`} onClick={() => toggle(u.id)}><Avatar id={u.id} size={20} /> {u.name}{u.id === me ? ' (ty)' : ''}</button>)}</div>
      </label>
      <div className="modal-actions"><button className="btn" onClick={onCancel}>Zrušiť</button><button className="btn btn-primary" disabled={!name.trim() || busy} onClick={() => onCreate(name.trim(), comp, members)}>{busy ? 'Vytváram…' : 'Vytvoriť tému'}</button></div>
    </Modal>
  );
}

export function MembersModal({ topic, me, people, canManage, busy, onClose, onAdd, onRemove }) {
  const [confirm, setConfirm] = useState(null);
  const isFounder = canManage;   // founder or project admin (the database checks again)
  const others = topic.archived ? [] : people.filter(u => !topic.members.includes(u.id));
  if (confirm) {
    const self = confirm === me;
    return (
      <Modal title={self ? 'Odísť z témy?' : `Odobrať ${uname(confirm)}?`} onClose={() => setConfirm(null)}>
        <p>{self ? 'Tvoje otvorené úlohy a podúlohy v téme sa vrátia tým, ktorí ich zadali.' : `Otvorené položky, ktoré ${uname(confirm)} rieši, sa vrátia zadávateľom. Kde uzatváral(a), prevezme to zakladateľ.`} Tému potom {self ? 'neuvidíš' : 'neuvidí'}.</p>
        <div className="modal-actions"><button className="btn" onClick={() => setConfirm(null)}>Zrušiť</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => { onRemove(confirm); setConfirm(null); }}>{self ? 'Odísť' : 'Odobrať'}</button></div>
      </Modal>
    );
  }
  return (
    <Modal title={`Členovia · ${topic.name}`} onClose={onClose}>
      <div className="member-list">
        {topic.members.map(id => (
          <div key={id} className="member-row">
            <Avatar id={id} size={26} /> <span>{uname(id)}{id === me ? ' (ty)' : ''}</span>
            {id === topic.founder && <span className="muted small">zakladateľ</span>}
            {isFounder && id !== me && id !== topic.founder && <button className="link member-act" disabled={busy} onClick={() => setConfirm(id)}>Odobrať</button>}
            {id === me && id !== topic.founder && <button className="link member-act" disabled={busy} onClick={() => setConfirm(me)}>Odísť z témy</button>}
          </div>
        ))}
      </div>
      {isFounder ? (
        others.length > 0 ? <>
          <div className="sec-head"><span>Pridať z projektu</span></div>
          <div className="chips">{others.map(u => (
            <button key={u.id} className="chip" disabled={busy} onClick={() => onAdd(u.id)}><Avatar id={u.id} size={20} /> {u.name} <Icon name="plus" size={12} /></button>
          ))}</div>
        </> : !topic.archived && <p className="muted small">Všetci z projektu už sú v téme. Nových ľudí pozve admin v nastaveniach projektu.</p>
      ) : <p className="muted small">Členov pridáva a odoberá zakladateľ témy ({uname(topic.founder)}).</p>}
      <div className="modal-actions"><button className="btn" onClick={onClose}>Zavrieť</button></div>
    </Modal>
  );
}

/* ---------- topic: edit, delete ---------- */
export function TopicEditModal({ topic, components, busy, onCancel, onSave }) {
  const [name, setName] = useState(topic.name);
  const [comp, setComp] = useState(topic.componentId === '__none' ? null : topic.componentId);
  const changed = name.trim() !== topic.name || (comp || '__none') !== topic.componentId;
  return (
    <Modal title="Upraviť tému" onClose={onCancel}>
      <label className="field"><span>Názov</span><input autoFocus value={name} onChange={e => setName(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && name.trim() && changed && !busy) onSave(name.trim(), comp); }} /></label>
      <label className="field"><span>Komponent</span>
        <div className="chips">
          {components.map(c => <button key={c.id} className={`chip ${comp === c.id ? 'is-sel' : ''}`} onClick={() => setComp(c.id)}>{c.name}</button>)}
          <button className={`chip ${!comp ? 'is-sel' : ''}`} onClick={() => setComp(null)}>Bez komponentu</button>
        </div></label>
      <div className="modal-actions"><button className="btn" onClick={onCancel}>Zrušiť</button>
        <button className="btn btn-primary" disabled={!name.trim() || !changed || busy} onClick={() => onSave(name.trim(), comp)}>Uložiť</button></div>
    </Modal>
  );
}

export function DeleteTopicModal({ topic, openCount, busy, onCancel, onArchive, onDelete }) {
  const [confirm, setConfirm] = useState('');
  return (
    <Modal title={`Zmazať tému „${topic.name}“?`} onClose={onCancel}>
      <p>Zmažú sa natrvalo <b>všetky úlohy, podúlohy a správy</b> tejto témy{openCount ? ` (otvorených položiek: ${openCount})` : ''}. Nedá sa to vrátiť.</p>
      {!topic.archived && <p className="muted small">Bezpečnejšie je tému <button className="link" onClick={onArchive}>archivovať</button> – zmizne zo zoznamu, ale dáta ostanú.</p>}
      <label className="field"><span>Na potvrdenie prepíš názov témy</span><input value={confirm} onChange={e => setConfirm(e.target.value)} placeholder={topic.name} /></label>
      <div className="modal-actions"><button className="btn" onClick={onCancel}>Zrušiť</button>
        <button className="btn btn-danger" disabled={confirm.trim() !== topic.name || busy} onClick={() => onDelete(confirm.trim())}>Zmazať natrvalo</button></div>
    </Modal>
  );
}

/* ---------- task: rename, reassign, cancel / reopen ---------- */
export function TextModal({ title, label, initial = '', placeholder, required = true, multiline, submitLabel = 'Uložiť', danger, hint, busy, onCancel, onSave }) {
  const [v, setV] = useState(initial);
  const ok = (!required || v.trim()) && v.trim() !== initial.trim();
  const props = { autoFocus: true, value: v, onChange: e => setV(e.target.value), placeholder };
  return (
    <Modal title={title} onClose={onCancel}>
      {hint && <p className="muted small">{hint}</p>}
      <label className="field"><span>{label}</span>
        {multiline ? <textarea rows={3} {...props} />
          : <input {...props} onKeyDown={e => { if (e.key === 'Enter' && ok && !busy) onSave(v.trim()); }} />}</label>
      <div className="modal-actions"><button className="btn" onClick={onCancel}>Zrušiť</button>
        <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={!ok || busy} onClick={() => onSave(v.trim())}>{submitLabel}</button></div>
    </Modal>
  );
}

export function ReassignModal({ t, me, members, mySubs, busy, onCancel, onSave }) {
  const others = members.filter(id => id !== t.owner);
  const [to, setTo] = useState(others[0] || null);
  const [note, setNote] = useState('');
  const [moveSubs, setMoveSubs] = useState(true);
  const self = t.owner === me;
  return (
    <Modal title={`${self ? 'Odovzdať' : 'Preradiť'} ${t.id} ${t.title}`} onClose={onCancel}>
      <p className="muted small">{self
        ? `Úlohu prevezme iný člen témy. ${t.closer === me ? '' : `${uname(t.closer)} (zadávateľ) dostane notifikáciu, uzatvárať bude stále on(a).`}`
        : `Teraz rieši ${uname(t.owner)}. Nový vlastník dostane notifikáciu${t.status === 'review' ? ', úloha sa vráti do stavu Otvorená' : ''}.`}</p>
      <label className="field"><span>Komu</span>
        <div className="chips">{others.map(id => (
          <button key={id} className={`chip ${to === id ? 'is-sel' : ''}`} onClick={() => setTo(id)}><Avatar id={id} size={20} /> {uname(id)}</button>
        ))}</div>
        {!others.length && <small className="muted">V téme nie je nikto ďalší – najprv pridaj člena.</small>}
      </label>
      <label className="field"><span>Poznámka (voliteľná)</span>
        <input value={note} onChange={e => setNote(e.target.value)} placeholder="Napr. idem na dovolenku, podklady sú v FD-8" /></label>
      {mySubs > 0 && (
        <label className="check"><input type="checkbox" checked={moveSubs} onChange={e => setMoveSubs(e.target.checked)} />
          Presunúť aj podúlohy, ktoré rieši {uname(t.owner)} ({mySubs})</label>
      )}
      <div className="modal-actions"><button className="btn" onClick={onCancel}>Zrušiť</button>
        <button className="btn btn-primary" disabled={!to || busy} onClick={() => onSave(to, note.trim(), mySubs > 0 && moveSubs)}>{self ? 'Odovzdať' : 'Preradiť'}</button></div>
    </Modal>
  );
}
