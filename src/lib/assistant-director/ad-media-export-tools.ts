/**
 * ad-media-export-tools — export, the live picture tools, and media import (AD-DOOR-3, 2026-11-08).
 *
 * ONE action, TWO doors — every tool calls the SAME function the menu / button calls:
 *   exportTimeline      → File → Export Timeline… (the Export window's OWN pickers + Export button, via its runner)
 *                         and File → Export FCP7 XML… (useTimelineXmlExport). The browser's own download saves the file.
 *   readExport          → the Export window's own status (progress, saved file name, error) — look only.
 *   cropPicture         → the picture editor's Crop (image-local-ops centeredRectForAspect / cropImage), $0.
 *   recreatePicture     → the picture editor's Recreate (picture-actions recreatePicture), paid → asks first.
 *   addPictureToolCard  → a picture / clip card's tool menu pick (Step Inside, Replace Character) — the canvas's
 *                         handleAddModifierFromCard behind the menu's own key gate.
 *   runPictureToolCard  → a Replace Character card's own Run (buildOnModifierRun), paid → asks first.
 *   readMediaAssets     → the editor's Assets panel, by id — look only.
 *   importMediaFromDisk → File → Import Media… ; replaceClipFromDisk → clip right-click → Replace…
 *                         The browser opens a file picker ONLY from the director's own click, so these put a
 *                         button in front of the director that runs the SAME function; the AD never picks a file.
 *   placeMediaOnTimeline → Edit → Insert Edit / Overwrite Edit (actions.insertSourceEdit / overwriteSourceEdit).
 *
 * NOT OFFERED (owner 2026-11-08, refused in plain words): Variation (folded into Recreate) and 3D Blocking (parked until a
 * market camera-path tool replaces our gray-box version). Camera angles = the Coverage tool.
 */
import { ENGINE_PARAM, SHOT_PARAM, SHOT_TAKE_LINE } from './ad-picture-tools';
import type { ADTool, ADToolResult } from './ad-types';
import { getMediaExportDoor, getExportRunner, getExportStatus, getPictureToolDoor, getTimelineEditDoor } from '@/components/vpb/ltx/muybridge-handle';
// TYPE-only (the door module pulls the editor in via @ltx-editor, which the headless MCP server can't load).
import type { ExportChoices, ExportPick, ExportStatusView, MediaExportDoor, PlaceLanding } from '@/components/vpb/ltx/media-export-door';
// PURE lists (no DOM at import): the SAME aspect list the picture editor's Crop buttons read.
import { CROP_ASPECTS, centeredRectForAspect, clampRect, type CropRect } from '@/lib/image-local-ops';

const fail = (message: string): ADToolResult => ({ ok: false, message });
const NOT_OPEN = fail('Muybridge is not open, so I can\'t reach the timeline. Open Muybridge first (openSection muybridge), then ask again.');
const CANVAS_CLOSED = fail('The Muybridge canvas is not open, so I can\'t reach its cards. Open Muybridge first (openSection muybridge), then ask again.');
const sec = (n: number) => `${Math.round(n * 100) / 100} s`;
const num = (v: unknown): number | null => {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
    return Number.isFinite(n) ? n : null;
};
const str = (v: unknown) => String(v ?? '').trim();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Wait (up to `ms`) for `get` to give a value. */
async function waitFor<T>(get: () => T | null | undefined, ms: number): Promise<T | null> {
    const end = Date.now() + ms;
    for (;;) {
        const v = get();
        if (v) return v;
        if (Date.now() >= end) return null;
        await sleep(40);
    }
}

/* ── 1. Export ──────────────────────────────────────────────────────────────── */

const EXPORT_KINDS = ['video', 'package', 'fcp7-xml'] as const;
const KIND_WORDS: Record<string, string> = { video: 'the video file', package: 'the Premiere / DaVinci package (zip)', 'fcp7-xml': 'the Premiere / DaVinci package (zip)' };

/** Pure (tested): the director's choices checked against the Export window's OWN lists → the window's pick, or the plain refusal. */
export function exportPickFrom(args: Record<string, unknown>, c: ExportChoices): ExportPick | string {
    const kind = str(args.kind);
    if (kind !== 'video') return `kind must be one of: ${EXPORT_KINDS.join(', ')}.`;
    const pick: ExportPick = { kind: 'video' };
    const codec = str(args.codec).toLowerCase();
    if (codec) {
        const hit = c.codecs.find((x) => x.id === codec || x.label.toLowerCase() === codec || x.ext === codec);
        if (!hit) return `The Export window has no "${args.codec}" format. It offers: ${c.codecs.map((x) => `${x.id} (${x.label})`).join(', ')}.`;
        pick.codec = hit.id;
    }
    const res = str(args.resolution).toLowerCase().replace(/\s+/g, '');
    if (res) {
        const hit = c.resolutions.find((r) => `${r.width}x${r.height}` === res || r.label.toLowerCase().replace(/\s+/g, '') === res
            || r.label.toLowerCase().split('(')[0].trim() === res || `${r.height}p` === res);
        if (!hit) return `The Export window has no "${args.resolution}" size. It offers: ${c.resolutions.map((r) => r.label).join(', ')}.`;
        pick.width = hit.width; pick.height = hit.height;
    }
    if (args.fps !== undefined && args.fps !== '') {
        const fps = num(args.fps);
        if (fps === null || !c.frameRates.includes(fps)) return `The Export window offers ${c.frameRates.join(', ')} frames a second, not ${args.fps}.`;
        pick.fps = fps;
    }
    const codecNow = pick.codec ?? 'h264';
    if (args.quality !== undefined && args.quality !== '') {
        const range = c.quality[codecNow];
        if (!range) return `${c.codecs.find((x) => x.id === codecNow)?.label ?? codecNow} has no Quality number — it picks a ProRes profile (proresProfile) instead.`;
        const q = num(args.quality);
        if (q === null || q < range.min || q > range.max || !Number.isInteger(q)) return `Quality for ${codecNow} runs ${range.min}–${range.max} (whole numbers)${codecNow === 'h264' ? '; lower is better' : ' (Mbps)'}.`;
        pick.quality = q;
    }
    const profile = str(args.proresProfile).toLowerCase();
    if (profile) {
        if (codecNow !== 'prores') return 'proresProfile only applies to the ProRes format (codec prores).';
        const hit = c.proresProfiles.find((p) => p.name.toLowerCase() === profile || String(p.profile) === profile);
        if (!hit) return `ProRes profiles are: ${c.proresProfiles.map((p) => p.name).join(', ')}.`;
        pick.proresProfile = hit.profile;
    }
    const range = str(args.range);
    if (range) {
        if (codecNow !== 'prores') return 'range (whole cut / selected section / each shot) only applies to the ProRes format.';
        const hit = c.proresRanges.find((r) => r.id.toLowerCase() === range.toLowerCase() || r.label.toLowerCase() === range.toLowerCase());
        if (!hit) return `range is one of: ${c.proresRanges.map((r) => `${r.id} (${r.label})`).join(', ')}.`;
        if (hit.id === 'section' && !c.hasSection) return 'There is no In/Out section on the timeline, so "Selected section" has nothing to export. Set In and Out first (setInOut).';
        pick.proresRange = hit.id;
    }
    if (args.burnSubtitles !== undefined && args.burnSubtitles !== '') {
        if (!c.hasSubtitles) return 'This timeline has no subtitles to burn in.';
        pick.burnSubtitles = args.burnSubtitles === true || str(args.burnSubtitles).toLowerCase() === 'true';
    }
    return pick;
}

