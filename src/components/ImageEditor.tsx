'use client';

/* ═══════════════════════════════════════════════════════════════
   ImageEditor — the ONE image-making workstation (DIRECTIVE_UNIFY_IMAGE_EDITOR).

   This is the single component every door opens: the Story Bible (click a card's
   image), Muybridge (the Image Lab node), and the Bin (edit an asset). "Same tool,
   different stances." The host is decoupled from editing logic via a tiny contract:
   it hands in a source image and decides what to do with the result.

   STEP 1 (seam): this currently forwards to the mature ImageEditLightbox so the
   contract is published and callers can migrate immediately. The internals (full
   tool set + metered Studio Bridge execution + reference-asset attach) get folded
   IN here over the next steps — callers never change again.
   ═══════════════════════════════════════════════════════════════ */

import { ImageEditLightbox } from './ImageEditLightbox';
import type { MentionLink } from '@/lib/bible-mentions';
import type { ImageRecipe } from '@/lib/image-recipe';

export interface ImageEditorProps {
    /** The image to edit / start from. */
    sourceUrl: string;
    /** Optional display label. */
    label?: string;
    /**
     * What the HOST does with a produced image. The editor never knows where it's
     * mounted — the Bible updates the entity, Muybridge lands a Bin take, the Bin
     * saves a new version. `meta.recipe` is the full ImageRecipe (how it was made) —
     * hosts persist it as BinAsset.lineage.recipe so Recook / Info can show it later.
     */
    onResult: (newUrl: string, meta?: { recipe?: unknown; isSelection?: boolean }) => void;
    /** Close the editor. */
    onClose: () => void;
    /** 'drawer' = slim panel on the right (Department desk). Same tools, compact layout. */
    layout?: 'full' | 'drawer';
    /** Which door opened it — minor chrome only, NOT different logic. */
    context?: 'bible' | 'muybridge' | 'bin';
    /** Pre-fill the prompt (e.g. Recook re-opening with the saved recipe). */
    initialPrompt?: string;
    /** The prompt's @ picks by id (Job 4: a wired Story Bible card / camera = the same MentionLink the @ list saves). */
    initialMentions?: MentionLink[];
    /** Wired Story Bible cards (by id, Edit card cables): one with no picture holds a run that would SEND it (owner 2026-11-13). */
    heldRefIds?: string[];
    /** Open directly in a mode (e.g. 'upscale' from a resolution-floor fix). */
    initialMode?: 'describe' | 'area' | 'recreate' | 'upscale' | 'expand' | 'crop';
    /** Open with a saved recipe loaded (Bin Recook / re-imported PNG). Never auto-generates. */
    initialRecipe?: ImageRecipe;
    /** Earlier saved images of this subject (oldest first) — shown in the versions strip. */
    priorVersions?: string[];
    /** Optional: delete the image entirely. */
    onDelete?: () => void;
    /**
     * Optional: show a "View full resolution" text button in the editor's top bar.
     * The HOST opens its own full-size viewer (Muybridge raises BinQuickLook over this
     * overlay) — the editor never knows what that viewer is. Absent = no button, so
     * every existing door renders exactly as before.
     */
    onViewFull?: () => void;
    /** Optional briefing panel (entity info + outgoing-prompt preview) — see ImageEditLightbox. */
    contextPanel?: {
        title: string;
        fields: Array<{ label: string; value: string }>;
        promptBase?: string;
        /** v1.14 cast reference photos (media keys) → the editor's References */
        refs?: Array<{ mediaKey: string; label: string }>;
    };
}

export function ImageEditor({ sourceUrl, layout, label, onResult, onClose, initialPrompt, initialMentions, heldRefIds, initialMode, initialRecipe, priorVersions, onDelete, onViewFull, contextPanel }: ImageEditorProps) {
    return (
        <ImageEditLightbox
            layout={layout}
            imageUrl={sourceUrl}
            label={label}
            initialPrompt={initialPrompt}
            initialMentions={initialMentions}
            heldRefIds={heldRefIds}
            initialMode={initialMode}
            initialRecipe={initialRecipe}
            priorVersions={priorVersions}
            onClose={onClose}
            onDelete={onDelete}
            onViewFull={onViewFull}
            contextPanel={contextPanel}
            onImageEdited={(newUrl, meta) => {
                const m = meta as { recipe?: unknown; isSelection?: boolean } | undefined;
                onResult(newUrl, { recipe: m?.recipe, isSelection: !!m?.isSelection });
            }}
        />
    );
}

export default ImageEditor;
