// @vitest-environment jsdom
/* LOCK (owner 2026-11-16, S25 → option A): the Storyboard card is a PACKAGE Muybridge cooks. The picked video model
   decides what it can take; what it can't take is SHOWN and ACCEPTED before anything is made — never silently dropped.
   ONE plan (lib/shot-video-plan): uses / skips with plain reasons; the request is read ONLY from plan.uses; the skip-ask
   shows in every approval mode; a missing first frame is a plain stop. No paid call: nothing here reaches route() — the
   "sender" below stands in for the runner's send and records whether it was reached. */
import { describe, it, expect, vi } from 'vitest';
import { createProject, createScene, createShotRow, type BibleEntity, type Project, type TechLine } from '@/lib/schema';
import type { ModelCapability } from '@/lib/capability-map';
import { MENU_MODELS } from '@/lib/menu-models';
import { buildShotPackage } from '@/lib/shot-package';
import { videoPlanOf, videoPlanForRow, videoRequestOfPlan, acceptPlan, skipAskWords, planLine, packageItemIds, type PlanContext } from '@/lib/shot-video-plan';

const ent = (id: string, name: string, type: BibleEntity['type'], pic?: string, extra: Partial<BibleEntity> = {}): BibleEntity =>
    ({ id, type, name, description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, ...(pic ? { media: { imageRef: pic } } : {}), ...extra } as BibleEntity);
const tl = (id: string, kind: TechLine['kind'], text: string, speaker: string | undefined, presence: TechLine['presence']): TechLine =>
    ({ id, kind, text, ...(speaker ? { speaker } : {}), sourceLineIds: [], presence });

/** The stand-in recorded read: a shot with a selected picture, a present person with a picture (Teresa), a person only
 *  in a PHOTO (Amanda, with her own card picture), a line read, a location with a 3D set (+ its made view). */
function seed(opts: { shotPicture?: boolean } = {}): { p: Project; ctx: Omit<PlanContext, 'startFrom' | 'pick' | 'models' | 'refPlan'> } {
    const p = createProject('S25');
    const sc = createScene('INT. KITCHEN - NIGHT', 0); sc.id = 'sc1';
    sc.techLines = [
        tl('tl-1', 'action', 'Teresa stares at the wedding photo.', undefined, { teresa: 'present', amanda: 'photo' }),
        tl('tl-2', 'dialogue', 'Where were you?', 'teresa', { teresa: 'present' }),
    ];
    p.scenes = [sc];
    p.bibleEntities = [
        ent('teresa', 'Teresa', 'character', 'bible-img:teresa'),
        ent('amanda', 'Amanda', 'character', 'bible-img:amanda'),
        ent('kitchen', 'Kitchen', 'location', 'bible-img:kitchen', { set3d: { status: 'ready', builtFrom: 'main', startedAt: 0 } } as Partial<BibleEntity>),
        ent('photo', 'wedding photo', 'object', 'bible-img:photo'),
    ];
    p.shotRows = [createShotRow('sc1', 0, 'Teresa stares', { id: 'sr-1a', techLineIds: ['tl-1', 'tl-2'], techLineId: 'tl-1', locationId: 'kitchen', movement: 'dolly in',
        ...(opts.shotPicture === false ? {} : { media: { imageRef: 'shot-img:1a' } }) } as never)];
    p.lineReads = [{ id: 'lr-1', techLineId: 'tl-2', sceneId: 'sc1', speakerId: 'teresa', lineText: 'Where were you?', voiceId: 'Rachel', mediaKey: 'line-read:1', words: 'Where were you?', createdAt: 1 } as never];
    p.lineReadPick = { 'tl-2': 'lr-1' };
    return { p, ctx: { shotName: 'Storyboard Shot 1A', bible: p.bibleEntities, setViewKey: 'shot-bg:set-view', seconds: 5, ...(opts.shotPicture === false ? {} : { firstKey: 'shot-img:1a' }) } };
}
const pkgOf = (p: Project) => buildShotPackage(p.shotRows![0], p, []);

