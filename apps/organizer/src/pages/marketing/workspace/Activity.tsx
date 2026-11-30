import { useState } from 'react';
import { Button, EmptyState, Icon, Skeleton, useAsync, type IconName } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import type { AdActivity } from '@starticks/shared';
import { api } from '../../../api';
import { dateTime } from './format';
import { SectionCard } from './ui';

type Filter = 'all' | 'review' | 'edits' | 'sync' | 'budget' | 'finance' | 'payment';
const FILTERS: { id: Filter; label: string; kinds: AdActivity['kind'][] }[] = [
  { id: 'all', label: 'All', kinds: [] },
  { id: 'review', label: 'Reviews', kinds: ['review', 'submitted'] },
  {
    id: 'edits',
    label: 'Edits',
    kinds: ['created', 'edited', 'experiment', 'suggestion'],
  },
  {
    id: 'sync',
    label: 'Provider syncs',
    kinds: ['provider_sync', 'provider_error', 'status', 'override'],
  },
  { id: 'budget', label: 'Budget', kinds: ['budget'] },
  { id: 'finance', label: 'Finance', kinds: ['finance'] },
  { id: 'payment', label: 'Payments', kinds: ['payment'] },
];

const KIND: Record<AdActivity['kind'], { icon: IconName; label: string }> = {
  created: { icon: 'plus', label: 'Created' },
  edited: { icon: 'edit', label: 'Edit' },
  submitted: { icon: 'send', label: 'Submitted' },
  review: { icon: 'shield', label: 'Review' },
  payment: { icon: 'dollar', label: 'Payment' },
  provider_sync: { icon: 'globe', label: 'Meta sync' },
  provider_error: { icon: 'help', label: 'Meta problem' },
  status: { icon: 'clock', label: 'Status' },
  budget: { icon: 'chart', label: 'Budget' },
  finance: { icon: 'file', label: 'Finance' },
  experiment: { icon: 'spark', label: 'Test' },
  suggestion: { icon: 'star', label: 'Suggestion' },
  override: { icon: 'lock', label: 'Starticks team' },
};

const actor = (a: string) => (a === 'system' ? 'Starticks' : a === 'meta' ? 'Meta' : a === 'stripe' ? 'Stripe' : a);

export function ActivityTab({ view }: { view: CampaignView }) {
  const c = view.campaign;
  const { data, error, reload } = useAsync(() => api.organizer.ads.activity(c.id), [c.id, c.version]);
  const [filter, setFilter] = useState<Filter>('all');
  if (error) return <EmptyState icon="x" title="Couldn’t load activity" body={error.message} action={<Button onClick={reload}>Try again</Button>} />;
  const kinds = FILTERS.find((f) => f.id === filter)!.kinds;
  const items = (data ?? []).filter((a) => !kinds.length || kinds.includes(a.kind)).sort((a, b) => b.at.localeCompare(a.at));
  const count = (f: (typeof FILTERS)[number]) => (data ?? []).filter((a) => !f.kinds.length || f.kinds.includes(a.kind)).length;

  return (
    <div className="ws-tab">
      <SectionCard title="Activity" id="act-title" sub="Reviews, edits, Meta syncs, budget changes and payments on this campaign.">
        <div className="ws-filters" role="group" aria-label="Filter activity">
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
          <p className="muted text-sm">Nothing here yet.</p>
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
