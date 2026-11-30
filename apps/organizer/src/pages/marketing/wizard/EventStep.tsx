import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatCardDate, type AdObjective } from '@starticks/shared';
import { AD_OBJECTIVES } from '../../../i18n/shared';
import { Field, Icon, Input, buttonClass, cx } from '@starticks/ui';
import { SearchBox, Thumb } from '../../../components/bits';
import { boostState } from '../../../marketing-shared';
import { GroupError, Panel, type StepProps } from './ui';
import { t } from '../../../i18n';

const OBJECTIVE_COPY: Record<AdObjective, { body: string; icon: 'ticket' | 'external' | 'users' }> = {
  ticket_sales: { get body() { return t('eventStep.showAdPeopleMost'); }, icon: 'ticket' },
  traffic: { get body() { return t('eventStep.getMorePeopleOpen'); }, icon: 'external' },
  awareness: { get body() { return t('eventStep.reachManyPeopleNearby'); }, icon: 'users' },
};

export function EventStep({ draft, update, issues, ctx, onPickEvent }: StepProps & { onPickEvent: (id: string) => void }) {
  const [q, setQ] = useState('');
  const options = useMemo(() => {
    const now = Date.now();
    return ctx.events
      .filter((e) => Date.parse(e.startsAt) > now || e.id === draft.eventId)
      .sort((a, b) => Number(boostState(b) === 'ok') - Number(boostState(a) === 'ok') || a.startsAt.localeCompare(b.startsAt));
  }, [ctx.events, draft.eventId]);
  const shown = options.filter((e) => !q || e.title.toLowerCase().includes(q.toLowerCase()) || e.id === draft.eventId);

  return (
    <>
      <Panel title={t('eventStep.whichEventPromoting')} sub={t('eventStep.adsLinkStraightEvent')} id="wz-event">
        {options.length > 6 && <SearchBox value={q} onChange={setQ} placeholder={t('eventStep.searchEvents')} />}
        {options.length === 0 ? (
          <div className="wz-empty">
            <p>
              <strong>{t('eventStep.dontHaveAnyUpcoming')}</strong>
            </p>
            <p className="muted text-sm">{t('eventStep.createPublishEventThen')}</p>
            <Link to="/events/new" className={buttonClass('primary', 'sm')}>
              <Icon name="plus" size={16} /> {t('common.createEvent')}
            </Link>
          </div>
        ) : (
          <fieldset className="wz-events">
            <legend className="sr-only">{t('common.event')}</legend>
            {shown.map((e) => {
              const s = boostState(e);
              const disabled = s !== 'ok' && e.id !== draft.eventId;
              return (
                <label key={e.id} className={cx('wz-event', draft.eventId === e.id && 'is-on', disabled && 'is-disabled')}>
                  <input type="radio" name="wz-event" value={e.id} checked={draft.eventId === e.id} disabled={disabled} onChange={() => onPickEvent(e.id)} />
                  <Thumb event={e} size={48} />
                  <span className="wz-event__text">
                    <strong className="truncate">{e.title}</strong>
                    <span className="text-xs muted">
                      {formatCardDate(e.startsAt, e.timezone)} · {e.format === 'online' ? t('common.online') : e.venue?.city}
                    </span>
                    {s === 'draft' && (
                      <span className="text-xs wz-event__why">
                        <Icon name="lock" size={12} /> {t('eventStep.publishEventBoost')}
                      </span>
                    )}
                    {s === 'sold_out' && <span className="text-xs wz-event__why">{t('eventStep.soldOutSoTheres')}</span>}
                  </span>
                  <span className="wz-event__check" aria-hidden="true">
                    <Icon name="check" size={14} />
                  </span>
                </label>
              );
            })}
          </fieldset>
        )}
        <GroupError>{issues.eventId}</GroupError>
      </Panel>

      <Panel title={t('eventStep.goalName')} id="wz-goal">
        <fieldset className="wz-objectives">
          <legend className="field__label">{t('eventStep.whatMattersMost')}</legend>
          {AD_OBJECTIVES.map((o) => (
            <label key={o.id} className={cx('wz-option', draft.objective === o.id && 'is-on')}>
              <input type="radio" name="wz-objective" value={o.id} checked={draft.objective === o.id} onChange={() => update({ objective: o.id })} />
              <span className="wz-option__icon" aria-hidden="true">
                <Icon name={OBJECTIVE_COPY[o.id].icon} size={18} />
              </span>
              <span>
                <strong>
                  {o.label}
                  {o.id === 'ticket_sales' && <span className="wz-tag">{t('eventStep.recommended')}</span>}
                </strong>
                <span className="muted text-sm">{OBJECTIVE_COPY[o.id].body}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <Field label={t('eventStep.campaignName')} error={issues.name} hint={t('eventStep.onlySeeHelpsFind')}>
          {(p) => <Input {...p} maxLength={80} value={draft.name} placeholder={t('eventStep.eGJazzWater')} onChange={(e) => update({ name: e.target.value })} />}
        </Field>
      </Panel>
    </>
  );
}
