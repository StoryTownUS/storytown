/* Authorship Phase 1 step 2: the live app's changes → record entries (by id, grouped, loads ignored). */
import { describe, it, expect, beforeEach } from 'vitest';
import { Capture, GROUP_PAUSE_MS } from '@/lib/authorship/app/capture';
import type { ProjectLike } from '@/lib/authorship/app/capture';
import type { RecordInput } from '@/lib/authorship/app/keeper';
import { runAsAd, currentActor, currentCause } from '@/lib/authorship/app/actor';

let t = 1_000_000;
let out: { pid: string; input: RecordInput }[] = [];
let seq = 10;
const cap = () => new Capture({
    record: async (pid, input) => { out.push({ pid, input }); return { seq: seq++ }; },
    now: () => t, actor: currentActor, cause: currentCause,
});
const types = () => out.map(o => o.input.type);
const shot = (id: string, extra: Record<string, unknown> = {}) => ({ id, sceneId: 'sc1', order: 0, action: 'Maya waits', prompt: 'close on Maya', status: 'draft', imageHistory: [], ...extra });
const proj = (over: Partial<ProjectLike> = {}, updatedAt = 1): ProjectLike => ({
    id: 'p1', updatedAt, name: 'Maya', logline: 'a call', scenes: [{ id: 'sc1', heading: 'INT. KITCHEN' }],
    shotRows: [shot('s1'), shot('s2', { order: 1 })], bibleEntities: [{ id: 'b1', type: 'character', name: 'Maya' }], binAssets: [], ...over,
});

beforeEach(() => { out = []; t = 1_000_000; seq = 10; });

