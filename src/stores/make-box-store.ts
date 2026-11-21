'use client';
/* The AD box's state (owner 2026-11-12, Make box phase 1): Chat (mode null, the default) or Make · <mode>, and the
   Make box's result cards shown in the chat. Not saved — a result card points at the SAVED take/picture by id/key
   (the media itself is durable in the vault). The box keeps NO copy of a shot's settings: those live on the shot.
   Phase 2 (owner 2026-11-13): the box's OWN fields (target, a new card's draft, takes, the picture's fields) live here,
   so the director's hand and the AD's fillMakeBox write the SAME store (one action, three doors — lib/make-box/make-fill). */
import { create } from 'zustand';
import type { MakeModeId } from '@/lib/make-box/make-modes';
import type { MakeResult } from '@/lib/make-box/make-run';
import type { MakeTarget } from '@/lib/make-box/make-target';
import type { Segment } from '@/lib/segments';
import { useADConversationStore } from '@/stores/ad-conversation-store';

/** The project the AD chat is on now: a running job's own project, else the open one (the same rule as addTurn). */
const chatProjectId = (): string | undefined => {
    const s = useADConversationStore.getState();
    return s.jobProjectId || s.activeProjectId || undefined;
};

/** AD-FIX H3 (KR4-9): the cards of ONE project's chat (by project id) — another project's takes never show. */
export function resultsOfProject(results: readonly MakeResult[], projectId: string | null | undefined): MakeResult[] {
    return results.filter((r) => (r.projectId ?? null) === (projectId ?? null));
}

export interface PictureFields { prompt: string; refs: string[]; ratio: string; quality: 'hd' | '4k'; /** '' = the grid's default cell. */ providerId: string }

interface MakeBoxState {
    mode: MakeModeId | null;
    /** H-RT-15 (2026-11-13): "back to chat" (null) KEEPS what was typed, and opening the same mode again brings it back;
     *  only switching to the OTHER mode starts fresh. (It used to empty the box silently on close.) */
    setMode: (m: MakeModeId | null) => void;
    /** The mode whose fields the store holds (kept while the box is closed). */
    keptMode: MakeModeId | null;
    /** Video target: undefined = follow the selection; a shot id; NEW_CARD; null = none. */
    target: MakeTarget | undefined;
    setTarget: (t: MakeTarget | undefined) => void;
    /** A "new card" keeps a draft only until the card is made. */
    draft: Partial<Segment>;
    patchDraft: (p: Partial<Segment>) => void;
    clearDraft: () => void;
    takes: number;
    setTakes: (n: number) => void;
    picture: PictureFields;
    patchPicture: (p: Partial<PictureFields>) => void;
    results: MakeResult[];
    addResult: (r: MakeResult) => void;
    /** A result card's own state, by result id — ONE state for the chat card and its copy in the AD drawer's hover
     *  (ad-takes-drawer): Kept, off the timeline, a Retake making, the last note. */
    marks: Record<string, ResultMark>;
    mark: (id: string, p: Partial<ResultMark>) => void;
    /** A Generate still making, per box ("Making take 1 of 2…"; '' = idle) — ONE state for the box's send line and the
     *  AD drawer's "making…" row (ad-drawer-2). */
    running: { video: string; picture: string };
    setRunning: (mode: 'video' | 'picture', line: string) => void;
}

export interface ResultMark { kept?: boolean; off?: boolean; busy?: boolean; note?: { ok: boolean; text: string } | null }

const PICTURE_START: PictureFields = { prompt: '', refs: [], ratio: '16:9', quality: 'hd', providerId: '' };
const FRESH = { target: undefined, draft: {}, takes: 1, picture: PICTURE_START };

export const useMakeBox = create<MakeBoxState>((set) => ({
    mode: null,
    keptMode: null,
    setMode: (mode) => set((s) => (mode === null || mode === s.keptMode ? { mode } : { mode, keptMode: mode, ...FRESH })),
    ...FRESH,
    setTarget: (target) => set({ target }),
    patchDraft: (p) => set((s) => ({ draft: { ...s.draft, ...p } })),
    clearDraft: () => set({ draft: {} }),
    setTakes: (takes) => set({ takes }),
    patchPicture: (p) => set((s) => ({ picture: { ...s.picture, ...p } })),
    results: [],
    addResult: (r) => set((s) => {
        const projectId = r.projectId ?? chatProjectId();
        return { results: [...s.results, projectId ? { ...r, projectId } : r] };
    }),
    marks: {},
    mark: (id, p) => set((s) => ({ marks: { ...s.marks, [id]: { ...s.marks[id], ...p } } })),
    running: { video: '', picture: '' },
    setRunning: (mode, line) => set((s) => ({ running: { ...s.running, [mode]: line } })),
}));
