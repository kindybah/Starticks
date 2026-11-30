import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CATEGORIES } from '@starticks/shared';
import { Button, EmptyState, Icon, Modal, buttonClass, useAsync, useT } from '@starticks/ui';
import { filterAccept, useSponsored } from '../ads';
import { api } from '../api';
import { EventGrid } from '../components/EventCard';
import { categoryName } from '../i18n';

// [value, message key]
const WHEN = [
  ['', 'filter.anyDate'],
  ['today', 'filter.today'],
  ['tomorrow', 'filter.tomorrow'],
  ['weekend', 'filter.weekend'],
  ['week', 'filter.week'],
  ['month', 'filter.month'],
] as const;
const PRICE = [
  ['', 'filter.anyPrice'],
  ['free', 'filter.free'],
  ['paid', 'filter.paid'],
] as const;
const FORMAT = [
  ['', 'filter.anyFormat'],
  ['in_person', 'filter.inPerson'],
  ['online', 'filter.online'],
] as const;
const KEYS = ['q', 'city', 'category', 'when', 'price', 'format'] as const;

function Group({ title, name, options, value, onChange }: { title: string; name: string; options: readonly (readonly [string, string])[]; value: string; onChange: (v: string) => void }) {
  return (
    <fieldset className="fgroup">
      <legend>{title}</legend>
      {options.map(([v, label]) => (
        <label key={v} className="check">
          <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

export function Search() {
  const [params, setParams] = useSearchParams();
  const t = useT();
  const tr = (opts: readonly (readonly [string, string])[]) => opts.map(([v, k]) => [v, t(k)] as const);
  const [sheet, setSheet] = useState(false);
  const closeSheet = useCallback(() => setSheet(false), []);
  const q = Object.fromEntries(KEYS.map((k) => [k, params.get(k) ?? ''])) as Record<(typeof KEYS)[number], string>;
  const result = useAsync(() => api.events({ ...q, limit: 60 }), [params.toString()]);

  // Search placement (q, city, category); a category browse without a keyword is the Category placement.
  const adQuery =
    !q.q && q.category
      ? { placement: 'category' as const, category: q.category, city: q.city || undefined }
      : { placement: 'search' as const, q: q.q || undefined, city: q.city || undefined, category: q.category || undefined };
  const items = useSponsored(adQuery, result.data?.events, filterAccept(q));

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    v ? n.set(k, v) : n.delete(k);
    setParams(n, { replace: true });
  };
  const clear = () => setParams({}, { replace: true });
  const active = KEYS.filter((k) => q[k]);

  const filters = (
    <div className="stack" style={{ '--gap': '24px' } as React.CSSProperties}>
      <Group title={t('filter.category')} name="category" options={[['', t('filter.allCategories')], ...CATEGORIES.map((c) => [c.id, categoryName(t, c.id)] as const)]} value={q.category} onChange={(v) => set('category', v)} />
      <Group title={t('filter.date')} name="when" options={tr(WHEN)} value={q.when} onChange={(v) => set('when', v)} />
      <Group title={t('filter.price')} name="price" options={tr(PRICE)} value={q.price} onChange={(v) => set('price', v)} />
      <Group title={t('filter.format')} name="format" options={tr(FORMAT)} value={q.format} onChange={(v) => set('format', v)} />
    </div>
  );

  const chipLabel = (k: (typeof KEYS)[number]) => {
    const v = q[k];
    if (k === 'q') return `“${v}”`;
    if (k === 'city') return v;
    if (k === 'category') return categoryName(t, v);
    const opts = k === 'when' ? WHEN : k === 'price' ? PRICE : FORMAT;
    const key = opts.find((w) => w[0] === v)?.[1];
    return key ? t(key) : v;
  };

  const heading = q.q ? t('search.resultsFor', { q: q.q }) : q.category ? t('search.categoryEvents', { category: categoryName(t, q.category) }) : t('search.allEvents');

  useEffect(() => {
    document.title = `${heading}${q.city ? ` · ${q.city}` : ''} · Starticks`;
  }, [heading, q.city]);

  return (
    <div className="container search-page">
      <aside className="search-side" aria-label={t('filter.filters')}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 16 }}>
          <h2 className="search-side__title">{t('filter.filters')}</h2>
          {active.length > 0 && (
            <button className="link-btn text-sm" onClick={clear}>
              {t('filter.clearAll')}
            </button>
          )}
        </div>
        {filters}
      </aside>

      <section className="search-main">
        <div className="search-head">
          <div>
            <h1 className="search-title">
              {heading}
              {q.city && <span className="muted"> {t('search.inCity', { city: q.city })}</span>}
            </h1>
            <p className="text-sm muted" aria-live="polite">
              {result.loading ? t('common.searching') : t('search.count', { count: result.data?.total ?? 0 })}
            </p>
          </div>
          <Button variant="secondary" icon="filter" className="search-filter-btn" onClick={() => setSheet(true)}>
            {t('filter.filters')}{active.length ? ` (${active.length})` : ''}
          </Button>
        </div>

        {active.length > 0 && (
          <div className="chips chips--wrap" style={{ marginBottom: 20 }}>
            {active.map((k) => (
              <button key={k} className="chip chip--active" onClick={() => set(k, '')} aria-label={t('filter.remove', { label: chipLabel(k) })}>
                {chipLabel(k)} <Icon name="x" size={14} />
              </button>
            ))}
          </div>
        )}

        {result.error ? (
          <EmptyState icon="x" title={t('events.loadError')} body={result.error.message} action={<button className={buttonClass('secondary')} onClick={result.reload}>{t('common.tryAgain')}</button>} />
        ) : result.data && result.data.events.length === 0 ? (
          <EmptyState
            icon="search"
            title={t('search.emptyTitle')}
            body={t('search.emptyBody')}
            action={
              <Button variant="secondary" onClick={clear}>
                {t('filter.clearFilters')}
              </Button>
            }
          />
        ) : (
          <EventGrid items={items} loading={result.loading} count={6} />
        )}
      </section>

      <Modal
        open={sheet}
        onClose={closeSheet}
        title={t('filter.filters')}
        footer={
          <div className="row">
            <Button variant="ghost" onClick={clear}>
              {t('filter.clearAll')}
            </Button>
            <span className="spacer" />
            <Button onClick={() => setSheet(false)}>{t('search.showResults', { count: result.data?.total ?? 0 })}</Button>
          </div>
        }
      >
        {filters}
      </Modal>
    </div>
  );
}
