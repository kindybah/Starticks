import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ENTITY_TYPES, maskEin, type AdminVerificationDetail, type VerificationDocType, type VerificationStatus } from '@starticks/shared';
import { VERIFICATION_DOC_TYPES } from '../i18n/shared';
import type { VerificationQueueRow } from '@starticks/client';
import { Alert, Avatar, Button, EmptyState, Field, Icon, Skeleton, Tabs, Textarea, useAsync, useToast } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { PageHead, SearchBox, TableSkeleton, VerificationBadge, useConfirm } from '../components/bits';
import { useLive } from '../live';
import { age, ago, bytes, dateTime, shortDate } from '../lib';
import { t } from '../i18n';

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
        title={t('verifications.organizerVerification')}
        sub={t('verifications.checkEachOrganizersBusiness')}
        actions={
          <Button variant="secondary" size="sm" onClick={reload} loading={loading && !!data}>
            {t('common.refresh')}
          </Button>
        }
      />
      <div className="card">
        <div className="toolbar">
          <Tabs
            label={t('verifications.filterVerifications')}
            value={tab}
            onChange={setTab}
            items={[
              { value: 'pending', label: t('common.pending'), count: counts.pending },
              { value: 'approved', label: t('verifications.approved'), count: counts.approved },
              { value: 'rejected', label: t('verifications.rejected'), count: counts.rejected },
              { value: 'all', label: t('common.all'), count: counts.all },
            ]}
          />
          <SearchBox label={t('verifications.searchVerifications')} placeholder={t('verifications.searchOrganizerLegalName')} value={q} onChange={setQ} />
        </div>
        {loading && !data && <TableSkeleton />}
        {error && <EmptyState icon="x" title={t('verifications.couldntLoadVerifications')} body={errorMessage(error)} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />}
        {data && rows.length === 0 && (
          <EmptyState
            icon="verified"
            title={q ? t('verifications.noVerificationsMatch') : tab === 'pending' ? t('verifications.allCaughtUp') : t('verifications.nothingHere')}
            body={q ? t('verifications.tryDifferentSearch') : tab === 'pending' ? t('verifications.newSubmissionsShowUp') : t('verifications.verificationsAppearHereOnce')}
          />
        )}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush table--rows">
              <thead>
                <tr>
                  <th>{t('common.organizer')}</th>
                  <th>{t('verifications.legalName')}</th>
                  <th>{t('verifications.entity')}</th>
                  <th>{t('verifications.state')}</th>
                  <th>{t('verifications.contact')}</th>
                  <th className="num">{t('verifications.docs')}</th>
                  <th>{t('verifications.submitted')}</th>
                  <th>{t('common.status')}</th>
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
                        <span className="age-flag" title={t('verifications.waitingMoreThanStale', { STALE_HOURS })}>
                          {t('verifications.ageWaiting', { age: age(v.submittedAt) })}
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
  { id: 'blurry', get label() { return t('verifications.blurryId'); }, get text() { return t('verifications.photoGovernmentIdBlurry'); } },
  { id: 'mismatch', get label() { return t('verifications.nameMismatch'); }, get text() { return t('verifications.nameIdDoesntMatch'); } },
  { id: 'wrongdoc', get label() { return t('verifications.wrongDocumentType'); }, get text() { return t('verifications.businessDocumentUploadedIsnt'); } },
  { id: 'expired', get label() { return t('verifications.expiredId'); }, get text() { return t('verifications.governmentIdHasExpired'); } },
];

