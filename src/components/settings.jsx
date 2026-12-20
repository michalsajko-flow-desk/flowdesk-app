// Project settings (members, invites, roles, components, archive), new project, profile.
import React, { useState } from 'react';
import { uname, person } from '../lib/people.js';
import { Avatar, Icon, Modal } from './ui.jsx';
import { APP_NAME } from '../lib/brand.js';

export const NAME_RE = /^[\p{L}]{1,30}$/u;
const NAME_HINT = 'Jedno slovo bez medzier a číslic (kvôli @zmienkam), napr. Jana alebo PeterK.';
export const COLORS = ['#2F6F9F', '#B5536B', '#7A5BB5', '#C47A2C', '#0F9D8A', '#4C9A2A', '#C2477A', '#3A8E9E'];

export function inviteText(projectName, email) {
  const url = typeof window !== 'undefined' ? window.location.origin : '';
  return `Ahoj, pozývam ťa do aplikácie ${APP_NAME} (projekt ${projectName}), kde spolu riešime úlohy.\n`
    + `Otvor ${url} a prihlás sa e-mailom ${email} – príde ti 6-miestny kód.\n`
    + 'Na mobile si ju potom pridaj na plochu (Zdieľať → Pridať na plochu).';
}

function Tabs({ tabs, tab, setTab }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={tab === id} className={`tab ${tab === id ? 'is-active' : ''}`} onClick={() => setTab(id)}>{label}</button>
      ))}
    </div>
  );
}

/* ---------- project settings ---------- */
export function ProjectModal({ project, data, me, busy, onClose, act, initialTab = 'members' }) {
  const isAdmin = project.role === 'admin';
  const [tab, setTab] = useState(initialTab);
  const tabs = [['members', 'Členovia'], ['components', 'Komponenty'], ['archive', 'Archív tém'], ['project', 'Projekt']];
  return (
    <Modal wide title={<span><span className="proj-badge">{project.key_prefix}</span> {project.name}</span>} onClose={onClose}>
      <Tabs tabs={tabs} tab={tab} setTab={setTab} />
      {tab === 'members' && <MembersTab project={project} data={data} me={me} busy={busy} isAdmin={isAdmin} act={act} />}
      {tab === 'components' && <ComponentsTab project={project} data={data} busy={busy} isAdmin={isAdmin} act={act} />}
      {tab === 'archive' && <ArchiveTab project={project} data={data} me={me} busy={busy} isAdmin={isAdmin} act={act} />}
      {tab === 'project' && <ProjectTab project={project} data={data} me={me} busy={busy} isAdmin={isAdmin} act={act} />}
    </Modal>
  );
}

