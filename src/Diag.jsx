import React, { useEffect, useState } from 'react';
import { supabase, isConfigured, SUPABASE_URL } from './lib/supabase.js';
import { APP_NAME, APP_INITIAL } from './lib/brand.js';

// Fáza 0: kontrola napojenia na Supabase. Otvor /?diag
// Nulové UUID + volanie RPC ako anonym → očakávame „permission denied“ (42501):
// to znamená, že URL aj kľúč sú správne a schéma 001 je nahraná.
async function check() {
  if (!isConfigured) return { ok: false, text: 'Chýba VITE_SUPABASE_URL alebo VITE_SUPABASE_PUBLISHABLE_KEY (Netlify → Environment variables, potom nový deploy).' };
  const { error } = await supabase.rpc('is_project_member', { p_project: '00000000-0000-0000-0000-000000000000' });
  if (!error) return { ok: true, text: 'Spojenie OK (funkcia odpovedala).' };
  if (error.code === '42501') return { ok: true, text: 'Spojenie OK – kľúč platí a schéma 001 je nahraná (anonym nemá prístup, tak to má byť).' };
  if (error.code === 'PGRST202') return { ok: false, text: 'Kľúč platí, ale funkcia sa nenašla – skontroluj, či 001_schema.sql prebehlo celé bez chyby.' };
  return { ok: false, text: `Chyba: ${error.code || ''} ${error.message || error}` };
}

export default function Diag() {
  const [res, setRes] = useState(null);
  useEffect(() => { check().then(setRes).catch(e => setRes({ ok: false, text: String(e) })); }, []);
  const row = (k, v) => <tr><td style={{ padding: '4px 12px 4px 0', color: '#5b6b68' }}>{k}</td><td><code>{v}</code></td></tr>;
  return (
    <div style={{ fontFamily: 'Inter, system-ui, sans-serif', padding: 24, maxWidth: 560 }}>
      <h2 style={{ fontFamily: 'Space Grotesk, sans-serif' }}>{APP_NAME} – diagnostika</h2>
      <table><tbody>
        {row('Supabase URL', SUPABASE_URL || '— nenastavené —')}
        {row('Kľúč', isConfigured ? 'nastavený' : '— nenastavený —')}
        {row('Verzia', `${import.meta.env.MODE} · ${__BUILD_TIME__} UTC · ${__COMMIT__}`)}
      </tbody></table>
      <p style={{ marginTop: 16, padding: 12, borderRadius: 8, background: res ? (res.ok ? '#E3F4EC' : '#FBE6E6') : '#EEF2F1' }}>
        {res ? `${res.ok ? '✅' : '❌'} ${res.text}` : 'Overujem…'}
      </p>
      <p><a href="/">← späť do aplikácie</a></p>
    </div>
  );
}
