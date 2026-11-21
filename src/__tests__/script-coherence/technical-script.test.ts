/* LOCK (owner 2026-11-16, Step 2): THE TECHNICAL SCRIPT. One AI read on import → the Story Bible descriptions + the
   technical script ("numbered lines, ONE IDEA PER LINE, in the writer's own words") + who is present per line.
   - checkTechScript is the lock on the AI's answer: invented words, a dropped line, a description inside a line, a
     source id that is no screenplay line → rejected in plain words (the route retries once, then a loud 422).
   - applyTechScript fills ONLY EMPTY Bible fields and never makes a twin entry; the shot rebuild keeps a shot that
     holds the user's work (TAKES RULE); a failed read is a red Bell line and the rules' shots stay.
   - The route goes THROUGH the Studio Bridge route() with the user's own keys (fal-only works), the director's brain.
   No paid AI call: route() is mocked; the stand-in script's answer is a recorded fixture. */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
    const mem = new Map<string, string>();
    (globalThis as any).localStorage = {
        getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
        setItem: (k: string, v: string) => { mem.set(k, String(v)); },
        removeItem: (k: string) => { mem.delete(k); },
        clear: () => mem.clear(),
        key: (i: number) => Array.from(mem.keys())[i] ?? null,
        get length() { return mem.size; },
    };
});
const h = vi.hoisted(() => ({ route: null as null | ((...a: any[]) => Promise<any>), calls: [] as any[] }));
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, listProjectIds: async () => [], listProjects: async () => [],
        deleteProject: async () => {}, saveRestorePoint: async () => {}, listRestorePoints: async () => [], deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));
vi.mock('@/lib/studio-bridge', async (orig) => ({
    ...(await orig<typeof import('@/lib/studio-bridge')>()),
    route: async (...a: any[]) => {
        h.calls.push(a);
        if (h.route) return h.route(...a);
        const { shelfRoute } = await import('./shelf');
        if (shelfRoute.answer === null) throw new Error('no recorded answer for this script');
        return { provider: 'fal-llm', cost: 0, metadata: { text: shelfRoute.answer, model: 'recorded-fixture' } };
    },
}));
vi.mock('@/lib/usage-recorder', async (orig) => ({ ...(await orig<typeof import('@/lib/usage-recorder')>()), recordTextUsage: () => Promise.resolve() }));

import { NextRequest } from 'next/server';
import { importOnShelf, fixture, techFixtureOf, lastTechRead, shelfNow } from './shelf';
import * as shelf from './shelf';
import { checkTechScript, readTechAnswer, toLineIds, scriptBatches, buildTechScriptRequest, TECH_SCRIPT_SYSTEM, type TechAnswer } from '@/lib/technical-script/tech-script';
import { applyTechScript } from '@/lib/technical-script/apply';
import { techCount, techCountWords } from '@/lib/technical-script/tech-lines';
import { importLine } from '@/lib/screenplay-import';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { readTechnicalScript } from '@/lib/technical-script/run';
import { techModelPick } from '@/lib/technical-script/server';
import { TIER_MODELS, MODEL_LABELS } from '@/lib/llm/model-tiers';
import { TASK_TIERS } from '@/lib/llm/llmModels';
import { getLLMPricing } from '@/lib/llm/llmPricing';
import { POST } from '@/app/api/technical-script/route';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useErrorLogStore } from '@/stores/error-log-store';
import { parseScreenplayTextToLines, cleanImportedLines, type ScreenplayLine } from '@/lib/screenplay-model';

const STANDIN = 'standin-quarter.fountain';
const recorded = () => techFixtureOf(STANDIN)!;
const standinLines = (): ScreenplayLine[] => cleanImportedLines(parseScreenplayTextToLines(fixture(STANDIN)));
const answerFor = (lines: ScreenplayLine[], mutate?: (a: TechAnswer) => void): TechAnswer => {
    const a = readTechAnswer(JSON.parse(recorded()));
    mutate?.(a);
    return toLineIds(a, lines);
};
const lineOf = (a: TechAnswer, text: string) => a.scenes.flatMap((s) => s.lines).find((l) => l.text === text)!;

beforeEach(() => { h.route = null; h.calls = []; });

