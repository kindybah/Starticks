/**
 * Translated views of the label lists in `@starticks/shared` (roles, categories, ad options…).
 * Same shape as the originals; `label` / `description` are getters, so they read the active language at render time.
 */
import * as S from '@starticks/shared';
import { t } from './index';

type Relabel<T, K extends string = 'label'> = Omit<T, K> & { [P in K]: string };
function relabel<T extends { id: string }, K extends string = 'label'>(list: readonly T[], prefix: string, fields: Record<K, string>): Relabel<T, K>[] {
  return list.map((item) => {
    const out = { ...item } as Record<string, unknown>;
    for (const [field, suffix] of Object.entries(fields) as [string, string][]) {
      Object.defineProperty(out, field, { enumerable: true, get: () => t(`${prefix}.${item.id}${suffix}`) });
    }
    return out as Relabel<T, K>;
  });
}

export const ORG_ROLES = relabel(S.ORG_ROLES, 'role', { label: '', description: '.desc' });
export const roleMeta = (r: S.OrgRole) => ORG_ROLES.find((x) => x.id === r) ?? { id: r, label: r, description: '' };
export const CATEGORIES = relabel(S.CATEGORIES, 'cat', { label: '' });
export const categoryLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;
export const SUPPORT_CATEGORIES = relabel(S.SUPPORT_CATEGORIES, 'supportCat', { label: '' });
export const CTA_TYPES = relabel(S.CTA_TYPES, 'cta', { label: '' });
export const AD_OBJECTIVES = relabel(S.AD_OBJECTIVES, 'objective', { label: '' });
export const ASPECT_RATIOS = relabel(S.ASPECT_RATIOS, 'aspect', { label: '', use: '.use' });
export const EXPERIMENT_METRICS = relabel(S.EXPERIMENT_METRICS, 'metric', { label: '' });
export const VERIFICATION_DOC_TYPES = relabel(S.VERIFICATION_DOC_TYPES, 'docType', { label: '' });
export const THEMES = relabel(S.THEMES, 'theme', { label: '', description: '.desc' });
export const PLACEMENT_LABELS = Object.fromEntries(
  Object.keys(S.PLACEMENT_LABELS).map((k) => [k, undefined]),
) as unknown as Record<S.StarticksPlacement, string>;
for (const k of Object.keys(S.PLACEMENT_LABELS)) Object.defineProperty(PLACEMENT_LABELS, k, { enumerable: true, get: () => t(`placement.${k}`) });
