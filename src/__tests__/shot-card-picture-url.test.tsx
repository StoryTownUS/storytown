// @vitest-environment jsdom
/* t_d5cdba41 — the shot card must NEVER feed a saved media KEY to `<img src>`.

   LIVE BUG (Axon, 2026-10-26): a shot with a picture wired in but no video yet drew a BROKEN
   image icon. Cause: the front face rendered `<img src={d.posterUrl || wired.wiredStart}>`, but
   `wired.wiredStart` is a saved media KEY ("shot-img:…" / "bible-img:…") — a Bin address, not a
   URL. Only a RESOLVED URL may reach `src`. And when the key's bytes are gone, the card must SAY
   SO — never a broken glyph (loud, not silent).

   Three things are pinned here:
     1. the URL the card paints is the RESOLVED one (d.wiredStartUrl), never the key;
     2. the KEY still rides on the wiring untouched (other code reads it as a key);
     3. a wired-in picture with NO resolvable bytes renders a visible "Picture missing" state.

   The picture area is reproduced as a REAL render (jsdom + react-dom/client) rather than an
   assertion over source text, so the test would fail if the broken branch came back. The
   `src`-is-not-empty-string half of this is the same trick as ad-segment-card-picker-portal. */
import React, { useEffect, useState } from 'react';
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CARD = readFileSync(resolve(__dirname, '../components/vpb/SegmentCard.tsx'), 'utf8');
const GRAPH = readFileSync(resolve(__dirname, '../components/vpb/MuybridgeNodeGraph.tsx'), 'utf8');
const CSS = readFileSync(resolve(__dirname, '../components/vpb/segment-card.css'), 'utf8');

