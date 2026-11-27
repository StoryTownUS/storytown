/**
 * Route Constants — Slice 4
 *
 * Single source of truth for workspace routes, sub-tab mappings,
 * legacy step derivation, and AD surface alignment.
 *
 * Route pages are zero-write — they render components directly.
 */

export const ROUTES = {
  develop:    '/develop',
  bible:      '/bible',
  coverage:   '/coverage',
  storyboard: '/storyboard',
  muybridge:  '/muybridge',
} as const;

export type RouteName = keyof typeof ROUTES;

/* ─── Semantic Step Map ───
   Navigate by name, not number. Add new steps here.
   Numbers may change; names are stable contracts.
   
   Relocated in Slice 7.7 / Commit 5a. */
export const STEP_MAP: Record<string, number> = {
    'console':       1,    // Production settings
    'concepts':      2,    // Concept selection
    'story':         3,    // Story development
    'shot-list':     4,    // Shot List
    'story-bible':   5,    // Story Bible (mood board, characters, locations)
    'storyboard':    6,    // Storyboard (visual prompt builder)
    'muybridge':     7,    // Muybridge canvas
    // 8 ('finish' → /studio) retired: Studio deleted 2026-11-08 (owner OK).
} as const;

export type StepDestination = keyof typeof STEP_MAP;

/** Sub-tabs within /develop */
export const DEVELOP_TABS = {
  chat:     { step: null, label: 'Develop' },
  console:  { step: 1,    label: 'Production' },
  concepts: { step: 2,    label: 'Concepts' },
  story:    { step: 3,    label: 'Story Dev' },
  write:    { step: null, label: 'Screenplay' },
} as const;

export type DevelopTab = keyof typeof DEVELOP_TABS;

/** Sub-tabs within /storyboard */
export const STORYBOARD_TABS = {
  storyboard: { step: 6, label: 'Storyboard' },
  shots:      { step: 4, label: 'Shot List' },
} as const;

export type StoryboardTab = keyof typeof STORYBOARD_TABS;

/**
 * Derive legacy step number from URL — used by StepSync.
 * This is the ONLY place that maps URL → step number.
 */
export function deriveStepFromURL(pathname: string, tab: string | null): number {
  if (pathname === '/bible') return 5;
  if (pathname === '/coverage') return 5; // Visualize, between Story Bible and Storyboard
  if (pathname === '/muybridge') return 7;

  if (pathname === '/develop') {
    const t = (tab || 'chat') as DevelopTab;
    return DEVELOP_TABS[t]?.step ?? 1;
  }

  if (pathname === '/storyboard') {
    const t = (tab || 'storyboard') as StoryboardTab;
    return STORYBOARD_TABS[t]?.step ?? 6;
  }

  return 1; // fallback
}

/** Map legacy step numbers → route+tab (for bridging existing setCurrentStep callers) */
export const STEP_TO_ROUTE: Record<number, { route: string; tab?: string }> = {
  1: { route: '/develop', tab: 'console' },
  2: { route: '/develop', tab: 'concepts' },
  3: { route: '/develop', tab: 'story' },
  4: { route: '/storyboard', tab: 'shots' },
  5: { route: '/bible' },
  6: { route: '/storyboard' },
  7: { route: '/muybridge' },
  // Legacy step 8 was the Studio (deleted 2026-11-08). Old saves on step 8 land in Muybridge.
  8: { route: '/muybridge' },
};

/** Map route paths → AD surface name (for Open Thought context sync) */
export const ROUTE_TO_SURFACE: Record<string, string> = {
  '/develop':    'develop',
  '/bible':      'bible',
  '/coverage':   'coverage',
  '/storyboard': 'storyboard',
  '/muybridge':  'muybridge',
  '/training':   'training',
};
