import React, { useState } from 'react';
import { uname, allPeople } from '../lib/people.js';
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

export function TopicModal({ me, components, busy, onCancel, onCreate }) {
  const [name, setName] = useState('');
  const [comp, setComp] = useState(components[0] ? components[0].id : null);
  const [members, setMembers] = useState([me]);
  const toggle = id => { if (id === me) return; setMembers(m => (m.includes(id) ? m.filter(x => x !== id) : [...m, id])); };
  return (
    <Modal title="Nová téma" onClose={onCancel}>
      <label className="field"><span>Názov</span><input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="Napr. Napojenie na NASES" onKeyDown={e => { if (e.key === 'Enter' && name.trim() && !busy) onCreate(name.trim(), comp, members); }} /></label>
      <label className="field"><span>Komponent</span>
        <div className="chips">{components.map(c => <button key={c.id} className={`chip ${comp === c.id ? 'is-sel' : ''}`} onClick={() => setComp(c.id)}>{c.name}</button>)}</div>
      </label>
      <label className="field"><span>Členovia</span>
        <div className="chips">{allPeople().map(u => <button key={u.id} className={`chip ${members.includes(u.id) ? 'is-sel' : ''}`} onClick={() => toggle(u.id)}><Avatar id={u.id} size={20} /> {u.name}{u.id === me ? ' (ty)' : ''}</button>)}</div>
      </label>
      <div className="modal-actions"><button className="btn" onClick={onCancel}>Zrušiť</button><button className="btn btn-primary" disabled={!name.trim() || busy} onClick={() => onCreate(name.trim(), comp, members)}>{busy ? 'Vytváram…' : 'Vytvoriť tému'}</button></div>
    </Modal>
  );
}

export function MembersModal({ topic, me, busy, onClose, onAdd, onRemove }) {
  const [confirm, setConfirm] = useState(null);
  const isFounder = topic.founder === me;
  const others = allPeople().filter(u => !topic.members.includes(u.id));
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
            {isFounder && id !== me && <button className="link member-act" disabled={busy} onClick={() => setConfirm(id)}>Odobrať</button>}
            {!isFounder && id === me && <button className="link member-act" disabled={busy} onClick={() => setConfirm(me)}>Odísť z témy</button>}
          </div>
        ))}
      </div>
      {isFounder ? (
        others.length > 0 && <>
          <div className="sec-head"><span>Pridať z projektu</span></div>
          <div className="chips">{others.map(u => (
            <button key={u.id} className="chip" disabled={busy} onClick={() => onAdd(u.id)}><Avatar id={u.id} size={20} /> {u.name} <Icon name="plus" size={12} /></button>
          ))}</div>
        </>
      ) : <p className="muted small">Členov pridáva a odoberá zakladateľ témy ({uname(topic.founder)}).</p>}
      <div className="modal-actions"><button className="btn" onClick={onClose}>Zavrieť</button></div>
    </Modal>
  );
}