function MembersTab({ project, data, me, busy, isAdmin, act }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('member');
  const [sent, setSent] = useState(null);     // { email } – shows the invite text to copy
  const [confirm, setConfirm] = useState(null);
  const members = data.projectMembers.filter(m => m.projectId === project.id)
    .sort((a, b) => (a.role === b.role ? uname(a.userId).localeCompare(uname(b.userId), 'sk') : a.role === 'admin' ? -1 : 1));
  const invites = data.invites.filter(i => i.projectId === project.id);
  const admins = members.filter(m => m.role === 'admin').length;
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const nameOk = !name.trim() || NAME_RE.test(name.trim());

  async function submit() {
    const res = await act.invite(project.id, email.trim(), name.trim(), role);
    if (res === 'invited') setSent({ email: email.trim().toLowerCase() });
    if (res) { setEmail(''); setName(''); setRole('member'); }
  }

  if (confirm) {
    const self = confirm === me;
    return (
      <div className="confirm-box">
        <p><b>{self ? 'Odísť z projektu?' : `Odobrať ${uname(confirm)} z projektu?`}</b></p>
        <p className="muted">{self ? 'Prestaneš vidieť všetky témy projektu.' : `${uname(confirm)} prestane vidieť všetky témy projektu.`} Otvorené položky sa vrátia zadávateľom a témy, ktoré {self ? 'si založil(a)' : 'založil(a)'}, prevezme {self ? 'iný admin' : 'ty'}.</p>
        <div className="modal-actions"><button className="btn" onClick={() => setConfirm(null)}>Zrušiť</button>
          <button className="btn btn-danger" disabled={busy} onClick={async () => { await act.removeMember(project.id, confirm); setConfirm(null); }}>{self ? 'Odísť' : 'Odobrať'}</button></div>
      </div>
    );
  }

  return (
    <>
      <div className="member-list">
        {members.map(m => (
          <div key={m.userId} className="member-row">
            <Avatar id={m.userId} size={26} />
            <span className="member-name">{uname(m.userId)}{m.userId === me ? ' (ty)' : ''}<br /><span className="muted small">{(person(m.userId) || {}).email}</span></span>
            {isAdmin ? (
              <select className="role-select" value={m.role} disabled={busy || (m.role === 'admin' && admins === 1)}
                onChange={e => act.setRole(project.id, m.userId, e.target.value)} aria-label={`Rola ${uname(m.userId)}`}>
                <option value="member">člen</option><option value="admin">admin</option>
              </select>
            ) : <span className="muted small">{m.role === 'admin' ? 'admin' : 'člen'}</span>}
            {isAdmin && m.userId !== me && <button className="link member-act danger" disabled={busy} onClick={() => setConfirm(m.userId)}>Odobrať</button>}
          </div>
        ))}
      </div>

      {isAdmin && invites.length > 0 && <>
        <div className="sec-head"><span>Čakajú na prvé prihlásenie ({invites.length})</span></div>
        <div className="member-list">
          {invites.map(i => (
            <div key={i.email} className="member-row">
              <span className="avatar" style={{ width: 26, height: 26, background: i.color, fontSize: 11, opacity: 0.6 }}>{i.name[0]}</span>
              <span className="member-name">{i.name} <span className="muted small">· {i.role === 'admin' ? 'admin' : 'člen'}</span><br /><span className="muted small">{i.email}</span></span>
              <button className="link member-act" onClick={() => setSent({ email: i.email })}>Text pozvánky</button>
              <button className="link member-act danger" disabled={busy} onClick={() => act.revokeInvite(project.id, i.email)}>Zrušiť</button>
            </div>
          ))}
        </div>
      </>}

      {sent && (
        <div className="invite-sent">
          <p><b>Pozvánka pre {sent.email} je pripravená.</b> Aplikácia zatiaľ neposiela pozývacie e-maily – pošli tento text cez Teams, e-mail alebo SMS:</p>
          <textarea readOnly rows={4} value={inviteText(project.name, sent.email)} onFocus={e => e.target.select()} />
          <div className="modal-actions">
            <button className="btn" onClick={() => setSent(null)}>Zavrieť</button>
            <button className="btn btn-primary" onClick={() => act.copy(inviteText(project.name, sent.email))}>Kopírovať text</button>
          </div>
        </div>
      )}

      {isAdmin ? (
        <>
          <div className="sec-head"><span>Pozvať do projektu</span></div>
          <div className="invite-form">
            <label className="field"><span>E-mail</span>
              <input type="email" inputMode="email" autoComplete="off" value={email} onChange={e => setEmail(e.target.value)} placeholder="meno@firma.sk" /></label>
            <label className="field"><span>Meno v aplikácii</span>
              <input value={name} onChange={e => setName(e.target.value)} placeholder="Jana" />
              <small className={nameOk ? 'muted' : 'field-error'}>{NAME_HINT} Ak už má účet, ostane mu jeho meno.</small></label>
            <label className="field"><span>Rola</span>
              <div className="chips">
                <button className={`chip ${role === 'member' ? 'is-sel' : ''}`} onClick={() => setRole('member')}>Člen</button>
                <button className={`chip ${role === 'admin' ? 'is-sel' : ''}`} onClick={() => setRole('admin')}>Admin</button>
              </div>
              <small className="muted">Admin pozýva ľudí, mení roly a spravuje komponenty.</small></label>
            <div className="modal-actions"><button className="btn btn-primary" disabled={busy || !emailOk || !nameOk} onClick={submit}><Icon name="plus" size={14} /> Pozvať</button></div>
          </div>
        </>
      ) : <p className="muted small">Ľudí do projektu pozýva admin ({members.filter(m => m.role === 'admin').map(m => uname(m.userId)).join(', ')}).</p>}
    </>
  );
}

