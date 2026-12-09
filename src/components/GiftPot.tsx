import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { db } from '../lib/firebase';
import { loadProfile } from '../lib/identity';
import { loadKey } from '../lib/keystore';
import { keyMatchesPublic } from '../lib/crypto';
import type { Member } from '../lib/groups';
import {
  GIFT_CATEGORIES,
  addOption,
  cancelPot,
  canShowTotal,
  closePot,
  equalShare,
  getPot,
  hasPledged,
  hasVoted,
  listOptions,
  listPledges,
  markReceived,
  openPot,
  pledge,
  proposePot,
  publishTotals,
  removeCancelledPot,
  tallyVotes,
  vote,
  type GiftCategory,
  type GiftOption,
  type Leftover,
  type OpenedPledge,
  type Pot,
  type PotModel,
} from '../lib/pots';
import { t, tp, type Locale, type MessageKey } from '../i18n';

interface Props {
  locale: Locale;
  user: User;
  gid: string;
  eid: string;
  members: Member[];
  currency: string;
  honoreeUid?: string;
  active: boolean;
  isAdmin: boolean;
}

/** "25", "24,90" o "24.90" → céntimos; null si no es un importe válido y positivo. */
export function parseMoney(input: string): number | null {
  const v = input.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  const cents = Math.round(parseFloat(v) * 100);
  return cents > 0 && cents <= 100_000_000 ? cents : null;
}

const Msg = ({ tr, k }: { tr: (k: MessageKey) => string; k?: MessageKey }) =>
  k ? <p role="alert" className="acc-error" style={{ marginBlockStart: '0.25rem' }}>{tr(k)}</p> : null;

