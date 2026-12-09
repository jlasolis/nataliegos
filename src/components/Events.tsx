import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { db } from '../lib/firebase';
import {
  AGE_RANGES,
  cancelEvent,
  createEvent,
  getEvent,
  getMyInvitation,
  inviteMissing,
  isMinorRange,
  listInvitations,
  listMyEvents,
  respond,
  type AgeRange,
  type EventDoc,
  type EventMode,
  type Invitation,
} from '../lib/events';
import type { Member } from '../lib/groups';
import GiftPot from './GiftPot';
import { t, tp, type Locale, type MessageKey } from '../i18n';

interface Props {
  locale: Locale;
  user: User;
  gid: string;
  members: Member[];
  archived: boolean;
}

const fmt = (locale: Locale, d: Date) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
const birthday = (locale: Locale, h: EventDoc['honoree']) =>
  new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(new Date(2000, h.month - 1, h.day));

function useBusy() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      console.error('nataliegos:', (e as { code?: string }).code ?? '', (e as Error).message);
      setError('account.error.generic');
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

/** Sección de cumpleaños dentro del detalle del grupo. */
export function GroupEvents({ locale, user, gid, members, archived }: Props) {
  const tr = (k: MessageKey) => t(locale, k);
  const [events, setEvents] = useState<EventDoc[] | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    const mine = (await listMyEvents(db, user.uid)).filter((m) => m.gid === gid);
    const docs = await Promise.all(mine.map((m) => getEvent(db, gid, m.eid).catch(() => null)));
    setEvents(docs.filter((e): e is EventDoc => !!e).sort((a, b) => a.date.getTime() - b.date.getTime()));
  }, [gid, user.uid]);
  useEffect(() => void load().catch(() => setEvents([])), [load]);

  return (
    <section className="acc">
      <h2>{tr('events.title')}</h2>
      {events && events.length === 0 && <p className="acc-hint">{tr('events.empty')}</p>}
      <ul className="acc-list">
        {events?.map((e) => (
          <li key={e.id}>
            <a href={`${location.pathname}?g=${gid}&e=${e.id}`}>{tp(locale, 'events.of', { name: e.honoree.name })}</a>
            <span className="acc-hint">
              {fmt(locale, e.date)}
              {e.status === 'cancelled' && <span className="acc-tag">{tr('events.cancelled')}</span>}
            </span>
          </li>
        ))}
      </ul>
      {!archived && !creating && (
        <button className="acc-btn primary" onClick={() => setCreating(true)}>{tr('events.new')}</button>
      )}
      {creating && (
        <NewEventForm
          locale={locale}
          user={user}
          gid={gid}
          members={members}
          onDone={async () => { setCreating(false); await load(); }}
          onCancel={() => setCreating(false)}
        />
      )}
    </section>
  );
}

