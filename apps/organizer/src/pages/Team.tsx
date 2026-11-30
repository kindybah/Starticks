import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { ApiError } from '@starticks/client';
import { formatCardDate, type InvitableRole, type OrgPermission, type OrgRole, type PublicEvent, type TeamMember } from '@starticks/shared';
import { ORG_ROLES } from '../i18n/shared';
import { Alert, Badge, Button, EmptyState, Field, Icon, Input, Modal, PageSpinner, Skeleton, cx, useAsync, useToast } from '@starticks/ui';
import { api } from '../api';
import { roleMeta, useOrg } from '../org';
import { usePageHeader } from '../components/Shell';
import { ActionMenu, UserAvatar } from '../components/bits';
import { shortDate } from '../lib';
import { t } from '../i18n';

type Member = TeamMember & { expired: boolean };
const INVITABLE = ORG_ROLES.filter((r) => r.id !== 'owner') as unknown as { id: InvitableRole; label: string; description: string }[];

const PERM_LABELS: { id: OrgPermission; label: string }[] = [
  { id: 'events.read', get label() { return t('team.seeEventsSales'); } },
  { id: 'events.write', get label() { return t('team.createEditEvents'); } },
  { id: 'orders', get label() { return t('team.ordersAttendees'); } },
  { id: 'checkin', get label() { return t('team.checkPeople'); } },
  { id: 'print', get label() { return t('common.printTickets'); } },
  { id: 'marketing', get label() { return t('team.starticksAdsCampaigns'); } },
  { id: 'finance', get label() { return t('team.payoutsBilling'); } },
  { id: 'settings', get label() { return t('team.profileReviewsVerification'); } },
  { id: 'team', get label() { return t('team.manageTeam'); } },
];

