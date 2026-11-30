import { SUPPORT_CATEGORIES, type SupportCategory, type SupportStatus } from '@starticks/shared';
import type { IconName } from '../components/ui';
import { colors } from './theme';

export const CATEGORY_ICON: Record<SupportCategory, IconName> = {
  orders: 'ticket-outline',
  payments: 'card-outline',
  account: 'person-circle-outline',
  events: 'calendar-outline',
  payouts: 'wallet-outline',
  verification: 'shield-checkmark-outline',
  other: 'chatbubble-ellipses-outline',
};

export const categoryName = (id: string) => SUPPORT_CATEGORIES.find((c) => c.id === id)?.label ?? 'Something else';

/** Customer-facing wording for each status. */
export const STATUS: Record<SupportStatus, { label: string; bg: string; fg: string; dot: string }> = {
  open: { label: 'Waiting on us', bg: colors.yellowSoft, fg: colors.warning, dot: colors.yellow },
  pending: { label: 'Replied', bg: colors.tealSoft, fg: colors.tealInk, dot: colors.teal },
  resolved: { label: 'Resolved', bg: colors.surface3, fg: colors.ink2, dot: colors.ink3 },
};

export function shortTime(iso: string, now = Date.now()) {
  const d = new Date(iso);
  const s = Math.max(0, (now - d.getTime()) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86_400 && new Date(now).getDate() === d.getDate()) return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (s < 7 * 86_400) return d.toLocaleDateString('en-US', { weekday: 'short' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
