// Renders the workspace with real query output (server-side render catches render-time errors)
import React from 'react';
import { renderToString } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { mapData } from '../src/api/map.js';
import { setPeople } from '../src/lib/people.js';
import { Workspace } from '../src/App.jsx';
import Login from '../src/Login.jsx';
import { ProjectModal, NewProjectModal, ProfileModal } from '../src/components/settings.jsx';
import { TopicEditModal, DeleteTopicModal, ReassignModal, TextModal, MembersModal, TopicModal } from '../src/components/modals.jsx';
import { projectPeople } from '../src/lib/people.js';

globalThis.localStorage = { getItem: () => '1', setItem: () => {} };
if (renderToString(<Login />).length < 100) throw new Error('Login sa nevykreslil'); console.log('✓ render prihlásenia');
for (const f of process.argv.slice(2)) {
  const raw = JSON.parse(readFileSync(f, 'utf8'));
  const d = mapData(raw, raw.me); setPeople(d.people);
  const html = renderToString(<Workspace data={d} setData={() => {}} session={{ user: { id: raw.me, email: 'x@y.sk' } }} />);
  const must = ['Ukážka – spoločná téma', 'FD-5', 'Pripraviť ponuku', 'Napíš správu', 'Nová téma'];
  const missing = must.filter(x => !html.includes(x));
  const who = raw.profiles.find(p => p.id === raw.me).display_name;
  if (who === 'Tester' && html.includes('len admin')) throw new Error('Tester vidí súkromnú tému!');
  if (who === 'Michal' && !html.includes('len admin')) throw new Error('Admin nevidí svoju tému!');
  console.log('✓ render', who, missing.length ? 'CHÝBA: ' + missing.join(', ') : 'OK', html.includes('len admin') ? '(vidí súkromnú tému)' : '(nevidí súkromnú tému)');
}
// empty workspace (no topics yet)
const raw = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const empty = mapData({ ...raw, topics: [], members: [], tasks: [], messages: [], notifications: [] }, raw.me);
if (!renderToString(<Workspace data={empty} setData={() => {}} session={{ user: { id: raw.me, email: 'x@y.sk' } }} />).includes('Zatiaľ tu nie je žiadna téma')) throw new Error('Prázdny stav'); console.log('✓ render prázdneho stavu');

// migration 006 screens: settings tabs, new project, profile, topic and task modals (admin's view)
{
  const raw = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const d = mapData(raw, raw.me); setPeople(d.people);
  const noop = () => {};
  const act = new Proxy({}, { get: () => noop });
  const proj = d.projects[0];
  if (proj.role !== 'admin') throw new Error('admin nie je admin projektu');
  if (d.projects.length < 2) throw new Error('chýba druhý projekt z fázy 7');
  const r = el => renderToString(el);
  const tabs = { members: 'Pozvať do projektu', components: 'Nový komponent', archive: 'Archivované témy', project: 'Skratka kľúčov' };
  for (const [tab, must] of Object.entries(tabs)) {
    const html = r(<ProjectModal project={proj} data={d} me={d.me} busy={false} act={act} initialTab={tab} onClose={noop} />);
    if (!html.includes(must)) throw new Error(`nastavenia projektu / ${tab}: chýba „${must}“`);
  }
  // a plain member sees no invite form
  const member = { ...proj, role: 'member' };
  if (r(<ProjectModal project={member} data={d} me={d.me} busy={false} act={act} onClose={noop} />).includes('Pozvať do projektu')) throw new Error('člen vidí formulár pozvánky');
  r(<NewProjectModal busy={false} existing={['FD']} onCancel={noop} onCreate={noop} />);
  if (!r(<ProfileModal me={d.me} email="x@y.sk" busy={false} onCancel={noop} onSave={noop} />).includes('Môj profil')) throw new Error('profil');
  const tp = Object.values(d.topics).find(t => t.projectId === proj.id && t.members.includes(d.me));
  const comps = d.components.filter(c => c.projectId === proj.id && !c.virtual);
  r(<TopicEditModal topic={tp} components={comps} busy={false} onCancel={noop} onSave={noop} />);
  r(<DeleteTopicModal topic={tp} openCount={2} busy={false} onCancel={noop} onArchive={noop} onDelete={noop} />);
  r(<MembersModal topic={tp} me={d.me} people={projectPeople(d, proj.id)} canManage busy={false} onClose={noop} onAdd={noop} onRemove={noop} />);
  r(<TopicModal me={d.me} components={comps} people={projectPeople(d, proj.id)} busy={false} onCancel={noop} onCreate={noop} />);
  const t = Object.values(d.tasks).find(x => x.topicId === tp.id && !x.parentId);
  r(<ReassignModal t={t} me={d.me} members={tp.members} mySubs={1} busy={false} onCancel={noop} onSave={noop} />);
  r(<TextModal title="x" label="y" busy={false} onCancel={noop} onSave={noop} />);
  // workspace with a cancelled task and an archived topic still renders
  const raw2 = structuredClone(raw);
  raw2.tasks[0].status = 'cancelled'; raw2.tasks[0].cancel_reason = 'netreba';
  raw2.topics[0].archived_at = new Date().toISOString();
  const d2 = mapData(raw2, raw2.me); setPeople(d2.people);
  r(<Workspace data={d2} setData={noop} session={{ user: { id: raw.me, email: 'x@y.sk' } }} />);
  console.log('✓ render obrazoviek 006 (nastavenia projektu, pozvánky, komponenty, archív, nový projekt, profil, úprava/zmazanie témy, odovzdanie úlohy, zrušená úloha, archivovaná téma)');
}