/** Plain words for an export status. */
export function exportStatusWords(s: ExportStatusView): string {
    const what = s.kind === 'package' ? 'The Premiere / DaVinci package' : 'The video export';
    switch (s.status) {
        case 'exporting': return `${what} is running: ${s.progress}%${s.step ? ` (${s.step})` : ''}.`;
        case 'done': return `${what} is finished and handed to the browser as ${s.savedAs ?? 'a file'} (ask the director to check it arrived)${s.step && s.step !== 'Export complete' ? ` — ${s.step}` : ''}.`;
        case 'error': return `${what} failed: ${s.error ?? 'no reason given'}. Nothing was saved.`;
        default: return 'No export is running.';
    }
}

export const exportTimeline: ADTool = {
    key: 'exportTimeline',
    area: 'muybridge',
    label: 'Export the timeline',
    description:
        'Export the Muybridge timeline — the SAME export as the File menu. kind "video" = File → Export Timeline… (the Export ' +
        'window opens with your choices and its own Export button is pressed: codec h264 / prores / vp9, resolution like ' +
        '1920x1080, fps, quality, ProRes proresProfile + range, burnSubtitles — all checked against the window\'s own lists). ' +
        'kind "package" (or "fcp7-xml", the same thing) = the window\'s Package button: ONE zip with the Premiere XML, the ' +
        'FCPXML and every clip / sound / picture in media/ with real names, the XML pointing at them by ./media/… path, ' +
        'frames at fps (default 24). The result says the zip\'s file name and where it went. ' +
        'The browser\'s own download saves the file. A video export takes time: this starts it and returns; readExport ' +
        'reports the real progress and the saved file name. Free.',
    classification: 'reversible',
    params: [
        { id: 'kind', type: 'enum', options: EXPORT_KINDS, required: true, description: 'video, or package (the Premiere / DaVinci zip; fcp7-xml = the same zip).' },
        { id: 'codec', type: 'string', required: false, description: 'video only: h264 (MP4), prores (MOV) or vp9 (WebM). Default h264.' },
        { id: 'resolution', type: 'string', required: false, description: 'video only: 3840x2160, 1920x1080 or 1280x720 (or 4K / 1080p / 720p).' },
        { id: 'fps', type: 'number', required: false, description: 'frames a second (24, 25, 30, 60) — the video, or the package\'s frame rate.' },
        { id: 'quality', type: 'number', required: false, description: 'video only: h264 15–28 (lower = better), vp9 2–20 Mbps.' },
        { id: 'proresProfile', type: 'string', required: false, description: 'ProRes only: Proxy, LT, 422, HQ, 4444, 4444 XQ.' },
        { id: 'range', type: 'string', required: false, description: 'ProRes only: whole, section (the In/Out) or perShot (each shot its own file).' },
        { id: 'burnSubtitles', type: 'boolean', required: false, description: 'video only: burn the subtitles into the picture.' },
    ],
    run: async (args) => {
        const door = getMediaExportDoor();
        if (!door) return NOT_OPEN;
        const kind = str(args.kind);
        if (!(EXPORT_KINDS as readonly string[]).includes(kind)) return fail(`kind must be one of: ${EXPORT_KINDS.join(', ')}.`);
        const tl = door.timeline();
        if (!tl) return fail('There is no timeline open to export.');
        if (tl.clipCount === 0) return fail(`The timeline "${tl.name}" has no clips, so there is nothing to export.`);
        if (kind === 'fcp7-xml' || kind === 'package') {
            // H-RUN-52: ONE package for Premiere / DaVinci — the SAME function as the Export window's Package
            // button and File → Export for Premiere / DaVinci (edit-package.ts exportEditPackage).
            const fps = args.fps === undefined || args.fps === '' ? undefined : num(args.fps);
            if (fps === null || (fps !== undefined && (!Number.isInteger(fps) || fps <= 0))) return fail(`fps must be a whole number of frames a second (24, 25, 30, 60), not ${args.fps}.`);
            let r;
            try { r = await door.exportEditPackage({ fps }); } catch (e) {
                // H-RUN-111: every clip with missing media, in one list (edit-package MissingMediaError), so they're remade in one go.
                const missing = (e as { missing?: unknown })?.missing;
                return { ...fail(`The Premiere / DaVinci package was NOT made: ${e instanceof Error ? e.message : String(e)}`), ...(Array.isArray(missing) ? { data: { missing } } : {}) };
            }
            return {
                ok: true,
                message: `Exported "${tl.name}" for Premiere / DaVinci as ${r.fileName}, handed to ${r.savedTo}. Inside: the Premiere XML, the FCPXML and ${r.mediaCount} media file${r.mediaCount === 1 ? '' : 's'} in media/ with real names, at ${r.fps} fps. Unzip it and open the .xml — the clips are found by their place next to it.${r.notes?.length ? ` Say these plainly: ${r.notes.join(' ')}` : ''} I can't see the browser's downloads, so ask the director to check it arrived.`,
                data: { kind: 'package', fileName: r.fileName, savedTo: r.savedTo, files: r.files, fps: r.fps, ...(r.notes?.length ? { notes: r.notes } : {}) },
            };
        }
        const was = getExportStatus();
        if (was?.status === 'exporting' && getExportRunner()) return fail(`An export is already running (${was.progress}%). Wait for it (readExport), or the director can press Cancel in the Export window.`);
        door.openExportWindow();
        const runner = await waitFor(getExportRunner, 3000);
        if (!runner) return fail('The Export window did not open, so nothing was exported. Tell the director plainly.');
        const pick = exportPickFrom(args, runner.choices());
        if (typeof pick === 'string') return fail(`${pick} Nothing was exported; the Export window is open for the director.`);
        const t0 = Date.now();
        runner.start(pick);
        const settled = (s: ExportStatusView | null) => !!s && s.at >= t0 && (s.status === 'error' || s.status === 'done' || (pick.kind === 'video' && s.status === 'exporting'));
        const s = await waitFor(() => { const v = getExportStatus(); return settled(v) ? v : null; }, 5000);
        if (!s) return fail(`The Export window did not start ${KIND_WORDS[pick.kind]} (it may be waiting for the director to pick where to save). Nothing is saved yet — tell the director to look at the Export window.`);
        if (s.status === 'error') return fail(exportStatusWords(s));
        if (s.status === 'done') return { ok: true, message: exportStatusWords(s), data: { kind: pick.kind, savedAs: s.savedAs } };
        return { ok: true, message: `Started exporting ${KIND_WORDS.video} of "${tl.name}" with the Export window's own button. ${exportStatusWords(s)} It isn't saved yet — check with readExport; the director can Cancel in the window.`, data: { kind: pick.kind, status: s.status, progress: s.progress } };
    },
};

