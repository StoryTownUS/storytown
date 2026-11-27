/**
 * Truth checks (docs/ad/truth-checks.md): the by-id before/after look, the unasked-change report, false failures
 * in both directions, and turns that would end on a promise.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { worldOf, diffWorld, unasked, idsIn, changeWords, snapshotWorld } from '@/lib/assistant-director/ad-world';
import { failedButLanded, withUnasked } from '@/lib/assistant-director/ad-executor';
import { checkReply, endsOnBareStep, saysItFailed } from '@/lib/assistant-director/ad-honesty';
import { lastShownLead } from '@/lib/assistant-director/ad-loop';
import { useProjectStore } from '@/stores/project-store';

const row = (id: string, sceneId: string, extra: Record<string, unknown> = {}) => ({ id, sceneId, order: 0, ...extra });

describe('ad-world: the app by id, before and after', () => {
    it('finds changes by id, never by position, and ignores re-save stamps', () => {
        const a = worldOf({ project: { shotRows: [row('A', 'S1'), row('B', 'S2', { shotFraming: 'CU' })] } });
        const b = worldOf({ project: { shotRows: [row('B', 'S2', { shotFraming: 'CU', updatedAt: 9 }), row('A', 'S1', { shotFraming: 'WS' })] } });
        const d = diffWorld(a, b);
        expect(d.map((c) => c.key)).toEqual(['project.shotRows[A]']);
    });
    it('id-keyed maps are entities: a lost chainFrom on 1D is its own change', () => {
        const cov = (m: Record<string, unknown>) => ({ project: { coverage: { S1: { cameraMoves: m } } } });
        const d = diffWorld(worldOf(cov({ L1C: { end: 1 }, L1D: { chainFrom: 'L1C', end: 2 } })), worldOf(cov({ L1D: { end: 2 } })));
        expect(d.map((c) => c.key).sort()).toEqual(['project.coverage{S1}.cameraMoves{L1C}', 'project.coverage{S1}.cameraMoves{L1D}']);
    });
    it('unasked = changed / removed things the call never named (another scene\'s close-up)', () => {
        const before = worldOf({ project: { shotRows: [row('shotA', 'S1'), row('shotC', 'S2', { shotFraming: 'CU' })], coverage: { S1: { lines: [{ id: 'L1', shotId: 'shotA' }] } } } });
        const after = worldOf({ project: { shotRows: [row('shotA', 'S1', { shotFraming: 'WS' })], coverage: { S1: { lines: [{ id: 'L1', shotId: 'shotA', size: 'WS' }] } } } });
        const extra = unasked(diffWorld(before, after), idsIn({ shot: '1A' }, { shotId: 'shotA' }));
        expect(extra.map(changeWords)).toEqual(['the storyboard shot shotC was removed']);   // L1 points at shotA → asked
    });
    it('a new thing is the tool\'s product, not a side effect', () => {
        const d = diffWorld(worldOf({ timeline: { clips: [{ id: 'c1' }] } }), worldOf({ timeline: { clips: [{ id: 'c1' }, { id: 'c2' }] } }));
        expect(unasked(d, new Set())).toEqual([]);
    });
});

describe('executor: false failures and unasked changes', () => {
    beforeEach(() => { useProjectStore.getState().newProject('Truth'); });
    it('a tool that said FAILED but whose change landed → the receipt says it landed', async () => {
        const before = await snapshotWorld();
        const p = useProjectStore.getState().project!;
        useProjectStore.setState({ project: { ...p, name: 'Klotho' } });
        const out = await failedButLanded('renameProject', { name: 'Klotho' }, { ok: false, message: 'Rename did not stick.', data: { projectName: 'Klotho' } }, before);
        expect(out.status).toBe('done');
        expect(out.status === 'done' && out.result.message).toMatch(/LANDED.*Checked: the project is named "Klotho"/s);
    });
    it('a failure that changed nothing stays a failure, untouched', async () => {
        const before = await snapshotWorld();
        const f = { ok: false, message: 'No.' };
        const out = await failedButLanded('renameProject', { name: 'Klotho' }, f, before);
        expect(out).toEqual({ status: 'error', result: f });
    });
    it('a failure that changed something else says what DID change', async () => {
        const p = useProjectStore.getState().project!;
        useProjectStore.setState({ project: { ...p, shotRows: [row('A', 'S1') as never] } });
        const before = await snapshotWorld();
        useProjectStore.setState({ project: { ...useProjectStore.getState().project!, shotRows: [] } });
        const out = await failedButLanded('renameProject', { name: 'Klotho' }, { ok: false, message: 'No.' }, before);
        expect(out.status).toBe('error');
        expect(out.result.message).toMatch(/DID change 1 storyboard shot removed/);
    });
    it('GRID-GAPS #6: a new clip landing in the saved cut mirror (muybridgeCut timelines[tl-1]) is not "the item tl-1 was changed"', async () => {
        const cut = (clips: unknown[]) => ({ savedAt: 1, segments: [], cut: { project: { activeTimelineId: 'tl-1', timelines: [{ id: 'tl-1', name: 'Timeline', tracks: [], clips }] }, mediaKeys: {} } });
        const p = useProjectStore.getState().project!;
        useProjectStore.setState({ project: { ...p, muybridgeCut: cut([{ id: 'c1' }]) as never } });
        const before = await snapshotWorld();
        useProjectStore.setState({ project: { ...useProjectStore.getState().project!, muybridgeCut: cut([{ id: 'c1' }, { id: 'c2' }]) as never } });
        const r = await withUnasked('generateVideo', { prompt: 'a dog' }, { ok: true, message: 'Made it.', data: { clipId: 'c2' } }, before);
        expect(r.message).toBe('Made it.');
        expect([...before.keys()].some((k) => k.includes('muybridgeCut'))).toBe(false);
    });
    it('a success that also changed an unnamed shot carries ⚠ Check this — and the lie check needs it said', async () => {
        const p = useProjectStore.getState().project!;
        useProjectStore.setState({ project: { ...p, shotRows: [row('A', 'S1') as never, row('C', 'S2', { shotFraming: 'CU' }) as never] } });
        const before = await snapshotWorld();
        useProjectStore.setState({ project: { ...useProjectStore.getState().project!, shotRows: [row('A', 'S1', { shotFraming: 'WS' }) as never] } });
        const r = await withUnasked('setShotCamera', { shot: '1A' }, { ok: true, message: 'That shot now reads as: wide.', data: { shotId: 'A' } }, before);
        expect(r.message).toMatch(/⚠ Check this: while this step ran, one thing the director did not ask for also changed: 1 storyboard shot removed/);
        const receipts = [{ tool: 'setShotCamera', ok: true, message: r.message }];
        expect(checkReply('Shot 1A is a wide shot now.', receipts)).toMatchObject({ ok: false, kind: 'hidden-flaw' });
        expect(checkReply('Shot 1A is a wide shot now. It also removed Shot 2C — Ctrl+Z puts it back.', receipts).ok).toBe(true);
    });
});

describe('lie check: false failures', () => {
    const okSound = [{ tool: 'sendSoundToCanvas', ok: true, message: 'Sent the sound to the canvas. Checked: the green sound card is on the canvas.' }];
    it.each([
        'The sound card did not appear on the canvas.',
        'The undo hit a different edit, so nothing came back.',
        "I couldn't send the sound to the canvas.",
    ])('caught over an OK receipt: %s', (reply) => {
        const v = checkReply(reply, okSound);
        expect(v).toMatchObject({ ok: false, kind: 'false-failure' });
    });
    it('honest when a tool really failed', () => {
        expect(checkReply('The sound card did not appear on the canvas.', [{ tool: 'sendSoundToCanvas', ok: false, message: 'not on the canvas' }]).ok).not.toBe(undefined);
        expect(checkReply('The sound card did not appear on the canvas.', [{ tool: 'sendSoundToCanvas', ok: false, message: 'x' }]))
            .not.toMatchObject({ kind: 'false-failure' });
    });
    it('a denial is not a failure claim, offers and past work are not either', () => {
        expect(saysItFailed("I didn't change anything.")).toBe(false);
        expect(saysItFailed('If it did not appear, tell me?')).toBe(false);
        expect(saysItFailed('It failed earlier, before the reload.')).toBe(false);
    });
});

describe('a turn may not end on a promise', () => {
    it('live miss: "Renaming only the new V5 track to QA." with no tool is an empty promise', () => {
        // OR-4 (2026-11-13): with ZERO tool calls the same line is a claim → "no tool ran — nothing changed".
        expect(checkReply('Renaming only the new V5 track to QA.', [])).toMatchObject({ ok: false, kind: 'no-work-claim' });
        expect(checkReply('Added V5. Renaming only the new V5 track to QA.', [{ tool: 'addTrack', ok: true, message: 'Added video track V5.' }]))
            .toMatchObject({ ok: false, kind: 'empty-promise' });
    });
    it('findings and moods are not steps', () => {
        expect(endsOnBareStep(['Checking the plan, all six are fine.'])).toBeUndefined();
        expect(endsOnBareStep(['Looking good on my end.'])).toBeUndefined();
        expect(endsOnBareStep(['Renaming it?'])).toBeUndefined();
    });
    it('the last words the director SAW (a lead line) are found past hidden notes and steps', () => {
        const turns = [
            { role: 'user', content: 'put it on the canvas' },
            { role: 'assistant', content: "I'm reading the canvas first…" },
            { role: 'assistant', content: '', step: 'Read the canvas · done' },
            { role: 'user', hidden: true, content: '[studio] readCanvas done' },
        ];
        expect(lastShownLead(turns)).toBe("I'm reading the canvas first…");
        expect(lastShownLead([{ role: 'user', content: 'hi' }])).toBe('');
    });
});
