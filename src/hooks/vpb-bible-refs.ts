/**
 * Bible auto-reference resolution for VPB generation.
 * Scans shot text for @mentions and name matches against Bible entries,
 * then returns auto-attached reference images.
 */

import { useBibleStore } from '@/stores/bible-store';
import type { ShotDisplayInput } from '@/lib/shot-display';

export interface BibleRef {
    type: string;
    label: string;
    dataUrl: string;
}

export interface BibleRefResult {
    bibleAutoRefs: BibleRef[];
    bibles: ReturnType<typeof useBibleStore.getState>['productionBibles'];
}

/**
 * Resolve bibles for generation reference matching.
 * 
 * Strategy: project-store entities are the SOURCE OF TRUTH for imageUrls
 * (same source the Bible UI renders from). Project-store is the
 * single source of truth — no fallback to bible-store.
 * Finally, try media-store (IndexedDB blobs) for any still-missing images.
 */
export async function resolveBibles(): Promise<ReturnType<typeof useBibleStore.getState>['productionBibles']> {
    let bibles: ReturnType<typeof useBibleStore.getState>['productionBibles'] = null;

    // ── PRIMARY (AND ONLY): Build from project-store entities ──
    try {
        const { useProjectStore } = await import('@/stores/project-store');
        const { bibleEntitiesToProductionBibles } = await import('@/lib/project-bible-adapter');
        const projectEntities = useProjectStore.getState().project?.bibleEntities;
        if (projectEntities && projectEntities.length > 0) {
            bibles = bibleEntitiesToProductionBibles(projectEntities);
            const charsWithImg = bibles.characters.filter(c => !!c.imageUrl).length;
            const locsWithImg = bibles.locations.filter(l => !!l.imageUrl).length;
            console.log(`[VPB AUTO-REF] Built from project-store: ${bibles.characters.length} chars (${charsWithImg} with images), ${bibles.locations.length} locs (${locsWithImg} with images)`);
        }
    } catch { /* project-store not available */ }

    // ── MEDIA-STORE FALLBACK: load persisted blobs for entities still missing imageUrl ──
    if (bibles) {
        try {
            const { useProjectStore } = await import('@/stores/project-store');
            const { getMedia } = await import('@/lib/media-store');
            const { getCachedMediaUrl, setCachedMediaUrl } = await import('@/lib/media-url-cache');
            const { MediaKey } = await import('@/lib/schema');
            const projectId = useProjectStore.getState().project?.id;
            if (projectId) {
                const allEntities = [
                    ...bibles.characters.map(c => ({ entity: c, type: 'character' as const })),
                    ...bibles.locations.map(l => ({ entity: l, type: 'location' as const })),
                ];
                const needsImage = allEntities.filter(({ entity }) => !entity.imageUrl);
                if (needsImage.length > 0) {
                    let mediaPatched = 0;
                    await Promise.all(needsImage.map(async ({ entity }) => {
                        const mediaKey = MediaKey.bibleImage(projectId, entity.id);
                        // Check URL cache first (fast)
                        const cached = getCachedMediaUrl(mediaKey);
                        if (cached) {
                            entity.imageUrl = cached;
                            mediaPatched++;
                            return;
                        }
                        // Try loading from IndexedDB
                        try {
                            const blob = await getMedia(mediaKey);
                            if (blob) {
                                const url = URL.createObjectURL(blob);
                                setCachedMediaUrl(mediaKey, url);
                                entity.imageUrl = url;
                                mediaPatched++;
                            }
                        } catch { /* non-critical */ }
                    }));
                    if (mediaPatched > 0) {
                        console.log(`[VPB AUTO-REF] Loaded ${mediaPatched} images from media-store`);
                    }
                }
            }
        } catch { /* media-store not available */ }
    }

    return bibles;
}

/**
 * Scan shot text for @mentions and direct name matches against Bible entries.
 * Returns auto-attached reference images to include in generation.
 */