export const readExport: ADTool = {
    key: 'readExport',
    area: 'muybridge',
    label: 'Read the export progress',
    description: 'Read the Export window\'s own status: running (real %), finished (the saved file name) or failed (the reason). Changes nothing.',
    classification: 'reversible',
    params: [],
    run: () => {
        const s = getExportStatus();
        if (!s || (s.status === 'idle' && !s.savedAs)) return { ok: true, message: 'No export has run yet (or the Export window was reset). Nothing is being exported.', data: { status: 'idle' } };
        return { ok: true, message: exportStatusWords(s), data: { status: s.status, kind: s.kind, progress: s.progress, savedAs: s.savedAs, error: s.error } };
    },
};

/* ── 2. Picture tools ───────────────────────────────────────────────────────── */

const CROP_IDS = CROP_ASPECTS.map((a) => a.id);

/** Pure (tested): the crop box the editor's Crop would use — an aspect button's centred box, or the director's own box. */
export function cropRectFrom(args: Record<string, unknown>, imgW: number, imgH: number): CropRect | string {
    const aspect = str(args.aspect);
    const box = args.box as Partial<CropRect> | undefined;
    if (box && typeof box === 'object') {
        if (aspect && aspect !== 'free') return 'Give an aspect OR a box, not both.';
        const vals = [box.x, box.y, box.w, box.h].map((v) => num(v));
        if (vals.some((v) => v === null || v < 0 || v > 1)) return 'box needs x, y, w, h as fractions of the picture (0 to 1).';
        const [x, y, w, h] = vals as number[];
        if (x + w > 1.0001 || y + h > 1.0001) return 'box runs past the edge of the picture (x + w and y + h must stay within 1).';
        return clampRect({ x, y, w, h });
    }
    if (!aspect) return `Say the shape (aspect: ${CROP_IDS.filter((i) => i !== 'free').join(', ')}) or give a box.`;
    const hit = CROP_ASPECTS.find((a) => a.id === aspect);
    if (!hit) return `The Crop tool's shapes are: ${CROP_IDS.join(', ')}.`;
    if (hit.ratio === null) return '"free" needs a box (x, y, w, h as fractions of the picture).';
    if (hit.ratio === 'original') return { x: 0, y: 0, w: 1, h: 1 };
    return centeredRectForAspect(imgW, imgH, hit.ratio);
}

