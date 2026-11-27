/* LOCK (owner 2026-11-16): "Script shelf: coherent import (R1–R6)". The script → shot list must be COHERENT.
   Live evidence (a tester run 1, v2.14): PDF line wraps became separate shots ("wall.", "It shatters."), EPISODE lines
   became shots, two headings differing only by ’ vs ' became two places, the import + a second shot door made 49
   shots, every shot had 0 script spans (red "can't find its words" at once), no shot had a location.
   This shelf imports real-shaped scripts through the ONE import door (shelf.ts) and checks each rule.
   R12 = S25 (a shot's video request = its plan's uses; every package item is used or skipped).
   R13 = KLOTHO-A/A2 (a person with no 'present' line is never on the floor plan, never In frame, never a tier; a voice /
   mentioned-only person has no face card, a photo-only person keeps one — the photo needs it).
   R7/R8/R9/R10 = Step 2/3/4 (the AI technical script, lib/technical-script; R9 = shots on whole tech lines; R10 = the shot package): green for every shelf script that has a RECORDED
   AI answer (`<script>.techscript.json`, run through the real /api/technical-script route with only route() mocked —
   no paid call). A script without one (the private real script: Axon runs the real AI himself) still runs the rules
   path only, where R7/R8 stay `it.fails`.
   The real user script is NEVER committed: SCRIPT_SHELF_PRIVATE=1 runs it from the owner's machine. */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Hoisted: some modules read localStorage while they load (before a plain top-level assignment would run).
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
vi.mock('@/lib/repository', () => {
    const saved = new Map<string, string>();
    return {
        getRepository: () => ({
            saveProject: async (p: any) => { saved.set(p.id, JSON.stringify(p)); },
            loadProject: async (id: string) => (saved.has(id) ? JSON.parse(saved.get(id)!) : null),
            listProjectIds: async () => Array.from(saved.keys()),
            listProjects: async () => [],
            deleteProject: async (id: string) => { saved.delete(id); },
            saveRestorePoint: async () => {},
            listRestorePoints: async () => [],
            deleteRestorePoint: async () => {},
            loadRestorePoint: async () => null,
        }),
    };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));
// Step 2: the Studio Bridge's route() answers the script read with the shelf's recorded answer (no paid AI call).
vi.mock('@/lib/studio-bridge', async (orig) => ({
    ...(await orig<typeof import('@/lib/studio-bridge')>()),
    route: async () => {
        const { shelfRoute } = await import('./shelf');
        shelfRoute.calls++;
        if (shelfRoute.answer === null) throw new Error('no recorded answer for this script');
        return { provider: 'fal-llm', cost: 0, metadata: { text: shelfRoute.answer, model: 'recorded-fixture', inputTokens: 1, outputTokens: 1 } };
    },
}));
vi.mock('@/lib/usage-recorder', async (orig) => ({ ...(await orig<typeof import('@/lib/usage-recorder')>()), recordTextUsage: () => Promise.resolve() }));

import { importOnShelf, shelfNow, fixture, privateScript, techFixtureOf, type ShelfRead } from './shelf';
import { materializeScenesFromScreenplay } from '@/lib/materialize-scenes';
import { generateShotList } from '@/hooks/use-concept-pipeline';
import { linkShotList, resolveSpans } from '@/lib/shot-script-link';
import { entityNameKey } from '@/lib/entity-name-key';
import { isPageMark, TITLE_CUE_RE } from '@/lib/screenplay-model';
import { linesOfShot, wholeRun, castOfLines } from '@/lib/technical-script/tech-lines';
import { buildShotPackage, packageStop } from '@/lib/shot-package';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';

/** `step2` = the script has a character intro AND a person only seen in a photo (R7/R8 apply). */
const SHELF: Array<{ name: string; text: () => string | null; photoOnly?: string; step2?: boolean }> = [
    { name: 'standin-quarter.fountain', text: () => fixture('standin-quarter.fountain'), photoOnly: 'daniel' },
    { name: 'same-heading.fountain', text: () => fixture('same-heading.fountain') },
    // KLOTHO-B (2026-11-17): a made-up stand-in of the live Klotho shape — a page mark "2.2." mid-scene, a narrator
    // between action lines, a CAPS name only said in narration (VESPERA), an "ON SCREEN:" + name + title end card.
    // Its recorded answer is shaped like the live bad one (sticky voice, the end card as a speaker, VESPERA a character).
    { name: 'standin-narrator.fountain', text: () => fixture('standin-narrator.fountain'), step2: true /* no photo-only person: VESPERA is a word in the narration/title */ },
    { name: 'PRIVATE A-QUARTER-TO-DEATH.txt', text: privateScript, photoOnly: 'josh' },
];

