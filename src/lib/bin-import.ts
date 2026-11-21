/**
 * Import ONE file into the Bin — the Bin's own Import button and the AD chat (paste / drop / +) call
 * THIS function (one action, two doors; AD-T5). Extracted from BinDrawer `handleImportFiles`.
 *
 * Durable: the file goes through `putMediaToBin` under an `import-<role>:<pid>:<ts>-<rand>-<safe>`
 * MediaKey (the prefix carries the role so `mediaRole()` classifies it). Never a blob: URL.
 * A re-imported StoryTown PNG gets its recipe back from the tEXt chunk (Recook + the Info caption).
 * Loud: throws with the real reason; a Bin index that did not take the file is an error, not a ''.
 */

import { putMediaToBin } from './bin-media';
import { recipeLine, readRecipeFromPng, type ImageRecipe } from './image-recipe';

export type BinImportRole = 'image' | 'video' | 'audio';

export interface BinImportResult {
    binAssetId: string;
    mediaKey: string;
    label: string;
    role: BinImportRole;
}

/** The Bin button's rule: video/* → video, audio/* → audio, anything else → image. */
export function importRoleOf(mime: string): BinImportRole {
    return mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'image';
}

export async function importFileToBin(
    file: File,
    opts: { folderId?: string; role?: BinImportRole; projectId?: string } = {},
): Promise<BinImportResult> {
    const mime = file.type || '';
    const role = opts.role ?? importRoleOf(mime);
    let pid = opts.projectId;
    if (!pid) {
        const { useProjectStore } = await import('@/stores/project-store');
        pid = useProjectStore.getState().project?.id || 'default';
    }
    const ts = Date.now();
    const rand = Math.random().toString(36).slice(2, 7);
    const safe = (file.name || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 48);
    const mediaKey = `import-${role}:${pid}:${ts}-${rand}-${safe}`;
    // Most PNGs (and all non-PNGs) carry no recipe; that is expected, not an error.
    let importedRecipe: ImageRecipe | null = null;
    if (mime === 'image/png' || (role === 'image' && /\.png$/i.test(file.name || ''))) {
        try { importedRecipe = await readRecipeFromPng(file); } catch { importedRecipe = null; }
    }
    const label = file.name || `Import ${role}`;
    const binAssetId = await putMediaToBin(file, {
        mediaKey,
        type: 'import',
        label,
        folderId: opts.folderId || undefined,
        lineage: importedRecipe
            ? {
                recipe: {
                    tool: importedRecipe.tool,
                    params: importedRecipe as unknown as Record<string, unknown>,
                    engine: importedRecipe.providerId || 'unknown',
                    timestamp: importedRecipe.createdAt,
                },
                recipeLine: recipeLine(importedRecipe),
            }
            : undefined,
    });
    if (!binAssetId) {
        throw new Error(`“${label}” was saved but could not be added to the Bin list (is a project open?).`);
    }
    return { binAssetId, mediaKey, label, role };
}

export interface BinImportBatch {
    imported: BinImportResult[];
    failed: Array<{ name: string; reason: string }>;
}

/** Several files: keep going past a failure, and report every one (the caller shows ONE warning). */
export async function importFilesToBin(
    files: Iterable<File>,
    opts: { folderId?: string } = {},
): Promise<BinImportBatch> {
    const out: BinImportBatch = { imported: [], failed: [] };
    for (const file of files) {
        try {
            out.imported.push(await importFileToBin(file, opts));
        } catch (err) {
            out.failed.push({ name: file.name || 'file', reason: err instanceof Error ? err.message : String(err) });
        }
    }
    return out;
}

/** The ONE warning line for a batch with failures, or null when everything landed. */
export function importFailureLine(batch: BinImportBatch): { message: string; detail: string } | null {
    const n = batch.failed.length;
    if (!n) return null;
    const first = batch.failed[0];
    return {
        message: `${n} file${n === 1 ? '' : 's'} didn't import into the Bin`,
        detail: `${first.name}: ${first.reason}`,
    };
}
