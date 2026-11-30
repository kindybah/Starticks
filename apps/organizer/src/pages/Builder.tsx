import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import { Alert, Badge, Button, Cover, Field, Icon, Input, PageSpinner, Select, Spinner, Textarea, buttonClass, cx, useToast } from '@starticks/ui';
import { CATEGORIES, eventPath, formatCardDate, priceLabel, type EventInput, type PublicEvent } from '@starticks/shared';
import { api, CUSTOMER_URL } from '../api';
import { useAuth } from '../auth';
import { isUnverified } from '../lib';
import { usePageHeader } from '../components/Shell';
import { useVerificationGate, useVerificationStatus } from '../components/verification';
import { emojiFor, StatusBadge } from '../components/bits';
import { BoostButton } from '../marketing-shared';
import { TemplatePicker } from '../studio/TemplatePicker';
import { sampleTicket, useTemplates } from '../studio/lib';
import type { PrintableTicket, VerificationStatus } from '@starticks/shared';
import {
  STEPS,
  TIMEZONES,
  emptyDraft,
  fromEvent,
  newTier,
  stepComplete,
  stepOf,
  toPayload,
  validate,
  wallToIso,
  type Draft,
  type StepId,
  type TierDraft,
} from './builder-model';

const gap = (g: number) => ({ '--gap': `${g}px` }) as CSSProperties;

