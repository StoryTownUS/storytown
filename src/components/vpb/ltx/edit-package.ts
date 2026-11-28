'use client';
/* ═══════════════════════════════════════════════════════════════
   Story Town — the Premiere / DaVinci package (H-RUN-52, owner 2026-11-11:
   "real file names and real locations, not wiggly lines").

   ONE export, every door: the Export window's "Package" button, File → Export for Premiere / DaVinci,
   the AD's exportTimeline (package / fcp7-xml) → `exportEditPackage`; the wizard's Finish step → `savePackage`
   with `packageClipsFromFinish`. All end in `savePackage` → `buildEditPackage`.

   It writes ONE zip:
     <Project>_<Timeline>/
       <Timeline>.xml      Premiere's own XML (xmeml v4) — also opens in DaVinci
       <Timeline>.fcpxml   FCPXML 1.10 — DaVinci / Final Cut
       media/S01_1A_V_take3.mp4, S01_SB_voice_take2.mp3 …  every clip / sound / picture the cut uses, bytes from
                                     the media vault, named scene + shot + kind + take (H-RUN-111, never prompt words)
       media/S01_1A_V_take3_EXR/frame_00000.exr …  SDR to HDR takes: the 16-bit ACEScg EXR frames (the colour/VFX
                                     file, unzipped from the take's EXR zip); the cut plays the HLG preview next to it
   Both editing files point at the media by RELATIVE path (./media/…) and count frames at the
   project frame rate; each file's length is read from the real media, never the cut's rounded seconds.
   `buildEditPackage` is pure apart from its deps (tested: src/__tests__/export-real-files.test.ts).
   ═══════════════════════════════════════════════════════════════ */

import { MASTER_KEY, EXR_KEY, MERGE_RECIPE_KEY } from '@/lib/ltx-gpu-tools';
import type { MergeRecipe } from './merge-card-run';
import JSZip from 'jszip';
import type { Asset, TimelineClip, Track } from '@ltx-editor/types/project-model';
import { selectClipPathFromAssets } from '@ltx-editor/views/editor/editor-selectors';
import { liveMediaKeyFor } from './ltx-persist';
import { shownVersionNumber, type Segment } from '@/lib/segments';
import { useSegments } from '@/stores/segment-store';
import { shotLabelOf } from '@/lib/assistant-director/ad-plain-names';
import type { FinishSequence } from '@/lib/finish/sequence-engine';

export interface PackageClip {
    id: string;
    type: 'video' | 'image' | 'audio';
    trackIndex: number;
    trackName: string;
    startTime: number;
    duration: number;
    trimStart: number;
    speed: number;
    /** The shot's name as the app shows it (1A, B, SB — by the shot's id), else the imported file's name. Never prompt words. */
    name: string;
    /** Scene number (S01). Absent = 1. */
    scene?: number;
    /** V (picture) | voice | sfx | music | ambience | sound. */
    kind: string;
    /** 1-based take, only when the shot has more than one take. */
    take?: number;
    /** rehearsal 5 G8: the shot's SHOWN version (listClipVersions' number) — names the file `_v3` instead of `_take`. */
    version?: number;
    /** The vault key (durable) — read first. */
    mediaKey: string | null;
    /** The clip's live path — read only when there is no vault key (its BYTES go in the zip, never the URL). */
    path: string | null;
    /** SDR to HDR: the vault key of the take's 16-bit EXR frame zip — unzipped into media/<name>_EXR/ next to the clip. */
    exrKey?: string | null;
    /** merge-over: false = a layer the editor gets switched OFF (Timeline.xml enabled=FALSE, .fcpxml enabled="0"). */
    enabled?: boolean;
    /** merge-over: extra files shipped next to this clip's media (e.g. the grayscale matte) — `<base><suffix>.<ext>`. */
    sideFiles?: Array<{ key: string; suffix: string }>;
    /** merge-over: this clip is a merged green-screen shot — the export rebuilds it from these masters. */
    merge?: MergeRecipe;
}

export interface MediaFacts { seconds: number | null; width?: number; height?: number }
export interface PackageDeps {
    /** The media's bytes: the vault (`getMedia(mediaKey)`) first, the live path second. null = not found. */
    readBytes(clip: PackageClip): Promise<Blob | null>;
    /** The real media's length (and picture size). seconds null = a still picture. */
    probe(blob: Blob, clip: PackageClip): Promise<MediaFacts>;
}

export interface EditPackage {
    /** The zip's file name, e.g. "Maya_Main.zip". */
    zipName: string;
    zip: Blob;
    /** Every path inside the zip (folder-relative). */
    files: string[];
    xmeml: string;
    fcpxml: string;
}

