import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { AdminUser } from '@starticks/shared';
import { Avatar, Badge, Button, EmptyState, Icon, Tabs, useAsync, useToast } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { PageHead, SearchBox, TableSkeleton, VerificationBadge, useConfirm } from '../components/bits';
import { shortDate } from '../lib';
import { DeleteExplainer, ManageUser, deleteErrorMessage } from './ManageUser';
import { t } from '../i18n';

type Filter = 'all' | 'organizers' | 'admins' | 'suspended' | 'demo';

export function Users() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [filter, setFilter] = useState<Filter>('all');
  const { data, error, loading, reload, setData } = useAsync(() => api.admin.users(), []);
  const confirm = useConfirm();
  const [managing, setManaging] = useState<AdminUser | null>(null);

  useEffect(() => setQ(params.get('q') ?? ''), [params]);

  const counts = useMemo(() => {
    const d = data ?? [];
    return {
      all: d.length,
      organizers: d.filter((u) => u.organizerName).length,
      admins: d.filter((u) => u.role === 'admin').length,
      suspended: d.filter((u) => u.suspended).length,
      demo: d.filter((u) => u.isDemo).length,
    };
  }, [data]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data ?? [])
      .filter((u) => filter === 'all' || (filter === 'organizers' ? !!u.organizerName : filter === 'admins' ? u.role === 'admin' : filter === 'suspended' ? !!u.suspended : !!u.isDemo))
      .filter((u) => !term || [u.name, u.email, u.organizerName].join(' ').toLowerCase().includes(term));
  }, [data, q, filter]);

  const patch = async (u: AdminUser, body: Parameters<typeof api.admin.updateUser>[1], msg: string) => {
    const updated = await api.admin.updateUser(u.id, body);
    // Replace (not merge): the API omits false/removed fields such as `suspended` and `organizerName`.
    setData((data ?? []).map((x) => (x.id === u.id ? { ...updated, eventsCount: x.eventsCount } : x)));
    toast(msg);
  };

  const onSearch = (v: string) => {
    setQ(v);
    const next = new URLSearchParams(params);
    if (v) next.set('q', v);
    else next.delete('q');
    setParams(next, { replace: true });
  };

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead title={t('common.users')} sub={t('users.everyoneStarticksAccountAttendees')} />
      <div className="card">
        <div className="toolbar">
          <Tabs
            label={t('users.filterUsers')}
            value={filter}
            onChange={setFilter}
            items={[
              { value: 'all', label: t('common.all'), count: counts.all },
              { value: 'organizers', label: t('common.organizers'), count: counts.organizers },
              { value: 'admins', label: t('users.admins'), count: counts.admins },
              { value: 'suspended', label: t('users.suspended'), count: counts.suspended },
              { value: 'demo', label: t('common.demo'), count: counts.demo },
            ]}
          />
          <SearchBox label={t('users.searchUsers')} placeholder={t('users.searchNameEmailOrganizer')} value={q} onChange={onSearch} />
        </div>
        {loading && !data && <TableSkeleton />}
        {error && <EmptyState icon="x" title={t('users.couldntLoadUsers')} body={errorMessage(error)} action={<Button onClick={reload}>{t('common.tryAgain')}</Button>} />}
        {data && rows.length === 0 && <EmptyState icon="users" title={t('users.noUsersMatch')} body={t('users.tryDifferentSearchFilter')} />}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>{t('users.user')}</th>
                  <th>{t('users.role')}</th>
                  <th>{t('users.organizerProfile')}</th>
                  <th className="num">{t('common.events')}</th>
                  <th>{t('users.joined')}</th>
                  <th>{t('common.status')}</th>
                  <th aria-label={t('common.actions')} />
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id} className={u.suspended ? 'is-muted' : ''}>
                    <td>
                      <div className="cell-user">
                        <Avatar name={u.name} size={36} />
                        <div>
                          <div className="cell-user__name">
                            <button type="button" className="cell-user__open" onClick={() => setManaging(u)} title={t('users.manageAccount')} aria-label={t('users.manageName', { name: u.name })}>
                              {u.name}
                            </button>{' '}
                            {u.id === me!.id && <span className="muted text-xs">{t('common.you')}</span>}
                          </div>
                          <div className="muted text-sm">{u.email}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="row" style={{ gap: 6 }}>
                        {u.role === 'admin' ? <Badge tone="brand">{t('common.admin')}</Badge> : <Badge>{t('users.user')}</Badge>}
                        {u.isDemo && <Badge tone="warning">{t('common.demo')}</Badge>}
                      </span>
                    </td>
                    <td>
                      {u.organizerName ? (
                        <div className="cell-org">
                          <span>{u.organizerName}</span>
                          {u.organizerVerification && u.organizerVerification !== 'unverified' ? (
                            <Link to={`/verifications/${u.id}`} className="badgelink" aria-label={t('users.verificationOrganizername', { organizerName: u.organizerName })}>
                              <VerificationBadge status={u.organizerVerification} />
                            </Link>
                          ) : (
                            <VerificationBadge status="unverified" />
                          )}
                        </div>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td className="num">{u.eventsCount}</td>
                    <td className="nowrap">{shortDate(u.createdAt)}</td>
                    <td>
                      {u.suspended ? (
                        <Badge tone="danger" dot>
                          {t('users.suspended')}
                        </Badge>
                      ) : (
                        <Badge tone="success" dot>
                          {t('common.active')}
                        </Badge>
                      )}
                    </td>
                    <td className="actions-cell">
                      <RowMenu
                        items={[
                          { label: t('users.manageAccount'), icon: 'settings' as const, run: () => setManaging(u) },
                          u.role === 'admin'
                            ? {
                                label: t('users.removeAdminAccess'),
                                icon: 'shield' as const,
                                run: () =>
                                  confirm.ask({
                                    title: t('users.removeAdminAccess2'),
                                    body: (
                                      <p>
                                        <strong>{u.name}</strong> {' '}{t('users.noLongerAbleSign')}
                                      </p>
                                    ),
                                    confirmLabel: t('users.removeAccess'),
                                    danger: true,
                                    run: () => patch(u, { role: 'user' }, t('users.noLongerAdmin', { name: u.name })),
                                  }),
                              }
                            : {
                                label: t('users.makeAdmin'),
                                icon: 'shield' as const,
                                run: () =>
                                  confirm.ask({
                                    title: t('users.grantAdminAccess'),
                                    body: (
                                      <p>
                                        <strong>{u.name}</strong> {' '}{t('users.emailAbleManageEvery', { email: u.email })}
                                      </p>
                                    ),
                                    confirmLabel: t('users.makeAdmin'),
                                    run: () => patch(u, { role: 'admin' }, t('users.nowAdmin', { name: u.name })),
                                  }),
                              },
                          u.suspended
                            ? { label: t('users.unsuspend'), icon: 'check' as const, run: () => patch(u, { suspended: false }, t('users.canSignInAgain', { name: u.name })).catch((e) => toast(errorMessage(e), 'error')) }
                            : {
                                label: t('users.suspend'),
                                icon: 'x' as const,
                                danger: true,
                                run: () =>
                                  confirm.ask({
                                    title: t('users.suspendName', { name: u.name }),
                                    body: (
                                      <p>
                                        {t('users.theyllSignedOutEverywhere')}
                                      </p>
                                    ),
                                    confirmLabel: t('users.suspendAccount'),
                                    danger: true,
                                    run: () => patch(u, { suspended: true }, t('users.isSuspended', { name: u.name })),
                                  }),
                              },
                          ...(u.organizerName
                            ? [
                                {
                                  label: t('users.removeOrganizerProfile'),
                                  icon: 'trash' as const,
                                  danger: true,
                                  run: () =>
                                    confirm.ask({
                                      title: t('users.removeOrganizerProfile2'),
                                      body: (
                                        <p>
                                          <strong>{u.organizerName}</strong> {' '}{t('users.loseAccessOrganizerApp')}
                                        </p>
                                      ),
                                      confirmLabel: t('users.removeProfile'),
                                      danger: true,
                                      run: () => patch(u, { organizerName: null }, t('users.organizerProfileRemoved')),
                                    }),
                                },
                              ]
                            : []),
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <ManageUser
        user={managing}
        me={me!.id}
        onClose={() => setManaging(null)}
        onSaved={(updated) => {
          setData((data ?? []).map((x) => (x.id === updated.id ? updated : x)));
          setManaging(updated);
          toast(t('manage.savedToast', { name: updated.name }));
        }}
        onDelete={(u) => {
          setManaging(null);
          confirm.ask({
            title: t('manage.deleteTitle', { name: u.name }),
            body: <DeleteExplainer user={u} />,
            confirmLabel: t('manage.deleteAccount'),
            danger: true,
            typeToConfirm: u.email,
            run: async () => {
              try {
                await api.admin.deleteUser(u.id);
              } catch (e) {
                throw new Error(deleteErrorMessage(e, u));
              }
              setData((data ?? []).filter((x) => x.id !== u.id));
              toast(t('manage.deletedToast', { name: u.name }));
            },
          });
        }}
      />
      {confirm.node}
    </div>
  );
}

export interface MenuItem {
  label: string;
  icon: Parameters<typeof Icon>[0]['name'];
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
  run: () => void;
}

export function RowMenu({ items, label = t('users.actions') }: { items: MenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className="rowmenu" ref={ref}>
      <button className="btn btn--ghost btn--icon btn--sm" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" fill="currentColor" />
          <circle cx="12" cy="12" r="1.8" fill="currentColor" />
          <circle cx="19" cy="12" r="1.8" fill="currentColor" />
        </svg>
      </button>
      {open && (
        <div className="rowmenu__list" role="menu">
          {items.map((it) => (
            <button
              key={it.label}
              role="menuitem"
              className={`rowmenu__item ${it.danger ? 'is-danger' : ''}`}
              disabled={it.disabled}
              title={it.hint}
              onClick={() => {
                setOpen(false);
                it.run();
              }}
            >
              <Icon name={it.icon} size={16} />
              <span>
                {it.label}
                {it.disabled && it.hint && <small className="rowmenu__hint">{it.hint}</small>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
