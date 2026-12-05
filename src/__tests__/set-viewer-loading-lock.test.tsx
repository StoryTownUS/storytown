/* set-viewer-loading lock (owner + Axon live check 2026-11-29) — LOCKS.md row "Set viewer loading".
   1 the Muybridge horse: ONE component (ui/HorseLoading) — Muybridge's empty canvas and the set viewer both draw it;
     loading = horse + "Loading the room…" (+ real sizes only, never a %); failure = the plain reason + Try again, no horse.
   2 nothing floats in black: figures, tags, guide card and the bar's actions wait for `roomReady` (this mode's first frame
     drawn); the viewer's figure + drag effects are gated on it.
   3 camera markers step aside: a marker in front of a person (screen boxes overlap) fades to 15%, back when it doesn't.
   4 Tab shows faces: the Bible person's picked picture (MediaKey) on the chip + colour key, never in the render. */
import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import * as THREE from 'three';
import { HorseLoading } from '@/components/ui/HorseLoading';
import { ROOM_LOADING_WORDS, faceKeyOfPerson, roomFailedWords, roomReady } from '@/components/bible/set-viewer-ui';
import { CAMERA_OPACITY, CAMERA_STEP_ASIDE_OPACITY, buildBlockingFigures, hideNearCameras } from '@/lib/set3d/blocking-figures';
import { verticalFov } from '@/lib/coverage/geometry';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
function walk(dir: string, out: string[] = []): string[] {
    for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p, out); else if (/\.(tsx?|css)$/.test(f) && !p.includes('__tests__')) out.push(p);
    }
    return out;
}

describe('1 · the Muybridge horse loading screen', () => {
    it('loading = the orange horse + the words (+ real sizes), no fake %', () => {
        const html = renderToStaticMarkup(<HorseLoading line={ROOM_LOADING_WORDS} sub="7.4 MB room file read — drawing it" />);
        // owner 2026-11-30: the orange film-strip horse with numbers (the page-switch loader's), not the grey gif
        expect(html).toContain('st-page-loader-strip');
        expect(html).not.toContain('muybridge-horse.gif');
        // (the grey gif's sepia tint is gone with it)
        expect(html).toContain('Loading the room…');
        expect(html).toContain('7.4 MB');
        expect(html).not.toMatch(/\d+\s*%/);
    });
    it('failure = the plain reason + Try again, never an endless horse', () => {
        const words = roomFailedWords('The walk-in (splat) file of Rosie\'s is not in the Bin.');
        expect(words).toBe("The room's 3D file didn't load — The walk-in (splat) file of Rosie's is not in the Bin.");
        const html = renderToStaticMarkup(<HorseLoading line={ROOM_LOADING_WORDS} error={words} onRetry={() => {}} />);
        expect(html).toContain('role="alert"');
        expect(html).toContain("didn&#x27;t load");
        expect(html).toContain('Try again');
        expect(html).not.toContain('muybridge-horse.gif');
    });
    it('ONE horse (owner 2026-11-30): the orange film strip; Muybridge + the set viewer use it, the grey gif is retired', () => {
        const hits = walk(join(process.cwd(), 'src')).filter((p) => !p.includes('__tests__') && readFileSync(p, 'utf8').includes('/muybridge-horse.gif'));
        expect(hits).toEqual([]);
        expect(src('src/components/vpb/MuybridgePanel.tsx')).toContain('<OrangeHorse />');
        expect(src('src/components/bible/SetViewer.tsx')).toMatch(/!ready && <div className="set-viewer__wait"[^>]*><HorseLoading line=\{ROOM_LOADING_WORDS\}[^>]*error=\{failed\} onRetry=\{retry\}/);
    });
});

