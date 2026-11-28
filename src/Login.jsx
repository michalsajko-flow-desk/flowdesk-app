import React, { useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase.js';
import { APP_NAME, APP_INITIAL } from './lib/brand.js';

const LAST_EMAIL = 'fd-last-email';

// Supabase error → understandable Slovak message
function explain(error, step) {
  const msg = (error && error.message) || '';
  const code = (error && error.code) || '';
  if (/database error saving new user|signups not allowed|not allowed/i.test(msg)) return `Tento e-mail nie je pozvaný do aplikácie ${APP_NAME}. Skontroluj preklep alebo požiadaj o pozvánku.`;
  if (/rate limit|too many|security purposes|over_email_send_rate_limit/i.test(msg + code)) return 'Príliš veľa pokusov. Počkaj chvíľu (cca minútu) a skús to znova.';
  if (step === 'code' && /expired|invalid|otp/i.test(msg + code)) return 'Kód nesedí alebo už vypršal. Skús ho prepísať znova, alebo si nechaj poslať nový.';
  if (/fetch|network/i.test(msg)) return 'Nedá sa spojiť so serverom. Skontroluj pripojenie na internet.';
  return msg || 'Niečo sa nepodarilo. Skús to znova.';
}

export default function Login() {
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState(() => { try { return localStorage.getItem(LAST_EMAIL) || ''; } catch (e) { return ''; } });
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const codeRef = useRef(null);

  useEffect(() => { if (step === 'code' && codeRef.current) codeRef.current.focus(); }, [step]);

  const sendCode = async e => {
    if (e) e.preventDefault();
    const addr = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(addr)) { setError('Zadaj platný e-mail.'); return; }
    setBusy(true); setError(''); setInfo('');
    const { error: err } = await supabase.auth.signInWithOtp({ email: addr, options: { shouldCreateUser: true } });
    setBusy(false);
    if (err) { setError(explain(err, 'email')); return; }
    try { localStorage.setItem(LAST_EMAIL, addr); } catch (x) { /* ignore */ }
    setEmail(addr); setCode(''); setStep('code');
    setInfo(`Poslali sme 6-miestny kód na ${addr}. Môže to trvať pár sekúnd, pozri aj spam.`);
  };

  const verify = async (e, override) => {
    if (e) e.preventDefault();
    const token = (override || code).replace(/\D/g, '');
    if (token.length !== 6) { setError('Kód má 6 číslic.'); return; }
    setBusy(true); setError('');
    const { error: err } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
    setBusy(false);
    if (err) setError(explain(err, 'code'));
    // on success onAuthStateChange swaps the screen
  };

  const onCode = v => {
    const digits = v.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (digits.length === 6 && !busy) verify(null, digits);
  };

  return (
    <div className="login">
      <div className="login-card">
        <div className="brand login-brand"><span className="logo">{APP_INITIAL}</span> {APP_NAME}</div>
        {step === 'email' ? (
          <form onSubmit={sendCode}>
            <h1>Prihlásenie</h1>
            <p className="muted">Zadaj e-mail, na ktorý ťa pozvali. Pošleme ti 6-miestny kód – heslo netreba.</p>
            <label className="field"><span>E-mail</span>
              <input type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                value={email} onChange={e => { setEmail(e.target.value); setError(''); }} placeholder="meno@firma.sk" autoFocus />
            </label>
            {error && <div className="login-error" role="alert">{error}</div>}
            <button className="btn btn-primary login-btn" type="submit" disabled={busy}>{busy ? 'Posielam…' : 'Poslať kód'}</button>
          </form>
        ) : (
          <form onSubmit={verify}>
            <h1>Zadaj kód</h1>
            {info && <p className="muted">{info}</p>}
            <label className="field"><span>Kód z e-mailu</span>
              <input ref={codeRef} className="code-input" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*"
                maxLength={6} value={code} onChange={e => { onCode(e.target.value); setError(''); }} placeholder="••••••" />
            </label>
            {error && <div className="login-error" role="alert">{error}</div>}
            <button className="btn btn-primary login-btn" type="submit" disabled={busy || code.length !== 6}>{busy ? 'Overujem…' : 'Prihlásiť sa'}</button>
            <div className="login-links">
              <button type="button" className="link" onClick={() => { setStep('email'); setError(''); setInfo(''); }}>Iný e-mail</button>
              <button type="button" className="link" disabled={busy} onClick={() => sendCode()}>Poslať nový kód</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