const EXT: Record<string, string> = {
    'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'image/png': 'png', 'image/jpeg': 'jpg',
    'image/webp': 'webp', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mp4': 'm4a',
    'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/webm': 'webm', 'audio/flac': 'flac',
};
/** A file-system-safe name piece (letters, digits, - and _ only). */
export const safeName = (s: string, max = 40) =>
    s.normalize('NFKD').replace(/[^\w-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, max) || 'clip';
/** rehearsal 4: the extension ALWAYS matches the container in the bytes (a WebM is never named .mp4); MIME / path only
 *  when the bytes are not a known container. */
export const extOf = async (blob: Blob, clip: PackageClip): Promise<string> => {
    const { containerExtFromBytes } = await import('@/lib/file-kind');
    const byBytes = containerExtFromBytes(new Uint8Array(await blob.slice(0, 64).arrayBuffer()));
    if (byBytes) return byBytes;
    const mime = blob.type.split(';')[0].trim().toLowerCase();
    if (EXT[mime]) return EXT[mime];
    const m = clip.path && !/^(blob|data):/.test(clip.path) ? /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(clip.path) : null;
    return m ? m[1].toLowerCase() : clip.type === 'audio' ? 'wav' : clip.type === 'image' ? 'png' : 'mp4';
};
/** The editor's file name, no extension (H-RUN-111): S01_1A_V_take4; a shot with versions: S01_1J_V_v3 (rehearsal 5 G8). */
export const editorName = (c: Pick<PackageClip, 'scene' | 'name' | 'kind' | 'take' | 'version'>) =>
    `S${String(c.scene ?? 1).padStart(2, '0')}_${safeName(c.name, 24)}_${c.kind}${c.version ? `_v${c.version}` : c.take ? `_take${c.take}` : ''}`;

/** One clip whose media could not be read — the AD remakes them all from this list. */
export interface MissingClip { clipId: string; shot: string; track: string; start: number; end: number; kind: string; why: string }
/** Thrown when any clip's media is missing: carries the WHOLE list (nothing was exported). */
export class MissingMediaError extends Error {
    constructor(readonly missing: MissingClip[]) {
        super(`Nothing was exported: ${missing.length} clip${missing.length === 1 ? '' : 's'} ha${missing.length === 1 ? 's' : 've'} no readable media — remake ${missing.length === 1 ? 'it' : 'them'}, then export again: ` +
            missing.map((m) => `"${m.shot}" (${m.kind === 'V' ? 'picture' : m.kind}) on ${m.track} at ${m.start.toFixed(2)}–${m.end.toFixed(2)} s — ${m.why}`).join('; ') + '.');
        this.name = 'MissingMediaError';
    }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

interface MediaFile { id: string; key: string; rel: string; name: string; base: string; frames: number; still: boolean; hasVideo: boolean; hasAudio: boolean; width?: number; height?: number }

/** Build the package (zip + both editing files). Reads EVERY clip's media first; any missing → one MissingMediaError
 *  listing them all (H-RUN-111) — never a half package. */
export async function buildEditPackage(
    input: { projectName: string; timelineName: string; fps: number; width: number; height: number; clips: PackageClip[]; notes?: string[] },
    deps: PackageDeps,
): Promise<EditPackage> {
    const { fps, width, height } = input;
    // ponytail: whole frame rates only (the Export window offers 24/25/30/60); 23.976 needs NTSC rate maths.
    if (!Number.isInteger(fps) || fps <= 0) throw new Error(`The package needs a whole frame rate (24, 25, 30, 60), not ${fps}.`);
    const f = (sec: number) => Math.round(sec * fps);
    const clips = [...input.clips].sort((a, b) => a.startTime - b.startTime || a.trackIndex - b.trackIndex);
    if (!clips.length) throw new Error('The timeline has no clips, so there is nothing to export.');

    const folder = safeName(`${input.projectName}_${input.timelineName}`, 60);
    const zip = new JSZip();
    const dir = zip.folder(folder)!;
    const byKey = new Map<string, MediaFile>();
    const usedNames = new Set<string>();
    const clipFile = new Map<string, MediaFile>();
    const written = new Set<string>();

    // Pass 1 (H-RUN-111): read every clip's media; collect ALL that are missing before stopping.
    const read = new Map<string, { blob: Blob; facts: MediaFacts } | string>();
    const missing: MissingClip[] = [];
    const exrZips = new Map<string, Blob>();
    const sideBlobs = new Map<string, Blob>();
    for (const clip of clips) {
        const key = clip.mediaKey ?? clip.path ?? '';
        let got = key ? read.get(key) : 'it has no media (relink it)';
        if (got === undefined) {
            const blob = await deps.readBytes(clip).catch(() => null);
            if (!blob || blob.size === 0) got = 'its media is not in the media vault';
            else got = await deps.probe(blob, clip).then((facts) => ({ blob, facts }), (e) => `its media won't open (${e instanceof Error ? e.message : String(e)})`);
            read.set(key, got);
        }
        if (typeof got === 'string') missing.push({ clipId: clip.id, shot: clip.name, track: clip.trackName, start: clip.startTime, end: clip.startTime + clip.duration, kind: clip.kind, why: got });
        for (const sf of clip.sideFiles ?? []) {
            if (sideBlobs.has(sf.key)) continue;
            const b = await deps.readBytes({ ...clip, mediaKey: sf.key, path: null }).catch(() => null);
            if (b?.size) sideBlobs.set(sf.key, b);
            else missing.push({ clipId: clip.id, shot: clip.name, track: clip.trackName, start: clip.startTime, end: clip.startTime + clip.duration, kind: clip.kind, why: `its ${sf.suffix.replace(/^_/, '')} file is not in the media vault` });
        }
        if (clip.exrKey && !exrZips.has(clip.exrKey)) {
            const z = await deps.readBytes({ ...clip, mediaKey: clip.exrKey, path: null }).catch(() => null);
            if (z?.size) exrZips.set(clip.exrKey, z);
            else missing.push({ clipId: clip.id, shot: clip.name, track: clip.trackName, start: clip.startTime, end: clip.startTime + clip.duration, kind: clip.kind, why: 'its 16-bit EXR frames are not in the media vault' });
        }
    }
    if (missing.length) throw new MissingMediaError(missing);

    for (const clip of clips) {
        const key = clip.mediaKey ?? clip.path ?? '';
        let file = byKey.get(key);
        if (!file) {
            const { blob, facts } = read.get(key) as { blob: Blob; facts: MediaFacts };
            const still = clip.type === 'image' || facts.seconds == null;
            let base = editorName(clip);
            for (let n = 2; usedNames.has(base); n++) base = `${editorName(clip)}_${n}`;
            usedNames.add(base);
            const name = `${base}.${await extOf(blob, clip)}`;
            dir.file(`media/${name}`, blob);
            file = {
                id: `file-${byKey.size + 1}`, key, name, base, rel: `./media/${name}`, still,
                // A still has no length of its own: it lasts as long as its longest use in the cut.
                frames: still ? 0 : Math.max(1, f(facts.seconds!)),
                hasVideo: clip.type !== 'audio', hasAudio: clip.type !== 'image',
                width: facts.width, height: facts.height,
            };
            byKey.set(key, file);
        }
        if (file.still) file.frames = Math.max(file.frames, f(clip.trimStart + clip.duration * clip.speed));
        clipFile.set(clip.id, file);
        for (const sf of clip.sideFiles ?? []) {
            const b = sideBlobs.get(sf.key)!;
            if (!written.has(`side:${sf.key}`)) { written.add(`side:${sf.key}`); dir.file(`media/${file.base}${sf.suffix}.${await extOf(b, { ...clip, path: null })}`, b); }
        }
        const exrZip = clip.exrKey ? exrZips.get(clip.exrKey) : undefined;
        if (exrZip && !written.has(`exr:${file.base}`)) { // the colour/VFX file: the EXR frames, unzipped, beside the clip
            written.add(`exr:${file.base}`);
            const z = await JSZip.loadAsync(await exrZip.arrayBuffer());
            const frames = Object.keys(z.files).filter((n) => !z.files[n].dir && /\.exr$/i.test(n)).sort();
            if (!frames.length) throw new Error(`"${clip.name}" (${clip.id}): its EXR zip holds no EXR frame — nothing was exported.`);
            for (const n of frames) dir.file(`media/${file.base}_EXR/${n.split('/').pop()}`, await z.files[n].async('uint8array'));
        }
    }

    // Frame maths once: timeline place in frames, source in/out in frames (clamped to the real media).
    const placed = clips.map((c) => {
        const file = clipFile.get(c.id)!;
        const start = f(c.startTime), len = Math.max(1, f(c.duration));
        const srcIn = Math.min(f(c.trimStart), Math.max(0, file.frames - 1));
        const srcOut = Math.min(file.frames, srcIn + Math.max(1, f(c.duration * c.speed)));
        return { c, file, start, end: start + len, len, srcIn, srcOut };
    });
    const total = Math.max(...placed.map((p) => p.end));

    /* ── Premiere XML (xmeml v4) ── */
    const rate = `<rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>`;
    const fileXml = (m: MediaFile) => {
        if (written.has(m.id)) return `<file id="${m.id}"/>`;
        written.add(m.id);
        const v = m.hasVideo ? `<video><samplecharacteristics>${rate}<width>${m.width ?? width}</width><height>${m.height ?? height}</height></samplecharacteristics></video>` : '';
        const a = m.hasAudio ? '<audio><channelcount>2</channelcount></audio>' : '';
        return `<file id="${m.id}"><name>${esc(m.name)}</name><pathurl>${esc(m.rel)}</pathurl>${rate}<duration>${m.frames}</duration><media>${v}${a}</media></file>`;
    };
    const trackXml = (kind: 'video' | 'audio') => {
        const idx = [...new Set(placed.filter((p) => (p.c.type === 'audio') === (kind === 'audio')).map((p) => p.c.trackIndex))].sort((a, b) => a - b);
        return idx.map((ti) => `<track>${placed.filter((p) => p.c.trackIndex === ti && (p.c.type === 'audio') === (kind === 'audio')).map((p) =>
            `<clipitem id="${esc(p.c.id)}"><name>${esc(p.file.base)}</name><enabled>${p.c.enabled === false ? 'FALSE' : 'TRUE'}</enabled><duration>${p.file.frames}</duration>${rate}` +
            `<start>${p.start}</start><end>${p.end}</end><in>${p.srcIn}</in><out>${p.srcOut}</out>${fileXml(p.file)}` +
            (kind === 'audio' ? '<sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>' : '') + '</clipitem>').join('')}</track>`).join('\n');
    };
    const xmeml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
<sequence id="sequence-1"><name>${esc(input.timelineName)}</name><duration>${total}</duration>${rate}
<timecode>${rate}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>
<media>
<video><format><samplecharacteristics>${rate}<width>${width}</width><height>${height}</height></samplecharacteristics></format>
${trackXml('video')}
</video>
<audio>
${trackXml('audio')}
</audio>
</media>
</sequence>
</xmeml>
`;

    /* ── FCPXML 1.10: one gap on the spine, every clip connected on its own lane (video up, sound down) ── */
    const t = (frames: number) => `${frames * 100}/${fps * 100}s`;
    const vLanes = [...new Set(placed.filter((p) => p.c.type !== 'audio').map((p) => p.c.trackIndex))].sort((a, b) => a - b);
    const aLanes = [...new Set(placed.filter((p) => p.c.type === 'audio').map((p) => p.c.trackIndex))].sort((a, b) => a - b);
    const lane = (p: (typeof placed)[number]) => p.c.type === 'audio' ? -(aLanes.indexOf(p.c.trackIndex) + 1) : vLanes.indexOf(p.c.trackIndex) + 1;
    const assets = [...byKey.values()].map((m) =>
        `    <asset id="${m.id}" name="${esc(m.name)}" start="0s" duration="${t(m.frames)}" hasVideo="${m.hasVideo ? 1 : 0}" hasAudio="${m.hasAudio ? 1 : 0}"${m.hasVideo ? ' format="r1"' : ''}><media-rep kind="original-media" src="${esc(m.rel)}"/></asset>`).join('\n');
    // A video whose sound also sits on a sound track plays picture only (else FCPXML plays that sound twice).
    const soundUsed = new Set(placed.filter((p) => p.c.type === 'audio').map((p) => p.file.id));
    const enable = (p: (typeof placed)[number]) => p.c.type === 'audio' ? ' srcEnable="audio" audioRole="dialogue"' : p.file.hasAudio && soundUsed.has(p.file.id) ? ' srcEnable="video"' : '';
    const connected = placed.map((p) =>
        `            <asset-clip ref="${p.file.id}" lane="${lane(p)}" name="${esc(p.file.base)}" offset="${t(p.start)}" start="${t(p.srcIn)}" duration="${t(p.len)}"${enable(p)}${p.c.enabled === false ? ' enabled="0"' : ''}/>`).join('\n');
    const fcpxml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.10">
  <resources>
    <format id="r1" name="FFVideoFormat${height}p${fps}" frameDuration="${t(1)}" width="${width}" height="${height}"/>
${assets}
  </resources>
  <library>
    <event name="${esc(input.projectName)}">
      <project name="${esc(input.timelineName)}">
        <sequence format="r1" duration="${t(total)}" tcStart="0s" tcFormat="NDF">
          <spine>
          <gap name="Gap" offset="0s" start="0s" duration="${t(total)}">
${connected}
          </gap>
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;
    const tl = safeName(input.timelineName, 60);
    dir.file(`${tl}.xml`, xmeml);
    dir.file(`${tl}.fcpxml`, fcpxml);
    if (input.notes?.length) dir.file('README.txt', `${input.notes.join('\n')}\n`); // rehearsal 4: the plain lines travel with the files
    const files = Object.keys(zip.files).filter((p) => !zip.files[p].dir).map((p) => p.slice(folder.length + 1));
    const pkg = { zipName: `${folder}.zip`, zip: await zip.generateAsync({ type: 'blob' }), files, xmeml, fcpxml };
    const problem = checkEditPackage(pkg);
    if (problem) throw new Error(`The package failed its own check: ${problem} — nothing was exported.`);
    return pkg;
}

/** The package's read-back (also the lock's check): no page-only link, and every media path the XML names is in the zip.
 *  Returns the problem in plain words, or null when it is sound. */
export function checkEditPackage(pkg: Pick<EditPackage, 'files' | 'xmeml' | 'fcpxml'>): string | null {
    for (const [what, xml] of [['Premiere XML', pkg.xmeml], ['FCPXML', pkg.fcpxml]] as const) {
        if (/(blob|data|idb|indexeddb):/i.test(xml)) return `the ${what} points at a page-only link`;
        const paths = [...xml.matchAll(/(?:<pathurl>|src=")([^<"]+)/g)].map((m) => m[1].replace(/&amp;/g, '&'));
        if (!paths.length) return `the ${what} names no media`;
        const missing = paths.find((p) => !p.startsWith('./media/') || !pkg.files.includes(p.slice(2)));
        if (missing) return `the ${what} points at ${missing}, which is not in the zip`;
    }
    return null;
}

/* ── The editor's own model → package clips (the SAME media the clip plays) ── */

export interface EditorPackageModel {
    projectId: string;
    projectName: string;
    timelineName: string;
    clips: TimelineClip[];
    tracks: Track[];
    assets: Asset[];
    fps?: number;
    width?: number;
    height?: number;
}

const SOUND_KIND: Partial<Record<Segment['job'], string>> = { 'text-to-speech': 'voice', 'text-to-sfx': 'sfx', 'text-to-music': 'music' };

/** `segments` = the project's shots (useSegments): a clip is named by ITS shot (segment.clipId, or a clip linked to it). */
export function packageClipsFrom(m: EditorPackageModel, segments: readonly Segment[] = []): PackageClip[] {
    const out = m.clips
        .filter((c) => (c.type === 'video' || c.type === 'image' || c.type === 'audio') && m.tracks[c.trackIndex]?.enabled !== false)
        .map((c) => {
            const path = selectClipPathFromAssets(m.assets, c) || null;
            const asset = m.assets.find((a) => a.id === c.assetId) ?? c.asset;
            const takes = asset?.takes?.length ?? 0;
            const take = takes > 1 ? Math.min(c.takeIndex ?? asset?.activeTakeIndex ?? 0, takes - 1) + 1 : undefined;
            // LTX GPU tools (2026-11-11): a take with a professional master (ProRes 4444 + alpha) ships THAT file, not its preview.
            const settings = asset?.takes?.[Math.min(c.takeIndex ?? asset?.activeTakeIndex ?? 0, Math.max(0, takes - 1))]?.settings;
            const master = settings?.[MASTER_KEY];
            const shot = segments.find((s) => s.clipId === c.id) ?? segments.find((s) => !!s.clipId && !!c.linkedClipIds?.includes(s.clipId));
            const label = shot ? shotLabelOf(shot.id, segments) : null;
            let merge: MergeRecipe | undefined;
            try { merge = settings?.[MERGE_RECIPE_KEY] ? JSON.parse(settings[MERGE_RECIPE_KEY]) as MergeRecipe : undefined; } catch { merge = undefined; }
            return {
                ...(merge ? { merge } : {}),
                id: c.id, type: c.type as PackageClip['type'], trackIndex: c.trackIndex, trackName: m.tracks[c.trackIndex]?.name ?? '',
                startTime: c.startTime, duration: c.duration, trimStart: c.trimStart, speed: c.speed || 1,
                // The shot's name as its card shows it; no shot → the imported file's own name; never the prompt.
                name: label ?? c.importedName?.replace(/\.[a-z0-9]{2,5}$/i, '') ?? 'clip',
                scene: label ? sceneOf(label) : undefined,
                kind: (shot && SOUND_KIND[shot.job]) ?? (c.type === 'audio' ? 'sound' : 'V'),
                take,
                // rehearsal 5 G8: the shot's own clip names its SHOWN version (listClipVersions' number), never the take slot.
                ...(shot && shot.clipId === c.id && shownVersionNumber(shot) ? { version: shownVersionNumber(shot)!.n } : {}),
                // The take's own path first, then the saved cut (take-aware) — never the asset id alone (take-blind).
                mediaKey: master || liveMediaKeyFor(path ?? undefined, undefined, m.projectId, c.id),
                path: master ? null : path,
                // rehearsal 4: a clip switched OFF on the timeline ships switched off (Timeline.xml enabled=FALSE)
                ...(c.enabled === false ? { enabled: false } : {}),
                ...(settings?.[EXR_KEY] ? { exrKey: settings[EXR_KEY] } : {}),
            };
        });
    // ponytail: a shot named without a storyboard code (B, SB) plays in the scene of the last coded shot before it.
    const coded = out.filter((o) => o.scene != null).sort((a, b) => b.startTime - a.startTime);
    for (const c of out) c.scene ??= coded.find((o) => o.startTime <= c.startTime)?.scene ?? 1;
    return withMergeLayers(out);
}

/** merge-over (owner 2026-11-27, "both"): a merged green-screen shot ships V1 = the merged shot (plays as is) and, right
 *  above it and switched OFF, the background clip then the cut-out ProRes 4444 alpha master — same start, length and
 *  source in-point, so turning them on in Resolve / Premiere rebuilds the composite. The matte rides along in media/.
 *  ponytail: the layers sit on fractional track indexes (n + 0.1 / 0.2), so they get their own tracks right above. */
export function withMergeLayers(clips: PackageClip[]): PackageClip[] {
    const out: PackageClip[] = [];
    for (const c of clips) {
        if (!c.merge) { out.push(c); continue; }
        out.push(c.merge.matte ? { ...c, sideFiles: [...(c.sideFiles ?? []), { key: c.merge.matte, suffix: '_MATTE' }] } : c);
        const layer = (key: string, dt: number, kind: string): PackageClip => ({ ...c, id: `${c.id}-${kind.toLowerCase()}`, trackIndex: c.trackIndex + dt,
            trackName: `${c.trackName} ${kind}`, kind: `V_${kind}`, take: undefined, version: undefined, mediaKey: key, path: null, exrKey: null, enabled: false, merge: undefined, sideFiles: undefined });
        out.push(layer(c.merge.background, 0.1, 'BG'));
        if (c.merge.cutout) out.push(layer(c.merge.cutout, 0.2, 'CUTOUT'));
    }
    return out;
}

/** merge-over item 5: every merged shot is REBUILT from its masters at full quality (ProRes 422 HQ) for the package —
 *  never the H.264 preview. Masters missing / the rebuild fails → the preview ships, with a plain "preview quality" line.
 *  A layer whose file is not on this computer (e.g. the pro file stayed elsewhere) is left out, said in one line. */
export async function applyMergeMasters(
    clips: PackageClip[],
    deps: Pick<PackageDeps, 'readBytes'> & { rebuild(recipe: MergeRecipe): Promise<string>;
        /** rehearsal 4 (owner): the cut-out layer ships as ProRes 4444 with alpha (.mov) — its pro master key. */
        cutoutMaster?(key: string): Promise<string> },
): Promise<{ clips: PackageClip[]; notes: string[] }> {
    const notes: string[] = [];
    const out: PackageClip[] = [];
    for (let c of clips) {
        if (c.kind === 'V_CUTOUT' && c.mediaKey && deps.cutoutMaster) {
            try { c = { ...c, mediaKey: await deps.cutoutMaster(c.mediaKey) }; }
            catch (e) { notes.push(`"${c.name}": its cut-out layer is the WebM (VP9 with alpha) file, not ProRes 4444 — the ProRes copy could not be made (${e instanceof Error ? e.message : String(e)}). Resolve opens WebM; for Premiere, convert it to ProRes 4444 first.`); }
        }
        if (c.enabled === false && !(await deps.readBytes(c).catch(() => null))?.size) {
            notes.push(`"${c.name}": its ${c.kind === 'V_CUTOUT' ? 'cut-out pro file' : 'background'} layer is not on this computer, so the package has no ${c.trackName} layer.`);
            continue;
        }
        if (c.sideFiles?.length) {
            const kept = [];
            for (const sf of c.sideFiles) {
                if ((await deps.readBytes({ ...c, mediaKey: sf.key, path: null }).catch(() => null))?.size) kept.push(sf);
                else notes.push(`"${c.name}": its matte file is not on this computer, so it is not in media/.`);
            }
            c = { ...c, sideFiles: kept };
        }
        if (!c.merge) { out.push(c); continue; }
        try {
            const masterKey = await deps.rebuild(c.merge);
            out.push({ ...c, mediaKey: masterKey, path: null });
        } catch (e) {
            notes.push(`"${c.name}" is in the package at preview quality — its full-quality masters could not be used (${e instanceof Error ? e.message : String(e)}).`);
            out.push(c);
        }
    }
    return { clips: out, notes };
}

/** The browser's rebuild: the SAME Merge engine (`mergeClips`), master = ProRes 422 HQ; made once per preview. */
async function rebuildMergeMaster(recipe: MergeRecipe): Promise<string> {
    const [{ mergeClips }, { getMedia }] = await Promise.all([import('@/lib/compose-merge/merge-clips'), import('@/lib/media-store')]);
    // One master per recipe (inputs + settings): a djb2 hash of the recipe, so a changed Merge never reuses an old master.
    let h = 5381;
    for (const ch of JSON.stringify(recipe)) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
    const id = h.toString(36);
    const key = `merge-master:${id}`;
    if ((await getMedia(key))?.size) return key;
    // rehearsal 5: the SAME spill settings the preview ran with; a recipe made before spill removal existed stays without it.
    const r = await mergeClips({ ...recipe.settings, despill: recipe.settings.despill ?? 'off', foreground: recipe.foreground, background: recipe.background, matte: recipe.matte, master: true }, { newId: () => id });
    return r.mediaKey;
}
/** rehearsal 4: the cut-out's ProRes 4444 alpha master — the SAME `seeThroughFiles` the Matte card uses (a WebM VP9 alpha
 *  gets its `:prores4444` copy made once with ffmpeg.wasm; an LTX ProRes IS the master). Verified ProRes-with-alpha. */
async function cutoutMaster(key: string): Promise<string> {
    const [{ seeThroughFiles, seeThroughKind }, { getMedia }, { proresHasAlpha }] = await Promise.all([import('./matte-alpha'), import('@/lib/media-store'), import('@/lib/ltx-gpu-tools')]);
    const own = await getMedia(key);
    if (!own?.size) throw new Error('the cut-out file is not on this computer');
    const kind = seeThroughKind(new Uint8Array(await own.arrayBuffer()));
    if (kind === 'prores-alpha') return key; // LTX Alpha Gen: the maker's file IS the ProRes 4444 master
    if (kind !== 'webm-alpha') throw new Error('the cut-out file has no see-through picture');
    const { masterKey } = await seeThroughFiles(key);
    const b = await getMedia(masterKey);
    // the whole file: a .mov's moov (where stsd says ap4h + alpha) can sit at the end
    if (!b?.size || !proresHasAlpha(new Uint8Array(await b.arrayBuffer()))) throw new Error('the pro copy is missing or has no alpha');
    return masterKey;
}
/** The scene number a shot code starts with ("1A" → 1, "2C-2" → 2); undefined for letter names. */
const sceneOf = (code: string) => { const m = /^(\d+)/.exec(code); return m ? Number(m[1]) : undefined; };

/** The browser's deps: bytes from the media vault, length + size from the real file (mediabunny). */
const browserDeps: PackageDeps = {
    async readBytes(clip) {
        if (clip.mediaKey) {
            const { getMedia } = await import('@/lib/media-store');
            const b = await getMedia(clip.mediaKey);
            if (b) return b;
        }
        if (!clip.path) return null;
        const res = await fetch(clip.path).catch(() => null);
        return res?.ok ? res.blob() : null;
    },
    async probe(blob, clip) {
        if (clip.type === 'image') return { seconds: null };
        const { Input, BlobSource, ALL_FORMATS } = await import('mediabunny');
        const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
        try {
            const v = clip.type === 'video' ? await input.getPrimaryVideoTrack() : null;
            const seconds = await input.computeDuration();
            if (!(seconds > 0)) throw new Error('no length');
            return { seconds, width: v?.displayWidth, height: v?.displayHeight };
        } catch (e) {
            throw new Error(`Couldn't read the length of "${clip.name}" (${clip.id}): ${e instanceof Error ? e.message : String(e)} — nothing was exported.`);
        } finally {
            input.dispose?.();
        }
    },
};


