import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { ENTITY_TYPES, maskEin, type DocRef, type OrganizerVerificationView, type VerificationDocType } from '@starticks/shared';
import { VERIFICATION_DOC_TYPES } from '../i18n/shared';
import { Alert, Badge, Button, Field, Icon, Input, PageSpinner, Select, Textarea, buttonClass, cx, useToast } from '@starticks/ui';
import { api } from '../api';
import { useAuth } from '../auth';
import { useOrgAccount } from '../useOrgAccount';
import { usePageHeader } from '../components/Shell';
import { DocSlot } from '../components/DocSlot';
import { VerifiedSeal } from '../components/verification';
import { formatBytes, longDate, publicOrganizerUrl, shortDateTime } from '../lib';
import {
  US_STATES,
  VSTEPS,
  blankForm,
  entityLabel,
  formatEin,
  fromView,
  hasProgress,
  issuesFor,
  stepOfIssue,
  toDraft,
  toPayload,
  validateForm,
  type VForm,
  type VStep,
} from './verification-model';
import { t as tr } from '../i18n';

const gap = (g: number) => ({ '--gap': `${g}px` }) as CSSProperties;

const DOC_HINTS: Record<VerificationDocType, string> = {
  get governmentIdFront() { return tr('pagesVerification.driversLicensePassportState'); },
  get governmentIdBack() { return tr('pagesVerification.onlyNeededIdsDetails'); },
  get formationDocument() { return tr('pagesVerification.articlesOrganizationLlcArticles'); },
  get einLetter() { return tr('pagesVerification.irsCp575147c'); },
};

export function VerificationPage() {
  usePageHeader({ title: tr('pagesVerification.verification') });
  const { user: me, refresh } = useAuth();
  const user = useOrgAccount().account ?? me;
  const [view, setView] = useState<OrganizerVerificationView | null>(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'auto' | 'wizard'>('auto');
  const [startStep, setStartStep] = useState<VStep | undefined>();
  const [justSubmitted, setJustSubmitted] = useState(false);

  const load = useCallback(async () => {
    try {
      setView(await api.organizer.verification());
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : tr('pagesVerification.couldntLoadVerification'));
    }
  }, []);

  // Reload when the status changes elsewhere (e.g. an admin decision arrives as a live notification).
  useEffect(() => {
    void load();
  }, [load, user?.organizerVerification]);

  if (error && !view)
    return (
      <Alert tone="error">
        {error}{' '}
        <button className="linkbtn" onClick={() => void load()}>
          {tr('common.tryAgain')}
        </button>
      </Alert>
    );
  if (!view) return <PageSpinner />;

  const editable = view.status === 'unverified' || view.status === 'rejected';
  if (editable && mode === 'wizard')
    return (
      <Wizard
        view={view}
        startStep={startStep}
        onReload={load}
        onSubmitted={(v) => {
          setView(v);
          setMode('auto');
          setJustSubmitted(true);
          window.scrollTo({ top: 0 });
          void refresh().catch(() => undefined);
        }}
      />
    );

  if (view.status === 'pending') return <PendingScreen view={view} fresh={justSubmitted} />;
  if (view.status === 'approved') return <ApprovedScreen view={view} />;
  if (view.status === 'rejected')
    return (
      <RejectedScreen
        view={view}
        onFix={() => {
          setStartStep('business');
          setMode('wizard');
          window.scrollTo({ top: 0 });
        }}
      />
    );
  if (hasProgress(view)) return <Wizard view={view} onReload={load} onSubmitted={(v) => { setView(v); setJustSubmitted(true); window.scrollTo({ top: 0 }); void refresh().catch(() => undefined); }} />;
  return <Intro onStart={() => setMode('wizard')} />;
}

/* ===================================================================== Intro */