function ComponentsTab({ project, data, busy, isAdmin, act }) {
  const comps = data.components.filter(c => c.projectId === project.id && !c.virtual).sort((a, b) => a.sort - b.sort);
  const [name, setName] = useState('');
  const [edit, setEdit] = useState(null);      // { id, name }
  const [del, setDel] = useState(null);        // component being deleted
  const [moveTo, setMoveTo] = useState('');
  const topicsIn = id => Object.values(data.topics).filter(t => t.componentId === id).length;

  if (del) {
    const n = topicsIn(del.id);
    return (
      <div className="confirm-box">
        <p><b>Zmazať komponent „{del.name}“?</b></p>
        <p className="muted">{n ? `Je v ňom ${n} ${n === 1 ? 'téma' : n < 5 ? 'témy' : 'tém'}, ktoré vidíš (môžu byť aj ďalšie). Témy ani úlohy sa nemažú.` : 'Nevidíš v ňom žiadne témy. Témy ani úlohy sa nemažú.'}</p>
        <label className="field"><span>Témy presunúť do</span>
          <select value={moveTo} onChange={e => setMoveTo(e.target.value)}>
            <option value="">Bez komponentu</option>
            {comps.filter(c => c.id !== del.id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
        <div className="modal-actions"><button className="btn" onClick={() => setDel(null)}>Zrušiť</button>
          <button className="btn btn-danger" disabled={busy} onClick={async () => { await act.compDelete(del.id, moveTo || null); setDel(null); setMoveTo(''); }}>Zmazať komponent</button></div>
      </div>
    );
  }
  return (
    <>
      <p className="muted small">Komponenty sú priečinky tém v ľavom paneli (napr. Integrácie, Portál).{!isAdmin && ' Spravuje ich admin projektu.'}</p>
      <div className="member-list">
        {comps.map((c, i) => (
          <div key={c.id} className="member-row">
            <Icon name="folder" size={16} />
            {edit && edit.id === c.id ? (
              <span className="inline-edit">
                <input autoFocus value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })}
                  onKeyDown={async e => { if (e.key === 'Enter' && edit.name.trim()) { await act.compRename(c.id, edit.name.trim()); setEdit(null); } if (e.key === 'Escape') setEdit(null); }} />
                <button className="btn btn-sm btn-primary" disabled={busy || !edit.name.trim()} onClick={async () => { await act.compRename(c.id, edit.name.trim()); setEdit(null); }}>Uložiť</button>
              </span>
            ) : <span className="member-name">{c.name}</span>}
            {isAdmin && !(edit && edit.id === c.id) && (
              <span className="row-tools">
                <button className="icon-btn sm" aria-label="Vyššie" disabled={busy || i === 0} onClick={() => act.compMove(c.id, -1)}><Icon name="up" size={14} /></button>
                <button className="icon-btn sm" aria-label="Nižšie" disabled={busy || i === comps.length - 1} onClick={() => act.compMove(c.id, 1)}><Icon name="down" size={14} /></button>
                <button className="icon-btn sm" aria-label="Premenovať" onClick={() => setEdit({ id: c.id, name: c.name })}><Icon name="edit" size={14} /></button>
                <button className="icon-btn sm danger" aria-label="Zmazať" onClick={() => setDel(c)}><Icon name="trash" size={14} /></button>
              </span>
            )}
          </div>
        ))}
        {!comps.length && <div className="muted small pad">Zatiaľ žiadne komponenty – témy budú v skupine „Bez komponentu“.</div>}
      </div>
      {isAdmin && (
        <div className="inline-add">
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Nový komponent, napr. Integrácie"
            onKeyDown={async e => { if (e.key === 'Enter' && name.trim()) { if (await act.compCreate(project.id, name.trim())) setName(''); } }} />
          <button className="btn btn-primary" disabled={busy || !name.trim()} onClick={async () => { if (await act.compCreate(project.id, name.trim())) setName(''); }}><Icon name="plus" size={14} /> Pridať</button>
        </div>
      )}
    </>
  );
}

function ArchiveTab({ project, data, me, busy, isAdmin, act }) {
  const archived = Object.values(data.topics).filter(t => t.projectId === project.id && t.archived && t.members.includes(me));
  return (
    <>
      <p className="muted small">Archivované témy sa nezobrazujú v ľavom paneli, ale ich úlohy a správy ostávajú. Dajú sa len čítať, kým ich neobnovíš.</p>
      <div className="member-list">
        {archived.map(t => {
          const can = isAdmin || t.founder === me;
          return (
            <div key={t.id} className="member-row">
              <Icon name="hash" size={14} />
              <button className="member-name link-plain" onClick={() => act.openTopic(t.id)}>{t.name}</button>
              {can && <button className="link member-act" disabled={busy} onClick={() => act.archive(t.id, false)}>Obnoviť</button>}
            </div>
          );
        })}
        {!archived.length && <div className="muted small pad">Žiadne archivované témy.</div>}
      </div>
    </>
  );
}

