import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ASPECT_RATIOS, CTA_TYPES, validateAspect, type AdImage, type AspectRatioId, type CreativeVersion } from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Field, Icon, LogoMark, Skeleton, Textarea, useAsync, useToast } from '@starticks/ui';
import { api } from '../../api';
import { useConfirm } from '../../components/bits';
import { age, dateTime } from '../../lib';
import { useLive } from '../../live';
import { AdsHead, CHANNEL_LABEL, ChannelMark, LoadError, NeedsPermission, useOrgNames, usePerms } from './common';

type QueueItem = Awaited<ReturnType<typeof api.admin.ads.moderation>>[number];

const QUICK_REASONS = [
  { id: 'claims', label: 'Misleading claims', text: 'The ad makes claims we can’t verify, such as scarcity or prices that don’t match the event. Remove or correct them.' },
  { id: 'quality', label: 'Image quality', text: 'The image is blurry, stretched or badly cropped. Upload a sharp image at the recommended size.' },
  { id: 'text', label: 'Text in image', text: 'The image has too much text on it. Move the words into the headline or ad text.' },
  { id: 'prohibited', label: 'Prohibited content', text: 'The ad includes content our advertising policies don’t allow. Remove it and submit again.' },
  { id: 'details', label: 'Wrong event details', text: 'The date, venue or price in the ad doesn’t match the event page. Update the ad to match.' },
];

const ctaLabel = (id: string) => CTA_TYPES.find((c) => c.id === id)?.label ?? id;

