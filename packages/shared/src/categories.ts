export const CATEGORIES = [
  { id: 'music', label: 'Music', icon: '🎵' },
  { id: 'nightlife', label: 'Nightlife', icon: '🌙' },
  { id: 'performing-arts', label: 'Performing arts', icon: '🎭' },
  { id: 'food-drink', label: 'Food & drink', icon: '🍷' },
  { id: 'business', label: 'Business', icon: '💼' },
  { id: 'hobbies', label: 'Hobbies', icon: '🎨' },
  { id: 'sports-fitness', label: 'Sports & fitness', icon: '🏃' },
  { id: 'community', label: 'Community', icon: '🤝' },
  { id: 'tech', label: 'Tech', icon: '💡' },
  { id: 'family', label: 'Family', icon: '🎈' },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]['id'];
export const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as [CategoryId, ...CategoryId[]];

export function categoryLabel(id: string): string {
  return CATEGORIES.find((c) => c.id === id)?.label ?? id;
}