export function Builder() {
  const { id } = useParams();
  const toast = useToast();
  const { user, requireVerified } = useAuth();
  const [draft, setDraft] = useState<Draft | null>(id ? null : emptyDraft());
  const [saved, setSaved] = useState<string>(id ? '' : JSON.stringify(emptyDraft()));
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
  usePageHeader({ title: id || event ? 'Edit event' : 'Create event', back: { to: '/events', label: 'Events' }, hideCreate: true });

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
      setError('A few details need your attention before saving.');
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
      if (err instanceof ApiError) {
        setServerIssues(err.issues);
        const k = Object.keys(err.issues)[0];
        if (k) go(stepOf(k));
        setError(err.message);
      } else setError('Something went wrong. Please try again.');
      return null;
    }
  }

  async function saveDraft() {
    setBusy('save');
    const e = await save();
    setBusy(null);
    if (e) toast(e.status === 'published' ? 'Changes saved' : 'Draft saved');
  }

  async function publish() {
    if (!draft!.coverUrl) {
      setShowErrors(true);
      go('details');
      setError('Add a cover image before publishing. Events with images sell far better.');
      return;
    }
    setBusy('publish');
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
          await requireVerified('Confirm your email to publish events.');
          setBusy('publish');
          try {
            await attempt();
          } catch (err2) {
            if (!gate.check(err2)) setError(err2 instanceof ApiError ? err2.message : 'Couldn’t publish.');
          }
        } else if (!gate.check(err)) setError(err instanceof ApiError ? err.message : 'Couldn’t publish.');
      }
    }
    setBusy(null);
  }

  const stepIdx = STEPS.findIndex((s) => s.id === step);
  const next = STEPS[stepIdx + 1];
  const prev = STEPS[stepIdx - 1];
  const tierIssues = (i: number, f: string) => issues[`tiers.${i}.${f}`];

  return (
    <div className="builder">
      <nav className="steps" aria-label="Event setup steps">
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
              Manage attendees
            </Link>
            <div className="steps__boost">
              <BoostButton event={event} block />
              {event.status === 'published' && <span className="text-xs muted">Promote it on Starticks, Facebook and Instagram.</span>}
            </div>
          </div>
        )}
      </nav>

      <div className="builder__form" ref={formRef}>
        {event?.status === 'published' && step !== 'publish' && (
          <div className="card builder-boost-sm">
            <span className="text-sm spacer">Promote this event on Starticks, Facebook and Instagram.</span>
            <BoostButton event={event} />
          </div>
        )}
        {error && <Alert tone="error">{error}</Alert>}

        {step === 'basics' && (
          <Panel title="Basics" sub="Name your event and tell people why they should come.">
            <Field label="Event title" error={issues.title} hint={`${draft.title.length}/120 · Be clear and descriptive.`}>
              {(p) => <Input {...p} maxLength={120} value={draft.title} placeholder="e.g. Sunset Jazz on the Rooftop" onChange={(e) => update({ title: e.target.value })} />}
            </Field>
            <Field label="Summary" optional error={issues.summary} hint={`${draft.summary.length}/240 · Shown on event cards and in search.`}>
              {(p) => <Textarea {...p} rows={3} style={{ minHeight: 88 }} maxLength={240} value={draft.summary} placeholder="One or two sentences that sell the experience." onChange={(e) => update({ summary: e.target.value })} />}
            </Field>
            <Field label="Category" error={issues.category}>
              {(p) => (
                <Select {...p} value={draft.category} onChange={(e) => update({ category: e.target.value as Draft['category'] })}>
                  <option value="">Choose a category</option>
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
          <Panel title="Date & location" sub="Help people plan, and find your event in local search.">
            <div className="grid2">
              <Field label="Starts" error={issues.startsAt}>
                {(p) => <Input {...p} type="datetime-local" value={draft.start} onChange={(e) => update({ start: e.target.value })} />}
              </Field>
              <Field label="Ends" error={issues.endsAt}>
                {(p) => <Input {...p} type="datetime-local" value={draft.end} min={draft.start} onChange={(e) => update({ end: e.target.value })} />}
              </Field>
            </div>
            <Field label="Time zone" error={issues.timezone}>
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
              <span className="field__label" id="fmt-label">Location type</span>
              <div className="segmented" role="radiogroup" aria-labelledby="fmt-label">
                {(
                  [
                    ['in_person', 'Venue', 'pin'],
                    ['online', 'Online event', 'globe'],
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
                <Field label="Venue name" error={issues['venue.name']}>
                  {(p) => <Input {...p} value={draft.venue.name} placeholder="e.g. The Lantern Theater" onChange={(e) => update({ venue: { ...draft.venue, name: e.target.value } })} />}
                </Field>
                <Field label="Street address" optional error={issues['venue.address']}>
                  {(p) => <Input {...p} autoComplete="street-address" value={draft.venue.address} onChange={(e) => update({ venue: { ...draft.venue, address: e.target.value } })} />}
                </Field>
                <div className="grid2">
                  <Field label="City" error={issues['venue.city']}>
                    {(p) => <Input {...p} autoComplete="address-level2" value={draft.venue.city} onChange={(e) => update({ venue: { ...draft.venue, city: e.target.value } })} />}
                  </Field>
                  <Field label="Country" optional error={issues['venue.country']}>
                    {(p) => <Input {...p} autoComplete="country-name" value={draft.venue.country} onChange={(e) => update({ venue: { ...draft.venue, country: e.target.value } })} />}
                  </Field>
                </div>
              </div>
            ) : (
              <Field label="Link to join" hint="Only shared with ticket holders." error={issues.onlineUrl}>
                {(p) => <Input {...p} type="url" value={draft.onlineUrl} placeholder="https://" onChange={(e) => update({ onlineUrl: e.target.value })} />}
              </Field>
            )}
          </Panel>
        )}

        {step === 'details' && (
          <Panel title="Details" sub="A great image and description are what convince people to buy.">
            <CoverUpload url={draft.coverUrl} error={issues.coverUrl ?? (showErrors && !draft.coverUrl ? 'Add a cover image to publish' : undefined)} onChange={(coverUrl) => update({ coverUrl })} seed={event?.id ?? 'new'} />
            <Field label="Description" optional error={issues.description} hint={`${draft.description.length.toLocaleString()}/10,000 · Lineup, schedule, what’s included, accessibility, FAQs.`}>
              {(p) => <Textarea {...p} rows={10} maxLength={10000} value={draft.description} onChange={(e) => update({ description: e.target.value })} />}
            </Field>
            <Field label="Refund policy">
              {(p) => (
                <Select {...p} value={draft.refundPolicy} onChange={(e) => update({ refundPolicy: e.target.value as Draft['refundPolicy'] })}>
                  <option value="1_day">Refunds up to 1 day before</option>
                  <option value="7_days">Refunds up to 7 days before</option>
                  <option value="30_days">Refunds up to 30 days before</option>
                  <option value="none">No refunds</option>
                </Select>
              )}
            </Field>
          </Panel>
        )}

        {step === 'tickets' && (
          <Panel title="Tickets" sub="Create ticket types: early bird, general admission, VIP and more.">
            {issues.tiers && <Alert tone="error">{issues.tiers}</Alert>}
            <div className="stack">
              {draft.tiers.map((t, i) => (
                <TierCard
                  key={t.key}
                  tier={t}
                  index={i}
                  canRemove={draft.tiers.length > 1 && t.sold === 0}
                  err={(f) => tierIssues(i, f)}
                  onChange={(patch) => update({ tiers: draft.tiers.map((x) => (x.key === t.key ? { ...x, ...patch } : x)) })}
                  onRemove={() => update({ tiers: draft.tiers.filter((x) => x.key !== t.key) })}
                />
              ))}
            </div>
            {draft.tiers.length < 10 && (
              <Button variant="secondary" icon="plus" onClick={() => update({ tiers: [...draft.tiers, newTier({ name: '', price: '', capacity: '50' })] })}>
                Add ticket type
              </Button>
            )}
            <p className="text-xs muted">Prices in {draft.currency}. Attendees pay a small service fee on paid tickets; you keep the full ticket price.</p>
          </Panel>
        )}

        {step === 'tickets' && (
          <Panel title="Ticket design" sub="How printed and downloadable tickets look. Every design includes a scannable QR code and the ticket ID.">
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
          <span className="text-xs muted hide-sm nowrap">{dirty ? 'Unsaved changes' : event ? 'All changes saved' : ''}</span>
          <Button variant="secondary" loading={busy === 'save'} disabled={!!busy} onClick={saveDraft}>
            {event?.status === 'published' ? 'Save' : 'Save draft'}
          </Button>
          {next ? (
            <Button onClick={() => go(next.id)}>
              Continue <Icon name="arrowRight" size={18} />
            </Button>
          ) : (
            <Button loading={busy === 'publish'} disabled={!!busy || (event?.status === 'published' && !dirty)} onClick={publish}>
              {event?.status === 'published' ? 'Update live event' : 'Publish event'}
            </Button>
          )}
        </div>
      </div>

      <aside className="builder__preview" aria-label="Attendee preview">
        <div className="preview">
          <span className="eyebrow">Preview</span>
          <PreviewCard draft={draft} organizer={user!.organizerName!} seed={event?.id ?? 'new'} />
          <p className="text-xs muted">This is how your event appears in search and on the home page.</p>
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
    <Field label="Tags" optional hint="Press Enter to add. Up to 10 tags help people find your event.">
      {(p) => (
        <div className="taginput">
          {tags.map((t) => (
            <span key={t} className="tag">
              {t}
              <button aria-label={`Remove ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))}>
                <Icon name="x" size={12} />
              </button>
            </span>
          ))}
          <input {...p} value={text} placeholder={tags.length ? '' : 'e.g. jazz, rooftop, live music'} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onBlur={add} />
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
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return setErr('Use a JPG, PNG or WebP image.');
    if (file.size > 5 * 1024 * 1024) return setErr('That image is over 5 MB. Try a smaller one.');
    setErr('');
    setBusy(true);
    try {
      onChange(await api.organizer.uploadImage(file));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Upload failed');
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
      <span className="field__label">Cover image</span>
      {url ? (
        <div className="coverprev">
          <Cover src={url} alt="Event cover" seed={seed} />
          <div className="coverprev__actions">
            <Button size="sm" variant="secondary" icon="upload" onClick={() => input.current?.click()}>Replace</Button>
            <Button size="sm" variant="secondary" icon="trash" onClick={() => onChange('')}>Remove</Button>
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
          {busy ? <Spinner label="Uploading" /> : <span className="dropzone__icon"><Icon name="image" size={26} /></span>}
          <strong>{busy ? 'Uploading…' : 'Drag and drop an image, or click to browse'}</strong>
          <span className="text-xs muted">JPG, PNG or WebP, up to 5 MB. 2:1 ratio works best (e.g. 2160×1080).</span>
        </button>
      )}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => upload(e.target.files?.[0] ?? undefined)} />
      {(err || error) && <span className="field__error" role="alert">{err || error}</span>}
      {!url && (
        <div className="row coverlink">
          <Input aria-label="Or paste an image URL" type="url" placeholder="…or paste an image URL" value={link} onChange={(e) => setLink(e.target.value)} />
          <Button variant="secondary" disabled={!/^https?:\/\/\S+/.test(link)} onClick={() => { onChange(link.trim()); setLink(''); }}>
            Use URL
          </Button>
        </div>
      )}
    </div>
  );
}

function TierCard({ tier, index, canRemove, err, onChange, onRemove }: { tier: TierDraft; index: number; canRemove: boolean; err: (f: string) => string | undefined; onChange: (p: Partial<TierDraft>) => void; onRemove: () => void }) {
  return (
    <div className="tier card">
      <div className="tier__head">
        <span className="tier__num">{index + 1}</span>
        <strong className="truncate">{tier.name || 'New ticket type'}</strong>
        {tier.sold > 0 && <Badge tone="brand">{tier.sold} sold</Badge>}
        <span className="spacer" />
        <label className="check">
          <input type="checkbox" checked={tier.free} onChange={(e) => onChange({ free: e.target.checked })} /> Free
        </label>
        <Button variant="ghost" size="sm" icon="trash" aria-label="Remove ticket type" title={tier.sold > 0 ? 'Ticket types with sales can’t be removed' : undefined} disabled={!canRemove} onClick={onRemove} />
      </div>
      <div className="tier__grid">
        <Field label="Name" error={err('name')}>
          {(p) => <Input {...p} value={tier.name} placeholder="e.g. Early bird" onChange={(e) => onChange({ name: e.target.value })} />}
        </Field>
        <Field label="Price" error={err('price')}>
          {(p) => (
            <div className="money">
              <span aria-hidden="true">$</span>
              <Input {...p} inputMode="decimal" disabled={tier.free} value={tier.free ? '0' : tier.price} placeholder="0.00" onChange={(e) => onChange({ price: e.target.value.replace(/[^0-9.]/g, '') })} />
            </div>
          )}
        </Field>
        <Field label="Quantity" error={err('capacity')} hint={tier.sold ? `At least ${tier.sold}` : undefined}>
          {(p) => <Input {...p} inputMode="numeric" value={tier.capacity} onChange={(e) => onChange({ capacity: e.target.value.replace(/\D/g, '') })} />}
        </Field>
        <Field label="Per order" error={err('maxPerOrder')}>
          {(p) => <Input {...p} inputMode="numeric" value={tier.maxPerOrder} onChange={(e) => onChange({ maxPerOrder: e.target.value.replace(/\D/g, '') })} />}
        </Field>
      </div>
      <Field label="Description" optional error={err('description')}>
        {(p) => <Input {...p} maxLength={240} value={tier.description} placeholder="What’s included with this ticket?" onChange={(e) => onChange({ description: e.target.value })} />}
      </Field>
    </div>
  );
}

function PreviewCard({ draft, organizer, seed }: { draft: Draft; organizer: string; seed: string }) {
  const iso = wallToIso(draft.start, draft.timezone);
  const prices = draft.tiers.map((t) => (t.free ? 0 : Math.round(Number(t.price || 0) * 100)));
  return (
    <article className="pcard">
      <Cover src={draft.coverUrl} alt="" seed={seed} emoji={draft.category ? emojiFor(draft.category) : '🎟️'} />
      <div className="pcard__body">
        <h3 className={cx(!draft.title && 'muted')}>{draft.title || 'Your event title'}</h3>
        <span className="pcard__date">{iso ? formatCardDate(iso, draft.timezone) : 'Date and time'}</span>
        <span className="text-sm muted truncate">
          {draft.format === 'online' ? 'Online event' : [draft.venue.name, draft.venue.city].filter(Boolean).join(' · ') || 'Venue'}
        </span>
        <span className="pcard__price">{prices.length ? priceLabel(Math.min(...prices), Math.max(...prices), draft.currency) : 'Free'}</span>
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
    { label: 'Title and category', ok: !!draft.title.trim() && !!draft.category && has('basics'), step: 'basics' },
    { label: 'Date and time', ok: !issues.startsAt && !issues.endsAt, step: 'when' },
    { label: draft.format === 'online' ? 'Online link' : 'Venue and city', ok: has('when'), step: 'when' },
    { label: 'Cover image', ok: !!draft.coverUrl, step: 'details' },
    { label: 'At least one valid ticket type', ok: has('tickets'), step: 'tickets' },
    { label: 'Description', ok: draft.description.trim().length >= 40, step: 'details', optional: true },
  ];
  const url = event ? CUSTOMER_URL + eventPath(event) : '';

  if (published && event?.status === 'published')
    return (
      <section className="card panel published">
        <div className="published__icon"><Icon name="check" size={32} /></div>
        <h2>You’re live!</h2>
        <p className="muted">{event.title} is now on sale. Share the link to start selling.</p>
        <div className="copylink">
          <Input readOnly value={url} aria-label="Public event link" onFocus={(e) => e.currentTarget.select()} />
          <Button
            icon="copy"
            onClick={() => {
              navigator.clipboard?.writeText(url).then(() => toast('Link copied'), () => toast('Couldn’t copy', 'error'));
            }}
          >
            Copy link
          </Button>
        </div>
        <div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
          <BoostButton event={event} size="md" label="Boost this event" />
          <a className={buttonClass('secondary')} href={url} target="_blank" rel="noreferrer">
            <Icon name="external" size={18} /> View event page
          </a>
          <Link className={buttonClass('ghost')} to="/events">Back to events</Link>
        </div>
      </section>
    );

  const required = checks.filter((c) => !c.optional);
  const ready = required.every((c) => c.ok);
  return (
    <Panel title={event?.status === 'published' ? 'Your event is live' : 'Ready to publish?'} sub={ready ? 'Everything required is in place.' : 'Finish these items to publish your event.'}>
      <ul className="pubchecks">
        {checks.map((c) => (
          <li key={c.label} className={c.ok ? 'is-ok' : c.optional ? 'is-opt' : 'is-missing'}>
            <span className="pubchecks__dot">{c.ok ? <Icon name="check" size={14} /> : null}</span>
            <span className="spacer">
              {c.label}
              {c.optional && <span className="muted text-xs"> · recommended</span>}
            </span>
            {!c.ok && (
              <button className="linkbtn" onClick={() => onGo(c.step)}>
                {c.optional ? 'Add' : 'Fix'}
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
                <strong>Your verification is under review.</strong> Save your event as a draft now. You can publish as soon as you’re approved, usually within
                1–2 business days.
              </>
            ) : verification === 'rejected' ? (
              <>
                <strong>Your verification needs changes.</strong> Fix and resubmit your details to publish events.
              </>
            ) : (
              <>
                <strong>Verify your organizer account to publish.</strong> It takes about 5 minutes. Your draft stays saved.
              </>
            )}
          </span>
          {verification !== 'pending' && (
            <Link to="/verification" className="linkbtn nowrap">
              {verification === 'rejected' ? 'Fix details' : 'Verify now'}
            </Link>
          )}
        </div>
      )}
      {event?.status === 'published' && url && (
        <Alert tone="info">
          Live at <a href={url} target="_blank" rel="noreferrer">{url}</a>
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
    price: tier ? (tier.free ? 0 : Math.round((Number(tier.price) || 0) * 100)) : base.price,
    currency: d.currency,
  };
}
