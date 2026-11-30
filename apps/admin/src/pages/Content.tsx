import { useEffect, useMemo, useState } from 'react';
import { ApiError } from '@starticks/client';
import type { PublicEvent, SiteSettings, SiteSettingsInput } from '@starticks/shared';
import { formatCardDate } from '@starticks/shared';
import { CATEGORIES } from '../i18n/shared';
import { Alert, Button, Cover, EmptyState, Field, Icon, Input, PageSpinner, Select, Textarea, useAsync, useToast } from '@starticks/ui';
import { api, CUSTOMER_URL, errorMessage } from '../api';
import { PageHead, SearchBox } from '../components/bits';
import { dateTime } from '../lib';
import { t } from '../i18n';

type Draft = SiteSettingsInput;

const toDraft = (s: SiteSettings): Draft => ({
  hero: { ...s.hero },
  announcement: { ...s.announcement },
  featuredEventIds: [...s.featuredEventIds],
  hiddenCategories: [...s.hiddenCategories],
  // Older stored settings may predate the hero carousel fields.
  heroSlides: (s.heroSlides ?? []).map((x) => ({ ...x })),
  heroInterval: s.heroInterval ?? 6,
});

export function Content() {
  const toast = useToast();
  const site = useAsync(() => api.admin.site(), []);
  const events = useAsync(() => api.events({ limit: 60 }), []);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState<SiteSettings | null>(null);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [pick, setPick] = useState('');

  useEffect(() => {
    if (site.data) {
      setSaved(site.data);
      setDraft(toDraft(site.data));
    }
  }, [site.data]);

  const dirty = useMemo(() => !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(toDraft(saved)), [draft, saved]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (site.error) return <div className="card"><EmptyState icon="x" title={t('content.couldntLoadSiteContent')} body={errorMessage(site.error)} action={<Button onClick={site.reload}>{t('common.tryAgain')}</Button>} /></div>;
  if (!draft || !saved) return <PageSpinner />;

  const all: PublicEvent[] = events.data?.events ?? [];
  const byId = new Map(all.map((e) => [e.id, e]));
  const set = (fn: (d: Draft) => void) =>
    setDraft((d) => {
      const next = structuredClone(d!);
      fn(next);
      return next;
    });
  const hero = draft.hero;
  const ann = draft.announcement;
  const accentInTitle = !hero.accent || hero.title.includes(hero.accent);
  const candidates = all.filter((e) => !draft.featuredEventIds.includes(e.id)).filter((e) => !pick.trim() || [e.title, e.organizerName, e.venue?.city].join(' ').toLowerCase().includes(pick.trim().toLowerCase())).slice(0, 6);

  const move = (i: number, dir: -1 | 1) =>
    set((d) => {
      const ids = d.featuredEventIds;
      const j = i + dir;
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    });

  async function save() {
    setSaving(true);
    setIssues({});
    setError('');
    try {
      const s = await api.admin.saveSite(draft!);
      setSaved(s);
      setDraft(toDraft(s));
      toast(t('content.siteContentPublished'));
    } catch (e) {
      if (e instanceof ApiError) {
        setIssues(e.issues);
        setError(e.message);
      } else setError(t('common.somethingWentWrong'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="stack content-page" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead
        title={t('content.siteContent')}
        sub={
          <>
            {t('content.changesGoLiveCustomer')}{' '}
            {saved.updatedBy ? (
              <span>
                {t('content.lastUpdated')}{' '}<strong>{saved.updatedBy}</strong> · {dateTime(saved.updatedAt)}
              </span>
            ) : (
              <span>{t('content.showingDefaultContent')}</span>
            )}
          </>
        }
        actions={
          <>
            <a className="btn btn--secondary" href={CUSTOMER_URL} target="_blank" rel="noreferrer">
              <Icon name="eye" size={16} /> {' '}{t('content.openSite')}
            </a>
            <Button variant="secondary" disabled={!dirty || saving} onClick={() => setDraft(toDraft(saved))}>
              {t('common.discard')}
            </Button>
            <Button onClick={save} loading={saving} disabled={!dirty}>
              {t('content.publishChanges')}
            </Button>
          </>
        }
      />
      {error && <Alert tone="error">{error}</Alert>}

      {/* ---------------- Hero ---------------- */}
      <section className="card card--pad cms">
        <div className="cms__head">
          <h3>{t('content.homePageHero')}</h3>
          <p className="muted text-sm">{t('content.headlineVisitorsSeeFirst')}</p>
        </div>
        <div className="cms__grid">
          <div className="stack">
            <Field label={t('content.headline')} error={issues['hero.title']} hint={`${hero.title.length}/80`}>
              {(p) => <Input {...p} maxLength={80} value={hero.title} onChange={(e) => set((d) => void (d.hero.title = e.target.value))} />}
            </Field>
            <Field label={t('content.highlightedWords')} optional error={issues['hero.accent'] ?? (accentInTitle ? undefined : t('content.theseWordsMustAppear'))} hint={t('content.shownYellowCopyThem')}>
              {(p) => <Input {...p} maxLength={40} value={hero.accent} onChange={(e) => set((d) => void (d.hero.accent = e.target.value))} />}
            </Field>
            <Field label={t('content.subtitle')} optional error={issues['hero.subtitle']} hint={`${hero.subtitle.length}/200`}>
              {(p) => <Textarea {...p} rows={3} maxLength={200} value={hero.subtitle} onChange={(e) => set((d) => void (d.hero.subtitle = e.target.value))} />}
            </Field>
          </div>
          <div>
            <span className="cms__label">{t('content.livePreview')}</span>
            <div className="hero-preview">
              {ann.enabled && ann.text && <AnnouncementBar a={ann} />}
              <div className="hero-preview__body">
                <h1>
                  <Highlight title={hero.title || t('content.headline2')} accent={hero.accent} />
                </h1>
                {hero.subtitle && <p>{hero.subtitle}</p>}
                <div className="hero-preview__search">
                  <Icon name="search" size={14} /> {' '}{t('content.searchEvents')}<span className="hero-preview__go">
                    <Icon name="search" size={12} />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- Hero slideshow ---------------- */}
      <HeroSlides draft={draft} set={set} issues={issues} events={all} eventsLoading={events.loading} />

      {/* ---------------- Announcement ---------------- */}
      <section className="card card--pad cms">
        <div className="cms__head row">
          <div>
            <h3>{t('content.announcementBar')}</h3>
            <p className="muted text-sm">{t('content.thinBannerAboveSite')}</p>
          </div>
          <span className="spacer" />
          <label className="switch">
            <input type="checkbox" checked={ann.enabled} onChange={(e) => set((d) => void (d.announcement.enabled = e.target.checked))} />
            <span className="switch__track" aria-hidden="true" />
            <span>{ann.enabled ? t('content.showing') : t('common.hidden')}</span>
          </label>
        </div>
        <div className={`cms__grid ${ann.enabled ? '' : 'is-disabled'}`}>
          <div className="stack">
            <Field label={t('content.message')} error={issues['announcement.text']} hint={`${ann.text.length}/140`}>
              {(p) => <Input {...p} maxLength={140} placeholder={t('content.launchWeekNoBooking')} value={ann.text} onChange={(e) => set((d) => void (d.announcement.text = e.target.value))} />}
            </Field>
            <div className="cms__row">
              <Field label={t('content.linkLabel')} optional error={issues['announcement.linkLabel']}>
                {(p) => <Input {...p} maxLength={30} placeholder={t('content.learnMore')} value={ann.linkLabel} onChange={(e) => set((d) => void (d.announcement.linkLabel = e.target.value))} />}
              </Field>
              <Field label={t('content.linkUrl')} optional error={issues['announcement.linkUrl']}>
                {(p) => <Input {...p} type="url" placeholder="https://starticks.com/search" value={ann.linkUrl} onChange={(e) => set((d) => void (d.announcement.linkUrl = e.target.value))} />}
              </Field>
            </div>
            <Field label={t('content.style')} error={issues['announcement.tone']}>
              {(p) => (
                <Select {...p} value={ann.tone} onChange={(e) => set((d) => void (d.announcement.tone = e.target.value as Draft['announcement']['tone']))}>
                  <option value="info">{t('content.infoBlack')}</option>
                  <option value="promo">{t('content.promoYellow')}</option>
                  <option value="warning">{t('content.noticeTeal')}</option>
                </Select>
              )}
            </Field>
          </div>
          <div>
            <span className="cms__label">{t('common.preview')}</span>
            {ann.text ? <AnnouncementBar a={ann} /> : <div className="cms__empty">{t('content.writeMessageSeeBanner')}</div>}
          </div>
        </div>
      </section>

      {/* ---------------- Featured ---------------- */}
      <section className="card card--pad cms">
        <div className="cms__head">
          <h3>{t('content.featuredEvents')}</h3>
          <p className="muted text-sm">
            {t('content.pinnedOrderTopHome')}
          </p>
        </div>
        {issues.featuredEventIds && <Alert tone="error">{issues.featuredEventIds}</Alert>}
        <div className="cms__grid">
          <div>
            <span className="cms__label">
              {t('content.pinnedLength8', { length: draft.featuredEventIds.length })}
            </span>
            {draft.featuredEventIds.length === 0 && <div className="cms__empty">{t('content.noPinnedEventsAdd')}</div>}
            <ol className="pinned">
              {draft.featuredEventIds.map((id, i) => {
                const e = byId.get(id);
                return (
                  <li key={id} className="pinned__item">
                    <span className="pinned__n">{i + 1}</span>
                    {e ? <Cover src={e.coverUrl} alt="" seed={e.id} ratio="4 / 3" className="pinned__thumb" /> : <span className="pinned__thumb pinned__thumb--missing" />}
                    <div className="pinned__text">
                      <strong>{e?.title ?? t('content.eventNoLongerSale')}</strong>
                      <span className="muted text-xs">{e ? `${formatCardDate(e.startsAt, e.timezone)} · ${e.venue?.city ?? t('content.online')}` : t('content.hiddenHomePageUntil')}</span>
                    </div>
                    <div className="pinned__actions">
                      <Button variant="ghost" size="sm" icon="chevronLeft" className="rot90" aria-label={t('content.moveUp')} disabled={i === 0} onClick={() => move(i, -1)} />
                      <Button variant="ghost" size="sm" icon="chevronRight" className="rot90" aria-label={t('content.moveDown')} disabled={i === draft.featuredEventIds.length - 1} onClick={() => move(i, 1)} />
                      <Button variant="ghost" size="sm" icon="x" aria-label={t('content.remove')} onClick={() => set((d) => void (d.featuredEventIds = d.featuredEventIds.filter((x) => x !== id)))} />
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
          <div>
            <span className="cms__label">{t('content.addUpcomingEvents')}</span>
            <SearchBox label={t('content.searchUpcomingEvents')} placeholder={t('content.searchUpcomingEvents')} value={pick} onChange={setPick} />
            <ul className="picker">
              {events.loading && <li className="muted text-sm picker__note">{t('content.loadingEvents')}</li>}
              {!events.loading && candidates.length === 0 && <li className="muted text-sm picker__note">{t('content.noMoreUpcomingEvents')}</li>}
              {candidates.map((e) => (
                <li key={e.id} className="picker__item">
                  <Cover src={e.coverUrl} alt="" seed={e.id} ratio="4 / 3" className="pinned__thumb" />
                  <div className="pinned__text">
                    <strong>{e.title}</strong>
                    <span className="muted text-xs">
                      {formatCardDate(e.startsAt, e.timezone)} · {e.organizerName}
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="plus"
                    disabled={draft.featuredEventIds.length >= 8}
                    onClick={() => set((d) => void d.featuredEventIds.push(e.id))}
                  >
                    {t('content.pin')}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ---------------- Categories ---------------- */}
      <section className="card card--pad cms">
        <div className="cms__head">
          <h3>{t('content.homePageCategories')}</h3>
          <p className="muted text-sm">{t('content.chooseWhichCategoriesAppear')}</p>
        </div>
        <div className="catgrid">
          {CATEGORIES.map((c) => {
            const shown = !draft.hiddenCategories.includes(c.id);
            return (
              <button
                key={c.id}
                className={`catchip ${shown ? 'is-on' : ''}`}
                aria-pressed={shown}
                onClick={() =>
                  set((d) => {
                    d.hiddenCategories = shown ? [...d.hiddenCategories, c.id] : d.hiddenCategories.filter((x) => x !== c.id);
                  })
                }
              >
                <span aria-hidden="true">{c.icon}</span>
                {c.label}
                <Icon name={shown ? 'check' : 'x'} size={14} />
              </button>
            );
          })}
        </div>
      </section>

      {dirty && (
        <div className="savebar" role="status">
          <span>
            <Icon name="edit" size={16} /> {' '}{t('content.haveUnpublishedChanges')}
          </span>
          <span className="spacer" />
          <Button variant="ghost" onClick={() => setDraft(toDraft(saved))} disabled={saving}>
            {t('common.discard')}
          </Button>
          <Button variant="accent" onClick={save} loading={saving}>
            {t('content.publishChanges')}
          </Button>
        </div>
      )}
    </div>
  );
}

function Highlight({ title, accent }: { title: string; accent: string }) {
  const i = accent ? title.indexOf(accent) : -1;
  if (i < 0) return <>{title}</>;
  return (
    <>
      {title.slice(0, i)}
      <span className="hero-preview__accent">{accent}</span>
      {title.slice(i + accent.length)}
    </>
  );
}

function AnnouncementBar({ a }: { a: Draft['announcement'] }) {
  return (
    <div className={`annbar annbar--${a.tone}`}>
      <span>{a.text}</span>
      {a.linkLabel && <span className="annbar__link">{a.linkLabel} →</span>}
    </div>
  );
}

const MAX_SLIDES = 8;
type Slide = Draft['heroSlides'][number];

function SlideThumb({ src, seed }: { src: string; seed: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  if (!src || broken)
    return (
      <span className="slide__thumb slide__thumb--empty" aria-hidden="true">
        <Icon name="image" size={20} />
      </span>
    );
  return <img className="slide__thumb" src={src} alt="" onError={() => setBroken(true)} key={seed} />;
}

/** Background carousel behind the home-page headline. */
function HeroSlides({
  draft,
  set,
  issues,
  events,
  eventsLoading,
}: {
  draft: Draft;
  set: (fn: (d: Draft) => void) => void;
  issues: Record<string, string>;
  events: PublicEvent[];
  eventsLoading: boolean;
}) {
  const slides = draft.heroSlides;
  const interval = draft.heroInterval;
  const upcoming = events.filter((e) => Date.parse(e.endsAt) > Date.now());
  const byId = new Map(events.map((e) => [e.id, e]));
  // Empty list = the site rotates the featured events' covers; mirror that in the preview.
  const fallback: Slide[] = useMemo(
    () =>
      [...draft.featuredEventIds.map((id) => byId.get(id)).filter(Boolean), ...events]
        .filter((e, i, a): e is PublicEvent => !!e?.coverUrl && a.findIndex((x) => x?.id === e.id) === i)
        .slice(0, 5)
        .map((e) => ({ imageUrl: e.coverUrl!, eventId: e.id, caption: e.title })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft.featuredEventIds, events],
  );
  const shown = slides.filter((s) => /^https?:\/\//.test(s.imageUrl));
  const preview = shown.length ? shown : fallback;
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    if (paused || reduced || preview.length < 2) return;
    const t = setInterval(() => setActive((a) => (a + 1) % preview.length), interval * 1000);
    return () => clearInterval(t);
  }, [paused, reduced, preview.length, interval]);
  const cur = active % Math.max(1, preview.length);

  const update = (i: number, patch: Partial<Slide>) => set((d) => void Object.assign(d.heroSlides[i]!, patch));
  const move = (i: number, dir: -1 | 1) =>
    set((d) => {
      const j = i + dir;
      if (j < 0 || j >= d.heroSlides.length) return;
      [d.heroSlides[i], d.heroSlides[j]] = [d.heroSlides[j]!, d.heroSlides[i]!];
    });
  const pickEvent = (i: number, id: string) => {
    const e = byId.get(id);
    set((d) => {
      const s = d.heroSlides[i]!;
      if (!id) delete s.eventId;
      else s.eventId = id;
      // Picking an event fills empty fields from it.
      if (e?.coverUrl && !s.imageUrl) s.imageUrl = e.coverUrl;
      if (e && !s.caption) s.caption = e.title.slice(0, 80);
    });
  };

  return (
    <section className="card card--pad cms">
      <div className="cms__head row">
        <div>
          <h3>{t('content.heroSlideshow')}</h3>
          <p className="muted text-sm">
            {t('content.backgroundImagesRotateBehind', { MAX_SLIDES })}
          </p>
        </div>
      </div>
      {issues.heroSlides && <Alert tone="error">{issues.heroSlides}</Alert>}
      <div className="cms__grid">
        <div className="stack" style={{ '--gap': '14px' } as React.CSSProperties}>
          <span className="cms__label">
            {t('content.slidesLengthMaxSlides', { length: slides.length, MAX_SLIDES })}
          </span>
          {slides.length === 0 && <div className="cms__empty">{t('content.noCustomSlidesHome')}</div>}
          <ol className="slides">
            {slides.map((s, i) => (
              <li key={i} className="slide">
                <div className="slide__top">
                  <span className="pinned__n">{i + 1}</span>
                  <SlideThumb src={s.imageUrl} seed={`${i}`} />
                  <strong className="slide__name">{s.caption || byId.get(s.eventId ?? '')?.title || t('content.slideI', { i: i + 1 })}</strong>
                  <div className="pinned__actions">
                    <Button variant="ghost" size="sm" icon="chevronLeft" className="rot90" aria-label={t('content.moveSlideIUp', { i: i + 1 })} disabled={i === 0} onClick={() => move(i, -1)} />
                    <Button variant="ghost" size="sm" icon="chevronRight" className="rot90" aria-label={t('content.moveSlideIDown', { i: i + 1 })} disabled={i === slides.length - 1} onClick={() => move(i, 1)} />
                    <Button variant="ghost" size="sm" icon="trash" aria-label={t('content.removeSlideI', { i: i + 1 })} onClick={() => set((d) => void d.heroSlides.splice(i, 1))} />
                  </div>
                </div>
                <Field label={t('content.imageUrl')} error={issues[`heroSlides.${i}.imageUrl`]} hint={t('content.widePhotoLeast1600')}>
                  {(p) => <Input {...p} type="url" placeholder="https://…/photo.jpg" value={s.imageUrl} onChange={(e) => update(i, { imageUrl: e.target.value.trim() })} />}
                </Field>
                <div className="cms__row">
                  <Field label={t('content.linksEvent')} optional error={issues[`heroSlides.${i}.eventId`]}>
                    {(p) => (
                      <Select {...p} value={s.eventId ?? ''} onChange={(e) => pickEvent(i, e.target.value)}>
                        <option value="">{t('content.noLink')}</option>
                        {s.eventId && !upcoming.some((e) => e.id === s.eventId) && <option value={s.eventId}>{byId.get(s.eventId)?.title ?? t('content.eventNoLongerSale')}</option>}
                        {upcoming.map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.title}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field label={t('content.caption')} optional error={issues[`heroSlides.${i}.caption`]} hint={`${s.caption.length}/80`}>
                    {(p) => <Input {...p} maxLength={80} value={s.caption} onChange={(e) => update(i, { caption: e.target.value })} />}
                  </Field>
                </div>
              </li>
            ))}
          </ol>
          <div className="row">
            <Button variant="secondary" icon="plus" disabled={slides.length >= MAX_SLIDES} onClick={() => set((d) => void d.heroSlides.push({ imageUrl: '', caption: '' }))}>
              {t('content.addSlide')}
            </Button>
            {eventsLoading && <span className="muted text-sm">{t('content.loadingEvents')}</span>}
          </div>
          <Field label={t('content.timePerSlideInterval', { interval })} error={issues.heroInterval} hint={t('content.intervalHint')}>
            {(p) => (
              <input
                {...p}
                className="range"
                type="range"
                min={3}
                max={20}
                step={1}
                value={interval}
                aria-valuetext={t('content.intervalSeconds', { interval })}
                onChange={(e) => set((d) => void (d.heroInterval = Number(e.target.value)))}
              />
            )}
          </Field>
        </div>
        <div className="slides__preview">
          <span className="cms__label">{t('content.livePreview')}{' '}{shown.length ? '' : t('content.featuredCovers')}</span>
          <div className="slideshow" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
            {preview.map((s, i) => (
              <img
                key={`${s.imageUrl}-${i}`}
                src={s.imageUrl}
                alt=""
                className={`slideshow__img ${i === cur ? 'is-on' : ''} ${broken.has(s.imageUrl) ? 'is-broken' : ''}`}
                onError={() => setBroken((b) => new Set(b).add(s.imageUrl))}
              />
            ))}
            <div className="slideshow__shade" />
            <div className="slideshow__body">
              <h1>
                <Highlight title={draft.hero.title || t('content.headline2')} accent={draft.hero.accent} />
              </h1>
              {preview[cur]?.caption && (
                <span className="slideshow__caption">
                  {preview[cur]!.caption}
                  {preview[cur]!.eventId && <Icon name="arrowRight" size={14} />}
                </span>
              )}
            </div>
            {preview.length > 1 && (
              <div className="slideshow__dots" role="tablist" aria-label={t('content.previewSlides')}>
                {preview.map((_, i) => (
                  <button key={i} role="tab" aria-selected={i === cur} aria-label={t('content.showSlideI', { i: i + 1 })} className={i === cur ? 'is-on' : ''} onClick={() => setActive(i)} />
                ))}
              </div>
            )}
            {preview.length === 0 && <div className="slideshow__none">{t('content.addImageUrlPreview')}</div>}
            {preview[cur] && broken.has(preview[cur]!.imageUrl) && (
              <span className="slideshow__warn" role="status">
                <Icon name="image" size={14} /> {' '}{t('content.slideCurImageCouldnt', { cur: cur + 1 })}
              </span>
            )}
          </div>
          <p className="muted text-xs" style={{ marginTop: 8 }}>
            {preview.length > 1 ? t('content.cyclesEveryIntervalS', { interval }) : t('content.addAnotherSlideSee')}
          </p>
        </div>
      </div>
    </section>
  );
}
