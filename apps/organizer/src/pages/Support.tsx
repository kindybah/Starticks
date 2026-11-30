import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import {
  CreateSupportTicketInput,
  SUPPORT_CATEGORIES,
  type HelpArticle,
  type SupportCategory,
  type SupportMessage,
  type SupportStatus,
  type SupportTicket,
} from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Field, Icon, Input, PageSpinner, Select, Skeleton, Textarea, buttonClass, cx, useAsync, useToast } from '@starticks/ui';
import { relativeTime } from '@starticks/ui/notifications';
import { api } from '../api';
import { useAuth } from '../auth';
import { usePageHeader } from '../components/Shell';
import { useRealtime, useRealtimeEvent, type RealtimeStatus } from '../realtime';
import { useSupport } from '../support';
import { shortDateTime } from '../lib';

const catLabel = (id: string) => SUPPORT_CATEGORIES.find((c) => c.id === id)?.label ?? 'Other';

export function StatusBadge({ status }: { status: SupportStatus }) {
  if (status === 'resolved') return <Badge tone="success">Resolved</Badge>;
  if (status === 'pending') return <Badge tone="brand" dot>Support replied</Badge>;
  return <Badge tone="warning" dot>Waiting on Starticks</Badge>;
}

/* =================================================================== List */

export function SupportListPage() {
  usePageHeader({ title: 'Support' });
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
          <h2 className="h3">Your requests</h2>
          <p className="muted text-sm">Chat with the Starticks team about events, payouts and your account.</p>
        </div>
        <span className="spacer" />
        <Link to="/help" className={buttonClass('secondary')}>
          <Icon name="help" size={18} /> <span className="hide-sm">Help centre</span>
        </Link>
        <Link to="/support/new" className={buttonClass('primary')}>
          <Icon name="plus" size={18} /> New request
        </Link>
      </div>

      {error && !tickets && (
        <Alert tone="error">
          Couldn’t load your requests.{' '}
          <button className="linkbtn" onClick={() => void reload()}>
            Try again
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
            title="No support requests yet"
            body="Questions about verification, payouts or your events? Send us a message and we’ll chat right here."
            action={
              <Link to="/support/new" className={buttonClass('primary')}>
                <Icon name="plus" size={18} /> New request
              </Link>
            }
          />
        </div>
      ) : (
        <>
          <div className="tabs" role="tablist" aria-label="Request status">
            {(
              [
                ['open', 'Open', open.length],
                ['resolved', 'Resolved', resolved.length],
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
              <EmptyState icon="check" title={tab === 'open' ? 'No open requests' : 'Nothing resolved yet'} body={tab === 'open' ? 'Everything’s sorted. Start a new request any time.' : undefined} />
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
                          <span className="countbadge" aria-label={`${t.unreadByUser} new repl${t.unreadByUser === 1 ? 'y' : 'ies'}`}>
                            {t.unreadByUser}
                          </span>
                        )}
                      </span>
                      <span className="ticketrow__preview truncate">
                        {t.lastMessageBy === 'agent' ? 'Starticks: ' : 'You: '}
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
  usePageHeader({ title: 'New request', back: { to: '/support', label: 'Support' } });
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
      if (err instanceof ApiError) {
        setIssues(err.issues);
        setError(err.message);
      } else setError('Something went wrong. Please try again.');
      setBusy(false);
    }
  }

  const upcoming = (events.data ?? []).slice().sort((a, b) => b.startsAt.localeCompare(a.startsAt));

  return (
    <div className="support-new">
      <form className="card panel supportform" onSubmit={submit} noValidate>
        <header>
          <h2>How can we help?</h2>
          <p className="muted">Tell us what’s going on. You’ll chat with our team right here, and we’ll email you when we reply.</p>
        </header>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
          <Field label="Topic" error={issues.category}>
            {(p) => (
              <Select {...p} value={form.category} onChange={(e) => set('category', e.target.value)}>
                {SUPPORT_CATEGORIES.filter((c) => c.id !== 'orders').map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Subject" error={issues.subject} hint="A short summary, e.g. “Payout hasn’t arrived”.">
            {(p) => <Input {...p} value={form.subject} maxLength={120} onChange={(e) => set('subject', e.target.value)} autoFocus />}
          </Field>
          {suggest.length > 0 && (
            <div className="suggest" aria-live="polite">
              <span className="text-xs muted">These articles might help</span>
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
            <Field label="Related event" optional error={issues.eventId}>
              {(p) => (
                <Select {...p} value={form.eventId} onChange={(e) => set('eventId', e.target.value)}>
                  <option value="">Not about a specific event</option>
                  {upcoming.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          <Field label="Message" error={issues.message} hint={`${form.message.length}/5000 · Include any order numbers, dates or error messages.`}>
            {(p) => <Textarea {...p} rows={6} maxLength={5000} value={form.message} onChange={(e) => set('message', e.target.value)} placeholder="Describe the problem and what you’ve tried so far." />}
          </Field>
          <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <Link to="/support" className={buttonClass('ghost')}>
              Cancel
            </Link>
            <Button type="submit" loading={busy} icon="send">
              Send request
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
  usePageHeader({ title: ticket?.subject ?? 'Support request', back: { to: '/support', label: 'Support' }, hideCreate: true });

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
      setError(e instanceof ApiError && e.status === 404 ? 'not-found' : e instanceof Error ? e.message : 'Couldn’t load this request.');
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
      toast(e instanceof ApiError ? e.message : 'Message not sent. Check your connection.', 'error');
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
      toast(e instanceof ApiError ? e.message : 'Couldn’t save your rating', 'error');
    } finally {
      setRating(false);
    }
  }

  if (error === 'not-found')
    return (
      <div className="card">
        <EmptyState icon="message" title="Request not found" body="It may have been removed, or it belongs to another account." action={<Link to="/support" className={buttonClass('primary')}>Back to support</Link>} />
      </div>
    );
  if (!ticket && error) return <Alert tone="error">{error}</Alert>;
  if (!ticket) return <PageSpinner />;

  const days = groupByDay(messages);

  return (
    <div className="chat-layout">
      <section className="card chat" aria-label={`Conversation: ${ticket.subject}`}>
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

        <div className="chat__list" ref={listRef} onScroll={onScroll} role="log" aria-live="polite" aria-relevant="additions" aria-label="Messages">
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
              Starticks support is typing…
            </div>
          )}
        </div>

        {ticket.status === 'resolved' && (
          <div className="csat" aria-live="polite">
            {ticket.satisfaction ? (
              <p className="text-sm">
                <Icon name="check" size={16} /> Thanks for rating this conversation{ticket.satisfaction === 'good' ? ' 👍' : '. We’ll use it to improve'}. Reply below if you need anything else.
              </p>
            ) : (
              <>
                <span className="csat__text">
                  <strong>This request was resolved.</strong>
                  <span className="text-sm muted">How was your support? Replying reopens the request.</span>
                </span>
                <span className="csat__actions">
                  <Button size="sm" variant="secondary" disabled={rating} onClick={() => void rate('good')}>
                    <span aria-hidden="true">👍</span> Good
                  </Button>
                  <Button size="sm" variant="secondary" disabled={rating} onClick={() => void rate('bad')}>
                    <span aria-hidden="true">👎</span> Not good
                  </Button>
                </span>
              </>
            )}
          </div>
        )}

        <form className="composer" onSubmit={onSubmit}>
          <label htmlFor="composer" className="sr-only">
            Message
          </label>
          <textarea
            id="composer"
            ref={inputRef}
            className="composer__input"
            rows={1}
            maxLength={5000}
            value={text}
            placeholder={ticket.status === 'resolved' ? 'Write a message to reopen this request…' : 'Write a message…'}
            onChange={(e) => {
              setText(e.target.value);
              if (e.target.value.trim()) sendTyping(id);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
            }}
            onKeyDown={onKey}
          />
          <Button type="submit" icon="send" aria-label="Send message" disabled={!text.trim()} />
        </form>
        <p className="composer__hint text-xs muted hide-sm">Enter to send · Shift + Enter for a new line</p>
      </section>

      <aside className="card chatinfo hide-md" aria-label="Request details">
        <h3 className="h3">Request details</h3>
        <dl className="chatinfo__rows">
          <div>
            <dt>Status</dt>
            <dd>
              <StatusBadge status={ticket.status} />
            </dd>
          </div>
          <div>
            <dt>Reference</dt>
            <dd className="code">{ticket.ref}</dd>
          </div>
          <div>
            <dt>Topic</dt>
            <dd>{catLabel(ticket.category)}</dd>
          </div>
          <div>
            <dt>Opened</dt>
            <dd>{shortDateTime(ticket.createdAt)}</dd>
          </div>
        </dl>
        <p className="text-xs muted">We email you when we reply and you’re not on this page.</p>
        <Link to="/help" className="text-sm" style={{ fontWeight: 700 }}>
          Browse the help centre
        </Link>
      </aside>
    </div>
  );
}

function LivePill({ status }: { status: RealtimeStatus }) {
  const live = status === 'live';
  return (
    <span className={cx('livepill', live ? 'is-live' : 'is-off')} role="status" title={live ? 'New messages appear instantly' : 'Checking for new messages every few seconds'}>
      <span className="livepill__dot" aria-hidden="true" />
      {live ? 'Live' : 'Reconnecting…'}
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
        {!mine && <span className="bubble__name text-xs">{m.authorName} · Starticks support</span>}
        <div className={cx('bubble', m.pending && 'is-pending', m.failed && 'is-failed')}>
          <span className="sr-only">{mine ? 'You' : m.authorName}: </span>
          {m.body}
        </div>
        <span className="bubble__meta text-xs">
          {m.failed ? (
            <>
              <span className="bubble__err">Not sent.</span>{' '}
              <button className="linkbtn" onClick={onRetry}>
                Retry
              </button>
            </>
          ) : m.pending ? (
            'Sending…'
          ) : (
            time(m.createdAt)
          )}
        </span>
      </div>
    </div>
  );
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

function groupByDay(ms: ChatMessage[]): [string, ChatMessage[]][] {
  const out: [string, ChatMessage[]][] = [];
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86_400_000).toDateString();
  for (const m of ms) {
    const d = new Date(m.createdAt);
    const key = d.toDateString() === today ? 'Today' : d.toDateString() === yesterday ? 'Yesterday' : d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
    const last = out[out.length - 1];
    if (last && last[0] === key) last[1].push(m);
    else out.push([key, [m]]);
  }
  return out;
}

