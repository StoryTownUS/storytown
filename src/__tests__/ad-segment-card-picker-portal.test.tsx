// @vitest-environment jsdom
/* t_5d349b63 — the shot card's back dropdowns must NOT be clipped by the card.
   Before the fix the list was a document-flow <span> inside `.segment-back` (which carries
   `overflow: hidden` and a `rotateY` stacking context), so an open menu got cropped at the
   card edge. The fix portals the list to `document.body` with `position: fixed`.

   This drives the REAL CardPicker (imported from SegmentCard) through a real render and
   asserts the two things the card asked for that a DOM test can prove:
     1. the open list is rendered OUTSIDE the card subtree, as a direct child of <body>;
     2. it is styled `position: fixed` with a z-index high enough to sit above the card.
   (The "whole list visible" and "one row of three" parts are pixel facts — Axon's on-screen
   AD check covers those; a jsdom test has no layout.) */
import React, { useState } from 'react';
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { CardPicker } from '../components/vpb/SegmentCard';

// React 19 needs an explicit act environment for the test dispatcher.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** jsdom returns an all-zero box; hand the button a real one so `place()` produces a
 *  fixed position instead of bailing out. */
function stubRects() {
    const proto = window.HTMLElement.prototype as unknown as { getBoundingClientRect: () => DOMRect };
    proto.getBoundingClientRect = function (this: HTMLElement) {
        // The picker button sits low on a small card near the bottom of the screen.
        return { x: 40, y: 600, left: 40, top: 600, right: 140, bottom: 626, width: 100, height: 26,
            toJSON: () => ({}) } as DOMRect;
    };
}

let host: HTMLElement;
let bodyRoot: Root;

beforeAll(() => {
    stubRects();
    window.innerHeight = 700;
    window.innerWidth = 1000;
});

afterEach(() => {
    act(() => { bodyRoot?.unmount(); });
    document.body.innerHTML = '';
});

function mountPicker(props: { value: string; rows: { value: string; label: string }[]; onPick: (v: unknown) => void }) {
    // NOTE ON THE ROOT: React attaches its delegated listeners to the container handed to
    // createRoot, and a portal's DOM only receives events when the portal target is inside
    // that container. The app mounts React into the body-level Next root and the portal goes
    // to `document.body`, so the two share one React root and clicks reach the handlers.
    // Mirror that here: root on document.body, the clipping card rendered BY that root.
    bodyRoot = createRoot(document.body);

    function Harness() {
        const [v, setV] = useState(props.value);
        return (
            // The card's faces are what clip: reproduce that shape around the picker.
            <div className="segment-card is-flipped" ref={(el) => { if (el) host = el; }}>
                <div className="segment-back" style={{ overflow: 'hidden' }}>
                    <CardPicker value={v} rows={props.rows} label="Shape"
                        onPick={(next) => { setV(String(next)); props.onPick(next); }} />
                </div>
            </div>
        );
    }
    act(() => { bodyRoot.render(<Harness />); });
}

describe('t_5d349b63 SegmentCard CardPicker — menu escapes the card', () => {
    it('renders the open list as a direct child of <body>, not inside the clipping card', () => {
        mountPicker({
            value: '16:9',
            rows: [{ value: '', label: '16:9' }, { value: '9:16', label: '9:16' }, { value: '1:1', label: '1:1' }],
            onPick: () => {},
        });

        const btn = host.querySelector('button') as HTMLButtonElement;
        expect(btn).toBeTruthy();
        act(() => { btn.dispatchEvent(new MouseEvent('click', { bubbles: true })); });

        const list = document.body.querySelector('.segment-card__take-list') as HTMLElement | null;
        expect(list, 'the list must be rendered').toBeTruthy();
        // The point of the fix: NOT a descendant of the card box that clips.
        expect(host.contains(list!)).toBe(false);
        expect(list!.parentElement).toBe(document.body);
        // Above the card's flipped z-index (50) and any canvas chrome.
        expect(Number(list!.style.zIndex)).toBeGreaterThanOrEqual(9999);
        // Fixed so no overflow/stacking context of an ancestor can crop it.
        expect(list!.style.position).toBe('fixed');
    });

    it('shows every row of the list (nothing dropped) and picks by value', () => {
        const picked: unknown[] = [];
        mountPicker({
            value: '',
            rows: [{ value: '', label: '16:9' }, { value: '9:16', label: '9:16' }, { value: '1:1', label: '1:1' }],
            onPick: (v) => picked.push(v),
        });

        const btn = host.querySelector('button') as HTMLButtonElement;
        act(() => { btn.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
        const list = document.body.querySelector('.segment-card__take-list') as HTMLElement;
        const opts = [...list.querySelectorAll('[role="option"]')];
        // v1.97 FINAL (t_ab28eeb4): plain ratio labels — NO "Film" word in the aspect menu.
        expect(opts.map(o => o.textContent)).toEqual(['16:9', '9:16', '1:1']);

        expect(opts).toHaveLength(3);
        // Click the LAST row (identity by value, not by index of the current selection).
        const target = opts[2] as HTMLElement;
        expect(target.textContent).toBe('1:1');
        act(() => {
            target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        });
        expect(picked).toEqual(['1:1']);
        // Picking closes the list.
        expect(document.body.querySelector('.segment-card__take-list')).toBeNull();
    });

    it('closes on Escape and on an outside click, without a silent dead end', () => {
        mountPicker({ value: 'a', rows: [{ value: 'a', label: 'A' }], onPick: () => {} });
        const btn = host.querySelector('button') as HTMLButtonElement;

        act(() => { btn.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
        expect(document.body.querySelector('.segment-card__take-list')).toBeTruthy();
        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
        expect(document.body.querySelector('.segment-card__take-list')).toBeNull();

        act(() => { btn.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
        expect(document.body.querySelector('.segment-card__take-list')).toBeTruthy();
        act(() => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
        expect(document.body.querySelector('.segment-card__take-list')).toBeNull();
    });
});
