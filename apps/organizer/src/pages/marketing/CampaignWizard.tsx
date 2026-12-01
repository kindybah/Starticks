import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import type { AdCampaign, PublicEvent } from '@starticks/shared';
import { Alert, Button, Icon, PageSpinner, buttonClass, cx, useAsync, useToast } from '@starticks/ui';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { usePageHeader } from '../../components/Shell';
import { useVerificationGate, useVerificationStatus } from '../../components/verification';
import { CampaignStatusBadge, DAY_MS, boostState, fromLocalInput, toLocalInput, usd } from '../../marketing-shared';
import { ChannelsStep, BudgetBreakdown } from './wizard/ChannelsStep';
import { CreativeStep, previewKinds } from './wizard/CreativeStep';
import { EventStep } from './wizard/EventStep';
import { PackageStep } from './wizard/PackageStep';
import { AdPreviews } from './wizard/Previews';
import { ReviewStep, type CheckState } from './wizard/ReviewStep';
import { ScheduleStep } from './wizard/ScheduleStep';
import {
  STEPS,
  allowedChannels,
  dayLimits,
  daysOf,
  emptyDraft,
  fromCampaign,
  isPostpaid,
  stepOf,
  toInput,
  validate,
  type Draft,
  type StepId,
} from './wizard/model';
import { gap, type WizardCtx } from './wizard/ui';
import { t } from '../../i18n';
import { useFeatures } from '../../features';

const EDITABLE: AdCampaign['status'][] = ['draft', 'awaiting_payment'];

