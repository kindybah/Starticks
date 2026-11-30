import { useState } from 'react';
import { Button, EmptyState, Icon, Skeleton, useAsync, type IconName } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import type { AdActivity } from '@starticks/shared';
import { api } from '../../../api';
import { dateTime } from './format';
import { SectionCard } from './ui';
import { t } from '../../../i18n';

type Filter = 'all' | 'review' | 'edits' | 'sync' | 'budget' | 'finance' | 'payment';
const FILTERS: { id: Filter; label: string; kinds: AdActivity['kind'][] }[] = [
  { id: 'all', get label() { return t('common.all'); }, kinds: [] },
  { id: 'review', get label() { return t('common.reviews'); }, kinds: ['review', 'submitted'] },
  {
    id: 'edits',
    get label() { return t('activity.edits'); },
    kinds: ['created', 'edited', 'experiment', 'suggestion'],
  },
  {
    id: 'sync',
    get label() { return t('activity.providerSyncs'); },
    kinds: ['provider_sync', 'provider_error', 'status', 'override'],
  },
  { id: 'budget', get label() { return t('common.budget'); }, kinds: ['budget'] },
  { id: 'finance', get label() { return t('activity.finance'); }, kinds: ['finance'] },
  { id: 'payment', get label() { return t('activity.payments'); }, kinds: ['payment'] },
];

const KIND: Record<AdActivity['kind'], { icon: IconName; label: string }> = {
  created: { icon: 'plus', get label() { return t('activity.created'); } },
  edited: { icon: 'edit', get label() { return t('common.edit'); } },
  submitted: { icon: 'send', get label() { return t('activity.submitted'); } },
  review: { icon: 'shield', get label() { return t('activity.review'); } },
  payment: { icon: 'dollar', get label() { return t('activity.payment'); } },
  provider_sync: { icon: 'globe', get label() { return t('activity.metaSync'); } },
  provider_error: { icon: 'help', get label() { return t('activity.metaProblem'); } },
  status: { icon: 'clock', get label() { return t('common.status'); } },
  budget: { icon: 'chart', get label() { return t('common.budget'); } },
  finance: { icon: 'file', get label() { return t('activity.finance'); } },
  experiment: { icon: 'spark', get label() { return t('activity.test'); } },
  suggestion: { icon: 'star', get label() { return t('activity.suggestion'); } },
  override: { icon: 'lock', get label() { return t('activity.starticksTeam'); } },
};

const actor = (a: string) => (a === 'system' ? 'Starticks' : a === 'meta' ? 'Meta' : a === 'stripe' ? 'Stripe' : a);

export function ActivityTab({ view }: { view: CampaignView }) {
  const c = view.campaign;
  const { data, error, reload } = useAsync(() => api.organizer.ads.activity(c.id), [c.id, c.version]);
  const [filter, setFilter] = useState<Filter>('all');
  if (error) return <EmptyState icon="x" title={t('activity.couldntLoadActivity')} body={error.message} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />;
  const kinds = FILTERS.find((f) => f.id === filter)!.kinds;
  const items = (data ?? []).filter((a) => !kinds.length || kinds.includes(a.kind)).sort((a, b) => b.at.localeCompare(a.at));
  const count = (f: (typeof FILTERS)[number]) => (data ?? []).filter((a) => !f.kinds.length || f.kinds.includes(a.kind)).length;

  return (
    <div className="ws-tab">
      <SectionCard title={t('activity.activity')} id="act-title" sub={t('activity.reviewsEditsMetaSyncs')}>
        <div className="ws-filters" role="group" aria-label={t('activity.filterActivity')}>
          {FILTERS.map((f) => (
            <button key={f.id} className="chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}
              {data && <span className="ws-chipcount">{count(f)}</span>}
            </button>
          ))}
        </div>
        {!data ? (
          <Skeleton h={240} r={12} />
        ) : !items.length ? (
          <p className="muted text-sm">{t('activity.nothingHere')}</p>
        ) : (
          <ol className="ws-timeline">
            {items.map((a) => {
              const k = KIND[a.kind];
              const bad = a.kind === 'provider_error' || /rejected|failed/i.test(a.summary);
              return (
                <li key={a.id} className={`ws-timeline__item ${bad ? 'ws-timeline__item--bad' : ''}`}>
                  <span className="ws-timeline__dot" aria-hidden="true">
                    <Icon name={k.icon} size={14} />
                  </span>
                  <div className="ws-timeline__body">
                    <p className="ws-timeline__summary">{a.summary}</p>
                    <span className="text-xs muted">
                      <span className="ws-kind">{k.label}</span> · {actor(a.actor)} · <time dateTime={a.at}>{dateTime(a.at)}</time>
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </SectionCard>
    </div>
  );
}
