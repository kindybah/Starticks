import { SUPPORT_CATEGORIES, type SupportCategory, type SupportStatus } from '@starticks/shared';
import type { IconName } from '../components/ui';
import { currentLocale, tr } from './i18n';
import { colors } from './theme';

export const CATEGORY_ICON: Record<SupportCategory, IconName> = {
  orders: 'ticket-outline',
  payments: 'card-outline',
  account: 'person-circle-outline',
  events: 'calendar-outline',
  payouts: 'wallet-outline',
  verification: 'shield-checkmark-outline',
  other: 'chatbubble-ellipses-outline',
  report: 'flag-outline',
};

export const categoryName = (id: string) => (SUPPORT_CATEGORIES.some((c) => c.id === id) ? tr(`support.category.${id}`) : tr('support.category.other'));

/** Customer-facing wording for each status. */
export const STATUS: Record<SupportStatus, { label: string; bg: string; fg: string; dot: string }> = {
  open: { get label() { return tr('support.status.open'); }, bg: colors.yellowSoft, fg: colors.warning, dot: colors.yellow },
  pending: { get label() { return tr('support.status.pending'); }, bg: colors.tealSoft, fg: colors.tealInk, dot: colors.teal },
  resolved: { get label() { return tr('support.status.resolved'); }, bg: colors.surface3, fg: colors.ink2, dot: colors.ink3 },
};

export function shortTime(iso: string, now = Date.now()) {
  const d = new Date(iso);
  const s = Math.max(0, (now - d.getTime()) / 1000);
  if (s < 60) return tr('common.justNow');
  if (s < 3600) return tr('time.minutesAgo', { n: Math.round(s / 60) });
  if (s < 86_400 && new Date(now).getDate() === d.getDate()) return d.toLocaleTimeString(currentLocale(), { hour: 'numeric', minute: '2-digit' });
  if (s < 7 * 86_400) return d.toLocaleDateString(currentLocale(), { weekday: 'short' });
  return d.toLocaleDateString(currentLocale(), { month: 'short', day: 'numeric' });
}