function Intro({ onStart }: { onStart: () => void }) {
  const needs = [
    { icon: 'building' as const, title: tr('pagesVerification.businessDetails'), body: tr('pagesVerification.legalNameBusinessType') },
    { icon: 'user' as const, title: tr('pagesVerification.personContact'), body: tr('pagesVerification.ownerSomeoneAuthorizedAct') },
    { icon: 'file' as const, title: tr('pagesVerification.twoDocuments'), body: tr('pagesVerification.governmentPhotoIdBusiness') },
  ];
  return (
    <div className="vintro stack" style={gap(20)}>
      <section className="card vhero">
        <span className="vhero__icon" aria-hidden="true">
          <Icon name="shield" size={26} />
        </span>
        <div className="vhero__text">
          <span className="eyebrow vhero__eyebrow">{tr('pagesVerification.organizerVerification')}</span>
          <h2>{tr('pagesVerification.getVerifiedStartSelling')}</h2>
          <p>
            {tr('pagesVerification.starticksChecksEveryOrganizer')}
          </p>
          <div className="vhero__actions">
            <Button variant="accent" size="lg" onClick={onStart}>
              {tr('pagesVerification.startVerification')}{' '}<Icon name="arrowRight" size={18} />
            </Button>
            <span className="text-sm vhero__time">
              <Icon name="clock" size={16} /> {tr('pagesVerification.takesAbout5Minutes')}
            </span>
          </div>
        </div>
      </section>
      <section className="card section">
        <div className="section__head">
          <h2>{tr('pagesVerification.whatYoullNeed')}</h2>
        </div>
        <ul className="vneeds">
          {needs.map((n) => (
            <li key={n.title}>
              <span className="vneeds__icon" aria-hidden="true">
                <Icon name={n.icon} size={20} />
              </span>
              <span>
                <strong>{n.title}</strong>
                <span className="muted text-sm">{n.body}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="securenote">
          <Icon name="lock" size={16} /> {tr('pagesVerification.documentsEncryptedOnlySeen')}
        </p>
      </section>
    </div>
  );
}

/* ==================================================================== Wizard */

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const getPath = (o: unknown, path: string): string => {
  const v = path.split('.').reduce<unknown>((x, k) => (x as Record<string, unknown> | undefined)?.[k], o);
  return typeof v === 'string' ? v : '';
};
function setPath<T>(o: T, path: string, value: unknown): T {
  const [head, ...rest] = path.split('.') as [string, ...string[]];
  const cur = o as Record<string, unknown>;
  return { ...cur, [head]: rest.length ? setPath(cur[head], rest.join('.'), value) : value } as T;
}

function firstIncompleteStep(f: VForm): VStep {
  const issues = validateForm(f);
  for (const s of VSTEPS) if (s.id !== 'review' && issuesFor(issues, s.id).length) return s.id;
  return 'review';
}

function Wizard({ view, startStep, onSubmitted, onReload }: { view: OrganizerVerificationView; startStep?: VStep; onSubmitted: (v: OrganizerVerificationView) => void; onReload: () => void }) {
  const { user: me } = useAuth();
  const user = useOrgAccount().account ?? me;
  const toast = useToast();
  const [form, setForm] = useState<VForm>(() => (view.business || view.contact || view.documents ? fromView(view, user!) : blankForm(user!)));
  const [step, setStep] = useState<VStep>(() => startStep ?? (hasProgress(view) ? firstIncompleteStep(fromView(view, user!)) : 'business'));
  const [tried, setTried] = useState<Set<VStep>>(() => new Set());
  const [serverIssues, setServerIssues] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [previews, setPreviews] = useState<Partial<Record<VerificationDocType, string>>>({});
  const [save, setSave] = useState<SaveState>('idle');
  const [savedAt, setSavedAt] = useState<Date | null>(view.updatedAt && hasProgress(view) ? new Date(view.updatedAt) : null);
  const [submitting, setSubmitting] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const dirty = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const formRef = useRef(form);
  formRef.current = form;

  const local = validateForm(form);
  const shown: Record<string, string> = {};
  for (const [k, v] of Object.entries(local)) if (tried.has(stepOfIssue(k))) shown[k] = v;
  for (const [k, v] of Object.entries(serverIssues)) shown[k] ??= v;
  const err = (path: string) => shown[path];

  /* ----- Autosave (debounced) ----- */
  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    setSave('saving');
    try {
      await api.organizer.saveVerificationDraft(toDraft(formRef.current));
      setSave('saved');
      setSavedAt(new Date());
    } catch (e) {
      setSave('error');
      if (e instanceof ApiError && e.status === 409) onReload();
      else dirty.current = true;
    }
  }, [onReload]);

  const touch = useCallback(() => {
    dirty.current = true;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 1200);
  }, [flush]);

  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && void flush();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      void flush();
    };
  }, [flush]);

  // Object URLs for thumbnails live only as long as the wizard.
  const previewsRef = useRef(previews);
  previewsRef.current = previews;
  useEffect(() => () => Object.values(previewsRef.current).forEach((u) => u && URL.revokeObjectURL(u)), []);

  const update = (path: string, value: unknown) => {
    setForm((f) => setPath(f, path, value));
    if (serverIssues[path]) setServerIssues(({ [path]: _gone, ...rest }) => rest);
    setFormError('');
    touch();
  };

  const setDoc = (id: VerificationDocType, ref: DocRef | undefined, preview?: string) => {
    setForm((f) => {
      const documents = { ...f.documents };
      if (ref) documents[id] = ref;
      else delete documents[id];
      return { ...f, documents };
    });
    setPreviews((p) => {
      if (p[id]) URL.revokeObjectURL(p[id]!);
      return { ...p, [id]: preview };
    });
    if (serverIssues[`documents.${id}`]) setServerIssues(({ [`documents.${id}`]: _gone, ...rest }) => rest);
    touch();
  };

  const focusFirstError = () =>
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>('.vwiz__form [aria-invalid="true"], .vwiz__form .docslot.has-error button');
      el?.focus();
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });

  const go = (s: VStep) => {
    setStep(s);
    setFormError('');
    requestAnimationFrame(() => top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
    void flush();
  };

  const idx = VSTEPS.findIndex((s) => s.id === step);
  const next = VSTEPS[idx + 1];
  const prev = VSTEPS[idx - 1];

  function onContinue() {
    if (issuesFor(local, step).length) {
      setTried((t) => new Set(t).add(step));
      setFormError(tr('pagesVerification.checkHighlightedFieldsContinue'));
      focusFirstError();
      return;
    }
    setTried((t) => new Set(t).add(step));
    if (next) go(next.id);
  }

  async function submit() {
    const all = new Set<VStep>(VSTEPS.map((s) => s.id));
    setTried(all);
    const first = Object.keys(local)[0];
    if (first) {
      const s = stepOfIssue(first);
      if (s !== 'review') {
        go(s);
        setFormError(tr('pagesVerification.fewDetailsStillNeed'));
        setTimeout(focusFirstError, 350);
      } else focusFirstError();
      return;
    }
    setSubmitting(true);
    window.clearTimeout(timer.current);
    dirty.current = false;
    try {
      const v = await api.organizer.submitVerification(toPayload(form) as Parameters<typeof api.organizer.submitVerification>[0]);
      toast(tr('pagesVerification.submittedReview'));
      onSubmitted(v);
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.status === 409) {
          toast(e.message, 'info');
          onReload();
          return;
        }
        const keys = Object.keys(e.issues ?? {});
        if (keys.length) {
          setServerIssues(e.issues);
          const s = stepOfIssue(keys[0]!);
          if (s !== step) go(s);
          setTimeout(focusFirstError, 350);
        }
        setFormError(e.message);
      } else setFormError(tr('common.somethingWentWrongPlease'));
    } finally {
      setSubmitting(false);
    }
  }

  const stepDone = (s: VStep) => s !== 'review' && issuesFor(local, s).length === 0 && (tried.has(s) || s !== step);
  const stepHasError = (s: VStep) => Object.keys(shown).some((k) => stepOfIssue(k) === s);

  const text = (
    path: string,
    label: string,
    o: { hint?: ReactNode; optional?: boolean; type?: string; placeholder?: string; autoComplete?: string; inputMode?: 'numeric' | 'tel' | 'email' | 'url'; max?: string; onValue?: (v: string) => string } = {},
  ) => (
    <Field label={label} hint={o.hint} optional={o.optional} error={err(path)}>
      {(p) => (
        <Input
          {...p}
          name={path}
          type={o.type ?? 'text'}
          value={getPath(form, path)}
          placeholder={o.placeholder}
          autoComplete={o.autoComplete}
          inputMode={o.inputMode}
          max={o.max}
          onChange={(e) => update(path, o.onValue ? o.onValue(e.target.value) : e.target.value)}
        />
      )}
    </Field>
  );
  const select = (path: string, label: string, options: string[], o: { hint?: ReactNode; placeholder?: string } = {}) => (
    <Field label={label} hint={o.hint} error={err(path)}>
      {(p) => (
        <Select {...p} name={path} value={getPath(form, path)} onChange={(e) => update(path, e.target.value)}>
          <option value="">{o.placeholder ?? tr('pagesVerification.choose')}</option>
          {[...new Set([getPath(form, path), ...options].filter(Boolean))].map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );

  const b = form.business;
  const sole = b.entityType === 'sole_proprietor';
  const adultMax = new Date(Date.now() - 18 * 365.25 * 86_400_000).toISOString().slice(0, 10);

  return (
    <div className="vwiz" ref={top}>
      {view.status === 'rejected' && view.rejectionReason && (
        <div className="vreason vreason--compact" role="note">
          <Icon name="message" size={18} />
          <span>
            <strong>{tr('pagesVerification.whatFix')}{' '}</strong>
            {view.rejectionReason}
          </span>
        </div>
      )}
      <Stepper step={step} onGo={go} done={stepDone} hasError={stepHasError} />

      <div className="vwiz__grid">
        <div className="vwiz__form">
          {formError && <Alert tone="error">{formError}</Alert>}

          {step === 'business' && (
            <>
              <VPanel title={tr('pagesVerification.businessInformation')} sub={tr('pagesVerification.tellUsAboutBusiness')}>
                {text('business.legalName', tr('pagesVerification.legalBusinessName'), { hint: tr('pagesVerification.exactlyAppearsFormationDocuments'), autoComplete: 'organization', placeholder: tr('pagesVerification.eGPulseEvents') })}
                {text('business.dba', tr('pagesVerification.doingBusinessDba'), { optional: true, hint: tr('pagesVerification.nameAttendeesKnowIf'), placeholder: user!.organizerName })}
                <fieldset className="field vfield">
                  <legend className="field__label">{tr('pagesVerification.businessType')}</legend>
                  <div className="entitygrid" role="radiogroup" aria-describedby={err('business.entityType') ? 'entity-err' : undefined}>
                    {ENTITY_TYPES.map((e) => (
                      <label key={e.id} className={cx('entity', b.entityType === e.id && 'is-on', err('business.entityType') && 'is-error')}>
                        <input type="radio" name="entityType" value={e.id} checked={b.entityType === e.id} onChange={() => update('business.entityType', e.id)} />
                        <span className="entity__dot" aria-hidden="true" />
                        <span>{e.label}</span>
                      </label>
                    ))}
                  </div>
                  {err('business.entityType') && (
                    <span className="field__error" id="entity-err" role="alert">
                      {err('business.entityType')}
                    </span>
                  )}
                </fieldset>
                <div className="grid2">
                  {text('business.ein', tr('pagesVerification.einEmployerIdentificationNumber'), {
                    optional: sole,
                    inputMode: 'numeric',
                    placeholder: '12-3456789',
                    hint: sole ? tr('pagesVerification.optionalSoleProprietors9') : tr('pagesVerification.einHint'),
                    onValue: formatEin,
                  })}
                  {text('business.formationDate', sole ? tr('pagesVerification.dateStarted') : tr('pagesVerification.formationDate'), { type: 'date', optional: true, max: new Date().toISOString().slice(0, 10) })}
                </div>
                {select('business.formationState', sole ? tr('pagesVerification.stateWhereOperate') : tr('pagesVerification.stateFormation'), US_STATES, { hint: sole ? undefined : tr('pagesVerification.whereBusinessWasRegistered'), placeholder: tr('pagesVerification.chooseState') })}
              </VPanel>

              <VPanel title={tr('pagesVerification.businessAddressContact')} sub={tr('pagesVerification.whereBusinessBasedHow')}>
                {text('business.address.line1', tr('pagesVerification.streetAddress'), { autoComplete: 'address-line1', placeholder: tr('pagesVerification.streetPlaceholder') })}
                {text('business.address.line2', tr('pagesVerification.line2'), { optional: true, autoComplete: 'address-line2' })}
                <div className="grid3">
                  {text('business.address.city', tr('common.city'), { autoComplete: 'address-level2' })}
                  {select('business.address.state', tr('pagesVerification.stateLabel'), US_STATES, { placeholder: tr('pagesVerification.state') })}
                  {text('business.address.postalCode', tr('pagesVerification.zip'), { autoComplete: 'postal-code', inputMode: 'numeric' })}
                </div>
                {text('business.address.country', tr('pagesVerification.country'), { autoComplete: 'country-name' })}
                <div className="grid2">
                  {text('business.phone', tr('pagesVerification.businessPhone'), { type: 'tel', autoComplete: 'tel', placeholder: '+1 212 555 0100' })}
                  {text('business.email', tr('pagesVerification.businessEmail'), { type: 'email', autoComplete: 'email' })}
                </div>
                {text('business.website', tr('pagesVerification.website'), { optional: true, type: 'url', placeholder: 'https://', inputMode: 'url' })}
                <Field label={tr('pagesVerification.whatEventsDoRun')} error={err('business.description')} hint={tr('pagesVerification.length1000ExampleMonthly', { length: b.description.length })}>
                  {(p) => (
                    <Textarea
                      {...p}
                      name="business.description"
                      rows={4}
                      maxLength={1000}
                      value={b.description}
                      placeholder={tr('pagesVerification.kindsEventsHowOften')}
                      onChange={(e) => update('business.description', e.target.value)}
                    />
                  )}
                </Field>
              </VPanel>
            </>
          )}

          {step === 'contact' && (
            <VPanel title={tr('pagesVerification.personContact')} sub={tr('pagesVerification.ownerSomeoneAuthorizedAct2')}>
              {text('contact.fullName', tr('pagesVerification.fullLegalName'), { autoComplete: 'name', hint: tr('pagesVerification.appearsTheirGovernmentId') })}
              {text('contact.title', tr('pagesVerification.titleRole'), { placeholder: tr('pagesVerification.eGOwnerManaging'), autoComplete: 'organization-title' })}
              <div className="grid2">
                {text('contact.email', tr('common.email'), { type: 'email', autoComplete: 'email' })}
                {text('contact.phone', tr('pagesVerification.phone'), { type: 'tel', autoComplete: 'tel', placeholder: '+1 212 555 0100' })}
              </div>
              {text('contact.dateOfBirth', tr('pagesVerification.dateBirth'), { type: 'date', autoComplete: 'bday', max: adultMax, hint: tr('pagesVerification.theyMust18Older') })}
              <p className="securenote">
                <Icon name="lock" size={16} /> {tr('pagesVerification.onlyUseTheseDetails')}
              </p>
            </VPanel>
          )}

          {step === 'documents' && (
            <VPanel title={tr('pagesVerification.documents')} sub={tr('pagesVerification.clearPhotosScansWork')}>
              <div className="docgrid">
                {VERIFICATION_DOC_TYPES.map((t) => (
                  <DocSlot
                    key={t.id}
                    label={t.label}
                    required={t.required}
                    hint={DOC_HINTS[t.id]}
                    value={form.documents[t.id]}
                    preview={previews[t.id]}
                    error={err(`documents.${t.id}`)}
                    onChange={(ref, preview) => setDoc(t.id, ref, preview)}
                  />
                ))}
              </div>
              <p className="securenote securenote--box">
                <Icon name="lock" size={18} />
                <span>
                  <strong>{tr('pagesVerification.documentsEncryptedOnlySeen2')}</strong> {tr('pagesVerification.theyreStoredPrivatelyNever')}
                </span>
              </p>
            </VPanel>
          )}

          {step === 'review' && (
            <VPanel title={tr('pagesVerification.reviewSubmit')} sub={tr('pagesVerification.checkEverythingRightCant')}>
              <Summary form={form} onEdit={go} issues={shown} />
              <div className={cx('attest', err('attest') && 'has-error')}>
                <label className="check">
                  <input type="checkbox" checked={form.attest} onChange={(e) => update('attest', e.target.checked)} aria-invalid={err('attest') ? true : undefined} aria-describedby={err('attest') ? 'attest-err' : undefined} />
                  <span>
                    {tr('pagesVerification.iConfirmInformationAccurate')}{' '}<strong>{b.legalName.trim() || tr('pagesVerification.business')}</strong>.
                  </span>
                </label>
                {err('attest') && (
                  <span className="field__error" id="attest-err" role="alert">
                    {err('attest')}
                  </span>
                )}
              </div>
            </VPanel>
          )}

          <div className="builder__nav vwiz__nav">
            {prev ? (
              <Button variant="ghost" icon="arrowLeft" onClick={() => go(prev.id)}>
                <span className="hide-sm">{prev.label}</span>
                <span className="sr-only">{tr('pagesVerification.backTolowercase', { toLowerCase: prev.label.toLowerCase() })}</span>
              </Button>
            ) : (
              <span />
            )}
            <span className="spacer" />
            <SaveStatus state={save} at={savedAt} />
            {next ? (
              <Button onClick={onContinue}>
                {tr('common.continue')}{' '}<Icon name="arrowRight" size={18} />
              </Button>
            ) : (
              <Button variant="primary" loading={submitting} onClick={() => void submit()}>
                {tr('common.submitReview')}
              </Button>
            )}
          </div>
        </div>

        <aside className="vwiz__aside" aria-label={tr('pagesVerification.aboutVerification')}>
          <div className="card vside">
            <span className="vside__icon" aria-hidden="true">
              <Icon name="shield" size={20} />
            </span>
            <h3>{tr('pagesVerification.whyVerifyOrganizers')}</h3>
            <p className="muted text-sm">{tr('pagesVerification.keepsAttendeesSafeFake')}</p>
            <ul className="vside__list">
              <li>
                <Icon name="clock" size={16} /> {tr('pagesVerification.takesAbout5Minutes')}
              </li>
              <li>
                <Icon name="check" size={16} /> {tr('pagesVerification.progressSavesAutomatically')}
              </li>
              <li>
                <Icon name="calendar" size={16} /> {tr('pagesVerification.reviewed12Business')}
              </li>
            </ul>
            <p className="securenote">
              <Icon name="lock" size={16} /> {tr('pagesVerification.documentsEncryptedPrivate')}
            </p>
            <Link to="/support/new?category=verification" className="text-sm vside__help">
              <Icon name="help" size={16} /> {tr('pagesVerification.questionsContactSupport')}
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}

function SaveStatus({ state, at }: { state: SaveState; at: Date | null }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, []);
  let label = '';
  if (state === 'saving') label = tr('pagesVerification.saving');
  else if (state === 'error') label = tr('pagesVerification.couldntSaveWellRetry');
  else if (at) {
    const s = (Date.now() - at.getTime()) / 1000;
    label = s < 45 ? tr('common.draftSaved') : tr('pagesVerification.draftSavedValue', { value: s < 3600 ? tr('pagesVerification.minAgo', { n: Math.round(s / 60) }) : shortDateTime(at.toISOString()) });
  }
  return (
    <span className={cx('savestatus text-xs', state === 'error' && 'is-error')} aria-live="polite">
      {state === 'saving' ? <span className="spinner" aria-hidden="true" /> : label && state !== 'error' ? <Icon name="check" size={14} /> : null}
      <span>{label}</span>
    </span>
  );
}

function Stepper({ step, onGo, done, hasError }: { step: VStep; onGo: (s: VStep) => void; done: (s: VStep) => boolean; hasError: (s: VStep) => boolean }) {
  const idx = VSTEPS.findIndex((s) => s.id === step);
  return (
    <nav className="vsteps card" aria-label={tr('pagesVerification.verificationProgress')}>
      <div className="vsteps__meta">
        <span className="text-xs muted">
          {tr('pagesVerification.stepIdxLength', { idx: idx + 1, length: VSTEPS.length })}
        </span>
        <strong>{VSTEPS[idx]!.label}</strong>
      </div>
      <ol>
        {VSTEPS.map((s, i) => {
          const isDone = done(s.id);
          const err = hasError(s.id);
          return (
            <li key={s.id} className={cx('vstep', s.id === step && 'is-active', isDone && 'is-done', err && 'has-error', i < idx && 'is-past')}>
              <button onClick={() => onGo(s.id)} aria-current={s.id === step ? 'step' : undefined}>
                <span className="vstep__num">{err ? '!' : isDone && s.id !== step ? <Icon name="check" size={14} /> : i + 1}</span>
                <span className="vstep__text">
                  <strong>{s.label}</strong>
                  <span>{s.hint}</span>
                </span>
                <span className="sr-only">{err ? tr('pagesVerification.needsAttention') : isDone ? tr('pagesVerification.complete') : ''}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="vsteps__bar" aria-hidden="true">
        <span style={{ width: `${((idx + 1) / VSTEPS.length) * 100}%` }} />
      </div>
    </nav>
  );
}

function VPanel({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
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

/* ================================================================== Summary */

type Row = [string, ReactNode];
function SummaryBlock({ title, icon, rows, onEdit, error, children }: { title: string; icon: 'building' | 'user' | 'file'; rows?: Row[]; onEdit?: () => void; error?: boolean; children?: ReactNode }) {
  return (
    <section className={cx('vsum', error && 'has-error')}>
      <header className="vsum__head">
        <span className="vsum__icon" aria-hidden="true">
          <Icon name={icon} size={18} />
        </span>
        <h3>{title}</h3>
        {error && <Badge tone="danger">{tr('common.needsAttention')}</Badge>}
        <span className="spacer" />
        {onEdit && (
          <button className="linkbtn vsum__edit" onClick={onEdit} aria-label={tr('pagesVerification.editTolowercase', { toLowerCase: title.toLowerCase() })}>
            <Icon name="edit" size={14} /> {tr('common.edit')}
          </button>
        )}
      </header>
      {rows && (
        <dl className="vsum__rows">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v || <span className="muted">{tr('pagesVerification.notProvided')}</span>}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </section>
  );
}

const addressLine = (a?: Partial<VForm['business']['address']>) =>
  a ? [a.line1, a.line2, [a.city, a.state].filter(Boolean).join(', '), a.postalCode, a.country && a.country !== 'United States' ? a.country : ''].filter(Boolean).join(' · ') : '';

function DocList({ docs, issues, readOnly }: { docs: Partial<Record<VerificationDocType, DocRef>>; issues?: Record<string, string>; readOnly?: boolean }) {
  if (readOnly && !Object.keys(docs).length) return <p className="text-sm muted">{tr('pagesVerification.documentsFileReviewTeam')}</p>;
  return (
    <ul className="vdocs">
      {VERIFICATION_DOC_TYPES.map((t) => {
        const d = docs[t.id];
        const missing = !d && t.required;
        if (!d && (!t.required || readOnly)) return null;
        return (
          <li key={t.id} className={cx(missing && 'is-missing', issues?.[`documents.${t.id}`] && 'is-missing')}>
            <span className="vdocs__icon" aria-hidden="true">
              <Icon name={d ? (d.contentType === 'application/pdf' ? 'file' : 'image') : 'x'} size={16} />
            </span>
            <span className="vdocs__main">
              <span className="text-xs muted">{t.label}</span>
              <strong className="truncate">{d ? d.name : tr('pagesVerification.missing')}</strong>
            </span>
            {d && <span className="text-xs muted nowrap">{formatBytes(d.size)}</span>}
          </li>
        );
      })}
    </ul>
  );
}

function Summary({ form, onEdit, issues }: { form: VForm; onEdit: (s: VStep) => void; issues: Record<string, string> }) {
  const b = form.business;
  const c = form.contact;
  const has = (s: VStep) => Object.keys(issues).some((k) => stepOfIssue(k) === s);
  return (
    <div className="stack" style={gap(12)}>
      <SummaryBlock
        title={tr('pagesVerification.business2')}
        icon="building"
        onEdit={() => onEdit('business')}
        error={has('business')}
        rows={[
          [tr('pagesVerification.legalName'), b.legalName],
          ...(b.dba ? ([['DBA', b.dba]] as Row[]) : []),
          [tr('pagesVerification.businessType'), b.entityType ? entityLabel(b.entityType) : ''],
          ['EIN', b.ein ? maskEin(b.ein) : b.entityType === 'sole_proprietor' ? tr('pagesVerification.notNeeded') : ''],
          [tr('pagesVerification.rowFormed'), [b.formationState, b.formationDate && longDate(b.formationDate)].filter(Boolean).join(' · ')],
          [tr('pagesVerification.rowAddress'), addressLine(b.address)],
          [tr('pagesVerification.phone'), b.phone],
          [tr('common.email'), b.email],
          ...(b.website ? ([[tr('pagesVerification.website'), b.website]] as Row[]) : []),
          [tr('pagesVerification.rowEvents'), <span className="vsum__long">{b.description}</span>],
        ]}
      />
      <SummaryBlock
        title={tr('pagesVerification.personContact')}
        icon="user"
        onEdit={() => onEdit('contact')}
        error={has('contact')}
        rows={[
          [tr('pagesVerification.rowName'), c.fullName],
          [tr('pagesVerification.rowTitle'), c.title],
          [tr('common.email'), c.email],
          [tr('pagesVerification.phone'), c.phone],
          [tr('pagesVerification.dateBirth'), c.dateOfBirth ? longDate(c.dateOfBirth) : ''],
        ]}
      />
      <SummaryBlock title={tr('pagesVerification.documents')} icon="file" onEdit={() => onEdit('documents')} error={has('documents')}>
        <DocList docs={form.documents} issues={issues} />
      </SummaryBlock>
    </div>
  );
}

/** Read-only summary of what was submitted (pending / approved / rejected screens). */
function SubmittedSummary({ view }: { view: OrganizerVerificationView }) {
  const b = view.business;
  const c = view.contact;
  return (
    <div className="stack" style={gap(12)}>
      <SummaryBlock
        title={tr('pagesVerification.business2')}
        icon="building"
        rows={[
          [tr('pagesVerification.legalName'), b?.legalName],
          ...(b?.dba ? ([['DBA', b.dba]] as Row[]) : []),
          [tr('pagesVerification.businessType'), b?.entityType ? entityLabel(b.entityType) : ''],
          ['EIN', b?.ein ? (/[•*]/.test(b.ein) ? b.ein : maskEin(b.ein)) : tr('pagesVerification.notProvided')],
          [tr('pagesVerification.rowAddress'), addressLine(b?.address)],
        ]}
      />
      <SummaryBlock title={tr('pagesVerification.personContact')} icon="user" rows={[[tr('pagesVerification.rowName'), c?.fullName ? `${c.fullName}${c.title ? `, ${c.title}` : ''}` : ''], [tr('common.email'), c?.email]]} />
      <SummaryBlock title={tr('pagesVerification.documents')} icon="file">
        <DocList docs={view.documents ?? {}} readOnly />
      </SummaryBlock>
    </div>
  );
}

/* =========================================================== Status screens */

function Timeline({ view, upcoming }: { view: OrganizerVerificationView; upcoming?: string }) {
  const label = { pending: tr('pagesVerification.submittedReview'), approved: tr('common.approved'), rejected: tr('pagesVerification.changesRequested'), unverified: tr('pagesVerification.started') } as const;
  const items = [...view.history].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <ol className="vtimeline">
      {items.map((h, i) => (
        <li key={`${h.at}-${i}`} className={`vtimeline__item vtimeline__item--${h.status}`}>
          <span className="vtimeline__dot" aria-hidden="true">
            <Icon name={h.status === 'approved' ? 'check' : h.status === 'rejected' ? 'x' : 'send'} size={12} />
          </span>
          <span className="vtimeline__body">
            <strong>{label[h.status]}</strong>
            <span className="text-xs muted">{shortDateTime(h.at)}</span>
            {h.note && h.status === 'rejected' && <span className="vtimeline__note">{h.note}</span>}
          </span>
        </li>
      ))}
      {upcoming && (
        <li className="vtimeline__item vtimeline__item--next">
          <span className="vtimeline__dot" aria-hidden="true">
            <Icon name="clock" size={12} />
          </span>
          <span className="vtimeline__body">
            <strong>{upcoming}</strong>
            <span className="text-xs muted">{tr('pagesVerification.usuallyWithin12')}</span>
          </span>
        </li>
      )}
    </ol>
  );
}

function StatusLayout({ hero, view, upcoming }: { hero: ReactElement; view: OrganizerVerificationView; upcoming?: string }) {
  return (
    <div className="stack" style={gap(20)}>
      {hero}
      <div className="vstatus-grid">
        <section className="card section">
          <div className="section__head">
            <h2>{tr('pagesVerification.whatSubmitted')}</h2>
            <span className="spacer" />
            {view.submittedAt && <span className="text-xs muted">{shortDateTime(view.submittedAt)}</span>}
          </div>
          <SubmittedSummary view={view} />
        </section>
        <section className="card section">
          <div className="section__head">
            <h2>{tr('pagesVerification.timeline')}</h2>
          </div>
          <Timeline view={view} upcoming={upcoming} />
          <p className="securenote" style={{ marginTop: 20 }}>
            <Icon name="lock" size={16} /> {tr('pagesVerification.documentsEncryptedOnlySeen2')}
          </p>
        </section>
      </div>
    </div>
  );
}

function PendingScreen({ view, fresh }: { view: OrganizerVerificationView; fresh: boolean }) {
  return (
    <StatusLayout
      view={view}
      upcoming={tr('pagesVerification.decision')}
      hero={
        <section className="card vstatus vstatus--pending" aria-labelledby="vs-title">
          <span className="vstatus__icon" aria-hidden="true">
            <Icon name="clock" size={28} />
          </span>
          <div className="vstatus__text">
            <Badge tone="warning" dot>
              {tr('pagesVerification.underReview')}
            </Badge>
            <h2 id="vs-title">{fresh ? tr('pagesVerification.thanksDetails') : tr('pagesVerification.wereReviewingDetails')}</h2>
            <p className="muted">
              {tr('pagesVerification.reviewsUsuallyTake')}{' '}<strong>{tr('pagesVerification.12BusinessDays')}</strong>{tr('pagesVerification.wellEmailLetKnow')}
            </p>
            <div className="vstatus__actions">
              <Link to="/events" className={buttonClass('primary')}>
                {tr('pagesVerification.goMyEvents')}
              </Link>
              <Link to="/support/new?category=verification" className={buttonClass('secondary')}>
                <Icon name="help" size={18} /> {tr('pagesVerification.contactSupport')}
              </Link>
            </div>
          </div>
        </section>
      }
    />
  );
}

function ApprovedScreen({ view }: { view: OrganizerVerificationView }) {
  const { user: me } = useAuth();
  const user = useOrgAccount().account ?? me;
  return (
    <StatusLayout
      view={view}
      hero={
        <section className="card vstatus vstatus--approved" aria-labelledby="vs-title">
          <div className="vcelebrate" aria-hidden="true">
            {Array.from({ length: 14 }, (_, i) => (
              <span key={i} style={{ '--i': i } as CSSProperties} />
            ))}
          </div>
          <span className="vstatus__seal" aria-hidden="true">
            <Icon name="verified" size={44} />
          </span>
          <div className="vstatus__text vstatus__text--center">
            <Badge tone="success" dot>
              {tr('pagesVerification.verifiedOrganizer')}
            </Badge>
            <h2 id="vs-title">
              {tr('pagesVerification.youreVerifiedOrganizername', { organizerName: user!.organizerName })}{' '}<VerifiedSeal size={22} />
            </h2>
            <p className="muted">
              {tr('pagesVerification.nowPublishEventsSell')}{view.reviewedAt && <> {tr('pagesVerification.approvedLongdate', { longDate: longDate(view.reviewedAt) })}</>}
            </p>
            <div className="vstatus__actions">
              <Link to="/events" className={buttonClass('primary', 'lg')}>
                {tr('pagesVerification.publishEvents')}{' '}<Icon name="arrowRight" size={18} />
              </Link>
              <a href={publicOrganizerUrl(user!.id)} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'lg')}>
                <Icon name="external" size={18} /> {tr('common.viewPublicPage')}
              </a>
            </div>
          </div>
        </section>
      }
    />
  );
}

function RejectedScreen({ view, onFix }: { view: OrganizerVerificationView; onFix: () => void }) {
  return (
    <StatusLayout
      view={view}
      hero={
        <section className="card vstatus vstatus--rejected" aria-labelledby="vs-title">
          <span className="vstatus__icon" aria-hidden="true">
            <Icon name="edit" size={26} />
          </span>
          <div className="vstatus__text">
            <Badge tone="danger" dot>
              {tr('common.needsChanges')}
            </Badge>
            <h2 id="vs-title">{tr('common.verificationNeedsFewChanges')}</h2>
            <p className="muted">{tr('pagesVerification.couldntApproveOrganizerAccount')}</p>
            <div className="vreason" role="note" aria-label={tr('pagesVerification.whatFix2')}>
              <span className="vreason__label">
                <Icon name="message" size={16} /> {tr('pagesVerification.whatFix2')}
              </span>
              <p>{view.rejectionReason || tr('pagesVerification.teamAskedChangesContact')}</p>
              {view.reviewedAt && <span className="text-xs muted">{tr('pagesVerification.reviewedShortdatetime', { shortDateTime: shortDateTime(view.reviewedAt) })}</span>}
            </div>
            <div className="vstatus__actions">
              <Button size="lg" onClick={onFix}>
                {tr('common.fixResubmit')}{' '}<Icon name="arrowRight" size={18} />
              </Button>
              <Link to="/support/new?category=verification" className={buttonClass('secondary', 'lg')}>
                <Icon name="help" size={18} /> {tr('pagesVerification.askQuestion')}
              </Link>
            </div>
          </div>
        </section>
      }
    />
  );
}
