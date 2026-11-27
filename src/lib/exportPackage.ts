/* ─── Story Town — Publish Package Export ─── */
/* Bundles everything into a structured ZIP for NLE handoff */

import JSZip from 'jszip';
import { Shot, GeneratedConcept } from './types';
import { ShotImageState, ShotVideoState } from './imageTypes';

interface ExportPackageOptions {
    conceptTitle: string;
    concept: GeneratedConcept;
    shotList: Shot[];
    shotStates: ShotImageState[];
    videoStates?: ShotVideoState[];
    platform: string;
    municipalityName?: string;
    messageType?: string;
    createdAt?: string;
}

/**
 * Fetch a URL and return it as a Blob (works for base64 data URLs and http URLs).
 */
async function fetchAsBlob(url: string): Promise<Blob> {
    const res = await fetch(url);
    return res.blob();
}

/**
 * Build and download a complete project package as a ZIP file.
 *
 * Folder structure:
 * /project-name/
 * ├── images/
 * │   ├── shot_01_medium_eye-level.png
 * │   ├── shot_02_wide_low-angle.png
 * │   └── ...
 * ├── videos/
 * │   ├── shot_01.mp4
 * │   └── ...
 * ├── script.txt
 * ├── captions.txt
 * ├── shot-list.json
 * ├── screenplay.txt
 * └── metadata.json
 */
export async function exportPackage(
    options: ExportPackageOptions,
    onProgress?: (percent: number, label: string) => void,
): Promise<void> {
    const {
        conceptTitle,
        concept,
        shotList,
        shotStates,
        videoStates,
        platform,
        municipalityName,
        messageType,
        createdAt,
    } = options;

    const zip = new JSZip();
    const slug = conceptTitle.replace(/\s+/g, '_').toLowerCase();
    const root = zip.folder(slug)!;

    let completed = 0;
    const totalItems = shotStates.filter(s => s.image?.url).length
        + (videoStates?.filter(v => v?.videoUrl).length || 0)
        + 4; // script, captions, shot list, metadata

    const advance = (label: string) => {
        completed++;
        onProgress?.(Math.round((completed / totalItems) * 100), label);
    };

    // ─── Images ───
    const imgFolder = root.folder('images')!;
    for (let i = 0; i < shotStates.length; i++) {
        const state = shotStates[i];
        if (!state?.image?.url) continue;

        const shot = shotList[i];
        const lock = shot?.grammarLock;
        const framingLabel = lock?.framing || 'medium';
        const angleLabel = lock?.angle || 'eye-level';
        const filename = `shot_${String(i + 1).padStart(2, '0')}_${framingLabel}_${angleLabel}.png`;

        try {
            const blob = await fetchAsBlob(state.image.url);
            imgFolder.file(filename, blob);
            advance(`Image ${i + 1}`);
        } catch {
            advance(`Image ${i + 1} (skipped)`);
        }
    }

    // ─── Videos ───
    if (videoStates && videoStates.length > 0) {
        const vidFolder = root.folder('videos')!;
        for (let i = 0; i < videoStates.length; i++) {
            const vState = videoStates[i];
            if (!vState?.videoUrl) continue;

            const filename = `shot_${String(i + 1).padStart(2, '0')}.mp4`;
            try {
                const blob = await fetchAsBlob(vState.videoUrl);
                vidFolder.file(filename, blob);
                advance(`Video ${i + 1}`);
            } catch {
                advance(`Video ${i + 1} (skipped)`);
            }
        }
    }

    // ─── Script ───
    if (concept.script) {
        root.file('script.txt', concept.script);
        advance('Script');
    }

    // ─── Captions ───
    if (concept.captions) {
        root.file('captions.txt', concept.captions);
        advance('Captions');
    }

    // ─── Screenplay ───
    if (concept.screenplay) {
        root.file('screenplay.txt', concept.screenplay);
    }

    // ─── Shot List (structured JSON for NLE import) ───
    const shotListExport = shotList.map((shot, i) => ({
        shotNumber: i + 1,
        action: shot.action,
        subjectDescription: shot.subjectDescription,
        setting: shot.setting,
        emotion: shot.emotion,
        suggestedDuration: shot.durationSeconds,
        beatRef: shot.beatLabel,
        visualPrompt: shot.visualPrompt,
        grammarLock: shot.grammarLock,
        promptUsed: shotStates[i]?.image?.promptUsed,
        status: shotStates[i]?.status,
    }));
    root.file('shot-list.json', JSON.stringify(shotListExport, null, 2));
    advance('Shot list');

    // ─── Metadata ───
    const metadata = {
        projectName: conceptTitle,
        exportedAt: new Date().toISOString(),
        createdAt: createdAt || new Date().toISOString(),
        platform,
        municipality: municipalityName || 'Unknown',
        messageType: messageType || 'community-event',
        totalShots: shotList.length,
        totalDuration: shotList.reduce((sum, s) => sum + s.durationSeconds, 0),
        structure: concept.structureUsed,
        cta: concept.cta,
        disclaimer: concept.disclaimer,
        imagesGenerated: shotStates.filter(s => s.image?.url).length,
        videosGenerated: videoStates?.filter(v => v?.videoUrl).length || 0,
        storyTownVersion: '1.0.0',
    };
    root.file('metadata.json', JSON.stringify(metadata, null, 2));
    advance('Metadata');

    // ─── Generate ZIP and download ───
    onProgress?.(95, 'Compressing...');
    const blob = await zip.generateAsync({ type: 'blob' });

    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${slug}_package.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);

    onProgress?.(100, 'Done!');
}
