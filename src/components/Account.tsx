import { useEffect, useState, type FormEvent } from 'react';
import {
  GoogleAuthProvider,
  isSignInWithEmailLink,
  onAuthStateChanged,
  sendSignInLinkToEmail,
  signInWithEmailLink,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, db } from '../lib/firebase';
import { minimumAge } from '../lib/age';
import { loadProfile, recoverPrivateKey, registerProfile, resetKeys, RegistrationError, ALIAS_MAX, type Profile } from '../lib/identity';
import { deleteKey, loadKey, saveKey } from '../lib/keystore';
import { keyMatchesPublic } from '../lib/crypto';
import { t, tp, type Locale, type MessageKey } from '../i18n';

const COUNTRY = 'ES'; // MVP: región por defecto; se elegirá por grupo en el módulo de Grupos.
const EMAIL_KEY = 'emailForSignIn';

type View =
  | { name: 'loading' }
  | { name: 'signedOut' }
  | { name: 'confirmEmail' }
  | { name: 'profile'; user: User }
  | { name: 'recovery'; user: User; code: string }
  | { name: 'recover'; user: User; stale?: boolean }
  | { name: 'reset'; user: User }
  | { name: 'ready'; user: User; profile: Profile };

export default function Account({ privacyHref, locale }: { privacyHref: string; locale: Locale }) {
  // El idioma lo fija la página (/acceso/ o /en/access/), no el navegador. Los emails de
  // Firebase (enlace de acceso) y la ventana de Google también salen en ese idioma.
  auth.languageCode = locale;
  const [view, setView] = useState<View>({ name: 'loading' });
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const tr = (k: MessageKey) => t(locale, k);

  async function route(user: User | null) {
    if (!user) return setView(isSignInWithEmailLink(auth, location.href) && !localStorage.getItem(EMAIL_KEY) ? { name: 'confirmEmail' } : { name: 'signedOut' });
    const profile = await loadProfile(db, user.uid);
    if (!profile) return setView({ name: 'profile', user });
    const key = await loadKey(user.uid);
    if (key && !(await keyMatchesPublic(key, profile.publicKey))) {
      // Las claves se renovaron desde otro dispositivo: la copia de aquí ya no sirve.
      await deleteKey(user.uid);
      return setView({ name: 'recover', user, stale: true });
    }
    setView(key ? { name: 'ready', user, profile } : { name: 'recover', user });
  }

  useEffect(() => {
    let off = () => {};
    (async () => {
      // Vuelta desde el enlace mágico.
      if (isSignInWithEmailLink(auth, location.href)) {
        const email = localStorage.getItem(EMAIL_KEY);
        if (email) {
          try {
            await signInWithEmailLink(auth, email, location.href);
            localStorage.removeItem(EMAIL_KEY);
            history.replaceState(null, '', location.pathname);
          } catch {
            setError('account.error.generic');
          }
        }
      }
      off = onAuthStateChanged(auth, (u) => void route(u).catch(() => setError('account.error.generic')));
    })();
    return () => off();
  }, []);

  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      if (e instanceof RegistrationError) setError(e.code === 'underage' ? 'account.error.underage' : 'account.error.alias');
      else setError('account.error.generic');
    } finally {
      setBusy(false);
    }
  };

  const onGoogle = () => guard(async () => void (await signInWithPopup(auth, new GoogleAuthProvider())));

  const onEmail = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email') ?? '').trim();
    return guard(async () => {
      await sendSignInLinkToEmail(auth, email, { url: location.origin + location.pathname, handleCodeInApp: true });
      localStorage.setItem(EMAIL_KEY, email);
      setEmailSent(true);
    });
  };

  const onConfirmEmail = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email') ?? '').trim();
    return guard(async () => {
      await signInWithEmailLink(auth, email, location.href);
      history.replaceState(null, '', location.pathname);
    });
  };

  const onProfile = (user: User) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    return guard(async () => {
      const { recoveryCode, privateKey } = await registerProfile(db, user.uid, {
        alias: String(f.get('alias') ?? ''),
        declaredAge: f.get('age') ? minimumAge(COUNTRY) : 0,
        countryCode: COUNTRY,
      });
      await saveKey(user.uid, privateKey);
      setView({ name: 'recovery', user, code: recoveryCode });
    });
  };

  const onRecover = (user: User) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code') ?? '');
    return guard(async () => {
      let key: CryptoKey;
      try {
        key = await recoverPrivateKey(db, user.uid, code);
      } catch {
        setError('account.error.code');
        return;
      }
      await saveKey(user.uid, key);
      await route(user);
    });
  };

  // Cerrar sesión conserva la clave en este dispositivo: al volver a entrar no hace falta el código.
  // En un ordenador compartido se puede pedir además borrarla.
  const onSignOut = (user: User, wipeKey: boolean) => () =>
    guard(async () => {
      if (wipeKey) await deleteKey(user.uid);
      await signOut(auth);
    });

  // "Empezar de nuevo" sin código de recuperación: claves nuevas (lo cifrado con las antiguas se pierde).
  const onReset = (user: User) => () =>
    guard(async () => {
      const { recoveryCode, privateKey } = await resetKeys(db, user.uid);
      await saveKey(user.uid, privateKey);
      setView({ name: 'recovery', user, code: recoveryCode });
    });

  const Err = () => (error ? <p role="alert" className="acc-error">{tr(error)}</p> : null);

  return (
    <section className="acc">
      {view.name === 'loading' && <p>{tr('account.loading')}</p>}

      {view.name === 'signedOut' && (
        <>
          <h1>{tr('account.title')}</h1>
          <button className="acc-btn primary" onClick={onGoogle} disabled={busy}>{tr('account.google')}</button>
          <p className="acc-or">{tr('account.or')}</p>
          {emailSent ? (
            <p role="status">{tr('account.email.sent')}</p>
          ) : (
            <form onSubmit={onEmail}>
              <label>{tr('account.email')}<input name="email" type="email" required autoComplete="email" /></label>
              <button className="acc-btn" disabled={busy}>{tr('account.email.send')}</button>
            </form>
          )}
          <Err />
          <p className="acc-hint">{tr('account.nopassword')}</p>
        </>
      )}

      {view.name === 'confirmEmail' && (
        <form onSubmit={onConfirmEmail}>
          <h1>{tr('account.email.confirm')}</h1>
          <label>{tr('account.email')}<input name="email" type="email" required autoComplete="email" /></label>
          <button className="acc-btn primary" disabled={busy}>{tr('account.email.send')}</button>
          <Err />
        </form>
      )}

      {view.name === 'profile' && (
        <form onSubmit={onProfile(view.user)}>
          <h1>{tr('account.profile.title')}</h1>
          <label>{tr('account.profile.alias')}
            <input name="alias" required maxLength={ALIAS_MAX} autoComplete="nickname" />
          </label>
          <p className="acc-hint">{tr('account.profile.alias.hint')}</p>
          <label className="acc-check">
            <input name="age" type="checkbox" required />
            {tp(locale, 'account.profile.age', { age: minimumAge(COUNTRY) })}
          </label>
          <p className="acc-hint">{tr('account.privacy.prefix')} <a href={privacyHref}>{tr('account.privacy.link')}</a>.</p>
          <button className="acc-btn primary" disabled={busy}>{tr('account.profile.submit')}</button>
          <Err />
        </form>
      )}

      {view.name === 'recovery' && (
        <>
          <h1>{tr('account.recovery.title')}</h1>
          <p>{tr('account.recovery.text')}</p>
          <p className="acc-code" translate="no">{view.code}</p>
          <p className="acc-hint">{tr('account.recovery.devices')}</p>
          <RecoveryShare code={view.code} email={view.user.email} locale={locale} />
          <RecoveryConfirm label={tr('account.recovery.saved')} cta={tr('account.recovery.continue')}
            onContinue={() => void route(view.user)} />
        </>
      )}

      {view.name === 'recover' && (
        <form onSubmit={onRecover(view.user)}>
          <h1>{tr('account.recover.title')}</h1>
          {view.stale && <p role="alert" className="acc-error">{tr('account.recover.stale')}</p>}
          <p>{tr('account.recover.text')}</p>
          <p className="acc-hint">{tr('account.recover.hint')}</p>
          <label>{tr('account.recover.code')}<input name="code" required autoComplete="off" spellCheck={false} /></label>
          <button className="acc-btn primary" disabled={busy}>{tr('account.recover.submit')}</button>
          <Err />
          <button type="button" className="acc-btn" disabled={busy} onClick={() => { setError(null); setView({ name: 'reset', user: view.user }); }}>
            {tr('account.recover.lost')}
          </button>
        </form>
      )}

      {view.name === 'reset' && (
        <ResetConfirm
          locale={locale}
          busy={busy}
          error={error}
          onConfirm={onReset(view.user)}
          onCancel={() => { setError(null); setView({ name: 'recover', user: view.user }); }}
        />
      )}

      {view.name === 'ready' && (
        <>
          <h1>{tp(locale, 'account.ready.title', { name: view.profile.displayName })}</h1>
          <p>{tr('account.ready.text')}</p>
          <a className="acc-btn primary" href={locale === 'en' ? '/en/groups/' : '/grupos/'}>{tr('account.ready.groups')}</a>
          <button className="acc-btn" onClick={onSignOut(view.user, false)} disabled={busy}>{tr('account.signout')}</button>
          <button className="acc-btn" onClick={onSignOut(view.user, true)} disabled={busy}>{tr('account.signout.wipe')}</button>
          <p className="acc-hint">{tr('account.signout.wipe.hint')}</p>
          <Err />
        </>
      )}
    </section>
  );
}