// (a) a model that takes a first frame only (no references, no sound) — a real grid row and a stand-in
const FIRST_ONLY = { manifestId: 'test-first', modelId: 'm', name: 'First Only', provider: 'fal', keyNeeded: 'fal', sources: [], verified: '',
    jobs: [{ job: 'image-to-video', inputs: ['image', 'text?'], output: 'video' }] } as unknown as ModelCapability;
// (b) a model that takes references + sound (no fal model has both on a card job today — see the grid table)
const REFS_AUDIO = { manifestId: 'test-all', modelId: 'm', name: 'Takes All', provider: 'fal', keyNeeded: 'fal', sources: [], verified: '',
    jobs: [{ job: 'image-to-video', inputs: ['image', 'text?'], output: 'video' }, { job: 'text-to-video', inputs: ['text'], output: 'video' },
        { job: 'audio-to-video', inputs: ['audio', 'image?', 'text?'], output: 'video' }] } as unknown as ModelCapability;
const MODELS = [FIRST_ONLY, REFS_AUDIO];
const refPlan = (manifestId: string) => (manifestId === 'test-all' ? { takes: true, max: 9 } : { takes: false, max: 0 });

describe('S25 — the shot video plan (uses / skips)', () => {
    it('(a) first frame only: uses first frame + words + camera move; skips the line read — the Bible pictures are not this tool (VIDEO-J2)', () => {
        const { p, ctx } = seed();
        const plan = videoPlanOf(pkgOf(p), { ...ctx, startFrom: 'first-frame', pick: 'test-first|m', models: MODELS, refPlan });
        expect(plan.stop).toBeUndefined();
        expect(plan.job).toBe('image-to-video');
        expect(plan.uses.map((u) => u.kind)).toEqual(['first-frame', 'words', 'camera', 'length']);
        expect(plan.uses.find((u) => u.kind === 'camera')!.label).toBe('camera move (dolly in)');
        expect(plan.skips.map((s) => s.label)).toEqual(["Teresa's line read"]);
        for (const s of plan.skips) expect(s.why, s.label).toMatch(/\w/);
        expect(plan.skips.find((s) => s.kind === 'line-read')!.why).toBe("First Only can't take sound — the line read is skipped");
        expect(skipAskWords(plan)).toBe("First Only will skip: Teresa's line read. Make it anyway?");
        // the SAME answer from the real grid: Kling 2.6 takes a first frame, no references, no sound
        const real = videoPlanOf(pkgOf(p), { ...ctx, startFrom: 'first-frame', pick: 'fal-kling|kling-v2.6', models: MENU_MODELS });
        expect(real.uses.map((u) => u.kind)).toEqual(['first-frame', 'words', 'camera', 'length']);
        expect(real.skips.map((s) => s.kind)).toEqual(['line-read']);
        // plain words, never ids
        expect(planLine(real)).not.toMatch(/teresa\b|tl-|sr-|bible-img|shot-img|line-read:/);
    });

    it('(b) references + sound: uses them all, skips none (Ingredients and First frame)', () => {
        const { p, ctx } = seed();
        const ing = videoPlanOf(pkgOf(p), { ...ctx, startFrom: 'ingredients', pick: 'test-all|m', models: MODELS, refPlan });
        expect(ing.job).toBe('audio-to-video');
        expect(ing.skips).toEqual([]);
        expect(ing.uses.map((u) => u.kind)).toEqual(['person', 'location', 'set', 'prop', 'line-read', 'words', 'camera', 'length']);
        expect(skipAskWords(ing)).toBeNull();
        const ff = videoPlanOf(pkgOf(p), { ...ctx, startFrom: 'first-frame', pick: 'test-all|m', models: MODELS, refPlan });
        expect(ff.skips).toEqual([]);
        // VIDEO-J2: First frame = ONLY the picture (+ the sound, words): no Bible picture even on an engine that takes them
        expect(ff.uses.map((u) => u.kind)).toEqual(['first-frame', 'line-read', 'words', 'camera', 'length']);
    });

    it('(c) the request built = plan.uses exactly (nothing more, nothing less)', () => {
        const { p, ctx } = seed();
        for (const pick of ['test-first|m', 'test-all|m']) for (const startFrom of ['first-frame', 'ingredients'] as const) {
            const plan = videoPlanOf(pkgOf(p), { ...ctx, startFrom, pick, models: MODELS, refPlan });
            const req = videoRequestOfPlan(plan);
            const keyOf = (k: string) => plan.uses.find((u) => u.kind === k)?.key;
            expect(req.firstKey).toBe(keyOf('first-frame'));
            expect(req.audioKey).toBe(keyOf('line-read'));
            expect(req.refs.map((r) => r.key)).toEqual(plan.uses.filter((u) => ['person', 'location', 'set', 'prop'].includes(u.kind)).map((u) => u.key));
            expect(req.job).toBe(plan.job);
            expect(req.words).toBe('Teresa stares at the wedding photo. Where were you? Camera: dolly in.');
            // every package item is used or skipped (R12, same rule as the shelf)
            const said = new Set([...plan.uses, ...plan.skips].map((x) => `${x.kind}:${x.id ?? ''}`));
            expect(packageItemIds(pkgOf(p), startFrom).filter((k) => !said.has(k))).toEqual([]);
        }
    });

    it('(d) the skip-ask shows even with Approval Off; nothing is sent before accept; once per shot+model+package', async () => {
        const { p, ctx } = seed();
        const { useADSettingsStore } = await import('@/stores/ad-settings-store');
        useADSettingsStore.getState().setApprovalMode(p.id, 'off');
        expect(useADSettingsStore.getState().approvalByProject[p.id]).toBe('off');
        const plan = videoPlanOf(pkgOf(p), { ...ctx, startFrom: 'first-frame', pick: 'test-first|m', models: MODELS, refPlan });
        const order: string[] = [];
        const send = vi.fn(() => order.push('send'));
        const run = async (accepted: string | undefined, answer: boolean) => {
            const g = await acceptPlan(plan, accepted, async (q) => { order.push(`ask:${q}`); return answer; });
            if (g.ok) send();
            return g;
        };
        const no = await run(undefined, false);
        expect(no.ok).toBe(false);
        expect(send).not.toHaveBeenCalled();
        expect(!no.ok && no.error).toMatch(/Nothing was sent/);
        const yes = await run(undefined, true);
        expect(order[order.length - 2]).toMatch(/^ask:First Only will skip:/);
        expect(order[order.length - 1]).toBe('send');
        // accepted once → the same plan doesn't ask again; a changed package / model asks again
        const sig = yes.ok ? yes.accepted : undefined;
        expect(sig).toBe(plan.signature);
        order.length = 0;
        await run(sig, true);
        expect(order).toEqual(['send']);
        const other = videoPlanOf(pkgOf(p), { ...ctx, startFrom: 'ingredients', pick: 'test-first|m', models: MODELS, refPlan });
        expect(other.signature).not.toBe(sig);
    });

    it('(e) a photo-only person is never in uses as a person (she rides only in the photo prop)', () => {
        const { p, ctx } = seed();
        for (const pick of ['test-first|m', 'test-all|m']) for (const startFrom of ['first-frame', 'ingredients'] as const) {
            const plan = videoPlanOf(pkgOf(p), { ...ctx, startFrom, pick, models: MODELS, refPlan });
            expect([...plan.uses, ...plan.skips].filter((u) => u.kind === 'person').map((u) => u.id)).toEqual(startFrom === 'ingredients' ? ['teresa'] : []);
            expect(plan.uses.some((u) => u.id === 'amanda')).toBe(false);
        }
    });

    it('(f) a missing first frame in First frame mode → a plain stop with the fix; no ask, no send', async () => {
        const { p, ctx } = seed({ shotPicture: false });
        const plan = videoPlanOf(pkgOf(p), { ...ctx, startFrom: 'first-frame', pick: 'test-all|m', models: MODELS, refPlan });
        expect(plan.stop?.message).toMatch(/^Storyboard Shot 1A has no picture yet.*Make the picture for Shot 1A first.*Nothing was sent\.$/);
        expect(plan.stop?.fix).toEqual({ label: 'Make the picture for Shot 1A', shotId: 'sr-1a' });
        const ask = vi.fn(async () => true);
        const g = await acceptPlan(plan, undefined, ask);
        expect(g.ok).toBe(false);
        expect(ask).not.toHaveBeenCalled();
        // Ingredients needs no first frame
        expect(videoPlanOf(pkgOf(p), { ...ctx, startFrom: 'ingredients', pick: 'test-all|m', models: MODELS, refPlan }).stop).toBeUndefined();
    });

    it('a present person with no card picture is listed as skipped (never a random face)', () => {
        const { p, ctx } = seed();
        p.bibleEntities = p.bibleEntities.map((e) => (e.id === 'teresa' ? { ...e, media: undefined } : e));
        const plan = videoPlanForRow(p.shotRows![0], p, [], { ...ctx, startFrom: 'ingredients', pick: 'test-all|m', models: MODELS, refPlan });
        const t = plan.skips.find((s) => s.kind === 'person')!;
        expect(t.label).toBe("Teresa's picture");
        expect(t.why).toMatch(/no picture on the Story Bible card — no face is invented/);
        expect(plan.uses.some((u) => u.kind === 'person')).toBe(false);
    });
});

