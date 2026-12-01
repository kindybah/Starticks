import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { DemoSeedResult } from '@starticks/shared';
import { Alert, Badge, Button, Icon, Skeleton, useAsync, useToast } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { PageHead, useConfirm } from '../components/bits';
import { t } from '../i18n';

const ACCOUNTS = [
  { role: 'Admin', email: 'demo-admin@starticks.com', get note() { return t('demo.console'); } },
  { role: 'Organizer', email: 'demo-organizer@starticks.com', get note() { return t('demo.organizerApp'); } },
  { role: 'Attendee', email: 'demo@starticks.com', get note() { return t('demo.customerSiteMobileApp'); } },
];

export function Demo() {
  const { user } = useAuth();
  const toast = useToast();
  const stats = useAsync(() => api.admin.stats(), []);
  const confirm = useConfirm();
  const [busy, setBusy] = useState<'seed' | 'reset' | null>(null);
  const [result, setResult] = useState<{ kind: 'seed' | 'remove'; text: string } | null>(null);
  const [error, setError] = useState('');

  const present = (stats.data?.demo.events ?? 0) > 0;

  const describe = (r: DemoSeedResult) =>
    r.seeded ? t('demo.createdEventsEventsOrders', { events: r.events, orders: r.orders, users: r.users }) : t('demo.demoDataAlreadyExists', { events: r.events, orders: r.orders });

  async function seed(force: boolean) {
    setBusy(force ? 'reset' : 'seed');
    setError('');
    try {
      const r = await api.admin.seedDemo(force);
      setResult({ kind: 'seed', text: describe(r) });
      toast(r.seeded ? t('demo.demoDataLoaded') : t('demo.demoDataAlreadyLoaded'));
      stats.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead title={t('demo.demoData')} sub={t('demo.sampleAccountsEventsOrders')} />

      <div className="grid-2">
        <section className="card card--pad panel panel--wide stack" style={{ '--gap': '16px' } as React.CSSProperties}>
          <div className="row">
            <h3>{t('common.status')}</h3>
            <span className="spacer" />
            {stats.data ? present ? <Badge tone="warning" dot>{t('demo.demoDataLive')}</Badge> : <Badge tone="success" dot>{t('demo.noDemoData')}</Badge> : <Skeleton h={24} w={120} r={12} />}
          </div>
          <div className="demo-stats">
            <div>
              <span className="kpi__label">{t('demo.demoEvents')}</span>
              <span className="kpi__value">{stats.data ? stats.data.demo.events : '—'}</span>
            </div>
            <div>
              <span className="kpi__label">{t('demo.demoAccounts')}</span>
              <span className="kpi__value">{stats.data ? stats.data.demo.users : '—'}</span>
            </div>
          </div>
          <p className="muted">
            {t('demo.everythingCreatedHereFlagged')}{' '}<Badge tone="warning">{t('common.demo')}</Badge> {' '}{t('demo.badgeConsoleDemoEvents')}
          </p>
          <p className="muted text-sm">
            {t('demo.purgeHint')}{' '}<Link to="/settings/purge">{t('shell.dataPurge')}</Link>
          </p>
          {error && <Alert tone="error">{error}</Alert>}
          {result && (
            <Alert tone="info">
              <Icon name="check" size={18} /> {result.text}
            </Alert>
          )}
          <div className="row demo-actions">
            <Button icon="plus" onClick={() => seed(false)} loading={busy === 'seed'} disabled={!!busy}>
              {t('demo.loadDemoData')}
            </Button>
            <Button
              variant="secondary"
              icon="spark"
              disabled={!!busy}
              loading={busy === 'reset'}
              onClick={() =>
                confirm.ask({
                  title: t('demo.resetDemoData'),
                  body: <p>{t('demo.allDemoEventsOrders')}</p>,
                  confirmLabel: t('demo.resetDemoData2'),
                  run: () => seed(true),
                })
              }
            >
              {t('demo.resetDemoData2')}
            </Button>
            <span className="spacer" />
            <Button
              variant="danger"
              icon="trash"
              disabled={!!busy || (stats.data ? !present && stats.data.demo.users === 0 : false)}
              onClick={() =>
                confirm.ask({
                  title: t('demo.removeAllDemoData'),
                  body: (
                    <div className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
                      <p>{t('demo.permanentlyDeletesEveryDemo')}</p>
                      {user?.isDemo && (
                        <div className="alert alert--warning">
                          {t('demo.youreSignedDemoAdmin')}{' '}<strong>{t('common.users')}</strong>{t('demo.signThenRemoveDemo')}
                        </div>
                      )}
                    </div>
                  ),
                  confirmLabel: t('demo.removeDemoData'),
                  danger: true,
                  typeToConfirm: 'REMOVE',
                  run: async () => {
                    const r = await api.admin.removeDemo();
                    setResult({ kind: 'remove', text: t('demo.removedEventsEventsOrders', { events: r.events, orders: r.orders, users: r.users }) });
                    toast(t('demo.demoDataRemoved'));
                    stats.reload();
                  },
                })
              }
            >
              {t('demo.removeAllDemoData2')}
            </Button>
          </div>
        </section>

        <section className="card card--pad panel stack" style={{ '--gap': '14px' } as React.CSSProperties}>
          <h3>{t('demo.demoAccounts')}</h3>
          <ul className="accounts">
            {ACCOUNTS.map((a) => (
              <li key={a.email}>
                <Badge tone={a.role === 'Admin' ? 'brand' : undefined}>{a.role}</Badge>
                <div>
                  <code className="code">{a.email}</code>
                  <div className="muted text-xs">{a.note}</div>
                </div>
              </li>
            ))}
          </ul>
          <Alert tone="info">
            <Icon name="shield" size={18} />
            <span>
              {t('demo.sharedDemoPasswordGenerated')}{' '}<strong>{t('demo.awsSecretsManager')}</strong> {' '}{t('demo.stacksDemoCredentialsSecret')}
            </span>
          </Alert>
        </section>
      </div>
      {confirm.node}
    </div>
  );
}
