import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { ApiError } from '@starticks/client';
import { ORG_ROLES, formatCardDate, type InvitableRole, type OrgPermission, type OrgRole, type PublicEvent, type TeamMember } from '@starticks/shared';
import { Alert, Badge, Button, EmptyState, Field, Icon, Input, Modal, PageSpinner, Skeleton, cx, useAsync, useToast } from '@starticks/ui';
import { api } from '../api';
import { roleMeta, useOrg } from '../org';
import { usePageHeader } from '../components/Shell';
import { ActionMenu, UserAvatar } from '../components/bits';
import { shortDate } from '../lib';

type Member = TeamMember & { expired: boolean };
const INVITABLE = ORG_ROLES.filter((r) => r.id !== 'owner') as unknown as { id: InvitableRole; label: string; description: string }[];

const PERM_LABELS: { id: OrgPermission; label: string }[] = [
  { id: 'events.read', label: 'See events and sales' },
  { id: 'events.write', label: 'Create and edit events' },
  { id: 'orders', label: 'Orders and attendees' },
  { id: 'checkin', label: 'Check people in' },
  { id: 'print', label: 'Print tickets' },
  { id: 'marketing', label: 'Starticks Ads campaigns' },
  { id: 'finance', label: 'Payouts and billing' },
  { id: 'settings', label: 'Profile, reviews, verification' },
  { id: 'team', label: 'Manage the team' },
];

