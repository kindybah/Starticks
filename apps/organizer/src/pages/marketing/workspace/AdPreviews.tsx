import { useState } from 'react';
import { Cover, LogoMark } from '@starticks/ui';
import { type CreativeInput } from '@starticks/shared';
import { CTA_TYPES } from '../../../i18n/shared';
import { displayUrl } from '../../../lib';
import { t } from '../../../i18n';

const ctaLabel = (id: string) => CTA_TYPES.find((c) => c.id === id)?.label ?? t('adPreviews.learnMore');
type Cr = Pick<CreativeInput, 'headline' | 'primaryText' | 'description' | 'cta' | 'images'>;
type Kind = 'starticks' | 'facebook' | 'instagram' | 'story';
const KINDS: { id: Kind; label: string }[] = [
  { id: 'starticks', get label() { return t('adPreviews.starticksCard'); } },
  { id: 'facebook', get label() { return t('adPreviews.facebookFeed'); } },
  { id: 'instagram', get label() { return t('adPreviews.instagramFeed'); } },
  { id: 'story', get label() { return t('adPreviews.storiesReels916'); } },
];

function Img({ src, ratio, seed, label }: { src?: string; ratio: string; seed: string; label: string }) {
  return <Cover src={src ? displayUrl(src) : undefined} alt={label} seed={seed} ratio={ratio} />;
}

/** Visual previews of one creative version on each surface. Approximate: Meta renders the final ad. */
export function AdPreviews({ creative, eventTitle, organizer, seed, showMeta, compact }: { creative: Cr; eventTitle: string; organizer: string; seed: string; showMeta: boolean; compact?: boolean }) {
  const kinds = showMeta ? KINDS : KINDS.slice(0, 1);
  const [kind, setKind] = useState<Kind>('starticks');
  const feed = creative.images.square ?? creative.images.portrait;
  const feedRatio = creative.images.square ? '1 / 1' : '4 / 5';
  const vertical = creative.images.vertical;
  const cta = ctaLabel(creative.cta);
  const shown = compact ? [kinds.find((k) => k.id === kind) ?? kinds[0]!] : kinds;

  return (
    <div className="ws-previews">
      {compact && kinds.length > 1 && (
        <div className="ws-seg ws-seg--wrap" role="radiogroup" aria-label={t('adPreviews.previewSurface')}>
          {kinds.map((k) => (
            <button key={k.id} role="radio" aria-checked={kind === k.id} className="ws-seg__opt" onClick={() => setKind(k.id)}>
              {k.label}
            </button>
          ))}
        </div>
      )}
      <div className={compact ? 'ws-previews__one' : 'ws-previews__grid'}>
        {shown.map((k) => (
          <figure key={k.id} className="ws-prev">
            {!compact && <figcaption className="ws-prev__cap">{k.label}</figcaption>}
            {k.id === 'starticks' && (
              <div className="ws-mock ws-mock--stx">
                <Img src={feed?.url} ratio="2 / 1" seed={seed} label={t('adPreviews.adImage')} />
                <div className="ws-mock__body">
                  <div className="ws-mock__titlerow">
                    <strong className="ws-mock__title">{creative.headline || eventTitle}</strong>
                    <span className="ws-sponsored">{t('common.sponsored')}</span>
                  </div>
                  <p className="ws-mock__text">{creative.primaryText}</p>
                  <span className="ws-mock__cta">{cta}</span>
                </div>
              </div>
            )}
            {k.id === 'facebook' && (
              <div className="ws-mock ws-mock--fb">
                <div className="ws-mock__head">
                  <span className="ws-mock__avatar">
                    <LogoMark size={20} />
                  </span>
                  <span className="ws-mock__who">
                    <strong>Starticks</strong>
                    <span>{t('adPreviews.sponsoredPresentedOrganizer', { organizer })}</span>
                  </span>
                </div>
                <p className="ws-mock__text ws-mock__text--pad">{creative.primaryText}</p>
                <Img src={feed?.url} ratio={feedRatio} seed={seed} label={t('adPreviews.adImage')} />
                <div className="ws-mock__linkbar">
                  <span className="ws-mock__link">
                    <span className="ws-mock__domain">{t('adPreviews.starticksCom')}</span>
                    <strong>{creative.headline}</strong>
                    {creative.description && <span className="ws-mock__desc">{creative.description}</span>}
                  </span>
                  <span className="ws-mock__btn">{cta}</span>
                </div>
              </div>
            )}
            {k.id === 'instagram' && (
              <div className="ws-mock ws-mock--ig">
                <div className="ws-mock__head">
                  <span className="ws-mock__avatar ws-mock__avatar--ring">
                    <LogoMark size={18} />
                  </span>
                  <span className="ws-mock__who">
                    <strong>{t('adPreviews.starticks')}</strong>
                    <span>{t('common.sponsored')}</span>
                  </span>
                </div>
                <Img src={feed?.url} ratio={feedRatio} seed={seed} label={t('adPreviews.adImage')} />
                <div className="ws-mock__igcta">
                  {cta} <span aria-hidden="true">›</span>
                </div>
                <p className="ws-mock__text ws-mock__text--pad">
                  <strong>{t('adPreviews.starticks')}</strong> {creative.primaryText}
                </p>
              </div>
            )}
            {k.id === 'story' && (
              <div className="ws-mock ws-mock--story">
                {vertical ? <Img src={vertical.url} ratio="9 / 16" seed={seed} label={t('adPreviews.verticalAdImage')} /> : <div className="ws-mock__novert">{t('adPreviews.no916Image')}</div>}
                <div className="ws-mock__storytop">
                  <span className="ws-mock__avatar">
                    <LogoMark size={16} />
                  </span>
                  <span>
                    <strong>Starticks</strong> {t('adPreviews.sponsored')}
                  </span>
                </div>
                <div className="ws-mock__storybottom">
                  <strong>{creative.headline}</strong>
                  <span className="ws-mock__storycta">{cta}</span>
                </div>
              </div>
            )}
          </figure>
        ))}
      </div>
      {showMeta && <p className="text-xs muted">{t('adPreviews.previewsCloseButNot')}</p>}
    </div>
  );
}
