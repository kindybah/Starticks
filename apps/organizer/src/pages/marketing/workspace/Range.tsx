import { useId } from 'react';
import type { AdCampaign } from '@starticks/shared';
import { ymd } from './format';
import { t } from '../../../i18n';

export interface Range {
  from: string;
  to: string;
  compare: boolean;
}

/** Whole schedule up to today (or the end, when it has ended). */
export function defaultRange(c: AdCampaign): Range {
  const start = c.schedule.start.slice(0, 10);
  const today = ymd(new Date());
  const end = c.schedule.end.slice(0, 10);
  const to = today < end ? today : end;
  return { from: start, to: to < start ? start : to, compare: false };
}

/** Date range with presets and a compare toggle (previous period of the same length). */
export function RangeBar({ value, onChange, campaign }: { value: Range; onChange: (r: Range) => void; campaign: AdCampaign }) {
  const id = useId();
  const all = defaultRange(campaign);
  const last7 = {
    ...all,
    from: (() => {
      const d = new Date(`${all.to}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 6);
      const s = ymd(d);
      return s < all.from ? all.from : s;
    })(),
  };
  const isAll = value.from === all.from && value.to === all.to;
  const is7 = value.from === last7.from && value.to === last7.to && !isAll;
  return (
    <div className="ws-range" role="group" aria-label={t('range.dateRange')}>
      <div className="ws-range__presets">
        <button className="chip" aria-pressed={isAll} onClick={() => onChange({ ...value, from: all.from, to: all.to })}>
          {t('range.wholeCampaign')}
        </button>
        <button className="chip" aria-pressed={is7} onClick={() => onChange({ ...value, from: last7.from, to: last7.to })}>
          {t('common.last7Days')}
        </button>
      </div>
      <div className="ws-range__dates">
        <label htmlFor={`${id}-from`} className="sr-only">
          {t('common.from')}
        </label>
        <input id={`${id}-from`} className="input ws-range__date" type="date" value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} />
        <span className="muted" aria-hidden="true">
          –
        </span>
        <label htmlFor={`${id}-to`} className="sr-only">
          {t('range.to')}
        </label>
        <input id={`${id}-to`} className="input ws-range__date" type="date" value={value.to} min={value.from} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} />
      </div>
      <label className="check ws-range__compare">
        <input type="checkbox" checked={value.compare} onChange={(e) => onChange({ ...value, compare: e.target.checked })} />
        {t('range.comparePreviousPeriod')}
      </label>
    </div>
  );
}
