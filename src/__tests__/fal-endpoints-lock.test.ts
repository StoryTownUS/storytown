/** LOCK (grid-locks, owner GO 2026-12-08): the weekly fal check asks fal about EVERY endpoint the app can send.
 *  Each fal manifest's `falEndpoints` (fal-endpoints.ts) must hold: (1) every endpoint its requestTransformer produces
 *  over its sweep (`falWireValues`: jobs × sizes × lengths × shapes × pictures/references), and (2) every fal endpoint literal written in its file.
 *  A new endpoint added to a manifest without its list entry fails here — so it can never escape the fal check. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import type { ProviderManifest } from '@/lib/studio-bridge/types';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { falEndpointsOf, falSentEndpoints, falWireValues, isFalDoor } from '@/lib/studio-bridge/fal-endpoints';

const mods = import.meta.glob('../lib/studio-bridge/manifests/*.ts', { eager: true }) as Record<string, Record<string, unknown>>;
const isManifest = (v: unknown): v is ProviderManifest => !!v && typeof v === 'object' && 'requestTransformer' in v && 'models' in v;
const FAL = PROVIDERS.filter(isFalDoor);
const OWNERS = new Set([...falSentEndpoints().keys()].map((e) => e.split('/')[0]));

describe('fal endpoints lock', () => {
    it('sees the fal doors', () => { expect(FAL.length).toBeGreaterThan(50); });

    it('every registered fal door names at least one endpoint', () => {
        expect(FAL.filter((m) => !falEndpointsOf(m).length).map((m) => m.id)).toEqual([]);
    });

    it('everything a requestTransformer sends is in its falEndpoints', () => {
        const missing: string[] = [];
        for (const m of FAL) { const own = new Set(falEndpointsOf(m)); for (const e of falWireValues(m).keys()) if (!own.has(e)) missing.push(`${m.id}: ${e}`); }
        expect(missing, 'add these to the manifest\'s falEndpoints').toEqual([]);
    });

    it('every fal endpoint written in a manifest file is in that file\'s falEndpoints', () => {
        const missing: string[] = [];
        for (const [file, mod] of Object.entries(mods)) {
            const fal = [...new Set(Object.values(mod).filter(isManifest))].filter(isFalDoor);
            if (!fal.length) continue;
            const own = fal.flatMap(falEndpointsOf);
            const code = readFileSync(file.replace('../', 'src/'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
            for (const m of code.matchAll(/['"`](?:https:\/\/(?:queue\.)?fal\.run\/)?(([a-z0-9-]+)\/[a-z0-9.-]+(?:\/[a-z0-9.-]+)*?)(?:\/requests|\/openai\/v1\/chat\/completions)?\/?['"`]/g)) {
                const [, lit, owner] = m;
                if (!OWNERS.has(owner)) continue;
                if (fal.some((x) => x.id === lit || x.models.some((md) => md.id === lit) && !lit.includes('/'))) continue;
                if (!own.some((e) => e === lit || e.startsWith(`${lit}/`))) missing.push(`${file}: ${lit}`);
            }
        }
        expect(missing, 'add these to the manifest\'s falEndpoints').toEqual([]);
    });
});