describe('checkTechScript — the lock on the AI\'s answer', () => {
    it('the recorded answer for the stand-in script passes', () => {
        const ls = standinLines();
        expect(checkTechScript(answerFor(ls), ls)).toEqual({ ok: true, problems: [] });
    });
    it('rejects an invented / rephrased line', () => {
        const ls = standinLines();
        const a = answerFor(ls, (x) => { lineOf(x, 'Lucia freezes.').text = 'Lucia freezes in shock.'; });
        const c = checkTechScript(a, ls);
        expect(c.ok).toBe(false);
        expect(c.problems.join('\n')).toMatch(/not the writer's exact words/);
    });
    it('rejects "She" turned into a name (never rephrase, not even that)', () => {
        const ls = standinLines();
        const a = answerFor(ls, (x) => { lineOf(x, 'She sets the frame face down on the counter.').text = 'Maria sets the frame face down on the counter.'; });
        expect(checkTechScript(a, ls).ok).toBe(false);
    });
    it('rejects a dropped action line (nothing silently dropped)', () => {
        const ls = standinLines();
        const a = answerFor(ls, (x) => { x.scenes[0].lines = x.scenes[0].lines.filter((l) => l.text !== 'Maria wipes her eyes.'); });
        const c = checkTechScript(a, ls);
        expect(c.ok).toBe(false);
        expect(c.problems.join('\n')).toMatch(/Maria wipes her eyes.*nothing may be dropped/);
    });
    it('rejects a line that is ONLY a character description (owner 2026-11-16: "no line is ONLY a description")', () => {
        const ls = standinLines();
        const a = answerFor(ls, (x) => { x.scenes[0].lines.splice(1, 0, { kind: 'action', text: 'Elegant. Lipstick slightly smudged from a long day.', sourceLineIds: ['L3'], presence: {} }); });
        const c = checkTechScript(a, ls);
        expect(c.ok).toBe(false);
        expect(c.problems.join('\n')).toMatch(/is only a description/);
    });
    it('rejects a source id that is no screenplay line, and a divider on a non-divider line', () => {
        const ls = standinLines();
        const bad = checkTechScript(answerFor(ls, (x) => { lineOf(x, 'Who?').sourceLineIds = ['L999']; }), ls);
        expect(bad.ok).toBe(false);
        expect(bad.problems.join('\n')).toMatch(/L999, which is not in the screenplay/);
        const div = checkTechScript(answerFor(ls, (x) => { lineOf(x, 'Lucia freezes.').kind = 'divider'; }), ls);
        expect(div.problems.join('\n')).toMatch(/is a divider but its line is not/);
    });
});

describe('the prompt + long scripts', () => {
    it('gives the model the lines WITH their ids, the two worked examples and the strict JSON shape', () => {
        const { system, user } = buildTechScriptRequest(standinLines(), [{ kind: 'character', name: 'Maria' }]);
        expect(system).toBe(TECH_SCRIPT_SYSTEM);
        expect(system).toMatch(/WORKED EXAMPLE 1/);
        expect(system).toMatch(/WORKED EXAMPLE 2/);
        expect(system).toMatch(/"sceneHeadingLineId"/);
        expect(user).toMatch(/^Story Bible entries already there[\s\S]*- character: Maria/);
        expect(user).toContain('L3 [action] MARIA. 40s. Elegant.');
    });
    it('a short script is ONE call; a long one goes in batches of WHOLE scenes', () => {
        const ls = standinLines();
        expect(scriptBatches(ls)).toHaveLength(1);
        const parts = scriptBatches(ls, 400);
        expect(parts.length).toBeGreaterThan(1);
        expect(parts.flat().map((l) => l.id)).toEqual(ls.map((l) => l.id));
        for (const p of parts) expect(p.filter((l) => l.type === 'scene-heading').length).toBeGreaterThanOrEqual(1); // never half a scene
    });
});

describe('applyTechScript — the Story Bible and the shots', () => {
    it('fills ONLY EMPTY fields: the user\'s own wardrobe / look stay; no twin entry for any spelling', async () => {
        await importOnShelf(fixture(STANDIN), STANDIN, { techAnswer: null }); // rules only (the read fails: no answer)
        const st = useProjectStore.getState();
        const maria = st.project!.bibleEntities.find((e) => e.type === 'character' && e.name.toLowerCase() === 'maria')!;
        st.updateBibleEntity(maria.id, { wardrobe: 'A red coat (mine)', profile: { text: 'My own Maria.', source: 'user' } });
        const lines = useScreenplayStore.getState().document!.lines;
        const before = st.project!.bibleEntities.length;
        const answer = answerFor(lines, (x) => { x.entities.push({ kind: 'character', name: 'MARIA (V.O.)', description: { wardrobe: 'nope' } }); x.entities.push({ kind: 'location', name: 'INT. maria’s kitchen - night' }); });
        applyTechScript(st.project!.id, answer, lines);
        const after = useProjectStore.getState().project!;
        const m = after.bibleEntities.find((e) => e.id === maria.id)!;
        expect(m.wardrobe).toBe('A red coat (mine)');
        expect(m.profile?.text).toBe('My own Maria.');
        expect(m.age).toBe('40s'); // was empty → filled
        expect(after.bibleEntities.filter((e) => e.type === 'character' && e.name.toLowerCase().startsWith('maria'))).toHaveLength(1);
        expect(after.bibleEntities.filter((e) => e.type === 'location')).toHaveLength(1);
        // only the props the read named are new (graduation photo, Maria's phone)
        expect(after.bibleEntities.length).toBe(before + 2);
    });

    it('rebuild keeps a shot with the user\'s work (TAKES RULE) and re-points it to its line; never a duplicate', async () => {
        await importOnShelf(fixture(STANDIN), STANDIN, { techAnswer: null });
        const st = useProjectStore.getState();
        const lines = useScreenplayStore.getState().document!.lines;
        const l9 = lines.find((l) => l.text === 'Lucia freezes.')!;
        const freeze = st.project!.shotRows.find((s) => s.sourceLineIds?.includes(l9.id))!;
        st.updateShotRow(freeze.id, { media: { imageRef: 'shot-img:p:keep' } } as never);
        applyTechScript(st.project!.id, answerFor(lines), lines);
        const p = useProjectStore.getState().project!;
        const kept = p.shotRows.find((s) => s.id === freeze.id)!;
        expect(kept, 'the shot with a picture is still there').toBeDefined();
        expect(kept.media?.imageRef).toBe('shot-img:p:keep');
        // re-pointed to a tech line whose words are in the shot (this rules shot spans many lines — any of them is fair)
        const tl = p.scenes.flatMap((s) => s.techLines ?? []).find((t) => t.id === kept.techLineId)!;
        expect(tl, 'the kept shot sits on a technical line').toBeDefined();
        expect(freeze.action.replace(/@/g, '')).toContain(tl.text);
        expect(kept.action).toBe(freeze.action); // the user's shot keeps its own words
        expect(p.shotRows.filter((s) => s.techLineId === tl.id)).toHaveLength(1);
        // a second read changes no id (tech lines and shots kept by id)
        const ids = p.shotRows.map((s) => s.id).sort();
        const tlIds = p.scenes.flatMap((s) => (s.techLines ?? []).map((t) => t.id));
        applyTechScript(p.id, answerFor(lines), lines);
        const q = useProjectStore.getState().project!;
        expect(q.shotRows.map((s) => s.id).sort()).toEqual(ids);
        expect(q.scenes.flatMap((s) => (s.techLines ?? []).map((t) => t.id))).toEqual(tlIds);
    });

    it('a character description is on the card, not a line; the photo-only person is never cast', async () => {
        const r = await importOnShelf(fixture(STANDIN), STANDIN);
        expect((shelf as any).lastTechRead?.ok).toBe(true);
        const p = useProjectStore.getState().project!;
        const daniel = r.bibleEntities.find((e) => e.name.toLowerCase() === 'daniel')!;
        const tls = p.scenes.flatMap((s) => s.techLines ?? []);
        expect(tls.some((t) => /40s|Elegant/.test(t.text))).toBe(false);
        expect(tls.filter((t) => t.presence[daniel.id] === 'photo').length).toBeGreaterThan(0);
        expect(tls.some((t) => t.presence[daniel.id] === 'present')).toBe(false);
        expect(r.shotRows.some((s) => s.characterIds.includes(daniel.id))).toBe(false);
        expect(tls.filter((t) => t.kind === 'divider').map((t) => t.text)).toEqual(['EPISODE 1:', 'EPISODE 2:', 'EPISODE 3:']);
    });

    it('AD-FIX F4 (KR-14): ONE count — the Bell / AD line, readTechScript and the read-back agree; titles named apart', async () => {
        const r = await importOnShelf(fixture(STANDIN), STANDIN);
        const read = (shelf as any).lastTechRead;
        expect(read?.ok).toBe(true);
        const p = useProjectStore.getState().project!;
        const read1 = p.scenes.filter((s) => s.techLines?.length);
        const tls = read1.flatMap((s) => s.techLines!);
        const all = techCount(tls);
        expect(all.titles).toBe(3);
        expect(read.report.techLines).toBe(all.lines);
        expect(read.report.titles).toBe(3);
        expect(read.message).toContain(`${all.lines} technical lines + 3 titles in`);
        expect(read.report.shots).toBe(r.shotRows.filter((x) => read1.some((s) => s.id === x.sceneId)).length);
        // readTechScript per scene: the same words, the same shots; summed = the Bell's
        let lines = 0, shots = 0;
        for (const [i, sc] of p.scenes.entries()) {
            if (!sc.techLines?.length) continue;
            const out = await executeADTool({ tool: 'readTechScript', args: { scene: String(i + 1) } });
            expect(out.status).toBe('done');
            const c = techCount(sc.techLines);
            const n = p.shotRows.filter((x) => x.sceneId === sc.id).length;
            expect(out.result.message).toContain(`${techCountWords(c)}, ${n} shots.`);
            lines += c.lines; shots += n;
        }
        expect([lines, shots]).toEqual([read.report.techLines, read.report.shots]);
        expect(techCountWords({ lines: 45, titles: 2 })).toBe('45 technical lines + 2 titles');
        expect(techCountWords({ lines: 1, titles: 0 })).toBe('1 technical line');
        // the import's own line names its counts so they never read as the technical script's
        expect(importLine({ mode: 'new', projectName: 'X', lineCount: 48, sceneCount: 1, shotCount: 46 })).toContain('(48 screenplay lines, 1 scene, 46 first-pass shots from the script rules)');
    });
});

describe('a failed read is LOUD and the rules\' shots stay', () => {
    it('no answer → red Bell line with the real reason; shots unchanged; never a green line', async () => {
        const r = await importOnShelf(fixture(STANDIN), STANDIN, { techAnswer: null });
        const out = (shelf as any).lastTechRead;
        expect(out.ok).toBe(false);
        expect(out.message).toMatch(/The script read failed: no AI key is set up for writing text.*The shots from the script rules stay/);
        const reds = useErrorLogStore.getState().entries.filter((e) => e.kind === 'error' && /script read failed/.test(e.message));
        expect(reds.length).toBeGreaterThan(0);
        expect(useErrorLogStore.getState().entries.some((e) => e.kind === 'success' && /Script read:/.test(e.message) && e.timestamp >= reds[0].timestamp)).toBe(false);
        expect(shelfNow().shotRows.map((s) => s.id)).toEqual(r.shotRows.map((s) => s.id));
        expect(shelfNow().scenes.some((s) => s.techLines?.length)).toBe(false);
    });
    it('a dropped line is REPAIRED (no retry): one call, the Bell says how many lines the check repaired + the model', async () => {
        await importOnShelf(fixture(STANDIN), STANDIN, { techAnswer: null });
        const broken = JSON.parse(recorded());
        broken.scenes[0].lines = broken.scenes[0].lines.filter((l: { text: string }) => l.text !== 'Maria wipes her eyes.');
        (shelf as any).shelfRoute.answer = JSON.stringify(broken);
        h.calls = [];
        const out = await readTechnicalScript();
        expect(h.calls).toHaveLength(1);
        expect(out.ok).toBe(true);
        expect(out.message).toMatch(/→ \d+ shots · the check repaired 1 line · read by recorded-fixture\./);
        expect(out.repairs).toEqual([expect.stringMatching(/put back the writer's words .*"Maria wipes her eyes\."/)]);
        const tls = useProjectStore.getState().project!.scenes.flatMap((s) => s.techLines ?? []);
        expect(tls.some((t) => t.text === 'Maria wipes her eyes.')).toBe(true);
    });
    it('the Bell names the model by the maker\'s own name', async () => {
        await importOnShelf(fixture(STANDIN), STANDIN, { techAnswer: null });
        (shelf as any).shelfRoute.answer = recorded();
        h.route = async () => ({ provider: 'fal-llm', metadata: { text: recorded(), model: TIER_MODELS.anthropic.flagship } });
        const out = await readTechnicalScript();
        expect(out.message).toContain(`read by ${MODEL_LABELS[TIER_MODELS.anthropic.flagship]}.`);
    });
    it('UNREPAIRABLE (another script\'s words) → retry once with the problems, then a loud failure', async () => {
        await importOnShelf(fixture(STANDIN), STANDIN, { techAnswer: null });
        const broken = JSON.parse(recorded());
        let n = 0;
        for (const sc of broken.scenes) for (const l of sc.lines) if (l.kind !== 'divider') l.text = `The spaceship lands on moon number ${++n}.`;
        (shelf as any).shelfRoute.answer = JSON.stringify(broken);
        h.calls = [];
        const out = await readTechnicalScript();
        expect(h.calls).toHaveLength(2);
        expect(String(h.calls[1][0].prompt)).toMatch(/YOUR LAST ANSWER BROKE THESE RULES[\s\S]*spaceship/);
        expect(out.ok).toBe(false);
        expect(out.message).toMatch(/broke the technical-script rules twice.*not the writer's exact words/);
    });
});

describe('the read\'s model = the STRONGEST text model the keys reach (owner: "pro-grade bar: best model")', () => {
    const flagship = TASK_TIERS['technical-script'];
    it('the AD\'s light brain is NOT used: its maker\'s flagship is', () => {
        expect(flagship).toBe('flagship');
        expect(techModelPick({ anthropicKey: 'a' }, `anthropic:${TIER_MODELS.anthropic.economy}`)).toEqual({ providerId: 'anthropic-llm', model: TIER_MODELS.anthropic.flagship });
    });
    it('a brain that is itself flagship tier is used as picked', () => {
        expect(techModelPick({ anthropicKey: 'a', openaiKey: 'o' }, `anthropic:${TIER_MODELS.anthropic.flagship}`)).toEqual({ providerId: 'anthropic-llm', model: TIER_MODELS.anthropic.flagship });
    });
    it('the AD runs on fal (light model) with an OpenAI key also held: the read stays on fal\'s flagship, never the priciest other maker (live 2026-11-16: no-credit OpenAI key)', () => {
        expect(techModelPick({ falKey: 'f', openaiKey: 'o' }, `fal:${TIER_MODELS.fal.economy}`)).toEqual({ providerId: 'fal-llm', model: TIER_MODELS.fal.flagship });
    });
    it('several keys: the priciest flagship (llmPricing) wins; fal only when it is the one cloud key; no key = null', () => {
        const pick = techModelPick({ anthropicKey: 'a', openaiKey: 'o', googleKey: 'g' }, undefined)!;
        const out = (m: string) => getLLMPricing(m)?.output ?? 0;
        for (const p of ['anthropic', 'openai', 'google'] as const) expect(out(pick.model)).toBeGreaterThanOrEqual(out(TIER_MODELS[p].flagship));
        expect(techModelPick({ falKey: 'f', anthropicKey: 'a' }, undefined)).toEqual({ providerId: 'anthropic-llm', model: TIER_MODELS.anthropic.flagship });
        expect(techModelPick({ falKey: 'f' }, undefined)).toEqual({ providerId: 'fal-llm', model: TIER_MODELS.fal.flagship });
        expect(techModelPick({}, undefined)).toBeNull();
    });
});

describe('/api/technical-script — through route(), the user\'s keys, the director\'s brain', () => {
    const req = (body: unknown) => new NextRequest('http://localhost/api/technical-script', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
    const lines = () => standinLines().map((l) => ({ id: l.id, type: l.type, text: l.text }));
    it('a fal-only key works (fal\'s LLM via the Bridge); the answer comes back with REAL line ids', async () => {
        h.route = async () => ({ provider: 'fal-llm', cost: 0.01, metadata: { text: recorded(), model: 'm' } });
        const ls = lines();
        const res = await POST(req({ lines: ls, llmKeys: { falKey: 'fal-user' } }));
        expect(res.status).toBe(200);
        const j = await res.json();
        expect(j.answer.scenes[0].lines[1].sourceLineIds).toEqual([ls[2].id]);
        const [llmReq, keyBag, opts] = h.calls[0];
        expect(llmReq).toMatchObject({ type: 'llm', capability: 'llm-chat', jsonMode: true });
        expect(keyBag).toEqual({ FAL_KEY: 'fal-user' });
        expect(opts).toEqual({ preferredProvider: 'fal-llm' });
    });
    it('runs on the director\'s chosen brain when their keys reach it', async () => {
        h.route = async () => ({ provider: 'anthropic-llm', metadata: { text: recorded(), model: 'claude-x' } });
        await POST(req({ lines: lines(), llmKeys: { anthropicKey: 'a', openaiKey: 'o' }, brain: 'anthropic:claude-x' }));
        expect(h.calls[0][0].model).toBe('claude-x');
        expect(h.calls[0][2]).toEqual({ preferredProvider: 'anthropic-llm' });
    });
    it('no text key → 400 with the real reason; route() never called; the files read no env keys', async () => {
        const res = await POST(req({ lines: lines(), llmKeys: {} }));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(/no AI key is set up for writing text/);
        expect(h.calls).toHaveLength(0);
        const fs = await import('node:fs');
        for (const f of ['src/app/api/technical-script/route.ts', 'src/lib/technical-script/server.ts', 'src/lib/technical-script/run.ts']) {
            expect(fs.readFileSync(f, 'utf8')).not.toMatch(/process\.env/);
        }
    });
});
