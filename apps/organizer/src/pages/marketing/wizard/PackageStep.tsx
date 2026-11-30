import { allocatePackage, type AdPackage, type PackageFeature } from '@starticks/shared';
import { Field, Icon, cx } from '@starticks/ui';
import { ChannelMark, usd } from '../../../marketing-shared';
import { POSTPAID, POSTPAID_MAX, isPostpaid, type Draft } from './model';
import { MoneyInput, Panel, gap, type StepProps } from './ui';

const FEATURE_LABEL: Record<PackageFeature, string> = {
  marketplace: 'Sponsored spots on Starticks',
  social: 'Facebook and Instagram ads',
  experiments: 'Test two versions of your ad',
  suggestions: 'Suggestions to improve results',
  managed_review: 'A specialist reviews and tunes it',
  priority_support: 'Priority support',
};

const POSTPAID_TERMS = `Pay from ticket sales (Starticks placements only).
1. You set a spending limit. Starticks placements are charged per qualified impression at the published rate.
2. Spend is deducted from your ticket-sales payouts. Nothing is charged to a card.
3. We never deduct more than your limit. If there isn't enough in your payout balance, delivery pauses.
4. Delivery starts only after the campaign is approved by Starticks.`;

/** Starticks media / Meta media / fee as a stacked bar with a legend. */
export function SplitBar({ starticks, meta, fee, compact }: { starticks: number; meta: number; fee: number; compact?: boolean }) {
  const total = starticks + meta + fee || 1;
  const parts = [
    { k: 'st', label: 'Starticks media', v: starticks },
    { k: 'meta', label: 'Facebook and Instagram media', v: meta },
    { k: 'fee', label: 'Service fee', v: fee },
  ].filter((p) => p.v > 0);
  return (
    <div className={cx('split', compact && 'split--compact')}>
      <div className="split__bar" aria-hidden="true">
        {parts.map((p) => (
          <span key={p.k} className={`split__seg split__seg--${p.k}`} style={{ width: `${(p.v / total) * 100}%` }} />
        ))}
      </div>
      <ul className="split__legend">
        {parts.map((p) => (
          <li key={p.k}>
            <span className={`split__dot split__seg--${p.k}`} aria-hidden="true" />
            <span className="split__label">{p.label}</span>
            <strong className="tnum">{usd(p.v)}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PackageStep({ draft, update, issues, ctx }: StepProps) {
  const { catalogue } = ctx;
  const social = catalogue.socialAvailable;
  const choose = (patch: Partial<Draft>) => update(patch);
  const selected = ctx.pkg;
  const terms = isPostpaid(draft) ? POSTPAID_TERMS : selected?.termsText;

  return (
    <Panel title="Choose a package" sub="Every package shows exactly where your money goes. Unused media budget is refunded after the campaign." id="wz-package">
      {!social && (
        <div className="alert alert--info">
          <Icon name="clock" size={18} />
          <span>Facebook and Instagram ads are coming soon. For now you can boost on Starticks.</span>
        </div>
      )}
      <fieldset className="pkgs">
        <legend className="sr-only">Package</legend>
        {catalogue.packages.map((p) => {
          const needsSocial = p.channels.some((c) => c !== 'starticks') && p.metaMediaCents > 0;
          const soon = needsSocial && !social;
          const on = draft.packageKey === p.key;
          const from = p.pricing === 'from';
          const price = from && on ? draft.priceCents || p.priceCents : p.priceCents;
          const a = allocatePackage(p, from ? price : undefined);
          return (
            <label key={p.key} className={cx('pkg', on && 'is-on', soon && 'is-disabled')}>
              <input
                type="radio"
                name="wz-pkg"
                value={p.key}
                checked={on}
                disabled={soon}
                onChange={() => choose({ packageKey: p.key, priceCents: from ? draft.priceCents || p.priceCents : 0 })}
              />
              <span className="pkg__head">
                <span className="pkg__name">{p.name}</span>
                {p.key === 'social_boost' && !soon && <span className="wz-tag">Most popular</span>}
                {soon && <span className="wz-tag wz-tag--muted">Coming soon</span>}
                <span className="pkg__check" aria-hidden="true">
                  <Icon name="check" size={14} />
                </span>
              </span>
              <span className="pkg__price">
                {from && !on && <span className="pkg__from">From </span>}
                <span className="tnum">{usd(from ? price : p.priceCents)}</span>
              </span>
              <span className="pkg__desc muted text-sm">{p.description}</span>
              <span className="pkg__channels" aria-label={`Channels: ${p.channels.join(', ')}`}>
                {p.channels.map((c) => (
                  <ChannelMark key={c} channel={c} size={20} />
                ))}
                <span className="text-xs muted">
                  {p.minDays}–{p.maxDays} days
                </span>
              </span>
              <SplitBar starticks={a.starticks} meta={a.meta} fee={a.fee} compact />
              <ul className="pkg__features">
                {p.features.map((f) => (
                  <li key={f}>
                    <Icon name="check" size={14} /> {FEATURE_LABEL[f] ?? f}
                  </li>
                ))}
              </ul>
            </label>
          );
        })}

        <label className={cx('pkg pkg--postpaid', isPostpaid(draft) && 'is-on')}>
          <input type="radio" name="wz-pkg" value={POSTPAID} checked={isPostpaid(draft)} onChange={() => choose({ packageKey: POSTPAID })} />
          <span className="pkg__head">
            <span className="pkg__name">Pay from ticket sales</span>
            <span className="wz-tag wz-tag--muted">No card needed</span>
            <span className="pkg__check" aria-hidden="true">
              <Icon name="check" size={14} />
            </span>
          </span>
          <span className="pkg__price">
            <span className="tnum">{usd(draft.capCents)}</span> <span className="pkg__from">limit</span>
          </span>
          <span className="pkg__desc muted text-sm">Starticks placements only. What you spend comes out of your payouts, never more than your limit.</span>
          <span className="pkg__channels">
            <ChannelMark channel="starticks" size={20} />
            <span className="text-xs muted">Starticks only</span>
          </span>
          <ul className="pkg__features">
            <li>
              <Icon name="check" size={14} /> Pay only for what’s delivered
            </li>
            <li>
              <Icon name="check" size={14} /> Deducted from ticket-sales payouts
            </li>
          </ul>
        </label>
      </fieldset>

      {selected?.pricing === 'from' && !isPostpaid(draft) && <ManagedSlider pkg={selected} priceCents={draft.priceCents || selected.priceCents} onChange={(priceCents) => update({ priceCents })} />}

      {isPostpaid(draft) && (
        <div className="wz-sub">
          <Field label="Spending limit" error={issues['funding.capCents']} hint="At least $10.00. You’re charged per qualified impression and never more than this.">
            {(p) => <MoneyInput {...p} cents={draft.capCents} max={POSTPAID_MAX} onChange={(capCents) => update({ capCents })} />}
          </Field>
        </div>
      )}

      {terms && (
        <details className="terms">
          <summary>
            <Icon name="file" size={16} /> {isPostpaid(draft) ? 'Pay-from-sales terms' : `${selected?.name} terms`}
            {selected && !isPostpaid(draft) && <span className="muted text-xs"> · version {selected.termsVersion}</span>}
          </summary>
          <p className="terms__text">{terms}</p>
        </details>
      )}
    </Panel>
  );
}

function ManagedSlider({ pkg, priceCents, onChange }: { pkg: AdPackage; priceCents: number; onChange: (c: number) => void }) {
  const min = pkg.priceCents;
  const max = pkg.maxPriceCents || min * 10;
  const a = allocatePackage(pkg, priceCents);
  const sc = pkg.scaling ?? { starticksBps: 1500, metaBps: 7000, feeBps: 1500 };
  const id = 'wz-managed-price';
  return (
    <div className="wz-sub stack" style={gap(12)}>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <label htmlFor={id} className="field__label">
          Your budget
        </label>
        <strong className="wz-big tnum">{usd(priceCents)}</strong>
      </div>
      <input
        id={id}
        type="range"
        className="range"
        min={min}
        max={max}
        step={5000}
        value={priceCents}
        aria-valuetext={usd(priceCents)}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <div className="row text-xs muted" style={{ justifyContent: 'space-between' }}>
        <span>{usd(min)}</span>
        <span>{usd(max)}</span>
      </div>
      <SplitBar starticks={a.starticks} meta={a.meta} fee={a.fee} />
      <p className="text-xs muted">
        Above {usd(min)}, extra budget splits {sc.starticksBps / 100}% Starticks, {sc.metaBps / 100}% Facebook and Instagram, {sc.feeBps / 100}% service fee.
      </p>
    </div>
  );
}
