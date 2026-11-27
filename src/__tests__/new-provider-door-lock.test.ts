/* ═══════════════════════════════════════════════════════════════
   LOCK · NEW PROVIDER DOOR (owner 2026-11-24: "make sure any new provider we add uses the proper route").
   A new AI maker enters ONLY as a manifest → registry → grid → route(). Checklist:
   src/lib/studio-bridge/MAP.md "Adding a provider — the only way".

   Each point, and who guards it:
     1. every manifest under manifests/ is registered in registry.ts ............ THIS FILE (new)
     2. its hosts are in scripts/bridge-door-hosts.json ......................... bridge-door-hosts.test.ts
        and a host on neither list anywhere else in src fails ................... check-bridge-door.mjs "unknown-host" (THIS FILE proves it)
     3. every model has sourceUrl + checkedAt + its docs/model-names.md name .... model-names-docs-lock.test.ts (all REGISTERED models — point 1 makes that all models)
     4. every model has a price or is in KNOWN_UNPRICED ......................... money-grid-guards.test.ts (c) (all GRID cells — point 6 puts each door in the grid)
     5. its key comes from the key bag (no process.env, no hard-coded key) ...... THIS FILE (new — check-bridge-door SKIPs manifests/)
     6. it appears in the grid (grid.ts cells) .................................. THIS FILE (new)
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { GRID } from '@/lib/studio-bridge/grid';
import { CLIENT_KEY_TO_ENV } from '@/lib/ai/key-bag';
import type { ProviderManifest } from '@/lib/studio-bridge/types';
// @ts-expect-error — plain .mjs script, no types
import { scanText } from '../../scripts/check-bridge-door.mjs';

const DIR = join(__dirname, '..', 'lib', 'studio-bridge', 'manifests');
const modules = import.meta.glob('../lib/studio-bridge/manifests/*.ts', { eager: true }) as Record<string, Record<string, unknown>>;

const isManifest = (v: unknown): v is ProviderManifest => {
    const m = v as Partial<ProviderManifest> | null;
    return !!m && typeof m === 'object' && typeof m.id === 'string' && Array.isArray(m.capabilities) && Array.isArray(m.models) && typeof m.auth === 'object';
};
const found = Object.entries(modules).flatMap(([file, mod]) =>
    Object.values(mod).filter(isManifest).map((m) => ({ file: file.split('/').pop()!, m })));
const registered = new Set(PROVIDERS.map((p) => p.id));

// Registered doors with no grid cell today. Shrink-only: a door that gains a cell must leave.
// (2026-11-24 snapshot.) A NEW door joins this list only with the owner's OK, said in the PR.
const KNOWN_NOT_IN_GRID = new Set<string>([
    // writing brains: picked by tier (TIER_MODELS / getModelPlan) and the brain menu, not the media grid
    'anthropic-llm', 'openai-llm', 'google-llm', 'openrouter-llm', 'fal-llm', 'ollama-llm',
    // media doors registered but with no grid cell today
    'fal-iclight', 'fal-elevenlabs-v3', 'fal-stable-audio-25', 'world-labs',
]);

describe('new provider door: a manifest is the only way in', () => {
    it('finds the manifests (sanity)', () => {
        expect(found.length).toBeGreaterThan(80);
    });

    it('1 · every manifest file is registered in registry.ts (no unregistered provider)', () => {
        const bad = found.filter(({ m }) => !registered.has(m.id)).map(({ file, m }) => `${file}: unregistered provider "${m.id}" — add it to PROVIDERS in registry.ts`);
        expect(bad).toEqual([]);
    });

    it('5 · no manifest reads process.env or carries a hard-coded key', () => {
        const KEY_LITERAL = /['"`](sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|r8_[A-Za-z0-9]{20,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{20,})/;
        const bad: string[] = [];
        for (const f of readdirSync(DIR).filter((x) => x.endsWith('.ts'))) {
            const code = readFileSync(join(DIR, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
            if (/process\.env\b/.test(code)) bad.push(`${f}: reads process.env`);
            if (KEY_LITERAL.test(code)) bad.push(`${f}: hard-coded key`);
        }
        expect(bad).toEqual([]);
    });

    it('5 · every keyed manifest takes its key from the key bag (clientField → envVar is the bag\'s own pair)', () => {
        const bad = PROVIDERS.filter((p) => p.auth.type !== 'none' && !p.comingSoon && !p.local)
            .filter((p) => CLIENT_KEY_TO_ENV[p.auth.clientField] !== p.auth.envVar)
            .map((p) => `${p.id}: ${p.auth.clientField} → ${p.auth.envVar} is not in CLIENT_KEY_TO_ENV (src/lib/ai/key-bag.ts)`);
        expect(bad).toEqual([]);
    });

    it('6 · every routable registered door has a grid cell (the menus and the AD can see it)', () => {
        const inGrid = new Set(GRID.flatMap((r) => r.cells.map((c) => c.door.manifestId)));
        const missing = PROVIDERS.filter((p) => !p.comingSoon && p.models.length > 0 && !inGrid.has(p.id)).map((p) => p.id);
        expect(missing.filter((id) => !KNOWN_NOT_IN_GRID.has(id))).toEqual([]);
        expect([...KNOWN_NOT_IN_GRID].filter((id) => !missing.includes(id))).toEqual([]);
    });

    it('2 · a direct call to a brand-new maker host fails check-bridge-door (unknown-host)', () => {
        const { counts, unknown } = scanText(`export async function go() { return fetch('https://api.newmaker-example.ai/v1/x', { method: 'POST' }); }`);
        expect(unknown).toEqual(['api.newmaker-example.ai']);
        expect(counts['unknown-host']).toBe(1);
        // a known maker host is maker-call, a listed service passes, a comment link is ignored
        expect(scanText(`fetch('https://queue.fal.run/x')`).counts).toEqual({ 'maker-call': 1 });
        expect(scanText(`fetch('https://api.iconify.design/x.svg')`).counts).toEqual({});
        expect(scanText(`// see https://api.newmaker-example.ai/docs\nconst a = 1;`).counts).toEqual({});
    });
});
