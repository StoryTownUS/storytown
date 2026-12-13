/**
 * Studio Bridge — the generated board + the key-bag lock (owner rule 2026-11-05: one door, one list).
 *
 * 1. BOARD.md (src/lib/studio-bridge/BOARD.md) is GENERATED from the manifests: per key → what it
 *    runs (proven / not proven yet), per job → which keys can run it, plus the free on-device tools.
 *    This test fails when the board is stale. Rebuild it:  UPDATE_BOARD=1 npx vitest run bridge-board
 * 2. Every manifest's key field must reach the server key bag (CLIENT_KEY_TO_ENV) — a key the bag
 *    drops is a key the Bridge can never use (the World Labs bug, t_11469acb).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import path from 'path';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { CAPABILITY_CATEGORY, type Capability } from '@/lib/studio-bridge/types';
import { allKeyKinds, accessFor, missingKeyMessage, heldKeyKinds, canRun } from '@/lib/studio-bridge/key-access';
import { LOCAL_TOOLS } from '@/lib/studio-bridge/local-tools';
import { buildKeyBag } from '@/lib/ai/key-bag';

const BOARD = path.resolve(__dirname, '../lib/studio-bridge/BOARD.md');

const JOB_NAMES: Partial<Record<Capability, string>> = {
    'llm-chat': 'Writing / thinking', 'llm-vision': 'Reading pictures',
    'text-to-image': 'Text → picture', 'image-edit': 'Picture edit', 'instruct-edit': 'Edit by instruction',
    'character-composite': 'Put characters in a picture', 'character-angle': 'New camera angle',
    'inpaint': 'Paint inside a mask', 'outpaint': 'Expand picture', 'relight': 'Relight',
    'upscale': 'Upscale', 'remove-background': 'Cut out',
    'text-to-video': 'Text → video', 'image-to-video': 'Picture → video', 'video-to-video': 'Video → video',
    'video-conditioning': '3D blocking → video', 'extend-video': 'Extend video', 'motion-control': 'Motion control',
    'keyframed-start-end': 'Start + end frame', 'keyframed-multi': 'Many keyframes', 'audio-to-video': 'Sound → video',
    'prompt-rewrite': 'Maker prompt rewrite',
    'text-to-speech': 'Voice', 'voice-clone': 'Voice clone', 'sound-effects': 'Sound effects', 'music-generation': 'Music',
    'lipsync': 'Lip-sync', 'performance-transfer': 'Performance transfer', '3d-world': '3D world',
    'reference-search': 'Reference search',
};

function renderBoard(): string {
    const live = PROVIDERS.filter(m => !m.comingSoon);
    const kinds = allKeyKinds();
    const caps = Object.keys(CAPABILITY_CATEGORY) as Capability[];
    // A job a manifest does = its own capabilities OR a model's ability tag (TOOLS-G2a: upscale / refine / finish-draft
    // sit on the model, the manifest says 'video-to-video'). Reading only the manifest showed upscale-video "proven: none"
    // although SeedVR2 (wireVerified) runs it.
    const does = (m: (typeof live)[number], c: Capability) => m.capabilities.includes(c) || m.models.some(x => (x.capabilities as readonly string[] | undefined)?.includes(c));
    const out: string[] = [];
    out.push('# Studio Bridge board — GENERATED, do not edit');
    out.push('');
    out.push('Built from the manifests by `src/__tests__/bridge-board.test.ts`. Rebuild: `UPDATE_BOARD=1 npx vitest run bridge-board`.');
    out.push('✅ = proven by a real run (route() uses it) · ⏳ = written, not proven yet (route() skips it) · ✖ = retired by the maker (never offered, refused if named).');
    out.push('');
    out.push('## Per key — what it runs');
    out.push('');
    out.push('| Key | Jobs | Engines |');
    out.push('|---|---|---|');
    for (const k of kinds) {
        const ms = live.filter(m => m.auth.clientField === k.clientField);
        const jobs = caps.filter(c => ms.some(m => does(m, c)))
            .map(c => `${JOB_NAMES[c] ?? c}${ms.some(m => m.wireVerified && does(m, c)) ? ' ✅' : ' ⏳'}`);
        // A maker-retired door (retiringAt) stays on the board, marked with its date — never silently dropped.
        const engines = ms.map(m => `${m.name}${m.retiringAt ? ` ✖ retired by the maker ${m.retiringAt.slice(0, 10)}` : m.wireVerified ? '' : ' ⏳'}`);
        out.push(`| ${k.label}${k.local ? ' (your computer)' : ''} \`${k.clientField}\` | ${jobs.join(', ') || '—'} | ${engines.join('; ')} |`);
    }
    out.push('');
    out.push('## Per job — which keys can run it');
    out.push('');
    out.push('| Job | Proven keys | Not proven yet | Free on your computer |');
    out.push('|---|---|---|---|');
    for (const c of caps) {
        const ms = live.filter(m => does(m, c));
        const lbl = (f: string) => kinds.find(k => k.clientField === f)?.label ?? f;
        const ok = [...new Set(ms.filter(m => m.wireVerified).map(m => lbl(m.auth.clientField)))];
        const not = [...new Set(ms.filter(m => !m.wireVerified).map(m => lbl(m.auth.clientField)))].filter(x => !ok.includes(x));
        const dev = LOCAL_TOOLS.filter(t => t.capability === c).map(t => t.tool);
        out.push(`| ${JOB_NAMES[c] ?? c} | ${ok.join(', ') || '**none**'} | ${not.join(', ') || '—'} | ${dev.join(', ') || '—'} |`);
    }
    out.push('');
    // GUIDE FRAMES (owner GO 2026-12-09): each model's own guide-frame ability (ModelSpec.guideFrames) — the owner's map.
    out.push('## Guide frames on a video edit');
    out.push('');
    out.push('| Engine | Model | Guide frames |');
    out.push('|---|---|---|');
    for (const m of live) for (const x of m.models) {
        const g = x.guideFrames;
        if (!g) continue;
        out.push(`| ${m.name} | ${x.name} | ${g.kind === 'pinned' ? `pinned at exact frames, up to ${g.max}${g.excludes ? ` (not with \`${g.excludes}\`)` : ''}` : `Start + End only (\`${g.start}\` / \`${g.end}\`)`} |`);
    }
    out.push('');
    out.push('## Free tools on your computer (no key, nothing leaves the browser)');
    out.push('');
    out.push('| Tool | Model | Licence |');
    out.push('|---|---|---|');
    for (const t of LOCAL_TOOLS) out.push(`| ${t.tool} | ${t.model} | ${t.licence} |`);
    out.push('');
    return out.join('\n');
}

describe('Studio Bridge board', () => {
    it('BOARD.md matches the manifests', () => {
        const fresh = renderBoard();
        if (process.env.UPDATE_BOARD === '1') writeFileSync(BOARD, fresh);
        const saved = existsSync(BOARD) ? readFileSync(BOARD, 'utf8') : '';
        expect(saved, 'BOARD.md is stale — run UPDATE_BOARD=1 npx vitest run bridge-board').toBe(fresh);
    });

    it('every manifest key field reaches the server key bag', () => {
        const dropped = allKeyKinds()
            .filter(k => !k.local)
            .filter(k => buildKeyBag({ [k.clientField]: 'test-value-123' })[k.envVar] !== 'test-value-123')
            .map(k => `${k.clientField} → ${k.envVar}`);
        expect(dropped, 'add these to CLIENT_KEY_TO_ENV in src/lib/ai/key-bag.ts').toEqual([]);
    });
});

describe('What can my keys run (key-access)', () => {
    it('no keys → nothing runs, and the message names real keys', () => {
        expect(canRun('llm-chat', {})).toBe(false);
        expect(heldKeyKinds({})).toEqual([]);
        expect(missingKeyMessage('llm-chat', {})).toMatch(/^Add a key from .+ to do this\.$/);
    });

    it('a fal key alone runs writing and pictures through the Bridge', () => {
        const bag = buildKeyBag({ falKey: 'fal-test' });
        expect(canRun('llm-chat', bag)).toBe(true);
        expect(canRun('text-to-image', bag)).toBe(true);
        expect(missingKeyMessage('text-to-image', bag)).toBe('');
        expect(heldKeyKinds(bag).map(k => k.clientField)).toContain('falKey');
    });

    it('an OpenRouter key alone counts as a held key and runs writing', () => {
        const bag = buildKeyBag({ openrouterKey: 'sk-or-test' });
        expect(heldKeyKinds(bag).map(k => k.clientField)).toContain('openrouterKey');
        expect(canRun('llm-chat', bag)).toBe(true);
    });

    it('cut-out lists the free on-device tool', () => {
        expect(accessFor('remove-background', {}).onDevice.map(t => t.id)).toContain('local-cut-out');
    });
});
