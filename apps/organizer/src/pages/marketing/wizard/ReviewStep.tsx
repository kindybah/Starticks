import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { formatCardDate, type VerificationStatus } from '@starticks/shared';
import { AD_OBJECTIVES, CTA_TYPES, PLACEMENT_LABELS, categoryLabel } from '../../../i18n/shared';
import { Button, Icon, Spinner, buttonClass, cx } from '@starticks/ui';
import { dateRange, fromLocalInput, usd } from '../../../marketing-shared';
import { displayUrl } from '../../../lib';
import { BudgetBreakdown } from './ChannelsStep';
import { allocation, dayLimits, daysOf, isPostpaid, type StepId } from './model';
import { gap, type StepProps } from './ui';
import { t } from '../../../i18n';

export interface CheckState {
  status: 'idle' | 'checking' | 'ok' | 'issues' | 'error';
  issues: string[];
  message?: string;
}

export function ReviewStep({
  draft,
  ctx,
  localIssues,
  check,
  onRecheck,
  onGo,
  onSetDays,
  verification,
  consent,
  onConsent,
  busy,
  onPay,
  payError,
}: Pick<StepProps, 'draft' | 'ctx'> & {
  localIssues: Record<string, string>;
  check: CheckState;
  onRecheck: () => void;
  onGo: (s: StepId) => void;
  onSetDays: (n: number) => void;
  verification: VerificationStatus | 'demo';
  consent: boolean;
  onConsent: (v: boolean) => void;
  busy: boolean;
  onPay: () => void;
  payError?: string;
}) {
  const ev = ctx.event;
  const post = isPostpaid(draft);
  const a = allocation(draft, ctx.pkg);
  const c = draft.creative;
  const fb = draft.facebook.enabled && ctx.allowed.facebook;
  const ig = draft.instagram.enabled && ctx.allowed.instagram;
  const st = draft.starticks.enabled && ctx.allowed.starticks;
  const localCount = Object.keys(localIssues).length;
  const verified = verification === 'approved' || verification === 'demo';
  const unpublished = ev && ev.status !== 'published';
  const blocked = localCount > 0 || check.status !== 'ok' || !verified || !!unpublished || (post && !consent);
  const thumb = c.images.square ?? c.images.portrait ?? c.images.vertical;
  const where = draft.where === 'radius' ? t('reviewStep.kmAround', { km: draft.radius.km, label: draft.radius.label || t('reviewStep.yourPoint') }) : (draft.cities.length ? draft.cities : ev?.venue?.city ? [ev.venue.city] : []).join(', ') || t('reviewStep.everywhere');

  return (
    <div className="stack" style={gap(16)}>
      <section className="card panel" aria-labelledby="wz-review">
        <header>
          <h2 id="wz-review">{t('reviewStep.reviewCampaign')}</h2>
          <p className="muted">{t('reviewStep.checkEverythingOnceMore')}</p>
        </header>
        <dl className="wzr">
          <ReviewRow title={t('reviewStep.eventGoal')} onEdit={() => onGo('event')}>
            <strong>{ev?.title ?? t('reviewStep.noEventSelected')}</strong>
            {ev && <span className="muted text-sm">{formatCardDate(ev.startsAt, ev.timezone)}</span>}
            <span className="text-sm">
              {AD_OBJECTIVES.find((o) => o.id === draft.objective)?.label} · “{draft.name}”
            </span>
          </ReviewRow>
          <ReviewRow title={t('common.package')} onEdit={() => onGo('package')}>
            <strong>{post ? t('common.payTicketSales') : ctx.pkg?.name}</strong>
            <span className="text-sm">{post ? t('reviewStep.upUsdDeductedPayouts', { usd: usd(draft.capCents) }) : t('reviewStep.usdPaidUpFront', { usd: usd(a.total) })}</span>
          </ReviewRow>
          <ReviewRow title={t('reviewStep.scheduleAudience')} onEdit={() => onGo('schedule')}>
            <strong>
              {fromLocalInput(draft.start) && fromLocalInput(draft.end) ? dateRange(fromLocalInput(draft.start), fromLocalInput(draft.end)) : t('reviewStep.notSet')} {t('reviewStep.daysofDays', { daysOf: daysOf(draft) })}
            </strong>
            <span className="text-sm">{where}</span>
            {(draft.categories.length > 0 || ev) && <span className="muted text-sm">{t('reviewStep.interestsJoin', { join: (draft.categories.length ? draft.categories : ev ? [ev.category] : []).map(categoryLabel).join(', ') })}</span>}
          </ReviewRow>
          <ReviewRow title={t('reviewStep.channelsBudget')} onEdit={() => onGo('channels')}>
            <ul className="wzr__list text-sm">
              {st && <li>{t('reviewStep.starticksJoin', { join: draft.starticks.placements.map((p) => PLACEMENT_LABELS[p]).join(', ') })}</li>}
              {fb && <li>{t('reviewStep.facebookJoin', { join: draft.facebook.positions.map(posLabel).join(', ') })}</li>}
              {ig && <li>{t('reviewStep.instagramJoin', { join: draft.instagram.positions.map(posLabel).join(', ') })}</li>}
              {fb && ig && <li className="muted">{draft.metaBudgetMode === 'shared' ? t('reviewStep.sharedFacebookInstagramBudget') : t('reviewStep.splitMetasplitfacebookbpsFacebookVal', { metaSplitFacebookBps: draft.metaSplitFacebookBps / 100, value: 100 - draft.metaSplitFacebookBps / 100 })}</li>}
            </ul>
            <BudgetBreakdown draft={draft} ctx={ctx} />
          </ReviewRow>
          <ReviewRow title={t('common.creative')} onEdit={() => onGo('creative')}>
            <div className="wzr__creative">
              <span className="wzr__thumb">{thumb ? <img src={displayUrl(thumb.url)} alt="" /> : <Icon name="image" size={20} />}</span>
              <span className="stack" style={gap(2)}>
                <strong>{c.headline || t('reviewStep.noHeadline')}</strong>
                <span className="text-sm muted wzr__clamp">{c.primaryText}</span>
                <span className="text-xs muted">
                  {t('reviewStep.buttonLabelImages', { label: CTA_TYPES.find((x) => x.id === c.cta)?.label })}{' '}{(['square', 'portrait', 'vertical'] as const).filter((k) => c.images[k]).join(', ') || 'none'}
                </span>
              </span>
            </div>
          </ReviewRow>
        </dl>
      </section>

      <section className="card panel" aria-labelledby="wz-checks">
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div className="spacer">
            <h2 id="wz-checks">{t('reviewStep.checks')}</h2>
            <p className="muted text-sm">{fb || ig ? t('reviewStep.checkScheduleBudgetAgainst') : t(post ? 'reviewStep.weCheckSubmit' : 'reviewStep.weCheckPay')}</p>
          </div>
          {localCount === 0 && check.status !== 'checking' && (
            <Button variant="ghost" size="sm" onClick={onRecheck}>
              {t('reviewStep.checkAgain')}
            </Button>
          )}
        </div>
        <ul className="checks" aria-live="polite">
          {localCount > 0 && (
            <li className="checks__item is-bad">
              <Icon name="x" size={16} />
              <span>
                {t('reviewStep.localcountThing', { count: localCount })} {t('reviewStep.fixFirst')}{' '}
                {Object.entries(localIssues)
                  .slice(0, 4)
                  .map(([k, v]) => (
                    <span key={k} className="checks__issue">
                      {v}.{' '}
                    </span>
                  ))}
              </span>
            </li>
          )}
          {localCount === 0 && check.status === 'checking' && (
            <li className="checks__item">
              <Spinner label={t('reviewStep.checking')} />
              <span>{t('reviewStep.checkingCampaign')}</span>
            </li>
          )}
          {localCount === 0 && check.status === 'ok' && (
            <li className="checks__item is-ok">
              <Icon name="check" size={16} />
              <span>{t('reviewStep.scheduleBudgetChannelsLook')}</span>
            </li>
          )}
          {localCount === 0 &&
            check.status === 'issues' &&
            check.issues.map((m) => {
              const n = Number(/Shorten the schedule to (\d+) day/.exec(m)?.[1]);
              const lim = dayLimits(draft, ctx.pkg);
              const days = n >= lim.min && n <= lim.max ? n : null;
              return (
                <li key={m} className="checks__item is-bad">
                  <Icon name="x" size={16} />
                  <span className="spacer">{m}</span>
                  {days && (
                    <Button variant="secondary" size="sm" onClick={() => onSetDays(days)}>
                      {t('reviewStep.useDaysDays', { days })}
                    </Button>
                  )}
                </li>
              );
            })}
          {localCount === 0 && check.status === 'error' && (
            <li className="checks__item is-bad">
              <Icon name="x" size={16} />
              <span>{check.message ?? t('reviewStep.couldntCheckCampaignTry')}</span>
            </li>
          )}
        </ul>
      </section>

      {!verified ? (
        <section className="card vcard vcard--start" aria-labelledby="wz-verify">
          <span className="vcard__icon" aria-hidden="true">
            <Icon name="shield" size={22} />
          </span>
          <div className="vcard__text">
            <h2 id="wz-verify">{verification === 'pending' ? t('common.verificationUnderReview') : t('reviewStep.verifyOrganizerAccountRun')}</h2>
            <p className="text-sm">
              {verification === 'pending'
                ? t('reviewStep.submitCampaignSoonYoure')
                : t('reviewStep.checkEveryOrganizerBefore')}
            </p>
          </div>
          <Link to="/verification" className={buttonClass(verification === 'pending' ? 'secondary' : 'accent')}>
            {verification === 'pending' ? t('common.viewStatus') : verification === 'rejected' ? t('common.fixResubmit') : t('reviewStep.getVerified')} <Icon name="arrowRight" size={18} />
          </Link>
        </section>
      ) : unpublished ? (
        <div className="alert alert--warning">
          <Icon name="lock" size={18} />
          <span>
            {t('reviewStep.publishEventBoost')}{' '}<Link to={`/events/${ev!.id}/edit`}>{t('reviewStep.openEvent')}</Link>
          </span>
        </div>
      ) : null}

      <section className={cx('card paybox', post && 'paybox--post')} aria-labelledby="wz-pay">
        <div className="paybox__sum">
          <span className="kpi__label" id="wz-pay">
            {post ? t('common.spendingLimit') : t('reviewStep.dueToday')}
          </span>
          <strong className="paybox__total tnum">{usd(a.total)}</strong>
          <span className="text-xs muted">
            {post
              ? t('reviewStep.chargedPerQualifiedImpression')
              : t(ctx.pkg?.unusedMedia === 'credit' ? 'reviewStep.feeUnusedCredit' : 'reviewStep.feeUnusedRefund', { fee: usd(a.fee) })}
          </span>
        </div>
        {post && (
          <label className="check paybox__consent">
            <input type="checkbox" checked={consent} onChange={(e) => onConsent(e.target.checked)} />
            <span>
              {t('reviewStep.deductUp')}{' '}<strong>{usd(draft.capCents)}</strong> {t('reviewStep.myTicketSalesCampaign')}
            </span>
          </label>
        )}
        {payError && (
          <div className="alert alert--error" role="alert">
            {payError}
          </div>
        )}
        <Button variant={post ? 'primary' : 'accent'} size="lg" block loading={busy} disabled={blocked || busy} onClick={onPay}>
          {post ? t('common.submitReview') : t('reviewStep.continuePaymentUsd', { usd: usd(a.total) })}
          {!busy && <Icon name="arrowRight" size={18} />}
        </Button>
        {blocked && !busy && (
          <p className="text-xs paybox__why" role="status">
            {localCount > 0 || check.status === 'issues' || check.status === 'error'
              ? t('reviewStep.fixChecksAboveContinue')
              : check.status !== 'ok'
                ? t('reviewStep.checkingCampaign')
                : !verified
                  ? t('reviewStep.verifyOrganizerAccountContinue')
                  : unpublished
                    ? t('reviewStep.publishEventContinue')
                    : t('reviewStep.tickBoxAboveConfirm')}
          </p>
        )}
        <p className="text-xs muted paybox__fine">
          {post ? (
            t('reviewStep.deliveryStartsAfterStarticks')
          ) : (
            <>
              <Icon name="lock" size={12} /> {t('reviewStep.youllPayStripesSecure', { name: ctx.pkg?.name })}{ctx.pkg ? ` (${ctx.pkg.termsVersion})` : ''}.
            </>
          )}
        </p>
      </section>
    </div>
  );
}

const posLabel = (p: string) => ({ feed: t('common.feed'), story: t('common.stories'), reels: t('common.reels') })[p] ?? p;

function ReviewRow({ title, onEdit, children }: { title: string; onEdit: () => void; children: ReactNode }) {
  return (
    <div className="wzr__row">
      <dt>
        {title}
        <button type="button" className="linkbtn text-sm" onClick={onEdit} aria-label={t('reviewStep.editTolowercase', { toLowerCase: title.toLowerCase() })}>
          {t('common.edit')}
        </button>
      </dt>
      <dd className="stack" style={gap(4)}>
        {children}
      </dd>
    </div>
  );
}