/**
 * Copiar el código o enviárselo por email. El email se redacta en el programa de correo del
 * propio usuario (mailto:): el código no pasa por nuestros servidores ni por ningún proveedor
 * de envío, así que seguimos sin poder verlo.
 */
function RecoveryShare({ code, email, locale }: { code: string; email: string | null; locale: Locale }) {
  const [copied, setCopied] = useState(false);
  const tr = (k: MessageKey) => t(locale, k);
  const mailto =
    'mailto:' + encodeURIComponent(email ?? '') +
    '?subject=' + encodeURIComponent(tr('account.recovery.email.subject')) +
    '&body=' + encodeURIComponent(tp(locale, 'account.recovery.email.body', { code }));
  return (
    <>
      <div className="acc-row">
        {/* Pestaña nueva: si el mailto abre un correo web, no se pierde esta pantalla con el código. */}
        <a className="acc-btn" href={mailto} target="_blank" rel="noopener noreferrer">{tr('account.recovery.email')}</a>
        <button
          type="button"
          className="acc-btn"
          onClick={() => navigator.clipboard.writeText(code).then(() => setCopied(true))}
        >
          {copied ? tr('account.recovery.copied') : tr('account.recovery.copy')}
        </button>
      </div>
      <p className="acc-hint">{tr('account.recovery.email.warn')}</p>
    </>
  );
}

