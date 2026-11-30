import { ApiError, createClient } from '@starticks/client';
import { t } from './i18n';

export const api = createClient({ tokenKey: 'starticks.admin.token' });

export const CUSTOMER_URL = (import.meta.env.VITE_CUSTOMER_URL ?? 'http://localhost:5173').replace(/\/$/, '');

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return t('common.somethingWentWrong');
}
