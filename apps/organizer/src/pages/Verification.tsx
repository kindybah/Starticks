import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import {
  ENTITY_TYPES,
  VERIFICATION_DOC_TYPES,
  maskEin,
  type DocRef,
  type OrganizerVerificationView,
  type VerificationDocType,
} from '@starticks/shared';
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

const gap = (g: number) => ({ '--gap': `${g}px` }) as CSSProperties;

const DOC_HINTS: Record<VerificationDocType, string> = {
  governmentIdFront: 'A driver’s license, passport or state ID for the person of contact. Make sure all four corners and the photo are clear.',
  governmentIdBack: 'Only needed for IDs with details on the back, like a driver’s license.',
  formationDocument: 'Articles of Organization (LLC), Articles of Incorporation, a partnership agreement, or a DBA certificate for sole proprietors.',
  einLetter: 'Your IRS CP 575 or 147C letter. Adding it helps us approve you faster.',
};

export function VerificationPage() {
  usePageHeader({ title: 'Verification' });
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
      setError(e instanceof Error ? e.message : 'Couldn’t load your verification.');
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
          Try again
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
    { icon: 'building' as const, title: 'Business details', body: 'Legal name, business type, EIN and address.' },
    { icon: 'user' as const, title: 'Person of contact', body: 'An owner or someone authorized to act for the business.' },
    { icon: 'file' as const, title: 'Two documents', body: 'A government photo ID and your business formation document.' },
  ];
  return (
    <div className="vintro stack" style={gap(20)}>
      <section className="card vhero">
        <span className="vhero__icon" aria-hidden="true">
          <Icon name="shield" size={26} />
        </span>
        <div className="vhero__text">
          <span className="eyebrow vhero__eyebrow">Organizer verification</span>
          <h2>Get verified to start selling tickets</h2>
          <p>
            Starticks checks every organizer before their events go live. It keeps attendees safe, builds trust in your events and gets you paid
            without delays.
          </p>
          <div className="vhero__actions">
            <Button variant="accent" size="lg" onClick={onStart}>
              Start verification <Icon name="arrowRight" size={18} />
            </Button>
            <span className="text-sm vhero__time">
              <Icon name="clock" size={16} /> Takes about 5 minutes
            </span>
          </div>
        </div>
      </section>
      <section className="card section">
        <div className="section__head">
          <h2>What you’ll need</h2>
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
          <Icon name="lock" size={16} /> Your documents are encrypted and only seen by our review team. We save your progress as you go.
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
      setFormError('Check the highlighted fields to continue.');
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
        setFormError('A few details still need your attention.');
        setTimeout(focusFirstError, 350);
      } else focusFirstError();
      return;
    }
    setSubmitting(true);
    window.clearTimeout(timer.current);
    dirty.current = false;
    try {
      const v = await api.organizer.submitVerification(toPayload(form) as Parameters<typeof api.organizer.submitVerification>[0]);
      toast('Submitted for review');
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
      } else setFormError('Something went wrong. Please try again.');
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
          <option value="">{o.placeholder ?? 'Choose…'}</option>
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
            <strong>What to fix: </strong>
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
              <VPanel title="Business information" sub="Tell us about the business that runs your events. Use the details on your official documents.">
                {text('business.legalName', 'Legal business name', { hint: 'Exactly as it appears on your formation documents.', autoComplete: 'organization', placeholder: 'e.g. Pulse Events LLC' })}
                {text('business.dba', 'Doing business as (DBA)', { optional: true, hint: 'The name attendees know you by, if it’s different.', placeholder: user!.organizerName })}
                <fieldset className="field vfield">
                  <legend className="field__label">Business type</legend>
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
                  {text('business.ein', 'EIN (Employer Identification Number)', {
                    optional: sole,
                    inputMode: 'numeric',
                    placeholder: '12-3456789',
                    hint: sole ? 'Optional for sole proprietors. 9 digits, from your IRS letter.' : '9 digits, from your IRS letter. Format: 12-3456789.',
                    onValue: formatEin,
                  })}
                  {text('business.formationDate', sole ? 'Date you started' : 'Formation date', { type: 'date', optional: true, max: new Date().toISOString().slice(0, 10) })}
                </div>
                {select('business.formationState', sole ? 'State where you operate' : 'State of formation', US_STATES, { hint: sole ? undefined : 'Where the business was registered.', placeholder: 'Choose a state' })}
              </VPanel>

              <VPanel title="Business address and contact" sub="Where the business is based and how we can reach it.">
                {text('business.address.line1', 'Street address', { autoComplete: 'address-line1', placeholder: '123 Main St' })}
                {text('business.address.line2', 'Apartment, suite, etc.', { optional: true, autoComplete: 'address-line2' })}
                <div className="grid3">
                  {text('business.address.city', 'City', { autoComplete: 'address-level2' })}
                  {select('business.address.state', 'State', US_STATES, { placeholder: 'State' })}
                  {text('business.address.postalCode', 'ZIP code', { autoComplete: 'postal-code', inputMode: 'numeric' })}
                </div>
                {text('business.address.country', 'Country', { autoComplete: 'country-name' })}
                <div className="grid2">
                  {text('business.phone', 'Business phone', { type: 'tel', autoComplete: 'tel', placeholder: '+1 212 555 0100' })}
                  {text('business.email', 'Business email', { type: 'email', autoComplete: 'email' })}
                </div>
                {text('business.website', 'Website', { optional: true, type: 'url', placeholder: 'https://', inputMode: 'url' })}
                <Field label="What events do you run?" error={err('business.description')} hint={`${b.description.length}/1000 · For example: monthly rooftop DJ nights in Chicago, 200–400 guests.`}>
                  {(p) => (
                    <Textarea
                      {...p}
                      name="business.description"
                      rows={4}
                      maxLength={1000}
                      value={b.description}
                      placeholder="The kinds of events, how often, and roughly how many people come."
                      onChange={(e) => update('business.description', e.target.value)}
                    />
                  )}
                </Field>
              </VPanel>
            </>
          )}

          {step === 'contact' && (
            <VPanel title="Person of contact" sub="An owner or someone authorized to act for the business. Their ID goes in the next step.">
              {text('contact.fullName', 'Full legal name', { autoComplete: 'name', hint: 'As it appears on their government ID.' })}
              {text('contact.title', 'Title or role', { placeholder: 'e.g. Owner, Managing member', autoComplete: 'organization-title' })}
              <div className="grid2">
                {text('contact.email', 'Email', { type: 'email', autoComplete: 'email' })}
                {text('contact.phone', 'Phone', { type: 'tel', autoComplete: 'tel', placeholder: '+1 212 555 0100' })}
              </div>
              {text('contact.dateOfBirth', 'Date of birth', { type: 'date', autoComplete: 'bday', max: adultMax, hint: 'They must be 18 or older.' })}
              <p className="securenote">
                <Icon name="lock" size={16} /> We only use these details to confirm identity. They’re never shown on your public page.
              </p>
            </VPanel>
          )}

          {step === 'documents' && (
            <VPanel title="Documents" sub="Clear photos or scans work best. We accept PDF, JPG or PNG files up to 10 MB each.">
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
                  <strong>Your documents are encrypted and only seen by our review team.</strong> They’re stored privately and never shared with
                  attendees.
                </span>
              </p>
            </VPanel>
          )}

          {step === 'review' && (
            <VPanel title="Review and submit" sub="Check everything is right. You can’t edit your details while they’re being reviewed.">
              <Summary form={form} onEdit={go} issues={shown} />
              <div className={cx('attest', err('attest') && 'has-error')}>
                <label className="check">
                  <input type="checkbox" checked={form.attest} onChange={(e) => update('attest', e.target.checked)} aria-invalid={err('attest') ? true : undefined} aria-describedby={err('attest') ? 'attest-err' : undefined} />
                  <span>
                    I confirm this information is accurate and that I’m authorized to act on behalf of <strong>{b.legalName.trim() || 'this business'}</strong>.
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
                <span className="sr-only">Back to {prev.label.toLowerCase()}</span>
              </Button>
            ) : (
              <span />
            )}
            <span className="spacer" />
            <SaveStatus state={save} at={savedAt} />
            {next ? (
              <Button onClick={onContinue}>
                Continue <Icon name="arrowRight" size={18} />
              </Button>
            ) : (
              <Button variant="primary" loading={submitting} onClick={() => void submit()}>
                Submit for review
              </Button>
            )}
          </div>
        </div>

        <aside className="vwiz__aside" aria-label="About verification">
          <div className="card vside">
            <span className="vside__icon" aria-hidden="true">
              <Icon name="shield" size={20} />
            </span>
            <h3>Why we verify organizers</h3>
            <p className="muted text-sm">It keeps attendees safe from fake events and lets us send your payouts without delays.</p>
            <ul className="vside__list">
              <li>
                <Icon name="clock" size={16} /> Takes about 5 minutes
              </li>
              <li>
                <Icon name="check" size={16} /> Progress saves automatically
              </li>
              <li>
                <Icon name="calendar" size={16} /> Reviewed in 1–2 business days
              </li>
            </ul>
            <p className="securenote">
              <Icon name="lock" size={16} /> Documents are encrypted and private.
            </p>
            <Link to="/support/new?category=verification" className="text-sm vside__help">
              <Icon name="help" size={16} /> Questions? Contact support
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
  if (state === 'saving') label = 'Saving…';
  else if (state === 'error') label = 'Couldn’t save. We’ll retry.';
  else if (at) {
    const s = (Date.now() - at.getTime()) / 1000;
    label = s < 45 ? 'Draft saved' : `Draft saved ${s < 3600 ? `${Math.round(s / 60)} min ago` : shortDateTime(at.toISOString())}`;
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
    <nav className="vsteps card" aria-label="Verification progress">
      <div className="vsteps__meta">
        <span className="text-xs muted">
          Step {idx + 1} of {VSTEPS.length}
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
                <span className="sr-only">{err ? ' (needs attention)' : isDone ? ' (complete)' : ''}</span>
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
        {error && <Badge tone="danger">Needs attention</Badge>}
        <span className="spacer" />
        {onEdit && (
          <button className="linkbtn vsum__edit" onClick={onEdit} aria-label={`Edit ${title.toLowerCase()}`}>
            <Icon name="edit" size={14} /> Edit
          </button>
        )}
      </header>
      {rows && (
        <dl className="vsum__rows">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v || <span className="muted">Not provided</span>}</dd>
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
  if (readOnly && !Object.keys(docs).length) return <p className="text-sm muted">Documents are on file with our review team.</p>;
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
              <strong className="truncate">{d ? d.name : 'Missing'}</strong>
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
        title="Business"
        icon="building"
        onEdit={() => onEdit('business')}
        error={has('business')}
        rows={[
          ['Legal name', b.legalName],
          ...(b.dba ? ([['DBA', b.dba]] as Row[]) : []),
          ['Business type', b.entityType ? entityLabel(b.entityType) : ''],
          ['EIN', b.ein ? maskEin(b.ein) : b.entityType === 'sole_proprietor' ? 'Not needed' : ''],
          ['Formed', [b.formationState, b.formationDate && longDate(b.formationDate)].filter(Boolean).join(' · ')],
          ['Address', addressLine(b.address)],
          ['Phone', b.phone],
          ['Email', b.email],
          ...(b.website ? ([['Website', b.website]] as Row[]) : []),
          ['Events', <span className="vsum__long">{b.description}</span>],
        ]}
      />
      <SummaryBlock
        title="Person of contact"
        icon="user"
        onEdit={() => onEdit('contact')}
        error={has('contact')}
        rows={[
          ['Name', c.fullName],
          ['Title', c.title],
          ['Email', c.email],
          ['Phone', c.phone],
          ['Date of birth', c.dateOfBirth ? longDate(c.dateOfBirth) : ''],
        ]}
      />
      <SummaryBlock title="Documents" icon="file" onEdit={() => onEdit('documents')} error={has('documents')}>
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
        title="Business"
        icon="building"
        rows={[
          ['Legal name', b?.legalName],
          ...(b?.dba ? ([['DBA', b.dba]] as Row[]) : []),
          ['Business type', b?.entityType ? entityLabel(b.entityType) : ''],
          ['EIN', b?.ein ? (/[•*]/.test(b.ein) ? b.ein : maskEin(b.ein)) : 'Not provided'],
          ['Address', addressLine(b?.address)],
        ]}
      />
      <SummaryBlock title="Person of contact" icon="user" rows={[['Name', c?.fullName ? `${c.fullName}${c.title ? `, ${c.title}` : ''}` : ''], ['Email', c?.email]]} />
      <SummaryBlock title="Documents" icon="file">
        <DocList docs={view.documents ?? {}} readOnly />
      </SummaryBlock>
    </div>
  );
}

