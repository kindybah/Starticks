import { createClient } from '@starticks/client';

export const api = createClient({ tokenKey: 'starticks.organizer.token' });

export const CUSTOMER_URL = (import.meta.env.VITE_CUSTOMER_URL ?? 'http://localhost:5173').replace(/\/$/, '');
