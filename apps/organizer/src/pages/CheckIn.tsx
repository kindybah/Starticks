import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Button, EmptyState, Icon, PageSpinner, Select, buttonClass, cx, useAsync, type IconName } from '@starticks/ui';
import { formatCardDate, type Attendee, type Ticket } from '@starticks/shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { isDoorStaff, useOrg } from '../org';
import { usePageHeader } from '../components/Shell';
import { FrameDecoder, codeFromQr, feedback, nativeDetector, primeAudio, serialLabel, type Outcome } from '../scanner';
import { shortDateTime } from '../lib';

type Result =
  | { kind: 'ok'; ticket: Ticket; code: string }
  | { kind: 'dupe'; ticket: Ticket; code: string }
  | { kind: 'error'; code: string; title: string; message: string };

interface Scan {
  id: number;
  at: number;
  code: string;
  kind: Outcome;
  label: string;
  physical?: boolean;
}

const RESUME_MS = 1500;
const SAME_CODE_MS = 3000;
const FPS = 10;
const REFRESH_MS = 15_000;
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

function classify(err: unknown, code: string): Result {
  if (!(err instanceof ApiError)) return { kind: 'error', code, title: 'Check-in failed', message: 'Something went wrong. Try again.' };
  if (err.status === 0) return { kind: 'error', code, title: 'No connection', message: err.message };
  if (err.status === 403 && /not scanning/i.test(err.message)) return { kind: 'error', code, title: 'Not your event', message: 'This ticket is for an event you’re not scanning. Don’t admit.' };
  if (err.status === 400 && /for "/.test(err.message)) return { kind: 'error', code, title: 'Wrong event', message: `${err.message}. Don’t admit to this event.` };
  if (err.status === 404) return { kind: 'error', code, title: 'Ticket not found', message: 'No ticket with that code. Check it, or send them to the box office.' };
  return { kind: 'error', code, title: 'Can’t check in', message: err.message };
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

  const [attendees, setAttendees] = useState<Attendee[] | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [scans, setScans] = useState<Scan[]>([]);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [sound, setSound] = useState(() => store.get(SOUND_KEY) !== 'off');
  const [announce, setAnnounce] = useState('');
  const busyRef = useRef(false);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const seq = useRef(0);

  // Live counters for the selected event: attendees list, refreshed now and then (other doors scan too).
  const loadCounts = useCallback(async () => {
    if (!eventId) return;
    try {
      setAttendees(await api.organizer.attendees(eventId));
    } catch {
      /* keep the last numbers */
    }
  }, [eventId]);
  useEffect(() => {
    setAttendees(null);
    void loadCounts();
    const id = window.setInterval(() => document.visibilityState === 'visible' && void loadCounts(), REFRESH_MS);
    return () => window.clearInterval(id);
  }, [loadCounts]);

  const submit = useCallback(
    async (raw: string) => {
      const c = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!c || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      let r: Result;
      try {
        const res = await api.organizer.checkIn(c, eventId || undefined);
        r = { kind: 'ok', ticket: res.ticket, code: c };
        setAttendees((xs) => xs?.map((a) => (a.code === res.ticket.code ? { ...a, ...res.ticket } : a)) ?? xs);
      } catch (err) {
        if (err instanceof ApiError && err.status === 409 && err.data?.ticket) r = { kind: 'dupe', ticket: err.data.ticket as Ticket, code: c };
        else r = classify(err, c);
      }
      feedback(r.kind, soundRef.current);
      setResult(r);
      const label = r.kind === 'error' ? r.title : `${r.ticket.holderName} · ${r.ticket.tierName}`;
      setAnnounce(r.kind === 'ok' ? `Checked in. ${label}.` : r.kind === 'dupe' ? `Already checked in. ${label}.` : `${r.title}. ${r.message}`);
      setScans((s) => [{ id: ++seq.current, at: Date.now(), code: c, kind: r.kind, label, physical: r.kind !== 'error' ? !!r.ticket.physical : undefined }, ...s.slice(0, 29)]);
      busyRef.current = false;
      setBusy(false);
    },
    [eventId],
  );

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    store.set(SOUND_KEY, next ? 'on' : 'off');
    if (next) primeAudio();
  };

  const onManual = (e: FormEvent) => {
    e.preventDefault();
    primeAudio();
    void submit(code).then(() => setCode(''));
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

  const all = attendees ?? [];
  const checked = all.filter((a) => a.checkedInAt).length;
  const physical = all.filter((a) => a.physical);
  const physicalIn = physical.filter((a) => a.checkedInAt).length;
  const online = all.length - physical.length;
  const onlineIn = checked - physicalIn;

  return (
    <div className={cx('ci', door && 'ci--door')}>
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {announce}
      </div>
      <div className="ci__bar card">
        <label className="ci__event">
          <span className="field__label">Event</span>
          <Select
            value={eventId}
            onChange={(e) => {
              setParams({ event: e.target.value }, { replace: true });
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
        <div className="ci__counts" aria-label="Check-in progress">
          <div className="ci__count">
            <span className="ci__big" aria-live="off">
              {attendees ? checked : '–'}
              <span className="ci__of">/{attendees ? all.length : '–'}</span>
            </span>
            <span className="text-xs ci__countlabel">checked in</span>
          </div>
          <div className="ci__meter" role="progressbar" aria-label="Checked in" aria-valuemin={0} aria-valuemax={all.length || 1} aria-valuenow={checked}>
            <span className="ci__meter-online" style={{ width: `${all.length ? (onlineIn / all.length) * 100 : 0}%` }} />
            <span className="ci__meter-physical" style={{ width: `${all.length ? (physicalIn / all.length) * 100 : 0}%` }} />
          </div>
          <div className="ci__split text-xs">
            <span>
              <i className="dot dot--online" aria-hidden="true" /> Online <strong>{onlineIn}/{online}</strong>
            </span>
            <span>
              <i className="dot dot--physical" aria-hidden="true" /> Physical <strong>{physicalIn}/{physical.length}</strong>
            </span>
          </div>
        </div>
      </div>

      <div className="ci__grid">
        <div className="stack" style={{ '--gap': '16px', minWidth: 0 } as React.CSSProperties}>
          <Camera onCode={submit} busy={busy} result={result} eventTitle={event?.title ?? ''} sound={sound} onToggleSound={toggleSound} />
        </div>

        <aside className="stack" style={{ '--gap': '16px', minWidth: 0 } as React.CSSProperties}>
          {result ? (
            <ResultCard key={scans[0]?.id} result={result} eventTitle={event?.title ?? ''} you={user?.email} isOwner={current?.role === 'owner'} />
          ) : (
            <div className="result result--idle">
              <span className="result__icon" aria-hidden="true">
                <Icon name="qr" size={30} />
              </span>
              <div className="stack" style={{ '--gap': '4px' } as React.CSSProperties}>
                <strong className="result__title">Ready to scan</strong>
                <span className="text-sm">Results show here: green to admit, amber if already in, red to stop.</span>
              </div>
            </div>
          )}
          <form onSubmit={onManual} className="card panel ci__manual">
            <label className="field__label" htmlFor="code">
              Type a code
            </label>
            <div className="checkin__entry">
              <input
                id="code"
                className="input checkin__input"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="e.g. 7KQ2MX9PLA"
                value={code}
                maxLength={40}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                aria-describedby="code-hint"
              />
              <Button type="submit" size="lg" loading={busy} disabled={!code.trim()}>
                Check in
              </Button>
            </div>
            <span className="field__hint" id="code-hint">
              The code is printed under the QR. USB and Bluetooth scanners work here too.
            </span>
          </form>

          <section className="card panel ci__recent" aria-labelledby="recent-title">
            <h2 className="h3" id="recent-title">
              Recent scans
            </h2>
            {scans.length === 0 ? (
              <p className="muted text-sm">Scans from this device will show up here.</p>
            ) : (
              <ul className="scans">
                {scans.map((s) => (
                  <li key={s.id} className={`scanrow scanrow--${s.kind}`}>
                    <span className="scanrow__dot" aria-hidden="true" />
                    <span className="stack" style={{ '--gap': '0px', minWidth: 0, flex: 1 } as React.CSSProperties}>
                      <strong className="truncate">{s.label}</strong>
                      <span className="text-xs muted">
                        <code>{s.code}</code> · {new Date(s.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}
                      </span>
                    </span>
                    {s.physical !== undefined && <span className={cx('ttag', s.physical ? 'ttag--physical' : 'ttag--online')}>{s.physical ? 'Physical' : 'Online'}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

/* ================================================================ Camera */

type CamState = 'idle' | 'starting' | 'live' | 'denied' | 'nocamera' | 'busy' | 'insecure' | 'error';

function Camera({ onCode, busy, result, eventTitle, sound, onToggleSound }: { onCode: (c: string) => Promise<void>; busy: boolean; result: Result | null; eventTitle: string; sound: boolean; onToggleSound: () => void }) {
  const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  const secure = typeof window !== 'undefined' && window.isSecureContext;
  const [state, setState] = useState<CamState>(!secure ? 'insecure' : 'idle');
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [torch, setTorch] = useState<{ supported: boolean; on: boolean }>({ supported: false, on: false });
  const [cams, setCams] = useState(0);
  const [engine, setEngine] = useState('');
  const [flash, setFlash] = useState<Outcome | null>(null);
  const [paused, setPaused] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  /** Decoding is skipped until this time (a result is on screen). */
  const pauseUntil = useRef(0);
  const last = useRef({ code: '', at: 0 });
  const cb = useRef(onCode);
  cb.current = onCode;
  const want = state === 'starting' || state === 'live';

  // Auto-start for people who used the camera here before (door staff open the app and scan).
  useEffect(() => {
    if (secure && supported && store.get(AUTO_KEY) === 'on') setState('starting');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Flash the frame and pause decoding while a result is on screen, then resume automatically.
  useEffect(() => {
    if (!result) return;
    setFlash(result.kind);
    pauseUntil.current = Date.now() + RESUME_MS;
    setPaused(true);
    const t = window.setTimeout(() => {
      setPaused(false);
      setFlash(null);
    }, RESUME_MS);
    return () => window.clearTimeout(t);
  }, [result]);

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
        if (Date.now() >= pauseUntil.current && v.readyState >= 2) {
          try {
            const raw = await decoder.decode(v);
            if (raw && !stopped) {
              const c = codeFromQr(raw);
              const now = Date.now();
              // The same code stays in view for a while: ignore it for a few seconds after a scan.
              if (c && (c !== last.current.code || now - last.current.at > SAME_CODE_MS)) {
                last.current = { code: c, at: now };
                await cb.current(c);
                pauseUntil.current = Date.now() + RESUME_MS;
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

  const tone = flash ?? (busy ? 'busy' : null);

  return (
    <section className={cx('cam', state === 'live' && 'cam--live', tone && `cam--${tone}`)} aria-label="Camera scanner">
      <div className="cam__view">
        <video ref={video} className={cx('cam__video', facing === 'user' && 'cam__video--mirror')} muted playsInline autoPlay aria-hidden="true" />
        {state === 'live' && (
          <>
            <div className="cam__frame" aria-hidden="true">
              <span className="cam__corner cam__corner--tl" />
              <span className="cam__corner cam__corner--tr" />
              <span className="cam__corner cam__corner--bl" />
              <span className="cam__corner cam__corner--br" />
              {!paused && !busy && <span className="cam__laser" />}
            </div>
            <div className="cam__hint" aria-hidden="true">
              {busy ? 'Checking…' : paused ? 'Next ticket in a moment…' : `Point at a ticket QR · ${eventTitle}`}
            </div>
            {flash && result && <FlashBadge result={result} />}
          </>
        )}
        {state !== 'live' && <CameraIdle state={state} onStart={start} />}
      </div>
      <div className="cam__controls">
        {state === 'live' || state === 'starting' ? (
          <Button variant="ghost" size="sm" icon="x" onClick={stop}>
            Stop camera
          </Button>
        ) : (
          <span className="text-xs cam__engine">Camera off</span>
        )}
        <span className="spacer" />
        {state === 'live' && torch.supported && (
          <button type="button" className={cx('camctl', torch.on && 'is-on')} aria-pressed={torch.on} onClick={toggleTorch}>
            <TorchIcon /> <span>Torch</span>
          </button>
        )}
        {state === 'live' && cams > 1 && (
          <button type="button" className="camctl" onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))} aria-label={facing === 'environment' ? 'Switch to front camera' : 'Switch to back camera'}>
            <FlipIcon /> <span>{facing === 'environment' ? 'Front' : 'Back'}</span>
          </button>
        )}
        <button type="button" className={cx('camctl', sound && 'is-on')} aria-pressed={sound} onClick={onToggleSound}>
          <SoundIcon on={sound} /> <span>Sound</span>
        </button>
      </div>
      {state === 'live' && engine && <span className="sr-only">Decoder: {engine}</span>}
      <span hidden data-testid="scan-engine">{engine}</span>
    </section>
  );
}

function CameraIdle({ state, onStart }: { state: CamState; onStart: () => void }) {
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent);
  if (state === 'starting')
    return (
      <div className="cam__idle">
        <span className="spinner" />
        <p>Starting camera…</p>
        <p className="text-xs cam__muted">If your browser asks, allow camera access.</p>
      </div>
    );
  if (state === 'insecure')
    return (
      <div className="cam__idle">
        <span className="cam__idleicon" aria-hidden="true"><Icon name="lock" size={28} /></span>
        <p><strong>Camera scanning needs a secure connection</strong></p>
        <p className="text-sm cam__muted">Open the organizer app over https to use the camera. You can still type codes.</p>
      </div>
    );
  if (state === 'denied')
    return (
      <div className="cam__idle cam__idle--left" role="alert">
        <span className="cam__idleicon" aria-hidden="true"><Icon name="camera" size={28} /></span>
        <p><strong>Camera access is blocked</strong></p>
        <ol className="cam__steps text-sm">
          {ios ? (
            <>
              <li>Open the <strong>Settings</strong> app, then <strong>Safari</strong> (or your browser) → <strong>Camera</strong>.</li>
              <li>Choose <strong>Allow</strong> (or Ask), then come back and reload this page.</li>
            </>
          ) : (
            <>
              <li>Tap the <strong>lock</strong> or <strong>camera</strong> icon in the address bar.</li>
              <li>Set Camera to <strong>Allow</strong>, then try again.</li>
            </>
          )}
          <li>Or type the code under the QR below.</li>
        </ol>
        <Button variant="accent" icon="camera" onClick={onStart}>
          Try again
        </Button>
      </div>
    );
  const msg: Partial<Record<CamState, [string, string]>> = {
    nocamera: ['No camera found', 'This device doesn’t have a camera we can use. Type codes instead, or plug in a scanner.'],
    busy: ['Camera is in use', 'Another app or tab is using the camera. Close it and try again.'],
    error: ['Camera didn’t start', 'Something went wrong starting the camera. Try again, or type codes.'],
  };
  const m = msg[state];
  return (
    <div className="cam__idle">
      <span className="cam__idleicon cam__idleicon--go" aria-hidden="true"><Icon name={m ? 'x' : 'qr'} size={30} /></span>
      <p><strong>{m ? m[0] : 'Scan tickets with your camera'}</strong></p>
      <p className="text-sm cam__muted">{m ? m[1] : 'Works on iPhone and Android. Hold the QR inside the frame; it checks in automatically.'}</p>
      <Button variant="accent" size="lg" icon="camera" onClick={onStart}>
        {m ? 'Try again' : 'Start scanning'}
      </Button>
    </div>
  );
}

function FlashBadge({ result }: { result: Result }) {
  const icon: IconName = result.kind === 'ok' ? 'check' : result.kind === 'dupe' ? 'clock' : 'x';
  return (
    <div className={cx('cam__flash', `cam__flash--${result.kind}`)} aria-hidden="true">
      <Icon name={icon} size={56} />
      <strong>{result.kind === 'ok' ? 'Admit' : result.kind === 'dupe' ? 'Already in' : result.title}</strong>
    </div>
  );
}

/* ================================================================ Result */

function TicketKind({ t }: { t: Ticket }) {
  return t.physical ? (
    <span className="ttag ttag--physical">
      <Icon name="ticket" size={14} /> Physical ticket {serialLabel(t.serial)}
    </span>
  ) : (
    <span className="ttag ttag--online">
      <Icon name="phone" size={14} /> Online ticket
    </span>
  );
}

function ResultCard({ result, eventTitle, you, isOwner }: { result: Result; eventTitle: string; you?: string; isOwner?: boolean }) {
  const tone = result.kind === 'ok' ? 'ok' : result.kind === 'dupe' ? 'dupe' : 'bad';
  // No checkedInBy means the account owner scanned it.
  const by = (t: Ticket) => (t.checkedInBy ? (t.checkedInBy === you ? 'you' : t.checkedInBy) : isOwner ? 'you' : 'the account owner');
  return (
    <div className={cx('result', `result--${tone}`)} data-testid="scan-result" data-kind={result.kind}>
      <span className="result__icon" aria-hidden="true">
        <Icon name={result.kind === 'ok' ? 'check' : result.kind === 'dupe' ? 'clock' : 'x'} size={36} />
      </span>
      <div className="stack" style={{ '--gap': '6px', minWidth: 0 } as React.CSSProperties}>
        {result.kind === 'error' ? (
          <>
            <strong className="result__title">{result.title}</strong>
            <span className="result__line">{result.message}</span>
            <span className="text-sm">
              Code <code>{result.code}</code>
            </span>
          </>
        ) : (
          <>
            <strong className="result__title">{result.kind === 'ok' ? 'Checked in' : 'Already checked in'}</strong>
            <span className="result__line">
              {result.ticket.holderName} · {result.ticket.tierName}
            </span>
            <span className="row result__meta" style={{ '--gap': '8px', flexWrap: 'wrap' } as React.CSSProperties}>
              <TicketKind t={result.ticket} />
              <code className="text-xs">{result.ticket.code}</code>
            </span>
            <span className="text-sm">
              {result.kind === 'ok' ? (
                <>Checked in by {by(result.ticket)} · {eventTitle}</>
              ) : (
                <>
                  Checked in by {by(result.ticket)}
                  {result.ticket.checkedInAt ? ` at ${shortDateTime(result.ticket.checkedInAt)}` : ''}. Don’t admit twice.
                </>
              )}
            </span>
          </>
        )}
      </div>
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
