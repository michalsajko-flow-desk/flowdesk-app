import React, { useState } from 'react';
import { uname, allPeople } from '../lib/people.js';
import { Avatar, Icon, Modal } from './ui.jsx';

export function ReturnModal({ t, members, onCancel, onReturn }) {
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
        <button className="btn btn-primary" disabled={!reason.trim()} onClick={() => onReturn(to, reason.trim())}><Icon name="ret" size={14} /> Vrátiť</button></div>
    </Modal>
  );
}

export function TopicModal({ me, components, onCancel, onCreate }) {
  const [name, setName] = useState('');
  const [comp, setComp] = useState(components[0] ? components[0].id : null);
  const [members, setMembers] = useState([me]);
  const toggle = id => { if (id === me) return; setMembers(m => (m.includes(id) ? m.filter(x => x !== id) : [...m, id])); };
  return (
    <Modal title="Nová téma" onClose={onCancel}>
      <label className="field"><span>Názov</span><input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="Napr. Napojenie na NASES" onKeyDown={e => { if (e.key === 'Enter' && name.trim()) onCreate(name.trim(), comp, members); }} /></label>
      <label className="field"><span>Komponent</span>
        <div className="chips">{components.map(c => <button key={c.id} className={`chip ${comp === c.id ? 'is-sel' : ''}`} onClick={() => setComp(c.id)}>{c.name}</button>)}</div>
      </label>
      <label className="field"><span>Členovia</span>
        <div className="chips">{allPeople().map(u => <button key={u.id} className={`chip ${members.includes(u.id) ? 'is-sel' : ''}`} onClick={() => toggle(u.id)}><Avatar id={u.id} size={20} /> {u.name}{u.id === me ? ' (ty)' : ''}</button>)}</div>
      </label>
      <div className="modal-actions"><button className="btn" onClick={onCancel}>Zrušiť</button><button className="btn btn-primary" disabled={!name.trim()} onClick={() => onCreate(name.trim(), comp, members)}>Vytvoriť tému</button></div>
    </Modal>
  );
}