export const cropPicture: ADTool = {
    key: 'cropPicture',
    area: 'muybridge',
    label: 'Crop a picture',
    description:
        'Crop a still from the Bin — the SAME Crop as the picture editor (full resolution, on this computer, $0). aspect = one ' +
        'of the Crop buttons (16:9, 2.39:1, 4:3, 1:1, 4:5, 9:16 — centred; original keeps the shape) OR box {x,y,w,h} as ' +
        'fractions; turns = quarter turns (0–3). The result is a NEW Bin still; the original is untouched. Free.' + SHOT_TAKE_LINE,
    classification: 'reversible',
    params: [
        { id: 'binId', type: 'string', required: false, description: "The picture's Bin id (from listBin). Give this OR mediaKey." },
        { id: 'mediaKey', type: 'string', required: false, description: "The picture's MediaKey (from listBin)." },
        { id: 'aspect', type: 'enum', options: CROP_IDS, required: false, description: 'A Crop button: original, 16:9, 2.39:1, 4:3, 1:1, 4:5, 9:16 (free needs a box).' },
        { id: 'box', type: 'object', required: false, description: 'Your own crop box: {x, y, w, h} as fractions of the picture (0–1).' },
        { id: 'turns', type: 'number', required: false, description: 'Quarter turns clockwise, 0–3 (default 0).' },
        SHOT_PARAM,
    ],
    run: async (args) => {
        const turns = args.turns === undefined || args.turns === '' ? 0 : num(args.turns);
        if (turns === null || !Number.isInteger(turns) || turns < 0 || turns > 3) return fail('turns must be 0, 1, 2 or 3 quarter turns.');
        const { thePicture, saveNewStill, landed, reasonOf } = await import('./ad-picture-tools');
        const pic = await thePicture(args, { measure: true });
        if ('error' in pic) return fail(pic.error);
        try {
            const rect = cropRectFrom(args, pic.width ?? 1, pic.height ?? 1);
            if (typeof rect === 'string') return fail(rect);
            if (rect.w >= 0.999 && rect.h >= 0.999 && turns === 0) return fail('That crop keeps the whole picture unturned — nothing to crop. Pick a shape or a smaller box.');
            const { cropImage } = await import('@/lib/image-local-ops');
            const out = await cropImage(pic.url, rect, turns);
            const shape = str(args.aspect) || 'your box';
            const saved = await saveNewStill(out.url, pic.asset, { shot: args.shot, tool: 'cropPicture', type: 'edit', noun: 'Crop', engine: 'client', engineLabel: 'this computer', params: { aspect: shape, ...rect, turns } });
            return await landed(`Cropped "${pic.asset.label || 'the picture'}" to ${shape} (${out.w}×${out.h}${turns ? `, turned ${turns * 90}°` : ''}).`, saved, '');
        } catch (e) {
            return fail(`The crop didn't work: ${reasonOf(e)}`);
        } finally { pic.release(); }
    },
};

/** The picture a canvas card shows, as a blob — its durable MediaKey first, else the url the card itself draws. */
async function cardPictureBlob(data: Record<string, unknown>): Promise<Blob | null> {
    const key = str(data.mediaKey);
    if (key) {
        const { getMedia } = await import('@/lib/media-store');
        const b = await getMedia(key);
        if (b) return b;
    }
    const url = str(data.approvedImageUrl) || str(data.imageUrl);
    if (!url) return null;
    const res = await fetch(url);
    return res.ok ? await res.blob() : null;
}

/** Wait for the Edit card's result card (its `reframed-out` cable) — the canvas lands it on React's next render. */
async function resultCardOf(editCardId: string, before: ReadonlySet<string>): Promise<string | null> {
    const { getCanvasCardDoors } = await import('@/components/vpb/ltx/muybridge-handle');
    return waitFor(() => {
        const l = getCanvasCardDoors()?.list?.();
        return l?.edges.find((e) => e.source === editCardId && e.sourceHandle === 'reframed-out' && !before.has(e.target))?.target ?? null;
    }, 1500);
}

