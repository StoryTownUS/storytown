/* LOCK (owner 2026-11-17, KLOTHO-A): a VOICE-ONLY person (narrator / V.O. / anyone with no 'present' tech line) is
   NEVER a body — not on the floor plan, never "In frame", never a face / wardrobe card, never a Principal.
   Live (Klotho Fresh, KF-4…KF-7): the Bible card "Voice Over" = CAST #1 · PRINCIPAL with "+ face" and Wardrobe desks,
   the CONDUCTOR hidden as Background; Blocking put "Voice Over" + "Klothea Bio" marks in front of 1A/1B and the
   shot list flipped to "In frame: Voice Over, …". Stand-in project below; no paid call anywhere. */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => (globalThis as { __klothoLoad?: unknown }).__klothoLoad ?? null,
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useErrorLogStore } from '@/stores/error-log-store';
import { createProject, createScene, createShotRow, type Project, type TechLine } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { voiceOnlyIds, isVoiceOnly } from '@/lib/character-kind';
import { castFolders } from '@/components/bible/cast-folders';
import { BackgroundCastView } from '@/components/bible/BackgroundCastPanel';
import { speakingNames } from '@/lib/background-cast';
import { blockScene, placeCharacter, readSceneCoverage, placeableCharactersOf } from '@/components/coverage/coverage-actions';
import { parkVoiceOnlyMarks, setOnScreen } from '@/lib/bible-actions';
import { shotCast, shotFrameNames } from '@/lib/shot-bible-context';
import { syncVoiceMarks } from '@/lib/coverage/model';
import { AD_COVERAGE_TOOLS } from '@/lib/assistant-director/ad-coverage-tools';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. LARGE GLORIOUS SYMPHONY HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'At the conductor’s podium, the conductor taps his wand.' },
    { id: 'c1', type: 'character', text: 'VOICE OVER' },
    { id: 'd1', type: 'dialogue', text: 'This is your body, trillions of cells, all working in harmony.' },
    { id: 'a2', type: 'action', text: 'He steps in to position and looks at his orchestra.' },
    { id: 'c2', type: 'character', text: 'KLOTHEA BIO' },
    { id: 'd2', type: 'dialogue', text: 'Klotho First' },
];
const tl = (id: string, kind: TechLine['kind'], text: string, src: string, presence: TechLine['presence'], speaker?: string): TechLine =>
    ({ id, kind, text, sourceLineIds: [src], presence, ...(speaker ? { speaker } : {}) });
const TECH: TechLine[] = [
    tl('tl-1', 'action', 'At the conductor’s podium, the conductor taps his wand.', 'a1', { conductor: 'present' }),
    tl('tl-2', 'dialogue', 'This is your body, trillions of cells, all working in harmony.', 'd1', { narrator: 'voice', conductor: 'present' }, 'narrator'),
    tl('tl-3', 'action', 'He steps in to position and looks at his orchestra.', 'a2', { conductor: 'present', orchestra: 'present' }),
    tl('tl-4', 'dialogue', 'Klotho First', 'd2', { klothea: 'voice' }, 'klothea'),
];

