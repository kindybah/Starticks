import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { AdminUser } from '@starticks/shared';
import { Avatar, Badge, Button, EmptyState, Icon, Tabs, useAsync, useToast } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { PageHead, SearchBox, TableSkeleton, VerificationBadge, useConfirm } from '../components/bits';
import { shortDate } from '../lib';

type Filter = 'all' | 'organizers' | 'admins' | 'suspended' | 'demo';

export function Users() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [filter, setFilter] = useState<Filter>('all');
  const { data, error, loading, reload, setData } = useAsync(() => api.admin.users(), []);
  const confirm = useConfirm();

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
      <PageHead title="Users" sub="Everyone with a Starticks account: attendees, organizers and admins." />
      <div className="card">
        <div className="toolbar">
          <Tabs
            label="Filter users"
            value={filter}
            onChange={setFilter}
            items={[
              { value: 'all', label: 'All', count: counts.all },
              { value: 'organizers', label: 'Organizers', count: counts.organizers },
              { value: 'admins', label: 'Admins', count: counts.admins },
              { value: 'suspended', label: 'Suspended', count: counts.suspended },
              { value: 'demo', label: 'Demo', count: counts.demo },
            ]}
          />
          <SearchBox label="Search users" placeholder="Search name, email or organizer" value={q} onChange={onSearch} />
        </div>
        {loading && !data && <TableSkeleton />}
        {error && <EmptyState icon="x" title="Couldn’t load users" body={errorMessage(error)} action={<Button onClick={reload}>Try again</Button>} />}
        {data && rows.length === 0 && <EmptyState icon="users" title="No users match" body="Try a different search or filter." />}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role</th>
                  <th>Organizer profile</th>
                  <th className="num">Events</th>
                  <th>Joined</th>
                  <th>Status</th>
                  <th aria-label="Actions" />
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
                            {u.name} {u.id === me!.id && <span className="muted text-xs">(you)</span>}
                          </div>
                          <div className="muted text-sm">{u.email}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="row" style={{ gap: 6 }}>
                        {u.role === 'admin' ? <Badge tone="brand">Admin</Badge> : <Badge>User</Badge>}
                        {u.isDemo && <Badge tone="warning">Demo</Badge>}
                      </span>
                    </td>
                    <td>
                      {u.organizerName ? (
                        <div className="cell-org">
                          <span>{u.organizerName}</span>
                          {u.organizerVerification && u.organizerVerification !== 'unverified' ? (
                            <Link to={`/verifications/${u.id}`} className="badgelink" aria-label={`Verification for ${u.organizerName}`}>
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
                          Suspended
                        </Badge>
                      ) : (
                        <Badge tone="success" dot>
                          Active
                        </Badge>
                      )}
                    </td>
                    <td className="actions-cell">
                      <RowMenu
                        items={[
                          u.role === 'admin'
                            ? {
                                label: 'Remove admin access',
                                icon: 'shield' as const,
                                run: () =>
                                  confirm.ask({
                                    title: 'Remove admin access?',
                                    body: (
                                      <p>
                                        <strong>{u.name}</strong> will no longer be able to sign in to this console.
                                      </p>
                                    ),
                                    confirmLabel: 'Remove access',
                                    danger: true,
                                    run: () => patch(u, { role: 'user' }, `${u.name} is no longer an admin`),
                                  }),
                              }
                            : {
                                label: 'Make admin',
                                icon: 'shield' as const,
                                run: () =>
                                  confirm.ask({
                                    title: 'Grant admin access?',
                                    body: (
                                      <p>
                                        <strong>{u.name}</strong> ({u.email}) will be able to manage every user, event and the site content.
                                      </p>
                                    ),
                                    confirmLabel: 'Make admin',
                                    run: () => patch(u, { role: 'admin' }, `${u.name} is now an admin`),
                                  }),
                              },
                          u.suspended
                            ? { label: 'Unsuspend', icon: 'check' as const, run: () => patch(u, { suspended: false }, `${u.name} can sign in again`).catch((e) => toast(errorMessage(e), 'error')) }
                            : {
                                label: 'Suspend',
                                icon: 'x' as const,
                                danger: true,
                                run: () =>
                                  confirm.ask({
                                    title: `Suspend ${u.name}?`,
                                    body: (
                                      <p>
                                        They’ll be signed out everywhere and can’t sign in until unsuspended. Their events and tickets stay as they are.
                                      </p>
                                    ),
                                    confirmLabel: 'Suspend account',
                                    danger: true,
                                    run: () => patch(u, { suspended: true }, `${u.name} is suspended`),
                                  }),
                              },
                          ...(u.organizerName
                            ? [
                                {
                                  label: 'Remove organizer profile',
                                  icon: 'trash' as const,
                                  danger: true,
                                  run: () =>
                                    confirm.ask({
                                      title: 'Remove organizer profile?',
                                      body: (
                                        <p>
                                          <strong>{u.organizerName}</strong> will lose access to the organizer app. Existing events are kept.
                                        </p>
                                      ),
                                      confirmLabel: 'Remove profile',
                                      danger: true,
                                      run: () => patch(u, { organizerName: null }, 'Organizer profile removed'),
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

export function RowMenu({ items, label = 'Actions' }: { items: MenuItem[]; label?: string }) {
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