export const cropOnCanvas: ADTool = {
    key: 'cropOnCanvas',
    area: 'muybridge',
    label: 'Crop a picture card on the canvas',
    description:
        'Crop a PICTURE card on the Muybridge canvas the way the hand does: the card\'s "+" → "Edit picture…" (an Edit card ' +
        'wired to it; an existing one is reused) → the editor\'s Crop (the SAME crop, full resolution, on this computer, $0). The ' +
        'cropped picture lands as a NEW picture card wired from the Edit card, and in the Bin; the original is untouched. ' +
        'cardId = the picture card (readCanvas). aspect = a Crop button (16:9, 2.39:1, 4:3, 1:1, 4:5, 9:16 — centred) OR box ' +
        '{x,y,w,h} as fractions; turns = quarter turns (0–3). Free.',
    classification: 'reversible',
    params: [
        { id: 'cardId', type: 'string', required: true, description: 'The picture card id on the canvas (from readCanvas).' },
        { id: 'aspect', type: 'enum', options: CROP_IDS, required: false, description: 'A Crop button: original, 16:9, 2.39:1, 4:3, 1:1, 4:5, 9:16 (free needs a box).' },
        { id: 'box', type: 'object', required: false, description: 'Your own crop box: {x, y, w, h} as fractions of the picture (0–1).' },
        { id: 'turns', type: 'number', required: false, description: 'Quarter turns clockwise, 0–3 (default 0).' },
    ],
    run: async (args) => {
        const turns = args.turns === undefined || args.turns === '' ? 0 : num(args.turns);
        if (turns === null || !Number.isInteger(turns) || turns < 0 || turns > 3) return fail('turns must be 0, 1, 2 or 3 quarter turns.');
        const cardId = str(args.cardId);
        if (!cardId) return fail('Say which picture card (its id from readCanvas). Nothing was cropped.');
        const door = getPictureToolDoor();
        if (!door) return CANVAS_CLOSED;
        const src = door.read(cardId);
        if (!src) return fail(`There is no card ${cardId} on the canvas (readCanvas lists them). Nothing was cropped.`);
        const { mediaCardType } = await import('@/components/vpb/ltx/media-export-door');
        if (mediaCardType(src) !== 'still') return fail(`Card ${cardId} isn't a picture card, so it has no Crop. Nothing was cropped.`);
        const { sizeOf, reasonOf } = await import('./ad-picture-tools');
        let blob: Blob | null;
        try { blob = await cardPictureBlob(src.data); } catch (e) { return fail(`The picture on card ${cardId} could not be read (${reasonOf(e)}). Nothing was cropped.`); }
        if (!blob) return fail(`Card ${cardId} has no picture saved on this computer yet. Nothing was cropped.`);
        const size = await sizeOf(blob);
        if (!size && !(args.box && typeof args.box === 'object')) return fail(`I couldn't measure the picture on card ${cardId}, so a centred ${str(args.aspect) || ''} crop can't be placed. Give a box instead. Nothing was cropped.`);
        const rect = cropRectFrom(args, size?.width ?? 1, size?.height ?? 1);
        if (typeof rect === 'string') return fail(rect);
        if (rect.w >= 0.999 && rect.h >= 0.999 && turns === 0) return fail('That crop keeps the whole picture unturned — nothing to crop. Pick a shape or a smaller box.');
        // 1. The hand's door: "+" → Edit picture… (the SAME addToolCard the menu pick calls).
        const added = door.addToolCard(cardId, 'edit');
        if (!added.ok) return fail(`${added.error} Nothing was cropped.`);
        if (!(await waitFor(() => door.read(added.cardId), 1000))) return fail('The canvas said it added an Edit card, but it isn\'t on the canvas. Nothing was cropped — tell the director plainly.');
        // 2. The editor's Crop (the SAME cropImage), 3. the editor's result → the Edit card's own run (lands a card + Bin).
        const url = URL.createObjectURL(blob);
        try {
            const { cropImage } = await import('@/lib/image-local-ops');
            const out = await cropImage(url, rect, turns);
            const before = new Set((await import('@/components/vpb/ltx/muybridge-handle')).getCanvasCardDoors()?.list?.().edges.filter((e) => e.source === added.cardId).map((e) => e.target) ?? []);
            const shape = str(args.aspect) || 'your box';
            const ran = await door.run(added.cardId, { mode: 'crop', aspect: shape, ...rect, turns, imageUrl: out.url });
            if (!ran.ok) return fail(`The crop was made but didn't land: ${ran.error ?? 'no reason given'}. Nothing new is on the canvas.`);
            const result = await resultCardOf(added.cardId, before);
            const where = result ? `a new picture card (${result})` : 'a new picture card';
            return {
                ok: true,
                message: `Cropped card ${cardId} to ${shape} (${out.w}×${out.h}${turns ? `, turned ${turns * 90}°` : ''}) through its Edit card (${added.cardId}${added.reused ? ', reused' : ''}). The crop is ${where} wired from the Edit card, and saved in the Bin. The original is untouched.`,
                data: { editCardId: added.cardId, resultCardId: result, width: out.w, height: out.h },
            };
        } catch (e) {
            return fail(`The crop didn't work: ${reasonOf(e)}`);
        } finally { URL.revokeObjectURL(url); }
    },
};

export const exportShotAudio: ADTool = {
    key: 'exportShotAudio',
    area: 'muybridge',
    label: 'Export a shot\'s sound as a card',
    description:
        'A shot card\'s right-click "Export audio" — the SAME door (getShotAudioExporter): the shot\'s linked sound is saved ' +
        'to the Bin and a green sound card lands beside the shot, ready to wire into another shot. shotId = the shot card id ' +
        '(readCanvas, "segment-…") or the shot id. Only a shot with linked sound has any. Free.',
    classification: 'reversible',
    params: [{ id: 'shotId', type: 'string', required: true, description: 'The shot card id from readCanvas (segment-…) or the shot id.' }],
    run: async (args) => {
        const segId = str(args.shotId).replace(/^segment-/, '');
        if (!segId) return fail('Say which shot (its card id from readCanvas). Nothing was exported.');
        const { getShotAudioExporter } = await import('@/components/vpb/ltx/muybridge-handle');
        const exportAudio = getShotAudioExporter();
        if (!exportAudio) return fail('The timeline isn\'t open, so the shot\'s sound can\'t be exported (the menu says the same). Open Muybridge first (openSection muybridge). Nothing was exported.');
        const r = await exportAudio(segId);
        if (!r.ok) return fail(`${r.error} Nothing was exported.`);
        return { ok: true, message: `The shot's sound is saved to the Bin and placed as a green sound card (${r.nodeId}) beside the shot.`, data: { cardId: r.nodeId } };
    },
};

export const recreatePictureTool: ADTool = {
    key: 'recreatePicture',
    area: 'muybridge',
    label: 'Recreate a picture',
    description:
        'REDO a still from the Bin from itself + an instruction ("same room, but at night, rain on the window") — the SAME ' +
        'Recreate as the picture editor (keeps its framing; no mask), with the editor\'s picked engine. For a small change ' +
        'use editPicture. The result is a NEW Bin still; the original is untouched. COSTLY: ask-first.' + SHOT_TAKE_LINE,
    classification: 'costly',
    params: [
        { id: 'binId', type: 'string', required: false, description: "The picture's Bin id (from listBin). Give this OR mediaKey." },
        { id: 'mediaKey', type: 'string', required: false, description: "The picture's MediaKey (from listBin)." },
        { id: 'prompt', type: 'string', required: true, description: 'How to redo the picture, in plain words.' },
        { id: 'avoid', type: 'string', required: false, description: 'What to keep out (the editor\'s Avoid box).' },
        ENGINE_PARAM,
        SHOT_PARAM,
    ],
    ask: (args) => `Recreate this picture: "${str(args.prompt).slice(0, 120)}" (as a new picture)? This uses your picture engine and spends money. The original stays as it is.`,
    run: async (args) => {
        const prompt = str(args.prompt);
        if (!prompt) return fail('Say how to redo the picture.');
        const { thePicture, theEngine, saveNewStill, landed, reasonOf } = await import('./ad-picture-tools');
        // MONEY-GRID: the engine is lockable now ("Recreate does not let me lock its engine", live 2026-11-11).
        const eng = await theEngine('character-composite', 'Recreate', { want: args.engine });
        if ('error' in eng) return fail(eng.error!);
        const pic = await thePicture(args);
        if ('error' in pic) return fail(pic.error);
        try {
            const { recreatePicture } = await import('@/lib/image-tools/picture-actions');
            const made = await recreatePicture({ source: pic.url, instruction: prompt, negative: str(args.avoid), engine: eng.engine });
            if (eng.cell) (await import('@/lib/image-tools/picture-cell')).assertRanCell(eng.cell, made.data);
            const saved = await saveNewStill(made.url, pic.asset, { shot: args.shot, tool: 'recreatePicture', type: 'edit', noun: 'Recreate', engine: eng.engine?.providerId ?? '', engineLabel: eng.label, params: { prompt } });
            return await landed(`Recreated "${pic.asset.label || 'the picture'}" (${prompt.slice(0, 80)}) with ${eng.label}.`, saved, prompt);
        } catch (e) {
            return fail(`Recreate didn't work: ${reasonOf(e)}`);
        } finally { pic.release(); }
    },
};