/* =========================================================== Status screens */

function Timeline({ view, upcoming }: { view: OrganizerVerificationView; upcoming?: string }) {
  const label = { pending: 'Submitted for review', approved: 'Approved', rejected: 'Changes requested', unverified: 'Started' } as const;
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
            <span className="text-xs muted">Usually within 1–2 business days</span>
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
            <h2>What you submitted</h2>
            <span className="spacer" />
            {view.submittedAt && <span className="text-xs muted">{shortDateTime(view.submittedAt)}</span>}
          </div>
          <SubmittedSummary view={view} />
        </section>
        <section className="card section">
          <div className="section__head">
            <h2>Timeline</h2>
          </div>
          <Timeline view={view} upcoming={upcoming} />
          <p className="securenote" style={{ marginTop: 20 }}>
            <Icon name="lock" size={16} /> Your documents are encrypted and only seen by our review team.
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
      upcoming="Decision"
      hero={
        <section className="card vstatus vstatus--pending" aria-labelledby="vs-title">
          <span className="vstatus__icon" aria-hidden="true">
            <Icon name="clock" size={28} />
          </span>
          <div className="vstatus__text">
            <Badge tone="warning" dot>
              Under review
            </Badge>
            <h2 id="vs-title">{fresh ? 'Thanks! Your details are in.' : 'We’re reviewing your details'}</h2>
            <p className="muted">
              Reviews usually take <strong>1–2 business days</strong>. We’ll email you and let you know here as soon as it’s done. In the meantime,
              you can keep building your events as drafts.
            </p>
            <div className="vstatus__actions">
              <Link to="/events" className={buttonClass('primary')}>
                Go to my events
              </Link>
              <Link to="/support/new?category=verification" className={buttonClass('secondary')}>
                <Icon name="help" size={18} /> Contact support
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
              Verified organizer
            </Badge>
            <h2 id="vs-title">
              You’re verified, {user!.organizerName}! <VerifiedSeal size={22} />
            </h2>
            <p className="muted">
              You can now publish events and sell tickets. Attendees see a verified badge on your events and on your organizer page.
              {view.reviewedAt && <> Approved on {longDate(view.reviewedAt)}.</>}
            </p>
            <div className="vstatus__actions">
              <Link to="/events" className={buttonClass('primary', 'lg')}>
                Publish your events <Icon name="arrowRight" size={18} />
              </Link>
              <a href={publicOrganizerUrl(user!.id)} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'lg')}>
                <Icon name="external" size={18} /> View public page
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
              Needs changes
            </Badge>
            <h2 id="vs-title">Your verification needs a few changes</h2>
            <p className="muted">We couldn’t approve your organizer account yet. Update the details below and resubmit. Your previous answers are saved.</p>
            <div className="vreason" role="note" aria-label="What to fix">
              <span className="vreason__label">
                <Icon name="message" size={16} /> What to fix
              </span>
              <p>{view.rejectionReason || 'Our team asked for changes. Contact support if you’re not sure what to update.'}</p>
              {view.reviewedAt && <span className="text-xs muted">Reviewed {shortDateTime(view.reviewedAt)}</span>}
            </div>
            <div className="vstatus__actions">
              <Button size="lg" onClick={onFix}>
                Fix and resubmit <Icon name="arrowRight" size={18} />
              </Button>
              <Link to="/support/new?category=verification" className={buttonClass('secondary', 'lg')}>
                <Icon name="help" size={18} /> Ask a question
              </Link>
            </div>
          </div>
        </section>
      }
    />
  );
}
