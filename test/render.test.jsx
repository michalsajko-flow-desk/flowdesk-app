// Renders the workspace with real query output (server-side render catches render-time errors)
import React from 'react';
import { renderToString } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { mapData } from '../src/api/map.js';
import { setPeople } from '../src/lib/people.js';
import { Workspace } from '../src/App.jsx';
import Login from '../src/Login.jsx';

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
