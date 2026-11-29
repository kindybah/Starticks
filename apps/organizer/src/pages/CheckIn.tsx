import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Button, EmptyState, Field, Icon, PageSpinner, Progress, Select, buttonClass, cx, useAsync } from '@starticks/ui';
import { formatCardDate, type Ticket } from '@starticks/shared';
import { api } from '../api';
import { usePageHeader } from '../components/Shell';
import { shortDateTime } from '../lib';

type Result =
  | { kind: 'ok'; ticket: Ticket }
  | { kind: 'dupe'; ticket: Ticket }
  | { kind: 'error'; code: string; message: string };

interface Scan {
  at: string;
  code: string;
  kind: Result['kind'];
  label: string;
}

declare global {
  interface Window {
    BarcodeDetector?: new (opts: { formats: string[] }) => { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };
  }
}

export function CheckIn() {
  usePageHeader({ title: 'Check-in', hideCreate: true });
  const [params, setParams] = useSearchParams();
  const events = useAsync(() => api.organizer.events(), []);
  const live = (events.data ?? []).filter((e) => e.status === 'published' && Date.parse(e.endsAt) >= Date.now() - 86_400_000).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const eventId = params.get('event') ?? live[0]?.id ?? '';
  const event = live.find((e) => e.id === eventId);
  const counts = useAsync(async () => (eventId ? api.organizer.attendees(eventId) : []), [eventId]);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [scans, setScans] = useState<Scan[]>([]);
  const input = useRef<HTMLInputElement>(null);

  const total = counts.data?.length ?? 0;
  const [checked, setChecked] = useState(0);
  useEffect(() => setChecked((counts.data ?? []).filter((a) => a.checkedInAt).length), [counts.data]);

  async function submit(raw: string) {
    const c = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!c || busy) return;
    setBusy(true);
    let r: Result;
    try {
      const res = await api.organizer.checkIn(c, eventId || undefined);
      r = { kind: 'ok', ticket: res.ticket };
      setChecked((n) => n + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.data?.ticket) r = { kind: 'dupe', ticket: err.data.ticket };
      else r = { kind: 'error', code: c, message: err instanceof ApiError ? err.message : 'Check-in failed' };
    }
    setResult(r);
    setScans((s) => [
      { at: new Date().toISOString(), code: c, kind: r.kind, label: r.kind === 'error' ? r.message : `${r.ticket.holderName} · ${r.ticket.tierName}` },
      ...s.slice(0, 19),
    ]);
    setCode('');
    setBusy(false);
    input.current?.focus();
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit(code);
  };

  if (events.loading && !events.data) return <PageSpinner />;
  if (events.error) return <Alert tone="error">Couldn’t load events.</Alert>;
  if (!live.length)
    return (
      <div className="card">
        <EmptyState icon="qr" title="No live events to check in" body="Publish an event to start checking in attendees at the door." action={<Link className={buttonClass('primary')} to="/events">Go to events</Link>} />
      </div>
    );

  return (
    <div className="checkin">
      <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
        <div className="card panel">
          <Field label="Event">
            {(p) => (
              <Select {...p} value={eventId} onChange={(e) => { setParams({ event: e.target.value }); setResult(null); }}>
                {live.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title} — {formatCardDate(e.startsAt, e.timezone)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="checkin__count">
            <div className="row">
              <span className="checkin__big">{checked}</span>
              <span className="muted">/ {total} checked in</span>
              <span className="spacer" />
              <span className="text-sm muted">{total ? Math.round((checked / total) * 100) : 0}%</span>
            </div>
            <Progress value={total ? checked / total : 0} />
          </div>

          <form onSubmit={onSubmit} className="stack">
            <label className="field__label" htmlFor="code">Ticket code</label>
            <div className="checkin__entry">
              <input
                id="code"
                ref={input}
                className="input checkin__input"
                autoFocus
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="e.g. 7KQ2MX9PLA"
                value={code}
                maxLength={20}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
              <Button type="submit" size="lg" loading={busy} disabled={!code.trim()}>
                Check in
              </Button>
            </div>
            <span className="field__hint">Type the code under the attendee’s QR code, or scan it with a barcode scanner (it types and presses Enter).</span>
          </form>

          {'BarcodeDetector' in window && <CameraScanner onCode={submit} />}
        </div>

        {result && <ResultCard result={result} eventTitle={event?.title ?? ''} />}
      </div>

      <aside className="card panel checkin__recent">
        <h2 className="h3">Recent scans</h2>
        {scans.length === 0 ? (
          <p className="muted text-sm">Scans from this session will appear here.</p>
        ) : (
          <ul className="scans">
            {scans.map((s, i) => (
              <li key={i} className={`scan scan--${s.kind}`}>
                <span className="scan__dot" />
                <span className="stack" style={{ '--gap': '0px', minWidth: 0 } as React.CSSProperties}>
                  <strong className="truncate">{s.label}</strong>
                  <span className="text-xs muted">
                    <code>{s.code}</code> · {new Date(s.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}

function ResultCard({ result, eventTitle }: { result: Result; eventTitle: string }) {
  const tone = result.kind === 'ok' ? 'ok' : result.kind === 'dupe' ? 'dupe' : 'bad';
  return (
    <div className={cx('result', `result--${tone}`)} role="status" aria-live="assertive">
      <span className="result__icon">
        <Icon name={result.kind === 'ok' ? 'check' : result.kind === 'dupe' ? 'clock' : 'x'} size={36} />
      </span>
      <div className="stack" style={{ '--gap': '4px' } as React.CSSProperties}>
        {result.kind === 'ok' && (
          <>
            <strong className="result__title">Checked in</strong>
            <span className="result__line">{result.ticket.holderName} · {result.ticket.tierName}</span>
            <span className="text-sm">{eventTitle}</span>
          </>
        )}
        {result.kind === 'dupe' && (
          <>
            <strong className="result__title">Already checked in</strong>
            <span className="result__line">{result.ticket.holderName} · {result.ticket.tierName}</span>
            <span className="text-sm">at {result.ticket.checkedInAt ? shortDateTime(result.ticket.checkedInAt) : 'an earlier time'}. Don’t admit twice.</span>
          </>
        )}
        {result.kind === 'error' && (
          <>
            <strong className="result__title">{/for "/.test(result.message) ? 'Wrong event' : 'Not found'}</strong>
            <span className="result__line">{result.message}</span>
            <span className="text-sm">Code <code>{result.code}</code>. Check the code and try again.</span>
          </>
        )}
      </div>
    </div>
  );
}

function CameraScanner({ onCode }: { onCode: (c: string) => void }) {
  const [on, setOn] = useState(false);
  const [err, setErr] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const last = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const cb = useRef(onCode);
  cb.current = onCode;

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    let stopped = false;
    const detector = new window.BarcodeDetector!({ formats: ['qr_code', 'code_128'] });
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' } })
      .then(async (s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        video.current!.srcObject = s;
        await video.current!.play();
        const tick = async () => {
          if (stopped) return;
          try {
            const codes = await detector.detect(video.current!);
            const raw = codes[0]?.rawValue;
            if (raw) {
              // QR may hold a URL ending in the code; take the last alphanumeric run.
              const c = (raw.match(/[A-Z0-9]{6,}/gi)?.pop() ?? raw).toUpperCase();
              if (c !== last.current.code || Date.now() - last.current.at > 4000) {
                last.current = { code: c, at: Date.now() };
                cb.current(c);
              }
            }
          } catch {
            /* frame not ready */
          }
          timer = window.setTimeout(tick, 350);
        };
        tick();
      })
      .catch(() => {
        setErr('Camera unavailable. Allow camera access or type the code.');
        setOn(false);
      });
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on]);

  return (
    <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
      <Button variant="secondary" icon="camera" onClick={() => { setErr(''); setOn((o) => !o); }}>
        {on ? 'Stop camera' : 'Scan with camera'}
      </Button>
      {err && <span className="field__error">{err}</span>}
      {on && <video ref={video} className="checkin__video" muted playsInline aria-label="Camera preview" />}
    </div>
  );
}