function NewEventForm({ locale, user, gid, members, onDone, onCancel }: Omit<Props, 'archived'> & { onDone: () => Promise<void>; onCancel: () => void }) {
  const tr = (k: MessageKey) => t(locale, k);
  const { busy, error, run } = useBusy();
  const [name, setName] = useState('');
  const [day, setDay] = useState(1);
  const [month, setMonth] = useState(1);
  const [age, setAge] = useState<AgeRange>('30-49');
  const [linked, setLinked] = useState('');
  const [mode, setMode] = useState<EventMode>('host');
  const [when, setWhen] = useState('');
  const [place, setPlace] = useState('');
  const [message, setMessage] = useState('');
  const [all, setAll] = useState(true);
  const [chosen, setChosen] = useState<Set<string>>(new Set([user.uid]));

  const monthName = (m: number) => new Intl.DateTimeFormat(locale, { month: 'long' }).format(new Date(2000, m - 1, 1));

  const [errors, setErrors] = useState<Partial<Record<'name' | 'day' | 'when' | 'place', MessageKey>>>({});
  const fieldError = (k: 'name' | 'day' | 'when' | 'place') =>
    errors[k] ? <p role="alert" className="acc-error" style={{ marginBlockStart: '0.25rem' }}>{tr(errors[k]!)}</p> : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const date = new Date(when);
    const found: typeof errors = {};
    if (!name.trim()) found.name = 'events.error.required';
    if (!Number.isInteger(day) || day < 1 || day > 31) found.day = 'events.error.day';
    if (!when) found.when = 'events.error.required';
    else if (date.getTime() <= Date.now()) found.when = 'events.error.date';
    if (!place.trim()) found.place = 'events.error.required';
    setErrors(found);
    const first = (['name', 'day', 'when', 'place'] as const).find((k) => found[k]);
    if (first) {
      const id = { name: 'ev-name', day: 'ev-day', when: 'ev-when', place: 'ev-place' }[first];
      document.getElementById(id)?.focus();
      return;
    }
    return run(async () => {
      await createEvent(db, gid, user.uid, {
        honoree: { name, day, month, ageRange: age, ...(linked ? { uid: linked } : {}) },
        mode,
        date,
        place,
        message,
        inviteUids: all ? members.map((m) => m.uid) : [...new Set([...chosen, user.uid])],
      });
      await onDone();
    });
  };

  const toggle = (uid: string) =>
    setChosen((s) => {
      const n = new Set(s);
      n.has(uid) ? n.delete(uid) : n.add(uid);
      return n;
    });

  return (
    <form onSubmit={submit} noValidate>
      <p className="acc-hint">{tr('events.required.hint')}</p>
      <label htmlFor="ev-name">{tr('events.honoree')} *</label>
      <input id="ev-name" aria-invalid={!!errors.name} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      {fieldError('name')}
      <div className="acc-row">
        <div style={{ flex: 1 }}>
          <label htmlFor="ev-day">{tr('events.day')} *</label>
          <input id="ev-day" type="number" min={1} max={31} aria-invalid={!!errors.day} value={day} onChange={(e) => setDay(Number(e.target.value))} />
          {fieldError('day')}
        </div>
        <div style={{ flex: 2 }}>
          <label htmlFor="ev-month">{tr('events.month')}</label>
          <select id="ev-month" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{monthName(i + 1)}</option>)}
          </select>
        </div>
      </div>
      <label htmlFor="ev-age">{tr('events.age')}</label>
      <select id="ev-age" value={age} onChange={(e) => setAge(e.target.value as AgeRange)}>
        {AGE_RANGES.map((r) => <option key={r} value={r}>{r}</option>)}
      </select>
      {isMinorRange(age) && <p className="acc-hint">{tr('events.age.minor')}</p>}
      <label htmlFor="ev-link">{tr('events.link')}</label>
      <select id="ev-link" value={linked} onChange={(e) => setLinked(e.target.value)}>
        <option value="">{tr('events.link.none')}</option>
        {members.map((m) => <option key={m.uid} value={m.uid}>{m.alias}</option>)}
      </select>
      <label htmlFor="ev-mode">{tr('events.mode')}</label>
      <select id="ev-mode" value={mode} onChange={(e) => setMode(e.target.value as EventMode)}>
        <option value="host">{tr('events.mode.host')}</option>
        <option value="surprise">{tr('events.mode.surprise')}</option>
      </select>
      <label htmlFor="ev-when">{tr('events.date')} *</label>
      <input id="ev-when" type="datetime-local" aria-invalid={!!errors.when} value={when} onChange={(e) => setWhen(e.target.value)} />
      {fieldError('when')}
      <label htmlFor="ev-place">{tr('events.place')} *</label>
      <input id="ev-place" aria-invalid={!!errors.place} maxLength={120} value={place} onChange={(e) => setPlace(e.target.value)} />
      {fieldError('place')}
      <label htmlFor="ev-msg">{tr('events.message')}</label>
      <input id="ev-msg" maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} />
      <label htmlFor="ev-inv">{tr('events.invite')}</label>
      <select id="ev-inv" value={all ? 'all' : 'some'} onChange={(e) => setAll(e.target.value === 'all')}>
        <option value="all">{tr('events.invite.all')}</option>
        <option value="some">{tr('events.invite.some')}</option>
      </select>
      {!all && (
        <>
          <p className="acc-hint">{tr('events.invite.warn')}</p>
          {members.filter((m) => m.uid !== user.uid).map((m) => (
            <label key={m.uid} className="acc-check">
              <input type="checkbox" checked={chosen.has(m.uid)} onChange={() => toggle(m.uid)} />
              {m.alias}
            </label>
          ))}
        </>
      )}
      {error && <p role="alert" className="acc-error">{tr(error)}</p>}
      <button className="acc-btn primary" type="submit" disabled={busy}>{tr('events.create.submit')}</button>
      <button className="acc-btn" type="button" onClick={onCancel}>{tr('events.form.cancel')}</button>
    </form>
  );
}

