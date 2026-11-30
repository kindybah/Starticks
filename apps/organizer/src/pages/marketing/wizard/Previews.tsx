import { useId, useState } from 'react';
import { formatCardDate, type AdImage, type AspectRatioId, type CtaType, type PublicEvent } from '@starticks/shared';
import { CTA_TYPES } from '../../../i18n/shared';
import { Icon, LogoMark, cx } from '@starticks/ui';
import { displayUrl } from '../../../lib';
import { t } from '../../../i18n';

export interface PreviewCreative {
  headline: string;
  primaryText: string;
  description: string;
  cta: CtaType;
  images: Partial<Record<AspectRatioId, AdImage>>;
}

const ctaLabel = (c: CtaType) => CTA_TYPES.find((x) => x.id === c)?.label ?? t('previews.learnMore');

function Img({ img, ratio, need }: { img?: AdImage; ratio: string; need: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="adimg" style={{ aspectRatio: ratio }}>
      {img && !failed ? (
        <img src={displayUrl(img.url)} alt="" onError={() => setFailed(true)} />
      ) : (
        <span className="adimg__empty">
          <Icon name="image" size={22} />
          <span>{img ? t('previews.imageCantShownHere') : need}</span>
        </span>
      )}
    </div>
  );
}

const feedImage = (c: PreviewCreative) => c.images.portrait ?? c.images.square;
const feedRatio = (c: PreviewCreative) => (c.images.portrait ? '4 / 5' : '1 / 1');

export function StarticksPreview({ c, event }: { c: PreviewCreative; event?: PublicEvent }) {
  return (
    <article className="pv-st" aria-label={t('previews.starticksSponsoredCardPreview')}>
      <Img img={c.images.square ?? c.images.portrait} ratio="2 / 1" need={t('previews.addSquareImage')} />
      <div className="pv-st__body">
        <span className="pv-st__date">{event ? formatCardDate(event.startsAt, event.timezone) : t('previews.eventDate')}</span>
        <div className="pv-st__title">
          <h4>{c.headline || t('previews.headline')}</h4>
          <span className="sponsored">{t('common.sponsored')}</span>
        </div>
        <span className="text-xs muted">{event ? (event.format === 'online' ? t('common.online') : event.venue?.city) : t('common.city')}</span>
        <p className="pv-st__text">{c.primaryText || t('previews.adTextAppearsHere')}</p>
      </div>
    </article>
  );
}

function MetaHead({ organizer, ig }: { organizer: string; ig?: boolean }) {
  return (
    <header className="pv-meta__head">
      <span className="pv-meta__avatar">
        <LogoMark size={ig ? 26 : 32} />
      </span>
      <span className="pv-meta__who">
        <strong>{ig ? 'starticks' : 'Starticks'}</strong>
        <span>
          {t('common.sponsored')}{!ig && ' · '}
          {!ig && <Icon name="globe" size={11} />}
        </span>
      </span>
      <span className="pv-meta__dots" aria-hidden="true">
        •••
      </span>
      <span className="sr-only">{t('previews.presentedOrganizer', { organizer })}</span>
    </header>
  );
}

export function FacebookPreview({ c, organizer }: { c: PreviewCreative; organizer: string }) {
  const text = c.primaryText || t('previews.adTextAppearsHere');
  return (
    <article className="pv-meta pv-fb" aria-label={t('previews.facebookFeedPreview')}>
      <MetaHead organizer={organizer} />
      <p className="pv-fb__text">
        {text.length > 140 ? (
          <>
            {text.slice(0, 140)}… <span className="pv-more">{t('previews.seeMore')}</span>
          </>
        ) : (
          text
        )}
      </p>
      <Img img={feedImage(c)} ratio={feedRatio(c)} need={t('previews.addSquarePortraitImage')} />
      <div className="pv-fb__link">
        <span className="pv-fb__linktext">
          <span className="pv-fb__domain">{t('previews.starticksCom')}</span>
          <strong>{c.headline || t('previews.headline')}</strong>
          <span className="pv-fb__desc">{c.description || t('previews.presentedOrganizer', { organizer })}</span>
        </span>
        <span className="pv-fb__cta">{ctaLabel(c.cta)}</span>
      </div>
      <footer className="pv-fb__foot" aria-hidden="true">
        <span>{t('previews.like')}</span>
        <span>{t('previews.comment')}</span>
        <span>{t('previews.share')}</span>
      </footer>
    </article>
  );
}

