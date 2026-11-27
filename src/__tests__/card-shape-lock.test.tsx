// @vitest-environment jsdom
/* LOCK — CARD SHAPE = PICTURE SHAPE (owner 2026-11-13: "if an image is 16:9 the card is 16:9; 9:16 → 9:16;
   4:3 → 4:3 — be honest, the user sees what they have"). See LOCKS.md.
     1. A card's media frame wears the REAL shape of the media it shows (measured off the loaded <img>/<video>),
        ±1%, for 16:9, 9:16, 4:3 and 2.39:1 — never the project's shape; a new take follows its own shape at once.
     2. Nothing made yet → the shape the card ASKS for (an empty shot asking 9:16 shows a 9:16 frame).
     3. object-fit is never `cover` on a card's main media (shot, tool, picture, light card); a tall frame narrows.
     4. The light card shows the poster at its real shape (contain), the same shape as the full card's frame. */
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { useMediaAspect, askedAspect, aspectNumber } from '@/components/vpb/card-media-shape';

const ROOT = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

function Frame({ url, asked, video }: { url?: string; asked: string; video?: boolean }) {
    const shape = useMediaAspect(url, asked);
    return (
        <div data-frame="" style={{ '--card-ar': shape.aspect } as React.CSSProperties}>
            {url && (video ? <video src={url} onLoadedMetadata={shape.onMedia} /> : <img src={url} alt="" onLoad={shape.onMedia} />)}
        </div>
    );
}
let host: HTMLDivElement | null = null; let root: Root | null = null;
const render = (el: React.ReactElement) => { if (!root) { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); } act(() => root!.render(el)); };
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); host = null; });
const frameAr = () => aspectNumber(document.querySelector<HTMLElement>('[data-frame]')!.style.getPropertyValue('--card-ar'));
function load(w: number, h: number) {
    const img = document.querySelector('img'); const vid = document.querySelector('video');
    if (img) { Object.defineProperty(img, 'naturalWidth', { value: w, configurable: true }); Object.defineProperty(img, 'naturalHeight', { value: h, configurable: true }); act(() => { img.dispatchEvent(new Event('load')); }); }
    if (vid) { Object.defineProperty(vid, 'videoWidth', { value: w, configurable: true }); Object.defineProperty(vid, 'videoHeight', { value: h, configurable: true }); act(() => { vid.dispatchEvent(new Event('loadedmetadata')); }); }
}
const near = (a: number, b: number) => expect(Math.abs(a / b - 1)).toBeLessThan(0.01);

describe('1. frame aspect = media aspect (±1%), never the project shape', () => {
    const SHAPES: Array<[string, number, number]> = [['16:9', 1920, 1080], ['9:16', 1080, 1920], ['4:3', 1024, 768], ['2.39:1', 2390, 1000]];
    for (const [name, w, h] of SHAPES) {
        it(`a ${name} picture in a 2.39 project → ${name} frame`, () => {
            render(<Frame url={`blob:pic-${name}`} asked={askedAspect('2.39:1')} />);
            load(w, h);
            near(frameAr(), w / h);
        });
        it(`a ${name} video → ${name} frame`, () => {
            render(<Frame url={`blob:vid-${name}`} asked={askedAspect('16:9')} video />);
            load(w, h);
            near(frameAr(), w / h);
        });
    }
    it('a take switch / retake follows the NEW media shape at once', () => {
        render(<Frame url="blob:take1" asked={askedAspect('16:9')} />);
        load(320, 180); near(frameAr(), 16 / 9);
        render(<Frame url="blob:take2" asked={askedAspect('16:9')} />);
        load(1080, 1920); near(frameAr(), 9 / 16);
        render(<Frame url="blob:take1" asked={askedAspect('16:9')} />);   // switched back: known at once, no reload needed
        near(frameAr(), 16 / 9);
    });
});