/** The card tools the AD can add, and the plain refusal for every picture tool that isn't a card door. */
export const PICTURE_CARD_TOOLS: Record<string, string> = { edit: 'Edit', 'step-inside': 'Step Inside', 'replace-char': 'Replace Character' };
export const NOT_A_CARD_DOOR: Record<string, string> = {
    variation: 'Variation is now part of Recreate (a new take of the same picture) — use recreatePicture on the Bin still. Nothing was added.',
    blocking: '3D Blocking is parked by the director while a better camera-path tool is chosen. For another camera angle on a shot, use the Coverage (angles) tool. Nothing was added.',
    recreate: 'Recreate is the picture editor\'s button — use recreatePicture on the Bin still instead. Nothing was added.',
    crop: 'Crop on the canvas is cropOnCanvas (the picture card\'s "Edit picture…" → Crop: the cropped picture lands as a new card wired to it); for a Bin still use cropPicture. Nothing was added.',
};
const toolKeyOf = (v: unknown) => {
    const k = str(v).toLowerCase().replace(/\s+/g, '-');
    return k === 'replace-character' ? 'replace-char' : k === '3d-blocking' ? 'blocking' : k;
};

export const addPictureToolCard: ADTool = {
    key: 'addPictureToolCard',
    area: 'muybridge',
    label: 'Add a picture tool card',
    description:
        'Add a tool card to a canvas card — the SAME pick as the card\'s tool menu. tool "edit" (a picture card: its "Edit picture…" — ' +
        'an Edit card wired to the picture; its Open editor button is the full picture editor, for the director) or "step-inside" (a picture card: opens ' +
        'the Step Inside 3D view for the director — building the world and moving the camera are the director\'s hands there) ' +
        'or "replace-char" (a clip card: Replace Character; set it and run it with runPictureToolCard). If that card already ' +
        'has this tool, the existing card is reused. Adds a card only, spends nothing. Variation is part of Recreate and 3D Blocking ' +
        'is parked (both refused); crop is cropOnCanvas (on a canvas card) or cropPicture (a Bin still); recreate is recreatePicture.',
    classification: 'reversible',
    params: [
        { id: 'cardId', type: 'string', required: true, description: 'The picture or clip card id on the canvas.' },
        { id: 'tool', type: 'string', required: true, description: 'edit, step-inside or replace-char.' },
    ],
    run: async (args) => {
        const tool = toolKeyOf(args.tool);
        if (NOT_A_CARD_DOOR[tool]) return fail(NOT_A_CARD_DOOR[tool]);
        if (!PICTURE_CARD_TOOLS[tool]) return fail(`tool must be one of: ${Object.keys(PICTURE_CARD_TOOLS).join(', ')}.`);
        const cardId = str(args.cardId);
        if (!cardId) return fail('Say which card (its id on the canvas).');
        const door = getPictureToolDoor();
        if (!door) return CANVAS_CLOSED;
        const r = door.addToolCard(cardId, tool);
        if (!r.ok) return fail(`${r.error} Nothing was added.`);
        // The canvas's setNodes lands on React's NEXT render — read the card back with a short retry (MAP Traps).
        if (!(await waitFor(() => door.read(r.cardId), 1000))) return fail(`The canvas said it added a ${PICTURE_CARD_TOOLS[tool]} card, but it isn't on the canvas. Tell the director plainly.`);
        const next = tool === 'edit'
            ? ' Its Open editor button is the full picture editor (the director\'s hands); cropOnCanvas crops through this card.'
            : tool === 'step-inside'
            ? ' Its 3D view opens for the director: building the world and framing the new angle happen there, by hand.'
            : ' Set it and make it with runPictureToolCard (that spends money and asks first).';
        return { ok: true, message: `${r.reused ? 'That card already had' : 'Added'} a ${PICTURE_CARD_TOOLS[tool]} card (${r.cardId}) wired to card ${cardId}.${next}`, data: { cardId: r.cardId, reused: r.reused } };
    },
};

const REPLACE_RESOLUTIONS = ['480p', '720p', '1080p'];

