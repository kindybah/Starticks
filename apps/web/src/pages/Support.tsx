import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { SUPPORT_CATEGORIES, formatCardDate, type SupportCategory, type SupportMessage, type SupportTicket, type TFunction } from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Field, Icon, Input, LogoMark, PageSpinner, Select, Skeleton, Textarea, buttonClass, cx, useAsync, useI18n, useT, useToast } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { featureMessage, useFeatures } from '../features';
import { UserAvatar, relTime } from '../components/Community';
import { LiveIndicator, useRealtime, useRealtimeEvent } from '../realtime';
import { supportTopicName } from '../i18n';
import { Opt } from '../components/Opt';

const ATTENDEE_TOPICS: SupportCategory[] = ['orders', 'payments', 'account', 'other'];
const TOPIC_ICON: Record<string, Parameters<typeof Icon>[0]['name']> = {
  orders: 'ticket',
  payments: 'dollar',
  account: 'user',
  events: 'calendar',
  payouts: 'chart',
  verification: 'shield',
  other: 'help',
};

export function StatusChip({ status }: { status: SupportTicket['status'] }) {
  const t = useT();
  if (status === 'resolved')
    return (
      <Badge tone="success" dot>
        {t('support.resolved')}
      </Badge>
    );
  if (status === 'pending')
    return (
      <Badge tone="warning" dot>
        {t('support.awaiting')}
      </Badge>
    );
  return (
    <Badge tone="brand" dot>
      {t('support.withTeam')}
    </Badge>
  );
}

/* ================================================================== New request */

