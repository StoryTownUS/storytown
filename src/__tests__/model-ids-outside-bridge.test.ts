/** LOCK (grid-locks PART 2, owner GO 2026-12-08): no model list outside the Studio Bridge grid.
 *  scripts/check-model-ids.mjs (run by `npm run check:bridge`) fails a NEW model / endpoint id in src/ outside
 *  src/lib/studio-bridge/. Its patterns (scripts/model-id-patterns.json) are GENERATED here from the registry — a new
 *  manifest model widens the net by itself. Rebuild: UPDATE_MODEL_IDS=1 npx vitest run model-ids-outside-bridge */
import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { RETIRED_MODELS } from '@/lib/studio-bridge/retired-models';
import { falEndpointsOf } from '@/lib/studio-bridge/fal-endpoints';
// @ts-expect-error — plain .mjs script, no types
import { modelIdsIn } from '../../scripts/check-model-ids.mjs';

const FILE = path.join(process.cwd(), 'scripts/model-id-patterns.json');
/** Plain words that start some model ids but also everyday strings ("character-3", "sound-effects-v3"). */
const COMMON_WORDS = new Set(['character', 'sound', 'speech', 'happy', 'stable', 'civic', 'marble', 'nano', 'music', 'face']);

export function buildPatterns() {
    const all = new Set<string>();
    for (const p of PROVIDERS) { p.models.forEach((m) => all.add(m.id)); falEndpointsOf(p).forEach((e) => all.add(e)); }
    for (const r of RETIRED_MODELS) r.from.forEach((f) => all.add(f.split('|').pop()!));
    const ids = [...all].filter((i) => /[\d/]/.test(i) && i.length >= 4).sort();
    const owners = [...new Set(ids.filter((i) => i.includes('/')).map((i) => i.split('/')[0]))]
        .filter((o) => !o.includes('.') && !all.has(o)).sort();
    const families = [...new Set(ids.filter((i) => !i.includes('/')).map((i) => i.match(/^([a-z]+)[-_]/)?.[1]).filter((f): f is string => !!f && f.length >= 3 && !COMMON_WORDS.has(f)))].sort();
    return { ids, owners, families };
}

describe('model ids outside the Bridge', () => {
    it('scripts/model-id-patterns.json is built from the registry (not stale)', () => {
        const want = JSON.stringify(buildPatterns(), null, 1) + '\n';
        if (process.env.UPDATE_MODEL_IDS) writeFileSync(FILE, want);
        expect(readFileSync(FILE, 'utf8'), 'rebuild: UPDATE_MODEL_IDS=1 npx vitest run model-ids-outside-bridge').toBe(want);
    });

    it('catches fal endpoints, OpenRouter ids and stale family ids — and ignores comments and plain words', () => {
        expect(modelIdsIn(`const a = 'fal-ai/veo3.1'; const b = \`bytedance/seedance-2.5/\${x}\`; const c = "gpt-4o"; const d = 'claude-3-5-sonnet';`))
            .toEqual(['fal-ai/veo3.1', 'bytedance/seedance-2.5/', 'gpt-4o', 'claude-3-5-sonnet']);
        expect(modelIdsIn(`// 'fal-ai/veo3.1' in a comment\nconst t = 'image/png'; const u = 'character-7'; const v = 'hello';`)).toEqual([]);
    });
});