export const runPictureToolCard: ADTool = {
    key: 'runPictureToolCard',
    area: 'muybridge',
    label: 'Run a picture tool card',
    description:
        'Run a Replace Character card — the SAME as its own Run button: the clip wired into it is redone with the new ' +
        'character (prompt = who replaces them, characterImageUrl = a reference picture URL, resolution 480p / 720p / 1080p). ' +
        'The result lands in the Bin and on the canvas, wired from the card. Card ids come from addPictureToolCard. ' +
        'COSTLY: ask-first.',
    classification: 'costly',
    params: [
        { id: 'cardId', type: 'string', required: true, description: 'The Replace Character card id.' },
        { id: 'prompt', type: 'string', required: false, description: 'Who replaces the character, in plain words.' },
        { id: 'characterImageUrl', type: 'string', required: false, description: 'A reference picture URL of the new character.' },
        { id: 'resolution', type: 'enum', options: REPLACE_RESOLUTIONS, required: false, description: '480p, 720p or 1080p (the card\'s own list).' },
        { id: 'engine', type: 'string', required: false, description: 'The engine the director named (listVideoEngines job video-to-video). Omit ONLY when none was named — the pay card names the best available.' },
        { id: 'cell', type: 'string', required: false, description: 'Set by the app\'s pay card (the exact engine it priced). Never set it yourself.' },
    ],
    ask: (args) => `Run Replace Character on card ${str(args.cardId)}${str(args.prompt) ? ` ("${str(args.prompt).slice(0, 100)}")` : ''}? This redoes the clip with a video engine and spends money.`,
    run: async (args) => {
        const door = getPictureToolDoor();
        if (!door) return CANVAS_CLOSED;
        const cardId = str(args.cardId);
        const node = cardId ? door.read(cardId) : null;
        if (!node) return fail(`There is no card ${cardId || '(none named)'} on the canvas. Nothing was run.`);
        const toolKey = str(node.data.toolKey);
        if (NOT_A_CARD_DOOR[toolKey]) return fail(NOT_A_CARD_DOOR[toolKey].replace('Nothing was added.', 'Nothing was run.'));
        if (toolKey !== 'replace-char') return fail(`Card ${cardId} is not a Replace Character card${toolKey ? ` (it is ${toolKey})` : ''}, so runPictureToolCard can't run it. Nothing was run.`);
        const { TOOL_BY_KEY } = await import('@/components/vpb/tool-manifest');
        const tool = TOOL_BY_KEY['replace-char'];
        const saved = (node.data.toolParams ?? {}) as Record<string, unknown>;
        const params: Record<string, unknown> = {};
        for (const p of tool.params ?? []) params[p.id] = saved[p.id] ?? p.default ?? '';
        for (const k of ['prompt', 'characterImageUrl', 'resolution'] as const) if (str(args[k])) params[k] = str(args[k]);
        const resOptions = tool.params?.find((p) => p.id === 'resolution')?.options ?? REPLACE_RESOLUTIONS;
        if (!resOptions.includes(String(params.resolution))) return fail(`resolution is one of: ${resOptions.join(', ')}.`);
        if (!str(params.prompt) && !str(params.characterImageUrl)) return fail('Say who replaces the character (prompt) or give a reference picture (characterImageUrl). Nothing was run.');
        door.setParams(cardId, params);
        // VIDEO-GRID: the engine the pay card priced rides into the run (never stored on the card).
        const out = await door.run(cardId, { ...params, ...(str(args.engine) ? { engine: str(args.engine) } : {}), ...(str(args.cell) ? { cell: str(args.cell) } : {}) });
        if (!out.ok) return fail(out.needsKey ? `Replace Character needs your ${out.needsKey.provider} key (Settings → keys). Nothing was made.` : `Replace Character didn't work: ${out.error ?? 'no reason given'}. Nothing was made.`);
        return { ok: true, message: `Replace Character ran on card ${cardId}; the new clip is in the Bin and on the canvas, wired from that card.`, data: { cardId, params } };
    },
};

/* ── 3. Media: Assets panel, import / replace from disk, Insert / Overwrite ──── */

export const readMediaAssets: ADTool = {
    key: 'readMediaAssets',
    area: 'muybridge',
    label: 'List the timeline\'s media',
    description: 'List the media in the Muybridge editor\'s Assets panel (id, name, kind, length) — what placeMediaOnTimeline can put on the timeline. Changes nothing.',
    classification: 'reversible',
    params: [],
    run: () => {
        const door = getMediaExportDoor();
        if (!door) return NOT_OPEN;
        const list = door.assets();
        if (!list.length) return { ok: true, message: 'The Assets panel is empty — nothing to place yet (importMediaFromDisk asks the director to pick files).', data: { assets: [] } };
        return { ok: true, message: list.map((a) => `[id ${a.id}] ${a.name} — ${a.kind}${a.duration !== null ? `, ${sec(a.duration)}` : ''}`).join('\n'), data: { assets: list } };
    },
};

/** Put the director's own button in front of them: the browser opens a file picker only from their click. */
async function askDirectorToPick(line: string, button: string, run: () => void | Promise<void>): Promise<void> {
    const { toast } = await import('sonner');
    toast(line, { duration: 60_000, action: { label: button, onClick: () => { void run(); } } });
}

export const importMediaFromDisk: ADTool = {
    key: 'importMediaFromDisk',
    area: 'muybridge',
    label: 'Import media from the computer',
    description:
        'File → Import Media… — the browser only opens its file picker from the director\'s own click, so this puts a ' +
        '"Pick files…" button in front of the director that runs the SAME import (files linked from the computer, nothing ' +
        'uploaded; they land at the end of the timeline). The AD never picks a file. Nothing is imported until the director picks.',
    classification: 'reversible',
    params: [],
    run: async () => {
        const door = getMediaExportDoor();
        if (!door) return NOT_OPEN;
        await askDirectorToPick('The Assistant Director needs you to pick the files to import.', 'Pick files…', () => door.pickAndImport());
        return { ok: true, message: 'I put a "Pick files…" button in front of you (top of the screen) — the browser only opens your files from your own click. Nothing is imported until you pick.', data: { waitingForDirector: true } };
    },
};