export default function GiftPot(p: Props) {
  const { locale, user, gid, eid, members, currency, honoreeUid, active, isAdmin } = p;
  const tr = (k: MessageKey) => t(locale, k);
  const money = (cents: number) => new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100);
  const day = (d: Date) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
  const alias = (uid: string) => members.find((m) => m.uid === uid)?.alias ?? '—';
  const isHonoree = honoreeUid === user.uid;

  const [options, setOptions] = useState<GiftOption[]>([]);
  const [pot, setPot] = useState<Pot | null | undefined>(undefined);
  const [voted, setVoted] = useState(false);
  const [pledged, setPledged] = useState(false);
  const [tally, setTally] = useState<{ oid: string; votes: number }[] | null>(null);
  const [pledges, setPledges] = useState<OpenedPledge[]>([]);
  const [unreadable, setUnreadable] = useState(0);
  const [keyOk, setKeyOk] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const isManager = pot?.managerUid === user.uid;

  const load = useCallback(async () => {
    setOptions(await listOptions(db, gid, eid));
    const pt = await getPot(db, gid, eid);
    setPot(pt);
    if (!pt) return;
    if (!isHonoree) {
      setVoted(await hasVoted(db, gid, eid, user.uid));
      setPledged(await hasPledged(db, gid, eid, user.uid));
    }
    if (pt.managerUid === user.uid) {
      if (pt.status === 'voting' && Date.now() >= pt.votingEndsAt.getTime()) setTally(await tallyVotes(db, gid, eid));
      if (pt.status === 'open') {
        const key = await loadKey(user.uid);
        const ok = !!key && (await keyMatchesPublic(key, pt.managerPublicKey));
        setKeyOk(ok);
        if (ok && key) {
          const r = await listPledges(db, gid, eid, key);
          setPledges(r.pledges);
          setUnreadable(r.unreadable);
        }
      }
    }
  }, [gid, eid, user.uid, isHonoree]);
  useEffect(() => void load().catch(() => setPot(null)), [load]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      console.error('nataliegos:', (e as { code?: string }).code ?? '', (e as Error).message);
      setError('account.error.generic');
    } finally {
      setBusy(false);
    }
  };

  const chosen = options.find((o) => o.id === pot?.chosenOid);
  const catName = (c: GiftCategory) => tr(`gifts.cat.${c}` as MessageKey);

  return (
    <>
      <section className="acc">
        <h2>{tr('gifts.options')}</h2>
        {options.length === 0 && <p className="acc-hint">{tr('gifts.options.empty')}</p>}
        <ul className="acc-list">
          {options.map((o) => (
            <li key={o.id}>
              <span>
                {o.link ? <a href={o.link} target="_blank" rel="noopener noreferrer">{o.title}</a> : o.title}
                {o.id === pot?.chosenOid && <span className="acc-tag">{tr('gifts.option.reserved')}</span>}
                <span className="acc-hint"> · {catName(o.category)}</span>
              </span>
              <span>{money(o.estimatedCents)}</span>
            </li>
          ))}
        </ul>
        {active && <OptionForm tr={tr} onAdd={(o) => run(() => addOption(db, gid, eid, user.uid, o))} busy={busy} />}
      </section>

      <section className="acc">
        <h2>{tr('pot.title')}</h2>
        {error && <p role="alert" className="acc-error">{tr(error)}</p>}
        {pot === null && <p className="acc-hint">{tr(isHonoree ? 'pot.none.honoree' : 'pot.none')}</p>}

        {pot === null && active && !isHonoree && (
          <PotForm
            tr={tr}
            locale={locale}
            money={money}
            participants={members.filter((m) => m.uid !== honoreeUid).length}
            busy={busy}
            onPropose={(v) =>
              run(async () => {
                const prof = await loadProfile(db, user.uid);
                if (!prof) throw new Error('perfil');
                await proposePot(db, gid, eid, user.uid, prof.publicKey, { ...v, currency });
              })
            }
          />
        )}

        {pot && (
          <>
            <p>{tp(locale, 'pot.manager', { name: alias(pot.managerUid) })}</p>
            <p className="acc-hint">
              {tp(locale, 'pot.rules', {
                model: tr(pot.model === 'equal' ? 'pot.model.equal' : 'pot.model.free'),
                target: pot.targetCents ? money(pot.targetCents) : tr('pot.rules.notarget'),
                deadline: day(pot.deadline),
              })}
              {' · '}
              {tr(pot.leftover === 'refund' ? 'pot.leftover.refund' : 'pot.leftover.upgrade')}
            </p>
            {chosen && <p>{tp(locale, 'pot.chosen', { title: chosen.title })}</p>}

            {pot.status === 'voting' && (
              <>
                <h3>{tr('pot.voting')}</h3>
                <p className="acc-hint">{tp(locale, 'pot.voting.until', { date: day(pot.votingEndsAt) })}</p>
                {!isHonoree && !voted && Date.now() < pot.votingEndsAt.getTime() && (
                  <VoteForm tr={tr} options={options} busy={busy} onVote={(oid) => run(() => vote(db, gid, eid, user.uid, oid))} />
                )}
                {voted && <p className="acc-hint">{tr('pot.vote.done')}</p>}
                {isManager && Date.now() >= pot.votingEndsAt.getTime() && (
                  <OpenForm tr={tr} options={options} tally={tally} busy={busy} onOpen={(oid) => run(() => openPot(db, gid, eid, oid))} />
                )}
              </>
            )}

            {pot.status === 'open' && (
              <>
                {pot.publishedTotalCents !== undefined && pot.publishedCount !== undefined ? (
                  <p>{tp(locale, 'pot.public.total', { total: money(pot.publishedTotalCents), count: pot.publishedCount })}</p>
                ) : (
                  <p className="acc-hint">{tr('pot.public.hidden')}</p>
                )}
                {!isHonoree && !pledged && Date.now() < pot.deadline.getTime() && (
                  <PledgeForm
                    tr={tr}
                    share={pot.model === 'equal' && pot.targetCents ? equalShare(pot.targetCents, members.filter((m) => m.uid !== honoreeUid).length) : null}
                    money={money}
                    locale={locale}
                    busy={busy}
                    onPledge={(cents) => run(() => pledge(db, gid, eid, user.uid, pot.managerPublicKey, alias(user.uid), cents))}
                  />
                )}
                {pledged && <p className="acc-hint">{tr('pot.pledge.done')}</p>}
                {isManager && (
                  <Manage
                    tr={tr}
                    money={money}
                    keyOk={keyOk}
                    pledges={pledges}
                    unreadable={unreadable}
                    busy={busy}
                    onReceived={(id) => run(() => markReceived(db, gid, eid, id))}
                    onPublish={() => run(() => publishTotals(db, gid, eid, pledges.filter((x) => x.status === 'received')))}
                    onClose={() => {
                      if (confirm(tr('pot.manage.close.confirm'))) void run(() => closePot(db, gid, eid, pledges.filter((x) => x.status === 'received')));
                    }}
                    onCancel={() => {
                      if (confirm(tr('pot.manage.cancel.confirm'))) void run(() => cancelPot(db, gid, eid));
                    }}
                  />
                )}
              </>
            )}

            {(pot.status === 'voting' || pot.status === 'open') && !isManager && isAdmin && (
              <button className="acc-btn danger" disabled={busy}
                onClick={() => { if (confirm(tr('pot.manage.cancel.confirm'))) void run(() => cancelPot(db, gid, eid)); }}>
                {tr('pot.admin.cancel')}
              </button>
            )}
            {pot.status === 'voting' && isManager && (
              <button className="acc-btn danger" disabled={busy}
                onClick={() => { if (confirm(tr('pot.manage.cancel.confirm'))) void run(() => cancelPot(db, gid, eid)); }}>
                {tr('pot.manage.cancel')}
              </button>
            )}

            {pot.status === 'closed' && (
              <>
                <p>{tr('pot.closed')}</p>
                {pot.publishedTotalCents !== undefined ? (
                  <p>{tp(locale, 'pot.closed.total', { total: money(pot.publishedTotalCents), count: pot.publishedCount ?? 0 })}</p>
                ) : (
                  <p className="acc-hint">{tr('pot.closed.hidden')}</p>
                )}
              </>
            )}

            {pot.status === 'cancelled' && (
              <>
                <p>{tr('pot.cancelled')}</p>
                {active && !isHonoree && (
                  <button className="acc-btn primary" disabled={busy} onClick={() => run(() => removeCancelledPot(db, gid, eid))}>
                    {tr('pot.cancelled.again')}
                  </button>
                )}
              </>
            )}
          </>
        )}
      </section>
    </>
  );
}

