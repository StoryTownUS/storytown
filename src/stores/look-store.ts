/* ═══════════════════════════════════════════════════════════════
   Story Town — Looks (Directive #72 Part B, #73, #76)

   A look is a saved DECISION about how the film looks, not a
   picture. Directive #76: it declares its KIND, and the kind
   decides what happens at generate time —

     lora       a trained weights file + trigger word. Rides along
                on the styled-generation graph. Local box only.
     reference  a picture. It CHOOSES the recipe: style transfer,
                film's reference in the style slot, shot
                description as the prompt. Local box only.
     signature  words (stock, grade, grain, era, body, lens). They
                append to the prompt and travel anywhere.

   The film's look hangs on the STORYBOARD and is per project —
   two films on one machine do not share a look. Scene and shot
   tiers come later; nearest-wins resolution lands with them.

   ponytail: params hold text/number/lora knobs only — the source
   image is per-use, not part of a look. Portability = the plain
   JSON shape; add export/import buttons when a second machine
   actually needs them.
   ═══════════════════════════════════════════════════════════════ */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useProjectStore } from '@/stores/project-store';

export type LookKind = 'lora' | 'reference' | 'signature';

export interface LookPreset {
    id: string;
    name: string;                                  // "Chapel Bleach"
    workflowId: string;                            // the recipe it was built from
    capability: string;                            // e.g. "style-transfer"
    params: Record<string, string | number>;       // fieldName → value
    /** How this look reaches the render. 'recipe' = a pre-#76 save. */
    kind?: LookKind | 'recipe';
    /** LoRA only: the trigger word that leads the prompt so the look fires. */
    trigger?: string;
    /** LoRA only: the exact ComfyUI dropdown name, e.g. flux_trainer\name_rank16_bf16-step01000.safetensors */
    loraName?: string;
    /** Reference only: media-vault key for the style picture. Never a blob: URL. */
    referenceKey?: string;
    /** Any kind: the visual signature, words that append to every prompt. */
    signature?: string;
    /** Poster frame: the winning test render (direct ComfyUI /view URL). */
    previewUrl?: string;
    createdAt: number;
}

interface LookState {
    presets: LookPreset[];
    /** projectId → the film's look. Absent/null = the film has no look. */
    filmLooks: Record<string, string | null>;
}

interface LookActions {
    savePreset: (p: Omit<LookPreset, 'id' | 'createdAt'>) => LookPreset;
    deletePreset: (id: string) => void;
    /** Hang this look on the current film (null = none). */
    setFilmLook: (id: string | null) => void;
    /** B3: attach a preset to a Bible entity (write-through to projectStore). */
    applyToEntity: (entityId: string, presetId: string | null) => void;
}

const currentProjectId = () => useProjectStore.getState().project?.id ?? '';

export const useLookStore = create<LookState & LookActions>()(
    persist(
        (set) => ({
            presets: [],
            filmLooks: {},

            savePreset: (p) => {
                const preset: LookPreset = {
                    ...p,
                    id: `look-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
                    createdAt: Date.now(),
                };
                set((s) => ({ presets: [...s.presets, preset] }));
                return preset;
            },

            deletePreset: (id) => set((s) => ({
                presets: s.presets.filter(p => p.id !== id),
                filmLooks: Object.fromEntries(
                    Object.entries(s.filmLooks).map(([pid, lid]) => [pid, lid === id ? null : lid]),
                ),
            })),

            setFilmLook: (id) => set((s) => ({
                filmLooks: { ...s.filmLooks, [currentProjectId()]: id },
            })),

            applyToEntity: (entityId, presetId) => {
                useProjectStore.getState().updateBibleEntity(entityId, {
                    lookPresetId: presetId ?? undefined,
                });
            },
        }),
        { name: 'storytown-look-presets' },
    ),
);

/** What a look actually is, with pre-#76 saves normalised. */
export function lookKind(p: LookPreset): LookKind {
    if (p.kind === 'lora' || p.kind === 'reference' || p.kind === 'signature') return p.kind;
    // Older saves ('recipe' / undefined) carried a name and a thumbnail and nothing
    // that reaches a render. Read them as words — with no words, they're a no-op.
    return p.referenceKey ? 'reference' : 'signature';
}

/** Which engines this look can reach. A trained LoRA is a file only our own box will
 *  load, and no frontier engine has declared style-reference support, so both of those
 *  are local looks. A signature is words: it travels anywhere.
 *
 *  ponytail: derived from the kind, not stored on the look. Directive 76's table IS
 *  this function; a copy on every saved look is one more thing to go stale. Store a
 *  per-look engine list when a frontier engine actually declares reference support. */
export function isLocalOnly(p: LookPreset): boolean {
    return lookKind(p) !== 'signature';
}

/** The film's look, resolved for the project that's open. */
export function getFilmLook(): LookPreset | null {
    const { presets, filmLooks } = useLookStore.getState();
    const id = filmLooks[currentProjectId()];
    return (id && presets.find(p => p.id === id)) || null;
}

/** Reactive: the id of the look hanging on the film that's open. */
export function useFilmLookId(): string | null {
    const projectId = useProjectStore(st => st.project?.id ?? '');
    return useLookStore(s => s.filmLooks[projectId] ?? null);
}
