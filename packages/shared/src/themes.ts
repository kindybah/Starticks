import { z } from 'zod';

/**
 * Colour themes for the customer site and the organizer app. Each app maps a theme id to CSS variables
 * (packages/ui). `swatch` is for previews: [background, surface, text, accent].
 */
export const THEMES = [
  { id: 'auto', label: 'Auto', description: 'Follows your device (light or dark).', dark: false, swatch: ['#FFFFFF', '#F4F4F5', '#0B0B0F', '#FFC32C'] },
  { id: 'light', label: 'Light', description: 'Clean and bright: the classic Starticks look.', dark: false, swatch: ['#FFFFFF', '#F4F4F5', '#0B0B0F', '#FFC32C'] },
  { id: 'dark', label: 'Dark', description: 'Easy on the eyes at night.', dark: true, swatch: ['#0B0B0F', '#17171C', '#F4F4F5', '#FFC32C'] },
  { id: 'midnight', label: 'Midnight', description: 'Deep navy with electric teal.', dark: true, swatch: ['#0A1020', '#121A30', '#E8EEFF', '#00D9C5'] },
  { id: 'ocean', label: 'Ocean', description: 'Calm blues and sea-glass teal.', dark: false, swatch: ['#F3F9FC', '#E3F1F7', '#0B2A3A', '#0EA5C6'] },
  { id: 'sunset', label: 'Sunset', description: 'Warm peach with coral highlights.', dark: false, swatch: ['#FFF6F0', '#FFE7DA', '#2B1309', '#FF6B4A'] },
  { id: 'forest', label: 'Forest', description: 'Soft sage and deep green.', dark: false, swatch: ['#F4F8F3', '#E4EEE2', '#13261A', '#2F9E5A'] },
  { id: 'rose', label: 'Rose', description: 'Blush pink with berry accents.', dark: false, swatch: ['#FFF5F8', '#FCE4EC', '#2A0F19', '#E0457B'] },
  { id: 'lavender', label: 'Lavender', description: 'Gentle lilac and violet.', dark: false, swatch: ['#F8F6FF', '#ECE8FF', '#1C1433', '#7C5CFF'] },
  { id: 'sand', label: 'Sand', description: 'Warm neutrals with golden accents.', dark: false, swatch: ['#FBF8F2', '#F1EADC', '#2A2216', '#C8952C'] },
  { id: 'mono', label: 'Mono', description: 'Pure black and white, no colour.', dark: false, swatch: ['#FFFFFF', '#F2F2F2', '#000000', '#000000'] },
  { id: 'neon', label: 'Neon', description: 'Black with neon yellow and teal.', dark: true, swatch: ['#050505', '#111111', '#FAFAFA', '#E6FF3F'] },
  { id: 'high-contrast', label: 'High contrast', description: 'Maximum legibility (WCAG AAA text).', dark: false, swatch: ['#FFFFFF', '#FFFFFF', '#000000', '#0040FF'] },
] as const;
export type ThemeId = (typeof THEMES)[number]['id'];
export const THEME_IDS = THEMES.map((t) => t.id) as unknown as [ThemeId, ...ThemeId[]];

/** Interface languages. Every app (web, organizer, admin, mobile) offers these. */
export const LANGUAGES = [
  { id: 'en', label: 'English', native: 'English', flag: '🇬🇧' },
  { id: 'fr', label: 'French', native: 'Français', flag: '🇫🇷' },
] as const;
export type LanguageId = (typeof LANGUAGES)[number]['id'];
export const LANGUAGE_IDS = LANGUAGES.map((l) => l.id) as unknown as [LanguageId, ...LanguageId[]];
/** Picks a supported language from a browser/device locale such as "fr-CA" (default English). */
export const languageFromLocale = (locale?: string | null): LanguageId => (locale?.toLowerCase().startsWith('fr') ? 'fr' : 'en');

export const PreferencesInput = z
  .object({ theme: z.enum(THEME_IDS).optional(), language: z.enum(LANGUAGE_IDS).optional() })
  .refine((p) => p.theme !== undefined || p.language !== undefined, 'Nothing to update');
export type PreferencesInput = z.infer<typeof PreferencesInput>;