describe('2. nothing made yet → the shape the card asks for', () => {
    it('an empty shot asking 9:16 shows a 9:16 frame', () => {
        render(<Frame asked={askedAspect('9:16')} />);
        near(frameAr(), 9 / 16);
    });
    it('the shot card asks with ITS Aspect setting (seg.aspect), the film shape only as fallback', () => {
        const seg = read('components/vpb/SegmentCard.tsx');
        // light-size round 2: the asked shape comes through the ONE frame rule (segmentFrame) the light card uses too.
        expect(seg).toMatch(/segmentFrame\(d, seg\?\.aspect, plan\?\.filmAspect\)/);
        expect(seg).toMatch(/asked: askedAspect\(segAspect \|\| filmAspect \|\| '16:9'\)/);
        expect(seg).toMatch(/'--card-ar': aspectForCss/);
        expect(seg).toMatch(/const aspectForCss = shape\.aspect/);
    });
    it('the real cards measure their media (shot video + still, tool preview, picture card)', () => {
        // ONE CARD (2026-11-13): every card's media sits in the ONE frame (card/CardMedia.tsx), which measures it.
        const media = read('components/vpb/card/CardMedia.tsx');
        expect(media).toMatch(/useMediaAspect\(shapeKey \?\? src \?\? poster, asked[,)]/);
        expect(media).toMatch(/onLoadedMetadata=\{onMedia\}/);
        expect(media).toMatch(/onLoad=\{onMedia\}/);
        const seg = read('components/vpb/SegmentCard.tsx');
        expect(seg).toMatch(/<CardMedia className="segment-front__media"[\s\S]*?shape=\{shape\}/);
        const shell = read('components/vpb/ToolCardShell.tsx');
        const preview = shell.slice(shell.indexOf('function Preview'), shell.indexOf('export function ToolCardShell'));
        expect(preview).toMatch(/<CardMedia/);
        expect(preview).toMatch(/shapeKey=\{mediaKey\}/);
        const imp = read('components/vpb/MuybridgeImportNode.tsx');
        expect(imp).toMatch(/useMediaAspect\(imageUrl, filmAspect[,)]/);
        expect(imp).toMatch(/<CardMedia[\s\S]*?shape=\{shape\}/);
        expect(read('components/vpb/MuybridgeCard.tsx')).toMatch(/<CardMedia\s+className="mv2-poster"[\s\S]*?asked=\{askedAspect\(cssAspect\)\}/);
    });
});

/** The CSS body of every rule whose selector list names `sel`. */
function rules(css: string, sel: string): string[] {
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => m[1].split(',').some(s => s.trim().endsWith(sel) || s.includes(`${sel} `))).map(m => m[2]);
}
describe('3. never cropped: no object-fit: cover on a card main media; tall frames narrow', () => {
    const files = ['components/vpb/segment-card.css', 'components/vpb/muybridge-nodes.css', 'components/vpb/canvas-speed.css'].map(read).join('\n');
    for (const sel of ['.segment-front__media', '.segment-front__player', '.tool-card__media', '.muybridge-import-card__media', '.canvas-lite__poster']) {
        it(`${sel}: never cover`, () => {
            const bodies = rules(files, sel);
            expect(bodies.length).toBeGreaterThan(0);
            for (const b of bodies) expect(b).not.toMatch(/object-fit:\s*cover/);
        });
    }
    it('the frames carry the media ratio and narrow under a height cap (never a fixed project shape)', () => {
        for (const [sel, v] of [['.segment-front__media', '--card-ar'], ['.tool-card__media', '--card-ar'], ['.muybridge-import-card__body', '--muybridge-aspect']]) {
            const body = rules(files, sel).join(';');
            expect(body).toMatch(new RegExp(`aspect-ratio:\\s*var\\(${v}`));
            expect(body).toMatch(new RegExp(`width:\\s*min\\([^;]*var\\(${v}`));
        }
    });
});

describe('4. the light card frame = the full card frame shape', () => {
    it('the poster shows at its real shape (contain) inside the box sized by the last FULL card', () => {
        const css = read('components/vpb/canvas-speed.css');
        expect(rules(css, '.canvas-lite__poster').join(';')).toMatch(/object-fit:\s*contain/);
        expect(read('components/vpb/canvas-speed.tsx')).toMatch(/lightSizeOf\(id, type\)/);
    });
});
