import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CATEGORIES, categoryLabel } from '@starticks/shared';
import { Button, EmptyState, Icon, Modal, buttonClass, useAsync } from '@starticks/ui';
import { filterAccept, useSponsored } from '../ads';
import { api } from '../api';
import { EventGrid } from '../components/EventCard';

const WHEN = [
  ['', 'Any date'],
  ['today', 'Today'],
  ['tomorrow', 'Tomorrow'],
  ['weekend', 'This weekend'],
  ['week', 'This week'],
  ['month', 'Next 30 days'],
] as const;
const PRICE = [
  ['', 'Any price'],
  ['free', 'Free'],
  ['paid', 'Paid'],
] as const;
const FORMAT = [
  ['', 'Any format'],
  ['in_person', 'In person'],
  ['online', 'Online'],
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
      <Group title="Category" name="category" options={[['', 'All categories'], ...CATEGORIES.map((c) => [c.id, c.label] as const)]} value={q.category} onChange={(v) => set('category', v)} />
      <Group title="Date" name="when" options={WHEN} value={q.when} onChange={(v) => set('when', v)} />
      <Group title="Price" name="price" options={PRICE} value={q.price} onChange={(v) => set('price', v)} />
      <Group title="Format" name="format" options={FORMAT} value={q.format} onChange={(v) => set('format', v)} />
    </div>
  );

  const chipLabel = (k: (typeof KEYS)[number]) => {
    const v = q[k];
    if (k === 'q') return `“${v}”`;
    if (k === 'city') return v;
    if (k === 'category') return categoryLabel(v);
    if (k === 'when') return WHEN.find((w) => w[0] === v)?.[1] ?? v;
    if (k === 'price') return PRICE.find((w) => w[0] === v)?.[1] ?? v;
    return FORMAT.find((w) => w[0] === v)?.[1] ?? v;
  };

  const heading = q.q ? `Results for “${q.q}”` : q.category ? `${categoryLabel(q.category)} events` : 'All events';

  return (
    <div className="container search-page">
      <aside className="search-side" aria-label="Filters">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 16 }}>
          <h2 className="search-side__title">Filters</h2>
          {active.length > 0 && (
            <button className="link-btn text-sm" onClick={clear}>
              Clear all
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
              {q.city && <span className="muted"> in {q.city}</span>}
            </h1>
            <p className="text-sm muted" aria-live="polite">
              {result.loading ? 'Searching…' : `${result.data?.total ?? 0} event${result.data?.total === 1 ? '' : 's'}`}
            </p>
          </div>
          <Button variant="secondary" icon="filter" className="search-filter-btn" onClick={() => setSheet(true)}>
            Filters{active.length ? ` (${active.length})` : ''}
          </Button>
        </div>

        {active.length > 0 && (
          <div className="chips chips--wrap" style={{ marginBottom: 20 }}>
            {active.map((k) => (
              <button key={k} className="chip chip--active" onClick={() => set(k, '')} aria-label={`Remove filter ${chipLabel(k)}`}>
                {chipLabel(k)} <Icon name="x" size={14} />
              </button>
            ))}
          </div>
        )}

        {result.error ? (
          <EmptyState icon="x" title="Couldn’t load events" body={result.error.message} action={<button className={buttonClass('secondary')} onClick={result.reload}>Try again</button>} />
        ) : result.data && result.data.events.length === 0 ? (
          <EmptyState
            icon="search"
            title="No events match your search"
            body="Try fewer filters, a different date range or a nearby city."
            action={
              <Button variant="secondary" onClick={clear}>
                Clear filters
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
        title="Filters"
        footer={
          <div className="row">
            <Button variant="ghost" onClick={clear}>
              Clear all
            </Button>
            <span className="spacer" />
            <Button onClick={() => setSheet(false)}>Show {result.data?.total ?? ''} results</Button>
          </div>
        }
      >
        {filters}
      </Modal>
    </div>
  );
}