function OptionForm({ tr, onAdd, busy }: { tr: (k: MessageKey) => string; onAdd: (o: { title: string; category: GiftCategory; estimatedCents: number; link?: string }) => Promise<void>; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<GiftCategory>('other');
  const [price, setPrice] = useState('');
  const [link, setLink] = useState('');
  const [err, setErr] = useState<Partial<Record<'title' | 'price' | 'link', MessageKey>>>({});

  if (!open) return <button className="acc-btn" onClick={() => setOpen(true)}>{tr('gifts.option.add')}</button>;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found: typeof err = {};
    const cents = parseMoney(price);
    if (!title.trim()) found.title = 'events.error.required';
    if (cents === null) found.price = 'gifts.error.price';
    if (link.trim() && !/^https?:\/\//i.test(link.trim())) found.link = 'gifts.error.link';
    setErr(found);
    const first = (['title', 'price', 'link'] as const).find((k) => found[k]);
    if (first) return void document.getElementById('go-' + first)?.focus();
    await onAdd({ title, category, estimatedCents: cents!, ...(link.trim() ? { link } : {}) });
    setTitle(''); setPrice(''); setLink(''); setOpen(false);
  };

  return (
    <form onSubmit={submit} noValidate>
      <p className="acc-hint">{tr('events.required.hint')}</p>
      <label htmlFor="go-title">{tr('gifts.option.title')} *</label>
      <input id="go-title" maxLength={80} aria-invalid={!!err.title} value={title} onChange={(e) => setTitle(e.target.value)} />
      <Msg tr={tr} k={err.title} />
      <label htmlFor="go-cat">{tr('gifts.option.category')}</label>
      <select id="go-cat" value={category} onChange={(e) => setCategory(e.target.value as GiftCategory)}>
        {GIFT_CATEGORIES.map((c) => <option key={c} value={c}>{tr(`gifts.cat.${c}` as MessageKey)}</option>)}
      </select>
      <label htmlFor="go-price">{tr('gifts.option.price')} *</label>
      <input id="go-price" inputMode="decimal" aria-invalid={!!err.price} value={price} onChange={(e) => setPrice(e.target.value)} />
      <Msg tr={tr} k={err.price} />
      <label htmlFor="go-link">{tr('gifts.option.link')}</label>
      <input id="go-link" inputMode="url" aria-invalid={!!err.link} value={link} onChange={(e) => setLink(e.target.value)} />
      <Msg tr={tr} k={err.link} />
      <button className="acc-btn primary" type="submit" disabled={busy}>{tr('gifts.option.submit')}</button>
      <button className="acc-btn" type="button" onClick={() => setOpen(false)}>{tr('events.form.cancel')}</button>
    </form>
  );
}

function PotForm({ tr, locale, money, participants, onPropose, busy }: { tr: (k: MessageKey) => string; locale: Locale; money: (c: number) => string; participants: number; busy: boolean; onPropose: (v: { model: PotModel; targetCents?: number; deadline: Date; leftover: Leftover }) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [model, setModel] = useState<PotModel>('free');
  const [target, setTarget] = useState('');
  const [deadline, setDeadline] = useState('');
  const [leftover, setLeftover] = useState<Leftover>('upgrade');
  const [err, setErr] = useState<Partial<Record<'target' | 'deadline', MessageKey>>>({});

  if (!open) return <button className="acc-btn primary" onClick={() => setOpen(true)}>{tr('pot.offer')}</button>;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found: typeof err = {};
    const cents = parseMoney(target);
    if (model === 'equal' && cents === null) found.target = 'pot.error.target';
    if (model === 'free' && target.trim() && cents === null) found.target = 'pot.error.target';
    if (!deadline) found.deadline = 'events.error.required';
    else if (new Date(deadline).getTime() <= Date.now()) found.deadline = 'pot.error.deadline';
    setErr(found);
    const first = (['target', 'deadline'] as const).find((k) => found[k]);
    if (first) return void document.getElementById('pf-' + first)?.focus();
    await onPropose({ model, ...(cents ? { targetCents: cents } : {}), deadline: new Date(deadline), leftover });
  };

  return (
    <form onSubmit={submit} noValidate>
      <p className="acc-hint">{tr('pot.offer.hint')}</p>
      <p className="acc-hint">{tr('events.required.hint')}</p>
      <label htmlFor="pf-model">{tr('pot.model')}</label>
      <select id="pf-model" value={model} onChange={(e) => setModel(e.target.value as PotModel)}>
        <option value="free">{tr('pot.model.free')}</option>
        <option value="equal">{tr('pot.model.equal')}</option>
      </select>
      <label htmlFor="pf-target">{tr(model === 'equal' ? 'pot.target' : 'pot.target.optional')}{model === 'equal' ? ' *' : ''}</label>
      <input id="pf-target" inputMode="decimal" aria-invalid={!!err.target} value={target} onChange={(e) => setTarget(e.target.value)} />
      <p className="acc-hint">{tr('pot.target.hint')}</p>
      {parseMoney(target) !== null && participants > 1 && (
        <p><strong>{tp(locale, 'pot.split', { share: money(equalShare(parseMoney(target)!, participants)), n: participants, target: money(parseMoney(target)!) })}</strong></p>
      )}
      <Msg tr={tr} k={err.target} />
      <label htmlFor="pf-deadline">{tr('pot.deadline')} *</label>
      <input id="pf-deadline" type="datetime-local" aria-invalid={!!err.deadline} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
      <p className="acc-hint">{tr('pot.deadline.hint')}</p>
      <Msg tr={tr} k={err.deadline} />
      <label htmlFor="pf-left">{tr('pot.leftover')}</label>
      <select id="pf-left" value={leftover} onChange={(e) => setLeftover(e.target.value as Leftover)}>
        <option value="upgrade">{tr('pot.leftover.upgrade')}</option>
        <option value="refund">{tr('pot.leftover.refund')}</option>
      </select>
      <p className="acc-hint">{tr('pot.leftover.warn')}</p>
      <button className="acc-btn primary" type="submit" disabled={busy}>{tr('pot.submit')}</button>
      <button className="acc-btn" type="button" onClick={() => setOpen(false)}>{tr('events.form.cancel')}</button>
    </form>
  );
}

function VoteForm({ tr, options, busy, onVote }: { tr: (k: MessageKey) => string; options: GiftOption[]; busy: boolean; onVote: (oid: string) => Promise<void> }) {
  const [oid, setOid] = useState('');
  if (options.length === 0) return <p className="acc-hint">{tr('pot.vote.needoption')}</p>;
  return (
    <>
      <select aria-label={tr('pot.voting')} value={oid} onChange={(e) => setOid(e.target.value)}>
        <option value="" disabled>—</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
      </select>
      <button className="acc-btn primary" disabled={busy || !oid} onClick={() => onVote(oid)}>{tr('pot.vote.submit')}</button>
    </>
  );
}

function OpenForm({ tr, options, tally, busy, onOpen }: { tr: (k: MessageKey) => string; options: GiftOption[]; tally: { oid: string; votes: number }[] | null; busy: boolean; onOpen: (oid: string) => Promise<void> }) {
  const top = tally?.[0]?.oid ?? options[0]?.id ?? '';
  const [oid, setOid] = useState('');
  const value = oid || top;
  if (options.length === 0) return <p className="acc-hint">{tr('pot.vote.needoption')}</p>;
  return (
    <>
      <h3>{tr('pot.tally')}</h3>
      {!tally || tally.length === 0 ? (
        <p className="acc-hint">{tr('pot.tally.empty')}</p>
      ) : (
        <ul className="acc-list">
          {tally.map((r) => (
            <li key={r.oid}><span>{options.find((o) => o.id === r.oid)?.title ?? '—'}</span><span>{r.votes}</span></li>
          ))}
        </ul>
      )}
      <select aria-label={tr('pot.open.action')} value={value} onChange={(e) => setOid(e.target.value)}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
      </select>
      <button className="acc-btn primary" disabled={busy || !value} onClick={() => onOpen(value)}>{tr('pot.open.action')}</button>
    </>
  );
}

function PledgeForm({ tr, share, money, locale, busy, onPledge }: { tr: (k: MessageKey) => string; share: number | null; money: (c: number) => string; locale: Locale; busy: boolean; onPledge: (cents: number) => Promise<void> }) {
  const [amount, setAmount] = useState('');
  const [err, setErr] = useState<MessageKey | undefined>();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const cents = share ?? parseMoney(amount);
    if (cents === null) {
      setErr('pot.error.amount');
      document.getElementById('pl-amount')?.focus();
      return;
    }
    setErr(undefined);
    await onPledge(cents);
  };
  return (
    <form onSubmit={submit} noValidate>
      <h3>{tr('pot.pledge')}</h3>
      {share !== null ? (
        <p>{tp(locale, 'pot.pledge.share', { amount: money(share) })}</p>
      ) : (
        <>
          <label htmlFor="pl-amount">{tr('pot.pledge.amount')} *</label>
          <input id="pl-amount" inputMode="decimal" aria-invalid={!!err} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Msg tr={tr} k={err} />
        </>
      )}
      <p className="acc-hint">{tr('pot.pledge.hint')}</p>
      <button className="acc-btn primary" type="submit" disabled={busy}>{tr('pot.pledge.submit')}</button>
    </form>
  );
}

