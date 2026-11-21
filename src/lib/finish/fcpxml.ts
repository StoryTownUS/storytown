/* ═══════════════════════════════════════════════════════════════
   Finish — FCPXML Export
   
   Generates Final Cut Pro XML (FCPXML v1.11) from a FinishSequence.
   
   This is the professional handoff path:
     FinishSequence → FCPXML → import into DaVinci Resolve / FCP

   Audio placement: each shot's dialogue/ambient/music is placed
   ON THE TIMELINE as connected clips (negative lanes) attached to
   its video clip, with audio roles (dialogue / effects / music) so
   NLEs route them to the right tracks. Audio aligns with the video
   clip's visible start and runs its effective duration.

   Names: all clip/asset names come from the canonical shot label
   map (shot-label.ts) threaded through FinishClipData.label.

   Limitations:
     - Media paths are relative ZIP paths (or blob URLs without a
       urlMap) — editor may need to relink
     - No transitions (Phase 5)
     - No overlays/captions in FCPXML (Phase 5)
   ═══════════════════════════════════════════════════════════════ */

import type { FinishSequence, FinishClipData } from './sequence-engine';

const FCPXML_VERSION = '1.11';
const FRAME_DURATION = '1/30s'; // 30fps

/**
 * Convert seconds to FCPXML frame-based time string.
 * FCPXML uses rational time: "900/30s" for 30 seconds at 30fps.
 */
function toFcpTime(seconds: number, fps: number = 30): string {
    const frames = Math.round(seconds * fps);
    return `${frames}/${fps}s`;
}

/**
 * Escape XML special characters.
 */