function fixture(): Project {
    const p = createProject('Klotho stand-in');
    const s1 = createScene('INT. LARGE GLORIOUS SYMPHONY HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['conductor', 'narrator', 'klothea'];
    s1.techLines = TECH.map((t) => ({ ...t }));
    p.scenes = [s1];
    p.shotRows = TECH.map((t, i) => createShotRow('scene-1', i, t.text, { id: `shot-${i + 1}`, shotFraming: 'WS', sourceLineIds: t.sourceLineIds, techLineId: t.id, techLineIds: [t.id] }));
    p.bibleEntities = [
        { id: 'conductor', name: 'CONDUCTOR', type: 'character' } as never,
        { id: 'narrator', name: 'Voice Over', type: 'character' } as never,
        { id: 'klothea', name: 'Klothea Bio', type: 'character' } as never,
        { id: 'orchestra', name: 'ORCHESTRA', type: 'character', castKind: 'background-group', headcount: 60 } as never,
    ];
    return p;
}
const project = () => useProjectStore.getState().project!;

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

describe('KLOTHO-A · THE voice-only rule (one function)', () => {
    it('a person with only voice / mentioned / photo / memory lines, or a V.O. name, is voice-only; a present one is a body', () => {
        const v = voiceOnlyIds(project().bibleEntities, project().scenes);
        expect([...v].sort()).toEqual(['klothea', 'narrator']);
        // a V.O. NAME is voice-only even with no tech lines; a card the script never names keeps its body
        expect(isVoiceOnly({ id: 'x', name: 'Narrator', type: 'character' }, [])).toBe(true);
        expect(isVoiceOnly({ id: 'y', name: 'Maya', type: 'character' }, [])).toBe(false);
        // the hand switch wins both ways
        expect(isVoiceOnly({ id: 'narrator', name: 'Voice Over', type: 'character', onScreen: true }, project().scenes)).toBe(false);
        expect(isVoiceOnly({ id: 'conductor', name: 'CONDUCTOR', type: 'character', onScreen: false }, project().scenes)).toBe(true);
    });
});

describe('KLOTHO-A · cast tiers', () => {
    it('the conductor (on screen, silent) is Principal; the narrator and the title voice are under Voices, never a tier', () => {
        const f = castFolders(project().bibleEntities, speakingNames(LINES), project().scenes);
        expect(f.principal.map((p) => p.id)).toEqual(['conductor']);
        expect(f.background.map((p) => p.id)).toEqual([]);
        expect(f.voices!.map((p) => p.id).sort()).toEqual(['klothea', 'narrator']);
        const html = renderToStaticMarkup(<BackgroundCastView groups={[]} folders={f} defaultOpen onCreateGroup={() => {}} onAddSeats={() => {}} onFeature={() => {}} onUnfeature={() => {}} />);
        expect(html).toContain('2 off screen');
        expect(html).toContain('Voice Over · Voice only');
        expect(html).toContain('data-cast-voice="narrator"');
    });
});

describe('KLOTHO-A · the Bible card', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/bible/BibleStudio.tsx'), 'utf8');
    it('a voice-only card: "Voice only" mark, NO face, no cast/lookalike, no Wardrobe, no continuity strip, no desks; the voice stays', () => {
        expect(src).toContain("if (offKind) return OFF_SCREEN_WORDS[offKind];");
        expect(src).toContain("const noFace = offKind === 'voice' || offKind === 'mentioned';"); // KLOTHO-A2: photo keeps it
        expect(src).toContain('{!noFace && <button');                          // the face slot / Generate main image
        expect(src).toContain('{!noFace && <CastRefs');                         // Actor or lookalike
        expect(src).toContain('{!voiceOnly && <div className="bdp-field"><span className="bdp-label">Wardrobe</span>');
        expect(src).toContain('{!voiceOnly && <ContinuityStrip');
        expect(src).toContain('{char && deskDept && glance && !voiceOnly && (');  // Wardrobe / Makeup & Hair desks
        expect(src).toMatch(/<CharacterVoiceLine entityId=\{entityId\} \/>/);  // not gated
        expect(src).toContain('offScreenKind(savedEntity, projScenes)');       // THE rule, no second copy
        expect(src).toContain('data-voice-only=""');                           // board card mark
    });
    it('the hand switch "On screen" is saved by id, read back, and goes back to the script\'s answer', () => {
        setOnScreen('narrator', true);
        expect(project().bibleEntities.find((e) => e.id === 'narrator')!.onScreen).toBe(true);
        expect(voiceOnlyIds(project().bibleEntities, project().scenes).has('narrator')).toBe(false);
        setOnScreen('narrator', undefined);
        expect(voiceOnlyIds(project().bibleEntities, project().scenes).has('narrator')).toBe(true);
        expect(() => setOnScreen('orchestra', true)).toThrow(/crowd/);
    });
});