function Manage({ tr, money, keyOk, pledges, unreadable, busy, onReceived, onPublish, onClose, onCancel }: {
  tr: (k: MessageKey) => string; money: (c: number) => string; keyOk: boolean; pledges: OpenedPledge[]; unreadable: number; busy: boolean;
  onReceived: (id: string) => void; onPublish: () => void; onClose: () => void; onCancel: () => void;
}) {
  const received = pledges.filter((p) => p.status === 'received');
  return (
    <>
      <h3>{tr('pot.manage.title')}</h3>
      {!keyOk && <p role="alert" className="acc-error">{tr('pot.manage.keymismatch')}</p>}
      {keyOk && pledges.length === 0 && <p className="acc-hint">{tr('pot.manage.empty')}</p>}
      <ul className="acc-list">
        {pledges.map((p) => (
          <li key={p.id}>
            <span>{p.alias} · {money(p.cents)}</span>
            {p.status === 'received' ? (
              <span className="acc-tag">{tr('pot.manage.received')}</span>
            ) : (
              <button className="acc-btn small" disabled={busy} onClick={() => onReceived(p.id)}>{tr('pot.manage.markreceived')}</button>
            )}
          </li>
        ))}
      </ul>
      {unreadable > 0 && <p className="acc-hint">{tr('pot.manage.unreadable').replace('{n}', String(unreadable))}</p>}
      {keyOk && (
        <>
          {!canShowTotal(received.length) && <p className="acc-hint">{tr('pot.public.hidden')}</p>}
          <button className="acc-btn" disabled={busy} onClick={onPublish}>{tr('pot.manage.publish')}</button>
          <button className="acc-btn" disabled={busy} onClick={onClose}>{tr('pot.manage.close')}</button>
        </>
      )}
      <button className="acc-btn danger" disabled={busy} onClick={onCancel}>{tr('pot.manage.cancel')}</button>
    </>
  );
}
