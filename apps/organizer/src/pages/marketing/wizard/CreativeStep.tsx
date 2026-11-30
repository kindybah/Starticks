import { useRef, useState, type DragEvent } from 'react';
import { ApiError } from '@starticks/client';
import { validateAspect, type AdImage, type AspectRatioId, type CtaType } from '@starticks/shared';
import { ASPECT_RATIOS, CTA_TYPES } from '../../../i18n/shared';
import { Button, Field, Icon, Input, Select, Spinner, Textarea, cx, useToast } from '@starticks/ui';
import { api } from '../../../api';
import { displayUrl } from '../../../lib';
import { AdPreviews, type PreviewKind } from './Previews';
import type { Draft } from './model';
import { Panel, gap, type StepProps } from './ui';
import { t } from '../../../i18n';

/** Reads an image's real pixel size in the browser. */
export function measure(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error(t('creativeStep.couldntReadImage')));
    img.src = src;
  });
}

export function previewKinds(d: Draft, allowed: StepProps['ctx']['allowed']): PreviewKind[] {
  const fb = d.facebook.enabled && allowed.facebook;
  const ig = d.instagram.enabled && allowed.instagram;
  const k: PreviewKind[] = [];
  if (d.starticks.enabled && allowed.starticks) k.push('starticks');
  if (fb && d.facebook.positions.includes('feed')) k.push('facebook');
  if (ig && d.instagram.positions.includes('feed')) k.push('instagram');
  if ((fb && d.facebook.positions.some((p) => p !== 'feed')) || (ig && d.instagram.positions.some((p) => p !== 'feed'))) k.push('story');
  return k.length ? k : ['starticks'];
}

