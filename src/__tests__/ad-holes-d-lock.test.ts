// @vitest-environment jsdom
/* AD HOLES round 3, group D (owner plan 2026-11-13): the AD vs the app, and paid calls nobody asked for.
   One guard per hole — each fails if the old cause comes back. Evidence: handoffs/ad-retest-step2-2026-11-13.md,
   "## Re-test after fixes (round 2)". */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import * as lookStep from '@/lib/assistant-director/ad-look-step';
import { endOnUser, projectLeftLine, NOT_A_PREFILL } from '@/lib/assistant-director/ad-send-order';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useSegments } from '@/stores/segment-store';
import { useMakeBox } from '@/stores/make-box-store';
import { useProjectStore } from '@/stores/project-store';
import { readMakeBox, makeBoxLines } from '@/lib/make-box/make-fill';
import { storyboardCardToSend } from '@/components/vpb/ltx/send-to-timeline-door';
import {
    registerCanvasPictureReader, registerCanvasDisconnector, registerCanvasEdgeReader,
    registerStoryboardPictures, registerShotTimelineSender,
} from '@/components/vpb/ltx/muybridge-handle';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
});
const run = (tool: string, args: Record<string, unknown>) => getADTool(tool)!.run(args);

describe('H-RT-16 no paid look from words — only the director\'s ask (the AD\'s tool call) or the Settings switch', () => {
    it('the look step has no word triggers left', () => {
        expect(Object.keys(lookStep).sort()).toEqual(['LOOK_MARK', 'dropClosingQuestion']);
    });

    it('no code path builds a bibleStatus look on its own (only the AD\'s parsed call reaches lookAtAll)', () => {
        const offenders = [...walk('src/lib'), ...walk('src/components'), ...walk('src/hooks')]
            .filter((f) => !f.includes('__tests__'))
            .filter((f) => /lookAtAll\s*:\s*['"`]/.test(readFileSync(f, 'utf8')));
        expect(offenders).toEqual([]);
        const loop = src('src/lib/assistant-director/ad-loop.ts');
        expect(loop).not.toMatch(/directorAsksToLook|replyGivesVerdict|lookCalls|runLook/);
    });

    it('a director asking "match? continuity?" and an AD verdict reply → no tool runs at all', async () => {
        const ran: string[] = [];
        const turns: ADLoopTurn[] = [{ role: 'user', content: "Do Rosie's Diner's walls match? Check the continuity of the pictures." }];
        let asked = 0;
        await runADLoop({
            askModel: async () => { asked++; return 'All four walls match the main picture — the continuity is consistent.'; },
            addTurn: (t) => { turns.push(t); if (t.step) ran.push(t.step); },
            onApproval: () => { ran.push('approval'); },
            onResult: () => { ran.push('result'); },
            getTurns: () => turns,
        });
        expect(asked).toBe(1);
        expect(turns.some((t) => t.hidden && t.content.includes(lookStep.LOOK_MARK))).toBe(false);
        expect(ran.filter((s) => /Story Bible|look/i.test(s))).toEqual([]);
    });
});

describe('H-RT-22 every writing call carries the brain picked in Settings', () => {
    it('the Prompt Composer (writeShotDescription → askWriter) and Enhance send `brain`', () => {
        expect(src('src/lib/shot-description/write.ts')).toMatch(/mode: 'shot-description'[\s\S]{0,120}brain: getSelectedBrain\(\)/);
        expect(src('src/components/vpb/ltx/use-segment-runner.ts')).toMatch(/'\/api\/enhance-shot-prompt'[\s\S]{0,160}brain: getSelectedBrain\(\)/);
    });

    it('a client call to any route that reads body.brain sends it (or goes through postWithKeys)', () => {
        const routes = walk('src/app/api').filter((f) => f.endsWith('route.ts') && /\bbody\.brain\b|\bbody as[\s\S]{0,40}brain/.test(readFileSync(f, 'utf8')))
            .map((f) => f.replace(/^src\/app\/api\//, '').replace(/\/route\.ts$/, ''));
        // ponytail: picture/vision analyzers send no LLM keys at all (a separate BYOK card), the chat surface passes the
        // brain the user picks per chat through extraBody, the legacy/vendor/dev pages are not product doors.
        const NOT_WRITING = /^src\/(_legacy|vendor|app\/dev)\/|^src\/hooks\/use-ai-chat\.ts$|^src\/components\/(PhotoUpload|ProjectAnchor|bible\/BibleStudio)\.tsx$/;
        const missing: string[] = [];
        for (const f of [...walk('src')].filter((x) => !x.includes('__tests__') && !x.startsWith('src/app/api/') && !NOT_WRITING.test(x))) {
            const text = readFileSync(f, 'utf8');
            for (const r of routes) {
                const re = new RegExp(`['"\`]/api/${r.replace(/[/-]/g, '\\$&')}['"\`?]`, 'g');
                let m: RegExpExecArray | null;
                while ((m = re.exec(text))) {
                    const after = text.slice(m.index, m.index + 900);
                    if (!/\bbrain\b|postWithKeys|llmKeysFromStore\(\)/.test(after)) missing.push(`${f} → /api/${r}`);
                }
            }
        }
        expect(missing).toEqual([]);
    });
});

describe('H-RT-20 unlinkShot: only the cable leaves — kind, engine, length and place stay; read back by the cable id', () => {
    afterEach(() => { registerCanvasPictureReader(null); registerCanvasDisconnector(null); registerCanvasEdgeReader(null); });

    it('cut first (the slot is still set when the cable goes), then the slot; a wire pass that re-derives the shot is put back', async () => {
        useSegments.setState({ segments: [{ id: 'seg-d', job: 'image-to-video', modelPick: 'comfyui|ltx-2.5-i2v', start: 52, duration: 3,
            firstKey: 'img:pic', pictureId: 'p1', trackId: 'v1', timelineId: 't1', status: 'idle', prompt: 'Shot D' } as never] });
        let cableIn = true;
        let firstKeyAtCut: string | undefined = 'unset';
        registerCanvasPictureReader(() => (cableIn
            ? { first: 'img:pic', more: [], keys: ['img:pic'], count: 1, dups: 0, firstNodeId: 'import-pic-9' }
            : { more: [], keys: [], count: 0, dups: 0 }));
        registerCanvasEdgeReader((s, t, id) => cableIn && s === 'import-pic-9' && t === 'segment-seg-d' && (!id || id === 'e-pic-9'));
        registerCanvasDisconnector(async () => {
            firstKeyAtCut = useSegments.getState().segments[0].firstKey;
            cableIn = false;
            // The canvas's wire pass, as seen live: no picture → Text to Video, engine dropped, box stretched.
            useSegments.getState().update('seg-d', { job: 'text-to-video', modelPick: undefined, duration: 5 } as never);
            return { ok: true, message: 'Cut the picture cable.', meaning: 'picture', edgeIds: ['e-pic-9'] };
        });
        const r = await run('unlinkShot', { segmentId: 'seg-d', what: 'picture' });
        expect(r.ok, r.message).toBe(true);
        expect(firstKeyAtCut).toBe('img:pic'); // the slot was NOT cleared before the cable went (that let it come back)
        const seg = useSegments.getState().segments[0];
        expect({ job: seg.job, modelPick: seg.modelPick, duration: seg.duration, start: seg.start })
            .toEqual({ job: 'image-to-video', modelPick: 'comfyui|ltx-2.5-i2v', duration: 3, start: 52 });
        expect(seg.jobPicked).toBe(true); // pinned: the next wire pass can't flip it either
        expect(seg.firstKey).toBeUndefined();
        expect(r.data).toMatchObject({ cutFrom: 'import-pic-9', edgeIds: ['e-pic-9'] });
        expect(r.message).toMatch(/still Image to Video/i);
    });

    it('a cable still on the live canvas (by its id) after the cut → loud, never "un-linked"', async () => {
        useSegments.setState({ segments: [{ id: 'seg-d', job: 'image-to-video', start: 0, duration: 5, trackId: 'v1', timelineId: 't1', status: 'idle', prompt: '' } as never] });
        registerCanvasPictureReader(() => ({ more: [], keys: [], count: 0, dups: 0, firstNodeId: 'import-pic-9' }));
        registerCanvasEdgeReader((_s, _t, id) => !id || id === 'e-pic-9');
        registerCanvasDisconnector(async () => ({ ok: true, message: 'cut', meaning: 'picture', edgeIds: ['e-pic-9'] }));
        const r = await run('unlinkShot', { segmentId: 'seg-d', what: 'picture' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/still shows the picture cable/);
    }, 5000);

    // owner GO 2026-11-14 supersedes the KIND half (LOCKS "Removed"): removing the picture goes back to the mode the
    // inputs ask for — on the SAME engine (shot-mode-follows-inputs-lock); length and place still stay.
    it('the hand door (timeline menu Unlink picture): the kind goes back, the engine and length stay', async () => {
        useSegments.setState({ segments: [{ id: 'seg-e', job: 'image-to-video', firstKey: 'img:x', modelPick: 'fal-kling-v4|kling-v4', start: 0, duration: 5, trackId: 'v1', timelineId: 't1', status: 'idle', prompt: '', source: { kind: 'words' } } as never] });
        const { unlinkPictureOfShot } = await import('@/components/vpb/ltx/muybridge-handle');
        expect(unlinkPictureOfShot('seg-e')).toBe('seg-e');
        expect(useSegments.getState().segments[0]).toMatchObject({ job: 'text-to-video', modelPick: 'fal-kling-v4|kling-v4', duration: 5, start: 0 });
        expect(useSegments.getState().segments[0].firstKey).toBeUndefined(); // really cleared (update merges patches)
    });
});

describe('H-RT-9 round 2: sendShotsToTimeline names the storyboard card from the SAME lookup that sent it', () => {
    afterEach(() => { registerStoryboardPictures(null); registerShotTimelineSender(null); });
    const pics = [{ id: 'shot-7', key: 'img:3b', rowId: 'sr-02fd1e5b-6c2' }];
    const rows = [{ id: 'sr-02fd1e5b-6c2', beatLabel: '3B' }];

    it('the saved canvas id "shotrow-<row id>" names the same card', () => {
        expect(storyboardCardToSend('shotrow-sr-02fd1e5b-6c2', pics, rows)).toEqual({ key: 'img:3b', label: '3B', cardId: 'shot-7' });
    });

    it('the receipt says the card IS on the canvas (never "no card for 3B")', async () => {
        useSegments.setState({ segments: [] });
        useProjectStore.setState({ project: { id: 'p1', name: 'AD Full Run', shotRows: rows, bibleEntities: [], scenes: [] } as never });
        registerStoryboardPictures(() => ({ pictures: pics, skipped: 0 }) as never);
        registerShotTimelineSender((async (ids: string[]) => ({ ok: true, placed: ids.map((id) => ({ shotId: id, label: '3B', start: 75.12, end: 80.12 })), covered: [] })) as never);
        // G2 (KR3-6, owner 2026-11-17): a Storyboard ROW id is placed as a linked shot (one placement for every row);
        // the canvas CARD id keeps this door — and its receipt names the card from the same lookup.
        const r = await run('sendShotsToTimeline', { shotIds: 'shot-7' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/3B \(its storyboard card shot-7, which IS on the canvas/);
    });
});

describe('H-RT-21 Make box: a kept (closed) box is read as kept; the chat input stays while the box is open', () => {
    it('back to chat → readMakeBox reads the kept fill, says closed + kept, never "empty"', async () => {
        const box = useMakeBox.getState();
        box.setMode('picture');
        box.patchPicture({ prompt: 'Maya at the window booth' });
        box.setMode(null);
        const read = await readMakeBox();
        expect(read).toMatchObject({ open: false, mode: 'picture', prompt: 'Maya at the window booth' });
        const lines = makeBoxLines(read);
        expect(lines).toMatch(/closed .*KEEPS everything below/);
        expect(lines).toMatch(/Maya at the window booth/);
        expect(lines).not.toMatch(/empty|keeps nothing/i);
    });

    it('the overlay renders the chat input with the Make box open (box above, input below) — never instead of it', () => {
        const o = src('src/components/assistant-director/AssistantDirectorOverlay.tsx');
        expect(o).not.toMatch(/makeMode \? \(\s*<MakeBox/);
        const boxAt = o.indexOf('<MakeBox'), inputAt = o.indexOf('className="ad-box-input"');
        expect(boxAt).toBeGreaterThan(0);
        expect(inputAt).toBeGreaterThan(boxAt);
    });
});

describe('H-RT-17 after a project switch: no assistant prefill, the old turn ends with one plain line', () => {
    it('the chat sent to the model always ends on a user message', () => {
        const m = [{ role: 'user', content: 'Open Maya Test' }, { role: 'assistant', content: 'Opening it.' }];
        expect(endOnUser(m).at(-1)).toEqual({ role: 'user', content: NOT_A_PREFILL });
        expect(endOnUser(m.slice(0, 1))).toEqual(m.slice(0, 1));
        expect(src('src/app/api/chat/open-thought/route.ts')).toMatch(/withContextOnLatest\(endOnUser\(messages\)/);
    });

    it('projectLeftLine: by id only', () => {
        expect(projectLeftLine('p-full', { id: 'p-maya', name: 'Maya Test' })).toMatch(/^Maya Test is open now\. This chat stays with the project you left/);
        expect(projectLeftLine('p-maya', { id: 'p-maya', name: 'Maya Test' })).toBeNull();
        expect(projectLeftLine(null, { id: 'p-maya', name: 'Maya Test' })).toBeNull();
    });

    it('the loop never asks the model once another project is open — one plain line ends the turn', async () => {
        const turns: ADLoopTurn[] = [{ role: 'user', content: 'Open Maya Test' }];
        const askModel = vi.fn(async () => 'Maya Test is open.');
        const stop = await runADLoop({
            askModel, addTurn: (t) => { turns.push(t); }, onApproval: () => {}, getTurns: () => turns,
            projectLeft: () => projectLeftLine('p-full', { id: 'p-maya', name: 'Maya Test' }),
        });
        expect(stop).toBe('talked');
        expect(askModel).not.toHaveBeenCalled();
        expect(turns.filter((t) => t.role === 'assistant' && !t.step && !t.hidden).map((t) => t.content))
            .toEqual(["Maya Test is open now. This chat stays with the project you left — talk to me in Maya Test's chat."]);
        expect(src('src/lib/assistant-director/use-assistant-director.ts')).toMatch(/projectLeft: \(\) => projectLeftLine\(/);
    });
});
