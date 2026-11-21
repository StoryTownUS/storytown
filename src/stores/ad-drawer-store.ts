'use client';
/* The AD chat's media drawer (owner DECIDED 2026-11-14; placement + look corrected 2026-11-15): the BIN docked to the AD
   window's RIGHT edge — a second VIEW of the Bin's own data (project.binAssets, bin-store). This store holds only the
   VIEW: tucked into the edge (the thin tab, the default) or open over the chat's right part, this chat vs "View all",
   which item is pointed at, which chat cards already moved into it (SAVED per chat, by card id, so a reload never
   slides them again), and which cards are still full in the chat (the tab counts only what dropped in).
   Never a list or copy of an asset: the items are always read from the Bin by id (`liveChatBinIds` → `drawerAssets`). */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { BinAsset } from '@/lib/schema';
import { useProjectStore } from './project-store';
import { useADConversationStore } from './ad-conversation-store';
import { useMakeBox, resultsOfProject } from './make-box-store';
import { useSegments } from './segment-store';
import { useSegmentWired } from './segment-wired-store';
import { getClipKeyReader } from '@/components/vpb/ltx/muybridge-handle';
import { chatMedia, chatBinIds, placeOfKey, type ChatMedia, type ReceiptTool } from '@/lib/assistant-director/ad-chat-media';

export type DrawerView = 'tab' | 'open';
/** How long a new result card stays in the chat before it slides into the tab ("It was made"). Held while pointed at. */
export const STAY_MS = 5000;
/** The slide to the right + fade into the tab (ease-out). Reduced motion: no slide, a quick fade only. */
export const SLIDE_MS = 700;

interface ADDrawerState {
    /** 'tab' = tucked into the AD window's right edge (the default). 'open' = slid out over the chat's right part. */
    view: DrawerView;
    /** false = this chat's items only (the default); true = the whole Bin. */
    all: boolean;
    /** The Bin asset id the drawer points at (a chat line's click / the AD). */
    focusId: string | null;
    /** Per chat (the project id the AD's chat belongs to) → chat cards (result id / turn media key) that already moved. SAVED. */
    moved: Record<string, Record<string, true>>;
    /** Items whose full card still shows in the chat (by Bin id) — the tab counts only what is in it. */
    inChat: Record<string, true>;
    /** Per chat → failed media items (ChatFailure id) the user has SEEN in the open drawer: the tab is red only for an
     *  unseen one. SAVED (a reload never turns it red again). */
    seen: Record<string, Record<string, true>>;
    markSeen: (ids: readonly string[]) => void;
    setView: (v: DrawerView) => void;
    setAll: (all: boolean) => void;
    move: (cardId: string) => void;
    showing: (binId: string, on: boolean) => void;
}

/** The chat a card belongs to = the AD chat open now (one AD chat per project). */
export const chatKeyNow = () => useADConversationStore.getState().activeProjectId ?? '_';

export const useADDrawer = create<ADDrawerState>()(persist((set) => ({
    view: 'tab',
    all: false,
    focusId: null,
    moved: {},
    inChat: {},
    seen: {},
    markSeen: (ids) => set((s) => {
        const chat = chatKeyNow();
        if (ids.every((id) => s.seen[chat]?.[id])) return s;
        return { seen: { ...s.seen, [chat]: { ...s.seen[chat], ...Object.fromEntries(ids.map((id) => [id, true as const])) } } };
    }),
    // Tucked → back to this chat's own (a showDrawer on another chat's item switched to the whole Bin for that look only).
    setView: (view) => set(view === 'tab' ? { view, all: false } : { view }),
    setAll: (all) => set({ all }),
    move: (cardId) => set((s) => {
        const chat = chatKeyNow();
        return { moved: { ...s.moved, [chat]: { ...s.moved[chat], [cardId]: true } } };
    }),
    showing: (binId, on) => set((s) => {
        if (!!s.inChat[binId] === on) return s;
        const inChat = { ...s.inChat };
        if (on) inChat[binId] = true; else delete inChat[binId];
        return { inChat };
    }),
}), { name: 'storytown-ad-drawer-moved', version: 1, partialize: (s) => ({ moved: s.moved, seen: s.seen }) }));

/** Has this chat card already moved into the drawer (this chat, saved)? */
export const useMoved = (cardId: string) => useADDrawer((s) => !!s.moved[useADConversationStore.getState().activeProjectId ?? '_']?.[cardId]);
/** This chat's seen failures (by ChatFailure id). */
export const useSeenFailures = () => useADDrawer((s) => s.seen[useADConversationStore.getState().activeProjectId ?? '_']);

/** The AD tool registry (getADTool), loaded LAZILY: it is the whole AD, and the Make box (which imports this store) must
 *  stay light. The drawer loads it on mount; until then only file drops are read from the chat's receipts. */
