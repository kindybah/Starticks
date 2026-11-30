import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AD_OBJECTIVES, CTA_TYPES, PLACEMENT_LABELS, categoryLabel, formatCardDate, type VerificationStatus } from '@starticks/shared';
import { Button, Icon, Spinner, buttonClass, cx } from '@starticks/ui';
import { dateRange, fromLocalInput, usd } from '../../../marketing-shared';
import { displayUrl } from '../../../lib';
import { BudgetBreakdown } from './ChannelsStep';
import { allocation, dayLimits, daysOf, isPostpaid, type StepId } from './model';
import { gap, type StepProps } from './ui';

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
  const where = draft.where === 'radius' ? `${draft.radius.km} km around ${draft.radius.label || 'your point'}` : (draft.cities.length ? draft.cities : ev?.venue?.city ? [ev.venue.city] : []).join(', ') || 'Everywhere';

  return (
    <div className="stack" style={gap(16)}>
      <section className="card panel" aria-labelledby="wz-review">
        <header>
          <h2 id="wz-review">Review your campaign</h2>
          <p className="muted">Check everything once more. Nothing is charged until you confirm.</p>
        </header>
        <dl className="wzr">
          <ReviewRow title="Event and goal" onEdit={() => onGo('event')}>
            <strong>{ev?.title ?? 'No event selected'}</strong>
            {ev && <span className="muted text-sm">{formatCardDate(ev.startsAt, ev.timezone)}</span>}
            <span className="text-sm">
              {AD_OBJECTIVES.find((o) => o.id === draft.objective)?.label} · “{draft.name}”
            </span>
          </ReviewRow>
          <ReviewRow title="Package" onEdit={() => onGo('package')}>
            <strong>{post ? 'Pay from ticket sales' : ctx.pkg?.name}</strong>
            <span className="text-sm">{post ? `Up to ${usd(draft.capCents)}, deducted from your payouts` : `${usd(a.total)} paid up front`}</span>
          </ReviewRow>
          <ReviewRow title="Schedule and audience" onEdit={() => onGo('schedule')}>
            <strong>
              {fromLocalInput(draft.start) && fromLocalInput(draft.end) ? dateRange(fromLocalInput(draft.start), fromLocalInput(draft.end)) : 'Not set'} · {daysOf(draft)} days
            </strong>
            <span className="text-sm">{where}</span>
            {(draft.categories.length > 0 || ev) && <span className="muted text-sm">Interests: {(draft.categories.length ? draft.categories : ev ? [ev.category] : []).map(categoryLabel).join(', ')}</span>}
          </ReviewRow>
          <ReviewRow title="Channels and budget" onEdit={() => onGo('channels')}>
            <ul className="wzr__list text-sm">
              {st && <li>Starticks: {draft.starticks.placements.map((p) => PLACEMENT_LABELS[p]).join(', ')}</li>}
              {fb && <li>Facebook: {draft.facebook.positions.map(posLabel).join(', ')}</li>}
              {ig && <li>Instagram: {draft.instagram.positions.map(posLabel).join(', ')}</li>}
              {fb && ig && <li className="muted">{draft.metaBudgetMode === 'shared' ? 'Shared Facebook and Instagram budget' : `Split ${draft.metaSplitFacebookBps / 100}% Facebook, ${100 - draft.metaSplitFacebookBps / 100}% Instagram`}</li>}
            </ul>
            <BudgetBreakdown draft={draft} ctx={ctx} />
          </ReviewRow>
          <ReviewRow title="Creative" onEdit={() => onGo('creative')}>
            <div className="wzr__creative">
              <span className="wzr__thumb">{thumb ? <img src={displayUrl(thumb.url)} alt="" /> : <Icon name="image" size={20} />}</span>
              <span className="stack" style={gap(2)}>
                <strong>{c.headline || 'No headline yet'}</strong>
                <span className="text-sm muted wzr__clamp">{c.primaryText}</span>
                <span className="text-xs muted">
                  Button: {CTA_TYPES.find((x) => x.id === c.cta)?.label} · Images: {(['square', 'portrait', 'vertical'] as const).filter((k) => c.images[k]).join(', ') || 'none'}
                </span>
              </span>
            </div>
          </ReviewRow>
        </dl>
      </section>

      <section className="card panel" aria-labelledby="wz-checks">
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div className="spacer">
            <h2 id="wz-checks">Checks</h2>
            <p className="muted text-sm">{fb || ig ? 'We check your schedule and budget against Facebook and Instagram minimums before you pay.' : `We check your schedule, budget and channels before you ${post ? 'submit' : 'pay'}.`}</p>
          </div>
          {localCount === 0 && check.status !== 'checking' && (
            <Button variant="ghost" size="sm" onClick={onRecheck}>
              Check again
            </Button>
          )}
        </div>
        <ul className="checks" aria-live="polite">
          {localCount > 0 && (
            <li className="checks__item is-bad">
              <Icon name="x" size={16} />
              <span>
                {localCount} thing{localCount === 1 ? '' : 's'} to fix first.{' '}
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
              <Spinner label="Checking" />
              <span>Checking your campaign…</span>
            </li>
          )}
          {localCount === 0 && check.status === 'ok' && (
            <li className="checks__item is-ok">
              <Icon name="check" size={16} />
              <span>Schedule, budget and channels look good.</span>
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
                      Use {days} days
                    </Button>
                  )}
                </li>
              );
            })}
          {localCount === 0 && check.status === 'error' && (
            <li className="checks__item is-bad">
              <Icon name="x" size={16} />
              <span>{check.message ?? 'We couldn’t check your campaign. Try again.'}</span>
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
            <h2 id="wz-verify">{verification === 'pending' ? 'Your verification is under review' : 'Verify your organizer account to run ads'}</h2>
            <p className="text-sm">
              {verification === 'pending'
                ? 'You can submit your campaign as soon as you’re approved, usually within 1–2 business days. Save it as a draft for now.'
                : 'We check every organizer before their ads go live. It takes about 5 minutes. Your campaign is kept as a draft.'}
            </p>
          </div>
          <Link to="/verification" className={buttonClass(verification === 'pending' ? 'secondary' : 'accent')}>
            {verification === 'pending' ? 'View status' : verification === 'rejected' ? 'Fix and resubmit' : 'Get verified'} <Icon name="arrowRight" size={18} />
          </Link>
        </section>
      ) : unpublished ? (
        <div className="alert alert--warning">
          <Icon name="lock" size={18} />
          <span>
            Publish your event to boost it. <Link to={`/events/${ev!.id}/edit`}>Open the event</Link>
          </span>
        </div>
      ) : null}

      <section className={cx('card paybox', post && 'paybox--post')} aria-labelledby="wz-pay">
        <div className="paybox__sum">
          <span className="kpi__label" id="wz-pay">
            {post ? 'Spending limit' : 'Due today'}
          </span>
          <strong className="paybox__total tnum">{usd(a.total)}</strong>
          <span className="text-xs muted">
            {post
              ? 'Charged per qualified impression and deducted from your payouts. Never more than this.'
              : `Includes a ${usd(a.fee)} service fee. Unused media budget is ${ctx.pkg?.unusedMedia === 'credit' ? 'kept as ads credit' : 'refunded to your card'} after the campaign.`}
          </span>
        </div>
        {post && (
          <label className="check paybox__consent">
            <input type="checkbox" checked={consent} onChange={(e) => onConsent(e.target.checked)} />
            <span>
              Deduct up to <strong>{usd(draft.capCents)}</strong> from my ticket sales for this campaign.
            </span>
          </label>
        )}
        {payError && (
          <div className="alert alert--error" role="alert">
            {payError}
          </div>
        )}
        <Button variant={post ? 'primary' : 'accent'} size="lg" block loading={busy} disabled={blocked || busy} onClick={onPay}>
          {post ? 'Submit for review' : `Continue to payment · ${usd(a.total)}`}
          {!busy && <Icon name="arrowRight" size={18} />}
        </Button>
        {blocked && !busy && (
          <p className="text-xs paybox__why" role="status">
            {localCount > 0 || check.status === 'issues' || check.status === 'error'
              ? 'Fix the checks above to continue.'
              : check.status !== 'ok'
                ? 'Checking your campaign…'
                : !verified
                  ? 'Verify your organizer account to continue.'
                  : unpublished
                    ? 'Publish your event to continue.'
                    : 'Tick the box above to confirm the spending limit.'}
          </p>
        )}
        <p className="text-xs muted paybox__fine">
          {post ? (
            'Delivery starts after Starticks approves your ad.'
          ) : (
            <>
              <Icon name="lock" size={12} /> You’ll pay on Stripe’s secure page. Delivery starts after payment and review. By continuing you agree to the {ctx.pkg?.name} terms
              {ctx.pkg ? ` (${ctx.pkg.termsVersion})` : ''}.
            </>
          )}
        </p>
      </section>
    </div>
  );
}

const posLabel = (p: string) => ({ feed: 'Feed', story: 'Stories', reels: 'Reels' })[p] ?? p;

function ReviewRow({ title, onEdit, children }: { title: string; onEdit: () => void; children: ReactNode }) {
  return (
    <div className="wzr__row">
      <dt>
        {title}
        <button type="button" className="linkbtn text-sm" onClick={onEdit} aria-label={`Edit ${title.toLowerCase()}`}>
          Edit
        </button>
      </dt>
      <dd className="stack" style={gap(4)}>
        {children}
      </dd>
    </div>
  );
}