describe('KLOTHO-A · the floor plan', () => {
    it('auto-blocking places the conductor only — never the narrator or the title voice', () => {
        const cov = blockScene('scene-1');
        expect(Object.keys(cov.actorPositions)).toContain('conductor');
        expect(Object.keys(cov.actorPositions)).not.toContain('narrator');
        expect(Object.keys(cov.actorPositions)).not.toContain('klothea');
        expect(placeableCharactersOf('scene-1').map((c) => c.id)).not.toContain('narrator');
    });
    it('placing a voice-only person by hand (and the AD door) refuses with a plain reason', async () => {
        blockScene('scene-1');
        expect(() => placeCharacter('scene-1', 'narrator', { x: 3, y: 3 })).toThrow('Voice Over is a voice only — not placed on the floor.');
        const tool = AD_COVERAGE_TOOLS.find((t) => t.key === 'placeCharacterOnFloorPlan')!;
        const r = await tool.run({ scene: 'scene-1', character: 'Voice Over', x: 3, y: 3 });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/voice only — not placed on the floor/);
        expect(readSceneCoverage('scene-1')!.actorPositions.narrator).toBeUndefined();
    });
    it('a saved narrator mark goes OFF the plan (kept, not deleted), said once in the Bell; Undo = "On screen" brings it back', () => {
        const cov = blockScene('scene-1');
        const mark = { id: 'narrator', name: 'Voice Over', x: cov.actorPositions.conductor.x, y: cov.actorPositions.conductor.y + 0.5, facingDeg: 90 };
        useProjectStore.getState().setCoverageActorPosition('scene-1', mark);
        useErrorLogStore.getState().clearAll();
        expect(parkVoiceOnlyMarks()).toEqual(['Voice Over']);
        const after = readSceneCoverage('scene-1')!;
        expect(after.actorPositions.narrator).toBeUndefined();
        expect(after.voiceMarks?.narrator).toMatchObject({ x: mark.x, y: mark.y });
        const bellLines = useErrorLogStore.getState().entries.filter((e) => e.message.includes('Voice Over was on the floor plan — a voice only, now off the plan.'));
        expect(bellLines).toHaveLength(1);
        expect(parkVoiceOnlyMarks()).toEqual([]); // once
        // the Bell's Undo = the hand switch: the mark comes back where it was
        setOnScreen('narrator', true);
        expect(readSceneCoverage('scene-1')!.actorPositions.narrator).toMatchObject({ x: mark.x, y: mark.y });
        expect(readSceneCoverage('scene-1')!.voiceMarks?.narrator).toBeUndefined();
    });
    it('syncVoiceMarks is pure: nothing to move = the same object back', () => {
        const c = { s: { sceneId: 's', floorPlan: { id: 'p', walls: [], actors: [] }, setups: [], lines: [], actorPositions: {} } } as never;
        expect(syncVoiceMarks(c, new Set(['narrator'])).coverage).toBe(c);
    });
});