/** Mirrors the API: owners manage everyone; admins manage everyone except admins. */
const canManage = (you: OrgRole, role: InvitableRole) => you === 'owner' || (you === 'admin' && role !== 'admin');

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export function TeamPage() {
  usePageHeader({ title: 'Team', hideCreate: true });
  const toast = useToast();
  const { current } = useOrg();
  const team = useAsync(() => api.organizer.team.list(), []);
  const events = useAsync(() => api.organizer.events().catch(() => [] as PublicEvent[]), []);
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  if (team.loading && !team.data) return <PageSpinner />;
  if (team.error || !team.data)
    return (
      <Alert tone="error"><span>
        {team.error?.message ?? 'Couldn’t load your team.'} <button className="linkbtn" onClick={team.reload}>Try again</button>
      </span></Alert>
    );

  const { owner, members, permissions, you } = team.data;
  const evs = events.data ?? [];
  const eventName = (id: string) => evs.find((e) => e.id === id)?.title ?? 'Removed event';
  const active = members.filter((m) => m.status === 'active').length;
  const pending = members.length - active;

  async function resend(m: Member) {
    setBusy(m.id);
    try {
      await api.organizer.team.resend(m.id);
      toast(`Invite sent again to ${m.email}`);
      team.reload();
    } catch (e) {
      toast(errorText(e, 'Couldn’t resend the invite'), 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack team" style={{ '--gap': '24px' } as React.CSSProperties}>
      <div className="team__intro">
        <div className="stack" style={{ '--gap': '4px' } as React.CSSProperties}>
          <h2 className="h3">People at {current?.orgName}</h2>
          <p className="muted text-sm">
            {active + 1} active{pending ? ` · ${pending} pending invite${pending === 1 ? '' : 's'}` : ''}. Everyone signs in with their own Starticks login.
          </p>
        </div>
        <span className="spacer" />
        <Button icon="plus" onClick={() => setInviting(true)}>
          Invite teammate
        </Button>
      </div>

      <section className="card team__owner" aria-label="Account owner">
        <UserAvatar name={owner.name} url={owner.avatarUrl} size={48} />
        <div className="stack" style={{ '--gap': '2px', minWidth: 0, flex: 1 } as React.CSSProperties}>
          <div className="row" style={{ '--gap': '8px', flexWrap: 'wrap' } as React.CSSProperties}>
            <strong className="truncate">{owner.name}</strong>
            {owner.id === you.userId && <span className="text-xs muted">(you)</span>}
          </div>
          <span className="text-sm muted truncate">{owner.email}</span>
        </div>
        <div className="team__ownerrole">
          <span className="rolechip rolechip--owner">
            <Icon name="star" size={14} filled /> Owner
          </span>
          <span className="text-xs muted hide-sm">{roleMeta('owner').description}</span>
        </div>
      </section>

      {members.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="users"
            title="It’s just you so far"
            body="Invite door staff to scan tickets, an event manager to build events, or finance to handle payouts. Each person gets only what their role needs."
            action={
              <Button icon="plus" onClick={() => setInviting(true)}>
                Invite your first teammate
              </Button>
            }
          />
        </div>
      ) : (
        <div className="card table-wrap">
          <table className="table team__table">
            <caption className="sr-only">Team members</caption>
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col">Events</th>
                <th scope="col">Invited</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const self = m.userId === you.userId;
                const manage = canManage(you.role, m.role) && !self;
                const why = self ? 'You can’t change your own role' : !canManage(you.role, m.role) ? 'Only the owner can manage admins' : '';
                return (
                  <tr key={m.id}>
                    <td data-label="Member">
                      <div className="team__who">
                        <UserAvatar name={m.name ?? m.email} size={36} />
                        <span className="stack" style={{ '--gap': '0px', minWidth: 0 } as React.CSSProperties}>
                          <strong className="truncate">
                            {m.name ?? m.email} {self && <span className="text-xs muted">(you)</span>}
                          </strong>
                          <span className="text-xs muted truncate">{m.name ? m.email : 'Hasn’t joined yet'}</span>
                        </span>
                      </div>
                    </td>
                    <td data-label="Role">
                      <RoleChip role={m.role} />
                    </td>
                    <td data-label="Status">
                      <MemberStatus m={m} />
                    </td>
                    <td data-label="Events">
                      {m.role !== 'box_office' ? (
                        <span className="muted text-sm">All</span>
                      ) : m.eventIds.length === 0 ? (
                        <span className="text-sm">All events</span>
                      ) : (
                        <span className="team__events text-sm" title={m.eventIds.map(eventName).join(', ')}>
                          {m.eventIds.length === 1 ? eventName(m.eventIds[0]!) : `${m.eventIds.length} events`}
                        </span>
                      )}
                    </td>
                    <td data-label="Invited">
                      <span className="text-sm">{shortDate(m.invitedAt)}</span>
                      <div className="text-xs muted truncate">by {m.invitedBy}</div>
                    </td>
                    <td className="team__actions">
                      {manage ? (
                        <ActionMenu
                          label={`Actions for ${m.name ?? m.email}`}
                          items={[
                            { label: m.role === 'box_office' ? 'Change role or events' : 'Change role', icon: 'edit', onClick: () => setEditing(m) },
                            ...(m.status === 'invited' ? [{ label: busy === m.id ? 'Sending…' : 'Resend invite', icon: 'send' as const, onClick: () => void resend(m), disabled: busy === m.id }] : []),
                            { label: m.status === 'invited' ? 'Cancel invite' : 'Remove from team', icon: 'trash', danger: true, onClick: () => setRemoving(m) },
                          ]}
                        />
                      ) : (
                        <span className="team__locked" title={why}>
                          <Icon name="lock" size={16} />
                          <span className="sr-only">{why}</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <RoleMatrix permissions={permissions} />

      <InviteDialog open={inviting} onClose={() => setInviting(false)} youRole={you.role} events={evs} eventsLoading={events.loading} onDone={team.reload} />
      <EditDialog member={editing} onClose={() => setEditing(null)} youRole={you.role} events={evs} onDone={team.reload} />
      <RemoveDialog member={removing} onClose={() => setRemoving(null)} onDone={team.reload} />
    </div>
  );
}

function RoleChip({ role }: { role: OrgRole }) {
  const meta = roleMeta(role);
  const id = useId();
  return (
    <span className="tipwrap">
      <span className={cx('rolechip', `rolechip--${role}`)} tabIndex={0} aria-describedby={id}>
        {meta.label}
        <Icon name="help" size={13} />
      </span>
      <span role="tooltip" id={id} className="tip">
        {meta.description}
      </span>
    </span>
  );
}

function MemberStatus({ m }: { m: Member }) {
  if (m.status === 'active') return <Badge tone="success" dot>Active</Badge>;
  if (m.expired)
    return (
      <span className="stack" style={{ '--gap': '2px' } as React.CSSProperties}>
        <Badge tone="danger" dot>Expired</Badge>
        <span className="text-xs muted">Resend to try again</span>
      </span>
    );
  return (
    <span className="stack" style={{ '--gap': '2px' } as React.CSSProperties}>
      <Badge tone="warning" dot>Invited</Badge>
      <span className="text-xs muted">Expires {shortDate(m.expiresAt)}</span>
    </span>
  );
}

/** What each role can do, straight from the API's permission table. */
function RoleMatrix({ permissions }: { permissions: Record<OrgRole, OrgPermission[]> }) {
  return (
    <section className="card section" aria-labelledby="roles-title">
      <div className="section__head">
        <h2 id="roles-title">What each role can do</h2>
      </div>
      <div className="rolecards-sm">
        {ORG_ROLES.map((r) => (
          <div key={r.id} className="rolecard-sm">
            <strong>{r.label}</strong>
            <span className="text-sm muted">{r.description}</span>
          </div>
        ))}
      </div>
      <div className="table-wrap">
        <table className="table matrix">
          <thead>
            <tr>
              <th scope="col">Permission</th>
              {ORG_ROLES.map((r) => (
                <th key={r.id} scope="col">
                  {r.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PERM_LABELS.map((p) => (
              <tr key={p.id}>
                <th scope="row">{p.label}</th>
                {ORG_ROLES.map((r) => {
                  const yes = permissions[r.id]?.includes(p.id);
                  return (
                    <td key={r.id} className={cx('matrix__cell', yes && 'matrix__cell--yes')}>
                      {yes ? <Icon name="check" size={16} /> : <span aria-hidden="true">–</span>}
                      <span className="sr-only">{yes ? 'Yes' : 'No'}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs muted">Door staff can be limited to specific events: they’ll only see and scan those.</p>
    </section>
  );
}

/* ---------------------------------------------------------------- Role + event pickers */

function RolePicker({ value, onChange, youRole }: { value: InvitableRole; onChange: (r: InvitableRole) => void; youRole: OrgRole }) {
  return (
    <fieldset className="rolepick">
      <legend className="field__label">Role</legend>
      <div className="rolepick__grid">
        {INVITABLE.map((r) => {
          const locked = !canManage(youRole, r.id);
          return (
            <label key={r.id} className={cx('rolepick__card', value === r.id && 'is-on', locked && 'is-locked')}>
              <input type="radio" name="role" value={r.id} checked={value === r.id} disabled={locked} onChange={() => onChange(r.id)} />
              <span className="rolepick__body">
                <strong>{r.label}</strong>
                <span className="text-xs muted">{locked ? 'Only the owner can add admins.' : r.description}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function EventScope({ events, value, onChange, loading }: { events: PublicEvent[]; value: string[]; onChange: (ids: string[]) => void; loading?: boolean }) {
  const [specific, setSpecific] = useState(value.length > 0);
  const sorted = useMemo(() => [...events].sort((a, b) => b.startsAt.localeCompare(a.startsAt)), [events]);
  return (
    <fieldset className="scopepick">
      <legend className="field__label">Which events can they scan?</legend>
      <div className="seg" role="radiogroup" aria-label="Event access">
        <label className={cx('seg__opt', !specific && 'is-on')}>
          <input
            type="radio"
            name="scope"
            checked={!specific}
            onChange={() => {
              setSpecific(false);
              onChange([]);
            }}
          />
          All events
        </label>
        <label className={cx('seg__opt', specific && 'is-on')}>
          <input type="radio" name="scope" checked={specific} onChange={() => setSpecific(true)} />
          Specific events
        </label>
      </div>
      {specific &&
        (loading ? (
          <Skeleton h={120} />
        ) : sorted.length === 0 ? (
          <p className="text-sm muted">You don’t have any events yet.</p>
        ) : (
          <ul className="scopepick__list">
            {sorted.map((e) => (
              <li key={e.id}>
                <label className="scopepick__item">
                  <input type="checkbox" checked={value.includes(e.id)} onChange={(ev) => onChange(ev.target.checked ? [...value, e.id] : value.filter((x) => x !== e.id))} />
                  <span className="stack" style={{ '--gap': '0px', minWidth: 0 } as React.CSSProperties}>
                    <span className="truncate">{e.title}</span>
                    <span className="text-xs muted">
                      {formatCardDate(e.startsAt, e.timezone)}
                      {e.status !== 'published' ? ' · Draft' : ''}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        ))}
      {specific && value.length === 0 && !loading && sorted.length > 0 && <span className="field__hint">Pick at least one event, or choose All events.</span>}
    </fieldset>
  );
}

/* ---------------------------------------------------------------- Dialogs */

function InviteDialog({ open, onClose, youRole, events, eventsLoading, onDone }: { open: boolean; onClose: () => void; youRole: OrgRole; events: PublicEvent[]; eventsLoading: boolean; onDone: () => void }) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InvitableRole>('box_office');
  const [eventIds, setEventIds] = useState<string[]>([]);
  const [scopeKey, setScopeKey] = useState(0);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEmail('');
    setRole('box_office');
    setEventIds([]);
    setScopeKey((k) => k + 1);
    setIssues({});
    setError('');
  }, [open]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setIssues({});
    setError('');
    try {
      const m = await api.organizer.team.invite({ email, role, eventIds: role === 'box_office' ? eventIds : [] });
      toast(`Invite sent to ${m.email}`);
      onDone();
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        // Validation issues are short field hints; conflicts carry a fuller sentence from the server.
        setIssues(err.issues.email && err.status !== 400 ? { ...err.issues, email: err.message } : err.issues);
        if (!err.issues.email) setError(err.message);
      } else setError('Couldn’t send the invite');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Invite a teammate" width={640}>
      <form className="stack" style={{ '--gap': '20px' } as React.CSSProperties} onSubmit={submit} noValidate>
        <Field label="Email" hint="They’ll get an email with a link to join. Only this address can accept." error={issues.email}>
          {(p) => <Input {...p} type="email" autoComplete="off" value={email} placeholder="name@example.com" onChange={(e) => setEmail(e.target.value)} data-autofocus />}
        </Field>
        <RolePicker value={role} onChange={setRole} youRole={youRole} />
        {role === 'box_office' && <EventScope key={scopeKey} events={events} value={eventIds} onChange={setEventIds} loading={eventsLoading} />}
        {error && <Alert tone="error"><span>{error}</span></Alert>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" icon="send" loading={busy} disabled={!email.trim()}>
            Send invite
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function EditDialog({ member, onClose, youRole, events, onDone }: { member: Member | null; onClose: () => void; youRole: OrgRole; events: PublicEvent[]; onDone: () => void }) {
  const toast = useToast();
  const [role, setRole] = useState<InvitableRole>('box_office');
  const [eventIds, setEventIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!member) return;
    setRole(member.role);
    setEventIds(member.eventIds);
    setError('');
  }, [member]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!member) return;
    setBusy(true);
    setError('');
    try {
      await api.organizer.team.update(member.id, role === 'box_office' ? { role, eventIds } : { role });
      toast(`${member.name ?? member.email} is now ${roleMeta(role).label}`);
      onDone();
      onClose();
    } catch (err) {
      setError(errorText(err, 'Couldn’t save the change'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!member} onClose={onClose} title={member ? `Edit ${member.name ?? member.email}` : ''} width={640}>
      {member && (
        <form className="stack" style={{ '--gap': '20px' } as React.CSSProperties} onSubmit={save}>
          <RolePicker value={role} onChange={setRole} youRole={youRole} />
          {role === 'box_office' && <EventScope key={member.id} events={events} value={eventIds} onChange={setEventIds} />}
          {error && <Alert tone="error"><span>{error}</span></Alert>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save changes
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function RemoveDialog({ member, onClose, onDone }: { member: Member | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setError(''), [member]);
  const invite = member?.status === 'invited';
  return (
    <Modal
      open={!!member}
      onClose={onClose}
      title={invite ? 'Cancel this invite?' : `Remove ${member?.name ?? member?.email ?? ''}?`}
      width={460}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="ghost" onClick={onClose}>
            Keep
          </Button>
          <Button
            variant="danger"
            loading={busy}
            onClick={async () => {
              if (!member) return;
              setBusy(true);
              try {
                await api.organizer.team.remove(member.id);
                toast(invite ? 'Invite cancelled' : `${member.name ?? member.email} was removed`);
                onDone();
                onClose();
              } catch (err) {
                setError(errorText(err, 'Couldn’t remove them'));
              } finally {
                setBusy(false);
              }
            }}
          >
            {invite ? 'Cancel invite' : 'Remove'}
          </Button>
        </div>
      }
    >
      {member && (
        <div className="stack">
          <p>
            {invite
              ? `The link we emailed to ${member.email} will stop working.`
              : `${member.name ?? member.email} will lose access to this account straight away, including any scanner they have open.`}
          </p>
          {error && <Alert tone="error"><span>{error}</span></Alert>}
        </div>
      )}
    </Modal>
  );
}