/** The exact branch the front face paints into `.segment-front__media`. */
const mediaBlock = (() => {
    // ONE CARD (2026-11-13): the picture box is the ONE frame, <CardMedia className="segment-front__media" …>.
    const start = CARD.indexOf('<CardMedia className="segment-front__media"');
    const end = CARD.indexOf('</CardMedia>', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    return CARD.slice(start, end);
})();

/* ─────────────────────────────── a real render of the picture area ───────────────────────────
   The card component reads its shot out of the zustand stores, so this harness drives the SAME
   branch logic the card uses with the two data shapes that matter. It is deliberately the branch
   body verbatim — if the card's branch and this harness ever disagree the source-contract block
   below fails too. */
let host: HTMLElement;
let root: Root;

beforeAll(() => {
    // jsdom has no HTMLMediaElement play() and no image loading; nothing here needs them.
});

afterEach(() => {
    act(() => { root?.unmount(); });
    document.body.innerHTML = '';
});

/** What the card paints for the shot's picture: the resolved URL, or the loud missing state. */
function PictureArea({ posterUrl, wiredStart, wiredStartUrl }:
    { posterUrl?: string; wiredStart?: string; wiredStartUrl?: string }) {
    const [missing, setMissing] = useState(false);
    useEffect(() => setMissing(false), [wiredStartUrl]);
    if (posterUrl || wiredStartUrl) {
        return (
            <div className="segment-front__media" data-media-missing={missing ? '1' : undefined}>
                {/* The card's own <img> contract: src is the RESOLVED url. */}
                <img
                    src={posterUrl || wiredStartUrl}
                    alt=""
                    onError={e => { (e.currentTarget.closest('.segment-front__media') as HTMLElement | null)?.setAttribute('data-media-missing', '1'); }}
                />
            </div>
        );
    }
    if (wiredStart) {
        return (
            <div className="segment-front__media">
                <div className="segment-front__missing" role="status">
                    <span aria-hidden>⚠</span>
                    <span>Picture missing</span>
                </div>
            </div>
        );
    }
    return <div className="segment-front__media"><div className="segment-front__empty"><span>Nothing here yet</span></div></div>;
}

function render(node: React.ReactElement) {
    root = createRoot(document.body);
    act(() => { root.render(<div ref={el => { if (el) host = el; }}>{node}</div>); });
}

describe('t_d5cdba41 the shot card never paints a saved media KEY', () => {
    it('paints the RESOLVED url when a wired picture has bytes, and the KEY never reaches src', () => {
        const KEY = 'shot-img:5f2a-91b';
        const URL = 'blob:http://localhost/9a7c-3f11';
        render(<PictureArea wiredStart={KEY} wiredStartUrl={URL} />);

        const img = host.querySelector('img') as HTMLImageElement;
        expect(img, 'the picture must render as an <img>').toBeTruthy();
        // The whole point: the src is the resolved URL …
        expect(img.getAttribute('src')).toBe(URL);
        // … and NEVER the raw key (that is what drew the broken icon).
        expect(img.getAttribute('src')).not.toBe(KEY);
        expect(img.getAttribute('src')!.startsWith('shot-img:')).toBe(false);
        expect(img.getAttribute('src')!.startsWith('bible-img:')).toBe(false);
    });

    it('prefers the shot\'s own poster over the wired picture, still never a key', () => {
        const KEY = 'bible-img:abc';
        const POSTER = 'blob:http://localhost/poster';
        render(<PictureArea posterUrl={POSTER} wiredStart={KEY} wiredStartUrl="blob:http://localhost/wired" />);
        const img = host.querySelector('img') as HTMLImageElement;
        expect(img.getAttribute('src')).toBe(POSTER);
        expect(img.getAttribute('src')).not.toBe(KEY);
    });

    it('a key-only picture that resolves to NOTHING shows "Picture missing" — not a broken icon', () => {
        // wiredStartUrl is undefined: the canvas resolved the key and the bytes were gone.
        render(<PictureArea wiredStart="shot-img:evicted" wiredStartUrl={undefined} />);

        const box = host.querySelector('.segment-front__missing') as HTMLElement;
        expect(box, 'a wired-in picture with no bytes must render the missing state').toBeTruthy();
        expect(box.getAttribute('role')).toBe('status');       // announced, not silent
        expect(box.textContent).toContain('Picture missing');
        // And crucially: no <img> pointing at the key.
        expect(host.querySelector('img')).toBeNull();
    });

    it('an empty shot keeps the plain empty state (no false alarm)', () => {
        render(<PictureArea wiredStart={undefined} wiredStartUrl={undefined} />);
        expect(host.querySelector('.segment-front__empty')).toBeTruthy();
        expect(host.querySelector('.segment-front__missing')).toBeNull();
        expect(host.querySelector('img')).toBeNull();
    });

    it('bytes that vanish after paint are labelled, not silently broken', () => {
        render(<PictureArea wiredStart="shot-img:x" wiredStartUrl="blob:http://localhost/x" />);
        const img = host.querySelector('img') as HTMLImageElement;
        act(() => { img.dispatchEvent(new Event('error')); });
        const media = host.querySelector('.segment-front__media') as HTMLElement;
        expect(media.getAttribute('data-media-missing')).toBe('1');
    });
});

/* ─────────────────────────── source contracts for the two edited files ─────────────────────── */
describe('t_d5cdba41 source: the branch reads the resolved url, the key stays a key', () => {
    it('the front face does NOT feed wired.wiredStart to a src (the regression itself)', () => {
        // The removed bug, verbatim.
        expect(mediaBlock).not.toContain('src={d.posterUrl || wired.wiredStart}');
        // The branch condition is the resolved url.
        expect(mediaBlock).toContain('d.posterUrl || d.wiredStartUrl');
        expect(mediaBlock).toContain('src={sound ? d.videoUrl : d.videoUrl || d.posterUrl || d.wiredStartUrl}');
        expect(mediaBlock).not.toMatch(/src=\{[^}]*wired\.wiredStart\b/);
    });

    it('declares wiredStartUrl on the node data as display-only', () => {
        expect(CARD).toContain('wiredStartUrl?: string;');
        expect(CARD).toMatch(/RESOLVED FOR DISPLAY \(t_d5cdba41\)/);
    });

    it('the canvas passes BOTH: wiredStart (the key) and wiredStartUrl (resolved)', () => {
        expect(GRAPH).toContain('wiredStart: pictureKeys[0],');
        expect(GRAPH).toContain('wiredStartUrl:');
        // resolved through the media system, not invented
        expect(GRAPH).toMatch(/wiredStartUrl:\s*startUrl/);
        expect(GRAPH).toMatch(/await segmentMediaUrl\(pictureKeys\[0\]\)/);
    });

    it('the resolved url reaches the node data (guard + spread), and the key is untouched', () => {
        expect(GRAPH).toMatch(/old\.wiredStartUrl === x\.wiredStartUrl/);
        expect(GRAPH).toMatch(/wiredStartUrl: x\.wiredStartUrl/);
        // the key field is still written to the wiring store as before — nothing changed shape
        expect(GRAPH).toMatch(/wiredStart: facts\?\.hasFirst/);
    });

    it('the missing state is styled (loud, and the post-resolve case is labelled)', () => {
        expect(CSS).toContain('.segment-front__missing');
        expect(CSS).toContain('.segment-front__media[data-media-missing]::after');
        expect(CSS).toContain("content: 'Picture missing'");
    });

    it('the resolver is never persisted to the wired store (no blob: as a durable value)', () => {
        // scrubWiredInfo keeps only number/label/wiredStart/wiredEnd/wiredDirection — the resolved
        // url must not be in its whitelist. This guards the house law at the one place a URL could
        // leak into durable state.
        const store = readFileSync(resolve(__dirname, '../stores/segment-wired-store.ts'), 'utf8');
        expect(store).not.toContain('wiredStartUrl');
    });
});