function ProjectTab({ project, data, me, busy, isAdmin, act }) {
  const [name, setName] = useState(project.name);
  const [leave, setLeave] = useState(false);
  const admins = data.projectMembers.filter(m => m.projectId === project.id && m.role === 'admin');
  const lastAdmin = isAdmin && admins.length === 1;
  return (
    <>
      <label className="field"><span>Názov projektu</span>
        <input value={name} disabled={!isAdmin} onChange={e => setName(e.target.value)} /></label>
      <p className="muted small">Skratka kľúčov úloh: <b>{project.key_prefix}</b> (napr. {project.key_prefix}-12) – nedá sa zmeniť.</p>
      {isAdmin && <div className="modal-actions"><button className="btn btn-primary" disabled={busy || !name.trim() || name.trim() === project.name} onClick={() => act.renameProject(project.id, name.trim())}>Uložiť názov</button></div>}
      <div className="sec-head"><span>Odísť z projektu</span></div>
      {leave ? (
        <div className="confirm-box">
          <p>Prestaneš vidieť všetky témy projektu „{project.name}“. Otvorené položky sa vrátia zadávateľom, témy, ktoré si založil(a), prevezme iný admin.</p>
          <div className="modal-actions"><button className="btn" onClick={() => setLeave(false)}>Zrušiť</button>
            <button className="btn btn-danger" disabled={busy} onClick={() => act.removeMember(project.id, me)}>Odísť z projektu</button></div>
        </div>
      ) : lastAdmin
        ? <p className="muted small">Si jediný admin. Ak chceš odísť, najprv v záložke Členovia urob adminom niekoho iného.</p>
        : <button className="btn btn-danger-outline" onClick={() => setLeave(true)}>Odísť z projektu…</button>}
    </>
  );
}

/* ---------- new project ---------- */
export function NewProjectModal({ busy, existing, onCancel, onCreate }) {
  const [name, setName] = useState('');
  const [prefix, setPrefix] = useState('');
  const [touched, setTouched] = useState(false);
  const auto = n => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/).filter(Boolean).map(w => w[0]).join('').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  const p = (touched ? prefix : auto(name)).toUpperCase();
  const taken = existing.includes(p);
  const ok = name.trim() && /^[A-Z]{1,6}$/.test(p) && !taken;
  return (
    <Modal title="Nový projekt" onClose={onCancel}>
      <p className="muted small">Projekt = systém alebo oblasť, ktorú tím rieši. Má vlastné komponenty, témy a členov. Staneš sa jeho adminom.</p>
      <label className="field"><span>Názov</span><input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="Napr. Obchodný register" /></label>
      <label className="field"><span>Skratka kľúčov úloh</span>
        <input value={p} maxLength={6} onChange={e => { setTouched(true); setPrefix(e.target.value.toUpperCase().replace(/[^A-Z]/g, '')); }} placeholder="OR" />
        <small className={taken ? 'field-error' : 'muted'}>{taken ? `Skratka ${p} sa už používa.` : `Úlohy budú ${p || 'XX'}-1, ${p || 'XX'}-2… (1–6 písmen bez diakritiky, neskôr sa nedá zmeniť)`}</small></label>
      <div className="modal-actions"><button className="btn" onClick={onCancel}>Zrušiť</button>
        <button className="btn btn-primary" disabled={!ok || busy} onClick={() => onCreate(name.trim(), p)}>{busy ? 'Vytváram…' : 'Vytvoriť projekt'}</button></div>
    </Modal>
  );
}

/* ---------- profile ---------- */
export function ProfileModal({ me, email, busy, onCancel, onSave }) {
  const u = person(me) || { name: '', color: COLORS[0] };
  const [name, setName] = useState(u.name);
  const [color, setColor] = useState(u.color);
  const ok = NAME_RE.test(name.trim());
  return (
    <Modal title="Môj profil" onClose={onCancel}>
      <div className="profile-preview"><span className="avatar" style={{ width: 44, height: 44, background: color, fontSize: 18 }}>{(name || '?')[0]}</span>
        <span><b>{name || '…'}</b><br /><span className="muted small">{email}</span></span></div>
      <label className="field"><span>Meno</span><input value={name} onChange={e => setName(e.target.value)} />
        <small className={ok || !name ? 'muted' : 'field-error'}>{NAME_HINT}</small></label>
      <label className="field"><span>Farba</span>
        <div className="swatches">{COLORS.map(c => (
          <button key={c} className={`swatch-btn ${color === c ? 'is-sel' : ''}`} style={{ background: c }} aria-label={c} onClick={() => setColor(c)} />
        ))}</div></label>
      <div className="modal-actions"><button className="btn" onClick={onCancel}>Zrušiť</button>
        <button className="btn btn-primary" disabled={!ok || busy || (name.trim() === u.name && color === u.color)} onClick={() => onSave(name.trim(), color)}>Uložiť</button></div>
    </Modal>
  );
}