describe('KLOTHO-A · "In frame" on shots', () => {
    it('a narrator mark standing in a camera\'s view never puts the narrator In frame; "On screen" by hand restores the body', () => {
        const cov = blockScene('scene-1');
        const c = cov.actorPositions.conductor;
        // the live bug: a mark right beside the conductor, where every camera looks
        useProjectStore.getState().setCoverageActorPosition('scene-1', { id: 'narrator', name: 'Voice Over', x: c.x + 0.3, y: c.y, facingDeg: 90 });
        const p = project();
        for (const row of p.shotRows) {
            const cast = shotCast(row, LINES, p.bibleEntities, p);
            expect(cast.inFrame, row.id).not.toContain('narrator');
            expect(cast.inFrame, row.id).not.toContain('klothea');
            expect(shotFrameNames(cast, p.bibleEntities).inFrame).not.toMatch(/Voice Over|Klothea/);
        }
        // the narrator is still in the scene: "Off frame: Voice Over" — AD-FIX F4 (KR-15): only on the shot whose line carries his voice
        expect(shotFrameNames(shotCast(p.shotRows[1], LINES, p.bibleEntities, p), p.bibleEntities).offFrame).toMatch(/Voice Over/);
        expect(shotFrameNames(shotCast(p.shotRows[0], LINES, p.bibleEntities, p), p.bibleEntities).offFrame ?? '').not.toMatch(/Voice Over/);
        // On screen by hand → a body: a camera that sees the mark lists them
        setOnScreen('narrator', true);
        const q = project();
        expect(Object.keys(readSceneCoverage('scene-1')!.actorPositions)).toContain('narrator');
        expect(q.shotRows.some((row) => shotCast(row, LINES, q.bibleEntities, q).inFrame.includes('narrator'))).toBe(true);
    });
    it('the AD\'s floor-plan read-back names who is on the plan and who is voice only', async () => {
        blockScene('scene-1');
        const r = await AD_COVERAGE_TOOLS.find((t) => t.key === 'readFloorPlan')!.run({ scene: 'scene-1' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/CONDUCTOR/);
        expect(r.message).toMatch(/Voice only \(not on the floor plan, never in frame\): Voice Over, Klothea Bio\./);
    });
});

/* ─── KLOTHO-A2 (owner 2026-11-17): a person seen ONLY IN A PHOTO keeps a face; mentioned-only asks for none;
   old marks are parked on PROJECT LOAD. Live: a tester's script — JOSH only in the wedding photo lost his face slot. ─── */
import { offScreenKind, offScreenKinds } from '@/lib/character-kind';
import { buildShotPackage } from '@/lib/shot-package';
import { videoPlanOf } from '@/lib/shot-video-plan';
import type { ModelCapability } from '@/lib/capability-map';

function weddingFixture(): Project {
    const p = fixture();
    const s2 = createScene('INT. KITCHEN - NIGHT', 1); s2.id = 'scene-2';
    s2.characterIds = ['maria', 'josh', 'aunt'];
    s2.techLines = [
        tl('tl-w1', 'action', 'Maria looks at the wedding photo of Josh.', 'w1', { maria: 'present', josh: 'photo' }),
        tl('tl-w2', 'dialogue', 'Aunt Rosa would have hated it.', 'w2', { maria: 'present', aunt: 'mentioned' }, 'maria'),
    ];
    p.scenes = [...p.scenes, s2];
    p.shotRows = [...p.shotRows, createShotRow('scene-2', 0, 'Maria looks', { id: 'shot-w1', shotFraming: 'MS', techLineId: 'tl-w1', techLineIds: ['tl-w1'] })];
    p.bibleEntities = [...p.bibleEntities,
        { id: 'maria', name: 'Maria', type: 'character', media: { imageRef: 'bible-img:maria' } } as never,
        { id: 'josh', name: 'Josh', type: 'character', media: { imageRef: 'bible-img:josh' } } as never,
        { id: 'aunt', name: 'Aunt Rosa', type: 'character' } as never,
    ];
    return p;
}

describe('KLOTHO-A2 · one function, three answers', () => {
    beforeEach(() => { useProjectStore.setState({ project: weddingFixture() }); });

    it('voice / photo / mentioned / on screen; the hand switch still wins', () => {
        const p = project();
        expect(Object.fromEntries(offScreenKinds(p.bibleEntities, p.scenes))).toEqual({ narrator: 'voice', klothea: 'voice', josh: 'photo', aunt: 'mentioned' });
        expect(offScreenKind(p.bibleEntities.find((e) => e.id === 'maria'), p.scenes)).toBeNull();
        expect(offScreenKind({ id: 'josh', name: 'Josh', type: 'character', onScreen: true }, p.scenes)).toBeNull();
        // all three are never a body (same set every floor-plan / In-frame door reads)
        expect([...voiceOnlyIds(p.bibleEntities, p.scenes)].sort()).toEqual(['aunt', 'josh', 'klothea', 'narrator']);
    });

    it('Josh (photo only): face slot kept, no tier, listed off screen as "In a photo only"; Aunt (mentioned): no face asked', () => {
        const src = readFileSync(join(process.cwd(), 'src/components/bible/BibleStudio.tsx'), 'utf8');
        // the face slot is gated on noFace (voice / mentioned), NOT on off-screen — a photo person keeps it
        expect(src).toContain('{!noFace && <button');
        expect(src).not.toContain('{!voiceOnly && <button');
        const f = castFolders(project().bibleEntities, speakingNames(LINES), project().scenes);
        expect([...f.principal, ...f.supporting, ...f.background].map((x) => x.id)).not.toContain('josh');
        expect(f.voices!.find((v) => v.id === 'josh')!.kind).toBe('photo');
        expect(f.voices!.find((v) => v.id === 'aunt')!.kind).toBe('mentioned');
        const html = renderToStaticMarkup(<BackgroundCastView groups={[]} folders={f} defaultOpen onCreateGroup={() => {}} onAddSeats={() => {}} onFeature={() => {}} onUnfeature={() => {}} />);
        expect(html).toContain('Josh · In a photo only');
        expect(html).toContain('Aunt Rosa · Mentioned only');
        expect(html).toContain('Off screen · 4');
    });

    it('Josh is never on the floor plan, never In frame; his card picture rides in the photo prop', () => {
        const cov = blockScene('scene-2');
        expect(Object.keys(cov.actorPositions)).toContain('maria');
        expect(Object.keys(cov.actorPositions)).not.toContain('josh');
        expect(Object.keys(cov.actorPositions)).not.toContain('aunt');
        expect(() => placeCharacter('scene-2', 'josh', { x: 2, y: 2 })).toThrow('Josh is seen only in a photo — not placed on the floor.');
        const p = project();
        const row = p.shotRows.find((r) => r.id === 'shot-w1')!;
        expect(shotCast(row, LINES, p.bibleEntities, p).inFrame).toEqual(['maria']);
        const pkg = buildShotPackage(row, p, LINES);
        expect(pkg.present.map((x) => x.id)).toEqual(['maria']);
        const photo = pkg.props.find((x) => x.showIds?.includes('josh'))!;
        expect(photo.shows).toEqual(['Josh']);
        const ALL = { manifestId: 'test-all', modelId: 'm', name: 'Takes All', provider: 'fal', keyNeeded: 'fal', sources: [], verified: '',
            jobs: [{ job: 'text-to-video', inputs: ['text'], output: 'video' }] } as unknown as ModelCapability;
        const plan = videoPlanOf(pkg, { shotName: 'Storyboard Shot 2A', bible: p.bibleEntities, seconds: 5, startFrom: 'ingredients', pick: 'test-all|m', models: [ALL], refPlan: () => ({ takes: true, max: 9 }) });
        expect(plan.uses.filter((u) => u.kind === 'person').map((u) => u.id)).toEqual(['maria']);
        expect(plan.uses.find((u) => u.kind === 'prop' && u.key === 'bible-img:josh')).toMatchObject({ id: photo.id, label: expect.stringMatching(/^Josh's picture/) });
    });

    it('project LOAD parks an old narrator mark (kept, one Bell line, Undo = On screen) — not only when Coverage opens', async () => {
        const old = fixture();
        old.coverage = { 'scene-1': { sceneId: 'scene-1', floorPlan: { id: 'fp', walls: [], actors: [] }, setups: [], lines: [],
            actorPositions: { narrator: { id: 'narrator', name: 'Voice Over', x: 1, y: 2, facingDeg: 90 } } } } as never;
        (globalThis as { __klothoLoad?: unknown }).__klothoLoad = old;
        try {
            useProjectStore.setState({ project: null });
            useErrorLogStore.getState().clearAll();
            expect(await useProjectStore.getState().loadProjectByIdAsync(old.id)).toBe(true);
            const c = project().coverage!['scene-1'];
            expect(c.actorPositions.narrator).toBeUndefined();
            expect(c.voiceMarks?.narrator).toMatchObject({ x: 1, y: 2 });
            expect(useErrorLogStore.getState().entries.filter((e) => e.message.includes('Voice Over was on the floor plan — a voice only, now off the plan.'))).toHaveLength(1);
            setOnScreen('narrator', true); // the Undo
            expect(project().coverage!['scene-1'].actorPositions.narrator).toMatchObject({ x: 1, y: 2 });
        } finally { delete (globalThis as { __klothoLoad?: unknown }).__klothoLoad; }
    });
});