export function AdsModeration() {
  const perms = usePerms();
  if (!perms.has('moderation'))
    return (
      <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
        <AdsHead title="Creative review" />
        <NeedsPermission perm="moderation" what="Reviewing ad creatives is limited to moderators." />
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
      <AdsHead title="Creative review" sub="Paid campaigns with a creative version waiting for Starticks review. The approved version keeps serving until a new one is approved." />
      {error && <LoadError what="the review queue" error={error} reload={reload} />}
      {!data && !error && <Skeleton h={420} />}
      {data && queue.length === 0 && (
        <div className="card">
          <EmptyState icon="check" title="Nothing to review" body="New creative versions from organizers appear here once their campaign is paid." />
        </div>
      )}
      {data && queue.length > 0 && (
        <div className="modgrid">
          <nav className="card modqueue" aria-label="Review queue">
            <div className="modqueue__head">
              <strong>Queue</strong> <span className="muted text-sm">{queue.length}</span>
            </div>
            <ul>
              {queue.map((q) => {
                const v = q.pending[q.pending.length - 1]!;
                const on = q.campaign.id === item?.campaign.id;
                return (
                  <li key={q.campaign.id}>
                    <button className={`modqueue__item ${on ? 'is-on' : ''}`} aria-current={on || undefined} onClick={() => select(q.campaign.id)}>
                      <span className="modqueue__title">{q.campaign.name}</span>
                      <span className="muted text-xs">{orgs.get(q.campaign.orgId)?.name ?? 'Organizer'}</span>
                      <span className="modqueue__meta text-xs">
                        <Badge tone="warning">v{v.version}</Badge>
                        {q.live ? <span>replaces v{q.live.version}</span> : <span>first version</span>}
                        <span className="spacer" />
                        <span title={dateTime(v.createdAt)}>{age(v.createdAt)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
          {item ? <Review key={`${item.campaign.id}:${item.pending.map((p) => p.id).join()}`} item={item} org={orgs.get(item.campaign.orgId)?.name} confirm={confirm.ask} onDone={done} /> : <div className="card card--pad muted">Pick a campaign from the queue.</div>}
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
  const reasonError = reason.trim().length < 10 ? 'Tell the organizer what to change (10+ characters)' : reason.trim().length > 500 ? 'Keep it under 500 characters' : '';
  const pick = (text: string) => setReason((r) => (r.includes(text) ? r.replace(text, '').replace(/\n{2,}/g, '\n').trim() : r.trim() ? `${r.trim()}\n${text}` : text));
  const meta = c.channels.filter((x) => x.enabled && x.channel !== 'starticks');
  const imageIssues = (Object.keys(pending.images) as AspectRatioId[]).map((k) => (pending.images[k] ? validateAspect(k, pending.images[k]!) : null)).filter(Boolean) as string[];

  const submit = () => {
    if (mode === 'reject') {
      setTouched(true);
      if (reasonError) return;
      confirm({
        title: `Reject version ${pending.version}?`,
        body: (
          <>
            <p>
              The organizer sees this reason and can submit a new version.{' '}
              {liveV ? `Version ${liveV.version} keeps serving meanwhile.` : 'Nothing has been approved yet, so the campaign moves to rejected and won’t deliver.'}
            </p>
            <blockquote className="quote">{reason.trim()}</blockquote>
          </>
        ),
        confirmLabel: 'Reject and notify',
        danger: true,
        run: async () => {
          await api.admin.ads.review(c.id, { decision: 'reject', creativeId: pending.id, reason: reason.trim() });
          await onDone(`Version ${pending.version} rejected. ${org ?? 'The organizer'} was told what to change.`);
        },
      });
    } else {
      confirm({
        title: `Approve version ${pending.version}?`,
        body: (
          <p>
            Version {pending.version} becomes the live creative on Starticks{meta.length ? ` and is sent to Meta for review on ${meta.map((x) => CHANNEL_LABEL[x.channel]).join(' and ')}` : ''}.
            {liveV ? ` Version ${liveV.version} keeps serving on Meta until Meta approves the new ads.` : ''}
          </p>
        ),
        confirmLabel: 'Approve creative',
        run: async () => {
          await api.admin.ads.review(c.id, { decision: 'approve', creativeId: pending.id });
          await onDone(`Version ${pending.version} approved`);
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
              {org ?? 'Organizer'} · {c.eventTitle} · submitted by {pending.createdBy} {dateTime(pending.createdAt)}
            </p>
          </div>
          <Link to={`/ads/campaigns/${c.id}`} className="btn btn--secondary btn--sm">
            Campaign details
          </Link>
        </div>
        <div className="row text-sm" style={{ gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
          <span className="muted">Channels:</span>
          {c.channels
            .filter((x) => x.enabled)
            .map((x) => (
              <span key={x.channel} className="row" style={{ gap: 4 }}>
                <ChannelMark channel={x.channel} size={18} /> {CHANNEL_LABEL[x.channel]}
              </span>
            ))}
          {item.pending.length > 1 && (
            <label className="row" style={{ gap: 6, marginLeft: 'auto' }}>
              <span className="muted">Pending version</span>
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
            <div className="internal-note__label">Note from the organizer</div>
            <p className="text-sm prewrap">{pending.note}</p>
          </div>
        )}
      </section>

      <section className="card panel" aria-labelledby="cmp-title">
        <div className="panel__head panel__head--pad">
          <h3 id="cmp-title">{liveV ? 'Live and pending side by side' : 'Pending version'}</h3>
          <span className="muted text-xs">{liveV ? 'Changed fields are highlighted' : 'Nothing approved yet, so nothing is serving'}</span>
        </div>
        <Compare live={liveV} pending={pending} />
      </section>

      <section className="card card--pad panel" aria-labelledby="prev-title">
        <div className="panel__head">
          <div>
            <h3 id="prev-title">Previews of version {pending.version}</h3>
            <p className="muted text-sm">Approximate. Meta crops and adds its own “Sponsored” label.</p>
          </div>
        </div>
        {imageIssues.length > 0 && (
          <Alert tone="warning">
            <span>{imageIssues.join(' · ')}</span>
          </Alert>
        )}
        <div className="previews">
          <Preview title="Starticks results" dims={pending.images.square}>
            <StarticksCard v={pending} />
          </Preview>
          <Preview title="Facebook feed" dims={pending.images.square}>
            <FbFeed v={pending} />
          </Preview>
          <Preview title="Instagram feed" dims={pending.images.portrait ?? pending.images.square}>
            <IgFeed v={pending} />
          </Preview>
          <Preview title="Stories and Reels" dims={pending.images.vertical}>
            <Story v={pending} />
          </Preview>
        </div>
      </section>

      <section className="card card--pad panel decision" aria-labelledby="dec-title">
        <div className="panel__head">
          <h3 id="dec-title">Decision</h3>
        </div>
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
          {mode === 'reject' && (
            <>
              <div>
                <div className="cms__label" id="qr-label">
                  Quick reasons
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
              <Field label="Reason for the organizer" hint={`Shown in their campaign · ${reason.trim().length}/500`} error={touched ? reasonError : undefined}>
                {(p) => <Textarea {...p} rows={4} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} onBlur={() => reason && setTouched(true)} placeholder="Say what to change so the next version can be approved" />}
              </Field>
            </>
          )}
          <Button variant={mode === 'reject' ? 'danger' : 'primary'} icon={mode === 'reject' ? 'x' : 'check'} onClick={submit}>
            {mode === 'reject' ? `Reject version ${pending.version}` : `Approve version ${pending.version}`}
          </Button>
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ compare */

function imgLabel(img?: AdImage) {
  return img ? `${img.width} × ${img.height}` : 'None';
}

function Compare({ live, pending }: { live?: CreativeVersion; pending: CreativeVersion }) {
  const rows: { label: string; a?: ReactNode; b: ReactNode; changed: boolean }[] = [
    { label: 'Headline', a: live?.headline, b: pending.headline, changed: live?.headline !== pending.headline },
    { label: 'Ad text', a: live?.primaryText, b: pending.primaryText, changed: live?.primaryText !== pending.primaryText },
    { label: 'Description', a: live?.description ?? '—', b: pending.description ?? '—', changed: (live?.description ?? '') !== (pending.description ?? '') },
    { label: 'Button', a: live && ctaLabel(live.cta), b: ctaLabel(pending.cta), changed: live?.cta !== pending.cta },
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
            <th scope="col">Field</th>
            {live && <th scope="col">Live · v{live.version}</th>}
            <th scope="col">Pending · v{pending.version}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={live && r.changed ? 'cmp--changed' : ''}>
              <th scope="row">
                {r.label}
                {live && r.changed && <span className="cmp__flag">Changed</span>}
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
  if (!img) return <span className="muted">None</span>;
  const issue = validateAspect(ratio, img);
  return (
    <span className="imgcell">
      <AdImg img={img} ratio={ASPECT_RATIOS.find((r) => r.id === ratio)!.ratio} className="imgcell__thumb" />
      <span>
        <span className="mono text-xs">{imgLabel(img)}</span>
        {issue ? <span className="text-danger text-xs imgcell__issue">{issue}</span> : <span className="muted text-xs imgcell__issue">Size OK</span>}
        <a href={img.url} target="_blank" rel="noreferrer" className="text-xs">
          Open image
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
          <span>{img ? `${img.width} × ${img.height}` : 'No image'}</span>
          {img && failed && <span className="adimg__err">Image didn’t load</span>}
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
        <span className="muted mono text-xs">{dims ? `${dims.width} × ${dims.height}` : 'No image for this format'}</span>
      </figcaption>
    </figure>
  );
}

function StarticksCard({ v }: { v: CreativeVersion }) {
  return (
    <div className="pv-stx">
      <AdImg img={v.images.square} ratio={16 / 10} />
      <div className="pv-stx__body">
        <span className="pv-stx__label">Sponsored</span>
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
          <span className="pv-sub">Sponsored</span>
        </span>
      </div>
      <p className="pv-fb__text">{v.primaryText}</p>
      <AdImg img={v.images.square} ratio={1} />
      <div className="pv-fb__link">
        <span>
          <span className="pv-sub">STARTICKS.COM</span>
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
          <strong>starticks</strong>
          <span className="pv-sub">Sponsored</span>
        </span>
      </div>
      <AdImg img={v.images.portrait ?? v.images.square} ratio={v.images.portrait ? 0.8 : 1} />
      <div className="pv-ig__cta">
        {ctaLabel(v.cta)} <Icon name="chevronRight" size={14} />
      </div>
      <p className="pv-ig__text">
        <strong>starticks</strong> {v.primaryText}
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
        <span>Sponsored</span>
      </div>
      <div className="pv-story__bottom">
        <strong>{v.headline}</strong>
        <span className="pv-cta pv-cta--light">{ctaLabel(v.cta)}</span>
      </div>
    </div>
  );
}

