/* Settings tabs — ONE list for the Settings panel's tab strip, its one-shot "open on this tab", and the AD's
   openSettings tool (H-RUN-60: the AD could not open Settings; it read the provider list from the model room). */

export type SettingsTab = 'access' | 'cost' | 'identity' | 'appearance' | 'ad' | 'plan' | 'authorship' | 'training';

/** id + the label the director sees on the tab strip. */
export const SETTINGS_TABS: ReadonlyArray<{ id: SettingsTab; label: string }> = [
    { id: 'access', label: 'Access' },
    { id: 'cost', label: 'Usage' },
    { id: 'identity', label: 'Profile' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'ad', label: 'Assistant Director' },
    { id: 'plan', label: 'Plan' },
    { id: 'authorship', label: 'Authorship' },
    { id: 'training', label: 'Training' }, // owner 2026-11-19: Training lives here (Pro), not in the Visualize menu
];

/** Plain words that name a tab ("keys" → Access, "spending" → Usage). */
const WORDS: Record<string, SettingsTab> = {
    keys: 'access', key: 'access', 'api keys': 'access', providers: 'access', 'local ai': 'access',
    spending: 'cost', costs: 'cost', cost: 'cost',
    billing: 'plan', subscription: 'plan',
    'my profile': 'identity', identity: 'identity',
    theme: 'appearance', look: 'appearance',
    'assistant director': 'ad', personality: 'ad', brain: 'ad', memory: 'ad',
    bitcoin: 'authorship',
    'training studio': 'training', loras: 'training', lora: 'training',
};

/** A tab by the director's word (its label, its id or a plain word) → its id; null = no such tab. */
export function settingsTabFromWord(word: string): SettingsTab | null {
    const w = word.trim().toLowerCase();
    return SETTINGS_TABS.find((t) => t.id === w || t.label.toLowerCase() === w)?.id ?? WORDS[w] ?? null;
}