export function SupportNew() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { t, lang } = useI18n();
  const { supportChat } = useFeatures();
  const topics = user?.organizerName ? SUPPORT_CATEGORIES.map((c) => c.id).filter((id) => id !== 'report') : ATTENDEE_TOPICS;
  const preset = params.get('topic') as SupportCategory | null;
  const [category, setCategory] = useState<SupportCategory | ''>(preset && topics.includes(preset) ? preset : preset ? 'other' : '');
  const [subject, setSubject] = useState(params.get('article') ? t('support.questionAbout', { title: params.get('article')! }).slice(0, 120) : '');
  const [message, setMessage] = useState('');
  const [orderId, setOrderId] = useState(params.get('order') ?? '');
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [featureBlocked, setFeatureBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const orders = useAsync(() => api.orders(), []);

  useEffect(() => {
    document.title = `${t('nav.contactSupport')} · Starticks`;
  }, [t]);

  const orderOptions = (orders.data ?? []).filter((o) => o.status !== 'expired');
  const showOrders = category === 'orders' || category === 'payments' || !!orderId;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const local: Record<string, string> = {};
    if (!category) local.category = t('support.errCategory');
    if (subject.trim().length < 4) local.subject = t('support.errSubject');
    if (message.trim().length < 10) local.message = t('support.errMessage');
    setIssues(local);
    if (Object.keys(local).length) {
      document.getElementById(`sn-${Object.keys(local)[0]}`)?.querySelector<HTMLElement>('input,textarea,select,button')?.focus();
      return;
    }
    setBusy(true);
    try {
      const order = orderOptions.find((o) => o.id === orderId);
      const t = await api.createSupportTicket({ category: category as SupportCategory, subject: subject.trim(), message: message.trim(), orderId: order?.id, eventId: order?.eventId, app: 'web' });
      navigate(`/support/${t.ticket.id}`, { replace: true, state: { created: true } });
    } catch (err) {
      const paused = featureMessage(err, t, lang);
      setFeatureBlocked(!!paused);
      if (paused) setError(paused);
      else if (err instanceof ApiError && Object.keys(err.issues).length) setIssues(err.issues);
      else setError(err instanceof ApiError ? err.message : t('support.sendFailed'));
      setBusy(false);
    }
  }

  // New requests switched off by an admin: point to email instead (existing requests stay viewable).
  if (!supportChat)
    return (
      <div className="container page support-new">
        <Link to="/support" className="back-link text-sm">
          <Icon name="arrowLeft" size={16} /> {t('footer.yourRequests')}
        </Link>
        <div className="card card--pad stack support-paused" style={{ '--gap': '16px', maxWidth: 640 } as React.CSSProperties}>
          <h1 className="page__title">{t('nav.contactSupport')}</h1>
          <Alert tone="warning">{t('feature.supportOff')}</Alert>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <a href="mailto:support@starticks.com" className={buttonClass('primary')}>
              <Icon name="mail" size={18} /> support@starticks.com
            </a>
            <Link to="/support" className={buttonClass('secondary')}>
              {t('footer.yourRequests')}
            </Link>
          </div>
        </div>
      </div>
    );

  return (
    <div className="container page support-new">
      <Link to="/support" className="back-link text-sm">
        <Icon name="arrowLeft" size={16} /> {t('footer.yourRequests')}
      </Link>
      <div className="support-new__layout">
        <form className="card card--pad stack" style={{ '--gap': '22px' } as React.CSSProperties} onSubmit={submit} noValidate>
          <div>
            <h1 className="page__title">{t('nav.contactSupport')}</h1>
            <p className="muted">{t('support.newIntro')}</p>
          </div>
          {error && <Alert tone={featureBlocked ? 'warning' : 'error'}>{error}</Alert>}

          <fieldset className="topic-field" id="sn-category" aria-describedby={issues.category ? 'sn-cat-err' : undefined}>
            <legend className="field__label">{t('support.about')}</legend>
            <div className="topics" role="radiogroup">
              {topics.map((id) => (
                <label key={id} className={cx('topic', category === id && 'topic--on')}>
                  <input type="radio" name="topic" value={id} checked={category === id} onChange={() => (setCategory(id), setIssues(({ category: _c, ...r }) => r))} className="sr-only" />
                  <span className="topic__icon" aria-hidden="true">
                    <Icon name={TOPIC_ICON[id] ?? 'help'} size={20} />
                  </span>
                  <span>{supportTopicName(t, id)}</span>
                </label>
              ))}
            </div>
            {issues.category && (
              <span className="field__error" id="sn-cat-err" role="alert">
                {issues.category}
              </span>
            )}
          </fieldset>

          {showOrders && (
            <div id="sn-orderId">
              <Field label={<>{t('support.whichOrder')}<Opt /></>} error={issues.orderId} hint={orders.loading ? t('support.loadingOrders') : orderOptions.length ? t('support.orderHint') : t('support.noOrders')}>
                {(p) => (
                  <Select {...p} value={orderId} onChange={(e) => setOrderId(e.target.value)} disabled={!orderOptions.length}>
                    <option value="">{t('support.noSpecificOrder')}</option>
                    {orderOptions.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.event.title} · {formatCardDate(o.event.startsAt, o.event.timezone)} · #{o.id.slice(0, 8).toUpperCase()}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
          )}

          <div id="sn-subject">
            <Field label={t('support.subject')} error={issues.subject}>
              {(p) => <Input {...p} value={subject} maxLength={120} onChange={(e) => (setSubject(e.target.value), setIssues(({ subject: _s, ...r }) => r))} placeholder={t('support.subjectPlaceholder')} />}
            </Field>
          </div>
          <div id="sn-message">
            <Field label={t('support.message')} error={issues.message} hint={`${message.length}/5000 · ${t('support.messageHint')}`}>
              {(p) => <Textarea {...p} rows={7} value={message} maxLength={5000} onChange={(e) => (setMessage(e.target.value), setIssues(({ message: _m, ...r }) => r))} />}
            </Field>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button type="submit" size="lg" icon="send" loading={busy}>
              {t('support.send')}
            </Button>
          </div>
        </form>

        <aside className="support-new__side">
          <div className="card card--pad stack" style={{ '--gap': '10px' } as React.CSSProperties}>
            <strong>{t('support.quick')}</strong>
            <ul className="help-side__list">
              <li>
                <Link to="/help/where-are-my-tickets">{t('help.q.tickets')}</Link>
              </li>
              <li>
                <Link to="/help/how-do-refunds-work">{t('help.q.refunds')}</Link>
              </li>
              <li>
                <Link to="/help/reset-your-password">{t('help.q.reset')}</Link>
              </li>
            </ul>
            <Link to="/help" className="see-all">
              {t('support.browseHelp')} <Icon name="arrowRight" size={14} />
            </Link>
          </div>
          <p className="text-xs muted support-new__note">
            <Icon name="lock" size={14} /> {t('support.privacy')}
          </p>
        </aside>
      </div>
    </div>
  );
}

/* ================================================================== List */

export function SupportList() {
  const res = useAsync(() => api.supportTickets(), []);
  const { status } = useRealtime();
  const t = useT();
  const [tickets, setTickets] = useState<SupportTicket[] | undefined>();
  useEffect(() => setTickets(res.data), [res.data]);
  useEffect(() => {
    document.title = `${t('support.title')} · Starticks`;
  }, [t]);

  // Live: patch the list in place. Not live: poll gently.
  useRealtimeEvent((e) => {
    if (e.type !== 'support.message' && e.type !== 'support.ticket') return;
    setTickets((list) => {
      if (!list) return list;
      const t = e.ticket;
      const rest = list.filter((x) => x.id !== t.id);
      return [t, ...rest].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
    });
  });
  const live = status === 'live';
  useEffect(() => {
    if (live) return;
    const id = setInterval(() => document.visibilityState === 'visible' && res.reload(), 30_000);
    return () => clearInterval(id);
  }, [live, res.reload]);

  const open = (tickets ?? []).filter((t) => t.status !== 'resolved');
  const closed = (tickets ?? []).filter((t) => t.status === 'resolved');

  return (
    <div className="container page support-list">
      <div className="support-list__head">
        <div>
          <h1 className="page__title">{t('support.title')}</h1>
          <p className="muted">{t('support.listIntro')}</p>
        </div>
        <div className="row">
          <Link to="/help" className={buttonClass('secondary')}>
            <Icon name="help" size={18} /> {t('nav.helpCentre')}
          </Link>
          <Link to="/support/new" className={buttonClass('primary')}>
            <Icon name="plus" size={18} /> {t('support.newRequest')}
          </Link>
        </div>
      </div>

      {res.loading && !tickets ? (
        <div className="stack">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} h={92} r={16} />
          ))}
        </div>
      ) : res.error ? (
        <EmptyState icon="x" title={t('support.loadError')} body={res.error.message} action={<Button variant="secondary" onClick={res.reload}>{t('common.tryAgain')}</Button>} />
      ) : !tickets?.length ? (
        <EmptyState
          icon="message"
          title={t('support.emptyTitle')}
          body={t('support.emptyBody')}
          action={
            <div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
              <Link to="/help" className={buttonClass('secondary')}>
                {t('support.browseHelpShort')}
              </Link>
              <Link to="/support/new" className={buttonClass('primary')}>
                {t('nav.contactSupport')}
              </Link>
            </div>
          }
        />
      ) : (
        <>
          {open.length > 0 && <TicketGroup title={t('support.open')} label={t('support.openAria')} tickets={open} />}
          {closed.length > 0 && <TicketGroup title={t('support.resolved')} label={t('support.resolvedAria')} tickets={closed} />}
        </>
      )}
    </div>
  );
}

