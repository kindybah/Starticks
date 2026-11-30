import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { validateAspect, type AdImage, type AspectRatioId, type CreativeVersion } from '@starticks/shared';
import { ASPECT_RATIOS, CTA_TYPES } from '../../i18n/shared';
import { Alert, Badge, Button, EmptyState, Field, Icon, LogoMark, Skeleton, Textarea, useAsync, useToast } from '@starticks/ui';
import { api } from '../../api';
import { useConfirm } from '../../components/bits';
import { age, dateTime } from '../../lib';
import { useLive } from '../../live';
import { AdsHead, CHANNEL_LABEL, ChannelMark, LoadError, NeedsPermission, useOrgNames, usePerms } from './common';
import { t } from '../../i18n';

type QueueItem = Awaited<ReturnType<typeof api.admin.ads.moderation>>[number];

const QUICK_REASONS = [
  { id: 'claims', get label() { return t('adsModeration.misleadingClaims'); }, get text() { return t('adsModeration.adMakesClaimsCant'); } },
  { id: 'quality', get label() { return t('adsModeration.imageQuality'); }, get text() { return t('adsModeration.imageBlurryStretchedBadly'); } },
  { id: 'text', get label() { return t('adsModeration.textImage'); }, get text() { return t('adsModeration.imageHasTooMuch'); } },
  { id: 'prohibited', get label() { return t('adsModeration.prohibitedContent'); }, get text() { return t('adsModeration.adIncludesContentAdvertising'); } },
  { id: 'details', get label() { return t('adsModeration.wrongEventDetails'); }, get text() { return t('adsModeration.dateVenuePriceAd'); } },
];

const ctaLabel = (id: string) => CTA_TYPES.find((c) => c.id === id)?.label ?? id;

export function AdsModeration() {
  const perms = usePerms();
  if (!perms.has('moderation'))
    return (
      <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
        <AdsHead title={t('common.creativeReview')} />
        <NeedsPermission perm="moderation" what={t('adsModeration.reviewingAdCreativesLimited')} />
      </div>
    );
  return <ModerationQueue />;
}

