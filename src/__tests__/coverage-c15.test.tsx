/* Coverage C15: the full shot-size scale (12 sizes, ONE table) + the camera card.
   - pure: the table's order/codes/lens/colours/groups, Simple groups, parsing, prompt words (untested placeholders)
   - schema: an old 5-code project loads unchanged; every size round-trips save → load (the store's real path)
   - pickers: Coverage margin menu (sizeMenu), Write's Create Shot, the AD tools all read the table
   - camera card: Simple = Size + In frame, Advanced + Angle/Move/Lens/Aperture, chosen = accent, Reads as;
     one click = one Ctrl+Z step; the AD tool calls the SAME function ("make 4C a full shot") */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
/** The save → load path keeps only what survives JSON (what IndexedDB/Supabase keep). */
const saved = new Map<string, string>();
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async (p: { id: string }) => { saved.set(p.id, JSON.stringify(p)); },
        loadProject: async (id: string) => (saved.has(id) ? JSON.parse(saved.get(id)!) : null),
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { stShownIn } from './st-select-helpers';
import { readFileSync, existsSync } from 'node:fs';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Framing, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import {
    LINE_SIZES, ALL_FRAMINGS, sizeMenu, simpleSizeOf, sizeColor, framingColor, framingLabel, framingLensMm,
    parseLineSize, parseSimpleSize, promptSizeOf, cameraRows, chosenValue, readsAs, parseCameraValue,
} from '@/lib/coverage';
import { __resetCoverageUndo, undoCoverage, redoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { drawLine, openSceneCoverage, readSceneCoverage } from '@/components/coverage/coverage-actions';
import { setShotCamera as setShotCameraAction, findShot } from '@/components/coverage/camera-actions';
import { setShotCamera, setCoverageLineSize, addCoverageLine } from '@/lib/assistant-director/ad-coverage-tools';
import { toFraming } from '@/lib/assistant-director/ad-quick-piece';
import CameraCard from '@/components/coverage/CameraCard';
import { buildCompileContext } from '@/engine/prompt-compiler';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: "INT. ROSIE'S DINER - NIGHT" },
    { id: 'a1', type: 'action', text: 'Rain streaks the windows. Neon hums.' },
    { id: 'a2', type: 'action', text: 'MAYA sits alone in the corner booth.' },
    { id: 'c1', type: 'character', text: 'MAYA' },
    { id: 'd1', type: 'dialogue', text: "You're late." },
];

function fixture(): Project {
    const p = createProject('Diner');
    const s1 = createScene("INT. ROSIE'S DINER - NIGHT", 0); s1.id = 'scene-1';
    p.scenes = [s1];
    p.shotRows = [
        createShotRow('scene-1', 0, 'Maya alone in the corner booth', {
            id: 'shot-b', shotFraming: 'MS', shotComposition: 'single', cameraAngle: 'eye-level',
            movement: 'push-in', focalLength: '50mm', aperture: 'f/2', sourceLineIds: ['a2'],
        }),
    ];
    return p;
}