function ResetConfirm({ locale, busy, error, onConfirm, onCancel }: {
  locale: Locale; busy: boolean; error: MessageKey | null; onConfirm: () => void; onCancel: () => void;
}) {
  const [ok, setOk] = useState(false);
  const tr = (k: MessageKey) => t(locale, k);
  return (
    <>
      <h1>{tr('account.reset.title')}</h1>
      <p>{tr('account.reset.text')}</p>
      <ul className="acc-bullets">
        <li>{tr('account.reset.1')}</li>
        <li>{tr('account.reset.2')}</li>
        <li>{tr('account.reset.3')}</li>
        <li>{tr('account.reset.4')}</li>
      </ul>
      <label className="acc-check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />{tr('account.reset.ack')}</label>
      <button className="acc-btn danger" disabled={!ok || busy} onClick={onConfirm}>{tr('account.reset.confirm')}</button>
      <button className="acc-btn" disabled={busy} onClick={onCancel}>{tr('account.reset.cancel')}</button>
      {error && <p role="alert" className="acc-error">{tr(error)}</p>}
    </>
  );
}

function RecoveryConfirm({ label, cta, onContinue }: { label: string; cta: string; onContinue: () => void }) {
  const [ok, setOk] = useState(false);
  return (
    <>
      <label className="acc-check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />{label}</label>
      <button className="acc-btn primary" disabled={!ok} onClick={onContinue}>{cta}</button>
    </>
  );
}
