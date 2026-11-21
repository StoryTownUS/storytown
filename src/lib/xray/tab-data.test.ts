// The /observability X-Ray tab: live evidence on a developer's computer, the shipped snapshot on the live site,
// and the snapshot must match the current system list (a stale snapshot fails here).
//   npx vitest run --config xray/vitest.config.mts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadXRayTabData } from './tab-data';

afterEach(() => { vi.unstubAllEnvs(); });
const systemsJson = JSON.parse(readFileSync(join(process.cwd(), 'xray', 'systems.json'), 'utf8')) as { systems: { id: string; status: string }[] };

describe('X-Ray tab data', () => {
    it('development: reads the evidence files (live)', async () => {
        vi.stubEnv('NODE_ENV', 'development');
        const tab = await loadXRayTabData();
        expect(tab.ready).toBe(true);
        if (tab.ready) {
            expect(tab.source).toBe('live');
            expect(tab.data.systems).toHaveLength(systemsJson.systems.length);
        }
    });

    it('live site: serves the shipped snapshot', async () => {
        vi.stubEnv('NODE_ENV', 'production');
        const tab = await loadXRayTabData();
        expect(tab.ready).toBe(true);
        if (tab.ready) {
            expect(tab.source).toBe('snapshot');
            expect(tab.data.generatedAt).toBeTruthy();
        }
    });

    it('the snapshot matches the current systems (re-run xray/tools/snapshot.mts if this fails)', async () => {
        const snap = JSON.parse(readFileSync(join(process.cwd(), 'xray', 'snapshot.json'), 'utf8')) as { systems: { id: string; status: string }[] };
        expect(snap.systems.map((s) => `${s.id}:${s.status}`)).toEqual(systemsJson.systems.map((s) => `${s.id}:${s.status}`));
    });
});
