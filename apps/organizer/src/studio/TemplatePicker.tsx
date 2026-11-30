import { Link } from 'react-router-dom';
import { Badge, Icon, cx } from '@starticks/ui';
import type { PrintableTicket, TicketTemplate } from '@starticks/shared';
import { LAYOUT_META, SIZE_SHORT } from './lib';
import { TicketPreview } from './TicketPreview';
import { t as tr } from '../i18n';

/** Gallery-style single choice of ticket template (built-ins + the organizer's own). */
export function TemplatePicker({
  templates,
  value,
  onChange,
  ticket,
  manageLink = true,
}: {
  templates: TicketTemplate[];
  value: string;
  onChange: (id: string) => void;
  ticket: PrintableTicket;
  manageLink?: boolean;
}) {
  return (
    <div className="stack" style={{ '--gap': '12px' } as React.CSSProperties}>
      <div className="tpick" role="radiogroup" aria-label={tr('templatePicker.ticketDesign')}>
        {templates.map((t) => {
          const on = t.id === value;
          return (
            <button key={t.id} type="button" role="radio" aria-checked={on} className={cx('tpick__opt', on && 'tpick__opt--on')} onClick={() => onChange(t.id)}>
              <div className="tpick__art">
                <TicketPreview template={t} ticket={ticket} maxHeight={96} shadow={false} />
              </div>
              <div className="tpick__meta">
                <span className="tpick__name">{t.name}</span>
                <span className="text-xs muted">
                  {LAYOUT_META[t.layout].label} · {SIZE_SHORT[t.size]}
                </span>
              </div>
              {t.builtin ? <Badge>{tr('templatePicker.preset')}</Badge> : <Badge tone="brand">{tr('templatePicker.yours')}</Badge>}
              {on && (
                <span className="tpick__check" aria-hidden="true">
                  <Icon name="check" size={14} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {manageLink && (
        <Link to="/studio" className="text-sm" target="_blank">
          {tr('templatePicker.designOwnPrintStudio')}{' '}<Icon name="external" size={14} />
        </Link>
      )}
    </div>
  );
}