/** A shot's words, piece by piece, as a reader sees them (the " · " pieces; @NAME marks and the dialogue wrapper off). */
function pieces(action: string): string[] {
    return action.split(/ · |\n/).map((p) => p.trim()).filter(Boolean)
        .map((p) => p.replace(/^@?[^:"]+?:\s*"([\s\S]*)"$/, '$1').replace(/@(\w)/g, '$1').trim());
}
/** A sentence ends: . ! ? … (an interruption -- / — counts), then any closing quote / bracket. */
const ENDS = /(?:[.!?…]|--|-)["”'’)\]]*$/;
const DIVIDER = /^\s*(EPISODE|ACT|PART|CHAPTER|BOOK)\s+([0-9]+|[IVXLC]+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN)\b[^a-z]*$/i;
const FLOWING = new Set(['action', 'dialogue']);

for (const script of SHELF) {
    const text = script.text();
    describe.skipIf(!text)(`script shelf — ${script.name}`, () => {
        let r: ShelfRead;
        beforeEach(async () => { r = await importOnShelf(text!, script.name.replace(/^PRIVATE /, '')); });

        it('R1 no shot\'s words end mid-sentence, and the screenplay lines have the PDF wraps rejoined', () => {
            // Owner (2026-11-16): "actions inside dialogue = their own line" — "Traffic was horrible (Noticing the broken
            // glass) What happened?" is cut by the WRITER's own bracket, not by the app: the dialogue part right before
            // a "(" in its line, and the "(…)" action itself, are whole.
            const lineText = (s: { sourceLineIds?: string[] }) => (s.sourceLineIds ?? []).map((id) => r.lines.find((l) => l.id === id)?.text ?? '').join(' ').replace(/\s+/g, ' ');
            const writersBreak = (s: { sourceLineIds?: string[] }, p: string) => /^\(.*\)$/.test(p) || lineText(s).includes(`${p} (`);
            const cut = r.shotRows.flatMap((s) => pieces(s.action).filter((p) => !ENDS.test(p) && !DIVIDER.test(p) && !writersBreak(s, p)).map((p) => `${s.id.slice(-5)}: "${p}"`));
            expect(cut, 'shot words cut mid-sentence').toEqual([]);
            const wraps: string[] = [];
            r.lines.forEach((l, i) => {
                const next = r.lines[i + 1];
                if (next && FLOWING.has(l.type) && FLOWING.has(next.type) && !ENDS.test(l.text.trim()) && /^[a-z(]/.test(next.text.trim()) && !DIVIDER.test(l.text)) {
                    wraps.push(`"${l.text.trim().slice(-30)}" / "${next.text.trim().slice(0, 30)}"`);
                }
            });
            expect(wraps, 'screenplay lines still broken at a PDF wrap').toEqual([]);
        });

        it('R2 an "EPISODE n:" / "ACT n" title is a divider: never a shot, never inside a shot\'s words', () => {
            const dividers = r.lines.filter((l) => DIVIDER.test(l.text));
            for (const d of dividers) expect(FLOWING.has(d.type), `"${d.text}" is typed ${d.type}`).toBe(false);
            const ids = new Set(dividers.map((d) => d.id));
            const inShots = r.shotRows.filter((s) => (s.sourceLineIds ?? []).some((id) => ids.has(id)) || pieces(s.action).some((p) => DIVIDER.test(p)));
            expect(inShots.map((s) => s.action)).toEqual([]);
        });

        it('R3 ONE Bible entry per character / prop / location — every spelling (’ vs \', caps, the, V.O.) is one', () => {
            const seen = new Map<string, string[]>();
            for (const e of r.bibleEntities) {
                const k = `${e.type === 'prop' ? 'object' : e.type}:${entityNameKey(e.type, e.name)}`;
                seen.set(k, [...(seen.get(k) ?? []), `${e.id} "${e.name}"`]);
            }
            expect([...seen.values()].filter((v) => v.length > 1), 'twin entries').toEqual([]);
            // every scene heading's place is ONE location entry — counted with the shelf's OWN plain fold (not the rule
            // under test, so breaking the rule can't hide here)
            const place = (h: string) => h.replace(/^\s*(INT|EXT)\.\s*/i, '').replace(/\s+[-–—]\s+\S+$/, '').replace(/[’‘`´]/g, "'").trim().toLowerCase();
            const places = new Set(r.scenes.map((s) => place(s.heading)));
            expect(r.bibleEntities.filter((e) => e.type === 'location').length).toBe(places.size);
        });

        it('R4 importing / re-reading the same script again never multiplies shots (every shot-building door)', async () => {
            const ids = () => shelfNow().shotRows.map((s) => s.id).sort();
            const first = ids();
            expect(first.length).toBeGreaterThan(0);
            // the shot list's own re-read (ShotListPanel on mount) and Coverage's
            materializeScenesFromScreenplay(shelfNow().lines);
            expect(ids(), 'materialize again').toEqual(first);
            // the wizard's "Generate Shot List" (use-concept-pipeline → buildShotListFromScreenplay)
            const concept = useProjectStore.getState().selectedConcept();
            await generateShotList(concept!.id);
            expect(ids(), 'Generate Shot List').toEqual(first);
            // the same file imported again into the same project (new line ids)
            await importOnShelf(text!, 'again.fountain', { fresh: false, mode: 'replace' });
            expect(ids(), 're-import').toEqual(first);
            expect(shelfNow().scenes.length).toBe(shelfNow().lines.filter((l) => l.type === 'scene-heading').length);
        });

        it('R5 every shot links to its script words right after import (spans + line ids on real lines; no "can\'t find its words")', () => {
            const lineIds = new Set(r.lines.map((l) => l.id));
            for (const s of r.shotRows) {
                expect(s.sourceLineIds?.length, `${s.action.slice(0, 40)} has no line ids`).toBeGreaterThan(0);
                for (const id of s.sourceLineIds!) expect(lineIds.has(id)).toBe(true);
                expect(s.scriptSpans?.length, `${s.action.slice(0, 40)} has no script spans`).toBeGreaterThan(0);
                expect(resolveSpans(s.scriptSpans, r.lines), `${s.action.slice(0, 40)} spans don't resolve`).not.toBeNull();
            }
            const { unlinked } = linkShotList(r.scenes, r.shotRows, r.lines);
            expect([...unlinked].map((id) => r.shotRows.find((s) => s.id === id)?.action.slice(0, 50))).toEqual([]);
        });

        it('R6 every shot carries its scene\'s location (the Bible location id the Storyboard + Coverage read)', () => {
            for (const s of r.shotRows) {
                const scene = r.scenes.find((x) => x.id === s.sceneId)!;
                const loc = r.bibleEntities.find((e) => e.id === s.locationId);
                expect(loc, `shot "${s.action.slice(0, 30)}" has no location`).toBeDefined();
                expect(loc!.type).toBe('location');
                expect(entityNameKey('location', loc!.name)).toBe(entityNameKey('location', scene.heading));
            }
        });

        it('T4 two scenes with the SAME heading stay two scenes, each with its own shots', () => {
            const headings = r.lines.filter((l) => l.type === 'scene-heading');
            expect(r.scenes.length).toBe(headings.length);
            for (const sc of r.scenes) expect(r.shotRows.some((s) => s.sceneId === sc.id), `${sc.heading} has no shot`).toBe(true);
        });

        // KLOTHO-B (owner 2026-11-17): PDF page marks became narrator lines, were shot, read aloud and billed.
        it('R14 a page mark ("2.", "2.2.", "Page 3", "(CONTINUED)") is never a line, a tech line, a shot or a read', () => {
            expect(r.lines.filter((l) => isPageMark(l.text)).map((l) => l.text)).toEqual([]);
            const tls = r.scenes.flatMap((s) => s.techLines ?? []);
            expect(tls.filter((t) => isPageMark(t.text)).map((t) => t.text)).toEqual([]);
            expect(r.shotRows.filter((s) => pieces(s.action).some(isPageMark)).map((s) => s.action)).toEqual([]);
        });

        // KLOTHO-B: the end card "ON SCREEN:" / "KLOTHEA BIO" / "Klotho First" became a speaker, a Principal card and a person mark.
        it('R15 an ON SCREEN title is never a speaker or a person: one title line, never a shot, never read, no card', () => {
            const titles = r.lines.filter((l) => TITLE_CUE_RE.test(l.text));
            for (const t of titles) expect(t.type, `"${t.text}"`).toBe('transition');
            expect(titles.filter((t) => /:\s*$/.test(t.text)).map((t) => t.text), 'a bare "ON SCREEN:" left alone').toEqual([]);
            const ids = new Set(titles.map((t) => t.id));
            expect(r.shotRows.filter((s) => (s.sourceLineIds ?? []).some((id) => ids.has(id))).map((s) => s.action)).toEqual([]);
            const tls = r.scenes.flatMap((s) => s.techLines ?? []);
            expect(tls.filter((t) => t.sourceLineIds.some((id) => ids.has(id)) && (t.kind !== 'divider' || t.speaker)).map((t) => t.text)).toEqual([]);
            if (script.name === 'standin-narrator.fountain') {
                const people = r.bibleEntities.filter((e) => e.type === 'character').map((e) => entityNameKey('character', e.name));
                expect(people).not.toContain(entityNameKey('character', 'LUMEN LABS'));   // the end card's name
                expect(people).not.toContain(entityNameKey('character', 'VESPERA'));      // a CAPS word said in narration
                expect(people).toContain(entityNameKey('character', 'VOICE OVER'));
                // AD-FIX F4 (KR-17): "ON SCREEN: and VOICE OVER." = the narrator's words shown (a title) AND spoken (his line stays)
                expect(tls.filter((t) => t.kind === 'divider').map((t) => t.text)).toEqual(['ON SCREEN: First VESPERA... then the rest.', 'ON SCREEN: LUMEN LABS Vespera First']);
                expect(tls.filter((t) => t.kind === 'dialogue' && t.text === 'First VESPERA... then the rest.').length).toBe(1);
            }
        });

        // Step 2 (the AI technical script: a description fills the Bible card, never a shot) — green with a recorded answer
        if (!script.photoOnly && !script.step2) return;
        const step2 = techFixtureOf(script.name.replace(/^PRIVATE /, '')) ? it : it.fails;
        // Owner (2026-11-16, Step 2b): "a technical line / shot is never ONLY a character description; a whole action
        // sentence that mentions a person's age is allowed" ("She and her handsome husband JOSH, 40s, look like…" = action).
        step2('R7 no shot piece is ONLY a character description (an intro "MARIA. 40s. Elegant…" / a card\'s look words)', () => {
            const intro = /^[A-Z][A-Z' ]{1,30}[.,]\s*\(?\d0s\)?\./; // opens an intro: "MARIA. 40s." (never "JOSH, 40s, look…")
            const low = (x: string) => x.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase().replace(/[.,;:!?]+$/, '');
            const descs = r.bibleEntities.filter((e) => e.type === 'character')
                .flatMap((e) => [e.profile?.text, e.wardrobe, e.psychologicalProfile]).filter((x): x is string => typeof x === 'string' && !!x.trim()).map(low);
            const onlyDesc = (p: string) => p.split(/(?<=[.!?…])\s+/).map(low).filter(Boolean).every((x) => descs.some((d) => d.includes(x)));
            const bad = r.shotRows.flatMap((s) => pieces(s.action).filter((p) => intro.test(p) || onlyDesc(p)).map((p) => `${s.id.slice(-5)}: "${p.slice(0, 60)}"`));
            expect(bad).toEqual([]);
        });

        // Step 2 (presence per line: present / mentioned / photo / memory / voice)
        step2('R8 a person only mentioned / in a photo (Daniel, Josh) is in no shot\'s cast', () => {
            const absent = r.bibleEntities.filter((e) => e.type === 'character' && entityNameKey('character', e.name) === script.photoOnly);
            const castOf = (s: ShelfRead['shotRows'][number]) => s.characterIds.length ? s.characterIds : (r.scenes.find((x) => x.id === s.sceneId)?.characterIds ?? []);
            const leaks = r.shotRows.filter((s) => absent.some((a) => castOf(s).includes(a.id)));
            expect(leaks.map((s) => s.action.slice(0, 40))).toEqual([]);
            expect(r.shotRows.some((s) => castOf(s).length > 0)).toBe(true);
        });

        // KLOTHO-B (owner 2026-11-17): the narrator was 'voice' on every action line from his first line on (sticky).
        step2('R16 presence is per line: a voice is on the lines that person speaks, never carried onto the lines between', () => {
            const tls = r.scenes.flatMap((s) => s.techLines ?? []);
            expect(tls.length).toBeGreaterThan(0);
            const sticky = tls.flatMap((t) => Object.entries(t.presence).filter(([id, st]) => st === 'voice' && t.speaker !== id).map(([id]) => `"${t.text.slice(0, 30)}": ${id}`));
            expect(sticky).toEqual([]);
            if (script.name === 'standin-narrator.fountain') {
                const vo = r.bibleEntities.find((e) => entityNameKey('character', e.name) === entityNameKey('character', 'VOICE OVER'))!;
                expect(tls.filter((t) => t.presence[vo.id] === 'voice').map((t) => t.text)).toEqual(['This is your body, a thousand voices in tune.', 'This is VESPERA.', 'First VESPERA... then the rest.']);
            }
        });

        // Step 3 (owner 2026-11-16): shots are built ON TOP of the technical lines — never inside half a line.
        step2('R9 every tech line is covered by ≥1 shot after a read, and every shot covers only WHOLE tech lines (one run, no divider)', () => {
            const read = r.scenes.filter((s) => s.techLines?.length);
            expect(read.length).toBeGreaterThan(0);
            for (const sc of read) {
                const rows = r.shotRows.filter((x) => x.sceneId === sc.id);
                const open = sc.techLines!.filter((t) => t.kind !== 'divider' && !rows.some((x) => linesOfShot(x).includes(t.id)));
                expect(open.map((t) => t.text), `${sc.heading}: lines with no shot`).toEqual([]);
                const bad = rows.filter((x) => linesOfShot(x).length && wholeRun(sc.techLines!, linesOfShot(x)).join() !== linesOfShot(x).join());
                expect(bad.map((x) => x.action.slice(0, 40)), `${sc.heading}: shots not on whole lines`).toEqual([]);
            }
        });

        // Step 4 (owner 2026-11-16): every shot gets its FULL package from the technical script, or a loud stop.
        step2('R10 every shot\'s package has words, a location, and only present people in its cast', () => {
            const project = useProjectStore.getState().project!;
            for (const s of r.shotRows) {
                const pkg = buildShotPackage(s, project, r.lines);
                const label = s.action.slice(0, 40);
                expect(pkg.words.text.trim(), `${label}: no words`).not.toBe('');
                expect(pkg.location, `${label}: no location`).not.toBeNull();
                const tls = (r.scenes.find((x) => x.id === s.sceneId)?.techLines ?? []).filter((t) => linesOfShot(s).includes(t.id));
                const present = new Set(castOfLines(tls));
                const cast = pkg.present.map((x) => x.id);
                expect(cast.filter((id) => tls.length && !present.has(id)), `${label}: cast not present on its lines`).toEqual([]);
                expect(packageStop(pkg), `${label}`).toBeNull();
            }
        });

        // S24 (owner 2026-11-16): a character is a face AND a voice — line reads are made on the tech lines.
        step2('R11 every line read belongs to a dialogue tech line and its speaker\'s card voice', async () => {
            const R = await import('@/lib/line-reads-run');
            const { lineReadProblems, spokenWords } = await import('@/lib/line-reads');
            const { HOUSE_VOICE_CELL, ELEVEN_VOICES } = await import('@/lib/house-voices');
            const sent: Array<{ text: string; voiceId: string }> = [];
            R._setTruthForTests(async () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-16' }));
            R._setVoicePostForTests(async (b) => { sent.push({ text: String(b.text), voiceId: String(b.voiceId) }); return { audioUrl: 'blob-free:read', cellId: HOUSE_VOICE_CELL }; });
            vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob([new Uint8Array([1])], { type: 'audio/mpeg' }))));
            try {
                const scenes = useProjectStore.getState().project!.scenes.filter((s) => s.techLines?.length);
                const dialogue = scenes.flatMap((s) => s.techLines!.filter((t) => t.kind === 'dialogue' && t.speaker && spokenWords(t.text)));
                expect(dialogue.length).toBeGreaterThan(0);
                [...new Set(dialogue.map((t) => t.speaker!))].forEach((id, i) => R.pickCharacterVoice(id, ELEVEN_VOICES[i % ELEVEN_VOICES.length]));
                for (const t of dialogue) await R.makeLineRead(t.id);
                const p = useProjectStore.getState().project!;
                expect(p.lineReads?.length).toBe(dialogue.length);
                expect(lineReadProblems(p)).toEqual([]);
                expect(sent.map((x) => x.text)).toEqual(dialogue.map((t) => spokenWords(t.text)));
                // an action line is never read
                const action = scenes.flatMap((s) => s.techLines!.filter((t) => t.kind === 'action'))[0];
                if (action) await expect(R.makeLineRead(action.id)).rejects.toThrow(/Only a dialogue line/);
            } finally { vi.unstubAllGlobals(); }
        });

        // S25 (owner 2026-11-16, option A): the Storyboard shot is a PACKAGE Muybridge cooks — nothing silently dropped.
        step2('R12 a shot\'s video request never carries an ingredient not in its plan.uses, and every package item is used or listed as skipped', async () => {
            const { videoPlanForRow, videoRequestOfPlan, packageItemIds } = await import('@/lib/shot-video-plan');
            const { MENU_MODELS } = await import('@/lib/menu-models');
            const project = useProjectStore.getState().project!;
            // first frame only · references (no sound) · sound (no references) — the grid's own rows
            const picks = ['fal-kling|kling-v2.6', 'fal-kling-v4|kling-v4', 'fal-ltx|ltx-2-5-fast'];
            for (const s of r.shotRows) for (const startFrom of ['first-frame', 'ingredients'] as const) for (const pick of picks) {
                const plan = videoPlanForRow(s, project, r.lines, { startFrom, pick, models: MENU_MODELS, shotName: 'Shot', seconds: 5 });
                const label = `${s.action.slice(0, 30)} · ${startFrom} · ${pick}`;
                const said = new Set([...plan.uses, ...plan.skips].map((x) => `${x.kind}:${x.id ?? ''}`));
                expect(packageItemIds(buildShotPackage(s, project, r.lines), startFrom).filter((k) => !said.has(k)), `${label}: package items neither used nor skipped`).toEqual([]);
                const req = videoRequestOfPlan(plan);
                const used = new Set(plan.uses.map((u) => u.key).filter(Boolean));
                const sent = [req.firstKey, req.audioKey, ...req.refs.map((x) => x.key)].filter(Boolean);
                expect(sent.filter((k) => !used.has(k)), `${label}: sent but not in uses`).toEqual([]);
                expect(plan.uses.some((u) => plan.skips.some((k) => k.kind === u.kind && k.id === u.id && k.key === u.key)), `${label}: both used and skipped`).toBe(false);
            }
        });

        // KLOTHO-A (owner 2026-11-17): a voice-only person is never a body.
        step2('R13 a person with no \'present\' line is never on the floor plan, never In frame, no tier; photo-only = "photo" (keeps a face)', async () => {
            const { voiceOnlyIds, screenLineCounts, offScreenKind } = await import('@/lib/character-kind');
            const { blockScene } = await import('@/components/coverage/coverage-actions');
            const { castFolders } = await import('@/components/bible/cast-folders');
            const { speakingNames } = await import('@/lib/background-cast');
            const { shotCast } = await import('@/lib/shot-bible-context');
            const p0 = useProjectStore.getState().project!;
            const voices = voiceOnlyIds(p0.bibleEntities, p0.scenes);
            const { present, named } = screenLineCounts(p0.scenes);
            const people = p0.bibleEntities.filter((e) => e.type === 'character' && e.castKind !== 'background-group' && !e.isGroup);
            expect(people.filter((e) => named.has(e.id) && !present.has(e.id) && !voices.has(e.id)).map((e) => e.name), 'no present line but not voice-only').toEqual([]);
            if (script.photoOnly) {
                const who = people.filter((e) => e.id.includes(script.photoOnly!));
                expect(who.length, `${script.photoOnly} has a card`).toBeGreaterThan(0);
                for (const e of who) expect(offScreenKind(e, p0.scenes), `${e.name} (photo only) is "In a photo only" — keeps the face`).toBe('photo');
            }
            for (const sc of p0.scenes.filter((x) => x.techLines?.length)) {
                const cov = blockScene(sc.id);
                expect(Object.values(cov.actorPositions).filter((a) => voices.has(a.id)).map((a) => a.name), `${sc.heading}: on the floor plan`).toEqual([]);
            }
            const p = useProjectStore.getState().project!;
            for (const s of p.shotRows) expect(shotCast(s, r.lines, p.bibleEntities, p).inFrame.filter((id) => voices.has(id)), `${s.action.slice(0, 40)}: In frame`).toEqual([]);
            const f = castFolders(p.bibleEntities, speakingNames(r.lines), p.scenes);
            expect([...f.principal, ...f.supporting, ...f.background].filter((x) => voices.has(x.id)).map((x) => x.name), 'a voice with a tier').toEqual([]);
        });
    });
}

describe('script shelf — the screenplay store is the one the shelf read', () => {
    it('the shelf reads the Writer\'s Room lines (not a copy)', async () => {
        const r = await importOnShelf(fixture('standin-quarter.fountain'));
        expect(r.lines).toBe(useScreenplayStore.getState().document!.lines);
    });
});