function escapeXml(str: string): string {
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

/**
 * Generate a unique ID for FCPXML elements.
 */
function fcpId(prefix: string, index: number): string {
    return `${prefix}_${index + 1}`;
}

/**
 * Generate FCPXML document from a FinishSequence.
 * 
 * @param sequence - The assembled FinishSequence
 * @param projectName - Name to use in the FCPXML project
 * @param urlMap - Optional mapping of blob URLs → relative file paths (e.g. 'Media/Shot_1_video.mp4')
 * @returns Complete FCPXML string ready for download
 */
export function generateFcpxml(
    sequence: FinishSequence,
    projectName: string,
    urlMap?: Map<string, string>,
): string {
    const fps = sequence.fps || 30;
    const totalDuration = toFcpTime(sequence.totalDurationSec, fps);

    /** Remap a blob URL to a relative path if urlMap is provided */
    const remap = (url: string): string => urlMap?.get(url) || url;

    /** Canonical display name for a clip — naming law: from the ONE label map */
    const clipName = (clip: FinishClipData, i: number): string =>
        clip.label || clip.beatLabel || `${i + 1}`;

    // Build resources (media references).
    // Generated video files carry their own EMBEDDED audio — declare it
    // (hasAudio + audioSources/audioChannels) or NLEs import picture only.
    // Promoted stills have no audio track.
    const resources = sequence.clips.map((clip, i) => {
        const id = fcpId('r', i);
        const duration = toFcpTime(clip.effectiveDuration, fps);
        const audioAttrs = clip.isStill ? '' : ' hasAudio="1" audioSources="1" audioChannels="2"';
        return `        <asset id="${id}" name="${escapeXml(clipName(clip, i))}" start="0s" duration="${duration}" hasVideo="1"${audioAttrs}>
            <media-rep kind="original-media" src="${escapeXml(remap(clip.videoSrc))}"/>
        </asset>`;
    });

    // Build audio resources (separate assets for dialogue/ambient/music),
    // tracking each clip's audio resource ids so the spine can place them.
    interface ClipAudioRefs {
        dialogue?: string;
        ambient?: string;
        music?: string;
    }
    const audioResources: string[] = [];
    const clipAudioRefs: ClipAudioRefs[] = [];
    let audioResourceIndex = sequence.clips.length;

    sequence.clips.forEach((clip, clipIdx) => {
        const clipLabel = clipName(clip, clipIdx);
        const refs: ClipAudioRefs = {};

        const addAudioAsset = (src: string, kind: string): string => {
            const id = fcpId('r', audioResourceIndex++);
            const name = escapeXml(`${clipLabel} ${kind}`);
            audioResources.push(
                `        <asset id="${id}" name="${name}" start="0s" duration="${toFcpTime(clip.effectiveDuration, fps)}" hasAudio="1">
            <media-rep kind="original-media" src="${escapeXml(remap(src))}"/>
        </asset>`
            );
            return id;
        };

        if (clip.dialogueSrc) refs.dialogue = addAudioAsset(clip.dialogueSrc, 'Dialogue');
        if (clip.ambientSrc) refs.ambient = addAudioAsset(clip.ambientSrc, 'Ambient');
        if (clip.musicSrc) refs.music = addAudioAsset(clip.musicSrc, 'Music');

        clipAudioRefs.push(refs);
    });

    // Scene-level audio assets (ambience / soundtrack / scene VO) —
    // one asset per track per scene, spanning the scene's duration.
    interface SceneAudioAssetRefs {
        ambient?: string;
        music?: string;
        voiceover?: string;
    }
    const sceneAudioAssets = new Map<string, SceneAudioAssetRefs>();
    for (const span of sequence.sceneAudio ?? []) {
        const refs: SceneAudioAssetRefs = {};
        const addSceneAsset = (src: string, kind: string): string => {
            const id = fcpId('r', audioResourceIndex++);
            audioResources.push(
                `        <asset id="${id}" name="${escapeXml(`${span.sceneLabel} ${kind}`)}" start="0s" duration="${toFcpTime(span.duration, fps)}" hasAudio="1">
            <media-rep kind="original-media" src="${escapeXml(remap(src))}"/>
        </asset>`
            );
            return id;
        };
        if (span.ambientSrc) refs.ambient = addSceneAsset(span.ambientSrc, 'Ambience');
        if (span.musicSrc) refs.music = addSceneAsset(span.musicSrc, 'Music');
        if (span.voiceoverSrc) refs.voiceover = addSceneAsset(span.voiceoverSrc, 'VO');
        sceneAudioAssets.set(span.sceneId, refs);
    }

    // Build storyline clips — audio rides INSIDE each video clip as
    // connected clips on negative lanes, so it lands ON the timeline
    // (not just in the media pool). Offsets of connected clips are in
    // the parent clip's local time: aligning with the parent's `start`
    // makes audio begin exactly at the clip's first visible frame.
    const storylineClips = sequence.clips.map((clip, i) => {
        const offset = toFcpTime(clip.globalStart, fps);
        const duration = toFcpTime(clip.effectiveDuration, fps);
        const start = toFcpTime(clip.trimIn, fps);
        const ref = fcpId('r', i);
        const label = clipName(clip, i);
        const audio = clipAudioRefs[i] ?? {};

        // Scene heading as marker
        const marker = clip.isFirstInScene
            ? `\n                <marker start="${offset}" duration="${FRAME_DURATION}" value="${escapeXml(clip.sceneHeading)}"/>`
            : '';

        const connectedAudio: string[] = [];
        const addConnected = (assetRef: string, lane: number, kind: string, role: string) => {
            connectedAudio.push(
                `\n                <asset-clip ref="${assetRef}" lane="${lane}" offset="${start}" name="${escapeXml(`${label} ${kind}`)}" start="0s" duration="${duration}" audioRole="${role}"/>`
            );
        };
        if (audio.dialogue) addConnected(audio.dialogue, -1, 'Dialogue', 'dialogue');
        if (audio.ambient) addConnected(audio.ambient, -2, 'Ambient', 'effects');
        if (audio.music) addConnected(audio.music, -3, 'Music', 'music');

        // Scene-level audio rides on the FIRST clip of its scene and spans
        // the whole scene (connected clips may overhang their parent).
        if (clip.isFirstInScene) {
            const span = (sequence.sceneAudio ?? []).find(s => s.sceneId === clip.sceneId);
            const sceneRefs = sceneAudioAssets.get(clip.sceneId);
            if (span && sceneRefs) {
                const spanDuration = toFcpTime(span.duration, fps);
                const addSceneConnected = (assetRef: string, lane: number, kind: string, role: string) => {
                    connectedAudio.push(
                        `\n                <asset-clip ref="${assetRef}" lane="${lane}" offset="${start}" name="${escapeXml(`${span.sceneLabel} ${kind}`)}" start="0s" duration="${spanDuration}" audioRole="${role}"/>`
                    );
                };
                if (sceneRefs.ambient) addSceneConnected(sceneRefs.ambient, -4, 'Ambience', 'effects');
                if (sceneRefs.music) addSceneConnected(sceneRefs.music, -5, 'Music', 'music');
                if (sceneRefs.voiceover) addSceneConnected(sceneRefs.voiceover, -6, 'VO', 'dialogue');
            }
        }

        return `            <asset-clip ref="${ref}" offset="${offset}" name="${escapeXml(label)}" start="${start}" duration="${duration}">${marker}${connectedAudio.join('')}
            </asset-clip>`;
    });

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="${FCPXML_VERSION}">
    <resources>
        <format id="r0" name="FFVideoFormat1080p${fps}" frameDuration="${FRAME_DURATION}" width="1920" height="1080"/>
${resources.join('\n')}
${audioResources.join('\n')}
    </resources>
    <library>
        <event name="${escapeXml(projectName)}">
            <project name="${escapeXml(projectName)}" uid="${crypto.randomUUID()}">
                <sequence format="r0" duration="${totalDuration}" tcStart="0s" tcFormat="NDF">
                    <spine>
${storylineClips.join('\n')}
                    </spine>
                </sequence>
            </project>
        </event>
    </library>
</fcpxml>`;

    return xml;
}

/**
 * Download FCPXML as a file.
 */
export function downloadFcpxml(sequence: FinishSequence, projectName: string): void {
    const xml = generateFcpxml(sequence, projectName);
    const blob = new Blob([xml], { type: 'application/xml' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectName.replace(/[^a-zA-Z0-9_-]/g, '_')}.fcpxml`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    setTimeout(() => URL.revokeObjectURL(url), 5000);
}
