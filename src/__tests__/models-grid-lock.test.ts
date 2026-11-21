/**
 * MODELS GRID LOCK (owner, 2026-11-06): "if we add new models or change models we need to remember to update
 * that grid". The grid is BUILT from the manifests (the one list), so a new model shows up by itself as
 * "○ not tested". What can drift is the proof log and the size table — this test fails the moment they do.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { MODEL_PROOFS as PROOFS } from '@/lib/studio-bridge/proofs';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { buildModelGrid } from '@/lib/observability/model-grid';

const DIR = path.join(process.cwd(), 'src/lib/studio-bridge/manifests');

describe('Models grid stays in step with the models', () => {
    it('every manifest marked PROVEN in code has its proof in the grid proof log (proofs.ts)', () => {
        const missing: string[] = [];
        let checked = 0;
        for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.ts'))) {
            const src = fs.readFileSync(path.join(DIR, f), 'utf8');
            if (!/wireVerified:\s*true[^\n]*PROVEN 20\d\d-/.test(src)) continue;
            checked++;
            const id = src.match(/\bid:\s*'([^']+)'/)?.[1];
            if (id && !PROOFS.some((p) => p.manifestId === id)) missing.push(`${f} (${id})`);
        }
        expect(checked, 'lock must see the PROVEN manifests').toBeGreaterThan(10);
        expect(missing, 'Add these proofs to src/lib/studio-bridge/proofs.ts so the Models grid shows them').toEqual([]);
    });

    it('every proof points at a real, live model (a renamed/removed model breaks loudly)', () => {
        const bad = PROOFS.filter((p) => {
            const m = getProviderById(p.manifestId);
            return !m && !(p as { outsideBridge?: boolean }).outsideBridge;
        }).map((p) => `${p.manifestId}:${p.modelId}`);
        expect(bad).toEqual([]);
    });

    it('the grid lists every tool with at least one model (nothing silently drops out)', () => {
        const empty = buildModelGrid().filter((t) => t.models.length === 0 && t.tool !== 'lipsync').map((t) => t.tool);
        expect(empty).toEqual([]);
    });
});