describe('authorship capture', () => {
    it('opening a project, and housekeeping that does not move updatedAt, record nothing', () => {
        const c = cap();
        c.projectChanged(proj());
        c.projectChanged(proj({ bibleEntities: [{ id: 'b1', type: 'character', name: 'Maya relinked' }] }, 1));
        c.flush(true);
        expect(out).toEqual([]);
    });

    it('a different project is a load, not a decision', () => {
        const c = cap();
        c.projectChanged(proj());
        c.projectChanged({ ...proj({}, 99), id: 'p2' });
        c.flush(true);
        expect(out).toEqual([]);
    });

    it('typing in a shot = ONE entry per 60 s pause; the prompt is its own choice', () => {
        const c = cap();
        c.projectChanged(proj());
        for (let i = 1; i <= 5; i++) { t += 1000; c.projectChanged(proj({ shotRows: [shot('s1', { action: 'Maya waits' + '.'.repeat(i) }), shot('s2', { order: 1 })] }, 1 + i)); }
        c.flush();
        expect(out).toEqual([]); // still typing
        t += GROUP_PAUSE_MS;
        c.flush();
        expect(types()).toEqual(['visualize.shot_changed']);
        t += 1000;
        c.projectChanged(proj({ shotRows: [shot('s1', { action: 'Maya waits.....', prompt: 'wide on Maya' }), shot('s2', { order: 1 })] }, 50));
        c.flush(true);
        expect(types()).toEqual(['visualize.shot_changed', 'direct.prompt_changed']);
        expect(out[1].input.w).toBe('choice');
        expect(out[1].input.refs?.[0]).toMatchObject({ role: 'shot', id: 's1', content: { kind: 'text', value: 'wide on Maya' } });
    });

    it('takes: a new one lands, a pick is a big decision, a removed one is a reject — identity by id', () => {
        const c = cap();
        const t1 = { url: 'cas:a', generatedAt: 111, provider: 'fal', recipe: { model: 'FLUX.2 [pro]' } };
        const t2 = { url: 'cas:b', generatedAt: 222, provider: 'fal', recipe: { model: 'FLUX.2 [pro]' } };
        c.projectChanged(proj({ shotRows: [shot('s1', { imageHistory: [t1] }), shot('s2', { order: 1 })] }));
        c.projectChanged(proj({ shotRows: [shot('s1', { imageHistory: [t1, t2], activeImageVersion: 1 }), shot('s2', { order: 1 })] }, 2));
        c.projectChanged(proj({ shotRows: [shot('s1', { imageHistory: [t1, t2], activeImageVersion: 0 }), shot('s2', { order: 1 })] }, 3));
        c.projectChanged(proj({ shotRows: [shot('s1', { imageHistory: [t1], activeImageVersion: 0 }), shot('s2', { order: 1 })] }, 4));
        expect(types()).toEqual(['visualize.take_added', 'direct.take_chosen', 'direct.rejected']);
        expect(out[0].input.provider).toEqual({ name: 'fal', model: 'FLUX.2 [pro]' });
        expect(out[1].input).toMatchObject({ w: 'big', refs: [{ role: 'shot', id: 's1' }, { role: 'take', id: 's1#111' }] });
        expect(out[2].input.refs?.[1]).toEqual({ role: 'take', id: 's1#222' });
    });

    it('shots added, deleted, reordered and approved', () => {
        const c = cap();
        c.projectChanged(proj());
        c.projectChanged(proj({ shotRows: [shot('s2', { order: 0 }), shot('s1', { order: 1 })] }, 2));
        c.projectChanged(proj({ shotRows: [shot('s2', { order: 0, status: 'approved' }), shot('s1', { order: 1 }), shot('s3', { order: 2 })] }, 3));
        c.projectChanged(proj({ shotRows: [shot('s2', { order: 0, status: 'approved' }), shot('s3', { order: 1 })] }, 4));
        c.flush(true);
        expect(types().sort()).toEqual(['direct.kept', 'visualize.shot_added', 'visualize.shot_deleted', 'visualize.shots_reordered'].sort());
    });

    it('Keep selected (media.hiddenImageTakes) is the approval → direct.kept (storyboard-cleanup)', () => {
        const c = cap();
        c.projectChanged(proj({ shotRows: [shot('s1', { media: { imageVersions: ['a', 'b'] } })] }));
        c.projectChanged(proj({ shotRows: [shot('s1', { media: { imageRef: 'a', imageVersions: ['a', 'b'], hiddenImageTakes: ['b'] } })] }, 2));
        c.flush(true);
        expect(types()).toEqual(['direct.kept']);
    });

    it('Bible, story and imports; media made here is left to the AI receipt', () => {
        const c = cap();
        c.projectChanged(proj());
        c.projectChanged(proj({
            logline: 'a call at night',
            bibleEntities: [{ id: 'b1', type: 'character', name: 'Maya', description: 'nurse' }, { id: 'b2', type: 'location', name: 'Kitchen' }],
            binAssets: [{ id: 'a1', mediaKey: 'bin:1', contentHash: 'abc' }, { id: 'a2', mediaKey: 'bin:2', lineage: { recipe: { tool: 'x' } } }],
        }, 2));
        c.flush(true);
        expect(types().sort()).toEqual(['bible.added', 'bible.changed', 'media.imported', 'write.story_changed'].sort());
        const imp = out.find(o => o.input.type === 'media.imported')!;
        expect(imp.input.refs?.[0]).toEqual({ role: 'media', id: 'a1', content: { kind: 'hash', value: 'abc' } });
    });

    it('the screenplay: edits grouped into one save per pause; a load (older time) is ignored', () => {
        const c = cap();
        c.projectChanged(proj());
        const doc = (text: string, at: number) => ({ conceptId: 1, lastModifiedAt: at, lines: [{ text: 'INT. KITCHEN' }, { text }] });
        c.scriptChanged('p1', doc('Maya waits.', 100));
        c.scriptChanged('p1', doc('Maya waits by', 200));
        c.scriptChanged('p1', doc('Maya waits by the phone.', 300));
        c.scriptChanged('p1', doc('old copy', 50));
        c.scriptChanged('p1', doc('Maya waits by the phone. Rain.', 400));
        t += GROUP_PAUSE_MS;
        c.flush();
        expect(types()).toEqual(['write.script_saved']);
        expect(out[0].input.refs?.[0].content?.value).toBe('INT. KITCHEN\nMaya waits by the phone. Rain.');
        expect(out[0].input.w).toBe('big');
    });

    it('what the AD does is marked by: "ad" and linked to the creator\'s request', async () => {
        const c = cap();
        c.projectChanged(proj());
        const ask = await c.askedAd('p1', 'make shot 1 wider');
        await runAsAd(async () => {
            c.projectChanged(proj({ shotRows: [shot('s1', { action: 'Wide: Maya waits' }), shot('s2', { order: 1 })] }, 2));
            c.flush(true);
        }, ask);
        c.projectChanged(proj({ shotRows: [shot('s1', { action: 'Wide: Maya waits' }), shot('s2', { order: 1, action: 'mine' })] }, 3));
        c.flush(true);
        expect(out.map(o => [o.input.type, o.input.by, o.input.cause ?? null])).toEqual([
            ['ai.asked', 'you', null],
            ['visualize.shot_changed', 'ad', ask],
            ['visualize.shot_changed', 'you', null],
        ]);
    });

    it('an AI result carries maker, official model name and the maker\'s generation id', () => {
        const c = cap();
        c.aiReceived('p1', { channel: 'video', provider: 'fal', model: 'LTX-2.3 Pro', generationId: 'req-123' });
        expect(out[0].input).toMatchObject({ type: 'ai.received', provider: { name: 'fal', model: 'LTX-2.3 Pro', generationId: 'req-123' } });
    });
});
