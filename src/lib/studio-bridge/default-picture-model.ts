/* model-names-1 (owner OK 2026-11-26): THE one default picture model — what every Nano Banana door sends when no
   model is picked, and what the Storyboard picture-model menu shows as selected (image-editor-providers
   resolveEnginePick). Written once, read everywhere: manifests/nano-banana.ts (Google), manifests/fal-nano-banana.ts
   (fal) and the menu. Owner rule (headdev 2026-10-15): Nano Banana Pro is the default.
   Model ids per door = the manifests' own `models[].id` (sourceUrl https://aistudio.google.com/docs/models/gemini-3-pro-image). */
export const DEFAULT_PICTURE_MODEL = {
    name: 'Nano Banana Pro',
    /** Door (manifest id) → that door's id for the default model. */
    byDoor: {
        'nano-banana': 'gemini-3-pro-image',     // manifests/nano-banana.ts (Google direct)
        'fal-nano-banana': 'nano-banana-pro',    // manifests/fal-nano-banana.ts (fal.ai)
    },
} as const;

/** The door's model to run when none is picked: THE default when the door sells it, else the door's first model. */
export function defaultModelOn<M extends { id: string }>(doorId: string, models: readonly M[]): M | undefined {
    const id = (DEFAULT_PICTURE_MODEL.byDoor as Record<string, string>)[doorId];
    return models.find((m) => m.id === id) ?? models[0];
}
