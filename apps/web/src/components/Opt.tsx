import { useT } from '@starticks/ui';

/**
 * Translated "(optional)" suffix for field labels. Use `label={<>{t('…')}<Opt /></>}` instead of the ui Field's
 * `optional` prop, whose suffix is English-only.
 */
export function Opt() {
  const t = useT();
  return (
    <span className="muted" style={{ fontWeight: 500 }}>
      {' '}
      ({t('common.optional')})
    </span>
  );
}