export const replaceClipFromDisk: ADTool = {
    key: 'replaceClipFromDisk',
    area: 'muybridge',
    label: 'Replace a clip with a file',
    description:
        'Clip right-click → Replace… — swaps a timeline clip for a file from the computer (same length, linked, nothing ' +
        'uploaded; Ctrl+Z puts the old one back). The browser only opens its file picker from the director\'s own click, so ' +
        'this puts a "Pick the file…" button in front of the director that runs the SAME Replace. Ids from readTimeline.',
    classification: 'reversible',
    params: [{ id: 'clipId', type: 'string', required: true, description: 'The clip id (readTimeline clips[].id).' }],
    run: async (args) => {
        const door = getMediaExportDoor();
        if (!door) return NOT_OPEN;
        const clipId = str(args.clipId);
        const view = getTimelineEditDoor()?.read();
        const clip = view?.clips.find((c) => c.id === clipId);
        if (!clip) return fail(`${clipId ? `Clip ${clipId} is` : 'No clip was named, so it is'} not on the open timeline. Read the timeline (readTimeline) for the real clip ids.`);
        if (clip.locked) return fail(`The ${clip.kind} clip on ${clip.trackName ?? 'its track'} is on a locked track. Unlock it first (setTrackLock).`);
        const what = `the ${clip.kind} clip on ${clip.trackName ?? 'a track'} (${sec(clip.start)}–${sec(clip.end)})`;
        await askDirectorToPick(`The Assistant Director needs you to pick the file to replace ${what}.`, 'Pick the file…', () => door.pickAndReplace(clipId));
        return { ok: true, message: `I put a "Pick the file…" button in front of you — pick the file that replaces ${what}. Nothing changes until you pick; Ctrl+Z puts the old clip back.`, data: { clipId, waitingForDirector: true } };
    },
};

const landingWords = (l: PlaceLanding[]) => l.map((x) => `${x.kind} on ${x.trackName ?? 'a track'} ${sec(x.start)}–${sec(x.end)}`).join(' + ');
/** The director's clips an Overwrite would cover (same track, overlapping by more than 1/100 s). */
function coveredBy(landing: PlaceLanding[]): string[] {
    const view = getTimelineEditDoor()?.read();
    if (!view) return [];
    return view.clips
        .filter((c) => landing.some((l) => c.trackId === l.trackId && c.start < l.end - 0.01 && c.end > l.start + 0.01))
        .map((c) => `the ${c.kind} clip on ${c.trackName ?? 'a track'} (${sec(c.start)}–${sec(c.end)})`);
}
function placePlan(door: MediaExportDoor, args: Record<string, unknown>): { assetId: string; time: number; mode: 'insert' | 'overwrite'; landing: PlaceLanding[]; name: string } | ADToolResult {
    const assetId = str(args.assetId);
    const asset = door.assets().find((a) => a.id === assetId);
    if (!asset) return fail(`${assetId ? `"${assetId}" is` : 'No asset was named, so it is'} not in the Assets panel. Call readMediaAssets for the real ids.`);
    const mode = str(args.mode) || 'insert';
    if (mode !== 'insert' && mode !== 'overwrite') return fail('mode must be "insert" (pushes later clips along) or "overwrite" (covers what is there).');
    const time = num(args.time);
    if (time === null || time < 0) return fail('time must be a number of seconds on the timeline (0 or more).');
    const landing = door.planPlace(assetId, time);
    if (!landing?.length) return fail(`There is no unlocked ${asset.kind === 'audio' ? 'sound' : 'video'} track for "${asset.name}". Nothing was placed. Unlock or add one (setTrackLock / addTrack).`);
    return { assetId, time, mode, landing, name: asset.name };
}
const isRes = (x: unknown): x is ADToolResult => typeof (x as ADToolResult)?.ok === 'boolean';

export const placeMediaOnTimeline: ADTool = {
    key: 'placeMediaOnTimeline',
    area: 'muybridge',
    label: 'Put media on the timeline',
    description:
        'Put a whole item from the Assets panel on the timeline at a time — the SAME Edit → Insert Edit / Overwrite Edit the ' +
        'editor does (the playhead moves there; it lands on the first unlocked video track, a video\'s sound on the first ' +
        'unlocked sound track). mode "insert" pushes later clips along; "overwrite" covers what is there and asks first. ' +
        'One Ctrl+Z puts it back. Asset ids from readMediaAssets.',
    classification: 'reversible',
    params: [
        { id: 'assetId', type: 'string', required: true, description: 'The asset id (readMediaAssets).' },
        { id: 'time', type: 'number', required: true, description: 'Where it starts, in seconds on the timeline.' },
        { id: 'mode', type: 'enum', options: ['insert', 'overwrite'], required: false, description: 'insert (default) or overwrite.' },
    ],
    destroys: (args) => {
        if (str(args.mode) !== 'overwrite') return null;
        const door = getMediaExportDoor();
        if (!door) return null;
        const p = placePlan(door, args);
        if (isRes(p)) return null;
        const under = coveredBy(p.landing);
        return under.length ? `Overwrite ${under.join(', ')} with "${p.name}" at ${sec(p.time)}? Ctrl+Z puts it back.` : null;
    },
    run: (args) => {
        const door = getMediaExportDoor();
        if (!door) return NOT_OPEN;
        const p = placePlan(door, args);
        if (isRes(p)) return p;
        const added = door.place(p.assetId, p.mode, p.time);
        if (!added.length) return fail(`The editor did not put "${p.name}" on the timeline. Nothing changed — tell the director plainly.`);
        return { ok: true, message: `${p.mode === 'insert' ? 'Inserted' : 'Overwrote with'} "${p.name}" at ${sec(p.time)}: ${landingWords(p.landing)}. Ctrl+Z puts it back.`, data: { clipIds: added, mode: p.mode, time: p.time } };
    },
};

export const AD_MEDIA_EXPORT_TOOLS: readonly ADTool[] = [
    exportTimeline, readExport, cropPicture, recreatePictureTool, addPictureToolCard, runPictureToolCard,
    readMediaAssets, importMediaFromDisk, replaceClipFromDisk, placeMediaOnTimeline,
];
