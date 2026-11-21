/**
 * Route constants unit tests — Slice 4
 *
 * Covers deriveStepFromURL for all routes + tabs, and STEP_TO_ROUTE round-trips.
 */

import { deriveStepFromURL, STEP_TO_ROUTE, ROUTE_TO_SURFACE } from '@/lib/routes';

describe('deriveStepFromURL', () => {
  // /develop sub-tabs
  it('returns 1 for /develop (default → chat → step 1 fallback)', () => {
    expect(deriveStepFromURL('/develop', null)).toBe(1);
  });

  it('returns 1 for /develop?tab=console', () => {
    expect(deriveStepFromURL('/develop', 'console')).toBe(1);
  });

  it('returns 2 for /develop?tab=concepts', () => {
    expect(deriveStepFromURL('/develop', 'concepts')).toBe(2);
  });

  it('returns 3 for /develop?tab=story', () => {
    expect(deriveStepFromURL('/develop', 'story')).toBe(3);
  });

  it('returns 1 for /develop?tab=write (write has no step number)', () => {
    // write tab maps to step null → fallback to 1
    expect(deriveStepFromURL('/develop', 'write')).toBe(1);
  });

  it('returns 1 for /develop?tab=chat (chat has no step number)', () => {
    expect(deriveStepFromURL('/develop', 'chat')).toBe(1);
  });

  // /bible
  it('returns 5 for /bible', () => {
    expect(deriveStepFromURL('/bible', null)).toBe(5);
  });

  // /storyboard sub-tabs
  it('returns 6 for /storyboard (default)', () => {
    expect(deriveStepFromURL('/storyboard', null)).toBe(6);
  });

  it('returns 4 for /storyboard?tab=shots', () => {
    expect(deriveStepFromURL('/storyboard', 'shots')).toBe(4);
  });

  // /muybridge
  it('returns 7 for /muybridge', () => {
    expect(deriveStepFromURL('/muybridge', null)).toBe(7);
  });

  // /studio was deleted 2026-11-08 — no step of its own any more
  it('treats the deleted /studio like any unknown path', () => {
    expect(deriveStepFromURL('/studio', null)).toBe(1);
  });

  // Fallback
  it('returns 1 for unknown paths', () => {
    expect(deriveStepFromURL('/unknown', null)).toBe(1);
    expect(deriveStepFromURL('/', null)).toBe(1);
  });
});

describe('STEP_TO_ROUTE round-trip', () => {
  const roundTripCases: [number, string, string | undefined, number][] = [
    [1, '/develop',    'console',  1],
    [2, '/develop',    'concepts', 2],
    [3, '/develop',    'story',    3],
    [4, '/storyboard', 'shots',    4],
    [5, '/bible',      undefined,  5],
    [6, '/storyboard', undefined,  6],
    [7, '/muybridge',  undefined,  7],
    [8, '/muybridge',  undefined,  7], // legacy step 8 (Studio, deleted) → Muybridge
  ];

  it.each(roundTripCases)(
    'step %i → route %s (tab=%s) → derives back to step %i',
    (step, expectedRoute, expectedTab, expectedStep) => {
      const mapping = STEP_TO_ROUTE[step];
      expect(mapping).toBeDefined();
      expect(mapping.route).toBe(expectedRoute);
      expect(mapping.tab).toBe(expectedTab);

      // Derive step back from the route
      const derived = deriveStepFromURL(mapping.route, mapping.tab ?? null);
      expect(derived).toBe(expectedStep);
    },
  );
});

describe('ROUTE_TO_SURFACE', () => {
  it('maps all pipeline routes to AD surfaces', () => {
    expect(ROUTE_TO_SURFACE['/develop']).toBe('develop');
    expect(ROUTE_TO_SURFACE['/bible']).toBe('bible');
    expect(ROUTE_TO_SURFACE['/storyboard']).toBe('storyboard');
    expect(ROUTE_TO_SURFACE['/muybridge']).toBe('muybridge');
    expect(ROUTE_TO_SURFACE['/studio']).toBeUndefined();
  });
});
