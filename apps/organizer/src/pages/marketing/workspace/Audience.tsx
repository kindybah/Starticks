import { Alert, Icon, Skeleton, useAsync } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import { CATEGORIES, PLACEMENT_LABELS } from '@starticks/shared';
import { api } from '../../../api';
import { CHANNEL_LABEL, dateLong, num } from './format';
import { SectionCard } from './ui';

const catLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

export function AudienceTab({ view }: { view: CampaignView }) {
  const c = view.campaign;
  const t = c.targeting;
  const est = useAsync(() => api.organizer.ads.audience(t.cities, t.categories), [c.id, t.cities.join(','), t.categories.join(',')]);
  const meta = c.channels.filter((x) => x.enabled && x.channel !== 'starticks');
  const st = c.channels.find((x) => x.channel === 'starticks' && x.enabled);

  return (
    <div className="ws-grid2 ws-tab">
      <SectionCard title="Who sees your ad" id="aud-who">
        <dl className="ws-facts">
          <div>
            <dt>
              <Icon name="pin" size={16} /> Location
            </dt>
            <dd>
              {t.radius ? (
                <>
                  Within {t.radius.km} km of {t.radius.label || `${t.radius.lat.toFixed(3)}, ${t.radius.lng.toFixed(3)}`}
                </>
              ) : t.cities.length ? (
                <span className="ws-chips">
                  {t.cities.map((x) => (
                    <span key={x} className="ws-tagchip">
                      {x}
                    </span>
                  ))}
                </span>
              ) : (
                'Your event’s city'
              )}
              {t.radius && t.cities.length > 0 && <span className="muted text-sm"> · also {t.cities.join(', ')}</span>}
            </dd>
          </div>
          <div>
            <dt>
              <Icon name="calendar" size={16} /> Dates
            </dt>
            <dd>
              {dateLong(c.schedule.start)} – {dateLong(c.schedule.end)}
              <span className="muted text-sm"> · ends before your event starts</span>
            </dd>
          </div>
          <div>
            <dt>
              <Icon name="list" size={16} /> Categories
            </dt>
            <dd>
              {t.categories.length ? (
                <span className="ws-chips">
                  {t.categories.map((x) => (
                    <span key={x} className="ws-tagchip">
                      {catLabel(x)}
                    </span>
                  ))}
                </span>
              ) : (
                'Your event’s category'
              )}
            </dd>
          </div>
          <div>
            <dt>
              <Icon name="users" size={16} /> Age
            </dt>
            <dd>
              {t.ageMin}+ {meta.length ? <span className="muted text-sm">(Facebook and Instagram)</span> : null}
            </dd>
          </div>
          {st && (
            <div>
              <dt>
                <Icon name="search" size={16} /> Starticks placements
              </dt>
              <dd>{st.placements.map((p) => PLACEMENT_LABELS[p]).join(', ')}</dd>
            </div>
          )}
          {meta.length > 0 && (
            <div>
              <dt>
                <Icon name="globe" size={16} /> Social
              </dt>
              <dd>
                {meta.map((m) => CHANNEL_LABEL[m.channel]).join(' and ')} · {meta[0]!.positions.map((p) => ({ feed: 'Feed', story: 'Stories', reels: 'Reels' })[p]).join(', ')}
              </dd>
            </div>
          )}
        </dl>
        <p className="text-xs muted ws-foot">Targeting is fixed once a campaign is submitted. To reach different people, duplicate the campaign.</p>
      </SectionCard>

      <SectionCard title="Eligible audience" id="aud-est" sub="An estimate for Starticks placements, not a guarantee.">
        {est.error ? (
          <Alert tone="error">{est.error.message}</Alert>
        ) : !est.data ? (
          <Skeleton h={120} r={12} />
        ) : (
          <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
            <div className="ws-estimate">
              <span className="ws-estimate__badge">Estimate</span>
              <strong className="tnum">
                {num(est.data.dailyImpressions.low)}–{num(est.data.dailyImpressions.high)}
              </strong>
              <span className="muted text-sm">eligible impressions per day on Starticks</span>
            </div>
            <p className="text-sm">{est.data.basis}</p>
            <p className="text-sm muted">
              {est.data.matchingEvents} published event
              {est.data.matchingEvents === 1 ? '' : 's'} match these cities and categories. Facebook and Instagram size their own audience; Meta doesn’t share it in advance.
            </p>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
