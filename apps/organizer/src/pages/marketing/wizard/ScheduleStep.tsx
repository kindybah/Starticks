import { useEffect, useState, type KeyboardEvent } from 'react';
import { CATEGORIES, formatCardDate } from '@starticks/shared';
import { Field, Icon, Input, Skeleton, cx } from '@starticks/ui';
import { api } from '../../../api';
import { DAY_MS, fromLocalInput, num, toLocalInput } from '../../../marketing-shared';
import { dayLimits, daysOf, pointFor, type Draft } from './model';
import { GroupError, Panel, gap, type StepProps } from './ui';

export function ScheduleStep({ draft, update, issues, ctx }: StepProps) {
  const ev = ctx.event;
  const lim = dayLimits(draft, ctx.pkg);
  const days = daysOf(draft);
  const startMs = Date.parse(fromLocalInput(draft.start));
  const evStart = ev ? Date.parse(ev.startsAt) : Infinity;
  const setLength = (n: number | 'event') => {
    if (!Number.isFinite(startMs)) return;
    const end = n === 'event' ? evStart - 60 * 60_000 : startMs + n * DAY_MS;
    update({ end: toLocalInput(Math.min(end, evStart - 60_000)) });
  };
  const untilEvent = Number.isFinite(evStart) && Number.isFinite(startMs) ? Math.ceil((evStart - 60 * 60_000 - startMs) / DAY_MS) : 0;
  const presets = [3, 7, 14, 30].filter((n) => n >= lim.min && n <= lim.max && (!Number.isFinite(evStart) || startMs + n * DAY_MS < evStart));

  return (
    <>
      <Panel title="When should it run?" sub={ev ? `Your event starts ${formatCardDate(ev.startsAt, ev.timezone)}. Ads stop before then.` : undefined} id="wz-when">
        <div className="grid2">
          <Field label="Start" error={issues['schedule.start']}>
            {(p) => <Input {...p} type="datetime-local" value={draft.start} min={toLocalInput(Date.now())} onChange={(e) => update({ start: e.target.value })} />}
          </Field>
          <Field label="End" error={issues['schedule.end']} hint={days > 0 ? `${days} day${days === 1 ? '' : 's'} · this option runs ${lim.min}–${lim.max} days` : undefined}>
            {(p) => <Input {...p} type="datetime-local" value={draft.end} min={draft.start} max={ev ? toLocalInput(evStart - 60_000) : undefined} onChange={(e) => update({ end: e.target.value })} />}
          </Field>
        </div>
        {(presets.length > 0 || untilEvent >= lim.min) && (
          <div className="row" style={{ ...gap(8), flexWrap: 'wrap' }} role="group" aria-label="Quick lengths">
            <span className="text-xs muted">Quick pick:</span>
            {presets.map((n) => (
              <button key={n} type="button" className="chip chip--sm" aria-pressed={days === n} onClick={() => setLength(n)}>
                {n} days
              </button>
            ))}
            {untilEvent >= lim.min && untilEvent <= lim.max && (
              <button type="button" className="chip chip--sm" aria-pressed={days === untilEvent} onClick={() => setLength('event')}>
                Until the event
              </button>
            )}
          </div>
        )}
      </Panel>

      <Panel title="Who should see it?" sub="Start with people near your event. You can narrow it down with categories." id="wz-who">
        <div className="field">
          <span className="field__label" id="wz-where">
            Location
          </span>
          <div className="segmented" role="radiogroup" aria-labelledby="wz-where">
            {(
              [
                ['cities', 'Cities', 'pin'],
                ['radius', 'Radius around a point', 'globe'],
              ] as const
            ).map(([v, l, ic]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={draft.where === v}
                className="segmented__opt"
                onClick={() => {
                  if (v === 'radius' && !draft.radius.lat) {
                    const city = ev?.venue?.city ?? draft.cities[0];
                    const pt = pointFor(city);
                    update({ where: v, radius: { ...draft.radius, label: draft.radius.label || city || '', lat: pt ? String(pt[0]) : '', lng: pt ? String(pt[1]) : '' } });
                  } else update({ where: v });
                }}
              >
                <Icon name={ic} size={18} /> {l}
              </button>
            ))}
          </div>
        </div>
        {draft.where === 'cities' ? (
          <CityInput cities={draft.cities} onChange={(cities) => update({ cities })} error={issues['targeting.cities']} fallback={ev?.venue?.city} />
        ) : (
          <RadiusFields draft={draft} update={update} issues={issues} />
        )}

        <fieldset className="field wz-cats">
          <legend className="field__label">
            Interests <span className="muted" style={{ fontWeight: 500 }}>(optional)</span>
          </legend>
          <span className="field__hint">People browsing these categories on Starticks. Leave empty to use your event’s category.</span>
          <div className="row" style={{ ...gap(8), flexWrap: 'wrap' }}>
            {CATEGORIES.map((c) => {
              const on = draft.categories.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  className="chip chip--sm"
                  aria-pressed={on}
                  onClick={() => update({ categories: on ? draft.categories.filter((x) => x !== c.id) : [...draft.categories, c.id].slice(0, 10) })}
                >
                  <span aria-hidden="true">{c.icon}</span> {c.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <AudienceEstimate draft={draft} fallbackCity={ev?.venue?.city} fallbackCategory={ev?.category} />
      </Panel>
    </>
  );
}

function CityInput({ cities, onChange, error, fallback }: { cities: string[]; onChange: (c: string[]) => void; error?: string; fallback?: string }) {
  const [text, setText] = useState('');
  const add = () => {
    const t = text.trim().replace(/,$/, '').slice(0, 80);
    if (t && !cities.some((c) => c.toLowerCase() === t.toLowerCase()) && cities.length < 20) onChange([...cities, t]);
    setText('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add();
    } else if (e.key === 'Backspace' && !text && cities.length) onChange(cities.slice(0, -1));
  };
  return (
    <Field label="Cities" error={error} hint={cities.length ? 'Press Enter to add another city. Up to 20.' : `Press Enter to add a city.${fallback ? ` Leave empty to use ${fallback}.` : ''}`}>
      {(p) => (
        <div className="taginput">
          {cities.map((c) => (
            <span key={c} className="tag">
              {c}
              <button type="button" aria-label={`Remove ${c}`} onClick={() => onChange(cities.filter((x) => x !== c))}>
                <Icon name="x" size={12} />
              </button>
            </span>
          ))}
          <input {...p} value={text} placeholder={cities.length ? '' : 'e.g. Chicago'} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onBlur={add} />
        </div>
      )}
    </Field>
  );
}

function RadiusFields({ draft, update, issues }: Pick<StepProps, 'draft' | 'update' | 'issues'>) {
  const r = draft.radius;
  const set = (patch: Partial<Draft['radius']>) => update({ radius: { ...r, ...patch } });
  return (
    <div className="stack wz-sub" style={gap(16)}>
      <Field label="Area name" hint="Shown in your campaign summary, e.g. “Downtown Chicago”.">
        {(p) => (
          <Input
            {...p}
            value={r.label}
            maxLength={120}
            onChange={(e) => {
              const pt = pointFor(e.target.value);
              set(pt && !r.lat ? { label: e.target.value, lat: String(pt[0]), lng: String(pt[1]) } : { label: e.target.value });
            }}
          />
        )}
      </Field>
      <div className="grid2">
        <Field label="Latitude" error={issues['targeting.radius.lat']}>
          {(p) => <Input {...p} inputMode="decimal" value={r.lat} placeholder="41.8781" onChange={(e) => set({ lat: e.target.value.trim() })} />}
        </Field>
        <Field label="Longitude" error={issues['targeting.radius.lng']}>
          {(p) => <Input {...p} inputMode="decimal" value={r.lng} placeholder="-87.6298" onChange={(e) => set({ lng: e.target.value.trim() })} />}
        </Field>
      </div>
      <div className="stack" style={gap(8)}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <label htmlFor="wz-km" className="field__label">
            Radius
          </label>
          <strong className="tnum">{r.km} km</strong>
        </div>
        <input id="wz-km" type="range" className="range" min={5} max={200} step={5} value={r.km} aria-valuetext={`${r.km} kilometers`} onChange={(e) => set({ km: Number(e.target.value) })} />
        <div className="row text-xs muted" style={{ justifyContent: 'space-between' }}>
          <span>5 km</span>
          <span>200 km</span>
        </div>
      </div>
      <GroupError>{issues['targeting.radius']}</GroupError>
    </div>
  );
}

function AudienceEstimate({ draft, fallbackCity, fallbackCategory }: { draft: Draft; fallbackCity?: string; fallbackCategory?: string }) {
  const cities = draft.where === 'radius' ? [draft.radius.label].filter(Boolean) : draft.cities.length ? draft.cities : fallbackCity ? [fallbackCity] : [];
  const cats = draft.categories.length ? draft.categories : fallbackCategory ? [fallbackCategory] : [];
  const key = `${cities.join('|')}::${cats.join('|')}`;
  const [state, setState] = useState<{ key: string; data?: Awaited<ReturnType<typeof api.organizer.ads.audience>>; error?: boolean }>({ key: '' });
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      api.organizer.ads.audience(cities, cats).then(
        (data) => live && setState({ key, data }),
        () => live && setState({ key, error: true }),
      );
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const loading = state.key !== key;
  return (
    <div className={cx('audience', loading && 'is-loading')} aria-live="polite" aria-busy={loading}>
      <span className="audience__icon" aria-hidden="true">
        <Icon name="users" size={20} />
      </span>
      <div className="audience__text">
        <span className="kpi__label">Estimated reach on Starticks</span>
        {state.error && !loading ? (
          <span className="text-sm muted">We couldn’t estimate this audience right now.</span>
        ) : !state.data ? (
          <Skeleton h={24} w={200} />
        ) : (
          <>
            <strong className="audience__value tnum">
              {num(state.data.dailyImpressions.low)}–{num(state.data.dailyImpressions.high)} <span>daily impressions</span>
            </strong>
            <span className="text-xs muted">
              {state.data.basis} {state.data.matchingEvents > 0 && `Based on ${state.data.matchingEvents} similar event${state.data.matchingEvents === 1 ? '' : 's'}.`}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