/** The wizard's Finish step (FinishHeader → FCPXML): its sequence → package clips. Picture on track 0; each shot's
 *  dialogue / ambience / music and each scene's sound under it on their own sound tracks (as the old FCPXML laid them). */
export function packageClipsFromFinish(seq: FinishSequence): PackageClip[] {
    const out: PackageClip[] = [];
    const sound = (id: string, trackIndex: number, trackName: string, name: string, kind: string, src: string | undefined, start: number, duration: number, scene?: number) => {
        if (src) out.push({ id, type: 'audio', trackIndex, trackName, startTime: start, duration, trimStart: 0, speed: 1, name, kind, scene, mediaKey: null, path: src });
    };
    for (const c of seq.clips) {
        // The label is the ONE label map's code: "1B", or "2A T3" (take 3).
        const [shot, t] = c.label.split(/\s+T(?=\d+$)/);
        const take = t ? Number(t) : undefined, scene = sceneOf(shot);
        out.push({ id: c.shotId, type: c.isStill ? 'image' : 'video', trackIndex: 0, trackName: 'V1', startTime: c.globalStart, duration: c.effectiveDuration, trimStart: c.trimIn, speed: 1, name: shot, kind: 'V', scene, take, mediaKey: null, path: c.videoSrc });
        sound(`${c.shotId}-dialogue`, 1, 'Dialogue', shot, 'voice', c.dialogueSrc, c.globalStart, c.effectiveDuration, scene);
        sound(`${c.shotId}-ambient`, 2, 'Ambience', shot, 'ambience', c.ambientSrc, c.globalStart, c.effectiveDuration, scene);
        sound(`${c.shotId}-music`, 3, 'Music', shot, 'music', c.musicSrc, c.globalStart, c.effectiveDuration, scene);
    }
    for (const s of seq.sceneAudio ?? []) {
        // "SC1" → scene 1; the scene's own sound is named for the scene, not a shot.
        const scene = Number(/\d+/.exec(s.sceneLabel)?.[0]) || undefined;
        sound(`${s.sceneId}-scene-voiceover`, 4, 'Scene VO', 'scene', 'voice', s.voiceoverSrc, s.startTime, s.duration, scene);
        sound(`${s.sceneId}-scene-ambient`, 5, 'Scene ambience', 'scene', 'ambience', s.ambientSrc, s.startTime, s.duration, scene);
        sound(`${s.sceneId}-scene-music`, 6, 'Scene music', 'scene', 'music', s.musicSrc, s.startTime, s.duration, scene);
    }
    return out;
}

