import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Badge, Button, Cover, Field, Icon, Input, PageSpinner, Select, Spinner, Textarea, buttonClass, cx, useToast } from '@starticks/ui';
import { countryFlag, countryName, currencyInfo, currencyName, eventPath, formatCardDate, isStripeCurrency, priceLabel, type EventInput, type PublicEvent } from '@starticks/shared';
import { CATEGORIES } from '../i18n/shared';
import { api, CUSTOMER_URL } from '../api';
import { useAuth } from '../auth';
import { isUnverified } from '../lib';
import { usePageHeader } from '../components/Shell';
import { useVerificationGate, useVerificationStatus } from '../components/verification';
import { emojiFor, StatusBadge } from '../components/bits';
import { CountryPicker, CurrencyPicker } from '../components/RegionPickers';
import { useOrgAccount } from '../useOrgAccount';
import { BoostButton } from '../marketing-shared';
import { TemplatePicker } from '../studio/TemplatePicker';
import { sampleTicket, useTemplates } from '../studio/lib';
import type { PrintableTicket, VerificationStatus } from '@starticks/shared';
import {
  STEPS,
  TIMEZONES,
  cleanPrice,
  defaultPrice,
  emptyDraft,
  fromEvent,
  needsUsTaxAddress,
  US_STATE_CODES,
  newEventDefaults,
  newTier,
  pricePlaceholder,
  stepComplete,
  stepOf,
  tierMinor,
  toPayload,
  validate,
  wallToIso,
  withCountry,
  withCurrency,
  type Draft,
  type StepId,
  type TierDraft,
} from './builder-model';
import { currentLanguage, t as tr } from '../i18n';
import { featureMessage, useFeatures } from '../features';

const gap = (g: number) => ({ '--gap': `${g}px` }) as CSSProperties;