function ModerationQueue() {
  const toast = useToast();
  const live = useLive();
  const orgs = useOrgNames();
  const [params, setParams] = useSearchParams();
  const { data, error, reload } = useAsync(() => api.admin.ads.moderation(), []);
  const confirm = useConfirm();
  const queue = useMemo(() => [...(data ?? [])].sort((a, b) => (a.pending[0]?.createdAt ?? '').localeCompare(b.pending[0]?.createdAt ?? '')), [data]);
  const selectedId = params.get('id') ?? queue[0]?.campaign.id;
  const item = queue.find((q) => q.campaign.id === selectedId);

  const select = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('id', id);
    setParams(next, { replace: true });
  };
  const done = async (msg: string) => {
    toast(msg);
    reload();
    void live.reloadAds();
    const next = new URLSearchParams(params);
    next.delete('id');
    setParams(next, { replace: true });
  };

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <AdsHead title={t('common.creativeReview')} sub={t('adsModeration.paidCampaignsCreativeVersion')} />
      {error && <LoadError what={t('adsModeration.reviewQueue')} error={error} reload={reload} />}
      {!data && !error && <Skeleton h={420} />}
      {data && queue.length === 0 && (
        <div className="card">
          <EmptyState icon="check" title={t('adsModeration.nothingReview')} body={t('adsModeration.newCreativeVersionsOrganizers')} />
        </div>
      )}
      {data && queue.length > 0 && (
        <div className="modgrid">
          <nav className="card modqueue" aria-label={t('adsModeration.reviewQueue2')}>
            <div className="modqueue__head">
              <strong>{t('adsModeration.queue')}</strong> <span className="muted text-sm">{queue.length}</span>
            </div>
            <ul>
              {queue.map((q) => {
                const v = q.pending[q.pending.length - 1]!;
                const on = q.campaign.id === item?.campaign.id;
                return (
                  <li key={q.campaign.id}>
                    <button className={`modqueue__item ${on ? 'is-on' : ''}`} aria-current={on || undefined} onClick={() => select(q.campaign.id)}>
                      <span className="modqueue__title">{q.campaign.name}</span>
                      <span className="muted text-xs">{orgs.get(q.campaign.orgId)?.name ?? t('common.organizer')}</span>
                      <span className="modqueue__meta text-xs">
                        <Badge tone="warning">v{v.version}</Badge>
                        {q.live ? <span>{t('adsModeration.replacesVVersion', { version: q.live.version })}</span> : <span>{t('adsModeration.firstVersion')}</span>}
                        <span className="spacer" />
                        <span title={dateTime(v.createdAt)}>{age(v.createdAt)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
          {item ? <Review key={`${item.campaign.id}:${item.pending.map((p) => p.id).join()}`} item={item} org={orgs.get(item.campaign.orgId)?.name} confirm={confirm.ask} onDone={done} /> : <div className="card card--pad muted">{t('adsModeration.pickCampaignQueue')}</div>}
        </div>
      )}
      {confirm.node}
    </div>
  );
}

function Review({ item, org, confirm, onDone }: { item: QueueItem; org?: string; confirm: ReturnType<typeof useConfirm>['ask']; onDone: (msg: string) => Promise<void> }) {
  const c = item.campaign;
  const [pendingId, setPendingId] = useState(item.pending[item.pending.length - 1]!.id);
  const pending = item.pending.find((p) => p.id === pendingId)!;
  const liveV = item.live;
  const [mode, setMode] = useState<'approve' | 'reject'>('approve');
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    setReason('');
    setTouched(false);
  }, [pendingId]);
  const reasonError = reason.trim().length < 10 ? t('adsModeration.tellOrganizerWhatChange') : reason.trim().length > 500 ? t('adsModeration.keepUnder500Characters') : '';
  const pick = (text: string) => setReason((r) => (r.includes(text) ? r.replace(text, '').replace(/\n{2,}/g, '\n').trim() : r.trim() ? `${r.trim()}\n${text}` : text));
  const meta = c.channels.filter((x) => x.enabled && x.channel !== 'starticks');
  const imageIssues = (Object.keys(pending.images) as AspectRatioId[]).map((k) => (pending.images[k] ? validateAspect(k, pending.images[k]!) : null)).filter(Boolean) as string[];

  const submit = () => {
    if (mode === 'reject') {
      setTouched(true);
      if (reasonError) return;
      confirm({
        title: t('adsModeration.rejectVersionVersion', { version: pending.version }),
        body: (
          <>
            <p>
              {t('adsModeration.organizerSeesReasonSubmit')}{' '}
              {liveV ? t('adsModeration.versionVersionKeepsServing', { version: liveV.version }) : t('adsModeration.nothingHasBeenApproved')}
            </p>
            <blockquote className="quote">{reason.trim()}</blockquote>
          </>
        ),
        confirmLabel: t('adsModeration.rejectNotify'),
        danger: true,
        run: async () => {
          await api.admin.ads.review(c.id, { decision: 'reject', creativeId: pending.id, reason: reason.trim() });
          await onDone(t('adsModeration.versionRejected', { version: pending.version, org: org ?? t('adsModeration.organizer') }));
        },
      });
    } else {
      confirm({
        title: t('adsModeration.approveVersionVersion', { version: pending.version }),
        body: (
          <p>
            {t('adsModeration.versionVersionBecomesLive', { version: pending.version })}{meta.length ? ` and is sent to Meta for review on ${meta.map((x) => CHANNEL_LABEL[x.channel]).join(' and ')}` : ''}.
            {liveV ? t('adsModeration.versionVersionKeepsServing2', { version: liveV.version }) : ''}
          </p>
        ),
        confirmLabel: t('adsModeration.approveCreative'),
        run: async () => {
          await api.admin.ads.review(c.id, { decision: 'approve', creativeId: pending.id });
          await onDone(t('adsModeration.versionVersionApproved', { version: pending.version }));
        },
      });
    }
  };

  return (
    <div className="stack modreview" style={{ '--gap': '20px' } as React.CSSProperties}>
      <section className="card card--pad">
        <div className="modreview__head">
          <div>
            <h3>{c.name}</h3>
            <p className="muted text-sm">
              {org ?? t('common.organizer')} {' '}{t('adsModeration.eventtitleSubmittedCreatedbyDatetime', { eventTitle: c.eventTitle, createdBy: pending.createdBy, dateTime: dateTime(pending.createdAt) })}
            </p>
          </div>
          <Link to={`/ads/campaigns/${c.id}`} className="btn btn--secondary btn--sm">
            {t('adsModeration.campaignDetails')}
          </Link>
        </div>
        <div className="row text-sm" style={{ gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
          <span className="muted">{t('adsModeration.channels')}</span>
          {c.channels
            .filter((x) => x.enabled)
            .map((x) => (
              <span key={x.channel} className="row" style={{ gap: 4 }}>
                <ChannelMark channel={x.channel} size={18} /> {CHANNEL_LABEL[x.channel]}
              </span>
            ))}
          {item.pending.length > 1 && (
            <label className="row" style={{ gap: 6, marginLeft: 'auto' }}>
              <span className="muted">{t('adsModeration.pendingVersion')}</span>
              <select className="input input--sm" value={pendingId} onChange={(e) => setPendingId(e.target.value)}>
                {item.pending.map((p) => (
                  <option key={p.id} value={p.id}>
                    v{p.version}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {pending.note && (
          <div className="internal-note" style={{ marginTop: 12 }}>
            <div className="internal-note__label">{t('adsModeration.noteOrganizer')}</div>
            <p className="text-sm prewrap">{pending.note}</p>
          </div>
        )}
      </section>

      <section className="card panel" aria-labelledby="cmp-title">
        <div className="panel__head panel__head--pad">
          <h3 id="cmp-title">{liveV ? t('adsModeration.livePendingSideSide') : t('adsModeration.pendingVersion')}</h3>
          <span className="muted text-xs">{liveV ? t('adsModeration.changedFieldsHighlighted') : t('adsModeration.nothingApprovedSoNothing')}</span>
        </div>
        <Compare live={liveV} pending={pending} />
      </section>

      <section className="card card--pad panel" aria-labelledby="prev-title">
        <div className="panel__head">
          <div>
            <h3 id="prev-title">{t('adsModeration.previewsVersionVersion', { version: pending.version })}</h3>
            <p className="muted text-sm">{t('adsModeration.approximateMetaCropsAdds')}</p>
          </div>
        </div>
        {imageIssues.length > 0 && (
          <Alert tone="warning">
            <span>{imageIssues.join(' · ')}</span>
          </Alert>
        )}
        <div className="previews">
          <Preview title={t('adsModeration.starticksResults')} dims={pending.images.square}>
            <StarticksCard v={pending} />
          </Preview>
          <Preview title={t('adsModeration.facebookFeed')} dims={pending.images.square}>
            <FbFeed v={pending} />
          </Preview>
          <Preview title={t('adsModeration.instagramFeed')} dims={pending.images.portrait ?? pending.images.square}>
            <IgFeed v={pending} />
          </Preview>
          <Preview title={t('adsModeration.storiesReels')} dims={pending.images.vertical}>
            <Story v={pending} />
          </Preview>
        </div>
      </section>

      <section className="card card--pad panel decision" aria-labelledby="dec-title">
        <div className="panel__head">
          <h3 id="dec-title">{t('adsModeration.decision')}</h3>
        </div>
        <div className="stack" style={{ '--gap': '16px' } as React.CSSProperties}>
          <div className="dseg" role="radiogroup" aria-label={t('adsModeration.decision')}>
            {(['approve', 'reject'] as const).map((m) => (
              <label key={m} className={`dseg__opt dseg__opt--${m} ${mode === m ? 'is-on' : ''}`}>
                <input type="radio" name="decision" value={m} checked={mode === m} onChange={() => setMode(m)} />
                <Icon name={m === 'approve' ? 'check' : 'x'} size={16} />
                {m === 'approve' ? t('adsModeration.approve') : t('adsModeration.reject')}
              </label>
            ))}
          </div>
          {mode === 'reject' && (
            <>
              <div>
                <div className="cms__label" id="qr-label">
                  {t('adsModeration.quickReasons')}
                </div>
                <div className="pickrow" role="group" aria-labelledby="qr-label">
                  {QUICK_REASONS.map((t) => (
                    <button key={t.id} type="button" className="pick" aria-pressed={reason.includes(t.text)} onClick={() => pick(t.text)}>
                      {reason.includes(t.text) ? <Icon name="check" size={14} /> : <Icon name="plus" size={14} />}
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <Field label={t('adsModeration.reasonOrganizer')} hint={t('adsModeration.shownTheirCampaignLength', { length: reason.trim().length })} error={touched ? reasonError : undefined}>
                {(p) => <Textarea {...p} rows={4} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} onBlur={() => reason && setTouched(true)} placeholder={t('adsModeration.sayWhatChangeSo')} />}
              </Field>
            </>
          )}
          <Button variant={mode === 'reject' ? 'danger' : 'primary'} icon={mode === 'reject' ? 'x' : 'check'} onClick={submit}>
            {mode === 'reject' ? t('adsModeration.rejectVersionVersion2', { version: pending.version }) : t('adsModeration.approveVersionVersion2', { version: pending.version })}
          </Button>
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ compare */

function imgLabel(img?: AdImage) {
  return img ? `${img.width} × ${img.height}` : t('adsModeration.none');
}

function Compare({ live, pending }: { live?: CreativeVersion; pending: CreativeVersion }) {
  const rows: { label: string; a?: ReactNode; b: ReactNode; changed: boolean }[] = [
    { label: t('adsModeration.headline'), a: live?.headline, b: pending.headline, changed: live?.headline !== pending.headline },
    { label: t('adsModeration.adText'), a: live?.primaryText, b: pending.primaryText, changed: live?.primaryText !== pending.primaryText },
    { label: t('adsModeration.description'), a: live?.description ?? '—', b: pending.description ?? '—', changed: (live?.description ?? '') !== (pending.description ?? '') },
    { label: t('adsModeration.button'), a: live && ctaLabel(live.cta), b: ctaLabel(pending.cta), changed: live?.cta !== pending.cta },
    ...ASPECT_RATIOS.map((r) => ({
      label: r.label,
      a: live && <ImgCell img={live.images[r.id]} ratio={r.id} />,
      b: <ImgCell img={pending.images[r.id]} ratio={r.id} />,
      changed: JSON.stringify(live?.images[r.id] ?? null) !== JSON.stringify(pending.images[r.id] ?? null),
    })),
  ];
  return (
    <div className="table-scroll">
      <table className="table table--flush cmp">
        <thead>
          <tr>
            <th scope="col">{t('adsModeration.field')}</th>
            {live && <th scope="col">{t('adsModeration.liveVVersion', { version: live.version })}</th>}
            <th scope="col">{t('adsModeration.pendingVVersion', { version: pending.version })}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={live && r.changed ? 'cmp--changed' : ''}>
              <th scope="row">
                {r.label}
                {live && r.changed && <span className="cmp__flag">{t('adsModeration.changed')}</span>}
              </th>
              {live && <td className="cmp__live">{r.a}</td>}
              <td>{r.b}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ImgCell({ img, ratio }: { img?: AdImage; ratio: AspectRatioId }) {
  if (!img) return <span className="muted">{t('adsModeration.none')}</span>;
  const issue = validateAspect(ratio, img);
  return (
    <span className="imgcell">
      <AdImg img={img} ratio={ASPECT_RATIOS.find((r) => r.id === ratio)!.ratio} className="imgcell__thumb" />
      <span>
        <span className="mono text-xs">{imgLabel(img)}</span>
        {issue ? <span className="text-danger text-xs imgcell__issue">{issue}</span> : <span className="muted text-xs imgcell__issue">{t('adsModeration.sizeOk')}</span>}
        <a href={img.url} target="_blank" rel="noreferrer" className="text-xs">
          {t('adsModeration.openImage')}
        </a>
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------ previews */

/** Ad image in a fixed aspect box; shows the dimensions when the image can’t load. */
function AdImg({ img, ratio, className = '' }: { img?: AdImage; ratio: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [img?.url]);
  return (
    <div className={`adimg ${className}`} style={{ aspectRatio: String(ratio) }}>
      {img && !failed ? (
        <img src={img.url} alt="" onError={() => setFailed(true)} />
      ) : (
        <div className="adimg__fallback">
          <LogoMark size={24} onDark />
          <span>{img ? `${img.width} × ${img.height}` : t('adsModeration.noImage')}</span>
          {img && failed && <span className="adimg__err">{t('adsModeration.imageDidntLoad')}</span>}
        </div>
      )}
    </div>
  );
}

function Preview({ title, dims, children }: { title: string; dims?: AdImage; children: ReactNode }) {
  return (
    <figure className="preview">
      <div className="preview__frame">{children}</div>
      <figcaption>
        <strong>{title}</strong>
        <span className="muted mono text-xs">{dims ? `${dims.width} × ${dims.height}` : t('adsModeration.noImageFormat')}</span>
      </figcaption>
    </figure>
  );
}

function StarticksCard({ v }: { v: CreativeVersion }) {
  return (
    <div className="pv-stx">
      <AdImg img={v.images.square} ratio={16 / 10} />
      <div className="pv-stx__body">
        <span className="pv-stx__label">{t('adsModeration.sponsored')}</span>
        <strong className="pv-stx__title">{v.headline}</strong>
        <span className="pv-stx__text">{v.primaryText}</span>
      </div>
    </div>
  );
}

function FbFeed({ v }: { v: CreativeVersion }) {
  return (
    <div className="pv-fb">
      <div className="pv-head">
        <span className="pv-avatar">
          <LogoMark size={16} onDark />
        </span>
        <span>
          <strong>Starticks</strong>
          <span className="pv-sub">{t('adsModeration.sponsored')}</span>
        </span>
      </div>
      <p className="pv-fb__text">{v.primaryText}</p>
      <AdImg img={v.images.square} ratio={1} />
      <div className="pv-fb__link">
        <span>
          <span className="pv-sub">{t('adsModeration.starticksCom')}</span>
          <strong>{v.headline}</strong>
          {v.description && <span className="pv-sub">{v.description}</span>}
        </span>
        <span className="pv-cta">{ctaLabel(v.cta)}</span>
      </div>
    </div>
  );
}

function IgFeed({ v }: { v: CreativeVersion }) {
  return (
    <div className="pv-ig">
      <div className="pv-head">
        <span className="pv-avatar pv-avatar--ig">
          <LogoMark size={16} onDark />
        </span>
        <span>
          <strong>{t('adsModeration.starticks')}</strong>
          <span className="pv-sub">{t('adsModeration.sponsored')}</span>
        </span>
      </div>
      <AdImg img={v.images.portrait ?? v.images.square} ratio={v.images.portrait ? 0.8 : 1} />
      <div className="pv-ig__cta">
        {ctaLabel(v.cta)} <Icon name="chevronRight" size={14} />
      </div>
      <p className="pv-ig__text">
        <strong>{t('adsModeration.starticks')}</strong> {v.primaryText}
      </p>
    </div>
  );
}

function Story({ v }: { v: CreativeVersion }) {
  return (
    <div className="pv-story">
      <AdImg img={v.images.vertical} ratio={9 / 16} />
      <div className="pv-story__top">
        <span className="pv-avatar">
          <LogoMark size={14} onDark />
        </span>
        <strong>Starticks</strong>
        <span>{t('adsModeration.sponsored')}</span>
      </div>
      <div className="pv-story__bottom">
        <strong>{v.headline}</strong>
        <span className="pv-cta pv-cta--light">{ctaLabel(v.cta)}</span>
      </div>
    </div>
  );
}