export interface EditPackageResult { fileName: string; savedTo: string; files: string[]; mediaCount: number; fps: number;
    /** merge-over: plain lines the director must hear (e.g. a merged shot at "preview quality"). */
    notes?: string[] }
type PackageInput = Parameters<typeof buildEditPackage>[0];

/** THE export (Export window button, File menu, AD, Finish step): build the package, hand the zip to the browser's
 *  download, post the status. Throws loudly (and posts the error) — never a green state on a failed package. */
export async function savePackage(input: PackageInput, deps: PackageDeps = browserDeps, notes: string[] = []): Promise<EditPackageResult> {
    const { setExportStatus } = await import('./muybridge-handle');
    const post = (status: 'exporting' | 'done' | 'error', extra: { savedAs?: string; error?: string; step?: string } = {}) =>
        setExportStatus({ status, kind: 'package', progress: status === 'done' ? 100 : 0, step: extra.step ?? '', error: extra.error ?? null, savedAs: extra.savedAs ?? null, at: Date.now() });
    post('exporting', { step: 'Gathering the media' });
    try {
        const pkg = await buildEditPackage({ ...input, notes }, deps);
        const href = URL.createObjectURL(pkg.zip);
        const a = document.createElement('a');
        a.href = href; a.download = pkg.zipName;
        document.body.appendChild(a); a.click(); a.remove();
        // Revoking in the same tick can cancel the download in Chromium (live 2026-11-08).
        setTimeout(() => URL.revokeObjectURL(href), 60_000);
        const mediaCount = pkg.files.filter((p) => p.startsWith('media/')).length;
        post('done', { savedAs: pkg.zipName, step: `${mediaCount} media files + Premiere XML + FCPXML at ${input.fps} fps — unzip, then open the .xml in Premiere or DaVinci${notes.length ? `. ${notes.join(' ')}` : ''}` });
        return { fileName: pkg.zipName, savedTo: `the browser's Downloads folder (${pkg.zipName})`, files: pkg.files, mediaCount, fps: input.fps, ...(notes.length ? { notes } : {}) };
    } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        post('error', { error });
        throw e instanceof Error ? e : new Error(error);   // keep MissingMediaError's list for the AD
    }
}

/** Muybridge's doors (Export window Package, File menu, AD exportTimeline). */
export async function exportEditPackage(m: EditorPackageModel, deps?: PackageDeps, rebuild: (r: MergeRecipe) => Promise<string> = rebuildMergeMaster): Promise<EditPackageResult> {
    const { clips, notes } = await applyMergeMasters(packageClipsFrom(m, useSegments.getState().segments), { readBytes: (deps ?? browserDeps).readBytes, rebuild, cutoutMaster });
    return savePackage({
        projectName: m.projectName, timelineName: m.timelineName, fps: m.fps ?? 24, width: m.width ?? 1920, height: m.height ?? 1080,
        clips,
    }, deps, notes);
}
