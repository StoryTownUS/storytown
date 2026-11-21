/* t_d80c22d5 — the camera card, lens first (owner 2026-10-29: "18 wide angle, 24 wide, 35 wide normal, 50 normal…
   the field of view needs to change depending on the lens").
   - lens list = film names in mm order; '18mm' / '28mm' exist; old '14mm' / 'none' saves still load
   - a lens pick writes the SHOT LIST's focalLength (setShotCamera = the card AND the AD)
   - the cone = the real full-frame horizontal angle (18 ≈ 90°, 35 ≈ 54°, 50 ≈ 40°, 85 ≈ 24°)
   - card Simple rows = exactly Lens · Size · Move (+ t_4dcfdfab: a read-only "Sees:" line under Size, no picker)
   - Model gets says the lens the film way ("35mm wide-normal lens"); Single / Two-shot / Group from how many are picked */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null,
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import { FOCAL_LENGTH_MAP } from '@/lib/camera-vocabulary';
import {
    cameraRows, chosenValue, rowChoices, parseCameraValue, lensWords, horizontalFov, lensMm, wedgePoints,
    LENS_CHOICES, lensName, lensAngleLabel, compositionOfCount,
} from '@/lib/coverage';
import { bibleWarningLine, NO_LOCATION_WORDS } from '@/lib/coverage/background-crop';
import { setShotCamera } from '@/components/coverage/camera-actions';
import { subjectChoicesOf } from '@/components/coverage/coverage-actions';
import CameraCard from '@/components/coverage/CameraCard';
import { __resetCoverageUndo } from '@/lib/undo/coverage-undo';

function fixture(): Project {
    const p = createProject('Lens');
    const s1 = createScene('INT. HALL - NIGHT', 0); s1.id = 'scene-1';
    p.scenes = [s1];
    p.shotRows = [createShotRow('scene-1', 0, 'The hall', { id: 'shot-a', shotFraming: 'MS', focalLength: 'none' })];
    return p;
}

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    __resetCoverageUndo();
});

describe('lens list', () => {
    it('film names, mm order, Lens is the FIRST row in Simple', () => {
        const lens = cameraRows('simple')[0];
        expect(lens.id).toBe('lens');
        expect(lens.choices.map((c) => c.label)).toEqual([
            '18mm ultra-wide', '24mm wide', '28mm wide', '35mm wide-normal', '50mm normal', '85mm portrait', '135mm telephoto', '200mm long telephoto',
        ]);
        expect(LENS_CHOICES.map((c) => c.value)).toEqual(['18mm', '24mm', '28mm', '35mm', '50mm', '85mm', '135mm', '200mm']);
    });
    it("'18mm' + '28mm' are in FOCAL_LENGTH_MAP with perspective words", () => {
        expect(FOCAL_LENGTH_MAP['18mm'].mm).toBe(18);
        expect(FOCAL_LENGTH_MAP['28mm'].mm).toBe(28);
        expect(FOCAL_LENGTH_MAP['18mm'].perspective).toBeTruthy();
        expect(FOCAL_LENGTH_MAP['28mm'].perspective).toBeTruthy();
    });
    it("old saves: 'none' = 50mm normal (default); '14mm' still loads, shows and parses", () => {
        expect(chosenValue({ focalLength: 'none' } as never, 'lens', 'simple')).toBeNull();
        expect(lensName('none')).toBe('50mm normal (default)');
        expect(chosenValue({ focalLength: '14mm' } as never, 'lens', 'simple')).toBe('14mm');
        expect(rowChoices(cameraRows('simple')[0], { focalLength: '14mm' } as never).map((c) => c.label)).toContain('14mm ultra-wide');
        expect(parseCameraValue('lens', '14mm')).toBe('14mm');
        expect(parseCameraValue('lens', '35mm wide-normal')).toBe('35mm');
        expect(parseCameraValue('lens', '28')).toBe('28mm');
        const html = renderToStaticMarkup(<CameraCard shot={useProjectStore.getState().project!.shotRows[0]} onClose={() => {}} onPick={() => {}} />);
        expect(html).toContain('50mm normal (default)');
    });
});

describe('a lens pick writes the shot list', () => {
    it('setShotCamera lens → shot row focalLength (the card AND the AD door)', () => {
        setShotCamera('shot-a', { lens: '35mm' });
        expect(useProjectStore.getState().project!.shotRows[0].focalLength).toBe('35mm');
        setShotCamera('shot-a', { lens: '18mm ultra-wide' });
        expect(useProjectStore.getState().project!.shotRows[0].focalLength).toBe('18mm');
    });
});

