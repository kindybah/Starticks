import { useState } from 'react';
import type { DemoSeedResult } from '@starticks/shared';
import { Alert, Badge, Button, Icon, Skeleton, useAsync, useToast } from '@starticks/ui';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { PageHead, useConfirm } from '../components/bits';

const ACCOUNTS = [
  { role: 'Admin', email: 'demo-admin@starticks.com', note: 'This console' },
  { role: 'Organizer', email: 'demo-organizer@starticks.com', note: 'Organizer app' },
  { role: 'Attendee', email: 'demo@starticks.com', note: 'Customer site & mobile app' },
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
    r.seeded ? `Created ${r.events} events, ${r.orders} orders and ${r.users} demo accounts.` : `Demo data already exists (${r.events} events, ${r.orders} orders). Nothing changed. Use Reset to rebuild it.`;

  async function seed(force: boolean) {
    setBusy(force ? 'reset' : 'seed');
    setError('');
    try {
      const r = await api.admin.seedDemo(force);
      setResult({ kind: 'seed', text: describe(r) });
      toast(r.seeded ? 'Demo data loaded' : 'Demo data already loaded');
      stats.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack" style={{ '--gap': '20px' } as React.CSSProperties}>
      <PageHead title="Demo data" sub="Sample accounts, events and orders for testing the customer site, organizer app and mobile app." />

      <div className="grid-2">
        <section className="card card--pad panel panel--wide stack" style={{ '--gap': '16px' } as React.CSSProperties}>
          <div className="row">
            <h3>Status</h3>
            <span className="spacer" />
            {stats.data ? present ? <Badge tone="warning" dot>Demo data is live</Badge> : <Badge tone="success" dot>No demo data</Badge> : <Skeleton h={24} w={120} r={12} />}
          </div>
          <div className="demo-stats">
            <div>
              <span className="kpi__label">Demo events</span>
              <span className="kpi__value">{stats.data ? stats.data.demo.events : '—'}</span>
            </div>
            <div>
              <span className="kpi__label">Demo accounts</span>
              <span className="kpi__value">{stats.data ? stats.data.demo.users : '—'}</span>
            </div>
          </div>
          <p className="muted">
            Everything created here is flagged as demo: events say so in their description, and each item shows a <Badge tone="warning">Demo</Badge> badge in this console.
            Demo events appear on the public site, so remove them before you launch.
          </p>
          {error && <Alert tone="error">{error}</Alert>}
          {result && (
            <Alert tone="info">
              <Icon name="check" size={18} /> {result.text}
            </Alert>
          )}
          <div className="row demo-actions">
            <Button icon="plus" onClick={() => seed(false)} loading={busy === 'seed'} disabled={!!busy}>
              Load demo data
            </Button>
            <Button
              variant="secondary"
              icon="spark"
              disabled={!!busy}
              loading={busy === 'reset'}
              onClick={() =>
                confirm.ask({
                  title: 'Reset demo data?',
                  body: <p>All demo events, orders and accounts are deleted and created again with fresh dates. Real data isn’t touched.</p>,
                  confirmLabel: 'Reset demo data',
                  run: () => seed(true),
                })
              }
            >
              Reset demo data
            </Button>
            <span className="spacer" />
            <Button
              variant="danger"
              icon="trash"
              disabled={!!busy || (stats.data ? !present && stats.data.demo.users === 0 : false)}
              onClick={() =>
                confirm.ask({
                  title: 'Remove all demo data?',
                  body: (
                    <div className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
                      <p>This permanently deletes every demo event (with its orders and tickets), demo ticket templates and the three demo accounts.</p>
                      {user?.isDemo && (
                        <div className="alert alert--warning">
                          You’re signed in as the demo admin, which would be deleted too, so the server will refuse. Make a real account an admin under <strong>Users</strong>, sign in with it, then remove demo data.
                        </div>
                      )}
                    </div>
                  ),
                  confirmLabel: 'Remove demo data',
                  danger: true,
                  typeToConfirm: 'REMOVE',
                  run: async () => {
                    const r = await api.admin.removeDemo();
                    setResult({ kind: 'remove', text: `Removed ${r.events} events, ${r.orders} orders and ${r.users} demo accounts.` });
                    toast('Demo data removed');
                    stats.reload();
                  },
                })
              }
            >
              Remove all demo data
            </Button>
          </div>
        </section>

        <section className="card card--pad panel stack" style={{ '--gap': '14px' } as React.CSSProperties}>
          <h3>Demo accounts</h3>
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
              The shared demo password is generated by AWS and stored in <strong>AWS Secrets Manager</strong> (the stack’s demo-credentials secret), never in code or this console.
            </span>
          </Alert>
        </section>
      </div>
      {confirm.node}
    </div>
  );
}