describe('S25 — the AD door (makeSegment): one action, two doors', () => {
    it('the ask card lists Uses / Skips in plain words; a shot with no picture is refused before any card', async () => {
        const { useProjectStore } = await import('@/stores/project-store');
        const { useSegments } = await import('@/stores/segment-store');
        const { makeSegment, planPrecheck } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const { p } = seed();
        useProjectStore.setState({ project: p as never });
        const seg = { id: 'seg-s25', timelineId: 'tl', trackId: 'v1', start: 0, duration: 5, job: 'image-to-video', source: { kind: 'words' },
            prompt: '', status: 'empty', createdAt: 0, updatedAt: 0, firstKey: 'shot-img:1a', modelPick: 'fal-kling|kling-v2.6' } as never;
        useSegments.setState({ segments: [seg] } as never);
        expect(await planPrecheck({ segmentId: 'seg-s25' })).toBeNull();
        const q = makeSegment.ask!({ segmentId: 'seg-s25' });
        expect(q).toBe("Make Shot A with Kling 2.6 Pro? Starts from first frame (1A's picture). Uses: first frame (1A's picture), the action words, camera move (dolly in) and 5 s. Skips: Teresa's line read (Kling 2.6 Pro can't take sound — the line read is skipped). Before you make this video: 1A: The lengths are more than half a second apart: shot 3 s, clip 5 s. Wait: usually a few minutes. Go ahead anyway?"); // shot plan Step 9: its open warning; GUARD Q2 (KC12-3): the wait line
        expect(q).not.toMatch(/seg-s25|sr-1a|tl-2|bible-img|shot-img|\$/);
        // a storyboard shot with NO picture, linked by id: First frame → a plain stop before any card; Ingredients → its plan
        useProjectStore.setState({ project: { ...p, shotRows: p.shotRows!.map((r) => ({ ...r, media: undefined })) } as never });
        useSegments.setState({ segments: [{ ...(seg as object), firstKey: undefined, job: 'text-to-video', shotRowId: 'sr-1a' }] } as never);
        expect(await planPrecheck({ segmentId: 'seg-s25', startFrom: 'first-frame' })).toMatch(/has no picture yet.*Make the picture for Shot 1A first.*Nothing was sent\.$/);
        // VIDEO-J2: Kling 2.6 has no Ingredients tool → a plain stop; an engine tagged Ingredients makes its plan
        expect(await planPrecheck({ segmentId: 'seg-s25', startFrom: 'ingredients' })).toBe("Kling 2.6 Pro can't use Ingredients — pick First frame or another engine. Nothing was sent.");
        useSegments.setState({ segments: [{ ...(seg as object), firstKey: undefined, job: 'text-to-video', shotRowId: 'sr-1a', modelPick: 'fal-kling-v4|kling-v4' }] } as never);
        expect(await planPrecheck({ segmentId: 'seg-s25', startFrom: 'ingredients' })).toBeNull();
        expect(makeSegment.ask!({ segmentId: 'seg-s25' })).toMatch(/Starts from ingredients\. Uses: Teresa's picture, the place \(Kitchen\), .*the action words, camera move \(dolly in\) and 5 s\./);
    });

    it('S25 polish: the approved card that SHOWED this plan is the skip acceptance — no second ask; Off / a changed plan asks once', async () => {
        const { useProjectStore } = await import('@/stores/project-store');
        const { useSegments } = await import('@/stores/segment-store');
        const { makeSegment, planPrecheck, cardAcceptedPlan } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const { segmentVideoPlan } = await import('@/components/vpb/ltx/shot-video-plan-now');
        const { effectivePick } = await import('@/components/vpb/ltx/segment-provider-pick');
        const { p } = seed();
        useProjectStore.setState({ project: p as never });
        const seg = { id: 'seg-s25b', timelineId: 'tl', trackId: 'v1', start: 0, duration: 5, job: 'image-to-video', source: { kind: 'words' },
            prompt: '', status: 'empty', createdAt: 0, updatedAt: 0, firstKey: 'shot-img:1a', modelPick: 'fal-kling|kling-v2.6' } as never;
        useSegments.setState({ segments: [seg] } as never);
        const livePlan = () => { const s = useSegments.getState().segments[0]; return segmentVideoPlan(s, effectivePick(s))!; };
        const asks: string[] = [];
        const gate = (accepted: string | undefined) => acceptPlan(livePlan(), accepted, async (q) => { asks.push(q); return true; });

        // Approval Off: no card was shown → no card words reach the run → the runner's skip-ask shows (once)
        expect(await planPrecheck({ segmentId: 'seg-s25b' })).toBeNull();
        expect(cardAcceptedPlan('seg-s25b', undefined)).toBeUndefined();
        await gate(undefined);
        expect(asks).toHaveLength(1);

        // the card listed Uses / Skips and the director pressed Go ahead on it (the executor adds the Engine line)
        asks.length = 0;
        const q = makeSegment.ask!({ segmentId: 'seg-s25b' });
        expect(q).toMatch(/Skips: /);
        const accepted = cardAcceptedPlan('seg-s25b', `${q} Engine: Kling 2.6 Pro · fal.`);
        expect(accepted).toBe(livePlan().signature);
        expect(await gate(accepted)).toEqual({ ok: true });
        expect(asks).toEqual([]);
        // a different card (another shot's / an older one) is not this plan's acceptance
        expect(cardAcceptedPlan('seg-s25b', 'Make Shot B with Veo? Go ahead?')).toBeUndefined();

        // the plan changed since the card (another engine) → the shown signature no longer matches → asked once
        useSegments.setState({ segments: [{ ...(seg as object), modelPick: 'fal-kling-v4|kling-v4', startFrom: 'first-frame' }] } as never);
        const g2 = await gate(accepted);
        expect(asks, JSON.stringify({ g2, stop: livePlan().stop })).toHaveLength(1);
        expect(asks[0]).toMatch(/will skip: .*Make it anyway\?$/);
    });
});