function TicketGroup({ title, label, tickets }: { title: string; label: string; tickets: SupportTicket[] }) {
  const { t: tr, locale } = useI18n();
  return (
    <section className="tgroup" aria-label={label}>
      <h2 className="tgroup__title">
        {title} <span className="org-count">{tickets.length}</span>
      </h2>
      <ul className="tlist card">
        {tickets.map((t) => (
          <li key={t.id}>
            <Link to={`/support/${t.id}`} className={cx('trow', t.unreadByUser > 0 && 'trow--unread')}>
              <span className="trow__icon" aria-hidden="true">
                <Icon name={TOPIC_ICON[t.category] ?? 'help'} size={20} />
              </span>
              <span className="trow__main">
                <span className="trow__top">
                  <strong className="trow__subject">{t.subject}</strong>
                  {t.unreadByUser > 0 && (
                    <span className="unread-badge" aria-label={tr('support.unread', { count: t.unreadByUser })}>
                      {t.unreadByUser}
                    </span>
                  )}
                </span>
                <span className="trow__preview text-sm">
                  {t.lastMessageBy === 'agent' ? tr('support.fromSupport') : tr('support.fromYou')}{' '}
                  {t.lastMessagePreview}
                </span>
                <span className="trow__meta text-xs muted">
                  {t.ref} · {supportTopicName(tr, t.category)}
                </span>
              </span>
              <span className="trow__side">
                <StatusChip status={t.status} />
                <time className="text-xs muted" dateTime={t.lastMessageAt}>
                  {relTime(t.lastMessageAt, tr, locale)}
                </time>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ================================================================== Thread */

type ChatMessage = SupportMessage & { local?: 'sending' | 'failed' };

/** Server list + any local messages still in flight; de-duplicated by id. */
function mergeMessages(server: ChatMessage[], current: ChatMessage[]): ChatMessage[] {
  const ids = new Set(server.map((m) => m.id));
  // A poll can land after the server saved a message but before our POST resolved: hide the twin bubble.
  const echoed = (m: ChatMessage) =>
    m.local === 'sending' && server.some((s) => s.role === 'user' && s.body === m.body && Date.parse(s.createdAt) >= Date.parse(m.createdAt) - 30_000);
  const pending = current.filter((m) => m.local && !ids.has(m.id) && !echoed(m));
  return [...server, ...pending].sort((a, b) => (a.local ? 1 : 0) - (b.local ? 1 : 0) || a.createdAt.localeCompare(b.createdAt));
}

const dayLabel = (iso: string, t: TFunction, locale: string) => {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return t('filter.today');
  if (d.toDateString() === y.toDateString()) return t('common.yesterday');
  return d.toLocaleDateString(locale, { weekday: 'long', month: 'short', day: 'numeric' });
};
const timeLabel = (iso: string, locale: string) => new Date(iso).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });

export function SupportThreadPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const { t, locale, lang } = useI18n();
  const { status, typing: sendTyping, reloadSupportUnread } = useRealtime();
  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [draft, setDraft] = useState('');
  const [agentTyping, setAgentTyping] = useState(false);
  const [rating, setRating] = useState<'good' | 'bad' | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const localSeq = useRef(0);
  const marking = useRef(false);

  const load = useCallback(async () => {
    try {
      const t = await api.supportTicket(id);
      setTicket(t.ticket);
      setMessages((cur) => mergeMessages(t.messages, cur));
      setLoadError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setLoadError(err);
    }
  }, [id]);

  useEffect(() => {
    setTicket(null);
    setMessages([]);
    setLoadError(null);
    void load();
  }, [load]);

  useEffect(() => {
    if (ticket) document.title = `${ticket.subject} · ${t('support.title')} · Starticks`;
  }, [ticket?.subject]); // eslint-disable-line react-hooks/exhaustive-deps

  // Catch up whenever the socket (re)connects; poll every 10 s only while it's down.
  const live = status === 'live';
  useEffect(() => {
    if (live) {
      void load();
      return;
    }
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 10_000);
    return () => clearInterval(t);
  }, [live, load]);

  // Mark read while the thread is on screen.
  const markRead = useCallback(() => {
    if (document.visibilityState !== 'visible' || marking.current) return;
    marking.current = true;
    api
      .markSupportRead(id)
      .then(() => {
        setTicket((t) => (t ? { ...t, unreadByUser: 0 } : t));
        reloadSupportUnread();
      })
      .catch(() => {})
      .finally(() => (marking.current = false));
  }, [id, reloadSupportUnread]);
  useEffect(() => {
    if (ticket && ticket.unreadByUser > 0) markRead();
  }, [ticket?.unreadByUser, markRead]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onVis = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [load]);

  useRealtimeEvent((e) => {
    if (e.type === 'support.message' && e.ticketId === id) {
      setTicket(e.ticket);
      setMessages((cur) => {
        if (cur.some((m) => m.id === e.message.id)) return cur;
        // Our own echo can arrive before the POST resolves: swap it for the matching in-flight bubble.
        if (e.message.role === 'user') {
          const i = cur.findIndex((m) => m.local === 'sending' && m.body === e.message.body);
          if (i >= 0) return mergeMessages([...cur.filter((m) => !m.local), e.message], cur.filter((_, j) => j !== i));
        }
        return mergeMessages([...cur.filter((m) => !m.local), e.message], cur);
      });
      if (e.message.role === 'agent') setAgentTyping(false);
    } else if (e.type === 'support.ticket' && e.ticket.id === id) {
      setTicket(e.ticket);
    } else if (e.type === 'support.typing' && e.ticketId === id && e.role === 'agent') {
      setAgentTyping(true);
      clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setAgentTyping(false), 6000);
    }
  });
  useEffect(() => () => clearTimeout(typingTimer.current), []);

  // Keep the newest message in view unless the reader has scrolled up.
  const onScroll = () => {
    const el = listRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages.length, agentTyping, ticket?.status]);

  const send = async (body: string, retryId?: string) => {
    const text = body.trim();
    if (!text || !user || !ticket) return;
    const localId = retryId ?? `local-${Date.now()}-${localSeq.current++}`;
    const optimistic: ChatMessage = {
      id: localId,
      ticketId: id,
      authorId: user.id,
      authorName: user.name,
      authorAvatarUrl: user.avatarUrl,
      role: 'user',
      body: text,
      createdAt: new Date().toISOString(),
      local: 'sending',
    };
    stick.current = true;
    setMessages((cur) => (retryId ? cur.map((m) => (m.id === retryId ? optimistic : m)) : [...cur, optimistic]));
    try {
      const r = await api.sendSupportMessage(id, text);
      setTicket(r.ticket);
      setMessages((cur) => {
        const without = cur.filter((m) => m.id !== localId);
        return without.some((m) => m.id === r.message.id) ? without : mergeMessages([...without.filter((m) => !m.local), r.message], without);
      });
    } catch (err) {
      setMessages((cur) => cur.map((m) => (m.id === localId ? { ...m, local: 'failed' } : m)));
      const paused = featureMessage(err, t, lang);
      toast(paused ?? (err instanceof ApiError ? err.message : t('support.notSentToast')), paused ? 'info' : 'error');
    }
  };

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!draft.trim()) return;
    void send(draft);
    setDraft('');
    inputRef.current?.focus();
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  // Grow the composer with its content (up to ~6 lines).
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

  const rate = async (r: 'good' | 'bad') => {
    setRating(r);
    try {
      setTicket(await api.rateSupport(id, r));
    } catch (err) {
      setRating(null);
      const paused = featureMessage(err, t, lang);
      toast(paused ?? (err instanceof ApiError ? err.message : t('support.rateFailed')), paused ? 'info' : 'error');
    }
  };

  const grouped = useMemo(() => {
    const out: { day: string; items: ChatMessage[] }[] = [];
    for (const m of messages) {
      const day = dayLabel(m.createdAt, t, locale);
      const last = out[out.length - 1];
      if (last && last.day === day) last.items.push(m);
      else out.push({ day, items: [m] });
    }
    return out;
  }, [messages, t, locale]);

  if (loadError)
    return (
      <div className="container page">
        <EmptyState
          icon="message"
          title={t('support.notFound')}
          body={t('support.notFoundBody')}
          action={
            <Link to="/support" className={buttonClass('primary')}>
              {t('footer.yourRequests')}
            </Link>
          }
        />
      </div>
    );
  if (!ticket) return <PageSpinner />;

  const resolved = ticket.status === 'resolved';
  const satisfaction = ticket.satisfaction ?? rating;

  return (
    <div className="container page chat-page">
      <Link to="/support" className="back-link text-sm">
        <Icon name="arrowLeft" size={16} /> {t('footer.yourRequests')}
      </Link>
      <div className="chat card">
        <header className="chat__head">
          <div className="chat__title">
            <h1>{ticket.subject}</h1>
            <p className="text-xs muted">
              {ticket.ref} · {supportTopicName(t, ticket.category)}
              {ticket.orderId && <> · {t('tickets.orderRef', { ref: ticket.orderId.slice(0, 8).toUpperCase() })}</>}
            </p>
          </div>
          <div className="chat__status">
            <StatusChip status={ticket.status} />
            <LiveIndicator status={status} />
          </div>
        </header>

        <div className="chat__list" ref={listRef} onScroll={onScroll} role="log" aria-live="polite" aria-relevant="additions" aria-label={t('support.conversation')} tabIndex={0}>
          {grouped.map((g) => (
            <div key={g.day} className="chat__day">
              <div className="chat__sep">
                <span>{g.day}</span>
              </div>
              {g.items.map((m) =>
                m.role === 'system' ? (
                  <p key={m.id} className="chat__system text-xs">
                    {m.body}
                  </p>
                ) : (
                  <Bubble key={m.id} m={m} mine={m.role === 'user'} onRetry={() => void send(m.body, m.id)} />
                ),
              )}
            </div>
          ))}
          {ticket.status === 'open' && ticket.lastMessageBy === 'user' && messages.every((m) => m.role !== 'agent') && (
            <p className="chat__system text-xs">{t('support.gotIt')}</p>
          )}
          {agentTyping && (
            <div className="chat__typing" aria-live="off">
              <span className="chat__agent-avatar" aria-hidden="true">
                <LogoMark size={28} />
              </span>
              <span className="typing-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="text-xs muted">{t('support.typing')}</span>
            </div>
          )}
        </div>

        {resolved && (
          <div className="chat__resolved" aria-live="polite">
            {satisfaction ? (
              <p className="text-sm">
                <Icon name="check" size={16} /> {satisfaction === 'bad' ? t('support.feedbackBad') : t('support.feedbackGood')}
              </p>
            ) : (
              <div className="csat">
                <strong id="csat-q">{t('support.howDid')}</strong>
                <div className="row" role="group" aria-labelledby="csat-q">
                  <Button variant="secondary" size="sm" onClick={() => void rate('good')}>
                    <span aria-hidden="true">👍</span> {t('support.good')}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => void rate('bad')}>
                    <span aria-hidden="true">👎</span> {t('support.notGreat')}
                  </Button>
                </div>
              </div>
            )}
            <p className="text-xs muted">{t('support.resolvedNote')}</p>
          </div>
        )}

        <form className="composer" onSubmit={submit}>
          <label htmlFor="composer" className="sr-only">
            {resolved ? t('support.replyReopen') : t('support.write')}
          </label>
          <textarea
            id="composer"
            ref={inputRef}
            className="composer__input"
            rows={1}
            value={draft}
            maxLength={5000}
            placeholder={resolved ? `${t('support.replyReopen')}…` : `${t('support.write')}…`}
            onChange={(e) => {
              setDraft(e.target.value);
              if (e.target.value.trim()) sendTyping(id);
            }}
            onKeyDown={onKey}
          />
          <Button type="submit" icon="send" aria-label={t('support.sendMessage')} disabled={!draft.trim()} className="composer__send" />
        </form>
        <p className="composer__hint text-xs muted">{t('support.hint')}</p>
      </div>
    </div>
  );
}