export function resolveAutoRefs(
    shot: ShotDisplayInput,
    shotText: string,
    manualRefs: BibleRef[],
    bibles: NonNullable<ReturnType<typeof useBibleStore.getState>['productionBibles']>,
): BibleRef[] {
    const bibleAutoRefs: BibleRef[] = [];
    const shotTextLower = shotText.toLowerCase();
    const attachedLabels = new Set(manualRefs.map(r => r.label.toLowerCase()));

    console.log(`[VPB AUTO-REF] Bible has ${bibles.characters.length} chars: [${bibles.characters.map(c => `${c.name}(img:${!!c.imageUrl})`).join(', ')}]`);
    console.log(`[VPB AUTO-REF] Bible has ${bibles.locations.length} locs: [${bibles.locations.map(l => `${l.name}(img:${!!l.imageUrl})`).join(', ')}]`);
    console.log(`[VPB AUTO-REF] Scanning shot text: "${shotText.slice(0, 120)}..."`);

    // ── Pass 1: @mention matching ──
    const mentionPattern = /@([A-Za-z][A-Za-z0-9_ -]*)/g;
    let match: RegExpExecArray | null;
    while ((match = mentionPattern.exec(shotText)) !== null) {
        const mentionName = match[1].trim();
        if (attachedLabels.has(mentionName.toLowerCase())) continue;
        const charMatch = bibles.characters.find(c =>
            c.name.toLowerCase() === mentionName.toLowerCase() ||
            mentionName.toLowerCase().startsWith(c.name.toLowerCase())
        );
        if (charMatch?.imageUrl) {
            bibleAutoRefs.push({ type: 'character', label: charMatch.name, dataUrl: charMatch.imageUrl });
            attachedLabels.add(charMatch.name.toLowerCase());
            console.log(`[VPB AUTO-REF] ✅ @mention character "${charMatch.name}"`);
            continue;
        }
        const locMatch = bibles.locations.find(l =>
            l.name.toLowerCase() === mentionName.toLowerCase()
        );
        if (locMatch?.imageUrl) {
            bibleAutoRefs.push({ type: 'location', label: locMatch.name, dataUrl: locMatch.imageUrl });
            attachedLabels.add(locMatch.name.toLowerCase());
            console.log(`[VPB AUTO-REF] ✅ @mention location "${locMatch.name}"`);
        }
    }

    // ── Pass 2: Direct name matching (@ gets stripped during shot generation) ──
    for (const char of bibles.characters) {
        if (!char.imageUrl || attachedLabels.has(char.name.toLowerCase())) continue;
        if (shotTextLower.includes(char.name.toLowerCase())) {
            bibleAutoRefs.push({ type: 'character', label: char.name, dataUrl: char.imageUrl });
            attachedLabels.add(char.name.toLowerCase());
            console.log(`[VPB AUTO-REF] ✅ Name-matched character "${char.name}" in shot text`);
        }
    }
    for (const loc of bibles.locations) {
        if (!loc.imageUrl || attachedLabels.has(loc.name.toLowerCase())) continue;
        const locNameBase = loc.name.split(',')[0].trim().toLowerCase();
        if (locNameBase.length >= 4 && shotTextLower.includes(locNameBase)) {
            bibleAutoRefs.push({ type: 'location', label: loc.name, dataUrl: loc.imageUrl });
            attachedLabels.add(loc.name.toLowerCase());
            console.log(`[VPB AUTO-REF] ✅ Name-matched location "${loc.name}" in shot text`);
        }
    }

    // ── FALLBACK: if shot has a setting, attach the matching location ──
    if (!bibleAutoRefs.some(r => r.type === 'location') && !manualRefs.some(r => r.type === 'location')) {
        const settingLoc = shot.setting
            ? bibles.locations.find(l =>
                l.name.toLowerCase().includes(shot.setting!.toLowerCase().split(',')[0]) ||
                shot.setting!.toLowerCase().includes(l.name.toLowerCase().split(',')[0])
            )
            : undefined;
        if (settingLoc?.imageUrl) {
            bibleAutoRefs.push({ type: 'location', label: settingLoc.name, dataUrl: settingLoc.imageUrl });
            console.log(`[VPB AUTO-REF] ✅ Auto-attached location "${settingLoc.name}" from shot setting "${shot.setting}"`);
        }
    }

    return bibleAutoRefs;
}

/**
 * Clean @mentions from subject description by replacing them with Bible appearance traits.
 */
export function cleanMentionsFromPrompt(
    rawSubjectDesc: string,
    manualRefs: BibleRef[],
    bibles: NonNullable<ReturnType<typeof useBibleStore.getState>['productionBibles']> | null,
): string {
    let cleanSubjectDesc = rawSubjectDesc;
    
    for (const ref of manualRefs) {
        let desc = ref.label;
        if (ref.type === 'character' && bibles) {
            const cb = bibles.characters.find(c => c.name === ref.label);
            if (cb?.appearance) {
                const traits = [cb.appearance.age, cb.appearance.hair, cb.appearance.distinguishing, cb.appearance.clothing].filter(Boolean).join(', ');
                if (traits) desc = `(A character: ${traits})`;
            }
        }
        const escapedLabel = ref.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        cleanSubjectDesc = cleanSubjectDesc.replace(new RegExp(`@${escapedLabel}`, 'gi'), desc);
    }
    
    // Strip any remaining @ symbols without destroying adjacent words
    cleanSubjectDesc = cleanSubjectDesc.replace(/@([A-Za-z0-9_-]+)/g, '$1').replace(/\s{2,}/g, ' ').trim();
    
    return cleanSubjectDesc;
}
