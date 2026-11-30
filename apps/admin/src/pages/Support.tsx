import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { fillReply, type AdminUser, type SavedReply, type SupportMessage, type SupportTicket } from '@starticks/shared';
import { SUPPORT_CATEGORIES } from '../i18n/shared';
import type { AdminSupportThread } from '@starticks/client';
import { Alert, Avatar, Badge, Button, EmptyState, Icon, Skeleton, Spinner, useAsync, useToast } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { SearchBox, VerificationBadge } from '../components/bits';
import { LivePill, useLive } from '../live';
import { ago, dateTime, money, shortDate } from '../lib';
import { t as tr, locale } from '../i18n';

type StatusTab = 'open' | 'pending' | 'resolved' | 'all';
type Priority = SupportTicket['priority'];
const PRIORITIES: Priority[] = ['urgent', 'high', 'normal', 'low'];
const PRIORITY_LABEL: Record<Priority, string> = { get urgent() { return tr('support.urgent'); }, get high() { return tr('support.high'); }, get normal() { return tr('support.normal'); }, get low() { return tr('support.low'); } };
const STATUS_LABEL: Record<SupportTicket['status'], string> = { get open() { return tr('support.open'); }, get pending() { return tr('support.waitingCustomer'); }, get resolved() { return tr('support.resolved'); } };
const APP_LABEL: Record<SupportTicket['app'], string> = { get web() { return tr('support.customerSite'); }, get organizer() { return tr('support.organizerApp'); }, get mobile() { return tr('support.mobileApp'); } };
const categoryLabel = (id: string) => SUPPORT_CATEGORIES.find((c) => c.id === id)?.label ?? id;

/** Unsent drafts per request, kept while the console is open. */
const drafts = new Map<string, { body: string; internal: boolean }>();