describe('the cone follows the lens', () => {
    it('real full-frame horizontal angle per lens', () => {
        const deg = (id: string) => Math.round(horizontalFov(lensMm(id as never)));
        expect(deg('18mm')).toBe(90);
        expect(deg('35mm')).toBe(54);
        expect(deg('50mm')).toBe(40);
        expect(deg('85mm')).toBe(24);
        expect(deg('none')).toBe(40);
    });
    it('18mm cone is wider than 85mm (same camera, same spot)', () => {
        const spread = (lens: string) => {
            const [, l, r] = wedgePoints({ x: 0, y: 0, aim: { x: 0, y: -5 }, lens: lens as never }, 5);
            return Math.hypot(l.x - r.x, l.y - r.y);
        };
        expect(spread('18mm')).toBeGreaterThan(spread('35mm'));
        expect(spread('35mm')).toBeGreaterThan(spread('85mm'));
    });
    it('label next to the camera: "35mm · 54°"', () => {
        expect(lensAngleLabel('35mm')).toBe('35mm · 54°');
        expect(lensAngleLabel('18mm')).toBe('18mm · 90°');
        expect(lensAngleLabel(undefined)).toBe('50mm · 40°');
    });
});

describe('Model gets: the lens the film way', () => {
    it('lensWords', () => {
        expect(lensWords(35)).toBe('35mm wide-normal lens');
        expect(lensWords(18)).toBe('18mm ultra-wide lens');
        expect(lensWords(50)).toBe('50mm normal lens');
        expect(lensWords(85)).toBe('85mm portrait lens');
        expect(lensWords(200)).toBe('200mm long telephoto lens');
    });
});

describe('the short card', () => {
    // t_4dcfdfab: no picker in the camera — a read-only "Sees:" line under Size (the dots in the cone decide)
    const card = (sees: string[] = ['Elena']) => renderToStaticMarkup(
        <CameraCard shot={useProjectStore.getState().project!.shotRows[0]} onClose={() => {}} onPick={() => {}} sees={sees} />,
    );
    const rowIds = (html: string) => [...html.matchAll(/data-camera-row="([^"]+)"/g)].map((m) => m[1]);
    it('t_0f8c7b74 (no Simple/Advanced): every row always — Lens first, "Sees:" read-only under Size (no who-picker)', () => {
        const h = card();
        expect(rowIds(h)).toEqual(['lens', 'inFrame', 'angle', 'move', 'aperture']); // t_bf38c5aa: no Size menu
        expect(h.indexOf('Size: ')).toBeLessThan(h.indexOf('Sees: '));
        expect(h).toContain('Sees: Elena');
        expect(h).not.toContain('Who&#x27;s in it');
    });
    it('"Sees:" = the names in the cone, or nobody', () => {
        expect(card(['Elena', 'Orchestra'])).toContain('Sees: Elena, Orchestra');
        expect(card([])).toContain('Sees: nobody — turn the camera or move someone in');
    });
    it('people placed in Blocking count as in this scene', () => {
        const p = fixture();
        p.bibleEntities = [
            { id: 'c-elena', type: 'character', name: 'Elena' } as never,
            { id: 'c-zed', type: 'character', name: 'Zed' } as never,
        ];
        p.coverage = { 'scene-1': { actorPositions: { 'c-zed': { id: 'c-zed', name: 'Zed', x: 1, y: 1, facingDeg: 0 } } } } as never;
        const c = subjectChoicesOf(p, 'scene-1');
        expect(c.find((x) => x.id === 'c-zed')!.inScene).toBe(true);
        expect(c[0].id).toBe('c-zed');
    });
});

describe('one-line Bible warning on the card', () => {
    it('bibleWarningLine', () => {
        // t_673ac818: no side pictures — the one line is about the 3D set
        expect(bibleWarningLine({ missing: ['Build the 3D set for Rosie\'s Bar first.'] })).toBe('No 3D set yet');
        expect(bibleWarningLine({ missing: [] })).toBeNull();
        expect(bibleWarningLine({ missing: [NO_LOCATION_WORDS] })).toBe('No Story Bible location yet');
    });
});

describe('Single / Two-shot / Group from how many', () => {
    it('compositionOfCount', () => {
        expect(compositionOfCount(0, undefined)).toBe('single');
        expect(compositionOfCount(1, 'group')).toBe('single');
        expect(compositionOfCount(2, 'single')).toBe('two-shot');
        expect(compositionOfCount(2, 'over-shoulder')).toBe('over-shoulder');
        expect(compositionOfCount(4, 'two-shot')).toBe('group');
    });
});
