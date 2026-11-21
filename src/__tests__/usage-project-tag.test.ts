/* Usage ledger project-attribution tests — the "$0 spent" bug.
   The AD budget reads the ONE usage ledger (loadUsageEvents +
   sumProjectSpend) and filters on event.projectId. Callers (fetchAI,
   OpenThoughtPanel) never passed one, so every event was unattributed
   and project spend read $0. The fix lives in ONE door — recordUsageEvent
   fills the CURRENT project when the caller omits it; an explicit
   projectId still wins. Forward-only: no legacy backfill.

   Node env: the ledger only talks when a `window` with a working
   `localStorage` exists, so we stub both (same in-memory shape the
   jsdom setup file installs for the mount tests). */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { recordUsageEvent, getUsageEvents, clearUsageEvents } from '@/lib/usageStore';
import { sumProjectSpend } from '@/hooks/usage-events';
import { useProjectStore } from '@/stores/project-store';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
});
vi.stubGlobal('window', {});

// Real, distinct ids — identity by id, never array position.
const CUR = 'proj-current-9f3a';
const OTHER = 'proj-other-2c7d';

function baseEvent(over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        channel: 'image',
        task: 'make-picture',
        provider: 'fal',
        latencyMs: 900,
        estimatedCost: 1.45,
        success: true,
        ...over,
    };
}

beforeEach(() => {
    localStorage.clear();
    clearUsageEvents();
    // The CURRENT project — the same identity the AD budget gates on.
    useProjectStore.setState({ project: { id: CUR, name: 'Budget Test' } } as never);
});

describe('recordUsageEvent — project attribution in ONE door', () => {
    it('when the caller omits projectId, the event is stored under the CURRENT project', () => {
        // The real case from the card: shot 6's FLUX 3 Max take, $1.45,
        // recorded with no projectId (fetchAI.ts does not pass one).
        recordUsageEvent(baseEvent() as never);
        const ev = getUsageEvents()[0];
        expect(ev.projectId).toBe(CUR);
    });

    it('sumProjectSpend counts it IMMEDIATELY for that project', () => {
        recordUsageEvent(baseEvent() as never);
        const spent = sumProjectSpend(getUsageEvents(), CUR);
        expect(spent).toBeCloseTo(1.45, 6);
    });

    it('an explicitly passed projectId still wins', () => {
        recordUsageEvent(baseEvent({ projectId: OTHER, estimatedCost: 0.2 }) as never);
        const ev = getUsageEvents()[0];
        expect(ev.projectId).toBe(OTHER);
        // The other project's ledger carries it; the current one stays $0.
        expect(sumProjectSpend(getUsageEvents(), OTHER)).toBeCloseTo(0.2, 6);
        expect(sumProjectSpend(getUsageEvents(), CUR)).toBe(0);
    });

    it('an EMPTY explicit projectId falls through to the CURRENT project', () => {
        recordUsageEvent(baseEvent({ projectId: '' }) as never);
        expect(getUsageEvents()[0].projectId).toBe(CUR);
    });

    it('spend from ANOTHER project does not leak into the current project\u2019s sum', () => {
        recordUsageEvent(baseEvent() as never); // tagged CUR
        recordUsageEvent(baseEvent({ estimatedCost: 3 }) as never); // tagged CUR
        recordUsageEvent(baseEvent({ projectId: OTHER, estimatedCost: 9 }) as never);
        expect(sumProjectSpend(getUsageEvents(), CUR)).toBeCloseTo(4.45, 6);
        expect(sumProjectSpend(getUsageEvents(), OTHER)).toBeCloseTo(9, 6);
    });
});