function Bubble({ m, mine, onRetry }: { m: ChatMessage; mine: boolean; onRetry: () => void }) {
  const { t, locale } = useI18n();
  return (
    <div className={cx('msg', mine ? 'msg--mine' : 'msg--agent', m.local && `msg--${m.local}`)}>
      {!mine && (
        <span className="chat__agent-avatar" aria-hidden="true">
          {m.authorAvatarUrl ? <UserAvatar name={m.authorName} src={m.authorAvatarUrl} size={28} /> : <LogoMark size={28} />}
        </span>
      )}
      <div className="msg__col">
        {!mine && (
          <span className="msg__author text-xs">
            {m.authorName} <span className="muted">· {t('support.agentLabel')}</span>
          </span>
        )}
        <div className="msg__bubble">
          <span className="sr-only">{mine ? t('support.youSaid') : t('support.said', { name: m.authorName })} </span>
          {m.body}
        </div>
        <span className="msg__meta text-xs">
          {m.local === 'sending' ? (
            t('support.sending')
          ) : m.local === 'failed' ? (
            <>
              <span className="msg__failed">{t('support.notSent')}</span>{' '}
              <button type="button" className="link-btn" onClick={onRetry}>
                {t('common.tryAgain')}
              </button>
            </>
          ) : (
            <time dateTime={m.createdAt}>{timeLabel(m.createdAt, locale)}</time>
          )}
        </span>
      </div>
    </div>
  );
}
