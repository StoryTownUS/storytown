import { toast } from 'sonner';
/* ═══════════════════════════════════════════════════════════════
   Story Town — .storytown Project File (ZIP Container)
   Self-contained portable project file — fully self-contained.
   Structure:
     project.storytown (ZIP)
     ├── project.json           ← pure serializable state
     ├── media-manifest.json    ← IDB key → zip path mapping
     ├── images/
     │   ├── char_evan.png      ← character reference (bible)
     │   ├── loc_woods.png      ← location reference (bible)
     │   └── ...
     ├── shots/
     │   ├── shot_0.png         ← storyboard shot images
     │   └── ...
     └── media/
         ├── shot-video__proj__sr-001.mp4   ← generated video
         ├── shot-audio__proj__sr-001.mp3   ← dialogue audio
         ├── shot-music__proj__sr-002.mp3   ← music
         ├── bible-img__proj__be-003.png    ← bible media
         ├── scene-vo__proj__sc-001.mp3     ← scene voiceover
         └── ...
   ═══════════════════════════════════════════════════════════════ */

import JSZip from 'jszip';
import { useBibleStore } from '@/stores/bible-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { buildFingerprint, saveScenesToLibrary, MIN_CONFIDENCE_THRESHOLD } from '@/stores/scene-library';
import type { LibraryScene } from '@/stores/scene-library';
import { embedScenesBatch, isStoryEmbAvailable } from '@/lib/storyemb-client';
// Slice 6: wizard-store fully decommissioned — project-store is the sole SSoT
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { getMedia, getMediaUrl, putMedia } from '@/lib/media-store';
import type { ProductionBibles } from '@/lib/agents/types';

export const STORYTOWN_VERSION = 4;
export const ENGINE_VERSION = '0.4.0';

/* ─── Types ─── */

export interface StorytownTitleCard {
    title: string;
    writtenBy: string;
    contact: string;
}

export interface StorytownProdSettings {
    format: string;
    targetLength: string;
    directingStyle: string;
    pacing: string;
    genre: string;
}

export interface StorytownProject {
    titleCard: StorytownTitleCard;
    prodSettings: StorytownProdSettings;
    screenplay: { lines: unknown[] };
    bibles: ProductionBibles | null;
    visualStyle: unknown;
    locationRefImages: Record<string, string>; // name → path in ZIP
    // V2: Full wizard state for complete project restore
    wizardState?: {
        form: any;  // ConsoleFormState
        output: any;  // GeneratedOutput
        selectedConceptId: number | null;
        editorialSettings: any;  // EditorialSettings
        preferredDirectingStyle: string;
        currentStep: number;  // exact wizard step user was on
        storySection: string;  // which story tab was active
    };
    // V5: Full project-store data for complete round-trip
    projectData?: import('@/lib/schema').Project;
}

export interface StorytownFile {
    format: 'storytown';
    version: number;
    engineVersion: string;
    savedAt: string;
    project: StorytownProject;
}

/* ─── Helpers: data URL ↔ binary blob ─── */

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
    const response = await fetch(dataUrl);
    return response.blob();
}

/**
 * Detect image extension from blob.
 * Reads magic bytes first (reliable), falls back to MIME type.
 * Prevents `.plain` / `.octet-stream` extensions from unreliable MIME types.
 */
async function blobExtensionFromBytes(blob: Blob): Promise<string> {
    try {
        const header = await blob.slice(0, 12).arrayBuffer();
        const bytes = new Uint8Array(header);

        // JPEG: FF D8 FF
        if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return 'jpg';
        // PNG: 89 50 4E 47
        if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) return 'png';
        // WebP: RIFF....WEBP
        if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
            bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp';
        // GIF: GIF8
        if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'gif';
    } catch { /* fall through */ }

    // Fallback to MIME type, but reject non-image types
    const sub = blob.type.split('/')[1];
    if (sub === 'jpeg') return 'jpg';
    const imageExts = ['png', 'jpg', 'webp', 'gif', 'svg+xml', 'avif'];
    if (sub && imageExts.includes(sub)) return sub;

    // Default to jpg (most generated images are JPEG)
    return 'jpg';
}


/**
 * Detect file extension from any blob (image, video, audio, binary).
 * Used by the media bundling step to name files in the ZIP.
 */
function detectMediaExtension(blob: Blob): string {
    const mime = blob.type;
    // Video
    if (mime.includes('mp4') || mime.includes('x-m4v')) return 'mp4';
    if (mime.includes('webm')) return 'webm';
    if (mime.includes('quicktime')) return 'mov';
    // Audio
    if (mime.includes('mpeg') && mime.startsWith('audio')) return 'mp3';
    if (mime.includes('wav') || mime.includes('wave')) return 'wav';
    if (mime.includes('ogg')) return 'ogg';
    if (mime.includes('mp4') && mime.startsWith('audio')) return 'm4a';
    if (mime.includes('aac')) return 'aac';
    if (mime.includes('flac')) return 'flac';
    // Image
    if (mime.includes('png')) return 'png';
    if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
    if (mime.includes('webp')) return 'webp';
    if (mime.includes('gif')) return 'gif';
    // LUT / cube
    if (mime.includes('cube') || mime.includes('octet-stream')) return 'bin';
    // Fallback
    return 'bin';
}

