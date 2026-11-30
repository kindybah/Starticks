import { useState } from 'react';
import { Cover, LogoMark } from '@starticks/ui';
import { CTA_TYPES, type CreativeInput } from '@starticks/shared';
import { displayUrl } from '../../../lib';

const ctaLabel = (id: string) => CTA_TYPES.find((c) => c.id === id)?.label ?? 'Learn more';
type Cr = Pick<CreativeInput, 'headline' | 'primaryText' | 'description' | 'cta' | 'images'>;
type Kind = 'starticks' | 'facebook' | 'instagram' | 'story';
const KINDS: { id: Kind; label: string }[] = [
  { id: 'starticks', label: 'Starticks card' },
  { id: 'facebook', label: 'Facebook feed' },
  { id: 'instagram', label: 'Instagram feed' },
  { id: 'story', label: 'Stories & Reels 9:16' },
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
        <div className="ws-seg ws-seg--wrap" role="radiogroup" aria-label="Preview surface">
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
                <Img src={feed?.url} ratio="2 / 1" seed={seed} label="Ad image" />
                <div className="ws-mock__body">
                  <div className="ws-mock__titlerow">
                    <strong className="ws-mock__title">{creative.headline || eventTitle}</strong>
                    <span className="ws-sponsored">Sponsored</span>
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
                    <span>Sponsored · Presented by {organizer}</span>
                  </span>
                </div>
                <p className="ws-mock__text ws-mock__text--pad">{creative.primaryText}</p>
                <Img src={feed?.url} ratio={feedRatio} seed={seed} label="Ad image" />
                <div className="ws-mock__linkbar">
                  <span className="ws-mock__link">
                    <span className="ws-mock__domain">STARTICKS.COM</span>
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
                    <strong>starticks</strong>
                    <span>Sponsored</span>
                  </span>
                </div>
                <Img src={feed?.url} ratio={feedRatio} seed={seed} label="Ad image" />
                <div className="ws-mock__igcta">
                  {cta} <span aria-hidden="true">›</span>
                </div>
                <p className="ws-mock__text ws-mock__text--pad">
                  <strong>starticks</strong> {creative.primaryText}
                </p>
              </div>
            )}
            {k.id === 'story' && (
              <div className="ws-mock ws-mock--story">
                {vertical ? <Img src={vertical.url} ratio="9 / 16" seed={seed} label="Vertical ad image" /> : <div className="ws-mock__novert">No 9:16 image. Stories and Reels need one.</div>}
                <div className="ws-mock__storytop">
                  <span className="ws-mock__avatar">
                    <LogoMark size={16} />
                  </span>
                  <span>
                    <strong>Starticks</strong> · Sponsored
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
      {showMeta && <p className="text-xs muted">Previews are close to, but not exactly, how Meta shows the ad. Meta adds its own “Sponsored” label.</p>}
    </div>
  );
}
