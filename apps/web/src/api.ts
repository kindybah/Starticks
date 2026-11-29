import { createClient } from '@starticks/client';

export const api = createClient({ tokenKey: 'starticks.token' });

export const ORGANIZER_URL = import.meta.env.VITE_ORGANIZER_URL ?? 'http://localhost:5174';
