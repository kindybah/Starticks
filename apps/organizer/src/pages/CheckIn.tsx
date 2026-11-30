import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Button, EmptyState, Icon, Modal, PageSpinner, Select, buttonClass, cx, useAsync, type IconName } from '@starticks/ui';
import { formatCardDate, type ScanRecord, type Ticket } from '@starticks/shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { isDoorStaff, useOrg } from '../org';
import { usePageHeader } from '../components/Shell';
import { FrameDecoder, codeFromQr, feedback, groupCode, nativeDetector, outcomeOf, primeAudio, reasonLabel, serialLabel, shortOrder, type Verdict } from '../scanner';
import { downloadCsv } from '../lib';
import '../checkin.css';

/** One scan on screen. Nothing else is scanned until the staff member continues. */
interface Result {
  id: number;
  verdict: Verdict;
  code: string;
  title: string;
  ticket?: Ticket;
  reason?: string;
  message?: string;
  source: 'camera' | 'manual';
}

interface History {
  scans: ScanRecord[];
  totals: { admitted: number; total: number; physicalAdmitted: number };
  at: number;
}

type Tab = 'scan' | 'history';
type Filter = 'all' | Verdict;

/** Valid scans move on by themselves after this long; duplicates and invalid ones wait for a tap. */
const AUTO_NEXT_MS = 2500;
/** After resuming, the ticket that was just scanned is ignored while it's still in frame. */
const SAME_CODE_MS = 3000;
const FPS = 10;
const REFRESH_MS = 10_000;
const SOUND_KEY = 'starticks.checkin.sound';
const AUTO_KEY = 'starticks.checkin.camera';

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private mode */
    }
  },
};

const clock = (iso: string | number) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const when = (iso: string) => {
  const d = new Date(iso);
  const today = d.toDateString() === new Date().toDateString();
  return today ? clock(iso) : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};
