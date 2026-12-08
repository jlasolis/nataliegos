import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import QRCode from 'qrcode';
import { auth, db } from '../lib/firebase';
import { loadProfile, type Profile } from '../lib/identity';
import {
  GROUP_TYPES,
  approveMember,
  archiveGroup,
  createGroup,
  createInvite,
  expelMember,
  getGroup,
  leaveGroup,
  listApprovedMembers,
  listInvites,
  listMyMemberships,
  listPendingRequests,
  rejectRequest,
  requestToJoin,
  resolveInvite,
  revokeInvite,
  setRole,
  type InviteInfo,
  type Member,
  type Membership,
} from '../lib/groups';
import { GroupEvents, EventView } from './Events';
import { countryOptions } from '../lib/countries';
import { t, tp, type Locale, type MessageKey } from '../i18n';

interface Ctx {
  locale: Locale;
  user: User;
  profile: Profile;
  tr: (k: MessageKey) => string;
}

const CURRENCIES = ['EUR', 'USD', 'GBP'];

export default function Groups({ locale, loginHref }: { locale: Locale; loginHref: string }) {
  auth.languageCode = locale;
  const tr = (k: MessageKey) => t(locale, k);
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null>(null);

  useEffect(
    () =>
      onAuthStateChanged(auth, async (u) => {
        setProfile(u ? await loadProfile(db, u.uid).catch(() => null) : null);
        setUser(u);
      }),
    [],
  );

  if (user === undefined) return <section className="acc"><p>{tr('account.loading')}</p></section>;
  if (!user || !profile) {
    return (
      <section className="acc">
        <h1>{tr('groups.title')}</h1>
        <p>{tr('groups.needlogin')}</p>
        <a className="acc-btn primary" href={loginHref}>{tr('groups.needlogin.cta')}</a>
      </section>
    );
  }

  const ctx: Ctx = { locale, user, profile, tr };
  const params = new URLSearchParams(location.search);
  if (params.get('c')) return <Join ctx={ctx} code={params.get('c')!} />;
  if (params.get('g')) return <Detail ctx={ctx} gid={params.get('g')!} eid={params.get('e')} />;
  return <List ctx={ctx} />;
}

function useGuard() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch {
      setError('account.error.generic');
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, guard };
}

const Err = ({ ctx, error }: { ctx: Ctx; error: MessageKey | null }) =>
  error ? <p role="alert" className="acc-error">{ctx.tr(error)}</p> : null;

/** Admite el código suelto o un enlace de invitación completo. */
function extractCode(input: string): string {
  const v = input.trim();
  try {
    return new URL(v).searchParams.get('c') ?? v;
  } catch {
    return v;
  }
}