export default function CampaignWizard() {
  const { id } = useParams();
  const { maintenance } = useFeatures();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const vstatus = useVerificationStatus();
  const gate = useVerificationGate();

  const catalogue = useAsync(() => api.organizer.ads.catalogue(), []);
  const events = useAsync(() => api.organizer.events(), []);
  const [campaignId, setCampaignId] = useState<string | null>(id ?? null);
  const [campaign, setCampaign] = useState<AdCampaign | null>(null);
  const [draft, setDraft] = useState<Draft | null>(id ? null : emptyDraft());
  const [saved, setSaved] = useState<string>('');
  const [loadError, setLoadError] = useState('');
  const [step, setStep] = useState<StepId>('event');
  const [touched, setTouched] = useState<Set<StepId>>(() => new Set());
  const [serverIssues, setServerIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'save' | 'pay' | null>(null);
  const [check, setCheck] = useState<CheckState>({ status: 'idle', issues: [] });
  const [recheck, setRecheck] = useState(0);
  const [consent, setConsent] = useState(false);
  const [payError, setPayError] = useState('');
  const [notice, setNotice] = useState<PublicEvent | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);
  const autoName = useRef('');
  const prefilled = useRef(false);
  const pkgDefaulted = useRef(false);

  usePageHeader({ title: campaignId ? t('campaignWizard.editCampaign') : t('common.boostEvent'), back: { to: '/marketing/campaigns', label: t('common.campaigns') }, hideCreate: true });

  // Edit mode: load the campaign (drafts only).
  useEffect(() => {
    if (!id) return;
    api.organizer.ads.get(id).then(
      (v) => {
        setCampaign(v.campaign);
        const d = fromCampaign(v.campaign);
        autoName.current = '';
        setDraft(d);
        setSaved(JSON.stringify(d));
        setTouched(new Set(STEPS.map((s) => s.id)));
      },
      (e: Error) => setLoadError(e.message),
    );
  }, [id]);

  // New campaign: pick a sensible default package once the catalogue is in.
  useEffect(() => {
    if (id || !catalogue.data || !draft || pkgDefaulted.current) return;
    pkgDefaulted.current = true;
    const c = catalogue.data;
    const has = (k: string) => c.packages.some((p) => p.key === k);
    const key = c.socialAvailable && has('social_boost') ? 'social_boost' : has('marketplace_boost') ? 'marketplace_boost' : (c.packages[0]?.key ?? draft.packageKey);
    setDraft((d) => ({ ...d!, packageKey: key }));
  }, [catalogue.data, id]); // eslint-disable-line react-hooks/exhaustive-deps

  const evList = events.data ?? [];
  const pkg = draft && !isPostpaid(draft) ? catalogue.data?.packages.find((p) => p.key === draft.packageKey) : undefined;
  const allowed = draft && catalogue.data ? allowedChannels(draft, pkg, catalogue.data.socialAvailable, catalogue.data.controls) : { starticks: true, facebook: false, instagram: false };
  const event = evList.find((e) => e.id === draft?.eventId);
  const isNew = !campaign;
  const localIssues = useMemo(() => (draft ? validate(draft, { pkg, event, allowed, isNew }) : {}), [draft, pkg, event, allowed.starticks, allowed.facebook, allowed.instagram, isNew]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownLocal = Object.fromEntries(Object.entries(localIssues).filter(([k]) => touched.has(stepOf(k))));
  const issues = { ...shownLocal, ...serverIssues };

  function pickEvent(eventId: string, base?: Draft) {
    const e = evList.find((x) => x.id === eventId);
    setDraft((cur) => {
      const d = base ?? cur!;
      const prev = evList.find((x) => x.id === d.eventId);
      const next: Draft = { ...d, eventId };
      if (!e) return next;
      const name = t('campaignWizard.boostName', { title: e.title.slice(0, 60) });
      if (!d.name || d.name === autoName.current) {
        next.name = name;
        autoName.current = name;
      }
      const city = e.venue?.city;
      if (d.where === 'cities' && (!d.cities.length || (d.cities.length === 1 && d.cities[0] === prev?.venue?.city))) next.cities = city ? [city] : [];
      // Keep the campaign inside the event's run-up.
      const evStart = Date.parse(e.startsAt);
      const s = Date.parse(fromLocalInput(d.start));
      const en = Date.parse(fromLocalInput(d.end));
      if (Number.isFinite(en) && en > evStart - 60_000) next.end = toLocalInput(Math.max(s + DAY_MS, evStart - 60 * 60_000));
      const untouched = !d.creative.headline && !d.creative.primaryText;
      const prevAuto = prev && d.creative.headline === prev.title.slice(0, 40);
      if (untouched || prevAuto) next.creative = { ...d.creative, headline: e.title.slice(0, 40), primaryText: (e.summary || e.description || e.title).slice(0, 500) };
      return next;
    });
    setServerIssues({});
  }

  // ?eventId=… prefill (from the Boost buttons).
  useEffect(() => {
    if (id || prefilled.current || !events.data || !draft) return;
    prefilled.current = true;
    const want = sp.get('eventId');
    const e = want ? events.data.find((x) => x.id === want) : undefined;
    if (e && boostState(e) === 'ok') pickEvent(e.id);
    else if (want && e) setNotice(e);
  }, [events.data, id]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !!draft && (campaignId ? saved !== '' && JSON.stringify(draft) !== saved : touched.size > 0);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      if (leaving.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  // Review: ask the API (including Meta minimum daily budgets) whenever the campaign changes.
  const inputJson = draft && catalogue.data ? JSON.stringify(toInput(draft, allowed)) : '';
  const localCount = Object.keys(localIssues).length;
  useEffect(() => {
    if (step !== 'review' || !inputJson || localCount) return;
    let live = true;
    setCheck({ status: 'checking', issues: [] });
    const timer = setTimeout(() => {
      api.organizer.ads.validate(JSON.parse(inputJson)).then(
        (v) => live && setCheck(v.ok ? { status: 'ok', issues: [] } : { status: 'issues', issues: v.issues }),
        (err: unknown) => {
          if (!live) return;
          if (err instanceof ApiError && Object.keys(err.issues).length) {
            setServerIssues(err.issues);
            const k = Object.keys(err.issues)[0]!;
            setCheck({ status: 'error', issues: [], message: t('campaignWizard.fixItIn', { message: err.message, step: STEPS.find((s) => s.id === stepOf(k))?.label ?? t('campaignWizard.earlierSteps') }) });
          } else setCheck({ status: 'error', issues: [], message: err instanceof Error ? err.message : undefined });
        },
      );
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [step, inputJson, localCount, recheck]);

  if (loadError) return <Alert tone="error">{loadError}</Alert>;
  if (catalogue.error) return <Alert tone="error">{t('campaignWizard.couldntLoadAdPackages', { message: catalogue.error.message })}</Alert>;
  if (events.error) return <Alert tone="error">{t('campaignWizard.couldntLoadEventsMessage', { message: events.error.message })}</Alert>;
  if (!draft || !catalogue.data || !events.data) return <PageSpinner />;

  if (campaign && !EDITABLE.includes(campaign.status))
    return (
      <div className="card panel wz-locked">
        <h2>{t('campaignWizard.campaignCantEditedHere')}</h2>
        <p className="muted">
          {t('campaignWizard.replaceOnlyDraftsFully', { replace: campaign.status.replace('_', ' ') })}
        </p>
        <Link to={`/marketing/campaigns/${campaign.id}`} className={buttonClass('primary')} style={{ alignSelf: 'flex-start' }}>
          {t('campaignWizard.openCampaign')}{' '}<Icon name="arrowRight" size={18} />
        </Link>
      </div>
    );

  const ctx: WizardCtx = { catalogue: catalogue.data, events: evList, event, pkg, allowed, isNew, organizer: user?.organizerName ?? user?.name ?? 'you' };
  const verification = user?.isDemo ? 'demo' : vstatus;

  const update = (patchOrFn: Partial<Draft> | ((d: Draft) => Partial<Draft>)) => {
    setDraft((d) => {
      const patch = typeof patchOrFn === 'function' ? patchOrFn(d!) : patchOrFn;
      const next = { ...d!, ...patch };
      // Switching package: pull the end date into the new package's allowed length.
      if (patch.packageKey && patch.packageKey !== d!.packageKey && catalogue.data) {
        const p = catalogue.data.packages.find((x) => x.key === patch.packageKey);
        const lim = dayLimits(next, p);
        const days = daysOf(next);
        const s = Date.parse(fromLocalInput(next.start));
        if (Number.isFinite(s) && days > 0 && (days < lim.min || days > lim.max)) {
          const want = s + Math.min(lim.max, Math.max(lim.min, days)) * DAY_MS;
          next.end = toLocalInput(event ? Math.min(want, Date.parse(event.startsAt) - 60_000) : want);
        }
      }
      return next;
    });
    if (Object.keys(serverIssues).length) setServerIssues({});
    setPayError('');
  };

  const go = (s: StepId) => {
    setTouched((t) => new Set(t).add(step));
    setStep(s);
    setError('');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  function handleError(err: unknown) {
    if (gate.check(err)) return;
    if (err instanceof ApiError) {
      const keys = Object.keys(err.issues).filter((k) => k !== 'provider' && k !== 'verification');
      if (keys.length) {
        setServerIssues(err.issues);
        setTouched(new Set(STEPS.map((s) => s.id)));
        setStep(stepOf(keys[0]!));
      }
      if (err.issues.provider) setCheck({ status: 'issues', issues: [err.issues.provider] });
      setError(err.message);
    } else setError(t('common.somethingWentWrongPlease'));
  }

  async function persist(): Promise<AdCampaign | null> {
    setError('');
    try {
      const body = toInput(draft!, allowed);
      const c = campaignId ? await api.organizer.ads.update(campaignId, body) : await api.organizer.ads.create(body);
      setCampaign(c);
      setCampaignId(c.id);
      setSaved(JSON.stringify(draft));
      setServerIssues({});
      if (!campaignId) window.history.replaceState(window.history.state, '', `/marketing/campaigns/${c.id}/edit`);
      return c;
    } catch (err) {
      handleError(err);
      return null;
    }
  }

  async function saveDraft() {
    setBusy('save');
    const c = await persist();
    setBusy(null);
    if (c) toast(t('common.draftSaved'));
  }

  async function pay() {
    setPayError('');
    setTouched(new Set(STEPS.map((s) => s.id)));
    const first = Object.keys(localIssues)[0];
    if (first) {
      setStep(stepOf(first));
      setError(t('campaignWizard.fewDetailsNeedAttention'));
      return;
    }
    setBusy('pay');
    try {
      const c = await persist();
      if (!c) return;
      const v = await api.organizer.ads.validate(toInput(draft!, allowed));
      if (!v.ok) {
        setCheck({ status: 'issues', issues: v.issues });
        setPayError(t('campaignWizard.fixChecksAboveBefore'));
        return;
      }
      const r = await api.organizer.ads.submit(c.id, isPostpaid(draft!) ? consent : undefined);
      if (r.checkoutUrl) {
        leaving.current = true;
        window.location.assign(r.checkoutUrl);
        return;
      }
      toast(t('campaignWizard.submittedReviewWellLet'));
      nav(`/marketing/campaigns/${c.id}`);
    } catch (err) {
      if (gate.check(err)) return;
      if (err instanceof ApiError && err.issues.provider) setCheck({ status: 'issues', issues: [err.issues.provider] });
      if (err instanceof ApiError && Object.keys(err.issues).some((k) => k !== 'provider' && k !== 'verification' && k !== 'consent')) handleError(err);
      else setPayError(err instanceof ApiError ? err.message : t('common.somethingWentWrongPlease'));
    } finally {
      if (!leaving.current) setBusy(null);
    }
  }

  const setDays = (n: number) => {
    const s = Date.parse(fromLocalInput(draft.start));
    if (Number.isFinite(s)) update({ end: toLocalInput(s + n * DAY_MS - 60_000) });
  };

  const idx = STEPS.findIndex((s) => s.id === step);
  const next = STEPS[idx + 1];
  const prev = STEPS[idx - 1];
  const stepHasIssue = (s: StepId) => Object.keys(issues).some((k) => stepOf(k) === s);
  const unverified = verification !== 'approved' && verification !== 'demo';

  return (
    <div className="builder wz">
      <nav className="steps" aria-label={t('campaignWizard.campaignSetupSteps')}>
        <ol>
          {STEPS.map((s, i) => {
            const err = touched.has(s.id) && stepHasIssue(s.id) && s.id !== step;
            const done = touched.has(s.id) && !stepHasIssue(s.id) && s.id !== step && s.id !== 'review';
            const locked = !draft.eventId && s.id !== 'event';
            return (
              <li key={s.id}>
                <button
                  type="button"
                  className={cx('step', s.id === step && 'is-active', done && 'is-done', err && 'has-error')}
                  onClick={() => go(s.id)}
                  disabled={locked}
                  aria-current={s.id === step ? 'step' : undefined}
                  aria-label={`${s.label}${err ? t('campaignWizard.ariaNeedsAttention') : done ? t('campaignWizard.ariaDone') : ''}`}
                >
                  <span className="step__num">{err ? '!' : done ? <Icon name="check" size={14} /> : i + 1}</span>
                  <span className="step__text">
                    <strong>{s.label}</strong>
                    <span>{s.hint}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        {campaign && (
          <div className="steps__meta">
            <CampaignStatusBadge status={campaign.status} />
            <span className="text-xs muted">{t('campaignWizard.savedDraftOnlySee')}</span>
          </div>
        )}
      </nav>

      <div className="builder__form" ref={formRef}>
        {unverified && step !== 'review' && (
          <div className={`vnotice vnotice--${verification}`}>
            <Icon name={verification === 'pending' ? 'clock' : 'shield'} size={18} />
            <span className="vnotice__text">
              {verification === 'pending' ? (
                <>
                  <strong>{t('campaignWizard.verificationUnderReview')}</strong> {t('campaignWizard.setUpCampaignNow')}</>
              ) : (
                <>
                  <strong>{t('campaignWizard.verifyOrganizerAccountRun')}</strong> {t('campaignWizard.setUpSaveDraft')}</>
              )}
            </span>
            {verification !== 'pending' && (
              <Link to="/verification" className="linkbtn nowrap">
                {t('campaignWizard.verifyNow')}
              </Link>
            )}
          </div>
        )}
        {notice && step === 'event' && !draft.eventId && (
          <div className="alert alert--warning">
            <Icon name="lock" size={18} />
            <span className="spacer">
              {boostState(notice) === 'draft' ? t('campaignWizard.publishTitleBoost', { title: notice.title }) : t(boostState(notice) === 'sold_out' ? 'campaignWizard.cantBoostSoldOut' : 'campaignWizard.cantBoostStarted', { title: notice.title })}
            </span>
            {boostState(notice) === 'draft' && (
              <Link to={`/events/${notice.id}/edit`} className="linkbtn nowrap">
                {t('campaignWizard.openEvent')}
              </Link>
            )}
          </div>
        )}
        {error && <Alert tone="error">{error}</Alert>}

        {step === 'event' && <EventStep draft={draft} update={update} issues={issues} ctx={ctx} onPickEvent={(eid) => pickEvent(eid)} />}
        {step === 'package' && <PackageStep draft={draft} update={update} issues={issues} ctx={ctx} />}
        {step === 'schedule' && <ScheduleStep draft={draft} update={update} issues={issues} ctx={ctx} />}
        {step === 'channels' && <ChannelsStep draft={draft} update={update} issues={issues} ctx={ctx} />}
        {step === 'creative' && <CreativeStep draft={draft} update={update} issues={issues} ctx={ctx} previewInline />}
        {step === 'review' && (
          <ReviewStep
            draft={draft}
            ctx={ctx}
            localIssues={localIssues}
            check={check}
            onRecheck={() => setRecheck((n) => n + 1)}
            onGo={go}
            onSetDays={setDays}
            verification={verification}
            consent={consent}
            onConsent={setConsent}
            busy={busy === 'pay'}
            onPay={pay}
            payError={payError}
          />
        )}
        {gate.dialog}

        <div className="builder__nav">
          {prev ? (
            <Button variant="ghost" icon="arrowLeft" onClick={() => go(prev.id)} aria-label={t('campaignWizard.backTolowercase', { toLowerCase: prev.label.toLowerCase() })}>
              <span className="hide-sm">{t('campaignWizard.back')}</span>
            </Button>
          ) : (
            <span />
          )}
          <span className="spacer" />
          <span className="text-xs muted hide-sm nowrap" aria-live="polite">
            {campaignId ? (dirty ? t('common.unsavedChanges') : t('common.allChangesSaved')) : ''}
          </span>
          <Button variant="secondary" loading={busy === 'save'} disabled={!!busy || !draft.eventId || maintenance} title={maintenance ? t('maint.saving') : undefined} onClick={saveDraft}>
            {t('campaignWizard.saveDraft')}
          </Button>
          {next && (
            <Button
              onClick={() => {
                if (step === 'event' && !draft.eventId) {
                  setTouched((t) => new Set(t).add('event'));
                  setError(t('campaignWizard.chooseEventContinue'));
                  return;
                }
                go(next.id);
              }}
            >
              {t('common.continue')}{' '}<Icon name="arrowRight" size={18} />
            </Button>
          )}
        </div>
      </div>

      <aside className="builder__preview wz-aside" aria-label={step === 'creative' ? t('campaignWizard.adPreview') : t('campaignWizard.campaignSummary')}>
        {step === 'creative' ? (
          <div className="preview">
            <span className="eyebrow">{t('common.livePreview')}</span>
            <AdPreviews c={draft.creative} event={event} organizer={ctx.organizer} kinds={previewKinds(draft, allowed)} />
          </div>
        ) : (
          <Summary draft={draft} ctx={ctx} event={event} />
        )}
      </aside>
    </div>
  );
}

function Summary({ draft, ctx, event }: { draft: Draft; ctx: WizardCtx; event?: PublicEvent }) {
  const days = daysOf(draft);
  return (
    <div className="card wz-summary">
      <span className="eyebrow">{t('campaignWizard.summary')}</span>
      <div className="stack" style={gap(2)}>
        <strong className="truncate">{event?.title ?? t('campaignWizard.chooseEvent')}</strong>
        <span className="text-xs muted">
          {isPostpaid(draft) ? t('common.payTicketSales') : (ctx.pkg?.name ?? t('common.choosePackage'))}
          {days > 0 && t('campaignWizard.daysDayValue', { count: days })}
        </span>
      </div>
      <BudgetBreakdown draft={draft} ctx={ctx} />
      <p className="text-xs muted">
        {isPostpaid(draft) ? t('campaignWizard.youreChargedOnlyWhats', { usd: usd(draft.capCents) }) : t('campaignWizard.unusedMediaBudgetRefunded')}
      </p>
    </div>
  );
}