beforeEach(() => {
    saved.clear();
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Diner', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});

const shot = (id = 'shot-b') => useProjectStore.getState().project!.shotRows.find((r) => r.id === id)!;

describe('pure: THE size table — the full scale', () => {
    it('12 sizes in the card\'s order, each with code, label, lens, colour and Simple group', () => {
        expect(LINE_SIZES.map((s) => s.label)).toEqual([
            'Extreme Wide', 'Master', 'Wide', 'Full', 'Medium Wide', 'Medium',
            'Medium Close-Up', 'Close-Up', 'Big Close-Up', 'Extreme Close-Up', 'Insert', 'Macro',
        ]);
        expect(ALL_FRAMINGS).toEqual(['EWS', 'MST', 'WS', 'FS', 'MWS', 'MS', 'MCU', 'CU', 'BCU', 'ECU', 'INS', 'MAC']);
        expect(new Set(ALL_FRAMINGS).size).toBe(12);
        expect(new Set(LINE_SIZES.map((s) => s.color)).size).toBe(12);
        // ShotTextSection's lens per size now lives here (Master 18 · Wide 24 · Full 35 · Medium 50 · MCU 65 · CU 85 · BCU 100 · ECU 135)
        expect(['MST', 'WS', 'FS', 'MS', 'MCU', 'CU', 'BCU', 'ECU'].map((f) => framingLensMm(f as Framing))).toEqual([18, 24, 35, 50, 65, 85, 100, 135]);
        for (const s of LINE_SIZES) expect(s.color).toMatch(/^#[0-9a-f]{6}$/);
    });
    it('keeps the 5 C14 colours exactly', () => {
        expect(['WS', 'MS', 'MCU', 'CU', 'ECU'].map((f) => framingColor(f as Framing))).toEqual(['#4a9eff', '#a3e635', '#facc15', '#f472b6', '#f97316']);
    });
    it('neighbouring sizes get near colours (no jump across the wheel between neighbours)', () => {
        const hue = (hex: string) => {
            const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
            const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
            const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
            return ((h * 60) + 360) % 360;
        };
        for (let i = 1; i < LINE_SIZES.length; i++) {
            const a = hue(LINE_SIZES[i - 1].color), b = hue(LINE_SIZES[i].color);
            const gap = Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
            expect(gap, `${LINE_SIZES[i - 1].label} → ${LINE_SIZES[i].label}`).toBeLessThan(80);
        }
    });
    it('Simple groups: Wide / Medium / Close / Extreme Close', () => {
        const g = Object.fromEntries(ALL_FRAMINGS.map((f) => [f, simpleSizeOf(f)]));
        expect(g).toEqual({
            EWS: 'wide', MST: 'wide', WS: 'wide', FS: 'wide',
            MWS: 'medium', MS: 'medium', MCU: 'medium',
            CU: 'close', BCU: 'close',
            ECU: 'extreme-close', INS: 'extreme-close', MAC: 'extreme-close',
        });
        expect(sizeMenu('simple').map((s) => s.label)).toEqual(['Wide', 'Medium', 'Close', 'Extreme Close']);
        expect(sizeMenu('advanced')).toHaveLength(12);
        expect(sizeColor('FS')).toBe(framingColor('WS'));
        expect(sizeColor('BCU')).toBe(framingColor('CU'));
    });
    it('reads sizes the way people say them', () => {
        expect(parseLineSize('full shot')).toBe('full');
        expect(parseLineSize('a full shot')).toBe('full');
        expect(parseLineSize('FS')).toBe('full');
        expect(parseLineSize('Master')).toBe('master');
        expect(parseLineSize('Big CU')).toBe('big-close');
        expect(parseLineSize('big close-up')).toBe('big-close');
        expect(parseLineSize('extreme wide')).toBe('extreme-wide');
        expect(parseLineSize('Medium Wide')).toBe('medium-wide');
        expect(parseLineSize('insert shot')).toBe('insert');
        expect(parseLineSize('Macro')).toBe('macro');
        expect(parseLineSize('Medium Close-Up')).toBe('medium-close');
        expect(parseSimpleSize('Full')).toBeNull();
        expect(parseSimpleSize('Extreme Close')).toBe('extreme-close');
    });
    it('prompt words: every size maps to a compiler size; the 5 new-to-the-compiler sizes carry their own words (C18: proven)', () => {
        const own = LINE_SIZES.filter((s) => promptSizeOf(s.framing).words).map((s) => s.framing);
        expect(own).toEqual(['MST', 'FS', 'BCU', 'INS', 'MAC']);
        expect(promptSizeOf('FS').size).toBe('wide');
        expect(promptSizeOf('FS').words).toContain('full-length shot');
        expect(promptSizeOf('MST').words).toContain('master shot: wide establishing view');
        expect(promptSizeOf('BCU').words).toContain('big close-up: the face fills the whole frame');
        expect(promptSizeOf('INS').words).toBe('insert shot of the object only: <object>');
        expect(promptSizeOf('MAC').words).toContain('macro shot of <object>');
        expect(promptSizeOf('MCU')).toEqual({ size: 'medium-close', untested: false, weak: false, needsObject: false, objectOnly: false });
        expect(promptSizeOf('EWS').size).toBe('extreme-wide');
        expect(promptSizeOf('MWS').size).toBe('medium-wide');
    });
    it('the prompt compiler uses the size words when given, its own words otherwise', () => {
        const base = { id: 'x', shotNumber: 1, action: 'Maya waits', subjectDescription: '', setting: '' } as never;
        const withWords = buildCompileContext(base, 0, 'openai' as never, { framingOverride: 'wide', framingWords: 'full shot, head to toe' });
        expect(withWords.camera.shotSize).toBe('wide');
        expect(withWords.camera.sizeWords).toBe('full shot, head to toe');
        const plain = buildCompileContext(base, 0, 'openai' as never, { framingOverride: 'medium-close' });
        expect(plain.camera.shotSize).toBe('medium-close');
        expect(plain.camera.sizeWords).toBeUndefined();
    });
});

describe('schema: old projects load unchanged; every size round-trips', () => {
    const roundTrip = async (p: Project): Promise<Project> => {
        useProjectStore.setState({ project: p });
        useProjectStore.getState().saveNow();
        await new Promise((r) => setTimeout(r, 0));
        expect(saved.has(p.id)).toBe(true);
        useProjectStore.setState({ project: null });
        expect(await useProjectStore.getState().loadProjectByIdAsync(p.id)).toBe(true);
        return useProjectStore.getState().project!;
    };
    it('an old 5-code project loads with the same codes, labels-by-group and colours', async () => {
        const p = fixture();
        const old: Framing[] = ['WS', 'MS', 'MCU', 'CU', 'ECU'];
        p.shotRows = old.map((f, i) => createShotRow('scene-1', i, `shot ${f}`, { id: `old-${f}`, shotFraming: f }));
        const back = await roundTrip(p);
        expect(back.shotRows.map((r) => r.shotFraming)).toEqual(old);
        expect(back.shotRows.map((r) => sizeColor(r.shotFraming!))).toEqual(['#4a9eff', '#a3e635', '#a3e635', '#f472b6', '#f97316']);
        expect(back.shotRows.map((r) => framingColor(r.shotFraming!))).toEqual(['#4a9eff', '#a3e635', '#facc15', '#f472b6', '#f97316']);
    });
    it('every one of the 12 sizes saves and loads back as itself', async () => {
        const p = fixture();
        p.shotRows = ALL_FRAMINGS.map((f, i) => createShotRow('scene-1', i, `shot ${f}`, { id: `s-${f}`, shotFraming: f }));
        const back = await roundTrip(p);
        expect(back.shotRows.map((r) => r.shotFraming)).toEqual([...ALL_FRAMINGS]);
        expect(back.shotRows.map((r) => framingLabel(r.shotFraming!))).toEqual(LINE_SIZES.map((s) => s.label));
    });
});

describe('pickers read the ONE table', () => {
    it('no picker keeps its own 5-size list any more; ShotTextSection is gone', () => {
        const panel = readFileSync('src/components/ShotListPanel.tsx', 'utf8');
        expect(panel).not.toMatch(/\['WS', 'MS', 'MCU', 'CU', 'ECU'\]/);
        expect(panel).not.toMatch(/showTypePicker && \(\s*<div className="shot-tl-type-picker"/);
        expect(panel).toContain('<CameraCard');
        const editor = readFileSync('src/components/ScreenplayEditor.tsx', 'utf8');
        expect(editor).not.toMatch(/\['WS', 'MS', 'MCU', 'CU', 'ECU'\]/);
        expect(editor).toContain('sizeMenu(');
        expect(existsSync('src/components/vpb/ShotTextSection.tsx')).toBe(false);
    });
    it('the AD size options are the 12 labels (+ the Simple words Close / Extreme Close), and the AD takes any of them', async () => {
        const OPTIONS = [...LINE_SIZES.map((s) => s.label), 'Close', 'Extreme Close'];
        expect(setCoverageLineSize.params.find((x) => x.id === 'size')!.options).toEqual(OPTIONS);
        expect(addCoverageLine.params.find((x) => x.id === 'size')!.options).toEqual(OPTIONS);
        expect(setShotCamera.params.find((x) => x.id === 'size')!.options).toEqual(OPTIONS);
        expect(toFraming('full shot')).toBe('FS');
        expect(toFraming('extreme wide')).toBe('EWS');
        expect(toFraming('close up')).toBe('CU');
        expect(toFraming('establishing')).toBe('WS');
    });
});

describe('the camera card (one component, Write + Coverage shot lists)', () => {
    it('Simple = Lens + Size + Move (t_d80c22d5: Lens first, In frame from who is picked); Advanced adds In frame, Angle, Aperture', () => {
        expect(cameraRows('simple').map((r) => r.label)).toEqual(['Lens', 'Size', 'Move']);
        expect(cameraRows('advanced').map((r) => r.label)).toEqual(['Lens', 'Size', 'In frame', 'Angle', 'Move', 'Aperture']);
        expect(cameraRows('simple')[1].choices.map((c) => c.label)).toEqual(['Wide', 'Medium', 'Close', 'Extreme Close']);
        expect(cameraRows('advanced')[1].choices.map((c) => c.label)).toEqual(LINE_SIZES.map((s) => s.label));
        const adv = Object.fromEntries(cameraRows('advanced').map((r) => [r.id, r.choices.map((c) => c.label)]));
        expect(adv.inFrame).toEqual(['Single', 'Two-shot', 'Over the shoulder', 'Group']);
        expect(adv.angle).toEqual(['Eye level', 'High', 'Low', 'Dutch', 'Overhead', "Worm's-eye"]);
        expect(adv.move).toEqual(['Static', 'Pan', 'Tilt', 'Push in', 'Pull out', 'Dolly left', 'Dolly right', 'Track (follow subject)', 'Crane up', 'Crane down', 'Arc (orbit)', 'Handheld', 'Zoom']);
        expect(adv.lens).toEqual(['18mm ultra-wide', '24mm wide', '28mm wide', '35mm wide-normal', '50mm normal', '85mm portrait', '135mm telephoto', '200mm long telephoto']);
        expect(adv.aperture).toEqual(['f/1.2', 'f/1.4', 'f/2', 'f/2.8', 'f/4', 'f/5.6', 'f/8', 'f/11', 'f/16']);
    });
    it('chosen values come from the shot as saved; Simple shows the shot\'s exact size too (C16c: one source)', () => {
        const s = { ...shot(), shotFraming: 'MCU' as Framing };
        expect(chosenValue(s, 'size', 'advanced')).toBe('MCU');
        expect(chosenValue(s, 'size', 'simple')).toBe('MCU');
        expect(chosenValue(s, 'lens', 'advanced')).toBe('50mm');
        expect(chosenValue({ ...s, focalLength: undefined }, 'lens', 'advanced')).toBeNull();
    });
    it('"Reads as:" in plain words', () => {
        expect(readsAs(shot())).toBe('Medium single, eye level, push in, 50mm at f/2');
        expect(readsAs({ ...shot(), shotFraming: 'FS', shotComposition: 'over-shoulder', focalLength: undefined, aperture: undefined, movement: 'static' }))
            .toBe('Full over the shoulder, eye level, static');
    });
    it('C16: every setting is one short word with a small pull-down (owner rejected every value at once); every row always shows (t_0f8c7b74)', () => {
        const html = renderToStaticMarkup(<CameraCard shot={shot()} onClose={() => {}} />);
        // t_bf38c5aa: no Size menu — the size comes from lens + distance (a read-only "Size:" line)
        expect(html).not.toContain('aria-label="Size"');
        expect(html).toContain('Size: Medium');
        expect(stShownIn(html, 'push-in', 'Push in')).toBe(true);   // THE shared drop-down shows the chosen word
        expect(stShownIn(html, 'f/2', 'f/2')).toBe(true);
        expect(html).toContain('Reads as: <b>Medium single, eye level, push in, 50mm at f/2</b>');
        expect(html).not.toContain('camera-card-value');
        expect(html).not.toMatch(/<input|<details/);
        for (const row of ['lens', 'inFrame', 'angle', 'move', 'aperture']) expect(html).toContain(`data-camera-row="${row}"`);
        expect(html).not.toContain('Big Close-Up'); // t_bf38c5aa: no size list on the card
    });
    it('one click = one saved change = one Ctrl+Z step (redo puts it back)', () => {
        setShotCameraAction('shot-b', { size: 'FS' });
        expect(shot().shotFraming).toBe('FS');
        setShotCameraAction('shot-b', { lens: '85' });
        expect(shot().focalLength).toBe('85mm');
        expect(undoCoverage().ok).toBe(true);
        expect(shot().focalLength).toBe('50mm');
        expect(shot().shotFraming).toBe('FS');
        expect(undoCoverage().ok).toBe(true);
        expect(shot().shotFraming).toBe('MS');
        expect(redoCoverage().ok).toBe(true);
        expect(shot().shotFraming).toBe('FS');
    });
    it('refuses unknown values loudly and changes nothing', () => {
        expect(() => setShotCameraAction('shot-b', { lens: '1000' })).toThrow(/lens/);
        expect(() => setShotCameraAction('shot-b', {})).toThrow(/Pick a setting/);
        expect(() => setShotCameraAction('nope', { size: 'Wide' })).toThrow(/not in this project/);
        expect(shot().focalLength).toBe('50mm');
        expect(parseCameraValue('move', 'push in')).toBe('push-in');
        expect(parseCameraValue('aperture', '2.8')).toBe('f/2.8');
    });
    it('STEP 1: a size change on a lined shot is read by its line (one value: the shot row\'s)', () => {
        openSceneCoverage('scene-1');
        const line = readSceneCoverage('scene-1')!.lines.find((l) => l.shotId === 'shot-b')!;
        setShotCameraAction('shot-b', { size: 'Big Close-Up' });
        const cov = readSceneCoverage('scene-1')!;
        expect(cov.lines.find((l) => l.id === line.id)!.size).toBe('BCU');
        expect(shot().shotFraming).toBe('BCU');
        // nothing copied into the save
        expect(useProjectStore.getState().project!.coverage!['scene-1'].lines.every((l) => l.size === undefined)).toBe(true);
    });
    it('the AD door calls the same function: "make 1B a full shot" (a drawn line IS a shot, named by the shot list)', async () => {
        openSceneCoverage('scene-1');
        const { line, setupLabel } = drawLine({ sceneId: 'scene-1', fromLineId: 'a1', toLineId: 'a1', size: 'medium' });
        expect(setupLabel).toBe('1B');                    // the next shot-list name: shot-b is 1A
        const id = line.shotId!;
        expect(findShot(setupLabel).id).toBe(id);
        const r = await setShotCamera.run({ shot: setupLabel, size: 'full shot' });
        expect(r.ok, r.message).toBe(true);
        expect(shot(id).shotFraming).toBe('FS');
        expect(r.message).toContain('Full');
        const r2 = await setCoverageLineSize.run({ scene: '1', line: setupLabel, size: 'Master' });
        expect(r2.ok, r2.message).toBe(true);
        expect(shot(id).shotFraming).toBe('MST');
        expect((await setShotCamera.run({ shot: setupLabel, angle: 'sideways' })).ok).toBe(false);
    });
    it('the Write and Coverage shot lists share the card; it always shows every row (no Simple/Advanced, t_0f8c7b74)', () => {
        const html = renderToStaticMarkup(<CameraCard shot={shot()} onClose={() => {}} />);
        expect(html).toContain('data-camera-row="aperture"');
        const panel = readFileSync('src/components/ShotListPanel.tsx', 'utf8');
        expect(panel).not.toMatch(/useCoverageMode\(/);
        expect(panel).toContain('data-camera-card-trigger');
    });
});