// ---------------------------------------------------------------- Lista y alta
function List({ ctx }: { ctx: Ctx }) {
  const { tr, locale, user, profile } = ctx;
  const [items, setItems] = useState<Membership[] | null>(null);
  const { busy, error, guard } = useGuard();
  const countries = useMemo(() => countryOptions(locale), [locale]);

  useEffect(() => {
    listMyMemberships(db, user.uid).then(setItems).catch(() => setItems([]));
  }, [user.uid]);

  const onCreate = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    return guard(async () => {
      const gid = await createGroup(db, user.uid, String(f.get('alias')), {
        name: String(f.get('name')),
        type: String(f.get('type')) as never,
        centre: String(f.get('centre') ?? ''),
        region: String(f.get('region')), // código ISO del país elegido (la persona ve su nombre)
        language: locale,
        currency: String(f.get('currency')),
      });
      location.search = `?g=${gid}`;
    });
  };

  const onJoin = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = extractCode(String(new FormData(e.currentTarget).get('code') ?? ''));
    location.search = `?c=${encodeURIComponent(code)}`;
  };

  return (
    <>
      <section className="acc">
        <h1>{tr('groups.title')}</h1>
        {items === null && <p>{tr('account.loading')}</p>}
        {items?.length === 0 && <p>{tr('groups.empty')}</p>}
        <ul className="acc-list">
          {items?.map((m) => (
            <li key={m.gid}>
              <span>
                {m.group?.name ?? tr('groups.pending')}
                {m.role === 'admin' && <span className="acc-tag">{tr('groups.role.admin')}</span>}
                {m.group?.status === 'archived' && <span className="acc-tag">{tr('groups.archived')}</span>}
              </span>
              {m.group && <a className="acc-btn small" href={`?g=${m.gid}`}>{tr('groups.open')}</a>}
            </li>
          ))}
        </ul>
      </section>

      <section className="acc">
        <h2>{tr('groups.create.title')}</h2>
        <form onSubmit={onCreate}>
          <label>{tr('groups.create.name')}<input name="name" required maxLength={60} /></label>
          <label>{tr('groups.create.type')}
            <select name="type">
              {GROUP_TYPES.map((g) => <option key={g} value={g}>{tr(`groups.type.${g}` as MessageKey)}</option>)}
            </select>
          </label>
          <label>{tr('groups.create.centre')}<input name="centre" maxLength={80} /></label>
          <label>{tr('groups.create.country')}
            <select name="region" defaultValue="ES">
              {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </label>
          <label>{tr('groups.create.currency')}
            <select name="currency">{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
          </label>
          <label>{tr('groups.create.alias')}<input name="alias" required maxLength={40} defaultValue={profile.displayName} /></label>
          <button className="acc-btn primary" disabled={busy}>{tr('groups.create.submit')}</button>
          <Err ctx={ctx} error={error} />
        </form>
      </section>

      <section className="acc">
        <h2>{tr('groups.join.title')}</h2>
        <form onSubmit={onJoin}>
          <label>{tr('groups.join.code')}<input name="code" required autoComplete="off" spellCheck={false} /></label>
          <button className="acc-btn">{tr('groups.join.submit')}</button>
        </form>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- Unirse
function Join({ ctx, code }: { ctx: Ctx; code: string }) {
  const { tr, user, profile } = ctx;
  const [state, setState] = useState<'checking' | 'invalid' | 'form' | 'sent'>('checking');
  const [gid, setGid] = useState<string | null>(null);
  const { busy, error, guard } = useGuard();

  useEffect(() => {
    resolveInvite(db, code)
      .then((g) => (g ? (setGid(g), setState('form')) : setState('invalid')))
      .catch(() => setState('invalid'));
  }, [code]);

  const onSend = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const alias = String(new FormData(e.currentTarget).get('alias'));
    return guard(async () => {
      await requestToJoin(db, user.uid, code, alias);
      setState('sent');
    });
  };

  return (
    <section className="acc">
      <h1>{tr('groups.join.title')}</h1>
      {state === 'checking' && <p>{tr('account.loading')}</p>}
      {state === 'invalid' && <p role="alert" className="acc-error">{tr('groups.join.invalid')}</p>}
      {state === 'form' && gid && (
        <form onSubmit={onSend}>
          <label>{tr('groups.join.alias')}<input name="alias" required maxLength={40} defaultValue={profile.displayName} /></label>
          <button className="acc-btn primary" disabled={busy}>{tr('groups.join.send')}</button>
          <Err ctx={ctx} error={error} />
        </form>
      )}
      {state === 'sent' && <p role="status">{tr('groups.join.sent')}</p>}
      <a className="acc-btn" href={location.pathname}>{tr('groups.back')}</a>
    </section>
  );
}

// ---------------------------------------------------------------- Detalle
function Detail({ ctx, gid, eid }: { ctx: Ctx; gid: string; eid: string | null }) {
  const { tr, locale, user } = ctx;
  const [group, setGroup] = useState<Awaited<ReturnType<typeof getGroup>> | undefined>(undefined);
  const [members, setMembers] = useState<Member[]>([]);
  const [pending, setPending] = useState<Member[]>([]);
  const [invites, setInvites] = useState<InviteInfo[]>([]);
  const [fresh, setFresh] = useState<{ code: string; qr: string } | null>(null);
  const { busy, error, guard } = useGuard();

  const me = members.find((m) => m.uid === user.uid);
  const isAdmin = me?.role === 'admin';
  const archived = group?.status === 'archived';
  const admins = members.filter((m) => m.role === 'admin').length;

  const load = useCallback(async () => {
    try {
      const g = await getGroup(db, gid);
      setGroup(g);
      if (!g) return;
      const ms = await listApprovedMembers(db, gid);
      setMembers(ms);
      if (ms.find((m) => m.uid === user.uid)?.role === 'admin') {
        setPending(await listPendingRequests(db, gid));
        setInvites(await listInvites(db, gid));
      }
    } catch {
      setGroup(null);
    }
  }, [gid, user.uid]);
  useEffect(() => void load(), [load]);

  const linkFor = (code: string) => `${location.origin}${location.pathname}?c=${encodeURIComponent(code)}`;
  const act = (fn: () => Promise<unknown>, confirmKey?: MessageKey) => () => {
    if (confirmKey && !confirm(tr(confirmKey))) return;
    return guard(async () => {
      await fn();
      await load();
    });
  };

  const onInvite = () =>
    guard(async () => {
      const code = await createInvite(db, user.uid, gid);
      setFresh({ code, qr: await QRCode.toDataURL(linkFor(code), { margin: 1, width: 240 }) });
      await load();
    });

  if (group === undefined) return <section className="acc"><p>{tr('account.loading')}</p></section>;
  if (group === null) {
    return (
      <section className="acc">
        <p>{tr('groups.notfound')}</p>
        <a className="acc-btn" href={location.pathname}>{tr('groups.back')}</a>
      </section>
    );
  }

  const date = (d: Date) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(d);

  if (eid) return <EventView locale={locale} user={user} gid={gid} eid={eid} members={members} currency={group.currency} isAdmin={isAdmin} />;

  return (
    <>
      <section className="acc">
        <a className="acc-back" href={location.pathname}>{tr('groups.back')}</a>
        <h1>{group.name}</h1>
        {archived && <p className="acc-hint">{tr('groups.archive.note')}</p>}
        <Err ctx={ctx} error={error} />
      </section>

      <GroupEvents locale={locale} user={user} gid={gid} members={members} archived={archived} />

      <section className="acc">
        <h2>{tr('groups.members')} ({members.length})</h2>
        {isAdmin && admins < 2 && !archived && <p className="acc-hint">{tr('groups.oneadmin')}</p>}
        <ul className="acc-list">
          {members.map((m) => (
            <li key={m.uid}>
              <span>
                {m.alias}
                {m.role === 'admin' && <span className="acc-tag">{tr('groups.role.admin')}</span>}
              </span>
              {isAdmin && !archived && m.uid !== user.uid && (
                <span className="acc-actions">
                  <button className="acc-btn small" disabled={busy}
                    onClick={act(() => setRole(db, gid, m.uid, m.role === 'admin' ? 'member' : 'admin'))}>
                    {tr(m.role === 'admin' ? 'groups.makemember' : 'groups.makeadmin')}
                  </button>
                  <button className="acc-btn small danger" disabled={busy}
                    onClick={act(() => expelMember(db, gid, m.uid), 'groups.expel.confirm')}>
                    {tr('groups.expel')}
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
        {!isAdmin && !archived && (
          <button className="acc-btn danger" disabled={busy}
            onClick={act(async () => { await leaveGroup(db, gid, user.uid); location.search = ''; }, 'groups.leave.confirm')}>
            {tr('groups.leave')}
          </button>
        )}
      </section>

      {isAdmin && !archived && (
        <>
          {pending.length > 0 && (
            <section className="acc">
              <h2>{tr('groups.requests')} ({pending.length})</h2>
              <ul className="acc-list">
                {pending.map((m) => (
                  <li key={m.uid}>
                    <span>{m.alias}</span>
                    <span className="acc-actions">
                      <button className="acc-btn small" disabled={busy} onClick={act(() => approveMember(db, gid, m.uid))}>{tr('groups.approve')}</button>
                      <button className="acc-btn small danger" disabled={busy} onClick={act(() => rejectRequest(db, gid, m.uid))}>{tr('groups.reject')}</button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="acc">
            <h2>{tr('groups.invites')}</h2>
            <button className="acc-btn primary" disabled={busy} onClick={onInvite}>{tr('groups.invite.create')}</button>
            {fresh && <FreshInvite ctx={ctx} link={linkFor(fresh.code)} qr={fresh.qr} />}
            <ul className="acc-list">
              {invites.map((i) => (
                <li key={i.code}>
                  <span>
                    {i.revoked ? tr('groups.invite.revoked') : tp(locale, 'groups.invite.expires', { date: date(i.expiresAt) })}
                  </span>
                  {!i.revoked && i.expiresAt > new Date() && (
                    <button className="acc-btn small danger" disabled={busy} onClick={act(() => revokeInvite(db, i.code))}>
                      {tr('groups.invite.revoke')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section className="acc">
            <button className="acc-btn danger" disabled={busy} onClick={act(() => archiveGroup(db, gid), 'groups.archive.confirm')}>
              {tr('groups.archive')}
            </button>
          </section>
        </>
      )}
    </>
  );
}

function FreshInvite({ ctx, link, qr }: { ctx: Ctx; link: string; qr: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <img className="acc-qr" src={qr} alt="QR" />
      <p className="acc-link" translate="no">{link}</p>
      <button className="acc-btn" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}>
        {ctx.tr(copied ? 'groups.invite.copied' : 'groups.invite.copy')}
      </button>
    </>
  );
}
