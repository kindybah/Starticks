import { Alert, Icon, Skeleton, useAsync } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import { CATEGORIES, PLACEMENT_LABELS } from '../../../i18n/shared';
import { api } from '../../../api';
import { CHANNEL_LABEL, dateLong, num } from './format';
import { SectionCard } from './ui';
import { t as tr } from '../../../i18n';

const catLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

export function AudienceTab({ view }: { view: CampaignView }) {
  const c = view.campaign;
  const t = c.targeting;
  const est = useAsync(() => api.organizer.ads.audience(t.cities, t.categories), [c.id, t.cities.join(','), t.categories.join(',')]);
  const meta = c.channels.filter((x) => x.enabled && x.channel !== 'starticks');
  const st = c.channels.find((x) => x.channel === 'starticks' && x.enabled);

  return (
    <div className="ws-grid2 ws-tab">
      <SectionCard title={tr('audience.whoSeesAd')} id="aud-who">
        <dl className="ws-facts">
          <div>
            <dt>
              <Icon name="pin" size={16} /> {tr('audience.location')}
            </dt>
            <dd>
              {t.radius ? (
                <>
                  {tr('audience.withinKmKm', { km: t.radius.km })}{' '}{t.radius.label || `${t.radius.lat.toFixed(3)}, ${t.radius.lng.toFixed(3)}`}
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
                tr('audience.eventsCity')
              )}
              {t.radius && t.cities.length > 0 && <span className="muted text-sm"> {tr('audience.alsoJoin', { join: t.cities.join(', ') })}</span>}
            </dd>
          </div>
          <div>
            <dt>
              <Icon name="calendar" size={16} /> {tr('audience.dates')}
            </dt>
            <dd>
              {dateLong(c.schedule.start)} – {dateLong(c.schedule.end)}
              <span className="muted text-sm"> {tr('audience.endsBeforeEventStarts')}</span>
            </dd>
          </div>
          <div>
            <dt>
              <Icon name="list" size={16} /> {tr('audience.categories')}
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
                tr('audience.eventsCategory')
              )}
            </dd>
          </div>
          <div>
            <dt>
              <Icon name="users" size={16} /> {tr('audience.age')}
            </dt>
            <dd>
              {t.ageMin}+ {meta.length ? <span className="muted text-sm">{tr('audience.facebookInstagram')}</span> : null}
            </dd>
          </div>
          {st && (
            <div>
              <dt>
                <Icon name="search" size={16} /> {tr('common.starticksPlacements')}
              </dt>
              <dd>{st.placements.map((p) => PLACEMENT_LABELS[p]).join(', ')}</dd>
            </div>
          )}
          {meta.length > 0 && (
            <div>
              <dt>
                <Icon name="globe" size={16} /> {tr('audience.social')}
              </dt>
              <dd>
                {meta.map((m) => CHANNEL_LABEL[m.channel]).join(' and ')} · {meta[0]!.positions.map((p) => ({ feed: tr('common.feed'), story: tr('common.stories'), reels: tr('common.reels') })[p]).join(', ')}
              </dd>
            </div>
          )}
        </dl>
        <p className="text-xs muted ws-foot">{tr('audience.targetingFixedOnceCampaign')}</p>
      </SectionCard>

      <SectionCard title={tr('audience.eligibleAudience')} id="aud-est" sub={tr('audience.estimateStarticksPlacementsNot')}>
        {est.error ? (
          <Alert tone="error">{est.error.message}</Alert>
        ) : !est.data ? (
          <Skeleton h={120} r={12} />
        ) : (
          <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
            <div className="ws-estimate">
              <span className="ws-estimate__badge">{tr('audience.estimate')}</span>
              <strong className="tnum">
                {num(est.data.dailyImpressions.low)}–{num(est.data.dailyImpressions.high)}
              </strong>
              <span className="muted text-sm">{tr('audience.eligibleImpressionsPerDay')}</span>
            </div>
            <p className="text-sm">{est.data.basis}</p>
            <p className="text-sm muted">
              {tr('audience.matchingeventsPublishedEvent', { count: est.data.matchingEvents })} {tr('audience.matchTheseCitiesCategories')}
            </p>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
