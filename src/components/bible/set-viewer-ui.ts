/* set-viewer-polish (owner 2026-11-29) — the viewer's small pure pieces (tested in set-viewer-lock.test.ts):
   where the app header ends, lens steps on [ / ], the 360's opening lens, the key guide remembered, and the
   "you are looking away from the Main picture" check. No React, no three. */
import { SET_LENSES } from '@/lib/set3d/set-files';
import { referencePictureOf } from '@/lib/bible-mentions';
import type { BibleEntity } from '@/lib/schema';

/** The bottom of the Story Town header bar, read live from the page (0 when there is no header). */
export function readHeaderBottom(doc: Document = document): number {
    const bar = doc.querySelector('.app-header-bar');
    return bar ? Math.max(0, Math.round(bar.getBoundingClientRect().bottom)) : 0;
}

/** `[` = one lens down, `]` = one lens up, along Blocking's own list (stops at the ends). */
export function stepLens(mm: number, dir: -1 | 1): number {
    const list = SET_LENSES.map((l) => l.mm);
    return dir > 0 ? (list.find((m) => m > mm) ?? list[list.length - 1]) : ([...list].reverse().find((m) => m < mm) ?? list[0]);
}

/** The 360 opens on the widest Blocking lens of 18mm or more, so the panorama is not stretched. */
export const PANO_OPEN_LENS_MM = SET_LENSES.map((l) => l.mm).filter((m) => m >= 18).sort((a, b) => a - b)[0];

/** The key guide: shown the first time, then as the director left it. */
export const KEYS_PREF = 'storytown-set-viewer-keys';
export function readKeysShown(store: Pick<Storage, 'getItem'> = localStorage): boolean {
    try { return store.getItem(KEYS_PREF) !== 'hidden'; } catch { return true; }
}
export function saveKeysShown(shown: boolean, store: Pick<Storage, 'setItem'> = localStorage): void {
    try { store.setItem(KEYS_PREF, shown ? 'shown' : 'hidden'); } catch { /* private mode: the guide just shows next time */ }
}

/** More than 100° off North (the Main picture): a one-picture world is only sharp toward its picture. */
export function facingAwayFromMain(yawDeg: number): boolean {
    const off = Math.abs((((yawDeg % 360) + 540) % 360) - 180);
    return off > 100;
}
export const SOFT_SIDE_WORDS = 'This side was imagined by the AI from one picture — it\'s softer.';

/* ── set-viewer-loading (owner 2026-11-29: "if it needs 30 seconds to load, put the Muybridge loading screen") ── */
/** The horse's line while the room loads. */
export const ROOM_LOADING_WORDS = 'Loading the room…';
/** No first frame of the room after this long = the loud failure screen (never an endless horse). */
export const ROOM_DRAW_CAP_MS = 120_000;
/** The failure screen's words: what failed, in plain words, + why. */
export const roomFailedWords = (reason: string) => `The room's 3D file didn't load — ${reason.replace(/\.$/, '')}.`;
/** The room is on screen: loaded, not failed, and THIS mode's first frame drawn. Figures, cameras, tags and the guide
 *  card wait for it — nothing floats in black. */
export const roomReady = (s: { loading: boolean; failed: string | null; drawn: ReadonlySet<string>; mode: string }) =>
    !s.loading && !s.failed && s.drawn.has(s.mode);
/** Tab shows faces: a Bible person's picked picture (MediaKey, the SAME rule as reference pictures —
 *  bible-mentions referencePictureOf) for the viewer's name chip + colour key; none = just the name. Display only. */
export function faceKeyOfPerson(entities: readonly Pick<BibleEntity, 'id' | 'name' | 'media'>[], id: string): string | undefined {
    const e = entities.find((x) => x.id === id);
    const r = e ? referencePictureOf(e) : null;
    return r && 'mediaKey' in r ? r.mediaKey : undefined;
}

/* ── previs-2b: render on demand (owner: "performance slow, not responsive" on an Intel Iris Xe laptop) ──
   The room draws ONLY while something changes: a look / walk / drag / play / load / a resize pokes the scheduler; after the
   last poke it keeps drawing ROOM_SETTLE_FRAMES more (Spark sorts the splats a few frames behind the camera), then stops.
   An idle mannequin loop pokes at most IDLE_ANIM_FPS. Nothing draws while the tab is hidden or a dialog covers the room. */
export const ROOM_SETTLE_FRAMES = 20;
export const IDLE_ANIM_FPS = 15;

export interface DrawScheduler {
    /** Something changed: draw this frame and the next `frames - 1` (default ROOM_SETTLE_FRAMES). */
    poke: (frames?: number) => void;
    /** The frame loop asks once per frame: draw now? (false = skip the draw — the GPU rests). */
    take: (canSee?: boolean) => boolean;
}
export function drawScheduler(settle = ROOM_SETTLE_FRAMES): DrawScheduler {
    let left = settle; // the first frames after open draw
    return {
        poke: (frames = settle) => { if (frames > left) left = frames; },
        take: (canSee = true) => { if (!canSee || left <= 0) return false; left--; return true; },
    };
}

/** The room can be seen: the tab shows and no other dialog / ask sits over it (the viewer is itself a role="dialog").
 *  Only a dialog that is actually ON SCREEN counts — the app keeps closed panels in the page (e.g. a hidden
 *  `.bdp-panel` role="dialog"), and counting those froze the room on the loading horse forever (live 2026-11-30).
 *  The AD panel (`.ad-panel`, docked or floating) is a side companion, never a cover: counting it froze the room on
 *  "drawing it" whenever the AD was open — i.e. every AD-driven room test (live 2026-12-01, 1A matched test). */
export const ROOM_COVER_SELECTOR = '[role="alertdialog"], [role="dialog"]:not([data-set-viewer]):not(.ad-panel), .stw-backdrop';
export function roomCanBeSeen(doc: Pick<Document, 'visibilityState' | 'querySelectorAll'> = document): boolean {
    if (doc.visibilityState === 'hidden') return false;
    const over = doc.querySelectorAll(ROOM_COVER_SELECTOR);
    return ![...over].some(isOnScreen);
}

/** Drawn on screen: has a box (not display:none / detached) and isn't hidden by visibility. */
function isOnScreen(el: Element): boolean {
    if (typeof (el as HTMLElement).getClientRects !== 'function') return true; // unknown shape → assume it covers
    if ((el as HTMLElement).getClientRects().length === 0) return false;
    const v = typeof getComputedStyle === 'function' ? getComputedStyle(el).visibility : 'visible';
    return v !== 'hidden' && v !== 'collapse';
}

/** An idle loop's clock: add each frame's dt; true (and the time to step the mixers by) at most `fps` times a second. */
export function idleTicker(fps = IDLE_ANIM_FPS) {
    let acc = 0;
    return (dt: number): number => { acc += dt; if (acc < 1 / fps) return 0; const step = acc; acc = 0; return step; };
}