/** Mirrors the API: owners manage everyone; admins manage everyone except admins. */
const canManage = (you: OrgRole, role: InvitableRole) => you === 'owner' || (you === 'admin' && role !== 'admin');

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export function TeamPage() {
  usePageHeader({ title: t('team.team'), hideCreate: true });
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
        {team.error?.message ?? t('team.couldntLoadTeam')} <button className="linkbtn" onClick={team.reload}>{t('common.tryAgain')}</button>
      </span></Alert>
    );

  const { owner, members, permissions, you } = team.data;
  const evs = events.data ?? [];
  const eventName = (id: string) => evs.find((e) => e.id === id)?.title ?? t('team.removedEvent');
  const active = members.filter((m) => m.status === 'active').length;
  const pending = members.length - active;

  async function resend(m: Member) {
    setBusy(m.id);
    try {
      await api.organizer.team.resend(m.id);
      toast(t('team.inviteSentAgainEmail', { email: m.email }));
      team.reload();
    } catch (e) {
      toast(errorText(e, t('team.couldntResendInvite')), 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack team" style={{ '--gap': '24px' } as React.CSSProperties}>
      <div className="team__intro">
        <div className="stack" style={{ '--gap': '4px' } as React.CSSProperties}>
          <h2 className="h3">{t('team.peopleOrgname', { orgName: current?.orgName })}</h2>
          <p className="muted text-sm">
            {t('team.activeMembers', { count: active + 1 })}{pending ? t('team.pendingPendingInviteValue', { count: pending }) : ''}{t('team.everyoneSignsTheirOwn')}
          </p>
        </div>
        <span className="spacer" />
        <Button icon="plus" onClick={() => setInviting(true)}>
          {t('team.inviteTeammate')}
        </Button>
      </div>

      <section className="card team__owner" aria-label={t('team.accountOwner')}>
        <UserAvatar name={owner.name} url={owner.avatarUrl} size={48} />
        <div className="stack" style={{ '--gap': '2px', minWidth: 0, flex: 1 } as React.CSSProperties}>
          <div className="row" style={{ '--gap': '8px', flexWrap: 'wrap' } as React.CSSProperties}>
            <strong className="truncate">{owner.name}</strong>
            {owner.id === you.userId && <span className="text-xs muted">{t('team.you')}</span>}
          </div>
          <span className="text-sm muted truncate">{owner.email}</span>
        </div>
        <div className="team__ownerrole">
          <span className="rolechip rolechip--owner">
            <Icon name="star" size={14} filled /> {t('team.owner')}
          </span>
          <span className="text-xs muted hide-sm">{roleMeta('owner').description}</span>
        </div>
      </section>

      {members.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="users"
            title={t('team.justSoFar')}
            body={t('team.inviteDoorStaffScan')}
            action={
              <Button icon="plus" onClick={() => setInviting(true)}>
                {t('team.inviteFirstTeammate')}
              </Button>
            }
          />
        </div>
      ) : (
        <div className="card table-wrap">
          <table className="table team__table">
            <caption className="sr-only">{t('team.teamMembers')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('team.member')}</th>
                <th scope="col">{t('team.role')}</th>
                <th scope="col">{t('common.status')}</th>
                <th scope="col">{t('common.events')}</th>
                <th scope="col">{t('team.invited')}</th>
                <th scope="col">
                  <span className="sr-only">{t('common.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const self = m.userId === you.userId;
                const manage = canManage(you.role, m.role) && !self;
                const why = self ? t('team.cantChangeOwnRole') : !canManage(you.role, m.role) ? t('team.onlyOwnerManageAdmins') : '';
                return (
                  <tr key={m.id}>
                    <td data-label={t('team.colMember')}>
                      <div className="team__who">
                        <UserAvatar name={m.name ?? m.email} size={36} />
                        <span className="stack" style={{ '--gap': '0px', minWidth: 0 } as React.CSSProperties}>
                          <strong className="truncate">
                            {m.name ?? m.email} {self && <span className="text-xs muted">{t('team.you')}</span>}
                          </strong>
                          <span className="text-xs muted truncate">{m.name ? m.email : t('team.hasntJoined')}</span>
                        </span>
                      </div>
                    </td>
                    <td data-label={t('team.colRole')}>
                      <RoleChip role={m.role} />
                    </td>
                    <td data-label={t('team.colStatus')}>
                      <MemberStatus m={m} />
                    </td>
                    <td data-label={t('team.colEvents')}>
                      {m.role !== 'box_office' ? (
                        <span className="muted text-sm">{t('common.all')}</span>
                      ) : m.eventIds.length === 0 ? (
                        <span className="text-sm">{t('team.allEvents')}</span>
                      ) : (
                        <span className="team__events text-sm" title={m.eventIds.map(eventName).join(', ')}>
                          {m.eventIds.length === 1 ? eventName(m.eventIds[0]!) : t('team.lengthEvents', { length: m.eventIds.length })}
                        </span>
                      )}
                    </td>
                    <td data-label={t('team.colInvited')}>
                      <span className="text-sm">{shortDate(m.invitedAt)}</span>
                      <div className="text-xs muted truncate">{t('team.invitedby', { invitedBy: m.invitedBy })}</div>
                    </td>
                    <td className="team__actions">
                      {manage ? (
                        <ActionMenu
                          label={t('team.actionsName', { name: m.name ?? m.email })}
                          items={[
                            { label: m.role === 'box_office' ? t('team.changeRoleEvents') : t('team.changeRole'), icon: 'edit', onClick: () => setEditing(m) },
                            ...(m.status === 'invited' ? [{ label: busy === m.id ? t('team.sending') : t('team.resendInvite'), icon: 'send' as const, onClick: () => void resend(m), disabled: busy === m.id }] : []),
                            { label: m.status === 'invited' ? t('team.cancelInvite') : t('team.removeTeam'), icon: 'trash', danger: true, onClick: () => setRemoving(m) },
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
  if (m.status === 'active') return <Badge tone="success" dot>{t('common.active')}</Badge>;
  if (m.expired)
    return (
      <span className="stack" style={{ '--gap': '2px' } as React.CSSProperties}>
        <Badge tone="danger" dot>{t('team.expired')}</Badge>
        <span className="text-xs muted">{t('team.resendTryAgain')}</span>
      </span>
    );
  return (
    <span className="stack" style={{ '--gap': '2px' } as React.CSSProperties}>
      <Badge tone="warning" dot>{t('team.invited')}</Badge>
      <span className="text-xs muted">{t('team.expiresShortdate', { shortDate: shortDate(m.expiresAt) })}</span>
    </span>
  );
}

/** What each role can do, straight from the API's permission table. */
function RoleMatrix({ permissions }: { permissions: Record<OrgRole, OrgPermission[]> }) {
  return (
    <section className="card section" aria-labelledby="roles-title">
      <div className="section__head">
        <h2 id="roles-title">{t('team.whatEachRoleDo')}</h2>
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
              <th scope="col">{t('team.permission')}</th>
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
                      <span className="sr-only">{yes ? t('team.yes') : t('team.no')}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs muted">{t('team.doorStaffLimitedSpecific')}</p>
    </section>
  );
}

/* ---------------------------------------------------------------- Role + event pickers */

function RolePicker({ value, onChange, youRole }: { value: InvitableRole; onChange: (r: InvitableRole) => void; youRole: OrgRole }) {
  return (
    <fieldset className="rolepick">
      <legend className="field__label">{t('team.role')}</legend>
      <div className="rolepick__grid">
        {INVITABLE.map((r) => {
          const locked = !canManage(youRole, r.id);
          return (
            <label key={r.id} className={cx('rolepick__card', value === r.id && 'is-on', locked && 'is-locked')}>
              <input type="radio" name="role" value={r.id} checked={value === r.id} disabled={locked} onChange={() => onChange(r.id)} />
              <span className="rolepick__body">
                <strong>{r.label}</strong>
                <span className="text-xs muted">{locked ? t('team.onlyOwnerAddAdmins') : r.description}</span>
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
      <legend className="field__label">{t('team.whichEventsTheyScan')}</legend>
      <div className="seg" role="radiogroup" aria-label={t('team.eventAccess')}>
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
          {t('team.allEvents')}
        </label>
        <label className={cx('seg__opt', specific && 'is-on')}>
          <input type="radio" name="scope" checked={specific} onChange={() => setSpecific(true)} />
          {t('team.specificEvents')}
        </label>
      </div>
      {specific &&
        (loading ? (
          <Skeleton h={120} />
        ) : sorted.length === 0 ? (
          <p className="text-sm muted">{t('team.dontHaveAnyEvents')}</p>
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
                      {e.status !== 'published' ? t('team.draft') : ''}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        ))}
      {specific && value.length === 0 && !loading && sorted.length > 0 && <span className="field__hint">{t('team.pickLeastOneEvent')}</span>}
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
      toast(t('team.inviteSentEmail', { email: m.email }));
      onDone();
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        // Validation issues are short field hints; conflicts carry a fuller sentence from the server.
        setIssues(err.issues.email && err.status !== 400 ? { ...err.issues, email: err.message } : err.issues);
        if (!err.issues.email) setError(err.message);
      } else setError(t('team.couldntSendInvite'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={t('team.inviteTeammate2')} width={640}>
      <form className="stack" style={{ '--gap': '20px' } as React.CSSProperties} onSubmit={submit} noValidate>
        <Field label={t('common.email')} hint={t('team.theyllGetEmailLink')} error={issues.email}>
          {(p) => <Input {...p} type="email" autoComplete="off" value={email} placeholder={t('team.nameExampleCom')} onChange={(e) => setEmail(e.target.value)} data-autofocus />}
        </Field>
        <RolePicker value={role} onChange={setRole} youRole={youRole} />
        {role === 'box_office' && <EventScope key={scopeKey} events={events} value={eventIds} onChange={setEventIds} loading={eventsLoading} />}
        {error && <Alert tone="error"><span>{error}</span></Alert>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" icon="send" loading={busy} disabled={!email.trim()}>
            {t('team.sendInvite')}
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
      toast(t('team.nameNowLabel', { name: member.name ?? member.email, label: roleMeta(role).label }));
      onDone();
      onClose();
    } catch (err) {
      setError(errorText(err, t('team.couldntSaveChange')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!member} onClose={onClose} title={member ? t('team.editName', { name: member.name ?? member.email }) : ''} width={640}>
      {member && (
        <form className="stack" style={{ '--gap': '20px' } as React.CSSProperties} onSubmit={save}>
          <RolePicker value={role} onChange={setRole} youRole={youRole} />
          {role === 'box_office' && <EventScope key={member.id} events={events} value={eventIds} onChange={setEventIds} />}
          {error && <Alert tone="error"><span>{error}</span></Alert>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={busy}>
              {t('team.saveChanges')}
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
      title={invite ? t('team.cancelInvite2') : t('team.removeName', { name: member?.name ?? member?.email ?? '' })}
      width={460}
      footer={
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="ghost" onClick={onClose}>
            {t('team.keep')}
          </Button>
          <Button
            variant="danger"
            loading={busy}
            onClick={async () => {
              if (!member) return;
              setBusy(true);
              try {
                await api.organizer.team.remove(member.id);
                toast(invite ? t('team.inviteCancelled') : t('team.nameWasRemoved', { name: member.name ?? member.email }));
                onDone();
                onClose();
              } catch (err) {
                setError(errorText(err, t('team.couldntRemoveThem')));
              } finally {
                setBusy(false);
              }
            }}
          >
            {invite ? t('team.cancelInvite') : t('common.remove')}
          </Button>
        </div>
      }
    >
      {member && (
        <div className="stack">
          <p>
            {invite
              ? t('team.linkEmailedEmailStop', { email: member.email })
              : t('team.nameLoseAccessAccount', { name: member.name ?? member.email })}
          </p>
          {error && <Alert tone="error"><span>{error}</span></Alert>}
        </div>
      )}
    </Modal>
  );
}