describe('2 · nothing floats in black', () => {
    const drawn = (...m: string[]) => new Set(m);
    it('ready only when loaded, not failed, and THIS mode\'s first frame is drawn', () => {
        expect(roomReady({ loading: true, failed: null, drawn: drawn('walk'), mode: 'walk' })).toBe(false);
        expect(roomReady({ loading: false, failed: null, drawn: drawn(), mode: 'walk' })).toBe(false);
        expect(roomReady({ loading: false, failed: null, drawn: drawn('360'), mode: 'walk' })).toBe(false); // pano drawn, splat not yet
        expect(roomReady({ loading: false, failed: 'x', drawn: drawn('walk'), mode: 'walk' })).toBe(false);
        expect(roomReady({ loading: false, failed: null, drawn: drawn('walk'), mode: 'walk' })).toBe(true);
    });
    it('the figures, the drag, the guide card and the actions wait for ready', () => {
        const s = src('src/components/bible/SetViewer.tsx');
        expect(s.match(/\[shotKey, ready(, rigs)?\]\);/g)?.length).toBe(2); // figures (+ tags, + the mannequin rigs: previs-1) and the drag
        expect(s).toContain('if (!sh || !ready || !live) return;');
        expect(s).toContain('{keysShown && ready && (');
        expect(s).toContain('disabled={!ready || saving');
        // the first frame is checked on the drawn canvas (the shared blank check), and a cap makes it loud
        expect(s).toMatch(/pictureIsBlank\(samplePixels\(renderer\.domElement\)\)/);
        expect(s).toContain('ROOM_DRAW_CAP_MS');
    });
});

describe('3 · camera markers step aside', () => {
    const aspect = 16 / 9;
    const view = () => {
        const v = new THREE.PerspectiveCamera(verticalFov(35, aspect), aspect, 0.05, 1000);
        v.position.set(0, 1.6, 0); v.lookAt(0, 1.6, -1); v.updateMatrixWorld(); v.updateProjectionMatrix();
        return v;
    };
    const scene = (camAt: { x: number; z: number }) => {
        const { group } = buildBlockingFigures(THREE, {
            people: [{ id: 'maya', name: 'Maya', heightM: 1.75, colour: '#e69f00', at: { x: 0, z: -4 }, yawDeg: 180 }],
            cameras: [{ lineId: 'l2', name: '1B', at: camAt, yawDeg: 0, hFovDeg: 60, heightM: 1.5 }], labels: false,
        });
        group.updateMatrixWorld(true);
        return group;
    };
    const bodyOpacity = (g: THREE.Group) => {
        const m = g.getObjectByName('camera-marker')!;
        return ((m.children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh).material as THREE.Material).opacity;
    };
    it('in front of the person (overlapping their screen box) = 15%; aside = normal again', () => {
        const g = scene({ x: 0, z: -2 });
        const v = view();
        hideNearCameras(THREE, g, v);
        expect(g.getObjectByName('camera-marker')!.visible).toBe(true);
        expect(bodyOpacity(g)).toBe(CAMERA_STEP_ASIDE_OPACITY);
        // the same marker moved out of the person's box → back to its own see-through look
        g.getObjectByName('camera-marker')!.parent!.position.x = 1.5;
        g.updateMatrixWorld(true);
        hideNearCameras(THREE, g, v);
        expect(bodyOpacity(g)).toBe(CAMERA_OPACITY);
    });
    it('a camera BEHIND the person does not fade', () => {
        const g = scene({ x: 0, z: -7 });
        hideNearCameras(THREE, g, view());
        expect(bodyOpacity(g)).toBe(CAMERA_OPACITY);
    });
});

describe('4 · Tab shows faces', () => {
    it('the face = the Bible person\'s picked picture (MediaKey); no picture = just the name', () => {
        const ents = [{ id: 'maya', name: 'Maya', media: { imageRef: 'bible:p1:maya:main' } }, { id: 'rosie', name: 'Rosie', media: {} }];
        expect(faceKeyOfPerson(ents as never, 'maya')).toBe('bible:p1:maya:main');
        expect(faceKeyOfPerson(ents as never, 'rosie')).toBeUndefined();
        expect(faceKeyOfPerson(ents as never, 'gone')).toBeUndefined();
    });
    it('faces are HTML chips over the viewer (thumb by MediaKey) — never in the 3D render, so never in Take picture', () => {
        const s = src('src/components/bible/SetViewer.tsx');
        expect(s).toContain('resolveThumbUrl(face)');
        expect(s).toContain('<LegendFace mediaKey={p.face} />');
        expect(s).not.toMatch(/createObjectURL|putMediaToBin\(.*face/);
        expect(src('src/lib/set3d/blocking-figures.ts')).not.toMatch(/imageRef|TextureLoader|faceKey|resolveThumbUrl/);
    });
});
