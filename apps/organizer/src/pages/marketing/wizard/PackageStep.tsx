import { allocatePackage, type AdPackage, type PackageFeature } from '@starticks/shared';
import { Field, Icon, cx } from '@starticks/ui';
import { ChannelMark, usd } from '../../../marketing-shared';
import { POSTPAID, POSTPAID_MAX, isPostpaid, type Draft } from './model';
import { MoneyInput, Panel, gap, type StepProps } from './ui';
import { t } from '../../../i18n';

const FEATURE_LABEL: Record<PackageFeature, string> = {
  get marketplace() { return t('packageStep.sponsoredSpotsStarticks'); },
  get social() { return t('packageStep.facebookInstagramAds'); },
  get experiments() { return t('packageStep.testTwoVersionsAd'); },
  get suggestions() { return t('packageStep.suggestionsImproveResults'); },
  get managed_review() { return t('packageStep.specialistReviewsTunes'); },
  get priority_support() { return t('packageStep.prioritySupport'); },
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
    { k: 'st', label: t('packageStep.starticksMedia'), v: starticks },
    { k: 'meta', label: t('packageStep.facebookInstagramMedia'), v: meta },
    { k: 'fee', label: t('common.serviceFee'), v: fee },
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
    <Panel title={t('common.choosePackage')} sub={t('packageStep.everyPackageShowsExactly')} id="wz-package">
      {!social && (
        <div className="alert alert--info">
          <Icon name="clock" size={18} />
          <span>{t('packageStep.facebookInstagramAdsComing')}</span>
        </div>
      )}
      <fieldset className="pkgs">
        <legend className="sr-only">{t('common.package')}</legend>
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
                {p.key === 'social_boost' && !soon && <span className="wz-tag">{t('packageStep.mostPopular')}</span>}
                {soon && <span className="wz-tag wz-tag--muted">{t('packageStep.comingSoon')}</span>}
                <span className="pkg__check" aria-hidden="true">
                  <Icon name="check" size={14} />
                </span>
              </span>
              <span className="pkg__price">
                {from && !on && <span className="pkg__from">{t('common.from')}{' '}</span>}
                <span className="tnum">{usd(from ? price : p.priceCents)}</span>
              </span>
              <span className="pkg__desc muted text-sm">{p.description}</span>
              <span className="pkg__channels" aria-label={t('packageStep.channelsJoin', { join: p.channels.join(', ') })}>
                {p.channels.map((c) => (
                  <ChannelMark key={c} channel={c} size={20} />
                ))}
                <span className="text-xs muted">
                  {t('packageStep.mindaysMaxdaysDays', { minDays: p.minDays, maxDays: p.maxDays })}</span>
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
            <span className="pkg__name">{t('common.payTicketSales')}</span>
            <span className="wz-tag wz-tag--muted">{t('packageStep.noCardNeeded')}</span>
            <span className="pkg__check" aria-hidden="true">
              <Icon name="check" size={14} />
            </span>
          </span>
          <span className="pkg__price">
            <span className="tnum">{usd(draft.capCents)}</span> <span className="pkg__from">{t('packageStep.limit')}</span>
          </span>
          <span className="pkg__desc muted text-sm">{t('packageStep.starticksPlacementsOnlyWhat')}</span>
          <span className="pkg__channels">
            <ChannelMark channel="starticks" size={20} />
            <span className="text-xs muted">{t('packageStep.starticksOnly')}</span>
          </span>
          <ul className="pkg__features">
            <li>
              <Icon name="check" size={14} /> {t('packageStep.payOnlyWhatsDelivered')}</li>
            <li>
              <Icon name="check" size={14} /> {t('packageStep.deductedTicketSalesPayouts')}</li>
          </ul>
        </label>
      </fieldset>

      {selected?.pricing === 'from' && !isPostpaid(draft) && <ManagedSlider pkg={selected} priceCents={draft.priceCents || selected.priceCents} onChange={(priceCents) => update({ priceCents })} />}

      {isPostpaid(draft) && (
        <div className="wz-sub">
          <Field label={t('common.spendingLimit')} error={issues['funding.capCents']} hint={t('packageStep.least1000Youre')}>
            {(p) => <MoneyInput {...p} cents={draft.capCents} max={POSTPAID_MAX} onChange={(capCents) => update({ capCents })} />}
          </Field>
        </div>
      )}

      {terms && (
        <details className="terms">
          <summary>
            <Icon name="file" size={16} /> {isPostpaid(draft) ? t('packageStep.paySalesTerms') : t('packageStep.nameTerms', { name: selected?.name })}
            {selected && !isPostpaid(draft) && <span className="muted text-xs"> {t('packageStep.versionTermsversion', { termsVersion: selected.termsVersion })}</span>}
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
          {t('packageStep.budget')}</label>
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
        {t('packageStep.aboveUsdExtraBudget', { usd: usd(min), starticksBps: sc.starticksBps / 100, metaBps: sc.metaBps / 100, feeBps: sc.feeBps / 100 })}</p>
    </div>
  );
}
