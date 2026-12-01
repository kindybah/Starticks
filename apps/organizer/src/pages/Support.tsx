import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { CreateSupportTicketInput, type HelpArticle, type SupportCategory, type SupportMessage, type SupportStatus, type SupportTicket } from '@starticks/shared';
import { SUPPORT_CATEGORIES } from '../i18n/shared';
import { Alert, Badge, Button, EmptyState, Field, Icon, Input, PageSpinner, Select, Skeleton, Textarea, buttonClass, cx, useAsync, useToast } from '@starticks/ui';
import { relativeTime } from '@starticks/ui/notifications';
import { api } from '../api';
import { useAuth } from '../auth';
import { usePageHeader } from '../components/Shell';
import { useRealtime, useRealtimeEvent, type RealtimeStatus } from '../realtime';
import { useSupport } from '../support';
import { shortDateTime } from '../lib';
import { t as tr, locale } from '../i18n';
import { featureMessage, useFeatures } from '../features';

const catLabel = (id: string) => SUPPORT_CATEGORIES.find((c) => c.id === id)?.label ?? tr('pagesSupport.other');

export function StatusBadge({ status }: { status: SupportStatus }) {
  if (status === 'resolved') return <Badge tone="success">{tr('pagesSupport.resolved')}</Badge>;
  if (status === 'pending') return <Badge tone="brand" dot>{tr('pagesSupport.supportReplied')}</Badge>;
  return <Badge tone="warning" dot>{tr('pagesSupport.waitingStarticks')}</Badge>;
}

/* =================================================================== List */

