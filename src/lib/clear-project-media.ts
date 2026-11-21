/* ═══════════════════════════════════════════════════════════════
   Clear project media — wipe every generated/imported image, video and audio of the OPEN
   project, and every reference to it, in one consistent step. Text (script, Bible text, shot
   list) is untouched.

   Goes through the project store (so the open app and the saved project never disagree) and
   media-store.purgeProjectMedia (pointer-aware; also clears the project's cloud copies).
   Used for the 2026-10-08 one-time cleanup of test images; kept as a real tool.
   ═══════════════════════════════════════════════════════════════ */

export interface ClearProjectMediaResult {
    binItems: number;
    bibleImages: number;
    looks: number;
}

export async function clearProjectMedia(): Promise<ClearProjectMediaResult> {
    const { useProjectStore } = await import('@/stores/project-store');
    const { purgeProjectMedia } = await import('./media-store');
    const { revokeAllMediaUrls } = await import('./media-url-cache');
    const pStore = useProjectStore.getState();
    const project = pStore.project;
    if (!project?.id) throw new Error('No project is open.');

    const result: ClearProjectMediaResult = {
        binItems: project.binAssets?.length ?? 0,
        bibleImages: 0,
        looks: 0,
    };

    // 1. Drop every reference in the project document (Bible images + looks + Bin index).
    for (const e of project.bibleEntities) {
        const hadImage = !!(e.imageUrl || e.media?.imageRef || e.media?.imageVersions?.length);
        if (hadImage) result.bibleImages++;
        const looks = (e as { looks?: unknown[] }).looks;
        if (Array.isArray(looks)) result.looks += looks.length;
        pStore.updateBibleEntity(e.id, {
            imageUrl: undefined,
            media: {
                ...(e.media ?? {}),
                imageRef: undefined,
                wardrobeRef: undefined,
                referenceRef: undefined,
                versions: undefined,
                imageVersions: [],
                imageVersionMeta: [],
            },
            ...(Array.isArray(looks) ? { looks: [] } : {}),
        } as never);
    }
    for (const a of [...(project.binAssets ?? [])]) pStore.removeBinAsset(a.id);

    // 2. Delete the files themselves (local + cloud) for this project.
    await purgeProjectMedia(project.id);
    revokeAllMediaUrls();

    return result;
}