let toolOf: ((key: string) => ReceiptTool | undefined) | null = null;
export async function loadDrawerTools(): Promise<void> {
    if (toolOf) return;
    const [{ getADTool }, { MEDIA_CHECKED }] = await Promise.all([import('@/lib/assistant-director/ad-tools'), import('@/lib/assistant-director/ad-change-check')]);
    toolOf = (key) => { const t = getADTool(key); return t && { reads: t.reads, classification: t.classification, label: t.label, media: MEDIA_CHECKED.has(key) }; };
}

/** Everything THIS chat made or used, read live from the app's own records (lib/assistant-director/ad-chat-media). */
export function liveChatMedia(): ChatMedia {
    const mk = useMakeBox.getState();
    const wired = useSegmentWired.getState().byId;
    return chatMedia({
        turns: useADConversationStore.getState().turns,
        results: resultsOfProject(mk.results, useADConversationStore.getState().activeProjectId),
        entities: useProjectStore.getState().project?.bibleEntities ?? [],
        toolOf,
        pictureRefs: mk.picture.refs,
        shotSlots: (id) => {
            const w = wired[id];
            return w ? { start: w.wiredStart, end: w.wiredEnd, entityIds: (w.cables ?? []).flatMap((c) => (c.kind === 'bible' ? [c.entityId] : [])) } : null;
        },
    });
}

/** This chat's Bin ids (chat order). */
export function liveChatBinIds(media: ChatMedia, assets: readonly BinAsset[]): string[] {
    return chatBinIds(media.refs, assets, {
        clip: (id) => getClipKeyReader()?.(id) ?? null,
        shotClip: (id) => useSegments.getState().segments.find((s) => s.id === id)?.clipId,
        entities: useProjectStore.getState().project?.bibleEntities ?? [],
    });
}

/** Where a vault key sits on the timeline now (its shot + take), for the row's name. null = not on it / timeline closed. */
export function livePlaceOfKey(key: string): { shotId: string; take?: number } | null {
    return placeOfKey(key, useSegments.getState().segments, (id) => getClipKeyReader()?.(id) ?? null);
}

/** The drawer's items: the Bin's OWN asset objects (same references, by id), newest first. This chat's only unless `all`. */
export function drawerAssets(assets: readonly BinAsset[], ids: readonly string[], all: boolean): BinAsset[] {
    if (all) return [...assets].reverse();
    const byId = new Map(assets.map((a) => [a.id, a]));
    return ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])).reverse();
}

/** The Bin asset id behind a vault key (identity by key → id, never a list position). null = not in the Bin. */
export function binIdOfKey(assets: readonly BinAsset[], key: string | undefined): string | null {
    return key ? assets.find((a) => a.mediaKey === key)?.id ?? null : null;
}

/** THE door — the chat line's click AND the AD's showTakesDrawer: open the drawer or tuck it into the edge, optionally
 *  pointed at one Bin item by id. An item that is not this chat's switches to "View all". Unknown id → throws. */
export function showDrawer(open: boolean, assetId?: string | null): void {
    const assets = useProjectStore.getState().project?.binAssets ?? [];
    if (assetId && !assets.some((a) => a.id === assetId)) throw new Error(`There is no Bin item with id "${assetId}" — the drawer was not changed.`);
    const s = useADDrawer.getState();
    let all = s.all;
    if (assetId && !all) all = !liveChatBinIds(liveChatMedia(), assets).includes(assetId);
    useADDrawer.setState({ view: open ? 'open' : 'tab', focusId: assetId ?? (open ? s.focusId : null), all });
}

/* ── The Bin never covers the AD's text (ad-drawer-2, 2026-11-15) ──
   Docked: the Bin's CSS opens it beside the AD, to its left (`right: var(--ad-dock-w)`, BinDrawer.css).
   Floating: `binBesideFloatingAD` says where the Bin goes so it never overlaps the AD window: right of it when there is
   room (narrowed to that room), else on the side with more room (narrowed to the room left). Screen px. */
export const BIN_MIN_W = 240;
export interface BinSpot { right: number; maxW: number }
export function binBesideFloatingAD(ad: { left: number; right: number }, vw: number, binW: number): BinSpot {
    if (ad.right <= vw - binW || ad.left >= vw) return { right: 0, maxW: vw };   // the AD is clear of the Bin's band
    const roomRight = Math.max(0, vw - ad.right);
    if (roomRight >= BIN_MIN_W || roomRight >= ad.left) return { right: 0, maxW: roomRight };
    return { right: Math.max(0, vw - ad.left), maxW: Math.max(0, ad.left) };
}

/** Writes the floating spot (or clears it: docked / AD closed) as the two CSS vars BinDrawer.css reads. */
export function placeBinBesideAD(floatingAd: HTMLElement | null): void {
    const root = document.documentElement.style;
    if (!floatingAd) { root.removeProperty('--ad-float-right'); root.removeProperty('--ad-float-max'); return; }
    const r = floatingAd.getBoundingClientRect();
    const binW = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bin-width')) || 300;
    const spot = binBesideFloatingAD(r, window.innerWidth, binW);
    root.setProperty('--ad-float-right', `${spot.right}px`);
    root.setProperty('--ad-float-max', `${spot.maxW}px`);
}