export function InstagramPreview({ c, organizer }: { c: PreviewCreative; organizer: string }) {
  return (
    <article className="pv-meta pv-ig" aria-label={t('previews.instagramFeedPreview')}>
      <MetaHead organizer={organizer} ig />
      <Img img={feedImage(c)} ratio={feedRatio(c)} need={t('previews.addSquarePortraitImage')} />
      <div className="pv-ig__cta">
        <span>{ctaLabel(c.cta)}</span>
        <Icon name="chevronRight" size={16} />
      </div>
      <div className="pv-ig__icons" aria-hidden="true">
        <Icon name="heart" size={22} />
        <Icon name="message" size={22} />
        <Icon name="send" size={22} />
      </div>
      <p className="pv-ig__caption">
        <strong>{t('previews.starticks')}</strong> {c.headline ? `${c.headline}. ` : ''}
        {(c.primaryText || t('previews.adTextAppearsHere')).slice(0, 125)}
        {(c.primaryText ?? '').length > 125 && <span className="pv-more">{t('previews.more')}</span>}
      </p>
    </article>
  );
}

export function StoryPreview({ c, organizer }: { c: PreviewCreative; organizer: string }) {
  const [failed, setFailed] = useState(false);
  const img = c.images.vertical;
  return (
    <article className="pv-story" aria-label={t('previews.storiesReelsPreview')}>
      {img && !failed ? (
        <img src={displayUrl(img.url)} alt="" onError={() => setFailed(true)} />
      ) : (
        <span className="pv-story__empty">
          <Icon name="image" size={26} />
          <span>{img ? t('previews.imageCantShownHere') : t('previews.addVertical916')}</span>
        </span>
      )}
      <div className="pv-story__top">
        <span className="pv-story__bar">
          <span />
        </span>
        <span className="pv-story__who">
          <span className="pv-meta__avatar">
            <LogoMark size={22} />
          </span>
          <strong>{t('previews.starticks')}</strong>
          <span>{t('common.sponsored')}</span>
        </span>
      </div>
      <div className="pv-story__bottom">
        <strong>{c.headline || t('previews.headline')}</strong>
        <span className="text-xs">{t('previews.presentedOrganizer', { organizer })}</span>
        <span className="pv-story__cta">
          <Icon name="chevronDown" size={14} style={{ transform: 'rotate(180deg)' }} /> {ctaLabel(c.cta)}
        </span>
      </div>
    </article>
  );
}

export type PreviewKind = 'starticks' | 'facebook' | 'instagram' | 'story';

/** Tabbed live previews. `kinds` limits the tabs to the channels that are on. */
export function AdPreviews({ c, event, organizer, kinds }: { c: PreviewCreative; event?: PublicEvent; organizer: string; kinds: PreviewKind[] }) {
  const uid = useId();
  const [tab, setTab] = useState<PreviewKind>(kinds[0] ?? 'starticks');
  const active = kinds.includes(tab) ? tab : (kinds[0] ?? 'starticks');
  const label: Record<PreviewKind, string> = { starticks: 'Starticks', facebook: 'Facebook', instagram: 'Instagram', story: t('common.stories') };
  return (
    <div className="pv">
      <div
        className="pv__tabs"
        role="tablist"
        aria-label={t('previews.adPreviews')}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
          const i = kinds.indexOf(active);
          const n = kinds[(i + (e.key === 'ArrowRight' ? 1 : kinds.length - 1)) % kinds.length]!;
          setTab(n);
          (e.currentTarget.querySelector(`[id="${uid}-tab-${n}"]`) as HTMLElement | null)?.focus();
        }}
      >
        {kinds.map((k) => (
          <button
            key={k}
            role="tab"
            id={`${uid}-tab-${k}`}
            aria-selected={active === k}
            tabIndex={active === k ? 0 : -1}
            aria-controls={`${uid}-panel`}
            className={cx('pv__tab', active === k && 'is-on')}
            onClick={() => setTab(k)}
          >
            {label[k]}
          </button>
        ))}
      </div>
      <div className="pv__stage" role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-tab-${active}`}>
        {active === 'starticks' && <StarticksPreview c={c} event={event} />}
        {active === 'facebook' && <FacebookPreview c={c} organizer={organizer} />}
        {active === 'instagram' && <InstagramPreview c={c} organizer={organizer} />}
        {active === 'story' && <StoryPreview c={c} organizer={organizer} />}
      </div>
      <p className="text-xs muted">{t('previews.previewsApproximateFacebookInstagram')}</p>
    </div>
  );
}
