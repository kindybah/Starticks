import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ADMIN_PERMISSIONS, type AdminPermission, type AdminUser } from '@starticks/shared';
import { Alert, Avatar, Badge, Button, EmptyState, Icon, Select, Tabs, useAsync, useToast } from '@starticks/ui';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { SearchBox, TableSkeleton, useConfirm } from '../../components/bits';
import { ago, dateTime } from '../../lib';
import { JobBadge } from './AdsCampaigns';
import { AdsHead, CHANNEL_LABEL, JsonBlock, LoadError, PERMISSION_HINT, PERMISSION_LABEL, PermButton, statusLabel, usePerms } from './common';
import { t } from '../../i18n';

/* ------------------------------------------------------------------ jobs */

type JobStatus = 'all' | 'pending' | 'running' | 'failed' | 'done';

export function AdsJobs() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? 'all') as JobStatus;
  const campaign = params.get('campaign');
  const [type, setType] = useState('all');
  const { data, error, reload } = useAsync(() => Promise.all([api.admin.ads.jobs(), api.admin.ads.campaigns()]), []);
  const [jobs, campaigns] = data ?? [];
  const [busy, setBusy] = useState<string | null>(null);
  const names = useMemo(() => new Map((campaigns ?? []).map((c) => [c.id, c.name])), [campaigns]);
  const types = useMemo(() => [...new Set((jobs ?? []).map((j) => j.type))].sort(), [jobs]);
  const counts = useMemo(() => {
    const m: Record<string, number> = { all: 0, pending: 0, running: 0, failed: 0, done: 0 };
    for (const j of jobs ?? []) if (!campaign || j.campaignId === campaign) (m.all!++, (m[j.status] = (m[j.status] ?? 0) + 1));
    return m;
  }, [jobs, campaign]);
  const rows = (jobs ?? [])
    .filter((j) => status === 'all' || j.status === status)
    .filter((j) => type === 'all' || j.type === type)
    .filter((j) => !campaign || j.campaignId === campaign);
  const now = new Date().toISOString();

  const run = async (key: string, fn: () => Promise<{ ran: number; failed: number }>, label: string) => {
    setBusy(key);
    try {
      const r = await fn();
      toast(t('adsOps.jobsRan', { label, count: r.ran }) + (r.failed ? t('adsOps.jobsFailed', { failed: r.failed }) : ''), r.failed ? 'error' : 'success');
      reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <AdsHead
        title={t('common.jobs')}
        sub={t('adsOps.durableWorkerQueueMeta')}
        actions={
          <PermButton perm="ops" icon="spark" onClick={() => run('worker', () => api.admin.ads.runWorker(), t('adsOps.workerRun'))} loading={busy === 'worker'}>
            {t('adsOps.runWorkerNow')}
          </PermButton>
        }
      />
      {error && <LoadError what="jobs" error={error} reload={reload} />}
      {campaign && (
        <Alert tone="info">
          <span>
            {t('adsOps.showingJobs')}{' '}<strong>{names.get(campaign) ?? campaign}</strong>.{' '}
            <button className="linkbtn" onClick={() => setParams(status === 'all' ? {} : { status }, { replace: true })}>
              {t('adsOps.showAllJobs')}
            </button>
          </span>
        </Alert>
      )}
      <section className="card">
        <div className="toolbar">
          <Tabs
            label={t('adsOps.jobStatus')}
            value={status}
            onChange={(s) => {
              const next = new URLSearchParams(params);
              if (s === 'all') next.delete('status');
              else next.set('status', s);
              setParams(next, { replace: true });
            }}
            items={(['all', 'pending', 'running', 'failed', 'done'] as const).map((s) => ({ value: s, label: s === 'all' ? t('common.all') : statusLabel(s), count: counts[s] ?? 0 }))}
          />
          <label className="filters__item" style={{ margin: '8px 0' }}>
            <span className="sr-only">{t('adsOps.jobType')}</span>
            <Select className="input--sm" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="all">{t('adsOps.allTypes')}</option>
              {types.map((t) => (
                <option key={t} value={t}>
                  {statusLabel(t)}
                </option>
              ))}
            </Select>
          </label>
        </div>
        {!data && !error && <TableSkeleton />}
        {data && rows.length === 0 && <EmptyState icon="check" title={t('adsOps.noJobsHere')} body={status === 'failed' ? t('adsOps.noFailedJobsNice') : undefined} />}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>{t('adsOps.job')}</th>
                  <th>{t('common.campaign')}</th>
                  <th>{t('common.status')}</th>
                  <th className="num">{t('adsOps.attempts')}</th>
                  <th>{t('adsOps.lastError')}</th>
                  <th>{t('adsOps.nextRun')}</th>
                  <th aria-label={t('common.actions')} />
                </tr>
              </thead>
              <tbody>
                {rows.map((j) => (
                  <tr key={j.id} className={j.status === 'failed' ? 'row--flag' : ''}>
                    <td>
                      <strong>{statusLabel(j.type)}</strong>
                      {j.channel && <span className="muted text-xs"> · {CHANNEL_LABEL[j.channel]}</span>}
                      <div className="mono text-xs muted cell-clip" title={j.id}>
                        {j.id}
                      </div>
                    </td>
                    <td className="text-sm">
                      <Link to={`/ads/campaigns/${j.campaignId}`} className="rowlink">
                        {names.get(j.campaignId) ?? j.campaignId}
                      </Link>
                    </td>
                    <td>
                      <JobBadge status={j.status} />
                    </td>
                    <td className="num">{j.attempts}</td>
                    <td className="text-xs" style={{ maxWidth: 320 }}>
                      {j.lastError ? (
                        <>
                          <span className={j.lastError.transient ? 'ads-warn' : 'text-danger'}>
                            {j.lastError.code !== undefined && <code className="code">#{j.lastError.code}</code>} {j.lastError.message}
                          </span>
                          <div className="muted">
                            {j.lastError.transient ? t('adsOps.transientRetryingBackoff') : t('adsOps.permanent')} · {ago(j.lastError.at)}
                          </div>
                        </>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td className="text-xs nowrap">
                      {j.status === 'done' ? (
                        <span className="muted">{t('adsOps.doneAgo', { ago: ago(j.updatedAt) })}</span>
                      ) : j.status === 'failed' ? (
                        <span className="muted">{t('adsOps.stopped')}</span>
                      ) : (
                        <>
                          {dateTime(j.runAt)}
                          <div className="muted">{j.runAt <= now ? t('adsOps.due') : t('adsOps.scheduled')}</div>
                        </>
                      )}
                    </td>
                    <td className="actions-cell">
                      {j.status !== 'running' && j.status !== 'done' && (
                        <PermButton perm="ops" size="sm" variant="secondary" onClick={() => run(j.id, () => api.admin.ads.retryJob(j.id), 'Retry')} loading={busy === j.id} aria-label={t('adsOps.retryStatuslabelJob', { statusLabel: statusLabel(j.type) })}>
                          {t('adsOps.retry')}
                        </PermButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ audit */

type AuditRow = Awaited<ReturnType<typeof api.admin.ads.audit>>[number];

export function AdsAudit() {
  const { data, error, reload } = useAsync(() => api.admin.ads.audit(500), []);
  const [action, setAction] = useState('all');
  const [actor, setActor] = useState('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const actions = useMemo(() => [...new Set((data ?? []).map((a) => a.action))].sort(), [data]);
  const actors = useMemo(() => [...new Set((data ?? []).map((a) => a.actor))].sort(), [data]);
  const rows = (data ?? [])
    .filter((a) => action === 'all' || a.action === action)
    .filter((a) => actor === 'all' || a.actor === actor)
    .filter((a) => !q.trim() || `${a.target} ${a.reason ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <AdsHead title={t('adsOps.auditHistory')} sub={t('adsOps.everyAdsAdminAction')} />
      {error && <LoadError what={t('adsOps.auditHistory2')} error={error} reload={reload} />}
      <section className="card">
        <div className="toolbar">
          <div className="row toolbar__right filters">
            <label className="filters__item">
              <span className="sr-only">{t('adsOps.action')}</span>
              <Select className="input--sm" value={action} onChange={(e) => setAction(e.target.value)}>
                <option value="all">{t('adsOps.allActions')}</option>
                {actions.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </Select>
            </label>
            <label className="filters__item">
              <span className="sr-only">{t('adsOps.actor')}</span>
              <Select className="input--sm" value={actor} onChange={(e) => setActor(e.target.value)}>
                <option value="all">{t('adsOps.allAdmins')}</option>
                {actors.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          <SearchBox label={t('adsOps.searchTargetReason')} placeholder={t('adsOps.searchTargetReason')} value={q} onChange={setQ} />
        </div>
        {!data && !error && <TableSkeleton />}
        {data && rows.length === 0 && <EmptyState icon="file" title={data.length ? t('adsOps.nothingMatches') : t('adsOps.noAdminActions')} />}
        {data && rows.length > 0 && (
          <div className="table-scroll">
            <table className="table table--flush audit">
              <thead>
                <tr>
                  <th>{t('adsOps.when')}</th>
                  <th>{t('common.admin')}</th>
                  <th>{t('adsOps.action')}</th>
                  <th>{t('adsOps.target')}</th>
                  <th>{t('adsOps.reason')}</th>
                  <th aria-label={t('common.details')} />
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <Fragment key={a.id}>
                    <tr>
                      <td className="text-xs nowrap">{dateTime(a.at)}</td>
                      <td className="text-sm nowrap">
                        {a.actor}
                        {a.permission && <div className="muted text-xs">{a.permission}</div>}
                      </td>
                      <td>
                        <code className="code">{a.action}</code>
                      </td>
                      <td className="text-xs mono cell-clip">
                        <AuditTarget a={a} />
                      </td>
                      <td className="text-sm" style={{ maxWidth: 320 }}>
                        {a.reason ?? ((a.after as { reason?: string } | undefined)?.reason || <span className="muted">—</span>)}
                      </td>
                      <td className="actions-cell">
                        <button className="btn btn--ghost btn--sm" aria-expanded={open === a.id} aria-controls={`audit-${a.id}`} onClick={() => setOpen(open === a.id ? null : a.id)}>
                          {open === a.id ? t('adsOps.hide') : t('adsOps.beforeAfter')}
                        </button>
                      </td>
                    </tr>
                    {open === a.id && (
                      <tr className="audit__detail">
                        <td colSpan={6} id={`audit-${a.id}`}>
                          <ChangedKeys before={a.before} after={a.after} />
                          <div className="audit__cmp">
                            <JsonBlock label={t('adsOps.before')} value={a.before} />
                            <JsonBlock label={t('adsOps.after')} value={a.after} />
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function AuditTarget({ a }: { a: AuditRow }) {
  const id = a.target.split('/')[0]!;
  if (a.action.startsWith('campaign.') || a.action.startsWith('creative.') || a.action.startsWith('ledger.') || a.action.startsWith('payment.'))
    return (
      <Link to={`/ads/campaigns/${id}`} className="rowlink">
        {a.target}
      </Link>
    );
  return <>{a.target}</>;
}

function ChangedKeys({ before, after }: { before: unknown; after: unknown }) {
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return null;
  const b = before as Record<string, unknown>;
  const n = after as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(b), ...Object.keys(n)])].filter((k) => JSON.stringify(b[k]) !== JSON.stringify(n[k]));
  if (!keys.length) return null;
  return (
    <p className="text-xs" style={{ marginBottom: 8 }}>
      <strong>{t('adsOps.changed')}</strong> {keys.join(', ')}
    </p>
  );
}

/* ------------------------------------------------------------------ admin access */

export function AdsAccess() {
  const { user: me } = useAuth();
  const perms = usePerms();
  const toast = useToast();
  const { data, error, reload, setData } = useAsync(() => api.admin.users(), []);
  const admins = (data ?? []).filter((u) => u.role === 'admin');
  const confirm = useConfirm();

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <AdsHead title={t('common.adminAccess')} sub={t('adsOps.adsPermissionsTopAdmin')} />
      <div className="permkey">
        {ADMIN_PERMISSIONS.map((p) => (
          <div key={p} className="card permkey__item">
            <strong>{PERMISSION_LABEL[p]}</strong>
            <span className="muted text-xs">{PERMISSION_HINT[p]}</span>
          </div>
        ))}
      </div>
      {!perms.full && (
        <Alert tone="warning">
          <Icon name="lock" size={18} />
          <span>{t('adsOps.onlyAdminsEveryPermission')}</span>
        </Alert>
      )}
      {error && <LoadError what="admins" error={error} reload={reload} />}
      {!data && !error && <TableSkeleton rows={3} />}
      {data && (
        <section className="card">
          <div className="table-scroll">
            <table className="table table--flush">
              <thead>
                <tr>
                  <th>{t('common.admin')}</th>
                  {ADMIN_PERMISSIONS.map((p) => (
                    <th key={p}>{PERMISSION_LABEL[p]}</th>
                  ))}
                  <th aria-label={t('common.actions')} />
                </tr>
              </thead>
              <tbody>
                {admins.length === 0 && (
                  <tr>
                    <td colSpan={5}>
                      <EmptyState icon="users" title={t('adsOps.noAdmins')} />
                    </td>
                  </tr>
                )}
                {admins.map((u) => (
                  <PermRow
                    key={u.id}
                    u={u}
                    self={u.id === me!.id}
                    canEdit={perms.full}
                    onSave={(next) =>
                      confirm.ask({
                        title: t('adsOps.changeNameSPermissions', { name: u.name }),
                        body: (
                          <p>
                            {t('adsOps.nameHave', { name: u.name })}{' '}<strong>{next.length ? next.map((p) => PERMISSION_LABEL[p].toLowerCase()).join(', ') : t('adsOps.noAdsPermissions')}</strong>{t('adsOps.theyKeepAdminRole')}
                          </p>
                        ),
                        confirmLabel: t('adsOps.savePermissions'),
                        run: async () => {
                          await api.admin.ads.setPermissions(u.id, next);
                          setData((data ?? []).map((x) => (x.id === u.id ? { ...x, adminPermissions: next } : x)));
                          toast(t('adsOps.nameSPermissionsUpdated', { name: u.name }));
                        },
                      })
                    }
                  />
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted text-xs placetable__foot">
            {t('adsOps.makeSomeoneAdminUse')}{' '}<Link to="/users">{t('common.users')}</Link>{t('adsOps.cantChangeOwnPermissions')}
          </p>
        </section>
      )}
      {confirm.node}
    </div>
  );
}

function PermRow({ u, self, canEdit, onSave }: { u: AdminUser; self: boolean; canEdit: boolean; onSave: (p: AdminPermission[]) => void }) {
  const current = (u.adminPermissions ?? ADMIN_PERMISSIONS) as AdminPermission[];
  const [sel, setSel] = useState<AdminPermission[]>(current);
  useEffect(() => setSel(current), [u.adminPermissions]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = ADMIN_PERMISSIONS.some((p) => sel.includes(p) !== current.includes(p));
  const editable = canEdit && !self;
  return (
    <tr>
      <td>
        <div className="cell-user">
          <Avatar name={u.name} size={32} />
          <div>
            <div className="cell-user__name">
              {u.name} {self && <span className="muted text-xs">{t('common.you')}</span>}
            </div>
            <div className="muted text-xs">{u.email}</div>
          </div>
        </div>
      </td>
      {ADMIN_PERMISSIONS.map((p) => (
        <td key={p}>
          <label className="permcheck">
            <input type="checkbox" checked={sel.includes(p)} disabled={!editable} onChange={() => setSel((s) => (s.includes(p) ? s.filter((x) => x !== p) : ADMIN_PERMISSIONS.filter((x) => s.includes(x) || x === p)))} />
            <span className="sr-only">
              {t('adsOps.permissionLabelName', { PERMISSION_LABEL: PERMISSION_LABEL[p], name: u.name })}
            </span>
          </label>
        </td>
      ))}
      <td className="actions-cell">
        {editable ? (
          <span className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
            {dirty && (
              <Button size="sm" variant="ghost" onClick={() => setSel(current)}>
                {t('adsOps.undo')}
              </Button>
            )}
            <Button size="sm" variant="secondary" disabled={!dirty} onClick={() => onSave(sel)}>
              {t('adsOps.save')}
            </Button>
          </span>
        ) : self ? (
          <Badge>{t('adsOps.you')}</Badge>
        ) : (
          <span className="muted text-xs">
            <Icon name="lock" size={12} /> {' '}{t('adsOps.readOnly')}
          </span>
        )}
      </td>
    </tr>
  );
}
