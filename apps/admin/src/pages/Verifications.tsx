import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ENTITY_TYPES, VERIFICATION_DOC_TYPES, maskEin, type AdminVerificationDetail, type VerificationDocType, type VerificationStatus } from '@starticks/shared';
import type { VerificationQueueRow } from '@starticks/client';
import { Alert, Avatar, Button, EmptyState, Field, Icon, Skeleton, Tabs, Textarea, useAsync, useToast } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { PageHead, SearchBox, TableSkeleton, VerificationBadge, useConfirm } from '../components/bits';
import { useLive } from '../live';
import { age, ago, bytes, dateTime, shortDate } from '../lib';

const entityLabel = (id?: string) => ENTITY_TYPES.find((e) => e.id === id)?.label ?? id ?? '—';
const entityShort = (id?: string) => (id === 'corporation' ? 'Corporation' : entityLabel(id));
const STALE_HOURS = 48;

type Tab = 'pending' | 'approved' | 'rejected' | 'all';

/* ==================================================================== Queue */

export function VerificationQueue() {
  const navigate = useNavigate();
  const { reloadVerifications } = useLive();
  const [tab, setTab] = useState<Tab>('pending');
  const [q, setQ] = useState('');
  const { data, error, loading, reload } = useAsync(() => api.admin.verifications(), []);

  // Keep the sidebar badge in step with what's on screen.
  useEffect(() => {
    if (data) void reloadVerifications();
  }, [data, reloadVerifications]);

  const counts = useMemo(() => {
    const c = { pending: 0, approved: 0, rejected: 0, all: 0 };
    for (const v of data ?? []) {
      c.all++;
      if (v.status in c) c[v.status as Exclude<Tab, 'all'>]++;
    }
    return c;
  }, [data]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = (data ?? [])
      .filter((v) => tab === 'all' || v.status === tab)
      .filter((v) => !term || [v.organizerName, v.legalName, v.contactName, v.state].join(' ').toLowerCase().includes(term));
    // Pending: oldest first (first in, first reviewed). Everything else: most recently reviewed first.
    return list.sort((a, b) =>
      a.status === 'pending' && b.status === 'pending'
        ? (a.submittedAt ?? a.updatedAt).localeCompare(b.submittedAt ?? b.updatedAt)
        : a.status === 'pending'
          ? -1
          : b.status === 'pending'
            ? 1
            : (b.reviewedAt ?? b.updatedAt).localeCompare(a.reviewedAt ?? a.updatedAt),
    );
  }, [data, tab, q]);

  const stale = (v: VerificationQueueRow) => v.status === 'pending' && !!v.submittedAt && Date.now() - Date.parse(v.submittedAt) > STALE_HOURS * 3_600_000;

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead
        title="Organizer verification"
        sub="Check each organizer’s business details and documents before they can publish events. Oldest requests are first."
        actions={
          <Button variant="secondary" size="sm" onClick={reload} loading={loading && !!data}>
            Refresh
          </Button>
        }
      />
      <div className="card">
        <div className="toolbar">
          <Tabs
            label="Filter verifications"
            value={tab}
            onChange={setTab}
            items={[
              { value: 'pending', label: 'Pending', count: counts.pending },
              { value: 'approved', label: 'Approved', count: counts.approved },
              { value: 'rejected', label: 'Rejected', count: counts.rejected },
              { value: 'all', label: 'All', count: counts.all },
            ]}
          />
          <SearchBox label="Search verifications" placeholder="Search organizer, legal name or contact" value={q} onChange={setQ} />
        </div>
        {loading && !data && <TableSkeleton />}
        {error && <EmptyState icon="x" title="Couldn’t load verifications" body={errorMessage(error)} action={<Button onClick={reload}>Try again</Button>} />}
        {data && rows.length === 0 && (
          <EmptyState
            icon="verified"
            title={q ? 'No verifications match' : tab === 'pending' ? 'All caught up' : 'Nothing here yet'}
            body={q ? 'Try a different search.' : tab === 'pending' ? 'New submissions show up here, and in your notifications.' : 'Verifications appear here once organizers submit them.'}
          />
        )}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush table--rows">
              <thead>
                <tr>
                  <th>Organizer</th>
                  <th>Legal name</th>
                  <th>Entity</th>
                  <th>State</th>
                  <th>Contact</th>
                  <th className="num">Docs</th>
                  <th>Submitted</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((v) => (
                  <tr key={v.organizerId} className="is-clickable" onClick={() => navigate(`/verifications/${v.organizerId}`)}>
                    <td>
                      <div className="cell-user">
                        <Avatar name={v.organizerName} size={32} />
                        <Link to={`/verifications/${v.organizerId}`} className="cell-user__name rowlink" onClick={(e) => e.stopPropagation()}>
                          {v.organizerName}
                        </Link>
                      </div>
                    </td>
                    <td className="cell-clip">{v.legalName ?? <span className="muted">—</span>}</td>
                    <td className="nowrap">{v.entityType ? entityShort(v.entityType) : <span className="muted">—</span>}</td>
                    <td className="nowrap">{v.state ?? <span className="muted">—</span>}</td>
                    <td className="nowrap">{v.contactName ?? <span className="muted">—</span>}</td>
                    <td className="num">
                      <span className="docs-count">
                        <Icon name="file" size={14} /> {v.documents}
                      </span>
                    </td>
                    <td className="nowrap" title={v.submittedAt ? dateTime(v.submittedAt) : undefined}>
                      {ago(v.submittedAt)}
                      {stale(v) && (
                        <span className="age-flag" title={`Waiting more than ${STALE_HOURS} hours`}>
                          {age(v.submittedAt)} waiting
                        </span>
                      )}
                    </td>
                    <td>
                      <VerificationBadge status={v.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* =================================================================== Review */

const REJECT_TEMPLATES = [
  { id: 'blurry', label: 'Blurry ID', text: 'The photo of your government ID is blurry or cut off. Please upload a clear photo where all four corners and the text are readable.' },
  { id: 'mismatch', label: 'Name mismatch', text: 'The name on your ID doesn’t match the contact person on the form. The contact person must be the person whose ID you upload.' },
  { id: 'wrongdoc', label: 'Wrong document type', text: 'The business document you uploaded isn’t a formation document. Please upload your Articles of Organization or Incorporation (or your state’s equivalent).' },
  { id: 'expired', label: 'Expired ID', text: 'Your government ID has expired. Please upload a current, valid ID.' },
];

const LINK_TTL_MS = 5 * 60_000;
const DOC_SHORT: Record<string, string> = { governmentIdFront: 'ID (front)', governmentIdBack: 'ID (back)', formationDocument: 'Formation doc', einLetter: 'EIN letter' };

/**
 * Local dev only: the in-memory API serves documents from its own origin with a same-origin resource policy, so load
 * them through this app's /api proxy instead. Production links (signed S3 URLs) are used as they are.
 */
function docSrc(url: string) {
  try {
    const u = new URL(url, window.location.href);
    if (u.origin !== window.location.origin && /^(localhost|127\.0\.0\.1)$/.test(u.hostname) && u.pathname.startsWith('/api/dev-docs/')) return u.pathname + u.search;
  } catch {
    /* fall through */
  }
  return url;
}

export function VerificationReview() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const live = useLive();
  const confirm = useConfirm();
  const { data: v, error, loading, reload } = useAsync(() => api.admin.verification(id), [id]);
  const [loadedAt, setLoadedAt] = useState(Date.now());
  const [checks, setChecks] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (v) setLoadedAt(Date.now());
  }, [v]);
  useEffect(() => setChecks({}), [id]);

  const nextPending = useMemo(
    () =>
      (live.pendingVerifications ?? [])
        .filter((x) => x.organizerId !== id)
        .sort((a, b) => (a.submittedAt ?? a.updatedAt).localeCompare(b.submittedAt ?? b.updatedAt))[0],
    [live.pendingVerifications, id],
  );

  if (error)
    return (
      <div className="card">
        <EmptyState icon="x" title="Couldn’t load this verification" body={errorMessage(error)} action={<Button onClick={reload}>Try again</Button>} />
      </div>
    );
  if (!v)
    return (
      <div className="stack">
        <Skeleton h={48} w="50%" />
        <div className="vreview__grid">
          <Skeleton h={520} r={16} />
          <Skeleton h={420} r={16} />
        </div>
      </div>
    );

  const b = v.business;
  const c = v.contact;
  const addressComplete = !!(b?.address?.line1 && b.address.city && b.address.state && b.address.postalCode);
  const checklist = [
    { id: 'name', label: 'Name on the ID matches the contact person', hint: c ? c.fullName : undefined },
    { id: 'formation', label: 'Formation document matches the legal name', hint: b ? b.legalName : undefined },
    { id: 'address', label: 'Business address is complete', hint: b ? (addressComplete ? 'All fields filled in' : 'Some fields are missing') : undefined },
  ];
  const checked = checklist.filter((x) => checks[x.id]).length;

  const decided = async (msg: string) => {
    toast(msg);
    await live.reloadVerifications();
    reload();
  };

  return (
    <div className="stack vreview" style={{ '--gap': '20px' } as React.CSSProperties}>
      <div className="vreview__top">
        <Link to="/verifications" className="backlink">
          <Icon name="arrowLeft" size={16} /> Verifications
        </Link>
        {nextPending && (
          <Link to={`/verifications/${nextPending.organizerId}`} className="btn btn--secondary btn--sm">
            Next pending: {nextPending.organizerName} <Icon name="arrowRight" size={16} />
          </Link>
        )}
      </div>
      <header className="vreview__head">
        <Avatar name={v.organizer.name} size={52} />
        <div className="vreview__title">
          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            <h2>{v.organizer.name}</h2>
            <VerificationBadge status={v.status} />
          </div>
          <p className="muted text-sm">
            {b ? `${b.legalName} · ${entityLabel(b.entityType)}` : 'No business details yet'}
            {v.submittedAt && <> · Submitted {ago(v.submittedAt)}</>}
          </p>
        </div>
      </header>

      <div className="vreview__grid">
        <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
          <DocViewer v={v} loadedAt={loadedAt} refreshing={loading} onRefresh={reload} />

          <section className="card card--pad panel vr-biz">
            <div className="panel__head">
              <h3>Business information</h3>
              <Icon name="building" size={18} className="muted" />
            </div>
            {b ? (
              <dl className="facts">
                <Fact label="Legal name">{b.legalName}</Fact>
                <Fact label="Doing business as">{b.dba}</Fact>
                <Fact label="Entity type">{entityLabel(b.entityType)}</Fact>
                <Fact label="EIN">{b.ein ? <SecretValue value={b.ein} masked={maskEin(b.ein)!} label="EIN" /> : undefined}</Fact>
                <Fact label="Formed in">
                  {b.formationState}
                  {b.formationDate && <span className="muted"> · {shortDate(b.formationDate)}</span>}
                </Fact>
                <Fact label="Address" wide>
                  {b.address.line1}
                  {b.address.line2 && <>, {b.address.line2}</>}
                  <br />
                  {b.address.city}, {b.address.state} {b.address.postalCode}
                  <br />
                  {b.address.country}
                </Fact>
                <Fact label="Business phone">
                  <a href={`tel:${b.phone}`}>{b.phone}</a>
                </Fact>
                <Fact label="Business email">
                  <a href={`mailto:${b.email}`}>{b.email}</a>
                </Fact>
                <Fact label="Website">
                  {b.website && (
                    <a href={b.website} target="_blank" rel="noreferrer noopener">
                      {b.website.replace(/^https?:\/\//, '')}
                    </a>
                  )}
                </Fact>
                <Fact label="What events they run" wide>
                  <span className="prewrap">{b.description}</span>
                </Fact>
              </dl>
            ) : (
              <p className="muted text-sm">This organizer hasn’t filled in their business details.</p>
            )}
          </section>

          <section className="card card--pad panel vr-contact">
            <div className="panel__head">
              <h3>Contact person</h3>
              <Icon name="user" size={18} className="muted" />
            </div>
            {c ? (
              <dl className="facts">
                <Fact label="Full legal name">{c.fullName}</Fact>
                <Fact label="Role">{c.title}</Fact>
                <Fact label="Email">
                  <a href={`mailto:${c.email}`}>{c.email}</a>
                </Fact>
                <Fact label="Phone">
                  <a href={`tel:${c.phone}`}>{c.phone}</a>
                </Fact>
                <Fact label="Date of birth">
                  {shortDate(c.dateOfBirth)} <span className="muted">· {yearsSince(c.dateOfBirth)} years old</span>
                </Fact>
              </dl>
            ) : (
              <p className="muted text-sm">No contact person yet.</p>
            )}
          </section>
        </div>

        <aside className="stack vreview__side" style={{ '--gap': '20px' } as React.CSSProperties} aria-label="Review">
          {v.status === 'pending' && (
            <section className="card card--pad panel vr-check">
              <div className="panel__head">
                <h3>Checklist</h3>
                <span className={`checkcount ${checked === checklist.length ? 'is-done' : ''}`}>
                  {checked} of {checklist.length}
                </span>
              </div>
              <ul className="checklist">
                {checklist.map((x) => (
                  <li key={x.id}>
                    <label className="check checklist__item">
                      <input type="checkbox" checked={!!checks[x.id]} onChange={(e) => setChecks((s) => ({ ...s, [x.id]: e.target.checked }))} />
                      <span>
                        {x.label}
                        {x.hint && <small className="checklist__hint">{x.hint}</small>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <p className="muted text-xs" style={{ marginTop: 12 }}>
                For your own review only. Nothing here is saved.
              </p>
            </section>
          )}

          <DecisionPanel v={v} checked={checked} total={checklist.length} confirm={confirm.ask} onDone={decided} />

          <section className="card card--pad panel vr-acct">
            <div className="panel__head">
              <h3>Organizer account</h3>
              <Link to={`/users?q=${encodeURIComponent(v.organizer.email)}`} className="text-sm">
                View in users
              </Link>
            </div>
            <dl className="facts facts--one">
              <Fact label="Email">
                <a href={`mailto:${v.organizer.email}`}>{v.organizer.email}</a>
              </Fact>
              <Fact label="Joined">{shortDate(v.organizer.createdAt)}</Fact>
              <Fact label="Events">{String(v.organizer.eventsCount)}</Fact>
            </dl>
          </section>

          <section className="card card--pad panel vr-hist">
            <div className="panel__head">
              <h3>History</h3>
            </div>
            {v.history.length === 0 ? (
              <p className="muted text-sm">No activity yet.</p>
            ) : (
              <ol className="timeline">
                {[...v.history].reverse().map((h, i) => (
                  <li key={i} className={`timeline__item timeline__item--${h.status}`}>
                    <span className="timeline__dot" aria-hidden="true" />
                    <div>
                      <div className="timeline__title">{HISTORY_LABEL[h.status]}</div>
                      <div className="muted text-xs">
                        {dateTime(h.at)}
                        {h.by && <> · {h.by}</>}
                      </div>
                      {h.note && <p className="timeline__note">{h.note}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </aside>
      </div>
      {confirm.node}
    </div>
  );
}

const HISTORY_LABEL: Record<VerificationStatus, string> = {
  pending: 'Submitted for review',
  approved: 'Approved',
  rejected: 'Rejected',
  unverified: 'Reset to not verified',
};

function yearsSince(d: string) {
  const b = new Date(d);
  const n = new Date();
  return n.getFullYear() - b.getFullYear() - (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate()) ? 1 : 0);
}

function Fact({ label, children, wide }: { label: string; children?: ReactNode; wide?: boolean }) {
  const empty = children === undefined || children === null || children === '';
  return (
    <div className={`facts__item ${wide ? 'facts__item--wide' : ''}`}>
      <dt>{label}</dt>
      <dd>{empty ? <span className="muted">—</span> : children}</dd>
    </div>
  );
}

function SecretValue({ value, masked, label }: { value: string; masked: string; label: string }) {
  const [show, setShow] = useState(false);
  return (
    <span className="row" style={{ gap: 8 }}>
      <span className="mono">{show ? value : masked}</span>
      <button type="button" className="linkbtn text-xs" aria-pressed={show} onClick={() => setShow((s) => !s)}>
        {show ? `Hide ${label}` : `Show ${label}`}
      </button>
    </span>
  );
}

/* --------------------------------------------------------------- Documents */

function DocViewer({ v, loadedAt, refreshing, onRefresh }: { v: AdminVerificationDetail; loadedAt: number; refreshing: boolean; onRefresh: () => void }) {
  const docs = VERIFICATION_DOC_TYPES.map((t) => ({ ...t, link: v.documentLinks[t.id as VerificationDocType] }));
  const present = docs.filter((d) => d.link);
  const [sel, setSel] = useState<string>(present[0]?.id ?? '');
  const [now, setNow] = useState(Date.now());
  const [failed, setFailed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!present.some((d) => d.id === sel)) setSel(present[0]?.id ?? '');
  }, [present, sel]);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => setFailed({}), [loadedAt]);

  const left = Math.max(0, LINK_TTL_MS - (Math.max(now, loadedAt) - loadedAt));
  const expired = left === 0;
  const cur = docs.find((d) => d.id === sel);
  const link = cur?.link ? { ...cur.link, url: docSrc(cur.link.url) } : undefined;
  const isPdf = link?.contentType === 'application/pdf';

  return (
    <section className="card panel docviewer" aria-label="Documents">
      <div className="panel__head panel__head--pad">
        <div>
          <h3>Documents</h3>
          <p className="muted text-xs">
            {present.length} of {docs.length} uploaded · private links expire 5 minutes after they’re created
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={onRefresh} loading={refreshing}>
          Refresh links
        </Button>
      </div>

      {present.length === 0 ? (
        <div style={{ padding: '0 24px 24px' }}>
          <div className="cms__empty">No documents on file for this organizer.</div>
        </div>
      ) : (
        <>
          <div className="doctabs" role="tablist" aria-label="Documents">
            {docs.map((d) => (
              <button
                key={d.id}
                role="tab"
                aria-selected={d.id === sel}
                className={`doctab ${d.link ? '' : 'is-missing'}`}
                disabled={!d.link}
                onClick={() => setSel(d.id)}
              >
                <Icon name={d.link?.contentType === 'application/pdf' ? 'file' : d.link ? 'image' : 'x'} size={16} />
                <span className="doctab__text">
                  <span className="doctab__label" title={d.label}>
                    {DOC_SHORT[d.id] ?? d.label}
                  </span>
                  <span className="doctab__meta">{d.link ? bytes(d.link.size) : d.required ? 'Missing (required)' : 'Not provided'}</span>
                </span>
              </button>
            ))}
          </div>

          {expired && (
            <div style={{ padding: '0 20px' }}>
              <Alert tone="warning">
                <Icon name="clock" size={18} />
                <span>These links have expired. Refresh them to keep viewing the documents.</span>
                <span className="spacer" />
                <Button size="sm" variant="secondary" onClick={onRefresh} loading={refreshing}>
                  Refresh links
                </Button>
              </Alert>
            </div>
          )}

          {link && (
            <div className="docpreview">
              <div className="docpreview__bar">
                <Icon name={isPdf ? 'file' : 'image'} size={16} />
                <span className="docpreview__name" title={link.name}>
                  {link.name}
                </span>
                <span className="muted text-xs nowrap">
                  {isPdf ? 'PDF' : link.contentType.replace('image/', '').toUpperCase()} · {bytes(link.size)}
                </span>
                <span className="spacer" />
                <span className="muted text-xs nowrap docpreview__ttl">
                  <Icon name="lock" size={12} /> {expired ? 'Link expired' : `Link valid ~${Math.ceil(left / 60_000)} min`}
                </span>
                <a className="btn btn--ghost btn--sm" href={link.url} target="_blank" rel="noreferrer noopener">
                  <Icon name="external" size={16} /> Open in new tab
                </a>
              </div>
              <div className={`docpreview__stage ${isPdf ? 'is-pdf' : ''}`}>
                {failed[sel] ? (
                  <div className="docpreview__fail">
                    <Icon name="file" size={28} />
                    <p>This document couldn’t load. The link may have expired.</p>
                    <Button size="sm" onClick={onRefresh} loading={refreshing}>
                      Refresh links
                    </Button>
                  </div>
                ) : isPdf ? (
                  <object key={link.url} data={link.url} type="application/pdf" aria-label={`${cur!.label}: ${link.name}`}>
                    <div className="docpreview__fail">
                      <Icon name="file" size={28} />
                      <p>This browser can’t show PDFs inline.</p>
                      <a className="btn btn--primary btn--sm" href={link.url} target="_blank" rel="noreferrer noopener">
                        Open PDF in new tab
                      </a>
                    </div>
                  </object>
                ) : (
                  <a href={link.url} target="_blank" rel="noreferrer noopener" className="docpreview__imglink" aria-label={`Open ${cur!.label} full size in a new tab`}>
                    <img key={link.url} src={link.url} alt={`${cur!.label} uploaded by the organizer`} onError={() => setFailed((f) => ({ ...f, [sel]: true }))} />
                  </a>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- Decision */

function DecisionPanel({
  v,
  checked,
  total,
  confirm,
  onDone,
}: {
  v: AdminVerificationDetail;
  checked: number;
  total: number;
  confirm: ReturnType<typeof useConfirm>['ask'];
  onDone: (msg: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(v.status === 'pending');
  const [mode, setMode] = useState<'approve' | 'reject'>('approve');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    setEditing(v.status === 'pending');
    setReason('');
    setNote('');
    setTouched(false);
  }, [v.organizerId, v.status]);

  const hasDocs = Object.keys(v.documentLinks).length > 0;
  const reasonError = reason.trim().length < 10 ? 'Tell the organizer what to fix (10+ characters)' : '';
  const name = v.organizer.name;

  const pick = (text: string) => {
    setReason((r) => (r.includes(text) ? r.replace(text, '').replace(/\n{2,}/g, '\n').trim() : r.trim() ? `${r.trim()}\n${text}` : text));
    setTouched(false);
  };

  const submit = () => {
    if (mode === 'reject') {
      setTouched(true);
      if (reasonError) return;
      confirm({
        title: `Reject ${name}?`,
        body: (
          <>
            <p>They’ll get an email and an in-app notice with this reason, and can fix their details and submit again.</p>
            <blockquote className="quote">{reason.trim()}</blockquote>
          </>
        ),
        confirmLabel: 'Reject and notify',
        danger: true,
        run: async () => {
          await api.admin.decideVerification(v.organizerId, { decision: 'reject', reason: reason.trim(), internalNote: note.trim() || undefined });
          await onDone(`${name} was asked to make changes`);
        },
      });
    } else {
      confirm({
        title: `Approve ${name}?`,
        body: (
          <>
            <p>
              <strong>{name}</strong> gets a verified badge and can publish events right away. They’ll get an email.
            </p>
            {checked < total && (
              <Alert tone="warning">
                <Icon name="help" size={18} />
                <span>
                  {checked} of {total} checklist items are ticked.
                </span>
              </Alert>
            )}
          </>
        ),
        confirmLabel: 'Approve organizer',
        run: async () => {
          await api.admin.decideVerification(v.organizerId, { decision: 'approve', internalNote: note.trim() || undefined });
          await onDone(`${name} is verified`);
        },
      });
    }
  };

  const last = [...v.history].reverse().find((h) => h.status === v.status);

  return (
    <section className="card card--pad panel decision" aria-labelledby="decision-title">
      <div className="panel__head">
        <h3 id="decision-title">Decision</h3>
      </div>

      {!editing && (
        <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
          {v.status === 'unverified' ? (
            <p className="muted text-sm">This organizer hasn’t submitted their details for review yet.</p>
          ) : (
            <div className={`outcome outcome--${v.status}`}>
              <Icon name={v.status === 'approved' ? 'verified' : 'x'} size={20} />
              <div>
                <strong>{v.status === 'approved' ? 'Approved' : 'Rejected'}</strong>
                <div className="text-xs muted">
                  {v.reviewedAt ? dateTime(v.reviewedAt) : last ? dateTime(last.at) : ''}
                  {v.reviewedBy && <> · {v.reviewedBy}</>}
                </div>
              </div>
            </div>
          )}
          {v.rejectionReason && (
            <div>
              <div className="cms__label">Reason sent to organizer</div>
              <p className="text-sm prewrap">{v.rejectionReason}</p>
            </div>
          )}
          {v.internalNote && (
            <div className="internal-note">
              <div className="internal-note__label">
                <Icon name="lock" size={12} /> Internal note
              </div>
              <p className="text-sm prewrap">{v.internalNote}</p>
            </div>
          )}
          {v.status !== 'unverified' && (
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
              Change decision
            </Button>
          )}
        </div>
      )}

      {editing && (
        <div className="stack" style={{ '--gap': '16px' } as React.CSSProperties}>
          <div className="dseg" role="radiogroup" aria-label="Decision">
            {(['approve', 'reject'] as const).map((m) => (
              <label key={m} className={`dseg__opt dseg__opt--${m} ${mode === m ? 'is-on' : ''}`}>
                <input type="radio" name="decision" value={m} checked={mode === m} onChange={() => setMode(m)} />
                <Icon name={m === 'approve' ? 'check' : 'x'} size={16} />
                {m === 'approve' ? 'Approve' : 'Reject'}
              </label>
            ))}
          </div>

          {mode === 'approve' && !hasDocs && <Alert tone="warning">There are no documents on file, so approving may be refused.</Alert>}

          {mode === 'reject' && (
            <>
              <div>
                <div className="cms__label" id="templates-label">
                  Quick reasons
                </div>
                <div className="pickrow" role="group" aria-labelledby="templates-label">
                  {REJECT_TEMPLATES.map((t) => (
                    <button key={t.id} type="button" className="pick" aria-pressed={reason.includes(t.text)} onClick={() => pick(t.text)}>
                      {reason.includes(t.text) ? <Icon name="check" size={14} /> : <Icon name="plus" size={14} />}
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <Field label="Reason for the organizer" hint={`Sent by email and shown in their app · ${reason.trim().length}/1000`} error={touched ? reasonError : undefined}>
                {(p) => (
                  <Textarea
                    {...p}
                    rows={4}
                    maxLength={1000}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    onBlur={() => reason && setTouched(true)}
                    placeholder="Explain what’s wrong and what to upload instead"
                  />
                )}
              </Field>
            </>
          )}

          <Field label="Internal note" optional hint="Only admins see this.">
            {(p) => <Textarea {...p} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Checked the state business registry" />}
          </Field>

          <div className="row" style={{ gap: 8 }}>
            <Button variant={mode === 'reject' ? 'danger' : 'primary'} block onClick={submit} icon={mode === 'reject' ? 'x' : 'verified'}>
              {mode === 'reject' ? 'Reject and request changes' : 'Approve organizer'}
            </Button>
            {v.status !== 'pending' && (
              <Button variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

