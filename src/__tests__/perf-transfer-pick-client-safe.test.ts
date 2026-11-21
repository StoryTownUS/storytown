/* ═══════════════════════════════════════════════════════════════
   t_d84aaa97 — the perf-transfer engine SELECTION rule is CLIENT-SAFE.

   The app went BLANK because `ad-budget.ts` (client-reachable via
   AssistantDirectorOverlay → use-assistant-director → ad-executor) dynamically
   imported `pickPerfTransferProvider` from `perf-transfer-router.ts`, which
   STATICALLY imports node-only modules (`comfyui-loader` → 'child_process').
   A dynamic import() still bundles the module for the browser, so Next failed
   with "Module not found: Can't resolve 'fs/promises'" / 'child_process'.

   The fix: selection lives in `perf-transfer-pick.ts` with NO node imports.
   These tests pin (a) the pick rule itself works from the client-safe module,
   and (b) the module's import GRAPH never reaches a node builtin — the bug
   `tsc` does NOT catch.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import {
    pickPerfTransferProvider,
    PERF_TRANSFER_PROVIDER_ROWS,
    type PerfTransferPickInput,
} from '@/lib/ai/perf-transfer-pick';

const HF_KEY = 'hf-fake-key-1234567890';
const HF_BAG = { HIGGSFIELD_API_KEY: HF_KEY } as never;

describe('pickPerfTransferProvider — the ONE selection rule (client-safe)', () => {
    it('a Higgsfield-only bag picks higgsfield-genjutsu for full-body-transfer', () => {
        expect(
            pickPerfTransferProvider({ capability: 'full-body-transfer' }, HF_BAG),
        ).toBe('higgsfield-genjutsu');
    });

    it('no key → undefined (nothing would run, never a guess)', () => {
        expect(pickPerfTransferProvider({ capability: 'full-body-transfer' }, {} as never)).toBeUndefined();
    });

    it('a forced preferredProvider with no key → undefined (no silent substitution)', () => {
        const req: PerfTransferPickInput = {
            capability: 'full-body-transfer',
            preferredProvider: 'luma-ray-edit',
        };
        expect(pickPerfTransferProvider(req, HF_BAG)).toBeUndefined();
    });

    it('the pure row table carries Genjutsu (the router merges executors by the SAME id)', () => {
        const row = PERF_TRANSFER_PROVIDER_ROWS['higgsfield-genjutsu'];
        expect(row).toBeTruthy();
        expect(row.capabilities).toContain('full-body-transfer');
        expect(row.apiKeyEnvVar).toBe('HIGGSFIELD_API_KEY');
    });
});

// A tiny transitive-import walk over the client-safe graph. It must never reach
// a Node builtin — that is EXACTLY what blanked the app and what tsc misses.
describe('perf-transfer-pick — the client-safe import graph has NO node builtins', () => {
    const NODE_BUILTINS = new Set([
        'fs', 'fs/promises', 'path', 'child_process', 'os', 'crypto', 'net', 'http', 'https',
        'stream', 'util', 'url', 'buffer', 'worker_threads', 'vm',
    ]);
    const SRC_ROOT = resolve(__dirname, '..'); // src/

    function importedSpecifiers(file: string): string[] {
        const text = readFileSync(file, 'utf-8');
        const specs: string[] = [];
        const re = /(?:^|\n)\s*(?:import|export)[^'"\n]*?from\s*['"]([^'"]+)['"]/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(text))) specs.push(m[1]);
        // bare `import 'x'` side-effect imports
        const re2 = /(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g;
        while ((m = re2.exec(text))) specs.push(m[1]);
        return specs;
    }

    function isNodeBuiltin(spec: string): boolean {
        if (spec.startsWith('node:')) return true;
        return NODE_BUILTINS.has(spec);
    }

    function resolveLocal(spec: string, fromFile: string): string | null {
        let base: string;
        if (spec.startsWith('@/')) base = resolve(SRC_ROOT, spec.slice(2));
        else if (spec.startsWith('.')) base = resolve(dirname(fromFile), spec);
        else return null; // a package — not our concern here
        for (const cand of [`${base}.ts`, `${base}.tsx`, resolve(base, 'index.ts')]) {
            try { readFileSync(cand); return cand; } catch { /* keep trying */ }
        }
        return null;
    }

    it('walks perf-transfer-pick → key-bag → comfy-auth with zero node builtins', () => {
        const start = resolve(SRC_ROOT, 'lib/ai/perf-transfer-pick.ts');
        const seen = new Set<string>();
        const queue = [start];
        const offenders: string[] = [];
        while (queue.length) {
            const file = queue.shift()!;
            if (seen.has(file)) continue;
            seen.add(file);
            for (const spec of importedSpecifiers(file)) {
                if (isNodeBuiltin(spec)) {
                    offenders.push(`${file.replace(SRC_ROOT, '.')} imports '${spec}'`);
                    continue;
                }
                const local = resolveLocal(spec, file);
                if (local) queue.push(local);
            }
        }
        expect(offenders, `client-safe graph reached a node builtin:\n${offenders.join('\n')}`).toEqual([]);
        // Sanity: the walk actually saw the chain (not an empty graph).
        expect(seen.size).toBeGreaterThanOrEqual(3);
    });
});
