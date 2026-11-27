import type { ShotMedia } from './schema';

/**
 * Get the prompt text that was sent for a specific picture take.
 * @param media - The shot's media object
 * @param ref - The media ref (imageRef or a specific version ref)
 * @returns The prompt text if found, undefined otherwise
 */
export function takePrompt(media: ShotMedia | undefined, ref: string | undefined): string | undefined {
    if (!media?.imageVersionMeta || !ref) {
        return undefined;
    }
    
    const meta = media.imageVersionMeta.find(m => m.ref === ref);
    return meta?.prompt;
}

/** The model that answered for a take + its mismatch warning (t_88288b47). By ref, never position. */
export function takeModel(media: ShotMedia | undefined, ref: string | undefined): { answered?: string; asked?: string; warning?: string } | undefined {
    if (!media?.imageVersionMeta || !ref) return undefined;
    const meta = media.imageVersionMeta.find(m => m.ref === ref);
    if (!meta) return undefined;
    return { answered: meta.modelAnswered, asked: meta.modelAsked, warning: meta.modelWarning };
}