export function Support() {
  const { id } = useParams();
  const navigate = useNavigate();
  const live = useLive();
  const { user: me } = useAuth();
  const [tab, setTab] = useState<StatusTab>('open');
  const [q, setQ] = useState('');
  const [who, setWho] = useState<'all' | 'me' | 'unassigned'>('all');
  const [priority, setPriority] = useState<'any' | Priority>('any');
  const [details, setDetails] = useState(false);
  const admins = useAsync(() => api.admin.users().then((u) => u.filter((x) => x.role === 'admin' && !x.suspended)), []);
  const replies = useAsync(() => api.admin.savedReplies(), []);

  useEffect(() => setDetails(false), [id]);
  useEffect(() => {
    if (!details) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDetails(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [details]);

  const all = live.tickets ?? [];
  const counts = useMemo(() => {
    const c = { open: 0, pending: 0, resolved: 0, all: all.length };
    for (const t of all) c[t.status]++;
    return c;
  }, [all]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return all
      // The open request stays in the list after a status change, so it doesn't vanish mid-conversation.
      .filter((t) => tab === 'all' || t.status === tab || t.id === id)
      .filter((t) => who === 'all' || (who === 'me' ? t.assigneeId === me!.id : !t.assigneeId))
      .filter((t) => priority === 'any' || t.priority === priority)
      .filter((t) => !term || [t.ref, t.userName, t.userEmail, t.subject].join(' ').toLowerCase().includes(term));
  }, [all, tab, who, priority, q, me, id]);

  // j / k to move through the list (Linear-style), when not typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(el.tagName) || el.isContentEditable) return;
      if (e.key !== 'j' && e.key !== 'k') return;
      if (!rows.length) return;
      const i = rows.findIndex((t) => t.id === id);
      const next = e.key === 'j' ? rows[Math.min(rows.length - 1, i + 1)] : rows[Math.max(0, i < 0 ? 0 : i - 1)];
      if (next && next.id !== id) {
        e.preventDefault();
        navigate(`/support/${next.id}`);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [rows, id, navigate]);

  const hasFilters = who !== 'all' || priority !== 'any' || !!q;

  return (
    <div className={`inbox ${id ? 'has-ticket' : ''} ${details ? 'show-details' : ''}`}>
      <section className="inbox__list" aria-label={tr('support.supportRequests')}>
        <div className="inbox__listhead">
          <div className="row" style={{ gap: 8 }}>
            <h2 className="inbox__title">{tr('support.inbox')}</h2>
            <LivePill />
            <span className="spacer" />
            <Link to="/help-center/replies" className="btn btn--ghost btn--sm btn--icon" aria-label={tr('support.manageSavedReplies')} title={tr('support.manageSavedReplies')}>
              <Icon name="settings" size={16} />
            </Link>
          </div>
          <div className="segtabs" role="tablist" aria-label={tr('support.filterStatus')}>
            {(['open', 'pending', 'resolved', 'all'] as const).map((s) => (
              <button key={s} role="tab" aria-selected={tab === s} className="segtabs__tab" onClick={() => setTab(s)}>
                {s === 'open' ? tr('support.open') : s === 'pending' ? tr('common.pending') : s === 'resolved' ? tr('support.resolved') : tr('common.all')}
                <span className="segtabs__count">{counts[s]}</span>
              </button>
            ))}
          </div>
          <SearchBox label={tr('support.searchRequests')} placeholder={tr('support.searchRefNameEmail')} value={q} onChange={setQ} />
          <div className="inbox__filters">
            <label className="sr-only" htmlFor="f-who">
              {tr('support.filterAssignee')}
            </label>
            <select id="f-who" className="input input--sm" value={who} onChange={(e) => setWho(e.target.value as typeof who)}>
              <option value="all">{tr('support.everyone')}</option>
              <option value="me">{tr('support.assignedMe')}</option>
              <option value="unassigned">{tr('support.unassigned')}</option>
            </select>
            <label className="sr-only" htmlFor="f-priority">
              {tr('support.filterPriority')}
            </label>
            <select id="f-priority" className="input input--sm" value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)}>
              <option value="any">{tr('support.anyPriority')}</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="inbox__rows">
          {!live.tickets && !live.ticketsError && (
            <div className="stack" style={{ padding: 16 }}>
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} h={64} r={10} />
              ))}
            </div>
          )}
          {live.ticketsError && !live.tickets && (
            <EmptyState icon="x" title={tr('support.couldntLoadRequests')} body={errorMessage(live.ticketsError)} action={<Button onClick={() => void live.reloadTickets()}>{tr('common.tryAgain')}</Button>} />
          )}
          {live.tickets && rows.length === 0 && (
            <div className="inbox__none">
              <Icon name={hasFilters ? 'search' : 'check'} size={22} />
              <strong>{hasFilters ? tr('support.noRequestsMatch') : tab === 'open' ? tr('support.inboxZero') : tr('support.nothingHere')}</strong>
              <span className="muted text-sm">{hasFilters ? tr('support.tryClearingFilters') : tab === 'open' ? tr('support.newRequestsAppearHere') : tr('support.requestsStatusShowUp')}</span>
            </div>
          )}
          <ul className="trows">
            {rows.map((t) => (
              <TicketRow key={t.id} t={t} active={t.id === id} typing={!!live.typing[t.id]} />
            ))}
          </ul>
        </div>
      </section>

      {id ? (
        <Conversation
          key={id}
          id={id}
          admins={admins.data ?? []}
          replies={replies.data ?? null}
          onShowDetails={() => setDetails(true)}
          onHideDetails={() => setDetails(false)}
          detailsOpen={details}
        />
      ) : (
        <section className="inbox__thread inbox__thread--empty" aria-label={tr('support.conversation')}>
          <div className="inbox__placeholder">
            <span className="inbox__placeholder-icon">
              <Icon name="message" size={26} />
            </span>
            <strong>{tr('support.pickRequestStart')}</strong>
            <span className="muted text-sm">
              {tr('support.use')}{' '}<kbd>j</kbd> {' '}{tr('support.and')}{' '}<kbd>k</kbd> {' '}{tr('support.moveThroughList')}
            </span>
          </div>
        </section>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- List row */

function TicketRow({ t, active, typing }: { t: SupportTicket; active: boolean; typing: boolean }) {
  const unread = t.unreadByAgent > 0;
  return (
    <li>
      <Link to={`/support/${t.id}`} className={`trow ${active ? 'is-active' : ''} ${unread ? 'is-unread' : ''}`} aria-current={active ? 'page' : undefined}>
        <Avatar name={t.userName} size={34} />
        <div className="trow__main">
          <div className="trow__top">
            <span className="trow__name">{t.userName}</span>
            {t.isOrganizer && <span className="trow__tag">{tr('common.organizer')}</span>}
            <span className="spacer" />
            <time className="trow__time" dateTime={t.lastMessageAt} title={dateTime(t.lastMessageAt)}>
              {ago(t.lastMessageAt)}
            </time>
          </div>
          <div className="trow__subject">{t.subject}</div>
          <div className="trow__bottom">
            <span className={`trow__preview ${typing ? 'is-typing' : ''}`}>
              {typing ? tr('support.typing') : (
                <>
                  {t.lastMessageBy === 'agent' && <span className="trow__you">{tr('support.agent')}{' '}</span>}
                  {t.lastMessagePreview}
                </>
              )}
            </span>
            {t.status === 'resolved' && t.satisfaction && (
              <span className="trow__csat" title={t.satisfaction === 'good' ? tr('support.customerWasHappy') : tr('support.customerWasUnhappy')}>
                {t.satisfaction === 'good' ? '👍' : '👎'}
              </span>
            )}
            {t.priority !== 'normal' && <PriorityChip p={t.priority} />}
            {unread && (
              <span className="trow__dot" title={tr('support.unreadbyagentUnread', { unreadByAgent: t.unreadByAgent })}>
                <span className="sr-only">{tr('support.unreadbyagentUnread', { unreadByAgent: t.unreadByAgent })}</span>
              </span>
            )}
          </div>
        </div>
      </Link>
    </li>
  );
}

function PriorityChip({ p }: { p: Priority }) {
  return <span className={`prio prio--${p}`}>{PRIORITY_LABEL[p]}</span>;
}

/* ------------------------------------------------------------ Conversation */

function Conversation({
  id,
  admins,
  replies,
  onShowDetails,
  onHideDetails,
  detailsOpen,
}: {
  id: string;
  admins: AdminUser[];
  replies: SavedReply[] | null;
  onShowDetails: () => void;
  onHideDetails: () => void;
  detailsOpen: boolean;
}) {
  const live = useLive();
  const { user: me } = useAuth();
  const toast = useToast();
  const [thread, setThread] = useState<AdminSupportThread | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const { upsertTicket, subscribe, status } = live;

  const markRead = useCallback(
    (t: SupportTicket) => {
      if (!t.unreadByAgent || document.visibilityState !== 'visible') return;
      upsertTicket({ ...t, unreadByAgent: 0 });
      // Re-apply once saved, in case a poll landed in between with the old count.
      api.admin
        .markSupportRead(t.id)
        .then(() => upsertTicket({ ...t, unreadByAgent: 0 }))
        .catch(() => {});
    },
    [upsertTicket],
  );

  const load = useCallback(async () => {
    try {
      const th = await api.admin.supportTicket(id);
      setThread(th);
      setError(null);
      markRead(th.ticket);
    } catch (e) {
      setError(e as Error);
    }
  }, [id, markRead]);

  useEffect(() => {
    void load();
  }, [load]);

  // Live updates for this request.
  useEffect(
    () =>
      subscribe((e) => {
        if ((e.type === 'support.message' || e.type === 'support.ticket') && e.ticket.id === id) {
          setThread((th) => {
            if (!th) return th;
            const messages = e.type === 'support.message' && !th.messages.some((m) => m.id === e.message.id) ? [...th.messages, e.message] : th.messages;
            return { ...th, ticket: e.ticket, messages };
          });
          if (e.type === 'support.message' && e.message.role === 'user') markRead(e.ticket);
        }
      }),
    [subscribe, id, markRead],
  );

  // Poll the thread while the socket is down.
  const isLive = status === 'live';
  useEffect(() => {
    if (isLive) {
      void load(); // catch up on anything missed while disconnected
      return;
    }
    const t = window.setInterval(() => document.visibilityState === 'visible' && void load(), 15_000);
    return () => window.clearInterval(t);
  }, [isLive, load]);

  // Mark read when the tab comes back into view.
  useEffect(() => {
    const onVis = () => thread && markRead(thread.ticket);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [thread, markRead]);

  const typing = live.typing[id];
  const count = thread?.messages.length ?? 0;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [count, !!typing, !!thread]);

  const apply = (t: SupportTicket) => {
    setThread((th) => (th ? { ...th, ticket: t } : th));
    upsertTicket(t);
  };

  const patch = async (p: Parameters<typeof api.admin.updateSupportTicket>[1], msg: string) => {
    try {
      const t = await api.admin.updateSupportTicket(id, p);
      apply(t);
      if (p.status) void load(); // picks up the system message even without the socket
      toast(msg);
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  const send = async (body: string, internal: boolean) => {
    const r = await api.admin.replySupport(id, body, internal);
    stick.current = true;
    setThread((th) => (th ? { ...th, ticket: r.ticket, messages: th.messages.some((m) => m.id === r.message.id) ? th.messages : [...th.messages, r.message] } : th));
    upsertTicket(r.ticket);
  };

  if (error && !thread)
    return (
      <section className="inbox__thread" aria-label={tr('support.conversation')}>
        <div className="thread__head">
          <Link to="/support" className="btn btn--ghost btn--icon btn--sm thread__back" aria-label={tr('support.backInbox')}>
            <Icon name="arrowLeft" size={18} />
          </Link>
        </div>
        <EmptyState icon="x" title={tr('support.couldntOpenRequest')} body={errorMessage(error)} action={<Button onClick={() => void load()}>{tr('common.tryAgain')}</Button>} />
      </section>
    );

  if (!thread)
    return (
      <section className="inbox__thread" aria-label={tr('support.conversation')} aria-busy="true">
        <div className="inbox__loading">
          <Spinner label={tr('support.loadingConversation')} />
        </div>
      </section>
    );

  const t = thread.ticket;
  const onScroll = () => {
    const el = scroller.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  return (
    <>
      <section className="inbox__thread" aria-label={tr('support.conversationUsername', { userName: t.userName })}>
        <header className="thread__head">
          <Link to="/support" className="btn btn--ghost btn--icon btn--sm thread__back" aria-label={tr('support.backInbox')}>
            <Icon name="arrowLeft" size={18} />
          </Link>
          <div className="thread__title">
            <h2 title={t.subject}>{t.subject}</h2>
            <div className="thread__sub">
              <code className="code">{t.ref}</code>
              <StatusPill s={t.status} />
              <PriorityChip p={t.priority} />
              <span className="muted text-xs thread__assignee">{t.assigneeName ? tr('support.assignedTo', { name: t.assigneeId === me!.id ? tr('support.youLower') : t.assigneeName }) : tr('support.unassigned')}</span>
            </div>
          </div>
          <div className="thread__actions">
            {t.status !== 'resolved' ? (
              <Button size="sm" variant="secondary" icon="check" onClick={() => void patch({ status: 'resolved' }, `${t.ref} resolved`)}>
                {tr('support.resolve')}
              </Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => void patch({ status: 'open' }, `${t.ref} reopened`)}>
                {tr('support.reopen')}
              </Button>
            )}
            <Button size="sm" variant="ghost" className="thread__detailsbtn" icon="user" aria-label={tr('support.customerDetails')} aria-expanded={detailsOpen} onClick={onShowDetails} />
          </div>
        </header>

        <div className="thread__scroll" ref={scroller} onScroll={onScroll}>
          <Messages messages={thread.messages} me={me!.id} />
          {t.status === 'resolved' && (
            <div className="csat">
              {t.satisfaction ? (
                <>
                  <span aria-hidden="true">{t.satisfaction === 'good' ? '👍' : '👎'}</span>
                  {tr('support.splitRatedSupport', { split: t.userName.split(' ')[0] })}{' '}{t.satisfaction === 'good' ? 'good' : 'bad'}
                </>
              ) : (
                <span className="muted">{tr('support.resolvedWaitingCustomersRating')}</span>
              )}
            </div>
          )}
          <div className="typing" aria-live="polite">
            {typing && (
              <>
                <span className="typing__dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                {tr('support.splitTyping', { split: typing.name.split(' ')[0] })}</>
            )}
          </div>
        </div>

        <Composer
          key={t.id}
          ticket={t}
          customerName={thread.customer?.name ?? t.userName}
          agentName={me!.name}
          replies={replies}
          onTyping={() => live.sendTyping(t.id)}
          onSend={send}
        />
      </section>

      <Details thread={thread} admins={admins} onPatch={patch} onClose={onHideDetails} />
    </>
  );
}

function StatusPill({ s }: { s: SupportTicket['status'] }) {
  const tone = s === 'open' ? 'brand' : s === 'pending' ? 'warning' : 'success';
  return (
    <Badge tone={tone} dot>
      {s === 'pending' ? tr('common.pending') : STATUS_LABEL[s]}
    </Badge>
  );
}

/* ---------------------------------------------------------------- Messages */

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return tr('support.today');
  if (d.toDateString() === y.toDateString()) return tr('support.yesterday');
  return d.toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' });
}
const clock = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });

function Messages({ messages, me }: { messages: SupportMessage[]; me: string }) {
  const out: React.ReactNode[] = [];
  let lastDay = '';
  let prev: SupportMessage | undefined;
  for (const m of messages) {
    const day = new Date(m.createdAt).toDateString();
    if (day !== lastDay) {
      out.push(
        <div key={`d-${m.id}`} className="msgday" role="separator">
          <span>{dayLabel(m.createdAt)}</span>
        </div>,
      );
      lastDay = day;
      prev = undefined;
    }
    if (m.role === 'system') {
      out.push(
        <div key={m.id} className="msg-system">
          {m.body}
          <time className="msg-system__time" dateTime={m.createdAt}>
            {clock(m.createdAt)}
          </time>
        </div>,
      );
      prev = m;
      continue;
    }
    const kind = m.role === 'user' ? 'customer' : m.internal ? 'note' : 'agent';
    const grouped = prev && prev.role === m.role && prev.authorId === m.authorId && !!prev.internal === !!m.internal && Date.parse(m.createdAt) - Date.parse(prev.createdAt) < 5 * 60_000;
    out.push(
      <div key={m.id} className={`msg msg--${kind} ${grouped ? 'is-grouped' : ''}`}>
        {kind === 'customer' && <span className="msg__avatar">{!grouped && <Avatar name={m.authorName} size={30} />}</span>}
        <div className="msg__col">
          {!grouped && (
            <div className="msg__meta">
              <strong>{m.role === 'agent' && m.authorId === me ? tr('support.you') : m.authorName}</strong>
              <time dateTime={m.createdAt} title={dateTime(m.createdAt)}>
                {clock(m.createdAt)}
              </time>
            </div>
          )}
          <div className="msg__bubble">
            {kind === 'note' && (
              <div className="msg__notelabel">
                <Icon name="lock" size={12} /> {' '}{tr('support.internalNoteOnlyAgents')}
              </div>
            )}
            <div className="msg__body">{m.body}</div>
          </div>
        </div>
      </div>,
    );
    prev = m;
  }
  return <div className="msgs">{out}</div>;
}

/* ---------------------------------------------------------------- Composer */

function Composer({
  ticket,
  customerName,
  agentName,
  replies,
  onTyping,
  onSend,
}: {
  ticket: SupportTicket;
  customerName: string;
  agentName: string;
  replies: SavedReply[] | null;
  onTyping: () => void;
  onSend: (body: string, internal: boolean) => Promise<void>;
}) {
  const toast = useToast();
  const saved = drafts.get(ticket.id);
  const [body, setBody] = useState(saved?.body ?? '');
  const [internal, setInternal] = useState(saved?.internal ?? false);
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  useEffect(() => {
    if (body.trim()) drafts.set(ticket.id, { body, internal });
    else drafts.delete(ticket.id);
  }, [body, internal, ticket.id]);

  const submit = async () => {
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      await onSend(text, internal);
      setBody('');
      drafts.delete(ticket.id);
      if (internal) toast(tr('support.noteAdded'));
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
      area.current?.focus();
    }
  };

  const onKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void submit();
    }
  };

  const insert = (r: SavedReply) => {
    const text = fillReply(r.body, { name: customerName, ref: ticket.ref, agent: agentName });
    setBody((b) => (b.trim() ? `${b.trimEnd()}\n\n${text}` : text));
    setPicker(false);
    requestAnimationFrame(() => {
      const el = area.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  };

  return (
    <div className={`composer ${internal ? 'composer--note' : ''}`}>
      <div className="composer__bar">
        <div className="composer__modes" role="radiogroup" aria-label={tr('support.messageType')}>
          <button type="button" role="radio" aria-checked={!internal} className="composer__mode" onClick={() => setInternal(false)}>
            <Icon name="send" size={14} /> {' '}{tr('support.reply')}
          </button>
          <button type="button" role="radio" aria-checked={internal} className="composer__mode composer__mode--note" onClick={() => setInternal(true)}>
            <Icon name="lock" size={14} /> {' '}{tr('support.internalNote')}
          </button>
        </div>
        <span className="spacer" />
        <div className="composer__pickwrap">
          <button type="button" className="btn btn--ghost btn--sm" aria-haspopup="dialog" aria-expanded={picker} onClick={() => setPicker((p) => !p)}>
            <Icon name="list" size={16} /> {' '}{tr('common.savedReplies')}
          </button>
          {picker && <ReplyPicker replies={replies} customer={customerName} ticket={ticket} agent={agentName} onPick={insert} onClose={() => setPicker(false)} />}
        </div>
      </div>
      <label className="sr-only" htmlFor="composer-body">
        {internal ? tr('support.internalNote') : tr('support.replyCustomername', { customerName })}
      </label>
      <textarea
        id="composer-body"
        ref={area}
        className="composer__input"
        rows={3}
        maxLength={5000}
        value={body}
        placeholder={internal ? tr('support.addNoteOnlyAgents') : tr('support.replySplit', { split: customerName.split(' ')[0] })}
        onChange={(e) => {
          setBody(e.target.value);
          if (!internal && e.target.value) onTyping();
        }}
        onKeyDown={onKey}
      />
      <div className="composer__foot">
        <span className="muted text-xs">
          {internal ? (
            <>
              <Icon name="lock" size={12} /> {' '}{tr('support.onlyAgentsSeeNotes')}</>
          ) : ticket.status === 'resolved' ? (
            tr('support.sendingReplyMovesRequest')
          ) : (
            tr('support.sentAppEmailIf')
          )}
        </span>
        <span className="spacer" />
        <span className="muted text-xs composer__kbd">
          <kbd>{isMac ? '⌘' : 'Ctrl'}</kbd> <kbd>Enter</kbd>
        </span>
        <Button size="sm" variant={internal ? 'accent' : 'primary'} onClick={() => void submit()} loading={busy} disabled={!body.trim()} icon={internal ? 'lock' : 'send'}>
          {internal ? tr('support.addNote') : tr('support.send')}
        </Button>
      </div>
    </div>
  );
}

function ReplyPicker({
  replies,
  customer,
  ticket,
  agent,
  onPick,
  onClose,
}: {
  replies: SavedReply[] | null;
  customer: string;
  ticket: SupportTicket;
  agent: string;
  onPick: (r: SavedReply) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    const all = replies ?? [];
    const filtered = all.filter((r) => !term || `${r.title} ${r.body}`.toLowerCase().includes(term));
    // Replies for this request's category first.
    return filtered.sort((a, b) => Number(b.category === ticket.category) - Number(a.category === ticket.category));
  }, [replies, q, ticket.category]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.parentElement?.contains(e.target as Node) && onClose();
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [onClose]);
  useEffect(() => {
    ref.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(list.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter' && list[active]) {
      e.preventDefault();
      onPick(list[active]!);
    }
  };

  return (
    <div className="rpick" role="dialog" aria-label={tr('common.savedReplies')} ref={ref} onKeyDown={onKey}>
      <div className="rpick__search">
        <Icon name="search" size={16} />
        <input autoFocus aria-label={tr('support.searchSavedReplies')} placeholder={tr('support.searchSavedReplies')} value={q} onChange={(e) => setQ(e.target.value)} aria-controls="rpick-list" aria-activedescendant={list[active] ? `rpick-${list[active]!.id}` : undefined} />
      </div>
      <ul className="rpick__list" id="rpick-list" role="listbox" aria-label={tr('common.savedReplies')}>
        {!replies && (
          <li className="rpick__empty">
            <Spinner />
          </li>
        )}
        {replies && list.length === 0 && <li className="rpick__empty muted text-sm">{tr('support.noSavedRepliesMatch')}</li>}
        {list.map((r, i) => (
          <li
            key={r.id}
            id={`rpick-${r.id}`}
            data-i={i}
            role="option"
            aria-selected={i === active}
            className={`rpick__item ${i === active ? 'is-active' : ''}`}
            onMouseEnter={() => setActive(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(r)}
          >
            <div className="rpick__title">
              {r.title}
              {r.category === ticket.category && <span className="rpick__match">{tr('support.matchesCategory')}</span>}
            </div>
            <div className="rpick__preview">{fillReply(r.body, { name: customer, ref: ticket.ref, agent })}</div>
          </li>
        ))}
      </ul>
      <div className="rpick__foot">
        <span className="muted text-xs">{tr('support.chooseEnterInsert')}</span>
        <Link to="/help-center/replies" className="text-xs">
          {tr('support.manage')}
        </Link>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- Details */

function Details({
  thread,
  admins,
  onPatch,
  onClose,
}: {
  thread: AdminSupportThread;
  admins: AdminUser[];
  onPatch: (p: Parameters<typeof api.admin.updateSupportTicket>[1], msg: string) => Promise<void>;
  onClose: () => void;
}) {
  const { user: me } = useAuth();
  const t = thread.ticket;
  const c = thread.customer;
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, p: Parameters<typeof api.admin.updateSupportTicket>[1], msg: string) => {
    setBusy(key);
    await onPatch(p, msg);
    setBusy(null);
  };
  const assigneeOptions = useMemo(() => {
    const list = [...admins];
    if (t.assigneeId && !list.some((a) => a.id === t.assigneeId)) list.push({ id: t.assigneeId, name: t.assigneeName ?? 'Agent' } as AdminUser);
    return list;
  }, [admins, t.assigneeId, t.assigneeName]);

  return (
    <aside className="inbox__details" aria-label={tr('support.requestDetails')}>
      <div className="details__mhead">
        <button className="btn btn--ghost btn--icon btn--sm" aria-label={tr('support.backConversation')} onClick={onClose}>
          <Icon name="arrowLeft" size={18} />
        </button>
        <strong>{tr('common.details')}</strong>
      </div>

      <section className="dcard">
        <div className="dcust">
          <Avatar name={c?.name ?? t.userName} size={44} />
          <div style={{ minWidth: 0 }}>
            <div className="dcust__name">{c?.name ?? t.userName}</div>
            <a className="dcust__email" href={`mailto:${t.userEmail}`}>
              {t.userEmail}
            </a>
          </div>
        </div>
        <div className="dcust__tags">
          {c?.organizerName || t.isOrganizer ? (
            <>
              <Badge tone="brand">{tr('common.organizer')}</Badge>
              {c?.organizerVerification && c.organizerVerification !== 'unverified' ? (
                <Link to={`/verifications/${c.id}`} className="dcust__vlink" aria-label={tr('support.openVerification')}>
                  <VerificationBadge status={c.organizerVerification} />
                </Link>
              ) : (
                <VerificationBadge status={c?.organizerVerification} />
              )}
            </>
          ) : (
            <Badge>{tr('support.attendee')}</Badge>
          )}
          {c?.suspended && <Badge tone="danger">{tr('support.suspended')}</Badge>}
        </div>
        {c?.organizerName && <div className="text-sm muted">{c.organizerName}</div>}
        <dl className="dlist">
          <div>
            <dt>{tr('support.memberSince')}</dt>
            <dd>{c ? shortDate(c.createdAt) : '—'}</dd>
          </div>
          <div>
            <dt>{tr('support.openRequests')}</dt>
            <dd>{c?.openTickets ?? '—'}</dd>
          </div>
          {c?.phone && (
            <div>
              <dt>{tr('support.phone')}</dt>
              <dd>
                <a href={`tel:${c.phone}`}>{c.phone}</a>
              </dd>
            </div>
          )}
        </dl>
        {!c && <Alert tone="warning">{tr('support.customersAccountNoLonger')}</Alert>}
      </section>

      {c && (
        <section className="dcard">
          <h3 className="dcard__title">{tr('support.recentOrders')}</h3>
          {c.orders.length === 0 ? (
            <p className="muted text-sm">{tr('support.noOrders')}</p>
          ) : (
            <ul className="dorders">
              {c.orders.map((o) => (
                <li key={o.id}>
                  <Link to={`/orders?q=${encodeURIComponent(o.id)}`} className={`dorder ${o.id === t.orderId ? 'is-linked' : ''}`}>
                    <span className="dorder__title">{o.eventTitle}</span>
                    <span className="dorder__meta">
                      {money(o.total, o.currency)} · {o.status} · {shortDate(o.createdAt)}
                      {o.id === t.orderId && <strong> {' '}{tr('support.request')}</strong>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="dcard">
        <h3 className="dcard__title">{tr('support.request2')}</h3>
        <dl className="dlist">
          <div>
            <dt>{tr('support.reference')}</dt>
            <dd>
              <code className="code">{t.ref}</code>
            </dd>
          </div>
          <div>
            <dt>{tr('support.category')}</dt>
            <dd>{categoryLabel(t.category)}</dd>
          </div>
          <div>
            <dt>{tr('support.sent')}</dt>
            <dd>{APP_LABEL[t.app] ?? t.app}</dd>
          </div>
          <div>
            <dt>{tr('support.created')}</dt>
            <dd>{dateTime(t.createdAt)}</dd>
          </div>
          {t.orderId && !c?.orders.some((o) => o.id === t.orderId) && (
            <div>
              <dt>{tr('common.order')}</dt>
              <dd>
                <Link to={`/orders?q=${encodeURIComponent(t.orderId)}`}>
                  <code className="code">{t.orderId}</code>
                </Link>
              </dd>
            </div>
          )}
          {t.status === 'resolved' && (
            <div>
              <dt>{tr('support.satisfaction')}</dt>
              <dd>{t.satisfaction ? (t.satisfaction === 'good' ? tr('support.good') : tr('support.bad')) : <span className="muted">{tr('support.notRated')}</span>}</dd>
            </div>
          )}
        </dl>
      </section>

      <section className="dcard">
        <h3 className="dcard__title">{tr('support.manage')}</h3>
        <div className="dctl">
          <label htmlFor="d-status">{tr('common.status')}</label>
          <select id="d-status" className="input input--sm" value={t.status} disabled={busy === 'status'} onChange={(e) => void run('status', { status: e.target.value as SupportTicket['status'] }, tr('support.statusUpdated'))}>
            <option value="open">{tr('support.open')}</option>
            <option value="pending">{tr('support.pendingWaitingCustomer')}</option>
            <option value="resolved">{tr('support.resolved')}</option>
          </select>
        </div>
        <div className="dctl">
          <label htmlFor="d-priority">{tr('support.priority')}</label>
          <select id="d-priority" className="input input--sm" value={t.priority} disabled={busy === 'priority'} onChange={(e) => void run('priority', { priority: e.target.value as Priority }, tr('support.priorityUpdated'))}>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABEL[p]}
              </option>
            ))}
          </select>
        </div>
        <div className="dctl">
          <label htmlFor="d-assignee">{tr('support.assignee')}</label>
          <select
            id="d-assignee"
            className="input input--sm"
            value={t.assigneeId ?? ''}
            disabled={busy === 'assignee'}
            onChange={(e) => void run('assignee', { assigneeId: e.target.value || null }, e.target.value ? tr('support.assigned') : tr('support.unassigned'))}
          >
            <option value="">{tr('support.unassigned')}</option>
            {assigneeOptions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.id === me!.id ? tr('common.you') : ''}
              </option>
            ))}
          </select>
          {t.assigneeId !== me!.id && (
            <button type="button" className="linkbtn text-sm" disabled={busy === 'assignee'} onClick={() => void run('assignee', { assigneeId: me!.id }, tr('support.assigned'))}>
              {tr('support.assignMe')}
            </button>
          )}
        </div>
      </section>
    </aside>
  );
}
