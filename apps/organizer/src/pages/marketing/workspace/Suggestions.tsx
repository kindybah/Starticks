import { useEffect, useState } from 'react';
import { Alert, Button, Icon, Skeleton, useAsync, useToast } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import type { AdSuggestion } from '@starticks/shared';
import { api } from '../../../api';
import { CHANNEL_LABEL, errMsg, hasFeature, money } from './format';
import { SectionCard } from './ui';
import { t } from '../../../i18n';

const TYPE_LABEL: Record<AdSuggestion['type'], string> = {
  get creative_refresh() { return t('common.creative'); },
  get schedule() { return t('common.schedule'); },
  get budget_shift() { return t('common.budget'); },
};

export function Suggestions({ view, onChange }: { view: CampaignView; onChange: () => void }) {
  const c = view.campaign;
  const toast = useToast();
  const { data, error, reload } = useAsync(() => api.organizer.ads.suggestions(c.id), [c.id, c.version]);
  const [consent, setConsent] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState('');
  const [rule, setRule] = useState<number>(c.autoRule ? c.autoRule.allowMetaReallocationBps / 100 : 0);
  const [ruleOn, setRuleOn] = useState(!!c.autoRule);
  useEffect(() => {
    setRuleOn(!!c.autoRule);
    setRule(c.autoRule ? c.autoRule.allowMetaReallocationBps / 100 : 20);
  }, [c.autoRule]);
  const meta2 = c.channels.filter((x) => x.enabled && x.channel !== 'starticks').length === 2;

  const apply = async (s: AdSuggestion) => {
    setBusy(s.id);
    try {
      await api.organizer.ads.applySuggestion(c.id, s.id, s.change && s.requiresApproval ? consent[s.id] === true : undefined);
      toast(s.change ? t('suggestions.budgetMoved') : t('suggestions.markedDone'));
      reload();
      onChange();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };
  const dismiss = async (s: AdSuggestion) => {
    setBusy(s.id);
    try {
      await api.organizer.ads.dismissSuggestion(c.id, s.id);
      reload();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };
  const saveRule = async () => {
    setBusy('rule');
    try {
      await api.organizer.ads.setAutoRule(c.id, ruleOn ? { allowMetaReallocationBps: Math.round(rule * 100) } : null);
      toast(ruleOn ? t('suggestions.savedUpRuleMove', { rule }) : t('suggestions.automaticReallocationTurnedOff'));
      onChange();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <SectionCard title={t('suggestions.suggestions')} id="ov-sugg" sub={t('suggestions.basedCampaignsOwnResults')}>
      {error ? (
        <Alert tone="error">{error.message}</Alert>
      ) : !data ? (
        <Skeleton h={80} r={12} />
      ) : !data.enabled ? (
        <div className="ws-locked">
          <Icon name="lock" size={18} />
          <p className="text-sm">{data.reason}</p>
        </div>
      ) : !data.items.length ? (
        <p className="muted text-sm">{t('suggestions.noSuggestionsRightNow')}</p>
      ) : (
        <ul className="ws-sugg">
          {data.items.map((s) => (
            <li key={s.id} className="ws-sugg__item">
              <span className="ws-sugg__type">{TYPE_LABEL[s.type]}</span>
              <div className="ws-sugg__body">
                <strong>{s.title}</strong>
                <p className="muted text-sm">{s.detail}</p>
                {s.change && (
                  <p className="text-sm">
                    {t('suggestions.movesAmountcentsApprovedBudget', { amountCents: money(s.change.amountCents), CHANNEL_LABEL: CHANNEL_LABEL[s.change.from], CHANNEL_LABEL2: CHANNEL_LABEL[s.change.to] })}
                  </p>
                )}
                {s.change && s.requiresApproval && (
                  <label className="check ws-consent">
                    <input type="checkbox" checked={!!consent[s.id]} onChange={(e) => setConsent({ ...consent, [s.id]: e.target.checked })} />
                    <span>
                      {t('suggestions.iApproveMovingAmountcents', { amountCents: money(s.change.amountCents), CHANNEL_LABEL: CHANNEL_LABEL[s.change.from], CHANNEL_LABEL2: CHANNEL_LABEL[s.change.to] })}
                    </span>
                  </label>
                )}
                {s.change && !s.requiresApproval && <p className="text-xs muted">{t('suggestions.coveredAutomaticReallocationRule')}</p>}
                <div className="row" style={{ '--gap': '8px' } as React.CSSProperties}>
                  <Button size="sm" loading={busy === s.id} disabled={!!s.change && s.requiresApproval && !consent[s.id]} onClick={() => apply(s)}>
                    {s.change ? t('suggestions.apply') : t('suggestions.markDone')}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy === s.id} onClick={() => dismiss(s)}>
                    {t('common.dismiss')}
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {meta2 && hasFeature(c, 'suggestions') && (
        <div className="ws-autorule">
          <h3 className="ws-subhead">{t('suggestions.automaticReallocation')}</h3>
          <label className="check">
            <input type="checkbox" checked={ruleOn} onChange={(e) => setRuleOn(e.target.checked)} />
            <span>{t('suggestions.letStarticksMoveBudget')}</span>
          </label>
          <div className="row ws-autorule__row" style={{ '--gap': '10px' } as React.CSSProperties}>
            <label htmlFor="autorule-pct" className="text-sm">
              {t('suggestions.up')}
            </label>
            <input
              id="autorule-pct"
              className="input ws-autorule__pct"
              type="number"
              min={1}
              max={50}
              value={rule}
              disabled={!ruleOn}
              onChange={(e) => setRule(Math.max(1, Math.min(50, Number(e.target.value) || 0)))}
            />
            <span className="text-sm">{t('suggestions.platformsApprovedBudget')}</span>
            <Button size="sm" variant="secondary" loading={busy === 'rule'} onClick={saveRule}>
              {t('common.save')}
            </Button>
          </div>
          <p className="text-xs muted">{t('suggestions.neverMovesMoneyStarticks')}</p>
        </div>
      )}
    </SectionCard>
  );
}
