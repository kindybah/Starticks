import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '@starticks/client';
import type { OrganizerCard } from '@starticks/shared';
import { Button, EmptyState, Skeleton, buttonClass, useAsync, useT, useToast } from '@starticks/ui';
import { api } from '../api';
import { FollowButton, OrganizerCardView } from '../components/Community';

/** Organizers the user follows. Unfollowing keeps the card (as "Follow") so a mis-tap is easy to undo. */
export function Following() {
  const res = useAsync(() => api.following(), []);
  const toast = useToast();
  const t = useT();
  const [state, setState] = useState<Record<string, { following: boolean; followers: number; busy?: boolean }>>({});

  useEffect(() => {
    document.title = `${t('nav.following')} · Starticks`;
  }, [t]);

  const toggle = async (o: OrganizerCard) => {
    const cur = state[o.id] ?? { following: true, followers: o.followers };
    const next = !cur.following;
    setState((s) => ({ ...s, [o.id]: { following: next, followers: cur.followers + (next ? 1 : -1), busy: true } }));
    try {
      const r = next ? await api.follow(o.id) : await api.unfollow(o.id);
      setState((s) => ({ ...s, [o.id]: r }));
      if (!next) toast(t('follow.unfollowed', { name: o.name }), 'info');
    } catch (err) {
      setState((s) => ({ ...s, [o.id]: cur }));
      toast(err instanceof ApiError ? err.message : t('common.updateFailed'), 'error');
    }
  };

  const list = res.data ?? [];
  return (
    <div className="container page">
      <h1 className="page__title">{t('nav.following')}</h1>
      <p className="muted" style={{ marginBottom: 24 }}>
        {t('following.body')}
      </p>
      {res.loading && !res.data ? (
        <div className="ogrid">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} h={112} r={16} />
          ))}
        </div>
      ) : res.error ? (
        <EmptyState icon="x" title={t('following.loadError')} body={res.error.message} action={<Button variant="secondary" onClick={res.reload}>{t('common.tryAgain')}</Button>} />
      ) : list.length === 0 ? (
        <EmptyState
          icon="users"
          title={t('following.emptyTitle')}
          body={t('following.emptyBody')}
          action={
            <Link to="/search" className={buttonClass('primary')}>
              {t('nav.findEvents')}
            </Link>
          }
        />
      ) : (
        <div className="ogrid">
          {list.map((o) => {
            const s = state[o.id] ?? { following: true, followers: o.followers };
            return (
              <OrganizerCardView
                key={o.id}
                org={{ ...o, followers: s.followers }}
                action={<FollowButton size="sm" following={s.following} busy={s.busy} name={o.name} onClick={() => void toggle(o)} />}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
