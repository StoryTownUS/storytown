/* ONE CARD — the canvas card types NOT on StCard yet (phase 2, owner GO 2026-11-13).
   SHRINK-ONLY: the one-card lock (src/__tests__/one-card-lock.test.tsx) pins how many names are here.
   Adding a name fails. Moving a kind onto StCard = delete its name here AND lower the pinned count.
   Their FILES are also the only card files still allowed to draw their own <img>/<video> (lock C). */
export const NOT_YET_ONE_CARD: readonly string[] = [
    'soundNode',
    'sceneAudioNode',
    'stickyNote',
    'groupNode',
    'promptNode',
    'emotionNode',
    'fxNode',
    'transitionNode',
    'reframeNode',
    'output',
    'bibleNode',
    'coverageNode',
];
