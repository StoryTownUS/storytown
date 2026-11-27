'use client';
/* The hand door of "New picture" (new-picture.ts): the Image tool opened EMPTY on Generate.
   A result lands through landNewPicture (card on the canvas + Bin item). Closing without a
   result lands nothing and spends nothing — only the tool's own Generate spends. */

import React from 'react';
import { ImageEditor } from '@/components/ImageEditor';
import { isImageRecipe, recipeLine } from '@/lib/image-recipe';
import { MediaKey } from '@/lib/schema';
import { useProjectStore } from '@/stores/project-store';
import { appToast } from '@/hooks/use-app-toast';
import { landNewPicture } from './new-picture';
import type { MentionLink } from '@/lib/bible-mentions';

/** Turn the Image tool's result into the landing call (exported for tests). */
export async function landToolResult(newUrl: string, recipe: unknown, at?: { x: number; y: number }) {
    const pid = useProjectStore.getState().project?.id;
    if (!pid) throw new Error('Open a project first — a new picture is filed in that project\'s Bin.');
    const blob = await (await fetch(newUrl)).blob();
    const takeId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const r = isImageRecipe(recipe) ? recipe : null;
    const words = r?.prompt?.trim().slice(0, 40);
    return landNewPicture(blob, {
        mediaKey: MediaKey.newPicture(pid, takeId),
        type: 'gen',
        label: words ? `New picture — ${words}` : 'New picture',
        lineage: r
            ? { modifier: 'generate', recipe: { tool: r.tool, params: r as unknown as Record<string, unknown>, engine: r.providerId || 'unknown', timestamp: r.createdAt }, recipeLine: recipeLine(r) }
            : { modifier: 'generate' },
    }, at);
}

/** `refs` (Story Bible card → "New picture with Sal"): saved pictures by MediaKey, loaded as the tool's References
 *  (@1, @2) through its own contextPanel.refs door — the same one the Bible's cast photos use. */
export default function NewPictureTool({ at, refs, prompt, mentions, onClose }: {
    at?: { x: number; y: number }; refs?: Array<{ mediaKey: string; label: string }>;
    /** Job 4: a Story Bible / camera cable let go on empty canvas — its words + @ picks (canvas-cables applyCables). */
    prompt?: string; mentions?: MentionLink[];
    onClose: () => void;
}) {
    return (
        <ImageEditor
            sourceUrl=""
            context="muybridge"
            label={refs?.length ? `New picture with ${refs.map(r => r.label).join(', ')}` : 'New picture'}
            initialMode="describe"
            initialPrompt={prompt}
            initialMentions={mentions}
            contextPanel={refs?.length ? { title: `References: ${refs.map((r, i) => `@${i + 1} ${r.label}`).join(', ')}`, fields: [], refs } : undefined}
            onResult={async (newUrl, meta) => {
                try {
                    const landed = await landToolResult(newUrl, meta?.recipe, at);
                    if (landed.canvasError) appToast.warning(`Saved in the Bin as "${landed.label}", but it couldn't go on the canvas: ${landed.canvasError}`, 'muybridge');
                    else if (!landed.cardId) appToast.success(`Saved in the Bin as "${landed.label}"`, 'Open Muybridge to put it on the canvas.');
                } catch (err) {
                    appToast.error('Couldn\'t save the new picture', err instanceof Error ? err.message : String(err), 'muybridge');
                }
                onClose();
            }}
            onClose={onClose}
        />
    );
}