const ago = (iso: string) => {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86_400)} d ago`;
};

/** Turns the API's refusal into what the door needs to know. */
function classify(err: unknown, code: string, source: Result['source'], id: number): Result {
  const base = { id, code, source, verdict: 'invalid' as const };
  if (!(err instanceof ApiError)) return { ...base, title: 'Check-in failed', reason: 'error', message: 'Something went wrong. Try again.' };
  if (err.status === 409 && err.data?.ticket) return { ...base, verdict: 'duplicate', title: 'Already checked in', ticket: err.data.ticket as Ticket };
  if (err.status === 0) return { ...base, title: 'No connection', reason: 'offline', message: err.message };
  if (err.status === 400 && err.issues?.event === 'other_event') return { ...base, title: 'Wrong event', reason: 'other_event', message: `${err.message}. Don’t admit to this event.` };
  if (err.status === 403 && err.issues?.event === 'other_event') return { ...base, title: 'Not your event', reason: 'not_assigned', message: 'This ticket is for an event you’re not scanning. Don’t admit.' };
  if (err.status === 404) {
    const reason = err.issues?.code ?? 'not_found';
    return { ...base, title: reason === 'not_found' ? 'Ticket not found' : 'Invalid ticket', reason, message: err.message };
  }
  return { ...base, title: 'Can’t check in', reason: 'error', message: err.message };
}

export function CheckIn() {
  usePageHeader({ title: 'Check-in', hideCreate: true });
  const { user } = useAuth();
  const { current } = useOrg();
  const door = isDoorStaff(current);
  const [params, setParams] = useSearchParams();
  const events = useAsync(() => api.organizer.events(), []);
  const live = useMemo(
    () => (events.data ?? []).filter((e) => e.status === 'published' && Date.parse(e.endsAt) >= Date.now() - 86_400_000).sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    [events.data],
  );
  const eventId = params.get('event') && live.some((e) => e.id === params.get('event')) ? params.get('event')! : (live[0]?.id ?? '');
  const event = live.find((e) => e.id === eventId);

  const [tab, setTab] = useState<Tab>('scan');
  const [history, setHistory] = useState<History | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [sound, setSound] = useState(() => store.get(SOUND_KEY) !== 'off');
  const [announce, setAnnounce] = useState('');
  const [camLive, setCamLive] = useState(false);
  const busyRef = useRef(false);
  const shownRef = useRef(false);
  shownRef.current = !!result;
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const seq = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const eventRef = useRef(eventId);
  eventRef.current = eventId;

  /** Scan history and the admitted counter, for every door scanning this event. */
  const loadHistory = useCallback(async () => {
    const id = eventRef.current;
    if (!id) return;
    try {
      const h = await api.organizer.scanHistory(id, 200);
      if (eventRef.current !== id) return;
      setHistory({ scans: h.scans, totals: h.totals, at: Date.now() });
      setHistoryError(false);
    } catch {
      setHistoryError(true); // keep the last numbers
    }
  }, []);
  useEffect(() => {
    setHistory(null);
    void loadHistory();
    const t = window.setInterval(() => document.visibilityState === 'visible' && void loadHistory(), REFRESH_MS);
    const onVis = () => document.visibilityState === 'visible' && void loadHistory();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [eventId, loadHistory]);

  /** Checks one code. Returns false when it was ignored (a result is on screen or a check is in flight). */
  const submit = useCallback(
    async (raw: string, source: Result['source']): Promise<boolean> => {
      const c = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!c || busyRef.current || shownRef.current) return false;
      busyRef.current = true;
      setBusy(true);
      const id = ++seq.current;
      let r: Result;
      try {
        const res = await api.organizer.checkIn(c, eventRef.current || undefined);
        r = { id, verdict: 'valid', code: c, title: 'Valid ticket', ticket: res.ticket, source };
      } catch (err) {
        r = classify(err, c, source, id);
      }
      feedback(outcomeOf(r.verdict), soundRef.current);
      shownRef.current = true;
      setResult(r);
      const who = r.ticket ? `${r.ticket.holderName}, ${r.ticket.tierName}.` : '';
      setAnnounce(r.verdict === 'valid' ? `Valid. Admit. ${who}` : r.verdict === 'duplicate' ? `Already checked in. ${who}` : `${r.title}. ${r.message ?? ''}`);
      busyRef.current = false;
      setBusy(false);
      void loadHistory();
      return true;
    },
    [loadHistory],
  );

  const next = useCallback(() => {
    const r = result;
    shownRef.current = false;
    setResult(null);
    setAnnounce('Ready to scan');
    if (r?.source === 'manual' || !camLive) window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 0);
  }, [result, camLive]);

  const toggleSound = () => {
    const on = !sound;
    setSound(on);
    store.set(SOUND_KEY, on ? 'on' : 'off');
    if (on) primeAudio();
  };

  const onManual = (e: FormEvent) => {
    e.preventDefault();
    primeAudio();
    const value = code;
    void submit(value, 'manual').then((took) => took && setCode(''));
  };

  if (events.loading && !events.data) return <PageSpinner />;
  if (events.error) return <Alert tone="error">Couldn’t load events. {events.error.message}</Alert>;
  if (!live.length)
    return (
      <div className="card">
        <EmptyState
          icon="qr"
          title={door ? 'No events to scan right now' : 'No live events to check in'}
          body={door ? 'When an event you’re scanning is live, it shows up here. Ask the organizer if you expected one.' : 'Publish an event to start checking in attendees at the door.'}
          action={door ? undefined : <Link className={buttonClass('primary')} to="/events">Go to events</Link>}
        />
      </div>
    );

  const totals = history?.totals;
  const pct = totals?.total ? Math.round((totals.admitted / totals.total) * 100) : 0;
  const paused = busy || !!result;

  return (
    <div className={cx('chk', door && 'chk--door')} data-tab={tab}>
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {announce}
      </div>

      <header className="chk-top">
        <label className="chk-event">
          <span className="chk-eyebrow">Event</span>
          <Select
            value={eventId}
            onChange={(e) => {
              setParams({ event: e.target.value }, { replace: true });
              shownRef.current = false;
              setResult(null);
            }}
            aria-label="Event to check in"
          >
            {live.map((e) => (
              <option key={e.id} value={e.id}>
                {e.title} — {formatCardDate(e.startsAt, e.timezone)}
              </option>
            ))}
          </Select>
        </label>
        <div className="chk-counter" aria-label={totals ? `Admitted ${totals.admitted} of ${totals.total}. ${totals.physicalAdmitted} physical.` : 'Loading check-in count'} role="group">
          <div className="chk-counter__nums">
            <span className="chk-eyebrow">Admitted</span>
            <span className="chk-counter__big" data-testid="admitted">
              {totals ? totals.admitted : '–'}
              <span className="chk-counter__of"> / {totals ? totals.total : '–'}</span>
            </span>
          </div>
          <div className="chk-counter__side">
            <span className="chk-counter__pct">{pct}%</span>
            <span className="chk-tag chk-tag--physical">
              <Icon name="ticket" size={13} /> {totals ? totals.physicalAdmitted : 0} physical
            </span>
          </div>
          <div className="chk-meter" role="progressbar" aria-label="Admitted" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <span style={{ width: `${pct}%` }} />
          </div>
        </div>
      </header>

      <div className="chk-tabs" role="tablist" aria-label="Check-in views">
        <button type="button" role="tab" aria-selected={tab === 'scan'} className="chk-tabs__btn" onClick={() => setTab('scan')}>
          <Icon name="qr" size={16} /> Scan
        </button>
        <button type="button" role="tab" aria-selected={tab === 'history'} className="chk-tabs__btn" onClick={() => setTab('history')}>
          <Icon name="list" size={16} /> History
          {history && <span className="chk-tabs__count">{history.scans.length}</span>}
        </button>
      </div>

      <div className="chk-grid">
        <section className="chk-stage" aria-label="Scanner" data-pane="scan">
          <div className="chk-stage__head">
            <StatusPill busy={busy} result={result} camLive={camLive} />
            <span className="spacer" />
            <button type="button" className={cx('chk-iconbtn', sound && 'is-on')} aria-pressed={sound} onClick={toggleSound} title={sound ? 'Mute beeps' : 'Turn beeps on'}>
              <SoundIcon on={sound} />
              <span className="sr-only">Sound</span>
            </button>
          </div>

          <Camera onCode={(c) => submit(c, 'camera')} paused={paused} busy={busy} verdict={result?.verdict ?? null} eventTitle={event?.title ?? ''} onLive={setCamLive} />

          <form onSubmit={onManual} className="chk-manual">
            <label className="chk-eyebrow" htmlFor="code">
              Type a ticket ID
            </label>
            <div className="chk-manual__row">
              <input
                id="code"
                ref={inputRef}
                className="input chk-manual__input"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="e.g. 7KQ2MX9PLA"
                value={code}
                maxLength={40}
                disabled={paused}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                aria-describedby="code-hint"
              />
              <Button type="submit" size="lg" loading={busy && result === null} disabled={!code.trim() || paused}>
                Check in
              </Button>
            </div>
            <span className="chk-hint" id="code-hint">
              The ID is printed under the QR. USB and Bluetooth scanners work here too.
            </span>
          </form>

          {result && <ResultPanel key={result.id} result={result} onNext={next} you={user?.email} isOwner={current?.role === 'owner'} />}
        </section>

        <HistoryPanel history={history} error={historyError} eventId={eventId} eventTitle={event?.title ?? ''} you={user?.email} onRefresh={loadHistory} />
      </div>
    </div>
  );
}

function StatusPill({ busy, result, camLive }: { busy: boolean; result: Result | null; camLive: boolean }) {
  const [tone, label] = busy ? ['busy', 'Checking…'] : result ? ['paused', 'Paused · tap Scan next'] : ['ready', camLive ? 'Ready to scan' : 'Ready · type or start camera'];
  return (
    <span className={`chk-status chk-status--${tone}`} data-testid="scan-status">
      <i aria-hidden="true" />
      {label}
    </span>
  );
}

/* ================================================================ Result */

const VERDICT: Record<Verdict, { icon: IconName; eyebrow: string }> = {
  valid: { icon: 'check', eyebrow: 'Admit' },
  duplicate: { icon: 'clock', eyebrow: 'Don’t admit twice' },
  invalid: { icon: 'x', eyebrow: 'Don’t admit' },
};

function ResultPanel({ result, onNext, you, isOwner }: { result: Result; onNext: () => void; you?: string; isOwner?: boolean }) {
  const v = VERDICT[result.verdict];
  const t = result.ticket;
  const auto = result.verdict === 'valid';
  const [left, setLeft] = useState(AUTO_NEXT_MS);
  const ref = useRef<HTMLDivElement>(null);
  const nextRef = useRef(onNext);
  nextRef.current = onNext;

  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (auto) ref.current?.querySelector<HTMLButtonElement>('.chk-next')?.focus({ preventScroll: true });
    else ref.current?.focus({ preventScroll: true });
    if (!auto) return;
    const end = Date.now() + AUTO_NEXT_MS;
    const tick = window.setInterval(() => {
      const ms = end - Date.now();
      if (ms <= 0) {
        window.clearInterval(tick);
        nextRef.current();
      } else setLeft(ms);
    }, 100);
    return () => window.clearInterval(tick);
  }, [auto]);

  // No checkedInBy means the account owner scanned it.
  const by = (email?: string) => (email ? (you && email.toLowerCase() === you.toLowerCase() ? 'you' : email) : isOwner ? 'you' : 'the account owner');
  const title = result.verdict === 'valid' ? 'Valid ticket' : result.title;

  return (
    <div
      ref={ref}
      tabIndex={-1}
      className={cx('chk-result', `chk-result--${result.verdict}`)}
      data-testid="scan-result"
      data-kind={result.verdict}
      role="region"
      aria-label={`${title}. Ticket ${result.code}`}
    >
      <div className="chk-result__hero">
        <span className="chk-result__icon" aria-hidden="true">
          <Icon name={v.icon} size={40} />
        </span>
        <div className="chk-result__titles">
          <span className="chk-result__eyebrow">{v.eyebrow}</span>
          <strong className="chk-result__title">{title}</strong>
          {result.reason && result.verdict === 'invalid' && <span className="chk-reason">{reasonLabel(result.reason)}</span>}
        </div>
      </div>

      {result.verdict === 'invalid' && result.message && <p className="chk-result__msg">{result.message}</p>}
      {result.verdict === 'duplicate' && t?.checkedInAt && (
        <p className="chk-result__msg">
          First checked in <strong>{when(t.checkedInAt)}</strong> ({ago(t.checkedInAt)}) by <strong>{by(t.checkedInBy)}</strong>.
        </p>
      )}

      <div className="chk-result__id">
        <span className="chk-eyebrow">Ticket ID</span>
        <code className="chk-code" data-testid="scan-code">
          {groupCode(result.code)}
        </code>
      </div>

      {t && (
        <dl className="chk-facts">
          <div>
            <dt>Holder</dt>
            <dd>{t.holderName}</dd>
          </div>
          <div>
            <dt>Tier</dt>
            <dd>{t.tierName}</dd>
          </div>
          <div>
            <dt>Order</dt>
            <dd title={t.orderId}>{shortOrder(t.orderId)}</dd>
          </div>
          <div>
            <dt>Type</dt>
            <dd>
              <KindTag physical={t.physical} serial={t.serial} />
            </dd>
          </div>
        </dl>
      )}

      <div className="chk-result__foot">
        <button type="button" className="chk-next" onClick={onNext}>
          {auto && <Ring ms={left} total={AUTO_NEXT_MS} />}
          <span>{auto ? `Scan next · ${Math.ceil(left / 1000)}s` : 'Scan next'}</span>
          <Icon name="arrowRight" size={18} />
        </button>
      </div>
    </div>
  );
}

function Ring({ ms, total }: { ms: number; total: number }) {
  const r = 10;
  const c = 2 * Math.PI * r;
  return (
    <svg className="chk-ring" width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
      <circle cx="13" cy="13" r={r} className="chk-ring__track" />
      <circle cx="13" cy="13" r={r} className="chk-ring__bar" strokeDasharray={c} strokeDashoffset={c * (1 - ms / total)} transform="rotate(-90 13 13)" />
    </svg>
  );
}

function KindTag({ physical, serial }: { physical?: boolean; serial?: number }) {
  return physical ? (
    <span className="chk-tag chk-tag--physical">
      <Icon name="ticket" size={13} /> Physical ticket {serialLabel(serial)}
    </span>
  ) : (
    <span className="chk-tag chk-tag--online">
      <Icon name="phone" size={13} /> Online ticket
    </span>
  );
}

/* ================================================================ History */

const RESULT_CHIP: Record<ScanRecord['result'], { label: string; verdict: Verdict }> = {
  valid: { label: 'Valid', verdict: 'valid' },
  duplicate: { label: 'Duplicate', verdict: 'duplicate' },
  invalid: { label: 'Invalid', verdict: 'invalid' },
  wrong_event: { label: 'Wrong event', verdict: 'invalid' },
};
const verdictOf = (s: ScanRecord) => RESULT_CHIP[s.result]?.verdict ?? 'invalid';

function HistoryPanel({ history, error, eventId, eventTitle, you, onRefresh }: { history: History | null; error: boolean; eventId: string; eventTitle: string; you?: string; onRefresh: () => Promise<void> }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<ScanRecord | null>(null);
  const [exporting, setExporting] = useState(false);
  const [, rerender] = useState(0);
  // "Updated 4s ago" stays honest between refreshes.
  useEffect(() => {
    const t = window.setInterval(() => rerender((n) => n + 1), 5000);
    return () => window.clearInterval(t);
  }, []);

  const scans = history?.scans ?? [];
  const counts = useMemo(() => {
    const c = { all: scans.length, valid: 0, duplicate: 0, invalid: 0 };
    for (const s of scans) c[verdictOf(s)]++;
    return c;
  }, [scans]);
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    const nc = n.replace(/[^a-z0-9]/g, '');
    return scans.filter(
      (s) =>
        (filter === 'all' || verdictOf(s) === filter) &&
        (!n || (nc && s.code.toLowerCase().includes(nc)) || (s.holderName ?? '').toLowerCase().includes(n) || (s.orderId ?? '').toLowerCase().includes(nc) || s.scannedBy.toLowerCase().includes(n)),
    );
  }, [scans, filter, q]);

  const who = (email: string) => (you && email.toLowerCase() === you.toLowerCase() ? 'You' : email);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const h = await api.organizer.scanHistory(eventId, 500);
      downloadCsv(`scan-history-${eventTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || eventId}.csv`, [
        ['Scanned at', 'Result', 'Reason', 'Message', 'Ticket ID', 'Holder', 'Tier', 'Order', 'Type', 'Serial', 'First checked in', 'Scanned by'],
        ...h.scans.map((s) => [
          s.scannedAt,
          RESULT_CHIP[s.result]?.label ?? s.result,
          reasonLabel(s.reason),
          s.message ?? '',
          s.code,
          s.holderName ?? '',
          s.tierName ?? '',
          s.orderId ?? '',
          s.holderName ? (s.physical ? 'Physical' : 'Online') : '',
          s.serial ?? '',
          s.firstCheckedInAt ?? '',
          s.scannedBy,
        ]),
      ]);
    } catch {
      /* the button stays; try again */
    } finally {
      setExporting(false);
    }
  };

  const filters: { v: Filter; label: string }[] = [
    { v: 'all', label: 'All' },
    { v: 'valid', label: 'Valid' },
    { v: 'duplicate', label: 'Duplicate' },
    { v: 'invalid', label: 'Invalid' },
  ];

  return (
    <section className="chk-history" aria-labelledby="hist-title" data-pane="history">
      <div className="chk-history__head">
        <div>
          <h2 className="chk-history__title" id="hist-title">
            Scan history
          </h2>
          <span className="chk-live">
            <i aria-hidden="true" className={cx(error && 'is-off')} />
            {error ? 'Offline · retrying' : history ? `Live · updated ${ago(new Date(history.at).toISOString())}` : 'Loading…'}
          </span>
        </div>
        <span className="spacer" />
        <button type="button" className="chk-iconbtn" onClick={() => void onRefresh()} title="Refresh">
          <RefreshIcon />
          <span className="sr-only">Refresh</span>
        </button>
        <Button variant="secondary" size="sm" icon="download" onClick={exportCsv} loading={exporting} disabled={!scans.length}>
          Export CSV
        </Button>
      </div>

      <div className="chk-seg" role="group" aria-label="Filter scans">
        {filters.map((f) => (
          <button key={f.v} type="button" aria-pressed={filter === f.v} className={cx('chk-seg__btn', f.v !== 'all' && `chk-seg__btn--${f.v}`)} onClick={() => setFilter(f.v)}>
            {f.label} <span>{counts[f.v]}</span>
          </button>
        ))}
      </div>

      <label className="chk-search">
        <Icon name="search" size={18} />
        <input className="input" type="search" placeholder="Search ticket ID, name or order" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search scans" />
      </label>

      {!history ? (
        <div className="chk-history__empty">{error ? 'Couldn’t load scan history. Retrying…' : 'Loading scans…'}</div>
      ) : shown.length === 0 ? (
        <div className="chk-history__empty">
          <Icon name="qr" size={26} />
          <span>{scans.length ? 'No scans match.' : 'No scans yet. Every attempt at the door, valid or not, shows up here for all staff.'}</span>
        </div>
      ) : (
        <ul className="chk-log" data-testid="scan-history">
          {shown.map((s) => {
            const chip = RESULT_CHIP[s.result] ?? RESULT_CHIP.invalid;
            return (
              <li key={s.id}>
                <button type="button" className={cx('chk-log__row', `chk-log__row--${chip.verdict}`)} onClick={() => setOpen(s)}>
                  <span className="chk-log__time">{clock(s.scannedAt)}</span>
                  <span className="chk-log__main">
                    <span className="chk-log__line">
                      <span className={`chk-chip chk-chip--${chip.verdict}`}>{chip.label}</span>
                      <code className="chk-log__code">{groupCode(s.code)}</code>
                      {s.physical && (
                        <span className="chk-tag chk-tag--physical chk-tag--sm">
                          <Icon name="ticket" size={12} /> {s.serial ? serialLabel(s.serial) : 'Physical'}
                        </span>
                      )}
                    </span>
                    <span className="chk-log__who">
                      {s.holderName ? (
                        <>
                          <strong>{s.holderName}</strong>
                          {s.tierName && <> · {s.tierName}</>}
                        </>
                      ) : (
                        <span className="chk-log__reason">{reasonLabel(s.reason) || 'Unknown ticket'}</span>
                      )}
                      {s.holderName && chip.verdict === 'invalid' && s.reason && <span className="chk-log__reason"> · {reasonLabel(s.reason)}</span>}
                    </span>
                    <span className="chk-log__by">by {who(s.scannedBy)}</span>
                  </span>
                  <Icon name="chevronRight" size={16} className="chk-log__chev" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={!!open} onClose={() => setOpen(null)} title="Scan details" width={460}>
        {open && <ScanDetails s={open} who={who} />}
      </Modal>
    </section>
  );
}

function ScanDetails({ s, who }: { s: ScanRecord; who: (e: string) => string }) {
  const chip = RESULT_CHIP[s.result] ?? RESULT_CHIP.invalid;
  const rows: [string, React.ReactNode][] = [
    ['Result', <span className={`chk-chip chk-chip--${chip.verdict}`}>{chip.label}</span>],
    ...(s.reason ? ([['Reason', reasonLabel(s.reason)]] as [string, string][]) : []),
    ...(s.message && s.result !== 'valid' ? ([['Message', s.message]] as [string, string][]) : []),
    ['Ticket ID', <code className="chk-code chk-code--sm">{groupCode(s.code)}</code>],
    ...(s.holderName ? ([['Holder', s.holderName]] as [string, string][]) : []),
    ...(s.tierName ? ([['Tier', s.tierName]] as [string, string][]) : []),
    ...(s.orderId ? ([['Order', <span title={s.orderId}>{shortOrder(s.orderId)} <span className="chk-muted">({s.orderId})</span></span>]] as [string, React.ReactNode][]) : []),
    ...(s.holderName ? ([['Type', <KindTag physical={s.physical} serial={s.serial} />]] as [string, React.ReactNode][]) : []),
    ...(s.firstCheckedInAt ? ([['First checked in', `${new Date(s.firstCheckedInAt).toLocaleString('en-US')} (${ago(s.firstCheckedInAt)})`]] as [string, string][]) : []),
    ['Scanned at', new Date(s.scannedAt).toLocaleString('en-US')],
    ['Scanned by', who(s.scannedBy)],
  ];
  return (
    <dl className={cx('chk-details', `chk-details--${chip.verdict}`)}>
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ================================================================ Camera */

type CamState = 'idle' | 'starting' | 'live' | 'denied' | 'nocamera' | 'busy' | 'insecure' | 'error';

function Camera({
  onCode,
  paused,
  busy,
  verdict,
  eventTitle,
  onLive,
}: {
  onCode: (c: string) => Promise<boolean>;
  paused: boolean;
  busy: boolean;
  verdict: Verdict | null;
  eventTitle: string;
  onLive: (live: boolean) => void;
}) {
  const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  const secure = typeof window !== 'undefined' && window.isSecureContext;
  const [state, setState] = useState<CamState>(!secure ? 'insecure' : 'idle');
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [torch, setTorch] = useState<{ supported: boolean; on: boolean }>({ supported: false, on: false });
  const [cams, setCams] = useState(0);
  const [engine, setEngine] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  /** True from the moment a code is handed over until the staff member continues. */
  const hold = useRef(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const last = useRef({ code: '', at: 0 });
  const cb = useRef(onCode);
  cb.current = onCode;
  const want = state === 'starting' || state === 'live';

  useEffect(() => onLive(state === 'live'), [state, onLive]);

  // Auto-start for people who used the camera here before (door staff open the app and scan).
  useEffect(() => {
    if (secure && supported && store.get(AUTO_KEY) === 'on') setState('starting');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resumed: start the "same ticket still in frame" window now, so it isn't scanned again.
  useEffect(() => {
    if (paused) return;
    hold.current = false;
    if (last.current.code) last.current.at = Date.now();
  }, [paused]);

  useEffect(() => {
    if (!want) return;
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    let stopped = false;
    let wake: { release: () => Promise<void> } | undefined;

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch (e) {
        if (stopped) return;
        const name = (e as DOMException)?.name;
        store.set(AUTO_KEY, 'off');
        setState(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'nocamera' : name === 'NotReadableError' ? 'busy' : 'error');
        return;
      }
      if (stopped) return stream.getTracks().forEach((t) => t.stop());
      const v = video.current!;
      v.srcObject = stream;
      try {
        await v.play();
      } catch {
        /* autoplay policies: muted + playsInline normally allow it */
      }
      const t = stream.getVideoTracks()[0] ?? null;
      track.current = t;
      const caps = (t?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean };
      setTorch({ supported: !!caps.torch, on: false });
      navigator.mediaDevices
        .enumerateDevices()
        .then((d) => !stopped && setCams(d.filter((x) => x.kind === 'videoinput').length))
        .catch(() => undefined);
      try {
        wake = await (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen');
      } catch {
        /* optional */
      }
      store.set(AUTO_KEY, 'on');
      setState('live');

      const decoder = new FrameDecoder(await nativeDetector());
      setEngine(decoder.engine);
      const tick = async () => {
        if (stopped) return;
        const started = performance.now();
        // One at a time: no decoding while a result is on screen or a check is in flight.
        if (!pausedRef.current && !hold.current && v.readyState >= 2) {
          try {
            const raw = await decoder.decode(v);
            const c = raw && !stopped ? codeFromQr(raw) : '';
            if (c && !pausedRef.current && !hold.current) {
              const now = Date.now();
              if (c === last.current.code && now - last.current.at < SAME_CODE_MS) {
                last.current.at = now; // still in frame: keep ignoring until it's been away for a few seconds
              } else {
                last.current = { code: c, at: now };
                hold.current = true;
                if (!(await cb.current(c))) hold.current = false;
              }
            }
          } catch {
            /* frame not ready */
          }
          setEngine(decoder.engine);
        }
        timer = window.setTimeout(tick, Math.max(0, 1000 / FPS - (performance.now() - started)));
      };
      void tick();
    })();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      track.current = null;
      void wake?.release().catch(() => undefined);
    };
  }, [want, facing]);

  const start = () => {
    primeAudio();
    setState('starting');
  };
  const stop = () => {
    store.set(AUTO_KEY, 'off');
    setState('idle');
  };
  const toggleTorch = async () => {
    const t = track.current;
    if (!t) return;
    try {
      await t.applyConstraints({ advanced: [{ torch: !torch.on } as MediaTrackConstraintSet] });
      setTorch((x) => ({ ...x, on: !x.on }));
    } catch {
      setTorch({ supported: false, on: false });
    }
  };

  const tone = verdict ?? (busy ? 'busy' : null);

  return (
    <div className={cx('chk-cam', state === 'live' && 'chk-cam--live', tone && `chk-cam--${tone}`)} aria-label="Camera scanner" role="group">
      <div className="chk-cam__view">
        <video ref={video} className={cx('chk-cam__video', facing === 'user' && 'chk-cam__video--mirror')} muted playsInline autoPlay aria-hidden="true" />
        {state === 'live' && (
          <>
            <div className="chk-finder" aria-hidden="true">
              <span className="chk-finder__c chk-finder__c--tl" />
              <span className="chk-finder__c chk-finder__c--tr" />
              <span className="chk-finder__c chk-finder__c--bl" />
              <span className="chk-finder__c chk-finder__c--br" />
              {!paused && <span className="chk-finder__laser" />}
            </div>
            <div className="chk-cam__hint" aria-hidden="true">
              {busy ? 'Checking…' : paused ? 'Paused' : `Point at a ticket QR · ${eventTitle}`}
            </div>
          </>
        )}
        {state !== 'live' && <CameraIdle state={state} onStart={start} />}
      </div>
      {(state === 'live' || state === 'starting') && (
        <div className="chk-cam__controls">
          <button type="button" className="chk-camctl" onClick={stop}>
            <Icon name="x" size={16} /> <span>Stop camera</span>
          </button>
          <span className="spacer" />
          {state === 'live' && torch.supported && (
            <button type="button" className={cx('chk-camctl', torch.on && 'is-on')} aria-pressed={torch.on} onClick={toggleTorch}>
              <TorchIcon /> <span>Torch</span>
            </button>
          )}
          {state === 'live' && cams > 1 && (
            <button type="button" className="chk-camctl" onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))} aria-label={facing === 'environment' ? 'Switch to front camera' : 'Switch to back camera'}>
              <FlipIcon /> <span>{facing === 'environment' ? 'Front' : 'Back'}</span>
            </button>
          )}
        </div>
      )}
      <span hidden data-testid="scan-engine">
        {engine}
      </span>
    </div>
  );
}

function CameraIdle({ state, onStart }: { state: CamState; onStart: () => void }) {
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent);
  if (state === 'starting')
    return (
      <div className="chk-cam__idle">
        <span className="spinner" />
        <p>Starting camera…</p>
        <p className="chk-cam__muted">If your browser asks, allow camera access.</p>
      </div>
    );
  if (state === 'insecure')
    return (
      <div className="chk-cam__idle">
        <span className="chk-cam__idleicon" aria-hidden="true">
          <Icon name="lock" size={26} />
        </span>
        <p>
          <strong>Camera scanning needs a secure connection</strong>
        </p>
        <p className="chk-cam__muted">Open the organizer app over https to use the camera. You can still type ticket IDs below.</p>
      </div>
    );
  if (state === 'denied')
    return (
      <div className="chk-cam__idle chk-cam__idle--left" role="alert">
        <span className="chk-cam__idleicon" aria-hidden="true">
          <Icon name="camera" size={26} />
        </span>
        <p>
          <strong>Camera access is blocked</strong>
        </p>
        <ol className="chk-cam__steps">
          {ios ? (
            <>
              <li>
                Open the <strong>Settings</strong> app, then <strong>Safari</strong> (or your browser) → <strong>Camera</strong>.
              </li>
              <li>
                Choose <strong>Allow</strong> (or Ask), then come back and reload this page.
              </li>
            </>
          ) : (
            <>
              <li>
                Tap the <strong>lock</strong> or <strong>camera</strong> icon in the address bar.
              </li>
              <li>
                Set Camera to <strong>Allow</strong>, then try again.
              </li>
            </>
          )}
          <li>Or type the ticket ID below.</li>
        </ol>
        <Button variant="accent" icon="camera" onClick={onStart}>
          Try again
        </Button>
      </div>
    );
  const msg: Partial<Record<CamState, [string, string]>> = {
    nocamera: ['No camera found', 'This device doesn’t have a camera we can use. Type ticket IDs instead, or plug in a scanner.'],
    busy: ['Camera is in use', 'Another app or tab is using the camera. Close it and try again.'],
    error: ['Camera didn’t start', 'Something went wrong starting the camera. Try again, or type ticket IDs.'],
  };
  const m = msg[state];
  return (
    <div className="chk-cam__idle">
      <div className="chk-finder chk-finder--idle" aria-hidden="true">
        <span className="chk-finder__c chk-finder__c--tl" />
        <span className="chk-finder__c chk-finder__c--tr" />
        <span className="chk-finder__c chk-finder__c--bl" />
        <span className="chk-finder__c chk-finder__c--br" />
      </div>
      <span className="chk-cam__idleicon chk-cam__idleicon--go" aria-hidden="true">
        <Icon name={m ? 'x' : 'qr'} size={28} />
      </span>
      <p>
        <strong>{m ? m[0] : 'Ready to scan'}</strong>
      </p>
      <p className="chk-cam__muted">{m ? m[1] : 'Start the camera and hold a ticket QR inside the frame. One ticket at a time.'}</p>
      <Button variant="accent" size="lg" icon="camera" onClick={onStart}>
        {m ? 'Try again' : 'Start camera'}
      </Button>
    </div>
  );
}

/* ================================================================ Icons (not in the shared set) */

function TorchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 2h10v4l-3 4v11a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V10L7 6z" />
      <path d="M12 13v2" />
    </svg>
  );
}
function FlipIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 7h-3l-2-3H9L7 7H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1z" />
      <path d="M9 13a3 3 0 0 1 5-2.2M15 13a3 3 0 0 1-5 2.2" />
      <path d="M14 9v2h-2M10 17v-2h2" />
    </svg>
  );
}
function SoundIcon({ on }: { on: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5 6 9H3v6h3l5 4z" />
      {on ? <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /> : <path d="m16 9 5 6M21 9l-5 6" />}
    </svg>
  );
}
function RefreshIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16m0 4v-4h-4" />
    </svg>
  );
}