/**
 * Fetch any URL (data:, blob:, http(s):) and return as a Blob.
 * Used to extract images from any source into the ZIP.
 */
async function fetchUrlToBlob(url: string): Promise<Blob> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to fetch ${url}: ${response.status}`);
    return response.blob();
}

/**
 * Extract all image URLs from bibles, convert to binary blobs,
 * store in ZIP under images/, and replace URLs with ZIP paths.
 */
async function extractBibleImages(
    bibles: ProductionBibles,
    _zip: JSZip,
    imgFolder: JSZip,
): Promise<ProductionBibles> {
    // Deep clone to avoid mutating store
    const clone: ProductionBibles = JSON.parse(JSON.stringify(bibles));
    let imgIdx = 0;

    async function storeImage(url: string | undefined, prefix: string): Promise<string | undefined> {
        if (!url || (!url.startsWith('data:') && !url.startsWith('blob:'))) return url;
        try {
            const blob = await dataUrlToBlob(url);
            const ext = await blobExtensionFromBytes(blob);
            const filename = `${prefix}_${imgIdx++}.${ext}`;
            imgFolder.file(filename, blob);
            return `images/${filename}`;
        } catch {
            console.warn(`[storytown] Failed to extract image: ${prefix}`);
            return url; // Keep original if extraction fails
        }
    }

    // Characters
    for (const char of clone.characters) {
        const safeName = char.name.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
        char.imageUrl = await storeImage(char.imageUrl, `char_${safeName}`);
        if (char.imageVariants) {
            for (let i = 0; i < char.imageVariants.length; i++) {
                char.imageVariants[i] = (await storeImage(char.imageVariants[i], `char_${safeName}_v${i}`)) || '';
            }
        }
    }

    // Locations
    for (const loc of clone.locations) {
        const safeName = loc.name.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
        loc.imageUrl = await storeImage(loc.imageUrl, `loc_${safeName}`);
        if (loc.imageVariants) {
            for (let i = 0; i < loc.imageVariants.length; i++) {
                loc.imageVariants[i] = (await storeImage(loc.imageVariants[i], `loc_${safeName}_v${i}`)) || '';
            }
        }
        // Location angles
        if (loc.angles) {
            for (const angle of loc.angles) {
                const angleSafe = angle.label.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
                angle.imageUrl = await storeImage(angle.imageUrl, `loc_${safeName}_angle_${angleSafe}`);
                if (angle.imageVariants) {
                    for (let i = 0; i < angle.imageVariants.length; i++) {
                        angle.imageVariants[i] = (await storeImage(angle.imageVariants[i], `loc_${safeName}_angle_${angleSafe}_v${i}`)) || '';
                    }
                }
            }
        }
    }

    // Objects
    for (const obj of clone.objects) {
        const safeName = obj.name.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
        obj.imageUrl = await storeImage(obj.imageUrl, `obj_${safeName}`);
        if (obj.imageVariants) {
            for (let i = 0; i < obj.imageVariants.length; i++) {
                obj.imageVariants[i] = (await storeImage(obj.imageVariants[i], `obj_${safeName}_v${i}`)) || '';
            }
        }
    }

    return clone;
}

/**
 * Restore all bible images from ZIP paths back to object URLs.
 */
async function restoreBibleImages(
    bibles: ProductionBibles,
    zip: JSZip,
): Promise<ProductionBibles> {
    const clone: ProductionBibles = JSON.parse(JSON.stringify(bibles));

    async function loadImage(path: string | undefined): Promise<string | undefined> {
        if (!path || !path.startsWith('images/')) return path;
        const file = zip.file(path);
        if (!file) return undefined;
        const blob = await file.async('blob');
        return URL.createObjectURL(blob);
    }

    for (const char of clone.characters) {
        char.imageUrl = await loadImage(char.imageUrl);
        if (char.imageVariants) {
            for (let i = 0; i < char.imageVariants.length; i++) {
                char.imageVariants[i] = (await loadImage(char.imageVariants[i])) || '';
            }
        }
    }

    for (const loc of clone.locations) {
        loc.imageUrl = await loadImage(loc.imageUrl);
        if (loc.imageVariants) {
            for (let i = 0; i < loc.imageVariants.length; i++) {
                loc.imageVariants[i] = (await loadImage(loc.imageVariants[i])) || '';
            }
        }
        if (loc.angles) {
            for (const angle of loc.angles) {
                angle.imageUrl = await loadImage(angle.imageUrl);
                if (angle.imageVariants) {
                    for (let i = 0; i < angle.imageVariants.length; i++) {
                        angle.imageVariants[i] = (await loadImage(angle.imageVariants[i])) || '';
                    }
                }
            }
        }
    }

    for (const obj of clone.objects) {
        obj.imageUrl = await loadImage(obj.imageUrl);
        if (obj.imageVariants) {
            for (let i = 0; i < obj.imageVariants.length; i++) {
                obj.imageVariants[i] = (await loadImage(obj.imageVariants[i])) || '';
            }
        }
    }

    return clone;
}

/* ═══════════════════════════════════════════════════════════════
   SAVE
   ═══════════════════════════════════════════════════════════════ */

/** What a .storytown export did (AD-E1): the file name, its size, and how it left the app.
 *  `cancelled` = the director closed the save window — nothing was saved. */
export interface StorytownExportResult {
    fileName: string;
    sizeBytes: number | null;
    via: 'save-window' | 'download' | 'cancelled';
}

/**
 * Export the open project as a .storytown file to the director's computer (and seal the
 * authorship record into it, inside saveStorytownProject). ONE action, TWO doors (AD-E1):
 * the File menu's "Export .storytown" and the AD's exportProject tool both call THIS.
 * Throws the real reason on failure.
 */
/** `onPicker` = told when the browser's "where to save" window opens / closes (the AD says "pick where to save it"). */
export interface ExportHooks { onPicker?: (state: 'open' | 'closed') => void }

export async function exportProjectFile(hooks: ExportHooks = {}): Promise<StorytownExportResult> {
    return saveStorytownProject({}, hooks);
}

export async function saveStorytownProject(
    locationRefImages: Record<string, string>, // name → data URL
    hooks: ExportHooks = {},
): Promise<StorytownExportResult> {
    // Slice 6: project-store is the sole SSoT
    const { useProjectStore } = await import('@/stores/project-store');
    const proj = useProjectStore.getState().project;
    const titleCard: StorytownTitleCard = {
        title: proj?.name || '',
        writtenBy: proj?.writtenBy || '',
        contact: '',
    };
    const pui = usePipelineUIStore.getState();
    const prodSettings: StorytownProdSettings = {
        format: proj?.platform || 'landscape',
        targetLength: String(pui.editorialSettings?.targetDuration || 30),
        directingStyle: pui.preferredDirectingStyle || 'classical',
        pacing: pui.editorialSettings?.pacing || proj?.pacing || 'moderate',
        genre: proj?.emotionalArc || 'drama',
    };
    // Step 1: Gather pure state
    const spStore = useScreenplayStore.getState();
    const lines = spStore.document?.lines || [];

    // Step 1b: Acquire save handle IMMEDIATELY while user activation is fresh.
    //   Chrome’s showSaveFilePicker requires a transient user gesture token
    //   that expires ~5s after click — ZIP building + media packing below
    //   can easily take 10+ seconds and exhaust it.
    const projectName = proj?.name || '';
    const conceptTitle = proj?.concepts?.find(c => c.id === proj.selectedConceptId)?.title || '';
    const skipNames = ['', 'untitled', 'untitled screenplay', 'new project'];
    const candidates = [
        titleCard.title,
        projectName,
        conceptTitle,
        spStore.document?.title,
    ].filter((n): n is string => !!n && !skipNames.includes(n.toLowerCase().trim()));
    const rawTitle = candidates[0] || 'Untitled Project';
    console.log('[storytown] filename candidates:', { titleCard: titleCard.title, projectName, conceptTitle, docTitle: spStore.document?.title, chosen: rawTitle });

    // Sanitize: keep letters, numbers, spaces, hyphens, underscores
    const safeName = rawTitle
        .replace(/[^a-zA-Z0-9\s_-]/g, '')
        .replace(/\s+/g, '_')
        .replace(/_+/g, '_')
        .trim() || 'Untitled_Project';

    let fileHandle: any = null;
    if ('showSaveFilePicker' in window) {
        hooks.onPicker?.('open');
        try {
            fileHandle = await (window as any).showSaveFilePicker({
                suggestedName: `${safeName}.storytown`,
                types: [{
                    description: 'Story Town Project',
                    accept: { 'application/zip': ['.storytown'] },
                }],
            });
        } catch (err: any) {
            if (err?.name === 'AbortError') {
                console.log('[storytown] Save cancelled by user');
                return { fileName: `${safeName}.storytown`, sizeBytes: null, via: 'cancelled' };
            }
            console.warn('[storytown] showSaveFilePicker failed, will use download fallback:', err);
        } finally {
            hooks.onPicker?.('closed');
        }
    }

    // Step 2: Build ZIP
    const zip = new JSZip();
    const imgFolder = zip.folder('images')!;

    // Get bibles from project-store (source of truth)
    let serializedBibles: ProductionBibles | null = null;
    let projectVisualStyle: unknown;
    try {
        const { useProjectStore } = await import('@/stores/project-store');
        const { bibleEntitiesToProductionBibles } = await import('@/lib/project-bible-adapter');
        const project = useProjectStore.getState().project;
        const entities = project?.bibleEntities;
        if (entities && entities.length > 0) {
            serializedBibles = bibleEntitiesToProductionBibles(entities);
        }
        projectVisualStyle = project?.visualStyle ?? null;
    } catch {
        // Fallback: try bible-store if project-store not available
        const bibleStore = useBibleStore.getState();
        serializedBibles = bibleStore.productionBibles;
        projectVisualStyle = bibleStore.visualStyle;
    }
    if (serializedBibles) {
        serializedBibles = await extractBibleImages(serializedBibles, zip, imgFolder);
    }

    // Step 4: Extract location ref images → binary in ZIP
    const locationRefPaths: Record<string, string> = {};
    for (const [locationName, dataUrl] of Object.entries(locationRefImages)) {
        if (!dataUrl || (!dataUrl.startsWith('data:') && !dataUrl.startsWith('blob:'))) {
            locationRefPaths[locationName] = dataUrl;
            continue;
        }
        try {
            const blob = await dataUrlToBlob(dataUrl);
            const ext = await blobExtensionFromBytes(blob);
            const safeName = locationName.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
            const filename = `locref_${safeName}.${ext}`;
            imgFolder.file(filename, blob);
            locationRefPaths[locationName] = `images/${filename}`;
        } catch {
            console.warn(`[storytown] Failed to extract locref image: ${locationName}`);
        }
    }

    // Step 5: Extract storyboard shot images into ZIP
    //   - Main shot images come from IndexedDB (image cache)
    //   - Sub-shot images come from concept.shots[].sequence[].imageUrl
    const shotsFolder = zip.folder('shots')!;
    // Slice 6: project-store concepts only — wizard-store decommissioned
    const output = proj?.concepts?.length
        ? { concepts: proj.concepts, validationResults: proj.validationResults ?? [] }
        : null;
    const outputClone = output ? JSON.parse(JSON.stringify(output)) : null;
    if (outputClone) {
        for (const concept of outputClone.concepts) {

            // 5a. Extract shot images from media-store (IndexedDB blobs)
            try {
                const { useProjectStore } = await import('@/stores/project-store');
                const project = useProjectStore.getState().project;
                if (project?.shotRows) {
                    for (let si = 0; si < project.shotRows.length; si++) {
                        const row = project.shotRows[si];
                        if (!row.media?.imageRef) continue;
                        try {
                            const url = await getMediaUrl(row.media.imageRef);
                            if (!url) continue;
                            const blob = await fetchUrlToBlob(url);
                            const ext = await blobExtensionFromBytes(blob);
                            const filename = `c${concept.id}_shot_${si}.${ext}`;
                            shotsFolder.file(filename, blob);
                            if (!outputClone._shotImagePaths) outputClone._shotImagePaths = {};
                            outputClone._shotImagePaths[`${concept.id}::${si}`] = `shots/${filename}`;
                            console.log(`[storytown] Packed shot image: ${filename}`);
                        } catch (err) {
                            console.warn(`[storytown] Failed to extract shot ${si} image:`, err);
                        }
                    }
                }
            } catch (e) {
                console.warn('[storytown] Failed to extract shot images from media-store:', e);
            }

            // 5b. Extract sub-shot images (sequence images)
            if (concept.shots) {
                for (let si = 0; si < concept.shots.length; si++) {
                    const shot = concept.shots[si];
                    if (shot.sequence) {
                        for (let ssi = 0; ssi < shot.sequence.length; ssi++) {
                            const sub = shot.sequence[ssi];
                            if (sub.imageUrl) {
                                try {
                                    const blob = await fetchUrlToBlob(sub.imageUrl);
                                    const ext = await blobExtensionFromBytes(blob);
                                    const filename = `c${concept.id}_shot_${si}_sub_${ssi}.${ext}`;
                                    shotsFolder.file(filename, blob);
                                    sub.imageUrl = `shots/${filename}`;
                                } catch (err) {
                                    console.warn(`[storytown] Failed to extract sub-shot ${si}.${ssi}:`, err);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Step 5c: Extract ALL media blobs from IndexedDB → media/ folder in ZIP
    //   This is the comprehensive media bundling step that makes .storytown
    //   fully portable. Every ShotRow, BibleEntity, and Scene media ref
    //   is fetched from IndexedDB and packed into the ZIP.
    const mediaFolder = zip.folder('media')!;
    const mediaManifest: Record<string, { zipPath: string; mimeType: string }> = {};
    let mediaPackedCount = 0;

    /**
     * Pack a single media key from IndexedDB into the ZIP.
     * Returns the zip path if successful, undefined otherwise.
     */
    async function packMediaBlob(mediaKey: string): Promise<string | undefined> {
        if (!mediaKey) return undefined;
        // Skip if already packed (dedup)
        if (mediaManifest[mediaKey]) return mediaManifest[mediaKey].zipPath;
        try {
            const blob = await getMedia(mediaKey);
            if (!blob) return undefined;
            // Sanitize key for filesystem: replace colons and slashes
            const safeKey = mediaKey.replace(/[:\/\\]/g, '__');
            // Detect extension from blob type
            const ext = detectMediaExtension(blob);
            const filename = `${safeKey}.${ext}`;
            mediaFolder.file(filename, blob);
            const zipPath = `media/${filename}`;
            mediaManifest[mediaKey] = { zipPath, mimeType: blob.type };
            mediaPackedCount++;
            return zipPath;
        } catch (err) {
            console.warn(`[storytown] Failed to pack media: ${mediaKey}`, err);
            return undefined;
        }
    }

    // 5c-i. Pack ALL ShotRow media refs
    try {
        const { useProjectStore } = await import('@/stores/project-store');
        const project = useProjectStore.getState().project;
        if (project?.shotRows) {
            for (const row of project.shotRows) {
                const m = row.media;
                if (!m) continue;
                // Pack every media ref type
                if (m.imageRef) await packMediaBlob(m.imageRef);
                if (m.thumbnailRef) await packMediaBlob(m.thumbnailRef);
                if (m.videoRef) await packMediaBlob(m.videoRef);
                if (m.audioRef) await packMediaBlob(m.audioRef);
                if (m.musicRef) await packMediaBlob(m.musicRef);
                if (m.sfxRef) await packMediaBlob(m.sfxRef);
                if (m.depthMapRef) await packMediaBlob(m.depthMapRef);
                if (m.maskRef) await packMediaBlob(m.maskRef);
                if (m.lutRef) await packMediaBlob(m.lutRef);
                // Image versions
                if (m.imageVersions) {
                    for (const vRef of m.imageVersions) {
                        if (vRef) await packMediaBlob(vRef);
                    }
                }
            }
        }

        // 5c-ii. Pack ALL BibleEntity media refs
        if (project?.bibleEntities) {
            for (const entity of project.bibleEntities) {
                const m = entity.media;
                if (!m) continue;
                if (m.imageRef) await packMediaBlob(m.imageRef);
                if (m.wardrobeRef) await packMediaBlob(m.wardrobeRef);
                if (m.turnaroundRef) await packMediaBlob(m.turnaroundRef);
                if (m.expressionSheetRef) await packMediaBlob(m.expressionSheetRef);
                if (m.panoramaRef) await packMediaBlob(m.panoramaRef);
                if (m.worldRef) await packMediaBlob(m.worldRef);
                if (m.colliderRef) await packMediaBlob(m.colliderRef);   // t_b58d8805: the 3D set's collision mesh
                if (m.referenceRef) await packMediaBlob(m.referenceRef);
                // t_fe6673ff: a location's 4 side pictures
                if (m.sideRefs) for (const sRef of Object.values(m.sideRefs)) if (sRef) await packMediaBlob(sRef);
                // t_a47c5f86: a location's Reference Photos (moved here from the Writer's Room)
                if (m.locationRefs) for (const lRef of m.locationRefs) if (lRef && !/^(data:|blob:|https?:)/.test(lRef)) await packMediaBlob(lRef);
                if (m.versions) {
                    for (const vRef of m.versions) {
                        if (vRef) await packMediaBlob(vRef);
                    }
                }
            }
        }

        // 5c-iii. Pack ALL Scene media refs
        if (project?.scenes) {
            for (const scene of project.scenes) {
                const m = scene.media;
                if (!m) continue;
                if (m.establishingRef) await packMediaBlob(m.establishingRef);
                if (m.moodBoardRef) await packMediaBlob(m.moodBoardRef);
                if (m.soundtrackRef) await packMediaBlob(m.soundtrackRef);
                if (m.ambientRef) await packMediaBlob(m.ambientRef);
                if (m.voiceoverRef) await packMediaBlob(m.voiceoverRef);
            }
        }

        // 5c-iv. Pack ALL Bin asset media refs
        //   The Bin stores imported/generated media under mediaKey in IndexedDB.
        //   These must be packed so the Bin survives cross-origin import.
        try {
            const { useProjectStore } = await import('@/stores/project-store');
            const binAssets = useProjectStore.getState().project?.binAssets || [];
            for (const asset of binAssets) {
                if (asset.mediaKey) await packMediaBlob(asset.mediaKey);
            }
            console.log(`[storytown] Packed ${binAssets.length} Bin assets`);
        } catch (e) {
            console.warn('[storytown] Failed to pack Bin assets:', e);
        }

        console.log(`[storytown] Packed ${mediaPackedCount} media blobs into ZIP`);
    } catch (e) {
        console.warn('[storytown] Failed to extract media blobs from project-store:', e);
    }

    // Write the media manifest
    zip.file('media-manifest.json', JSON.stringify(mediaManifest, null, 2));

    // Write bin-assets.json — preserves asset metadata, folders, and layout
    try {
        const { useProjectStore } = await import('@/stores/project-store');
        const proj = useProjectStore.getState().project;
        zip.file('bin-assets.json', JSON.stringify({
            assets: proj?.binAssets || [],
            folders: proj?.binFolders || [],
        }, null, 2));
    } catch { /* non-fatal */ }

    // Step 6: Capture legacy wizardState for backward-compat ZIP round-trip
    // Slice 6: all values sourced from project-store + pipeline-ui-store (wizard-store decommissioned)
    const pipelineUI = usePipelineUIStore.getState();
    const wizardState = {
        form: {
            anchor: {
                projectName: proj?.name || '',
                storyVision: proj?.storyVision || '',
                storyWorld: proj?.storyWorld || '',
                sequenceMode: proj?.sequenceMode || 'narrative',
                emotionalArc: proj?.emotionalArc || '',
            },
            production: {
                platform: proj?.platform || 'landscape',
            },
        },
        output: outputClone,
        selectedConceptId: proj?.selectedConceptId ?? null,
        editorialSettings: pipelineUI.editorialSettings,
        preferredDirectingStyle: pipelineUI.preferredDirectingStyle,
        currentStep: 0,
        storySection: 'story',
    };

    // Step 7: Build project.json — include full Project data for round-trip
    let fullProjectData: import('@/lib/schema').Project | undefined;
    try {
        const { useProjectStore } = await import('@/stores/project-store');
        const proj = useProjectStore.getState().project;
        if (proj) {
            // Deep clone to avoid mutating the store; strip runtime-only fields
            fullProjectData = JSON.parse(JSON.stringify(proj));
        }
    } catch { /* project-store not available */ }

    const fileData: StorytownFile = {
        format: 'storytown',
        version: STORYTOWN_VERSION,
        engineVersion: ENGINE_VERSION,
        savedAt: new Date().toISOString(),
        project: {
            titleCard,
            prodSettings,
            screenplay: { lines },
            bibles: serializedBibles || null,
            visualStyle: projectVisualStyle,
            locationRefImages: locationRefPaths,
            wizardState,
            projectData: fullProjectData,
        },
    };

    const projectJson = JSON.stringify(fileData, null, 2);
    zip.file('project.json', projectJson);

    // Step 7b: the creator's authorship record (sealed for this export) → authorship/ (spec §9). Failure → Bell.
    {
        const { addAuthorshipToExport } = await import('@/hooks/use-authorship-capture');
        await addAuthorshipToExport(zip, proj?.id, projectJson);
    }

    // Step 8: Generate ZIP blob
    const content = await zip.generateAsync({ type: 'blob' });

    // Warn if file is very large
    const sizeMB = content.size / (1024 * 1024);
    if (sizeMB > 20) {
        console.warn(`[storytown] Project file is ${sizeMB.toFixed(1)} MB — may be slow to load`);
    }

    // Write to pre-acquired file handle, or fall back to anchor download
    if (fileHandle) {
        const writable = await fileHandle.createWritable();
        await writable.write(content);
        await writable.close();
        console.log(`[storytown] Saved project via File System API: ${safeName}.storytown (${sizeMB.toFixed(1)} MB)`);
    } else {
        downloadViaAnchor(content, `${safeName}.storytown`);
    }

    console.log(`[storytown] Saved project: ${safeName}.storytown (${sizeMB.toFixed(1)} MB)`);

    // ── Scene Library Writer (non-blocking) ──
    // Save confirmed scenes to the growing library for KGFLM beat enrichment.
    // Runs async — doesn't block the save operation.
    writeToSceneLibrary(proj).catch(err => {
        console.warn('[storytown] Scene library write failed (non-blocking):', err);
    });

    // (Removed 2026-10-15: syncProjectToCloud inserted a NEW id-less row in Supabase
    // `projects` on every .storytown save. The project store already saves the real
    // project (with its id) to the cloud; the companion app reads those rows.)

    return { fileName: `${safeName}.storytown`, sizeBytes: content.size, via: fileHandle ? 'save-window' : 'download' };
}

/** Classic download fallback — creates an anchor element and clicks it */
function downloadViaAnchor(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

/* ─── Scene Library Writer ─── */

/**
 * Extract scenes from the selected concept and save to the scene library.
 * Called asynchronously after .storytown save — non-blocking.
 *
 * Only saves scenes that have classified beat types (confirmed by the pipeline).
 * Embeds via StoryEmb sidecar if available; saves without embeddings if not.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function writeToSceneLibrary(proj: any): Promise<void> {
    if (!proj?.concepts?.length) return;
    const concept = proj.concepts.find(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (c: any) => c.id === proj.selectedConceptId
    ) || proj.concepts[0];
    if (!concept?.scenes?.length) return;

    let projectName: string;
    try {
        const { useProjectStore } = await import('@/stores/project-store');
        projectName = useProjectStore.getState().project?.name || 'default';
    } catch {
        projectName = 'default';
    }
    const showId = projectName;
    const beatSheet = concept.beatSheet || [];

    // Build LibraryScene entries for scenes with classified beats
    const entries: LibraryScene[] = [];

    for (const scene of concept.scenes) {
        // Only save scenes where at least one beat has a classifiedBeatType
        const classifiedBeats = (scene.beats || []).filter(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (b: any) => b.classifiedBeatType
        );
        if (classifiedBeats.length === 0) continue;

        // Quality gate: skip low-confidence classifications
        const bestConfidence = Math.max(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            ...classifiedBeats.map((b: any) => b.classificationConfidence ?? 0)
        );
        if (bestConfidence < MIN_CONFIDENCE_THRESHOLD) {
            console.log(`[Scene Library] Skipping scene ${scene.id} — confidence ${bestConfidence.toFixed(2)} < ${MIN_CONFIDENCE_THRESHOLD}`);
            continue;
        }

        // Find linked beat sheet entry for richer fingerprint
        const linkedBeatRef = scene.beatRefs?.[0];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const beatEntry = linkedBeatRef ? beatSheet.find((b: any) => b.id === linkedBeatRef) : null;

        const fingerprint = buildFingerprint(scene, beatEntry || undefined);
        if (!fingerprint) continue;

        entries.push({
            id: `${showId}::${scene.id}`, // deterministic ID for upsert
            showId,
            sceneId: scene.id,
            fingerprint,
            beatType: classifiedBeats[0].classifiedBeatType,
            dramaticPurpose: scene.dramaticPurpose || '',
            emotionalTone: scene.emotionalTone || '',
            summary: scene.summary || '',
            want: beatEntry?.want || '',
            action: beatEntry?.action || classifiedBeats[0]?.action || '',
            outcome: beatEntry?.outcome || '',
            embedding: null, // will be filled below if sidecar is available
            confidence: bestConfidence,
            userVerified: false, // auto-saved entries start unverified
            projectName,
            createdAt: new Date().toISOString(),
        });
    }

    if (entries.length === 0) {
        console.log('[Scene Library] No classified scenes to save');
        return;
    }

    // Try to embed via StoryEmb sidecar
    const sidecarUp = await isStoryEmbAvailable();
    if (sidecarUp) {
        const fingerprints = entries.map(e => e.fingerprint);
        const embeddings = await embedScenesBatch(fingerprints);
        if (embeddings) {
            for (let i = 0; i < entries.length; i++) {
                entries[i].embedding = embeddings[i] || null;
            }
            console.log(`[Scene Library] Embedded ${embeddings.length} scenes via StoryEmb`);
        }
    } else {
        console.log('[Scene Library] StoryEmb sidecar not available — saving without embeddings');
    }

    await saveScenesToLibrary(entries);
    console.log(`[Scene Library] Saved ${entries.length} scenes for show "${showId}"`);
}

/* ═══════════════════════════════════════════════════════════════
   LOAD
   ═══════════════════════════════════════════════════════════════ */

export interface LoadedProject {
    titleCard: StorytownTitleCard;
    prodSettings: StorytownProdSettings;
    bibles: ProductionBibles | null;
    visualStyle: unknown;
    screenplay: { lines: unknown[] };
    locationRefImages: Record<string, string>; // name → object URL
    wizardState?: StorytownProject['wizardState'];
    /** Full Project data — scenes, shotRows, bibleEntities, etc. */
    projectData?: import('@/lib/schema').Project;
    /** The creator's authorship record inside the file (unchecked). The caller hands it to joinAuthorshipRecord()
     *  AFTER its own hydration, so it joins the project the work landed in (Import starts a new project). */
    authorship?: { record: import('@/lib/authorship/app/record-files').FileRecord; fileName: string } | null;
}

export async function loadStorytownProject(file: File): Promise<LoadedProject> {
    // Stage 1: Open ZIP
    const zip = await JSZip.loadAsync(file);
    const projectFile = zip.file('project.json');
    if (!projectFile) {
        throw new Error('Invalid .storytown file: missing project.json');
    }

    const projectJSON = await projectFile.async('string');
    const data = JSON.parse(projectJSON);

    // Stage 2: Validate
    if (!data || data.format !== 'storytown') {
        throw new Error('Not a valid Storytown project file.');
    }

    // Version switching — support backward compat
    switch (data.version) {
        case 1:
        case 2:
        case 3:
        case 4:
            break;
        default:
            throw new Error(`Unsupported project version: ${data.version}. This app supports versions 1-4.`);
    }

    if (!data.project) {
        throw new Error('Invalid project file: missing project data.');
    }

    const project = data.project as StorytownProject;

    // Stage 3: Restore images from ZIP

    // 3a. Bible images
    let restoredBibles = project.bibles;
    if (restoredBibles) {
        restoredBibles = await restoreBibleImages(restoredBibles, zip);
    }

    // 3b. Location ref images
    const restoredLocRefImages: Record<string, string> = {};
    if (project.locationRefImages) {
        for (const [locationName, imagePath] of Object.entries(project.locationRefImages)) {
            if (imagePath.startsWith('images/')) {
                const imgFile = zip.file(imagePath);
                if (imgFile) {
                    const imgBlob = await imgFile.async('blob');
                    restoredLocRefImages[locationName] = URL.createObjectURL(imgBlob);
                }
            } else {
                restoredLocRefImages[locationName] = imagePath;
            }
        }
    }

    // 3c. Restore storyboard shot images from ZIP → IndexedDB + sub-shot imageUrls
    // Prefer projectData concepts; fall back to wizardState.output for legacy ZIPs
    const wsOutput = (project.projectData?.concepts?.length
        ? { concepts: project.projectData.concepts, _shotImagePaths: undefined }
        : project.wizardState?.output) as any;
    if (wsOutput) {
        const shotImagePaths = wsOutput._shotImagePaths as Record<string, string> | undefined;

        for (const concept of (wsOutput.concepts || [])) {

            // 3c-i. (removed 2026-10-08) This used to write each packed shot image again under
            // `shot-img:imported:shot-N` — a name nothing ever reads and that belongs to no project.
            // Stage 4 (media-manifest.json) already restores every shot image under its REAL key,
            // so this was a pure duplicate write. The shots/ folder stays in the ZIP for old readers.
            void shotImagePaths;

            // 3c-ii. Restore sub-shot images (sequence images) from ZIP → object URLs
            if (concept.shots) {
                for (const shot of concept.shots) {
                    if (shot.sequence) {
                        for (const sub of shot.sequence) {
                            if (sub.imageUrl && sub.imageUrl.startsWith('shots/')) {
                                const subFile = zip.file(sub.imageUrl);
                                if (subFile) {
                                    const blob = await subFile.async('blob');
                                    sub.imageUrl = URL.createObjectURL(blob);
                                }
                            }
                        }
                    }
                }
            }
        }

        // Clean up the sidecar field so it doesn't leak into the store
        delete wsOutput._shotImagePaths;
    }

    // Stage 4: Restore ALL media blobs from media-manifest.json → IndexedDB
    //   V4+ files contain a media/ folder with every generated video, audio,
    //   image, and auxiliary blob. This stage unpacks them back into media-store
    //   so the project works exactly as it did on the original browser.
    const manifestFile = zip.file('media-manifest.json');
    if (manifestFile) {
        try {
            const manifestJSON = await manifestFile.async('string');
            const manifest: Record<string, { zipPath: string; mimeType: string }> = JSON.parse(manifestJSON);
            const entries = Object.entries(manifest);
            let restoredCount = 0;

            for (const [mediaKey, { zipPath, mimeType }] of entries) {
                const mediaFile = zip.file(zipPath);
                if (!mediaFile) {
                    console.warn(`[storytown] Manifest references missing file: ${zipPath}`);
                    continue;
                }
                try {
                    const rawBlob = await mediaFile.async('blob');
                    // Re-create blob with correct MIME type (ZIP may lose it)
                    const typedBlob = mimeType ? new Blob([rawBlob], { type: mimeType }) : rawBlob;
                    await putMedia(mediaKey, typedBlob);
                    restoredCount++;
                } catch (err) {
                    console.warn(`[storytown] Failed to restore media: ${mediaKey}`, err);
                }
            }

            console.log(`[storytown] Restored ${restoredCount}/${entries.length} media blobs to IndexedDB`);
        } catch (err) {
            console.warn('[storytown] Failed to parse media manifest:', err);
        }
    }

    // Stage 5: Restore Bin assets and folders from ZIP
    // The creator's authorship record that came with the file — read here, joined by the caller (joinAuthorshipRecord).
    let authorship: LoadedProject['authorship'] = null;
    try {
        const { readRecordFromZip } = await import('@/lib/authorship/app/record-files');
        const record = await readRecordFromZip(zip as unknown as import('@/lib/authorship/app/record-files').ZipLike);
        if (record) authorship = { record, fileName: file.name };
    } catch (err) {
        const { useErrorLogStore } = await import('@/stores/error-log-store');
        useErrorLogStore.getState().log(`The authorship record in ${file.name} couldn't be read`, (err as Error).message, 'Authorship', 'error');
    }

    const binAssetsFile = zip.file('bin-assets.json');
    if (binAssetsFile) {
        try {
            const binJSON = await binAssetsFile.async('string');
            const binData = JSON.parse(binJSON);
            const { useProjectStore } = await import('@/stores/project-store');
            const store = useProjectStore.getState();
            // Merge assets — addBinAsset is idempotent (skips duplicates by id)
            if (binData.assets?.length) {
                for (const asset of binData.assets) {
                    store.addBinAsset(asset);
                }
            }
            if (binData.folders?.length) {
                for (const folder of binData.folders) {
                    store.addBinFolder(folder);
                }
            }
            console.log(`[storytown] Restored ${binData.assets?.length || 0} Bin assets, ${binData.folders?.length || 0} folders`);
        } catch (err) {
            console.warn('[storytown] Failed to restore Bin assets:', err);
        }
    }

    return {
        titleCard: project.titleCard,
        prodSettings: project.prodSettings,
        bibles: restoredBibles,
        visualStyle: project.visualStyle,
        screenplay: project.screenplay,
        locationRefImages: restoredLocRefImages,
        wizardState: project.wizardState,
        projectData: project.projectData,
        authorship,
    };
}

/**
 * Opens a file picker for .storytown files and returns the loaded project.
 * Returns null if user cancels.
 */
export function openStorytownFilePicker(): Promise<LoadedProject | null> {
    return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.storytown';
        input.onchange = async (e) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (!file) {
                resolve(null);
                return;
            }
            try {
                const project = await loadStorytownProject(file);
                resolve(project);
            } catch (err) {
                console.error('[storytown] Failed to load project:', err);
                toast.error(err instanceof Error ? err.message : 'Failed to load project file.');
                resolve(null);
            }
        };
        input.click();
    });
}
