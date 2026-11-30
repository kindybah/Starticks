import { useEffect, useState } from 'react';
import { Alert, Button, Icon, Skeleton, useAsync, useToast } from '@starticks/ui';
import type { CampaignView } from '@starticks/client';
import type { AdSuggestion } from '@starticks/shared';
import { api } from '../../../api';
import { CHANNEL_LABEL, errMsg, hasFeature, money } from './format';
import { SectionCard } from './ui';

const TYPE_LABEL: Record<AdSuggestion['type'], string> = {
  creative_refresh: 'Creative',
  schedule: 'Schedule',
  budget_shift: 'Budget',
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
      toast(s.change ? 'Budget moved' : 'Marked as done');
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
      toast(ruleOn ? `Saved: up to ${rule}% can move between Facebook and Instagram automatically` : 'Automatic reallocation turned off');
      onChange();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <SectionCard title="Suggestions" id="ov-sugg" sub="Based on your campaign’s own results. Nothing changes unless you apply it.">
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
        <p className="muted text-sm">No suggestions right now. Your campaign is doing fine; we’ll let you know if something changes.</p>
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
                    Moves {money(s.change.amountCents)} of approved budget from {CHANNEL_LABEL[s.change.from]} to {CHANNEL_LABEL[s.change.to]}. Your total doesn’t change and you aren’t charged.
                  </p>
                )}
                {s.change && s.requiresApproval && (
                  <label className="check ws-consent">
                    <input type="checkbox" checked={!!consent[s.id]} onChange={(e) => setConsent({ ...consent, [s.id]: e.target.checked })} />
                    <span>
                      I approve moving {money(s.change.amountCents)} from {CHANNEL_LABEL[s.change.from]} to {CHANNEL_LABEL[s.change.to]}.
                    </span>
                  </label>
                )}
                {s.change && !s.requiresApproval && <p className="text-xs muted">Covered by your automatic reallocation rule.</p>}
                <div className="row" style={{ '--gap': '8px' } as React.CSSProperties}>
                  <Button size="sm" loading={busy === s.id} disabled={!!s.change && s.requiresApproval && !consent[s.id]} onClick={() => apply(s)}>
                    {s.change ? 'Apply' : 'Mark as done'}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy === s.id} onClick={() => dismiss(s)}>
                    Dismiss
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {meta2 && hasFeature(c, 'suggestions') && (
        <div className="ws-autorule">
          <h3 className="ws-subhead">Automatic reallocation</h3>
          <label className="check">
            <input type="checkbox" checked={ruleOn} onChange={(e) => setRuleOn(e.target.checked)} />
            <span>Let Starticks move budget between Facebook and Instagram without asking each time</span>
          </label>
          <div className="row ws-autorule__row" style={{ '--gap': '10px' } as React.CSSProperties}>
            <label htmlFor="autorule-pct" className="text-sm">
              Up to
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
            <span className="text-sm">% of a platform’s approved budget</span>
            <Button size="sm" variant="secondary" loading={busy === 'rule'} onClick={saveRule}>
              Save
            </Button>
          </div>
          <p className="text-xs muted">Never moves money to or from Starticks placements, and never charges you more.</p>
        </div>
      )}
    </SectionCard>
  );
}