export function CreativeStep({ draft, update, issues, ctx, previewInline }: StepProps & { previewInline?: boolean }) {
  const toast = useToast();
  const c = draft.creative;
  const set = (patch: Partial<Draft['creative']>) => update({ creative: { ...c, ...patch } });
  const [importing, setImporting] = useState(false);
  const [importNote, setImportNote] = useState('');
  const fb = draft.facebook.enabled && ctx.allowed.facebook;
  const ig = draft.instagram.enabled && ctx.allowed.instagram;
  const meta = fb || ig;
  const vertical = (fb && draft.facebook.positions.some((p) => p !== 'feed')) || (ig && draft.instagram.positions.some((p) => p !== 'feed'));

  async function importListing() {
    if (!draft.eventId) return;
    setImporting(true);
    setImportNote('');
    try {
      const r = await api.organizer.ads.importEvent(draft.eventId);
      const next: Partial<Draft['creative']> = { headline: r.headline.slice(0, 40), primaryText: r.primaryText.slice(0, 500) };
      if (CTA_TYPES.some((x) => x.id === r.cta)) next.cta = r.cta as CtaType;
      let note = t('creativeStep.titleSummaryImportedEvent');
      if (r.imageUrl) {
        try {
          const size = await measure(displayUrl(r.imageUrl)!);
          const fit = ASPECT_RATIOS.find((a) => !validateAspect(a.id, size));
          if (fit) {
            next.images = { ...c.images, [fit.id]: { url: r.imageUrl, ...size } };
            note = t('creativeStep.titleSummaryCoverImported', { toLowerCase: fit.label.toLowerCase() });
          } else note = t('creativeStep.titleSummaryImportedCover', { width: size.width, height: size.height });
        } catch {
          note = t('creativeStep.titleSummaryImportedCouldnt');
        }
      }
      set(next);
      setImportNote(note);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('creativeStep.couldntImportListing'), 'error');
    } finally {
      setImporting(false);
    }
  }

  const need = (id: AspectRatioId): 'required' | 'either' | 'optional' => {
    if (id === 'vertical') return vertical && !c.images.vertical ? 'required' : 'optional';
    if (meta && !c.images.square && !c.images.portrait) return 'either';
    return 'optional';
  };

  return (
    <>
      <Panel title={t('creativeStep.createAd')} sub={t('creativeStep.keepShortSpecificWhat')} id="wz-creative">
        <div className="wz-import">
          <Button variant="secondary" size="sm" icon="download" loading={importing} disabled={!draft.eventId} onClick={importListing}>
            {t('creativeStep.importEventListing')}
          </Button>
          {importNote && (
            <span className="text-xs muted" role="status">
              {importNote}
            </span>
          )}
        </div>
        <Field label={t('common.headline')} error={issues['creative.headline']} hint={`${c.headline.length}/40`}>
          {(p) => <Input {...p} maxLength={40} value={c.headline} placeholder={t('creativeStep.eGJazzWater')} onChange={(e) => set({ headline: e.target.value })} />}
        </Field>
        <Field label={t('creativeStep.primaryText')} error={issues['creative.primaryText']} hint={t('creativeStep.length500First125', { length: c.primaryText.length })}>
          {(p) => <Textarea {...p} rows={4} style={{ minHeight: 100 }} maxLength={500} value={c.primaryText} onChange={(e) => set({ primaryText: e.target.value })} />}
        </Field>
        <div className="grid2">
          <Field label={t('creativeStep.description')} optional error={issues['creative.description']} hint={t('creativeStep.length60ShownUnder', { length: c.description.length })}>
            {(p) => <Input {...p} maxLength={60} value={c.description} onChange={(e) => set({ description: e.target.value })} />}
          </Field>
          <Field label={t('common.button')} error={issues['creative.cta']}>
            {(p) => (
              <Select {...p} value={c.cta} onChange={(e) => set({ cta: e.target.value as CtaType })}>
                {CTA_TYPES.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      </Panel>

      <Panel title={t('creativeStep.images')} sub={t('creativeStep.useSamePictureCropped')} id="wz-images">
        {vertical && !c.images.vertical && (
          <div className="alert alert--warning wz-vwarn">
            <Icon name="image" size={18} />
            <span className="spacer">
              <strong>{t('creativeStep.storiesReelsNeedVertical')}</strong> {t('creativeStep.uploadOneBelowTurn')}
            </span>
            <button
              type="button"
              className="linkbtn nowrap"
              onClick={() => update({ facebook: { ...draft.facebook, positions: ['feed'] }, instagram: { ...draft.instagram, positions: ['feed'] } })}
            >
              {t('creativeStep.turnOffStoriesReels')}
            </button>
          </div>
        )}
        <div className="imgslots">
          {ASPECT_RATIOS.map((a) => (
            <ImageSlot
              key={a.id}
              id={a.id}
              label={a.label}
              use={a.use}
              ratio={a.ratio}
              img={c.images[a.id]}
              need={need(a.id)}
              error={issues[`creative.images.${a.id}`]}
              onChange={(img) =>
                // Functional update: several uploads can finish at once.
                update((d) => {
                  const images = { ...d.creative.images };
                  if (img) images[a.id] = img;
                  else delete images[a.id];
                  return { creative: { ...d.creative, images } };
                })
              }
            />
          ))}
        </div>
      </Panel>

      {previewInline && (
        <section className="card panel wz-inline-preview" aria-label={t('creativeStep.adPreview')}>
          <header>
            <h2>{t('common.preview')}</h2>
          </header>
          <AdPreviews c={c} event={ctx.event} organizer={ctx.organizer} kinds={previewKinds(draft, ctx.allowed)} />
        </section>
      )}
    </>
  );
}

function ImageSlot({ id, label, use, ratio, img, need, error, onChange }: { id: AspectRatioId; label: string; use: string; ratio: number; img?: AdImage; need: 'required' | 'either' | 'optional'; error?: string; onChange: (img?: AdImage) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [drag, setDrag] = useState(false);
  const [broken, setBroken] = useState(false);
  const shown = err || error;
  const errId = `img-${id}-err`;

  async function upload(file?: File) {
    if (!file) return;
    setErr('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return setErr(t('common.useJpgPngWebp'));
    if (file.size > 5 * 1024 * 1024) return setErr(t('common.imageOver5Mb'));
    const local = URL.createObjectURL(file);
    try {
      const size = await measure(local);
      const bad = validateAspect(id, size);
      if (bad) return setErr(bad);
      setBusy(true);
      const url = await api.uploadAvatar(file);
      setBroken(false);
      onChange({ url, ...size });
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('common.uploadFailedTryAgain'));
    } finally {
      URL.revokeObjectURL(local);
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    void upload(e.dataTransfer.files[0]);
  };

  return (
    <div className={cx('imgslot', shown && 'has-error')}>
      <div className="imgslot__head">
        <strong>{label}</strong>
        {need === 'required' && <span className="wz-tag wz-tag--warn">{t('creativeStep.needed')}</span>}
        {need === 'either' && <span className="wz-tag wz-tag--warn">{t('creativeStep.portrait')}</span>}
        <span className="text-xs muted imgslot__use">{use}</span>
      </div>
      <div
        className={cx('imgslot__frame', drag && 'is-drag')}
        style={{ aspectRatio: `${ratio}` }}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
      >
        {busy ? (
          <Spinner label={t('creativeStep.uploading')} />
        ) : img ? (
          broken ? (
            <span className="imgslot__empty">
              <Icon name="image" size={20} />
              <span className="text-xs">
                {img.width}×{img.height}
                <br />
                {t('creativeStep.previewUnavailable')}
              </span>
            </span>
          ) : (
            <img src={displayUrl(img.url)} alt={t('creativeStep.labelAdImage', { label })} onError={() => setBroken(true)} />
          )
        ) : (
          <button type="button" className="imgslot__empty imgslot__pick" onClick={() => input.current?.click()} aria-describedby={shown ? errId : undefined}>
            <Icon name="upload" size={20} />
            <span className="text-xs">{t('creativeStep.uploadSplit', { split: label.split(' ')[1] })}</span>
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-label={t('creativeStep.uploadLabelImage', { label })} onChange={(e) => void upload(e.target.files?.[0])} />
      {img && !busy && (
        <div className="imgslot__actions">
          <button type="button" className="linkbtn text-xs" onClick={() => input.current?.click()} aria-label={t('creativeStep.replaceLabelImage', { label })}>
            {t('common.replace')}
          </button>
          <button type="button" className="linkbtn text-xs imgslot__remove" onClick={() => onChange(undefined)} aria-label={t('creativeStep.removeLabelImage', { label })}>
            {t('common.remove')}
          </button>
        </div>
      )}
      {shown && (
        <span className="field__error" id={errId} role="alert">
          {shown}
        </span>
      )}
    </div>
  );
}

