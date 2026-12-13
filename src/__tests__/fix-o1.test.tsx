// @vitest-environment jsdom
/* LOCK — FIX O1 (Klotho check 10, 2026-11-18; ~/StoryTown/handoffs/klotho-check-10-2026-11-18.md, KC10-1…KC10-5).
   No paid call — pure functions, the stores and a scripted brain.
     1. KC10-5  the shot's JOB follows its Start from (First frame = Image to Video, Ingredients = Reference to Video):
                ONE rule (`startFromJob`) for the model list (rank + can't reasons), the card, the AD's makeSegment
     2. KC10-4  ONE wait source (`waitRuns`): the job list / make step / engine list never read an old row's latency
     3. KC10-1  the Resolution line says the take's real pixels ("1568×672 made"); the list and the pay card agree
     4. KC10-3  "Which cards still need a picture?" → the app runs the free Bible read before the ONE re-ask; the fallback
                ends with "Which should I make — A, B, or none?" */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ran: string[] = [];
const BIBLE = "2 of 6 cards still need a picture: CONDUCTOR'S WAND (shown), CONDUCTOR'S PODIUM (shown). Each shot's picture is built from these. Ask the director which to make — a picture is made only when they ask for it.";
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string }) => {
        ran.push(call.tool);
        return { status: 'done', result: { ok: true, message: call.tool === 'bibleStatus' ? BIBLE : `${call.tool} done.` } };
    }),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name, classification: 'reversible' }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));
vi.mock('@/lib/assistant-director/ad-bible-tools', async (orig) => ({ ...(await orig<object>()),
    cardsMissingPictures: () => [{ name: "CONDUCTOR'S WAND" }, { name: "CONDUCTOR'S PODIUM" }] }));

import { MENU_MODELS } from '@/lib/menu-models';
import type { KeyName, ModelCapability } from '@/lib/capability-map';
import { startFromJob, shotJobOf, rankShotModels, START_FROM_JOB } from '@/lib/shot-video-plan';
import { shotEngineCantWhy } from '@/lib/shot-engine-fit';
import { planModels, resolutionBoxWords, resolutionChoices } from '@/components/vpb/SegmentSettings';
import { doorSizes } from '@/components/vpb/ltx/video-cell';
import { startFromJobPrecheck } from '@/lib/assistant-director/ad-muybridge-tools';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { waitRuns, estimateFromRuns, type LedgerRun } from '@/lib/job-status/job-status';
import { pastRunsWait, startedResult } from '@/lib/assistant-director/ad-background-job';
import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { giveUpMessage, type HonestyVerdict } from '@/lib/assistant-director/ad-honesty';

const KEYS = new Set<KeyName>(['fal']);
const id = (m: Pick<ModelCapability, 'manifestId' | 'modelId'>) => `${m.manifestId}|${m.modelId}`;
const model = (pick: string) => MENU_MODELS.find((m) => id(m) === pick)!;
const SHOT = { job: 'text-to-video' as const };