export function Builder() {
  const { id } = useParams();
  const toast = useToast();
  const { user, requireVerified } = useAuth();
  const { account } = useOrgAccount();
  // Created once: a new draft starts from the organizer profile's country/currency (or a guess from the browser).
  const [initial] = useState(() => (id ? null : emptyDraft(newEventDefaults(account?.organizerProfile))));
  const [draft, setDraft] = useState<Draft | null>(initial);
  const [saved, setSaved] = useState<string>(initial ? JSON.stringify(initial) : '');
  const [event, setEvent] = useState<PublicEvent | null>(null);
  const [step, setStep] = useState<StepId>('basics');
  const [visited, setVisited] = useState<Set<StepId>>(() => new Set(['basics']));
  const [showErrors, setShowErrors] = useState(false);
  const [serverIssues, setServerIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'save' | 'publish' | null>(null);
  const [published, setPublished] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const templates = useTemplates();
  const gate = useVerificationGate();
  const vstatus = useVerificationStatus();
  const features = useFeatures();
  /** Maintenance mode: the API refuses event changes, so saving and publishing wait until it's over. */
  const maint = features.maintenance;
  const [errorWarn, setErrorWarn] = useState(false);
  /** Publishing refused: the admin requires Stripe onboarding before paid USD tickets go on sale. */
  const [onboardingNeeded, setOnboardingNeeded] = useState(false);
  usePageHeader({ title: id || event ? tr('builder.editEvent') : tr('common.createEvent'), back: { to: '/events', label: tr('common.events') }, hideCreate: true });

  useEffect(() => {
    if (!id) return;
    api.organizer.event(id).then(
      (e) => {
        const d = fromEvent(e);
        setEvent(e);
        setDraft(d);
        setSaved(JSON.stringify(d));
      },
      (e: Error) => setError(e.message),
    );
  }, [id]);

  // Team admins: the organization's defaults load after mount; apply them while the new draft is untouched.
  const profile = account?.organizerProfile;
  useEffect(() => {
    if (id || event || !account || !draft || JSON.stringify(draft) !== saved) return;
    const def = newEventDefaults(profile);
    if (def.country === draft.country && def.currency === draft.currency) return;
    const next = { ...draft, ...withCurrency(draft, def.currency, def.currencyManual), country: def.country };
    setDraft(next);
    setSaved(JSON.stringify(next));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.id, profile?.country, profile?.currency]);

  const dirty = !!draft && JSON.stringify(draft) !== saved;
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const localIssues = useMemo(() => (draft ? validate(draft) : {}), [draft]);
  const issues = showErrors ? { ...localIssues, ...serverIssues } : serverIssues;

  if (error && !draft) return <Alert tone="error">{error}</Alert>;
  if (!draft) return <PageSpinner />;

  const update = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d!, ...patch }));
    if (Object.keys(serverIssues).length) setServerIssues({});
  };

  const go = (s: StepId) => {
    setStep(s);
    setVisited((v) => new Set(v).add(s));
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  async function save(): Promise<PublicEvent | null> {
    setError('');
    setShowErrors(true);
    const local = validate(draft!);
    const firstKey = Object.keys(local)[0];
    if (firstKey) {
      go(stepOf(firstKey));
      setError(tr('builder.fewDetailsNeedAttention'));
      return null;
    }
    try {
      const body = toPayload(draft!) as EventInput;
      const e = event ? await api.organizer.update(event.id, body) : await api.organizer.create(body);
      const d = fromEvent(e);
      setEvent(e);
      setDraft(d);
      setSaved(JSON.stringify(d));
      setServerIssues({});
      // Update the URL without remounting (the new/edit routes are separate route elements).
      if (!event) window.history.replaceState(window.history.state, '', `/events/${e.id}/edit`);
      return e;
    } catch (err) {
      const paused = featureMessage(err);
      setErrorWarn(!!paused);
      if (paused) setError(paused);
      else if (err instanceof ApiError) {
        setServerIssues(err.issues);
        const k = Object.keys(err.issues)[0];
        if (k) go(stepOf(k));
        setError(err.message);
      } else setError(tr('common.somethingWentWrongPlease'));
      return null;
    }
  }

  async function saveDraft() {
    setBusy('save');
    const e = await save();
    setBusy(null);
    if (e) toast(e.status === 'published' ? tr('builder.changesSaved') : tr('common.draftSaved'));
  }

  async function publish() {
    if (!draft!.coverUrl) {
      setShowErrors(true);
      go('details');
      setError(tr('builder.addCoverImageBefore'));
      return;
    }
    setBusy('publish');
    setOnboardingNeeded(false);
    const e = await save();
    if (e) {
      const attempt = async () => {
        const p = e.status === 'published' ? e : await api.organizer.publish(e.id);
        setEvent(p);
        setPublished(true);
        go('publish');
      };
      try {
        await attempt();
      } catch (err) {
        if (isUnverified(err)) {
          // Confirm the email in the dialog, then publish again; the draft is already saved.
          setBusy(null);
          await requireVerified(tr('common.confirmEmailPublishEvents'));
          setBusy('publish');
          try {
            await attempt();
          } catch (err2) {
            if (!gate.check(err2)) setError(featureMessage(err2) ?? (err2 instanceof ApiError ? err2.message : tr('builder.couldntPublish')));
          }
        } else if (err instanceof ApiError && err.issues?.code === 'organizer_onboarding_required') {
          // Admin requires Stripe onboarding before paid USD events can go live: point to the Payouts page.
          setOnboardingNeeded(true);
        } else if (!gate.check(err)) {
          const paused = featureMessage(err);
          setErrorWarn(!!paused);
          setError(paused ?? (err instanceof ApiError ? err.message : tr('builder.couldntPublish')));
        }
      }
    }
    setBusy(null);
  }

  const stepIdx = STEPS.findIndex((s) => s.id === step);
  const next = STEPS[stepIdx + 1];
  const prev = STEPS[stepIdx - 1];
  const tierIssues = (i: number, f: string) => issues[`tiers.${i}.${f}`];
  const lang = currentLanguage();
  const currencyLocked = draft.tiers.some((x) => x.sold > 0);
  const cardsOff = !isStripeCurrency(draft.currency);
  const hasPaid = draft.tiers.some((x) => !x.free);
  const countryHint = draft.country
    ? currencyLocked || draft.currencyManual
      ? tr('money.countryHintKept', { currency: draft.currency })
      : tr('money.countryHintFollows', { currency: draft.currency })
    : tr('money.countryHintEmpty');
  const countryField = (
    <Field label={tr('builder.country')} error={issues.country} hint={countryHint}>
      {(p) => <CountryPicker field={p} value={draft.country} onChange={(c) => update(withCountry(draft, c))} />}
    </Field>
  );

  return (
    <div className="builder">
      <nav className="steps" aria-label={tr('builder.eventSetupSteps')}>
        <ol>
          {STEPS.map((s, i) => {
            const done = s.id === 'publish' ? event?.status === 'published' : (!!event || (visited.has(s.id) && s.id !== step)) && stepComplete(s.id, draft, localIssues);
            const err = showErrors && Object.keys(issues).some((k) => stepOf(k) === s.id);
            return (
              <li key={s.id}>
                <button className={cx('step', s.id === step && 'is-active', done && 'is-done', err && 'has-error')} onClick={() => go(s.id)} aria-current={s.id === step ? 'step' : undefined}>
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
        {event && (
          <div className="steps__meta">
            <StatusBadge event={event} />
            <Link to={`/events/${event.id}/attendees`} className="text-sm" style={{ fontWeight: 700 }}>
              {tr('builder.manageAttendees')}
            </Link>
            <div className="steps__boost">
              <BoostButton event={event} block />
              {event.status === 'published' && <span className="text-xs muted">{tr('builder.promoteStarticksFacebookInstagram')}</span>}
            </div>
          </div>
        )}
      </nav>

      <div className="builder__form" ref={formRef}>
        {event?.status === 'published' && step !== 'publish' && (
          <div className="card builder-boost-sm">
            <span className="text-sm spacer">{tr('builder.promoteEventStarticksFacebook')}</span>
            <BoostButton event={event} />
          </div>
        )}
        {error && <Alert tone={errorWarn ? 'warning' : 'error'}>{error}</Alert>}
        {onboardingNeeded && (
          <div className="card onboarding-cta" role="alert">
            <span className="onboarding-cta__icon" aria-hidden="true">
              <Icon name="dollar" size={22} />
            </span>
            <div className="onboarding-cta__text">
              <strong>{tr('onboard.publishBlockedTitle')}</strong>
              <p className="text-sm muted">{tr('onboard.publishBlockedBody')}</p>
            </div>
            <Link to="/payouts" className={buttonClass('primary')}>
              {tr('onboard.setUpPayouts')}
            </Link>
          </div>
        )}

        {step === 'basics' && (
          <Panel title={tr('builder.basics')} sub={tr('builder.nameEventTellPeople')}>
            <Field label={tr('builder.eventTitle')} error={issues.title} hint={tr('builder.length120ClearDescriptive', { length: draft.title.length })}>
              {(p) => <Input {...p} maxLength={120} value={draft.title} placeholder={tr('builder.eGSunsetJazz')} onChange={(e) => update({ title: e.target.value })} />}
            </Field>
            <Field label={tr('builder.summary')} optional error={issues.summary} hint={tr('builder.length240ShownEvent', { length: draft.summary.length })}>
              {(p) => <Textarea {...p} rows={3} style={{ minHeight: 88 }} maxLength={240} value={draft.summary} placeholder={tr('builder.oneTwoSentencesSell')} onChange={(e) => update({ summary: e.target.value })} />}
            </Field>
            <Field label={tr('builder.category')} error={issues.category}>
              {(p) => (
                <Select {...p} value={draft.category} onChange={(e) => update({ category: e.target.value as Draft['category'] })}>
                  <option value="">{tr('builder.chooseCategory')}</option>
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.icon} {c.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <TagInput tags={draft.tags} onChange={(tags) => update({ tags })} />
          </Panel>
        )}

        {step === 'when' && (
          <Panel title={tr('builder.dateLocation')} sub={tr('builder.helpPeoplePlanFind')}>
            <div className="grid2">
              <Field label={tr('builder.starts')} error={issues.startsAt}>
                {(p) => <Input {...p} type="datetime-local" value={draft.start} onChange={(e) => update({ start: e.target.value })} />}
              </Field>
              <Field label={tr('builder.ends')} error={issues.endsAt}>
                {(p) => <Input {...p} type="datetime-local" value={draft.end} min={draft.start} onChange={(e) => update({ end: e.target.value })} />}
              </Field>
            </div>
            <Field label={tr('builder.timeZone')} error={issues.timezone}>
              {(p) => (
                <Select {...p} value={draft.timezone} onChange={(e) => update({ timezone: e.target.value })}>
                  {[...new Set([draft.timezone, ...TIMEZONES])].map((tz) => (
                    <option key={tz} value={tz}>
                      {tz.replace(/_/g, ' ')}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <div className="field">
              <span className="field__label" id="fmt-label">{tr('builder.locationType')}</span>
              <div className="segmented" role="radiogroup" aria-labelledby="fmt-label">
                {(
                  [
                    ['in_person', tr('builder.venue'), 'pin'],
                    ['online', tr('builder.onlineEvent'), 'globe'],
                  ] as const
                ).map(([v, l, ic]) => (
                  <button key={v} role="radio" aria-checked={draft.format === v} className="segmented__opt" onClick={() => update({ format: v })}>
                    <Icon name={ic} size={18} /> {l}
                  </button>
                ))}
              </div>
            </div>
            {draft.format === 'in_person' ? (
              <div className="stack">
                <Field label={tr('builder.venueName')} error={issues['venue.name']}>
                  {(p) => <Input {...p} value={draft.venue.name} placeholder={tr('builder.eGLanternTheater')} onChange={(e) => update({ venue: { ...draft.venue, name: e.target.value } })} />}
                </Field>
                <Field label={tr('builder.streetAddress')} optional error={issues['venue.address']}>
                  {(p) => <Input {...p} autoComplete="street-address" value={draft.venue.address} onChange={(e) => update({ venue: { ...draft.venue, address: e.target.value } })} />}
                </Field>
                <div className="grid2">
                  <Field label={tr('common.city')} error={issues['venue.city']}>
                    {(p) => <Input {...p} autoComplete="address-level2" value={draft.venue.city} onChange={(e) => update({ venue: { ...draft.venue, city: e.target.value } })} />}
                  </Field>
                  {countryField}
                </div>
                {(draft.country === 'US' || needsUsTaxAddress(draft)) && (
                  <div className="stack" style={{ '--gap': '8px' } as CSSProperties}>
                    <div className="grid2">
                      <Field label={tr('tax.state')} optional={!needsUsTaxAddress(draft)} error={issues['venue.region']}>
                        {(p) => (
                          <Select {...p} autoComplete="address-level1" value={draft.venue.region ?? ''} onChange={(e) => update({ venue: { ...draft.venue, region: e.target.value } })}>
                            <option value="">{tr('tax.chooseStatePlaceholder')}</option>
                            {US_STATE_CODES.map(([code, name]) => (
                              <option key={code} value={code}>
                                {name} ({code})
                              </option>
                            ))}
                          </Select>
                        )}
                      </Field>
                      <Field label={tr('tax.zip')} optional={!needsUsTaxAddress(draft)} error={issues['venue.postalCode']}>
                        {(p) => (
                          <Input
                            {...p}
                            autoComplete="postal-code"
                            inputMode="numeric"
                            maxLength={10}
                            placeholder="10001"
                            value={draft.venue.postalCode ?? ''}
                            onChange={(e) => update({ venue: { ...draft.venue, postalCode: e.target.value.replace(/[^0-9-]/g, '') } })}
                          />
                        )}
                      </Field>
                    </div>
                    <p className="text-xs muted tax-why">
                      <Icon name="help" size={14} /> {tr('tax.why')}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <>
                <Field label={tr('builder.linkJoin')} hint={tr('builder.onlySharedTicketHolders')} error={issues.onlineUrl}>
                  {(p) => <Input {...p} type="url" value={draft.onlineUrl} placeholder="https://" onChange={(e) => update({ onlineUrl: e.target.value })} />}
                </Field>
                {countryField}
              </>
            )}
          </Panel>
        )}

        {step === 'details' && (
          <Panel title={tr('builder.details')} sub={tr('builder.greatImageDescriptionWhat')}>
            <CoverUpload url={draft.coverUrl} error={issues.coverUrl ?? (showErrors && !draft.coverUrl ? tr('builder.addCoverImagePublish') : undefined)} onChange={(coverUrl) => update({ coverUrl })} seed={event?.id ?? 'new'} />
            <Field label={tr('builder.description')} optional error={issues.description} hint={tr('builder.tolocalestring10000Lineup', { toLocaleString: draft.description.length.toLocaleString() })}>
              {(p) => <Textarea {...p} rows={10} maxLength={10000} value={draft.description} onChange={(e) => update({ description: e.target.value })} />}
            </Field>
            <Field label={tr('builder.refundPolicy')}>
              {(p) => (
                <Select {...p} value={draft.refundPolicy} onChange={(e) => update({ refundPolicy: e.target.value as Draft['refundPolicy'] })}>
                  <option value="1_day">{tr('builder.refundsUp1Day')}</option>
                  <option value="7_days">{tr('builder.refundsUp7Days')}</option>
                  <option value="30_days">{tr('builder.refundsUp30Days')}</option>
                  <option value="none">{tr('builder.noRefunds')}</option>
                </Select>
              )}
            </Field>
          </Panel>
        )}

        {step === 'tickets' && (
          <Panel title={tr('common.tickets')} sub={tr('builder.createTicketTypesEarly')}>
            <Field
              label={tr('money.currency')}
              error={issues.currency}
              hint={currencyLocked ? tr('money.currencyLocked') : tr('money.currencyHint', { name: currencyName(draft.currency, lang) })}
            >
              {(p) => (
                <div className="row" style={{ alignItems: 'center', gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <CurrencyPicker field={p} value={draft.currency} disabled={currencyLocked} onChange={(c) => update(withCurrency(draft, c))} />
                  </div>
                  {currencyLocked && <Icon name="lock" size={18} className="muted" />}
                </div>
              )}
            </Field>
            {!features.paidTickets && (
              <Alert tone="warning">
                <span>
                  <strong>{tr('feature.paidOffTitle')}</strong> {tr('feature.paidOffBuilder')}
                </span>
              </Alert>
            )}
            {cardsOff && !issues.currency && (
              <Alert tone={hasPaid ? 'error' : 'warning'}>
                <span>
                  <strong>{tr('money.noCardPaymentsTitle', { currency: draft.currency })}</strong> {tr('money.noCardPaymentsBody')}
                </span>
              </Alert>
            )}
            {issues.tiers && <Alert tone="error">{issues.tiers}</Alert>}
            <div className="stack">
              {draft.tiers.map((t, i) => (
                <TierCard
                  key={t.key}
                  tier={t}
                  index={i}
                  currency={draft.currency}
                  canRemove={draft.tiers.length > 1 && t.sold === 0}
                  err={(f) => tierIssues(i, f)}
                  onChange={(patch) => update({ tiers: draft.tiers.map((x) => (x.key === t.key ? { ...x, ...patch } : x)) })}
                  onRemove={() => update({ tiers: draft.tiers.filter((x) => x.key !== t.key) })}
                />
              ))}
            </div>
            {draft.tiers.length < 10 && (
              <Button variant="secondary" icon="plus" onClick={() => update({ tiers: [...draft.tiers, newTier({ name: '', price: '', capacity: '50', free: cardsOff })] })}>
                {tr('builder.addTicketType')}
              </Button>
            )}
            <p className="text-xs muted">{tr('builder.pricesCurrencyAttendeesPay', { currency: draft.currency })}</p>
          </Panel>
        )}

        {step === 'tickets' && (
          <Panel title={tr('builder.ticketDesign')} sub={tr('builder.howPrintedDownloadableTickets')}>
            {issues.ticketTemplateId && <Alert tone="error">{issues.ticketTemplateId}</Alert>}
            <TemplatePicker
              templates={templates.all}
              value={draft.ticketTemplateId}
              onChange={(ticketTemplateId) => update({ ticketTemplateId })}
              ticket={draftTicket(draft, user?.organizerName)}
            />
          </Panel>
        )}

        {step === 'publish' && (
          <PublishStep
            draft={draft}
            issues={localIssues}
            event={event}
            published={published}
            onGo={go}
            verification={vstatus}
          />
        )}
        {gate.dialog}

        <div className="builder__nav">
          {prev ? (
            <Button variant="ghost" icon="arrowLeft" onClick={() => go(prev.id)}>
              {prev.label}
            </Button>
          ) : (
            <span />
          )}
          <span className="spacer" />
          <span className="text-xs muted hide-sm nowrap">{dirty ? tr('common.unsavedChanges') : event ? tr('common.allChangesSaved') : ''}</span>
          {maint && <span className="text-xs muted builder__maint" role="note">{tr('maint.saving')}</span>}
          <Button variant="secondary" loading={busy === 'save'} disabled={!!busy || maint} title={maint ? tr('maint.saving') : undefined} onClick={saveDraft}>
            {event?.status === 'published' ? tr('common.save') : tr('builder.saveDraft')}
          </Button>
          {next ? (
            <Button onClick={() => go(next.id)}>
              {tr('common.continue')}{' '}<Icon name="arrowRight" size={18} />
            </Button>
          ) : (
            <Button loading={busy === 'publish'} disabled={!!busy || maint || (event?.status === 'published' && !dirty)} title={maint ? tr('maint.saving') : undefined} onClick={publish}>
              {event?.status === 'published' ? tr('builder.updateLiveEvent') : tr('builder.publishEvent')}
            </Button>
          )}
        </div>
      </div>

      <aside className="builder__preview" aria-label={tr('builder.attendeePreview')}>
        <div className="preview">
          <span className="eyebrow">{tr('common.preview')}</span>
          <PreviewCard draft={draft} organizer={user!.organizerName!} seed={event?.id ?? 'new'} />
          <p className="text-xs muted">{tr('builder.howEventAppearsSearch')}</p>
        </div>
      </aside>
    </div>
  );
}

function Panel({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <section className="card panel">
      <header>
        <h2>{title}</h2>
        <p className="muted">{sub}</p>
      </header>
      <div className="stack" style={gap(20)}>
        {children}
      </div>
    </section>
  );
}

function TagInput({ tags, onChange }: { tags: string[]; onChange: (t: string[]) => void }) {
  const [text, setText] = useState('');
  const add = () => {
    const t = text.trim().replace(/,$/, '').slice(0, 30);
    if (t && !tags.includes(t) && tags.length < 10) onChange([...tags, t]);
    setText('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add();
    } else if (e.key === 'Backspace' && !text && tags.length) onChange(tags.slice(0, -1));
  };
  return (
    <Field label={tr('builder.tags')} optional hint={tr('builder.pressEnterAddUp')}>
      {(p) => (
        <div className="taginput">
          {tags.map((t) => (
            <span key={t} className="tag">
              {t}
              <button aria-label={tr('builder.removeT', { t })} onClick={() => onChange(tags.filter((x) => x !== t))}>
                <Icon name="x" size={12} />
              </button>
            </span>
          ))}
          <input {...p} value={text} placeholder={tags.length ? '' : tr('builder.eGJazzRooftop')} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onBlur={add} />
        </div>
      )}
    </Field>
  );
}

function CoverUpload({ url, error, onChange, seed }: { url: string; error?: string; onChange: (u: string) => void; seed: string }) {
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [link, setLink] = useState('');
  const input = useRef<HTMLInputElement>(null);

  async function upload(file?: File) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return setErr(tr('common.useJpgPngWebp'));
    if (file.size > 5 * 1024 * 1024) return setErr(tr('common.imageOver5Mb'));
    setErr('');
    setBusy(true);
    try {
      onChange(await api.organizer.uploadImage(file));
    } catch (e) {
      setErr(e instanceof Error ? e.message : tr('common.uploadFailed'));
    } finally {
      setBusy(false);
    }
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    upload(e.dataTransfer.files[0]);
  };

  return (
    <div className="field">
      <span className="field__label">{tr('builder.coverImage')}</span>
      {url ? (
        <div className="coverprev">
          <Cover src={url} alt={tr('builder.eventCover')} seed={seed} />
          <div className="coverprev__actions">
            <Button size="sm" variant="secondary" icon="upload" onClick={() => input.current?.click()}>{tr('common.replace')}</Button>
            <Button size="sm" variant="secondary" icon="trash" onClick={() => onChange('')}>{tr('common.remove')}</Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className={cx('dropzone', drag && 'is-drag', error && 'is-error')}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
        >
          {busy ? <Spinner label={tr('builder.uploading')} /> : <span className="dropzone__icon"><Icon name="image" size={26} /></span>}
          <strong>{busy ? tr('builder.uploading2') : tr('builder.dragDropImageClick')}</strong>
          <span className="text-xs muted">{tr('builder.jpgPngWebpUp')}</span>
        </button>
      )}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => upload(e.target.files?.[0] ?? undefined)} />
      {(err || error) && <span className="field__error" role="alert">{err || error}</span>}
      {!url && (
        <div className="row coverlink">
          <Input aria-label={tr('builder.pasteImageUrl')} type="url" placeholder={tr('builder.pasteImageUrl2')} value={link} onChange={(e) => setLink(e.target.value)} />
          <Button variant="secondary" disabled={!/^https?:\/\/\S+/.test(link)} onClick={() => { onChange(link.trim()); setLink(''); }}>
            {tr('builder.useUrl')}
          </Button>
        </div>
      )}
    </div>
  );
}

function TierCard({ tier, index, currency, canRemove, err, onChange, onRemove }: { tier: TierDraft; index: number; currency: string; canRemove: boolean; err: (f: string) => string | undefined; onChange: (p: Partial<TierDraft>) => void; onRemove: () => void }) {
  const info = currencyInfo(currency);
  // Only real symbols go inside the field; the ISO code is already in the label.
  const symbol = info.symbol ?? '';
  return (
    <div className="tier card">
      <div className="tier__head">
        <span className="tier__num">{index + 1}</span>
        <strong className="truncate">{tier.name || tr('builder.newTicketType')}</strong>
        {tier.sold > 0 && <Badge tone="brand">{tr('builder.soldSold', { sold: tier.sold })}</Badge>}
        <span className="spacer" />
        <label className="check">
          <input type="checkbox" checked={tier.free} onChange={(e) => onChange({ free: e.target.checked, ...(!e.target.checked && !tier.price ? { price: defaultPrice(currency) } : {}) })} /> {tr('builder.free')}
        </label>
        <Button variant="ghost" size="sm" icon="trash" aria-label={tr('builder.removeTicketType')} title={tier.sold > 0 ? tr('builder.ticketTypesSalesCant') : undefined} disabled={!canRemove} onClick={onRemove} />
      </div>
      <div className="tier__grid">
        <Field label={tr('builder.name')} error={err('name')}>
          {(p) => <Input {...p} value={tier.name} placeholder={tr('builder.eGEarlyBird')} onChange={(e) => onChange({ name: e.target.value })} />}
        </Field>
        <Field label={<>{tr('builder.price')} <span className="muted" style={{ fontWeight: 600 }}>· {currency}</span></>} error={err('price')}>
          {(p) => (
            <div className="money">
              {symbol && <span aria-hidden="true">{symbol}</span>}
              <Input
                {...p}
                style={symbol ? { paddingLeft: `calc(${symbol.length}ch + ${symbol.length > 1 ? 20 : 16}px)` } : { paddingLeft: 14 }}
                inputMode={info.decimals ? 'decimal' : 'numeric'}
                disabled={tier.free}
                value={tier.free ? '0' : tier.price}
                placeholder={pricePlaceholder(currency)}
                onChange={(e) => onChange({ price: cleanPrice(e.target.value, currency) })}
              />
            </div>
          )}
        </Field>
        <Field label={tr('builder.quantity')} error={err('capacity')} hint={tier.sold ? tr('builder.leastSold', { sold: tier.sold }) : undefined}>
          {(p) => <Input {...p} inputMode="numeric" value={tier.capacity} onChange={(e) => onChange({ capacity: e.target.value.replace(/\D/g, '') })} />}
        </Field>
        <Field label={tr('builder.perOrder')} error={err('maxPerOrder')}>
          {(p) => <Input {...p} inputMode="numeric" value={tier.maxPerOrder} onChange={(e) => onChange({ maxPerOrder: e.target.value.replace(/\D/g, '') })} />}
        </Field>
      </div>
      <Field label={tr('builder.description')} optional error={err('description')}>
        {(p) => <Input {...p} maxLength={240} value={tier.description} placeholder={tr('builder.whatsIncludedTicket')} onChange={(e) => onChange({ description: e.target.value })} />}
      </Field>
    </div>
  );
}

function PreviewCard({ draft, organizer, seed }: { draft: Draft; organizer: string; seed: string }) {
  const iso = wallToIso(draft.start, draft.timezone);
  const prices = draft.tiers.map((t) => tierMinor(t, draft.currency) || 0);
  const country = draft.country ? countryName(draft.country, currentLanguage()) : '';
  return (
    <article className="pcard">
      <Cover src={draft.coverUrl} alt="" seed={seed} emoji={draft.category ? emojiFor(draft.category) : '🎟️'} />
      <div className="pcard__body">
        <h3 className={cx(!draft.title && 'muted')}>{draft.title || tr('builder.eventTitle2')}</h3>
        <span className="pcard__date">{iso ? formatCardDate(iso, draft.timezone) : tr('builder.dateTime')}</span>
        <span className="text-sm muted truncate">
          {draft.format === 'online' ? tr('builder.onlineEvent') : [draft.venue.name, draft.venue.city].filter(Boolean).join(' · ') || tr('builder.venue')}
        </span>
        {country && (
          <span className="text-sm muted pcard__country">
            <span aria-hidden="true">{countryFlag(draft.country)}</span> {country}
          </span>
        )}
        <span className="pcard__price">{prices.length ? priceLabel(Math.min(...prices), Math.max(...prices), draft.currency) : tr('builder.free')}</span>
        <span className="text-xs muted">
          <Icon name="user" size={12} style={{ verticalAlign: '-1px' }} /> {organizer}
        </span>
      </div>
    </article>
  );
}

function PublishStep({ draft, issues, event, published, onGo, verification }: { draft: Draft; issues: Record<string, string>; event: PublicEvent | null; published: boolean; onGo: (s: StepId) => void; verification: VerificationStatus }) {
  const toast = useToast();
  const has = (s: StepId) => !Object.keys(issues).some((k) => stepOf(k) === s);
  const checks: { label: string; ok: boolean; step: StepId; optional?: boolean }[] = [
    { label: tr('builder.titleCategory'), ok: !!draft.title.trim() && !!draft.category && has('basics'), step: 'basics' },
    { label: tr('builder.dateTime'), ok: !issues.startsAt && !issues.endsAt, step: 'when' },
    { label: draft.format === 'online' ? tr('builder.onlineLink') : tr('builder.venueCity'), ok: has('when'), step: 'when' },
    { label: tr('builder.coverImage'), ok: !!draft.coverUrl, step: 'details' },
    { label: tr('builder.leastOneValidTicket'), ok: has('tickets'), step: 'tickets' },
    { label: tr('builder.description'), ok: draft.description.trim().length >= 40, step: 'details', optional: true },
  ];
  const url = event ? CUSTOMER_URL + eventPath(event) : '';

  if (published && event?.status === 'published')
    return (
      <section className="card panel published">
        <div className="published__icon"><Icon name="check" size={32} /></div>
        <h2>{tr('builder.youreLive')}</h2>
        <p className="muted">{tr('builder.titleNowSaleShare', { title: event.title })}</p>
        <div className="copylink">
          <Input readOnly value={url} aria-label={tr('builder.publicEventLink')} onFocus={(e) => e.currentTarget.select()} />
          <Button
            icon="copy"
            onClick={() => {
              navigator.clipboard?.writeText(url).then(() => toast(tr('builder.linkCopied')), () => toast(tr('builder.couldntCopy'), 'error'));
            }}
          >
            {tr('builder.copyLink')}
          </Button>
        </div>
        <div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
          <BoostButton event={event} size="md" label={tr('builder.boostEvent')} />
          <a className={buttonClass('secondary')} href={url} target="_blank" rel="noreferrer">
            <Icon name="external" size={18} /> {tr('builder.viewEventPage')}
          </a>
          <Link className={buttonClass('ghost')} to="/events">{tr('builder.backEvents')}</Link>
        </div>
      </section>
    );

  const required = checks.filter((c) => !c.optional);
  const ready = required.every((c) => c.ok);
  const lang = currentLanguage();
  return (
    <Panel title={event?.status === 'published' ? tr('builder.eventLive') : tr('builder.readyPublish')} sub={ready ? tr('builder.everythingRequiredPlace') : tr('builder.finishTheseItemsPublish')}>
      <dl className="pubsummary">
        <div>
          <dt>{tr('builder.country')}</dt>
          <dd>{draft.country ? `${countryFlag(draft.country)} ${countryName(draft.country, lang)}` : <button className="linkbtn" onClick={() => onGo('when')}>{tr('builder.add')}</button>}</dd>
        </div>
        <div>
          <dt>{tr('money.currency')}</dt>
          <dd>{`${draft.currency} · ${currencyName(draft.currency, lang)}`}</dd>
        </div>
      </dl>
      {issues.currency && (
        <Alert tone="error">
          {issues.currency}{' '}
          <button className="linkbtn" onClick={() => onGo('tickets')}>{tr('builder.fix')}</button>
        </Alert>
      )}
      <ul className="pubchecks">
        {checks.map((c) => (
          <li key={c.label} className={c.ok ? 'is-ok' : c.optional ? 'is-opt' : 'is-missing'}>
            <span className="pubchecks__dot">{c.ok ? <Icon name="check" size={14} /> : null}</span>
            <span className="spacer">
              {c.label}
              {c.optional && <span className="muted text-xs"> {tr('builder.recommended')}</span>}
            </span>
            {!c.ok && (
              <button className="linkbtn" onClick={() => onGo(c.step)}>
                {c.optional ? tr('builder.add') : tr('builder.fix')}
              </button>
            )}
          </li>
        ))}
      </ul>
      {verification !== 'approved' && event?.status !== 'published' && (
        <div className={`vnotice vnotice--${verification}`}>
          <Icon name={verification === 'pending' ? 'clock' : 'shield'} size={18} />
          <span className="vnotice__text">
            {verification === 'pending' ? (
              <>
                <strong>{tr('builder.verificationUnderReview')}</strong> {tr('builder.saveEventDraftNow')}</>
            ) : verification === 'rejected' ? (
              <>
                <strong>{tr('builder.verificationNeedsChanges')}</strong> {tr('builder.fixResubmitDetailsPublish')}</>
            ) : (
              <>
                <strong>{tr('builder.verifyOrganizerAccountPublish')}</strong> {tr('builder.takesAbout5Minutes')}</>
            )}
          </span>
          {verification !== 'pending' && (
            <Link to="/verification" className="linkbtn nowrap">
              {verification === 'rejected' ? tr('builder.fixDetails') : tr('builder.verifyNow')}
            </Link>
          )}
        </div>
      )}
      {event?.status === 'published' && url && (
        <Alert tone="info">
          {tr('builder.live')}{' '}<a href={url} target="_blank" rel="noreferrer">{url}</a>
        </Alert>
      )}
    </Panel>
  );
}

/** Sample ticket built from the event being edited, so design previews show the real title, date and venue. */
function draftTicket(d: Draft, organizerName?: string): PrintableTicket {
  const base = sampleTicket(organizerName);
  const tier = d.tiers[0];
  const start = wallToIso(d.start, d.timezone);
  const end = wallToIso(d.end, d.timezone);
  return {
    ...base,
    eventTitle: d.title.trim() || base.eventTitle,
    startsAt: start || base.startsAt,
    endsAt: end || base.endsAt,
    timezone: d.timezone,
    venue: d.format === 'online' ? undefined : d.venue.name || base.venue,
    city: d.format === 'online' ? undefined : d.venue.city || base.city,
    online: d.format === 'online',
    tierName: tier?.name || base.tierName,
    price: tier ? tierMinor(tier, d.currency) || 0 : base.price,
    currency: d.currency,
  };
}