/** Vista de un cumpleaños: respuesta del invitado y asistencia para quien lo creó. */
export function EventView({ locale, user, gid, eid, members, currency, isAdmin }: { locale: Locale; user: User; gid: string; eid: string; members: Member[]; currency: string; isAdmin: boolean }) {
  const tr = (k: MessageKey) => t(locale, k);
  const [ev, setEv] = useState<EventDoc | null | undefined>(undefined);
  const [mine, setMine] = useState<Invitation | null>(null);
  const [all, setAll] = useState<Invitation[]>([]);
  const [resp, setResp] = useState<'yes' | 'no' | 'maybe'>('yes');
  const [n, setN] = useState(1);
  const { busy, error, run } = useBusy();

  const load = useCallback(async () => {
    try {
      const e = await getEvent(db, gid, eid);
      setEv(e);
      if (!e) return;
      const inv = await getMyInvitation(db, gid, eid, user.uid);
      setMine(inv);
      if (inv && inv.response !== 'pending') {
        setResp(inv.response as 'yes' | 'no' | 'maybe');
        setN(inv.attendees || 1);
      }
      if (e.createdBy === user.uid) setAll(await listInvitations(db, gid, eid));
    } catch {
      setEv(null);
    }
  }, [gid, eid, user.uid]);
  useEffect(() => void load(), [load]);

  const back = <a className="acc-back" href={`${location.pathname}?g=${gid}`}>{tr('events.back')}</a>;
  if (ev === undefined) return <section className="acc"><p>{tr('account.loading')}</p></section>;
  if (ev === null) return <section className="acc">{back}<p>{tr('events.notfound')}</p></section>;

  const isCreator = ev.createdBy === user.uid;
  const active = ev.status === 'active';
  const count = (r: Invitation['response']) => all.filter((i) => i.response === r).length;
  const people = all.reduce((s, i) => s + (i.response === 'yes' || i.response === 'maybe' ? i.attendees : 0), 0);
  const invited = new Set(all.map((i) => i.uid));
  const missing = members.filter((m) => !invited.has(m.uid) && !(ev.mode === 'surprise' && ev.honoree.uid === m.uid));
  const alias = (uid: string) => members.find((m) => m.uid === uid)?.alias ?? '—';
  const label: Record<Invitation['response'], MessageKey> = {
    yes: 'events.rsvp.yes', no: 'events.rsvp.no', maybe: 'events.rsvp.maybe', pending: 'events.rsvp.pending',
  };

  return (
    <>
      <section className="acc">
        {back}
        <h1>{tp(locale, 'events.of', { name: ev.honoree.name })}</h1>
        <p className="acc-hint">{birthday(locale, ev.honoree)} · {ev.honoree.ageRange}</p>
        <p>{tp(locale, 'events.when', { place: ev.place, date: fmt(locale, ev.date) })}</p>
        {ev.message && <p>{ev.message}</p>}
        {ev.mode === 'surprise' && <p className="acc-hint">{tr('events.surprise.note')}</p>}
        {!active && <p className="acc-tag">{tr('events.cancelled')}</p>}
        {error && <p role="alert" className="acc-error">{tr(error)}</p>}
      </section>

      {active && mine && (
        <section className="acc">
          <h2>{tr('events.rsvp')}</h2>
          <select aria-label={tr('events.rsvp')} value={resp} onChange={(e) => setResp(e.target.value as 'yes' | 'no' | 'maybe')}>
            <option value="yes">{tr('events.rsvp.yes')}</option>
            <option value="maybe">{tr('events.rsvp.maybe')}</option>
            <option value="no">{tr('events.rsvp.no')}</option>
          </select>
          {resp !== 'no' && (
            <>
              <label htmlFor="ev-n">{tr('events.rsvp.attendees')}</label>
              <input id="ev-n" type="number" min={1} max={20} value={n} onChange={(e) => setN(Math.min(20, Math.max(1, Number(e.target.value) || 1)))} />
            </>
          )}
          <p className="acc-hint">{tr(label[mine.response])}</p>
          <button className="acc-btn primary" disabled={busy}
            onClick={() => run(async () => { await respond(db, gid, eid, user.uid, resp, n); await load(); })}>
            {tr('events.rsvp.save')}
          </button>
        </section>
      )}

      {mine && (
        <GiftPot locale={locale} user={user} gid={gid} eid={eid} members={members} currency={currency}
          honoreeUid={ev.honoree.uid} active={active} isAdmin={isAdmin} />
      )}

      {isCreator && (
        <section className="acc">
          <h2>{tr('events.attendance')}</h2>
          <p>{tp(locale, 'events.attendance.summary', { yes: count('yes'), maybe: count('maybe'), no: count('no'), pending: count('pending'), people })}</p>
          <ul className="acc-list">
            {all.map((i) => (
              <li key={i.uid}>
                <span>{alias(i.uid)}</span>
                <span className="acc-hint">{tr(label[i.response])}{i.attendees ? ` · ${i.attendees}` : ''}</span>
              </li>
            ))}
          </ul>
          {active && missing.length > 0 && (
            <button className="acc-btn" disabled={busy}
              onClick={() => run(async () => { await inviteMissing(db, gid, eid, missing.map((m) => m.uid)); await load(); })}>
              {tr('events.missing')} ({missing.length})
            </button>
          )}
          {active && (
            <button className="acc-btn danger" disabled={busy}
              onClick={() => { if (confirm(tr('events.cancel.confirm'))) void run(async () => { await cancelEvent(db, gid, eid); await load(); }); }}>
              {tr('events.cancel')}
            </button>
          )}
        </section>
      )}
    </>
  );
}