describe('FIX O1 · 1. KC10-5 — the shot\'s job follows its Start from', () => {
    it('one rule: First frame = Image to Video, Ingredients = Reference to Video; no Start from / hand-wired = the card\'s kind', () => {
        expect(startFromJob({ ...SHOT, startFrom: 'first-frame' })).toEqual({ job: 'image-to-video', label: 'Image to Video' });
        expect(startFromJob({ ...SHOT, startFrom: 'ingredients' })?.label).toBe('Reference to Video');
        expect(shotJobOf({ ...SHOT, startFrom: 'first-frame' })).toBe('image-to-video');
        expect(shotJobOf(SHOT)).toBe('text-to-video');
        expect(startFromJob({ ...SHOT, startFrom: 'first-frame', lastKey: 'k' })).toBeNull(); // a hand-wired shot keeps its path
        expect(startFromJob({ job: 'audio-to-video', startFrom: 'first-frame' })).toBeNull();
    });
    it('the model list for a First frame shot ranks the First frame engines (Flux 3, MiniMax H3 Max Camera) — never "this shot is Text to Video"', () => {
        const seg = { ...SHOT, startFrom: 'first-frame' as const };
        const ranked = rankShotModels(MENU_MODELS, seg, KEYS, 5).map((r) => id(r.model));
        expect(ranked).toContain('fal-flux3|flux-3');
        expect(ranked).toContain('fal-minimax-h3-max-camera|minimax-h3-max');
        expect(ranked).not.toContain('fal-minimax-h3-max-ref|minimax-h3-max'); // no First frame tool
        // the row keeps the ORIGINAL model object (identity by id; its full job list)
        expect(rankShotModels(MENU_MODELS, seg, KEYS, 5).find((r) => id(r.model) === 'fal-flux3|flux-3')!.model).toBe(model('fal-flux3|flux-3'));
        const cant = planModels(shotJobOf(seg), KEYS, 5, seg).cant.map((c) => id(c.model));
        expect(cant).not.toContain('fal-flux3|flux-3');
        expect(cant).not.toContain('fal-minimax-h3-max-camera|minimax-h3-max');
        // any reason left for a First frame shot names the tool's job, never Text to Video
        for (const c of planModels(shotJobOf(seg), KEYS, 5, seg).cant) {
            const why = shotEngineCantWhy(c.model, { tool: 'first-frame', hasPicture: true, hasSound: false, hasRefs: true, aspect: '21:9', seconds: 5, job: shotJobOf(seg) });
            expect(why).not.toMatch(/Text to Video/);
        }
    });
    it('Ingredients ranks the Ingredients engines (MiniMax H3 Max Reference included — its references mode is filed under the shot\'s job)', () => {
        const ranked = rankShotModels(MENU_MODELS, { ...SHOT, startFrom: 'ingredients' }, KEYS, 5).map((r) => id(r.model));
        expect(ranked).toContain('fal-minimax-h3-max-ref|minimax-h3-max');
        expect(ranked).toContain('fal-minimax-h3|minimax-h3');
        expect(ranked).not.toContain('fal-flux3|flux-3');
    });
    it('the last can\'t reason says the tool\'s job', () => {
        const m = model('fal-flux3|flux-3');
        const why = shotEngineCantWhy(m, { tool: 'first-frame', hasPicture: true, hasSound: false, hasRefs: false, aspect: '16:9', seconds: 5, job: 'image-to-video',
            modesOf: () => ({ firstFrame: 'x', ingredients: null }) });
        expect(why).toBe(`no ${START_FROM_JOB['first-frame'].label} mode — this shot is Image to Video`);
    });
    it('the AD\'s makeSegment: job "text-to-video" on a shot with a Start from → the Start from rules, silently', () => {
        useSegments.setState({ segments: [{ id: 'seg-c', job: 'text-to-video', startFrom: 'first-frame', start: 0, duration: 5, prompt: '' } as never] });
        const existing: Record<string, unknown> = { segmentId: 'seg-c', job: 'text-to-video' };
        expect(startFromJobPrecheck(existing)).toBeNull();
        expect(existing.job).toBeUndefined();
        const fresh: Record<string, unknown> = { pictureShotId: 'row-1c', startFrom: 'first-frame', job: 'text-to-video' };
        expect(startFromJobPrecheck(fresh)).toBeNull();
        expect(fresh.job).toBe('image-to-video');
        const plain: Record<string, unknown> = { job: 'text-to-video', prompt: 'x' };
        startFromJobPrecheck(plain);
        expect(plain.job).toBe('text-to-video'); // no Start from → untouched
    });
    it('every door reads the one rule (source scan)', () => {
        const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
        expect(src('src/components/vpb/SegmentSettings.tsx')).not.toMatch(/rankModels\(CAPABILITY_MAP, seg\.job/);
        for (const p of ['src/components/vpb/ltx/segment-provider-pick.ts', 'src/components/vpb/ltx/video-cell.ts', 'src/components/vpb/ltx/muybridge-handle.ts', 'src/lib/shot-choices.ts']) {
            expect(src(p), p).not.toMatch(/rankModels\(CAPABILITY_MAP, seg\.job/);
            expect(src(p), p).toMatch(/rankShotModels\(/);
        }
        expect(src('src/components/vpb/SegmentCard.tsx')).toMatch(/startFromJob\(seg\)\?\.label/);
        expect(src('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/startFromJobPrecheck\(args\) \?\? newShotStartGate/);
    });
});

const run = (latencyMs: number, o: Partial<LedgerRun> = {}): LedgerRun => ({ channel: 'video', task: 'video', provider: 'fal', model: 'fal-ai/minimax/h3', latencyMs, success: true, timestamp: Date.now() - latencyMs, ...o });

describe('FIX O1 · 2. KC10-4 — one wait source', () => {
    it('old cloud rows (server-call latency, no finished wait) are never a wait — for the job list AND the engine list', () => {
        const old = [run(360_000), run(370_000), run(350_000)];
        expect(waitRuns(old)).toEqual([]);
        expect(estimateFromRuns(old, { channel: 'video', model: 'fal-ai/minimax/h3' })).toBeNull();
        expect(pastRunsWait(old, ['fal-ai/minimax/h3']).words).toBe('no past runs — usually a few minutes');
        // the make step's started line, from the job list's estimate (none) → no "6 min"
        const r = startedResult({ what: 'Shot 1C', engine: 'MiniMax H3 · fal.ai', aboutS: estimateFromRuns(old, { channel: 'video' })?.seconds, jobId: 'shot:seg-c' }, new Promise(() => {}));
        expect(r.say).not.toMatch(/6 min/);
        expect(r.say).toMatch(/a few minutes/);
    });
    it('finished waits: the job list estimate and the engine list say the SAME median', () => {
        const rows = [run(9_000, { waitKind: 'finished', waitMs: 70_000 }), run(8_000, { waitKind: 'finished', waitMs: 130_000 }), run(360_000)];
        const e = estimateFromRuns(rows, { channel: 'video', model: 'fal-ai/minimax/h3' });
        expect(e).toEqual({ seconds: 100, n: 2, anySize: false });
        expect(pastRunsWait(rows, ['fal-ai/minimax/h3']).words).toBe('usually about 2 min (your last 2 runs)');
        expect(startedResult({ what: 'x', engine: 'MiniMax H3', aboutS: e!.seconds, jobId: 'j' }, new Promise(() => {})).say).toMatch(/usually about 2 min/);
    });
    it('your GPU rows (timed end to end here) and pictures keep their own time', () => {
        expect(waitRuns([run(400_000, { provider: 'comfyui' })])).toHaveLength(1);
        expect(waitRuns([run(20_000, { channel: 'image' })])).toHaveLength(1);
    });
    it('no wait words are built from an old row (source scan)', () => {
        const ad = readFileSync(join(process.cwd(), 'src/lib/assistant-director/ad-muybridge-tools.ts'), 'utf8');
        expect(ad).toMatch(/tookLine = [^\n]*\(Date\.now\(\) - since\)/); // make start → landed, never the server call's latencyMs
        expect(ad).not.toMatch(/tookLine = [^\n]*\(done\.latencyMs \//);
        const bg = readFileSync(join(process.cwd(), 'src/lib/assistant-director/ad-background-job.ts'), 'utf8');
        expect(bg).toMatch(/waitRuns\(runs\)/);
        const js = readFileSync(join(process.cwd(), 'src/lib/job-status/job-status.ts'), 'utf8');
        expect(js).toMatch(/const same = waitRuns\(runs\)/);
    });
});

describe('FIX O1 · 3. KC10-1 — the real size reaches the Resolution line; the list and the pay card agree', () => {
    it('a take → its real pixels ("1568×672 made"); before any take, the pixels sent or "exact size shown after the first take"', () => {
        const rows = [{ value: '', label: '1080p · exact size shown after the first take' }];
        expect(resolutionBoxWords(rows, '', '1080p', null, '1568×672')).toEqual({ box: '1568 × 672', under: '1568×672 made' });
        expect(resolutionBoxWords([{ value: '', label: '1584×672' }], '', '1080p', null)).toEqual({ box: '1584 × 672', under: '1584×672 sent' });
        // owner 2026-12-08: a measured size at the shot's shape → its real pixels ("1280 × 720", never "720p")
        expect(resolutionBoxWords(rows, '720p', '1080p', { model: model('fal-minimax-h3|minimax-h3') }, undefined, '16:9').box).toMatch(/^\d+ × \d+$/);
        expect(resolutionBoxWords(rows, '', '1080p', null, '1080p (asked)').under).toBe('exact size shown after the first take');
    });
    it('MiniMax H3: the list offers only the sizes its door makes; 1080p is marked with the size it will really be made at', () => {
        const m = model('fal-minimax-h3|minimax-h3');
        const door = doorSizes(m.manifestId, m.modelId);
        expect(door).not.toContain('1080p');
        const rows = resolutionChoices(m.jobs[0], m.manifestId, '1080p', false, m.modelId, '21:9');
        const film = rows.find((r) => r.value === '')!;
        expect(film.off).toBe(true);
        expect(film.why).toMatch(/isn't made by this engine — it will be made at /);
        for (const r of rows.filter((x) => !x.off)) expect(door).toContain(r.value);
        // the box line says the same thing as the row
        expect(film.why).toMatch(/^1080p isn't made by this engine — it will be made at 768p/);
        expect(resolutionBoxWords(rows, '', '1080p', { model: m }).under).toBe(film.why!.replace(/^.*? — it will be /, ''));
    });
});

async function loop(director: string, replies: string[]) {
    ran.length = 0; __resetADJobs();
    const turns: ADLoopTurn[] = [{ role: 'user', content: director }];
    let i = 0;
    beginADMove();
    await runADLoop({ askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); }, onApproval: () => {}, getTurns: () => turns });
    endADMove();
    return { turns, shown: turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content).join('\n') };
}

describe('FIX O1 · 4. KC10-3 — the Bible is read (free) before the answer', () => {
    it('scripted brain: an answer from memory → the app runs bibleStatus itself → ONE re-ask → the read-backed answer + which to make', async () => {
        useProjectStore.setState({ project: { id: 'p-o1', scenes: [], bibleEntities: [], shotRows: [] } as never });
        const { turns, shown } = await loop('Story Bible: the cards still missing pictures.', [ // FIX R1: the question form gets the read FIRST (fix-r1.test)
            "Conductor's Wand and Conductor's Podium still need pictures.",
            "CONDUCTOR'S WAND and CONDUCTOR'S PODIUM still need a picture.",
        ]);
        expect(ran).toEqual(['bibleStatus']);
        const note = turns.find((t) => t.hidden && t.role === 'user' && /\[honesty-check\]/.test(t.content))!.content;
        expect(note).toMatch(/The app ran the free read \(bibleStatus\)/);
        expect(turns.filter((t) => t.hidden && /\[honesty-check\]/.test(t.content))).toHaveLength(1); // one hold, not two
        expect(shown).toMatch(/CONDUCTOR'S WAND and CONDUCTOR'S PODIUM still need a picture\./);
        expect(shown).toMatch(/Which should I make — CONDUCTOR'S WAND, CONDUCTOR'S PODIUM, or none\?/);
        expect(shown).not.toMatch(/Heads-up from the app/);
        expect(shown).not.toMatch(/bibleStatus/);
    });
    it('the app\'s fallback list ends with the question', () => {
        const v = { ok: false, kind: 'not-in-app', sentence: 's', receipts: [], reason: 'r', fact: "the free Story Bible list right now: 2 cards still need a picture: A, B.",
            hint: 'Say it from a read (bibleStatus, free), never from memory.', read: 'bibleStatus', ask: 'Which should I make — A, B, or none?' } as Extract<HonestyVerdict, { ok: false }>;
        expect(giveUpMessage(v, (t) => t)).toBe('Heads-up from the app: the free Story Bible list right now: 2 cards still need a picture: A, B. Which should I make — A, B, or none?');
    });
});