export function SupportListPage() {
  usePageHeader({ title: tr('pagesSupport.support') });
  const { tickets, error, reload } = useSupport();
  const [tab, setTab] = useState<'open' | 'resolved'>('open');
  useEffect(() => void reload(), [reload]);

  const sorted = useMemo(() => [...(tickets ?? [])].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt)), [tickets]);
  const open = sorted.filter((t) => t.status !== 'resolved');
  const resolved = sorted.filter((t) => t.status === 'resolved');
  const rows = tab === 'open' ? open : resolved;

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <div className="supporthead">
        <div>
          <h2 className="h3">{tr('pagesSupport.requests')}</h2>
          <p className="muted text-sm">{tr('pagesSupport.chatStarticksTeamAbout')}</p>
        </div>
        <span className="spacer" />
        <Link to="/help" className={buttonClass('secondary')}>
          <Icon name="help" size={18} /> <span className="hide-sm">{tr('pagesSupport.helpCentre')}</span>
        </Link>
        <Link to="/support/new" className={buttonClass('primary')}>
          <Icon name="plus" size={18} /> {tr('pagesSupport.newRequest')}
        </Link>
      </div>

      {error && !tickets && (
        <Alert tone="error">
          {tr('pagesSupport.couldntLoadRequests')}{' '}
          <button className="linkbtn" onClick={() => void reload()}>
            {tr('common.tryAgain')}
          </button>
        </Alert>
      )}

      {!tickets ? (
        <div className="card section stack">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} h={64} />
          ))}
        </div>
      ) : tickets.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="message"
            title={tr('pagesSupport.noSupportRequests')}
            body={tr('pagesSupport.questionsAboutVerificationPayouts')}
            action={
              <Link to="/support/new" className={buttonClass('primary')}>
                <Icon name="plus" size={18} /> {' '}{tr('pagesSupport.newRequest')}
              </Link>
            }
          />
        </div>
      ) : (
        <>
          <div className="tabs" role="tablist" aria-label={tr('pagesSupport.requestStatus')}>
            {(
              [
                ['open', tr('pagesSupport.open'), open.length],
                ['resolved', tr('pagesSupport.resolved'), resolved.length],
              ] as const
            ).map(([v, l, n]) => (
              <button key={v} role="tab" className="tab" aria-selected={tab === v} onClick={() => setTab(v)}>
                {l}
                <span className="tab__count">{n}</span>
              </button>
            ))}
          </div>
          {rows.length === 0 ? (
            <div className="card">
              <EmptyState icon="check" title={tab === 'open' ? tr('pagesSupport.noOpenRequests') : tr('pagesSupport.nothingResolved')} body={tab === 'open' ? tr('pagesSupport.everythingsSortedStartNew') : undefined} />
            </div>
          ) : (
            <ul className="tickets card">
              {rows.map((t) => (
                <li key={t.id}>
                  <Link to={`/support/${t.id}`} className={cx('ticketrow', t.unreadByUser > 0 && 'is-unread')}>
                    <span className="ticketrow__icon" aria-hidden="true">
                      <Icon name="message" size={18} />
                    </span>
                    <span className="ticketrow__main">
                      <span className="ticketrow__top">
                        <strong className="truncate">{t.subject}</strong>
                        {t.unreadByUser > 0 && (
                          <span className="countbadge" aria-label={tr('pagesSupport.newReplies', { count: t.unreadByUser })}>
                            {t.unreadByUser}
                          </span>
                        )}
                      </span>
                      <span className="ticketrow__preview truncate">
                        {t.lastMessageBy === 'agent' ? tr('pagesSupport.starticks') : tr('pagesSupport.you')}
                        {t.lastMessagePreview}
                      </span>
                      <span className="ticketrow__meta text-xs muted">
                        {t.ref} · {catLabel(t.category)}
                      </span>
                    </span>
                    <span className="ticketrow__side">
                      <StatusBadge status={t.status} />
                      <span className="text-xs muted nowrap">{relativeTime(t.lastMessageAt)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/* ============================================================ New request */

const isCategory = (c: string | null): c is SupportCategory => !!c && SUPPORT_CATEGORIES.some((x) => x.id === c);

export function SupportNewPage() {
  usePageHeader({ title: tr('pagesSupport.newRequest'), back: { to: '/support', label: tr('pagesSupport.support') } });
  const { user } = useAuth();
  const { upsert } = useSupport();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const events = useAsync(() => api.organizer.events(), []);
  const defaultCategory: SupportCategory = isCategory(params.get('category'))
    ? (params.get('category') as SupportCategory)
    : user?.organizerVerification && user.organizerVerification !== 'approved'
      ? 'verification'
      : 'events';
  const [form, setForm] = useState({ subject: '', category: defaultCategory as SupportCategory, eventId: params.get('eventId') ?? '', message: '' });
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [suggest, setSuggest] = useState<HelpArticle[]>([]);
  const { supportChat } = useFeatures();

  // Suggest help articles as the organizer types a subject.
  useEffect(() => {
    const q = form.subject.trim();
    if (q.length < 4) return setSuggest([]);
    const t = window.setTimeout(() => {
      api
        .help({ audience: 'organizers', q })
        .then((r) => setSuggest(r.slice(0, 3)))
        .catch(() => setSuggest([]));
    }, 400);
    return () => window.clearTimeout(t);
  }, [form.subject]);

  const set = (k: keyof typeof form, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (issues[k]) setIssues(({ [k]: _x, ...rest }) => rest);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = { subject: form.subject, category: form.category, message: form.message, eventId: form.eventId || undefined, app: 'organizer' as const };
    const r = CreateSupportTicketInput.safeParse(body);
    if (!r.success) {
      const next: Record<string, string> = {};
      for (const i of r.error.issues) next[String(i.path[0])] ??= i.message;
      setIssues(next);
      requestAnimationFrame(() => document.querySelector<HTMLElement>('.supportform [aria-invalid="true"]')?.focus());
      return;
    }
    setBusy(true);
    setError('');
    try {
      const thread = await api.createSupportTicket(r.data);
      upsert(thread.ticket);
      nav(`/support/${thread.ticket.id}`, { replace: true, state: { thread } });
    } catch (err) {
      const paused = featureMessage(err);
      if (paused) setError(paused);
      else if (err instanceof ApiError) {
        setIssues(err.issues);
        setError(err.message);
      } else setError(tr('common.somethingWentWrongPlease'));
      setBusy(false);
    }
  }

  // New requests switched off by an admin: point to email instead (existing requests stay viewable).
  if (!supportChat)
    return (
      <div className="support-new">
        <section className="card panel supportform">
          <header>
            <h2>{tr('pagesSupport.howHelp')}</h2>
          </header>
          <Alert tone="warning">{tr('feature.supportOff')}</Alert>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <a href="mailto:support@starticks.com" className={buttonClass('primary')}>
              <Icon name="mail" size={18} /> support@starticks.com
            </a>
            <Link to="/support" className={buttonClass('secondary')}>
              {tr('pagesSupport.support')}
            </Link>
          </div>
        </section>
      </div>
    );

  const upcoming = (events.data ?? []).slice().sort((a, b) => b.startsAt.localeCompare(a.startsAt));

  return (
    <div className="support-new">
      <form className="card panel supportform" onSubmit={submit} noValidate>
        <header>
          <h2>{tr('pagesSupport.howHelp')}</h2>
          <p className="muted">{tr('pagesSupport.tellUsWhatsGoing')}</p>
        </header>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
          <Field label={tr('pagesSupport.topic')} error={issues.category}>
            {(p) => (
              <Select {...p} value={form.category} onChange={(e) => set('category', e.target.value)}>
                {SUPPORT_CATEGORIES.filter((c) => c.id !== 'orders' && c.id !== 'report').map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={tr('pagesSupport.subject')} error={issues.subject} hint={tr('pagesSupport.shortSummaryEG')}>
            {(p) => <Input {...p} value={form.subject} maxLength={120} onChange={(e) => set('subject', e.target.value)} autoFocus />}
          </Field>
          {suggest.length > 0 && (
            <div className="suggest" aria-live="polite">
              <span className="text-xs muted">{tr('pagesSupport.theseArticlesMightHelp')}</span>
              <ul>
                {suggest.map((a) => (
                  <li key={a.id}>
                    <Link to={`/help/${a.slug}`} target="_blank">
                      <Icon name="help" size={16} /> {a.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {upcoming.length > 0 && (
            <Field label={tr('pagesSupport.relatedEvent')} optional error={issues.eventId}>
              {(p) => (
                <Select {...p} value={form.eventId} onChange={(e) => set('eventId', e.target.value)}>
                  <option value="">{tr('pagesSupport.notAboutSpecificEvent')}</option>
                  {upcoming.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          <Field label={tr('pagesSupport.message')} error={issues.message} hint={tr('pagesSupport.length5000IncludeAny', { length: form.message.length })}>
            {(p) => <Textarea {...p} rows={6} maxLength={5000} value={form.message} onChange={(e) => set('message', e.target.value)} placeholder={tr('pagesSupport.describeProblemWhatYouve')} />}
          </Field>
          <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <Link to="/support" className={buttonClass('ghost')}>
              {tr('common.cancel')}
            </Link>
            <Button type="submit" loading={busy} icon="send">
              {tr('pagesSupport.sendRequest')}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}

/* ================================================================ Thread */

type ChatMessage = SupportMessage & { pending?: boolean; failed?: boolean };

export function SupportThreadPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const { status: rt, typing: sendTyping } = useRealtime();
  const { upsert, setViewing } = useSupport();
  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [agentTyping, setAgentTyping] = useState(false);
  const [rating, setRating] = useState(false);
  const typingTimer = useRef<number | undefined>(undefined);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  usePageHeader({ title: ticket?.subject ?? tr('pagesSupport.supportRequest'), back: { to: '/support', label: tr('pagesSupport.support') }, hideCreate: true });

  /** Adds or replaces messages by id, keeping order by time. */
  const merge = useCallback((incoming: ChatMessage[]) => {
    setMessages((cur) => {
      const map = new Map(cur.map((m) => [m.id, m]));
      for (const m of incoming) {
        // A server copy of something we sent optimistically replaces the temporary bubble.
        if (!m.pending && m.role === 'user') {
          const tmp = [...map.values()].find((x) => x.pending && !x.failed && x.body.trim() === m.body.trim());
          if (tmp) map.delete(tmp.id);
        }
        map.set(m.id, m);
      }
      return [...map.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    });
  }, []);

  const markRead = useCallback(() => {
    if (document.visibilityState !== 'visible') return;
    void api.markSupportRead(id).catch(() => undefined);
  }, [id]);

  const load = useCallback(async () => {
    try {
      const t = await api.supportTicket(id);
      setTicket(t.ticket);
      setMessages((cur) => {
        const keep = cur.filter((m) => m.pending || m.failed);
        const map = new Map<string, ChatMessage>(t.messages.map((m) => [m.id, m]));
        for (const k of keep) if (![...map.values()].some((m) => m.role === 'user' && m.body.trim() === k.body.trim() && !k.failed)) map.set(k.id, k);
        return [...map.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      });
      upsert({ ...t.ticket, unreadByUser: 0 });
      if (t.ticket.unreadByUser) markRead();
      setError('');
    } catch (e) {
      setError(e instanceof ApiError && e.status === 404 ? 'not-found' : e instanceof Error ? e.message : tr('pagesSupport.couldntLoadRequest'));
    }
  }, [id, upsert, markRead]);

  useEffect(() => {
    setTicket(null);
    setMessages([]);
    setViewing(id);
    void load();
    markRead();
    const onVis = () => document.visibilityState === 'visible' && (markRead(), void load());
    document.addEventListener('visibilitychange', onVis);
    return () => {
      setViewing(null);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [id, load, markRead, setViewing]);

  // Poll every 10 s only while the realtime socket isn't live; catch up once it reconnects.
  const live = rt === 'live';
  useEffect(() => {
    if (live) {
      void load();
      return;
    }
    const t = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(t);
  }, [live, load]);

  useRealtimeEvent((e) => {
    if (e.type === 'support.message' && e.ticketId === id) {
      merge([e.message]);
      setTicket(e.ticket);
      if (e.message.role === 'agent') {
        setAgentTyping(false);
        markRead();
      }
    } else if (e.type === 'support.ticket' && e.ticket.id === id) setTicket(e.ticket);
    else if (e.type === 'support.typing' && e.ticketId === id && e.role === 'agent') {
      setAgentTyping(true);
      window.clearTimeout(typingTimer.current);
      typingTimer.current = window.setTimeout(() => setAgentTyping(false), 5000);
    }
  });
  useEffect(() => () => window.clearTimeout(typingTimer.current), []);

  // Keep the newest message in view unless the organizer scrolled up to read.
  const onScroll = () => {
    const el = listRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages.length, agentTyping]);

  async function send(body: string, retryId?: string) {
    const clean = body.trim();
    if (!clean || !user) return;
    const tmp: ChatMessage = {
      id: retryId ?? `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ticketId: id,
      authorId: user.id,
      authorName: user.name,
      role: 'user',
      body: clean,
      createdAt: new Date().toISOString(),
      pending: true,
    };
    stick.current = true;
    setMessages((cur) => [...cur.filter((m) => m.id !== tmp.id), tmp]);
    try {
      const r = await api.sendSupportMessage(id, clean);
      setMessages((cur) => {
        const rest = cur.filter((m) => m.id !== tmp.id);
        return rest.some((m) => m.id === r.message.id) ? rest : [...rest, r.message].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      });
      setTicket(r.ticket);
      upsert(r.ticket);
    } catch (e) {
      setMessages((cur) => cur.map((m) => (m.id === tmp.id ? { ...m, pending: false, failed: true } : m)));
      toast(e instanceof ApiError ? e.message : tr('pagesSupport.messageNotSentCheck'), 'error');
    }
  }

  function onSubmit(e?: FormEvent) {
    e?.preventDefault();
    if (!text.trim()) return;
    const body = text;
    setText('');
    void send(body);
    inputRef.current?.focus();
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onSubmit();
    }
  };

  async function rate(r: 'good' | 'bad') {
    setRating(true);
    try {
      const t = await api.rateSupport(id, r);
      setTicket(t);
      upsert(t);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : tr('pagesSupport.couldntSaveRating'), 'error');
    } finally {
      setRating(false);
    }
  }

  if (error === 'not-found')
    return (
      <div className="card">
        <EmptyState icon="message" title={tr('pagesSupport.requestNotFound')} body={tr('pagesSupport.mayHaveBeenRemoved')} action={<Link to="/support" className={buttonClass('primary')}>{tr('pagesSupport.backSupport')}</Link>} />
      </div>
    );
  if (!ticket && error) return <Alert tone="error">{error}</Alert>;
  if (!ticket) return <PageSpinner />;

  const days = groupByDay(messages);

  return (
    <div className="chat-layout">
      <section className="card chat" aria-label={tr('pagesSupport.conversationSubject', { subject: ticket.subject })}>
        <header className="chat__head">
          <span className="chat__avatar" aria-hidden="true">
            <Icon name="message" size={18} />
          </span>
          <span className="chat__title">
            <strong className="truncate">{ticket.subject}</strong>
            <span className="text-xs muted">
              {ticket.ref} · {catLabel(ticket.category)}
              {ticket.assigneeName ? ` · ${ticket.assigneeName}` : ''}
            </span>
          </span>
          <span className="spacer" />
          <LivePill status={rt} />
          <span className="hide-sm">
            <StatusBadge status={ticket.status} />
          </span>
        </header>

        <div className="chat__list" ref={listRef} onScroll={onScroll} role="log" aria-live="polite" aria-relevant="additions" aria-label={tr('pagesSupport.messages')}>
          {days.map(([day, items]) => (
            <div key={day} className="chat__day">
              <span className="chat__daylabel">{day}</span>
              {items.map((m) => (
                <Bubble key={m.id} m={m} onRetry={() => void send(m.body, m.id)} />
              ))}
            </div>
          ))}
          {agentTyping && (
            <div className="typing" role="status">
              <span className="typing__dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              {tr('pagesSupport.starticksSupportTyping')}
            </div>
          )}
        </div>

        {ticket.status === 'resolved' && (
          <div className="csat" aria-live="polite">
            {ticket.satisfaction ? (
              <p className="text-sm">
                <Icon name="check" size={16} /> {tr('pagesSupport.thanksRatingConversation')}{ticket.satisfaction === 'good' ? ' 👍' : '. We’ll use it to improve'}{tr('pagesSupport.replyBelowIfNeed')}
              </p>
            ) : (
              <>
                <span className="csat__text">
                  <strong>{tr('pagesSupport.requestWasResolved')}</strong>
                  <span className="text-sm muted">{tr('pagesSupport.howWasSupportReplying')}</span>
                </span>
                <span className="csat__actions">
                  <Button size="sm" variant="secondary" disabled={rating} onClick={() => void rate('good')}>
                    <span aria-hidden="true">👍</span> {tr('pagesSupport.good')}
                  </Button>
                  <Button size="sm" variant="secondary" disabled={rating} onClick={() => void rate('bad')}>
                    <span aria-hidden="true">👎</span> {tr('pagesSupport.notGood')}
                  </Button>
                </span>
              </>
            )}
          </div>
        )}

        <form className="composer" onSubmit={onSubmit}>
          <label htmlFor="composer" className="sr-only">
            {tr('pagesSupport.message')}
          </label>
          <textarea
            id="composer"
            ref={inputRef}
            className="composer__input"
            rows={1}
            maxLength={5000}
            value={text}
            placeholder={ticket.status === 'resolved' ? tr('pagesSupport.replyReopenRequest') : tr('pagesSupport.writeMessage')}
            onChange={(e) => {
              setText(e.target.value);
              if (e.target.value.trim()) sendTyping(id);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
            }}
            onKeyDown={onKey}
          />
          <Button type="submit" icon="send" aria-label={tr('pagesSupport.sendMessage')} disabled={!text.trim()} />
        </form>
        <p className="composer__hint text-xs muted hide-sm">{tr('pagesSupport.enterSendShiftEnter')}</p>
      </section>

      <aside className="card chatinfo hide-md" aria-label={tr('pagesSupport.requestDetails')}>
        <h3 className="h3">{tr('pagesSupport.requestDetails')}</h3>
        <dl className="chatinfo__rows">
          <div>
            <dt>{tr('common.status')}</dt>
            <dd>
              <StatusBadge status={ticket.status} />
            </dd>
          </div>
          <div>
            <dt>{tr('pagesSupport.reference')}</dt>
            <dd className="code">{ticket.ref}</dd>
          </div>
          <div>
            <dt>{tr('pagesSupport.topic')}</dt>
            <dd>{catLabel(ticket.category)}</dd>
          </div>
          <div>
            <dt>{tr('pagesSupport.opened')}</dt>
            <dd>{shortDateTime(ticket.createdAt)}</dd>
          </div>
        </dl>
        <p className="text-xs muted">{tr('pagesSupport.emailWhenReplyYoure')}</p>
        <Link to="/help" className="text-sm" style={{ fontWeight: 700 }}>
          {tr('pagesSupport.browseHelpCentre')}
        </Link>
      </aside>
    </div>
  );
}

function LivePill({ status }: { status: RealtimeStatus }) {
  const live = status === 'live';
  return (
    <span className={cx('livepill', live ? 'is-live' : 'is-off')} role="status" title={live ? tr('pagesSupport.newMessagesAppearInstantly') : tr('pagesSupport.checkingNewMessagesEvery')}>
      <span className="livepill__dot" aria-hidden="true" />
      {live ? tr('pagesSupport.live') : tr('pagesSupport.reconnecting')}
    </span>
  );
}

function Bubble({ m, onRetry }: { m: ChatMessage; onRetry: () => void }) {
  if (m.role === 'system')
    return (
      <p className="bubble-sys">
        {m.body} <span className="muted">· {time(m.createdAt)}</span>
      </p>
    );
  const mine = m.role === 'user';
  return (
    <div className={cx('bubble-row', mine ? 'is-mine' : 'is-agent')}>
      {!mine && (
        <span className="bubble__avatar" aria-hidden="true">
          S
        </span>
      )}
      <div className="bubble-wrap">
        {!mine && <span className="bubble__name text-xs">{tr('pagesSupport.authornameStarticksSupport', { authorName: m.authorName })}</span>}
        <div className={cx('bubble', m.pending && 'is-pending', m.failed && 'is-failed')}>
          <span className="sr-only">{mine ? tr('pagesSupport.you2') : m.authorName}: </span>
          {m.body}
        </div>
        <span className="bubble__meta text-xs">
          {m.failed ? (
            <>
              <span className="bubble__err">{tr('pagesSupport.notSent')}</span>{' '}
              <button className="linkbtn" onClick={onRetry}>
                {tr('pagesSupport.retry')}
              </button>
            </>
          ) : m.pending ? (
            tr('pagesSupport.sending')
          ) : (
            time(m.createdAt)
          )}
        </span>
      </div>
    </div>
  );
}

const time = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });

function groupByDay(ms: ChatMessage[]): [string, ChatMessage[]][] {
  const out: [string, ChatMessage[]][] = [];
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86_400_000).toDateString();
  for (const m of ms) {
    const d = new Date(m.createdAt);
    const key = d.toDateString() === today ? tr('pagesSupport.today') : d.toDateString() === yesterday ? tr('pagesSupport.yesterday') : d.toLocaleDateString(locale(), { weekday: 'long', month: 'short', day: 'numeric' });
    const last = out[out.length - 1];
    if (last && last[0] === key) last[1].push(m);
    else out.push([key, [m]]);
  }
  return out;
}

