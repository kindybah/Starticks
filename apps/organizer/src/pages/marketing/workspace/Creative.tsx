import { useRef, useState } from 'react';
import { Alert, Button, Field, Icon, Input, Select, Textarea, useToast } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import { CreativeInput, changedVariable, validateAspect, type AdImage, type AspectRatioId, type CreativeVersion, type CtaType } from '@starticks/shared';
import { ASPECT_RATIOS, CTA_TYPES } from '../../../i18n/shared';
import { api } from '../../../api';
import { useAuth } from '../../../auth';
import { displayUrl } from '../../../lib';
import { AdPreviews } from './AdPreviews';
import { dateTime, errMsg } from './format';
import { SectionCard, StatusBadge } from './ui';
import { t } from '../../../i18n';

const REVIEW = {
  pending: {
    get label() { return t('common.review'); },
    tone: 'brand' as const,
    icon: 'clock' as const,
  },
  approved: {
    get label() { return t('common.approved'); },
    tone: 'success' as const,
    icon: 'check' as const,
  },
  rejected: { get label() { return t('common.rejected'); }, tone: 'danger' as const, icon: 'x' as const },
};

export function CreativeTab({ view, onChange }: { view: CampaignView; onChange: () => void }) {
  const c = view.campaign;
  const { user } = useAuth();
  const versions = [...c.creatives].sort((a, b) => b.version - a.version);
  const [selected, setSelected] = useState<string>(c.liveCreativeId ?? versions[0]?.id ?? '');
  const [composing, setComposing] = useState(false);
  const sel = c.creatives.find((x) => x.id === selected) ?? versions[0];
  const showMeta = c.channels.some((x) => x.enabled && x.channel !== 'starticks');
  const closed = c.status === 'ended' || c.status === 'canceled';
  const organizer = user?.organizerName ?? 'you';

  return (
    <div className="ws-creative ws-tab">
      <SectionCard
        title={t('creative.versions')}
        id="cr-versions"
        sub={t('creative.everyEditNewVersion')}
        action={
          !closed && !composing ? (
            <Button size="sm" icon="plus" onClick={() => setComposing(true)}>
              {t('creative.newVersion')}
            </Button>
          ) : undefined
        }
      >
        <ul className="ws-versions" role="listbox" aria-label={t('creative.creativeVersions')}>
          {versions.map((v) => {
            const r = REVIEW[v.review];
            const live = v.id === c.liveCreativeId;
            return (
              <li key={v.id}>
                <button role="option" aria-selected={v.id === sel?.id} className="ws-version" onClick={() => setSelected(v.id)}>
                  <span className="ws-version__top">
                    <strong>{t('creative.versionVersion', { version: v.version })}</strong>
                    {live && <span className="ws-live">{t('creative.liveNow')}</span>}
                    <span className="spacer" />
                    <StatusBadge tone={r.tone} icon={r.icon}>
                      {r.label}
                    </StatusBadge>
                  </span>
                  <span className="ws-version__headline truncate">{v.headline}</span>
                  <span className="muted text-xs">
                    {dateTime(v.createdAt)}
                    {v.note ? ` · ${v.note}` : ''}
                  </span>
                  {v.review === 'rejected' && v.reviewReason && <span className="ws-version__reason">{t('creative.whyReviewreason', { reviewReason: v.reviewReason })}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        {versions.some((v) => v.review === 'pending') && c.liveCreativeId && <p className="text-xs muted ws-foot">{t('creative.approvedVersionKeepsRunning')}</p>}
      </SectionCard>

      <div className="stack" style={{ '--gap': '20px', minWidth: 0 } as React.CSSProperties}>
        {composing && (
          <NewVersion
            base={versions[0]!}
            campaignId={c.id}
            hasLive={!!c.liveCreativeId}
            needsVertical={c.channels.some((x) => x.enabled && x.channel !== 'starticks' && x.positions.some((p) => p === 'story' || p === 'reels'))}
            needsFeed={showMeta}
            eventTitle={c.eventTitle}
            organizer={organizer}
            onCancel={() => setComposing(false)}
            onDone={(id) => {
              setComposing(false);
              setSelected(id);
              onChange();
            }}
          />
        )}
        {sel && !composing && (
          <SectionCard title={t('creative.versionVersionPreview', { version: sel.version })} id="cr-prev" sub={sel.id === c.liveCreativeId ? t('creative.versionPeopleSeeNow') : REVIEW[sel.review].label}>
            <AdPreviews creative={sel} eventTitle={c.eventTitle} organizer={organizer} seed={c.id} showMeta={showMeta} />
          </SectionCard>
        )}
      </div>
    </div>
  );
}

type Images = Partial<Record<AspectRatioId, AdImage>>;

function readSize(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(t('creative.fileIsntImageRead')));
    };
    img.src = url;
  });
}

function NewVersion({
  base,
  campaignId,
  hasLive,
  needsVertical,
  needsFeed,
  eventTitle,
  organizer,
  onCancel,
  onDone,
}: {
  base: CreativeVersion;
  campaignId: string;
  hasLive: boolean;
  needsVertical: boolean;
  needsFeed: boolean;
  eventTitle: string;
  organizer: string;
  onCancel: () => void;
  onDone: (id: string) => void;
}) {
  const toast = useToast();
  const [headline, setHeadline] = useState(base.headline);
  const [primaryText, setPrimaryText] = useState(base.primaryText);
  const [description, setDescription] = useState(base.description ?? '');
  const [cta, setCta] = useState<CtaType>(base.cta);
  const [images, setImages] = useState<Images>({ ...base.images });
  const [note, setNote] = useState('');
  const [imgErr, setImgErr] = useState<Partial<Record<AspectRatioId, string>>>({});
  const [uploading, setUploading] = useState<AspectRatioId | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState('');
  const inputs = useRef<Partial<Record<AspectRatioId, HTMLInputElement | null>>>({});

  const pick = async (id: AspectRatioId, file?: File) => {
    if (!file) return;
    setImgErr((e) => ({ ...e, [id]: undefined }));
    try {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error(t('common.useJpgPngWebp'));
      if (file.size > 5 * 1024 * 1024) throw new Error(t('creative.keepImagesUnder5'));
      const size = await readSize(file);
      const bad = validateAspect(id, size);
      if (bad) throw new Error(bad);
      setUploading(id);
      const url = await api.uploadAvatar(file);
      setImages((im) => ({ ...im, [id]: { url, ...size } }));
    } catch (e) {
      setImgErr((x) => ({
        ...x,
        [id]: errMsg(e, t('common.uploadFailedTryAgain')),
      }));
    } finally {
      setUploading(null);
      const el = inputs.current[id];
      if (el) el.value = '';
    }
  };

  const draft = {
    headline,
    primaryText,
    description,
    cta,
    images,
    note: note || undefined,
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr('');
    const parsed = CreativeInput.safeParse(draft);
    const errs: Record<string, string> = {};
    if (!parsed.success) for (const i of parsed.error.issues) errs[i.path.join('.')] ??= i.message;
    if (needsFeed && !images.square && !images.portrait) errs['images.square'] = t('creative.facebookInstagramFeedsNeed');
    if (needsVertical && !images.vertical) errs['images.vertical'] = t('creative.storiesReelsNeedVertical');
    setErrors(errs);
    if (Object.keys(errs).length || !parsed.success) return;
    if (changedVariable(base, parsed.data) === null) {
      setFormErr(`${t('creative.nothingHasChangedVersion')} ` + base.version + '. Change something to create a new version.');
      return;
    }
    setBusy(true);
    try {
      const next = await api.organizer.ads.addCreative(campaignId, parsed.data);
      const v = next.creatives[next.creatives.length - 1]!;
      toast(hasLive ? t('creative.versionVersionSentReview', { version: v.version }) : t('creative.versionVersionSentReview2', { version: v.version }));
      onDone(v.id);
    } catch (err) {
      setFormErr(errMsg(err));
      setBusy(false);
    }
  };

  return (
    <SectionCard title={t('creative.newVersionBasedVersion', { version: base.version })} id="cr-new" sub={t('creative.goesReviewAgainUntil')}>
      <form className="ws-newcr" onSubmit={submit} noValidate>
        <div className="stack" style={{ '--gap': '14px', minWidth: 0 } as React.CSSProperties}>
          <Field label={t('common.headline')} hint={`${headline.length}/40`} error={errors.headline}>
            {(p) => <Input {...p} value={headline} maxLength={40} onChange={(e) => setHeadline(e.target.value)} />}
          </Field>
          <Field label={t('creative.adText')} hint={`${primaryText.length}/500`} error={errors.primaryText}>
            {(p) => <Textarea {...p} rows={4} value={primaryText} maxLength={500} onChange={(e) => setPrimaryText(e.target.value)} />}
          </Field>
          <Field label={t('creative.linkDescription')} optional hint={t('creative.shownUnderHeadlineFacebook')} error={errors.description}>
            {(p) => <Input {...p} value={description} maxLength={60} onChange={(e) => setDescription(e.target.value)} />}
          </Field>
          <Field label={t('common.button')} error={errors.cta}>
            {(p) => (
              <Select {...p} value={cta} onChange={(e) => setCta(e.target.value as CtaType)}>
                {CTA_TYPES.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <fieldset className="ws-imgs">
            <legend className="field__label">{t('creative.images')}</legend>
            {ASPECT_RATIOS.map((a) => {
              const img = images[a.id];
              const err = imgErr[a.id] ?? errors[`images.${a.id}`];
              const inputId = `img-${a.id}`;
              return (
                <div key={a.id} className={`ws-img ${err ? 'ws-img--err' : ''}`}>
                  <div className="ws-img__thumb" style={{ width: Math.round(48 * a.ratio) }}>
                    {img ? <img src={displayUrl(img.url)} alt="" onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')} /> : <Icon name="image" size={18} />}
                  </div>
                  <div className="ws-img__main">
                    <strong className="text-sm">{a.label}</strong>
                    <span className="muted text-xs">
                      {t('creative.useLeastMinwidthPx', { use: a.use, minWidth: a.minWidth })}{img ? ` · ${img.width}×${img.height}` : ''}
                    </span>
                    {err && (
                      <span className="field__error" role="alert">
                        {err}
                      </span>
                    )}
                  </div>
                  <div className="ws-img__actions">
                    <input
                      ref={(el) => {
                        inputs.current[a.id] = el;
                      }}
                      id={inputId}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      onChange={(e) => pick(a.id, e.target.files?.[0])}
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      icon="upload"
                      loading={uploading === a.id}
                      onClick={() => inputs.current[a.id]?.click()}
                      aria-label={t(img ? 'creative.replaceImage' : 'creative.uploadImage', { label: a.label })}
                    >
                      {img ? t('common.replace') : t('common.upload')}
                    </Button>
                    {img && <Button size="sm" variant="ghost" icon="trash" aria-label={t('creative.removeLabelImage', { label: a.label })} onClick={() => setImages((im) => ({ ...im, [a.id]: undefined }))} />}
                  </div>
                </div>
              );
            })}
          </fieldset>
          <Field label={t('creative.noteReviewers')} optional hint={t('creative.whatChangedWhy')}>
            {(p) => <Input {...p} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}
          </Field>
          {formErr && <Alert tone="error">{formErr}</Alert>}
          <div className="row" style={{ '--gap': '8px', flexWrap: 'wrap' } as React.CSSProperties}>
            <Button type="submit" loading={busy}>
              {t('creative.sendReview')}
            </Button>
            <Button variant="ghost" onClick={onCancel} disabled={busy}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
        <div className="ws-newcr__preview">
          <span className="field__label">{t('common.livePreview')}</span>
          <AdPreviews creative={{ ...draft, images }} eventTitle={eventTitle} organizer={organizer} seed={campaignId} showMeta={needsFeed} compact />
        </div>
      </form>
    </SectionCard>
  );
}