const LINK_TTL_MS = 5 * 60_000;
const DOC_SHORT: Record<string, string> = { get governmentIdFront() { return t('verifications.idFront'); }, get governmentIdBack() { return t('verifications.idBack'); }, get formationDocument() { return t('verifications.formationDoc'); }, get einLetter() { return t('verifications.einLetter'); } };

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
        <EmptyState icon="x" title={t('verifications.couldntLoadVerification')} body={errorMessage(error)} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />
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
    { id: 'name', label: t('verifications.nameIdMatchesContact'), hint: c ? c.fullName : undefined },
    { id: 'formation', label: t('verifications.formationDocumentMatchesLegal'), hint: b ? b.legalName : undefined },
    { id: 'address', label: t('verifications.businessAddressComplete'), hint: b ? (addressComplete ? t('verifications.allFieldsFilled') : t('verifications.someFieldsMissing')) : undefined },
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
          <Icon name="arrowLeft" size={16} /> {' '}{t('verifications.verifications')}
        </Link>
        {nextPending && (
          <Link to={`/verifications/${nextPending.organizerId}`} className="btn btn--secondary btn--sm">
            {t('verifications.nextPendingOrganizername', { organizerName: nextPending.organizerName })}{' '}<Icon name="arrowRight" size={16} />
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
            {b ? `${b.legalName} · ${entityLabel(b.entityType)}` : t('verifications.noBusinessDetails')}
            {v.submittedAt && <> {' '}{t('verifications.submittedAgo', { ago: ago(v.submittedAt) })}</>}
          </p>
        </div>
      </header>

      <div className="vreview__grid">
        <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
          <DocViewer v={v} loadedAt={loadedAt} refreshing={loading} onRefresh={reload} />

          <section className="card card--pad panel vr-biz">
            <div className="panel__head">
              <h3>{t('verifications.businessInformation')}</h3>
              <Icon name="building" size={18} className="muted" />
            </div>
            {b ? (
              <dl className="facts">
                <Fact label={t('verifications.legalName')}>{b.legalName}</Fact>
                <Fact label={t('verifications.doingBusiness')}>{b.dba}</Fact>
                <Fact label={t('verifications.entityType')}>{entityLabel(b.entityType)}</Fact>
                <Fact label="EIN">{b.ein ? <SecretValue value={b.ein} masked={maskEin(b.ein)!} label="EIN" /> : undefined}</Fact>
                <Fact label={t('verifications.formed')}>
                  {b.formationState}
                  {b.formationDate && <span className="muted"> · {shortDate(b.formationDate)}</span>}
                </Fact>
                <Fact label={t('verifications.address')} wide>
                  {b.address.line1}
                  {b.address.line2 && <>, {b.address.line2}</>}
                  <br />
                  {b.address.city}, {b.address.state} {b.address.postalCode}
                  <br />
                  {b.address.country}
                </Fact>
                <Fact label={t('verifications.businessPhone')}>
                  <a href={`tel:${b.phone}`}>{b.phone}</a>
                </Fact>
                <Fact label={t('verifications.businessEmail')}>
                  <a href={`mailto:${b.email}`}>{b.email}</a>
                </Fact>
                <Fact label={t('verifications.website')}>
                  {b.website && (
                    <a href={b.website} target="_blank" rel="noreferrer noopener">
                      {b.website.replace(/^https?:\/\//, '')}
                    </a>
                  )}
                </Fact>
                <Fact label={t('verifications.whatEventsTheyRun')} wide>
                  <span className="prewrap">{b.description}</span>
                </Fact>
              </dl>
            ) : (
              <p className="muted text-sm">{t('verifications.organizerHasntFilledTheir')}</p>
            )}
          </section>

          <section className="card card--pad panel vr-contact">
            <div className="panel__head">
              <h3>{t('verifications.contactPerson')}</h3>
              <Icon name="user" size={18} className="muted" />
            </div>
            {c ? (
              <dl className="facts">
                <Fact label={t('verifications.fullLegalName')}>{c.fullName}</Fact>
                <Fact label={t('verifications.role')}>{c.title}</Fact>
                <Fact label={t('common.email')}>
                  <a href={`mailto:${c.email}`}>{c.email}</a>
                </Fact>
                <Fact label={t('verifications.phone')}>
                  <a href={`tel:${c.phone}`}>{c.phone}</a>
                </Fact>
                <Fact label={t('verifications.dateBirth')}>
                  {shortDate(c.dateOfBirth)} <span className="muted">{t('verifications.yearssinceYearsOld', { yearsSince: yearsSince(c.dateOfBirth) })}</span>
                </Fact>
              </dl>
            ) : (
              <p className="muted text-sm">{t('verifications.noContactPerson')}</p>
            )}
          </section>
        </div>

        <aside className="stack vreview__side" style={{ '--gap': '20px' } as React.CSSProperties} aria-label={t('verifications.review')}>
          {v.status === 'pending' && (
            <section className="card card--pad panel vr-check">
              <div className="panel__head">
                <h3>{t('verifications.checklist')}</h3>
                <span className={`checkcount ${checked === checklist.length ? 'is-done' : ''}`}>
                  {t('verifications.checkedLength', { checked, length: checklist.length })}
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
                {t('verifications.ownReviewOnlyNothing')}
              </p>
            </section>
          )}

          <DecisionPanel v={v} checked={checked} total={checklist.length} confirm={confirm.ask} onDone={decided} />

          <section className="card card--pad panel vr-acct">
            <div className="panel__head">
              <h3>{t('verifications.organizerAccount')}</h3>
              <Link to={`/users?q=${encodeURIComponent(v.organizer.email)}`} className="text-sm">
                {t('verifications.viewUsers')}
              </Link>
            </div>
            <dl className="facts facts--one">
              <Fact label={t('common.email')}>
                <a href={`mailto:${v.organizer.email}`}>{v.organizer.email}</a>
              </Fact>
              <Fact label={t('verifications.joined')}>{shortDate(v.organizer.createdAt)}</Fact>
              <Fact label={t('common.events')}>{String(v.organizer.eventsCount)}</Fact>
            </dl>
          </section>

          <section className="card card--pad panel vr-hist">
            <div className="panel__head">
              <h3>{t('verifications.history')}</h3>
            </div>
            {v.history.length === 0 ? (
              <p className="muted text-sm">{t('verifications.noActivity')}</p>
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
  get pending() { return t('verifications.submittedReview'); },
  get approved() { return t('verifications.approved'); },
  get rejected() { return t('verifications.rejected'); },
  get unverified() { return t('verifications.resetNotVerified'); },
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
        {show ? t('verifications.hideLabel', { label }) : t('verifications.showLabel', { label })}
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
    <section className="card panel docviewer" aria-label={t('verifications.documents')}>
      <div className="panel__head panel__head--pad">
        <div>
          <h3>{t('verifications.documents')}</h3>
          <p className="muted text-xs">
            {t('verifications.lengthLength2UploadedPrivate', { length: present.length, length2: docs.length })}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={onRefresh} loading={refreshing}>
          {t('verifications.refreshLinks')}
        </Button>
      </div>

      {present.length === 0 ? (
        <div style={{ padding: '0 24px 24px' }}>
          <div className="cms__empty">{t('verifications.noDocumentsFileOrganizer')}</div>
        </div>
      ) : (
        <>
          <div className="doctabs" role="tablist" aria-label={t('verifications.documents')}>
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
                  <span className="doctab__meta">{d.link ? bytes(d.link.size) : d.required ? t('verifications.missingRequired') : t('verifications.notProvided')}</span>
                </span>
              </button>
            ))}
          </div>

          {expired && (
            <div style={{ padding: '0 20px' }}>
              <Alert tone="warning">
                <Icon name="clock" size={18} />
                <span>{t('verifications.theseLinksHaveExpired')}</span>
                <span className="spacer" />
                <Button size="sm" variant="secondary" onClick={onRefresh} loading={refreshing}>
                  {t('verifications.refreshLinks')}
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
                  <Icon name="lock" size={12} /> {expired ? t('verifications.linkExpired') : t('verifications.linkValidCeilMin', { ceil: Math.ceil(left / 60_000) })}
                </span>
                <a className="btn btn--ghost btn--sm" href={link.url} target="_blank" rel="noreferrer noopener">
                  <Icon name="external" size={16} /> {' '}{t('verifications.openNewTab')}
                </a>
              </div>
              <div className={`docpreview__stage ${isPdf ? 'is-pdf' : ''}`}>
                {failed[sel] ? (
                  <div className="docpreview__fail">
                    <Icon name="file" size={28} />
                    <p>{t('verifications.documentCouldntLoadLink')}</p>
                    <Button size="sm" onClick={onRefresh} loading={refreshing}>
                      {t('verifications.refreshLinks')}
                    </Button>
                  </div>
                ) : isPdf ? (
                  <object key={link.url} data={link.url} type="application/pdf" aria-label={`${cur!.label}: ${link.name}`}>
                    <div className="docpreview__fail">
                      <Icon name="file" size={28} />
                      <p>{t('verifications.browserCantShowPdfs')}</p>
                      <a className="btn btn--primary btn--sm" href={link.url} target="_blank" rel="noreferrer noopener">
                        {t('verifications.openPdfNewTab')}
                      </a>
                    </div>
                  </object>
                ) : (
                  <a href={link.url} target="_blank" rel="noreferrer noopener" className="docpreview__imglink" aria-label={t('verifications.openLabelFullSize', { label: cur!.label })}>
                    <img key={link.url} src={link.url} alt={t('verifications.labelUploadedOrganizer', { label: cur!.label })} onError={() => setFailed((f) => ({ ...f, [sel]: true }))} />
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
  const reasonError = reason.trim().length < 10 ? t('verifications.tellOrganizerWhatFix') : '';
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
        title: t('verifications.rejectName', { name }),
        body: (
          <>
            <p>{t('verifications.theyllGetEmailApp')}</p>
            <blockquote className="quote">{reason.trim()}</blockquote>
          </>
        ),
        confirmLabel: t('verifications.rejectNotify'),
        danger: true,
        run: async () => {
          await api.admin.decideVerification(v.organizerId, { decision: 'reject', reason: reason.trim(), internalNote: note.trim() || undefined });
          await onDone(t('verifications.askedChanges', { name }));
        },
      });
    } else {
      confirm({
        title: t('verifications.approveName', { name }),
        body: (
          <>
            <p>
              <strong>{name}</strong> {' '}{t('verifications.getsVerifiedBadgePublish')}
            </p>
            {checked < total && (
              <Alert tone="warning">
                <Icon name="help" size={18} />
                <span>
                  {t('verifications.checkedTotalChecklistItems', { checked, total })}
                </span>
              </Alert>
            )}
          </>
        ),
        confirmLabel: t('verifications.approveOrganizer'),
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
        <h3 id="decision-title">{t('verifications.decision')}</h3>
      </div>

      {!editing && (
        <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
          {v.status === 'unverified' ? (
            <p className="muted text-sm">{t('verifications.organizerHasntSubmittedTheir')}</p>
          ) : (
            <div className={`outcome outcome--${v.status}`}>
              <Icon name={v.status === 'approved' ? 'verified' : 'x'} size={20} />
              <div>
                <strong>{v.status === 'approved' ? t('verifications.approved') : t('verifications.rejected')}</strong>
                <div className="text-xs muted">
                  {v.reviewedAt ? dateTime(v.reviewedAt) : last ? dateTime(last.at) : ''}
                  {v.reviewedBy && <> · {v.reviewedBy}</>}
                </div>
              </div>
            </div>
          )}
          {v.rejectionReason && (
            <div>
              <div className="cms__label">{t('verifications.reasonSentOrganizer')}</div>
              <p className="text-sm prewrap">{v.rejectionReason}</p>
            </div>
          )}
          {v.internalNote && (
            <div className="internal-note">
              <div className="internal-note__label">
                <Icon name="lock" size={12} /> {' '}{t('verifications.internalNote')}
              </div>
              <p className="text-sm prewrap">{v.internalNote}</p>
            </div>
          )}
          {v.status !== 'unverified' && (
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
              {t('verifications.changeDecision')}
            </Button>
          )}
        </div>
      )}

      {editing && (
        <div className="stack" style={{ '--gap': '16px' } as React.CSSProperties}>
          <div className="dseg" role="radiogroup" aria-label={t('verifications.decision')}>
            {(['approve', 'reject'] as const).map((m) => (
              <label key={m} className={`dseg__opt dseg__opt--${m} ${mode === m ? 'is-on' : ''}`}>
                <input type="radio" name="decision" value={m} checked={mode === m} onChange={() => setMode(m)} />
                <Icon name={m === 'approve' ? 'check' : 'x'} size={16} />
                {m === 'approve' ? t('verifications.approve') : t('verifications.reject')}
              </label>
            ))}
          </div>

          {mode === 'approve' && !hasDocs && <Alert tone="warning">{t('verifications.thereNoDocumentsFile')}</Alert>}

          {mode === 'reject' && (
            <>
              <div>
                <div className="cms__label" id="templates-label">
                  {t('verifications.quickReasons')}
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
              <Field label={t('verifications.reasonOrganizer')} hint={t('verifications.sentEmailShownTheir', { length: reason.trim().length })} error={touched ? reasonError : undefined}>
                {(p) => (
                  <Textarea
                    {...p}
                    rows={4}
                    maxLength={1000}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    onBlur={() => reason && setTouched(true)}
                    placeholder={t('verifications.explainWhatsWrongWhat')}
                  />
                )}
              </Field>
            </>
          )}

          <Field label={t('verifications.internalNote')} optional hint={t('verifications.onlyAdminsSee')}>
            {(p) => <Textarea {...p} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('verifications.eGCheckedState')} />}
          </Field>

          <div className="row" style={{ gap: 8 }}>
            <Button variant={mode === 'reject' ? 'danger' : 'primary'} block onClick={submit} icon={mode === 'reject' ? 'x' : 'verified'}>
              {mode === 'reject' ? t('verifications.rejectRequestChanges') : t('verifications.approveOrganizer')}
            </Button>
            {v.status !== 'pending' && (
              <Button variant="ghost" onClick={() => setEditing(false)}>
                {t('common.cancel')}
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

