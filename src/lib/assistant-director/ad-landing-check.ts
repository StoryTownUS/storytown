/**
 * ad-landing-check — the MEDIA RESULT CHECK (AD truth, stage 1).
 *
 * The hole: a tool that MAKES something (picture, video, sound) returned ok:true as soon as its own code
 * reached the end. Nobody looked whether the file really exists. A request can come back "done" with a
 * key that points at nothing (save failed, empty file, wrong kind of file, clip never reached the timeline).
 * Then the AD says "Made it ✓" and the director finds an empty card.
 *
 * The rule: after ANY tool result that claims media, the executor runs this check BEFORE the AD sees the
 * result. We read the file back from the vault (the same `getMedia` the app plays from):
 *   - it must exist and not be empty,
 *   - it must be the kind claimed (an image is image/*, a video video/*, a sound audio/*),
 *   - a claimed Bin item must be in the Bin with that same file,
 *   - a claimed timeline clip must be on the timeline, and its file must read back.
 * Any miss → the result becomes a LOUD failure naming what is missing. Never a green over a hole.
 * A pass appends one plain line ("Checked: …") so "Show work steps" shows the proof.
 *
 * Pure core (`claimsIn`, `checkLanding` with injected readers) so it is tested without a browser.
 */

import { plainNamesNow } from './ad-plain-names';

export type MediaKind = 'image' | 'video' | 'audio';

export interface LandingClaim {
    kind: MediaKind;
    /** Vault key the result says holds the file. */
    mediaKey?: string;
    /** Bin item the result says it filed. */
    binAssetId?: string;
    /** Timeline clip the result says it made (Muybridge). */
    clipId?: string;
    /** Storyboard shot whose card should now hold the picture. */
    shotId?: string;
    /** Plain words for the message ("the image", "clip c-12"). */
    what: string;
    /** Frame shape that was asked for ('16:9' …), when known — the file's real shape is compared to it. */
    expectAspect?: string;
    /** Seconds the tool says the FILE is (a take's fileSeconds), when known. */
    expectSeconds?: number;
    /** The W×H the tool PROMISED before it ran (a GPU tool's `makes`): a different saved size is a PROBLEM, not a
     *  warning. exact = to the pixel (Tiled Fusion); otherwise within one 32-px latent step. */
    expectSize?: { width: number; height: number; exact: boolean };
    /** A container fact read from the saved file's bytes (no decoder): alpha = ProRes 4444 with an alpha plane,
     *  sound = a sound stream, exr16 = the saved EXR zip: ≥1 EXR, all 16-bit half, expectSize W×H, expectFrames frames. */
    container?: 'alpha' | 'sound' | 'exr16';
    /** Don't decode it (a browser cannot play ProRes / EXR) — the container check is the deep look. */
    noDecode?: boolean;
    /** SDR to HDR: the EXR frames the zip must hold (the clip's frames, 8k+1). */
    expectFrames?: number;
    /** OR-8 (owner 2026-11-13): the engine's spec says it makes sound and the shot's sound was not Off — a file with
     *  no sound stream is made and saved, but NOT as asked ("came back without sound"). */
    expectSound?: boolean;
    /** GPU TEST H1: the length / size the director ASKED for (the call's own args) — a file that is not it is said
     *  ("6.0 s long — 1 s was asked"), never silent. Size = "480p" / "1280×704". */
    askedSeconds?: number;
    askedSize?: string;
}

/** What the file really is, read by decoding it (the same way the app plays it). */
export interface MediaProbe {
    /** false = the file would not open (decode failed). */
    opens: boolean;
    width?: number;
    height?: number;
    durationS?: number;
    /** Average brightness 0–255 of a sample frame (pictures and videos). */
    meanLuma?: number;
    /** Share 0–1 of the sample frame's pixels brighter than LIT_LUMA: "is anything there?". A small subject
     *  on black (a layer, a night shot) has a near-0 average but a real lit share. Missing = old probe. */
    litShare?: number;
    /** Why it would not open, plain words. */
    why?: string;
}

export interface LandingReaders {
    /** Read the stored file back (media-store getMedia). null = not there. */
    readFile: (mediaKey: string) => Promise<{ size: number; type: string } | null>;
    /** The Bin item with this id, or null. */
    binItem: (binAssetId: string) => { mediaKey: string } | null;
    /** The timeline clip with this id (+ the vault key behind it), or null when it is not on the timeline.
     *  `savedMediaKey` = the key the timeline SAVER would write (what a reload reads; null = lost on reload).
     *  When given it is the one checked — the live key alone once said "saved" for a session-only sound (H-RUN-109). */
    timelineClip: (clipId: string) => { kind: string; mediaKey: string | null; savedMediaKey?: string | null } | null;
    /** The picture key on a storyboard shot card right now, or null. */
    shotPicture: (shotId: string) => string | null;
    /** OPTIONAL deep look: decode the file (opens? shape? length? black?). null = could not be checked
     *  (e.g. timed out) — then only the shallow checks count, and the line says so. */
    probe?: (mediaKey: string, kind: MediaKind) => Promise<MediaProbe | null>;
    /** OPTIONAL: the saved file's bytes (container checks: alpha plane, sound stream, EXR). null = not there. */
    readBytes?: (mediaKey: string) => Promise<Uint8Array | null>;
}

export interface LandingVerdict {
    ok: boolean;
    /** What is missing, plain words, one per problem. */
    problems: string[];
    /** What was confirmed, plain words. */
    checked: string[];
    /** It IS made and saved, but not as asked (wrong shape, all black, shorter). The result stays a
     *  success; these are put in front of the AD as facts it must tell the director. */
    warnings: string[];
}

/** Average brightness at/below this MAY be a black frame (0–255) — only if nothing in it is lit (isBlackFrame). */
export const BLACK_LUMA = 3;
/** A pixel brighter than this (0–255) is something visible, not black/codec noise. */
export const LIT_LUMA = 24;
/** At least this share of lit pixels = something is there (0.05% ≈ 18 px of a 256×144 sample; a stray pixel is not). */
export const MIN_LIT_SHARE = 0.0005;

/** Brightness facts of one RGBA frame (canvas getImageData data). Pure: the probe and tests share it. */
export function lumaStats(rgba: ArrayLike<number>): { meanLuma: number; litShare: number } {
    const n = Math.floor(rgba.length / 4);
    if (!n) return { meanLuma: 0, litShare: 0 };
    let sum = 0, lit = 0;
    for (let i = 0; i < n * 4; i += 4) {
        const l = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
        sum += l;
        if (l > LIT_LUMA) lit++;
    }
    return { meanLuma: sum / n, litShare: lit / n };
}

/** "Completely black" = NOTHING is there: dark on average AND (when measured) no visible lit part.
 *  Dark-on-average alone is not black (hole #44: a woman alone on black, 0.7% of the frame). Same rule for
 *  pictures and clips. Not measured → false (never a fake "black"). */
export function isBlackFrame(p: Pick<MediaProbe, 'meanLuma' | 'litShare'>): boolean {
    if (typeof p.meanLuma !== 'number' || p.meanLuma > BLACK_LUMA) return false;
    return typeof p.litShare !== 'number' || p.litShare < MIN_LIT_SHARE;
}
/** Shapes may differ by this much (engines round sizes, e.g. 1280×704 for 16:9). */
export const ASPECT_TOLERANCE = 0.04;

export function aspectNumber(a: string | undefined): number | null {
    const m = /^(\d+(?:\.\d+)?)\s*[:x×/]\s*(\d+(?:\.\d+)?)$/.exec(String(a ?? '').trim());
    if (!m) return null;
    const w = Number(m[1]), h = Number(m[2]);
    return w > 0 && h > 0 ? w / h : null;
}
function shapeName(w: number, h: number): string {
    const r = w / h;
    for (const n of ['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '21:9']) {
        if (Math.abs(r - aspectNumber(n)!) / aspectNumber(n)! <= ASPECT_TOLERANCE) return n;
    }
    return r > 1 ? 'wide' : 'tall';
}

/** Smaller than this is not a real picture/video/sound (a header, an error page saved as a file). */
export const MIN_BYTES = 64;
/** A real sound is more than a header: under 1 KB is not a recording (H-RUN-109). */
export const MIN_AUDIO_BYTES = 1024;

const KIND_FIELDS: Array<[string, MediaKind]> = [['image', 'image'], ['video', 'video'], ['audio', 'audio']];

function rec(v: unknown): Record<string, unknown> | null {
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
function str(v: unknown): string | undefined {
    return typeof v === 'string' && v.trim() ? v : undefined;
}

/**
 * What a tool result CLAIMS it made. Pure. Reads the shapes the AD tools return today:
 *  - `{ image | video | audio: { mediaKey, binAssetId } }`  (generateImage/Voice/Sfx/Music, lipsync, perfTransfer)
 *  - a Muybridge take `{ ok:true, clipId, segmentId, take }`  (makeSegment / makeShotAtEnd / upscale)
 *  - makeShotPicture `{ shotId }` with tool key makeShotPicture / makeShotPictures
 * Anything else claims nothing → no check (free tools, reads).
 */
export function claimsIn(toolKey: string, data: unknown, expect: { aspect?: string; seconds?: number; size?: string } = {}): LandingClaim[] {
    const d = rec(data);
    if (!d) return [];
    // ad-approval-loop-2: a batch (makeToolCard cardIds) claims what EACH of its runs claims — every file read back.
    if (Array.isArray(d.each)) return d.each.flatMap((x) => claimsIn(toolKey, x, expect));
    const out: LandingClaim[] = [];
    const ex = (o: LandingClaim): LandingClaim => (expect.aspect ? { ...o, expectAspect: expect.aspect } : o);
    for (const [field, kind] of KIND_FIELDS) {
        const m = rec(d[field]);
        if (!m) continue;
        const mediaKey = str(m.mediaKey);
        const binAssetId = str(m.binAssetId) ?? str(d.binAssetId);
        // No key = the tool already said plainly it is only on screen (binLanding). Nothing durable to check.
        if (!mediaKey) continue;
        // F-1/F-3: a tool card's asked size (`makes`) is a promise checked on the SAVED file, same as a GPU tool's.
        const z = rec(m.makes);
        const expectSize = z && typeof z.width === 'number' && z.width > 0 && typeof z.height === 'number' ? { width: z.width, height: z.height, exact: z.exact === true } : undefined;
        out.push(ex({ kind, mediaKey, ...(binAssetId ? { binAssetId } : {}), what: `the ${kind === 'audio' ? 'sound' : kind}`, ...(expectSize ? { expectSize } : {}) }));
    }
    const clipId = str(d.clipId);
    if (clipId && (d.take !== undefined || str(d.segmentId))) {
        // Kind is read from the timeline itself (a sound job lands on a sound track).
        const fileSeconds = typeof d.fileSeconds === 'number' ? d.fileSeconds : undefined;
        // A GPU tool's promise (runGpuTool `makes`, said on the ask card before the run) is checked on the SAVED file.
        const m = rec(d.makes);
        const expectSize = m && typeof m.width === 'number' && m.width > 0 && typeof m.height === 'number' ? { width: m.width, height: m.height, exact: m.exact === true } : undefined;
        // S25 (live: "…not 16:9 as asked — clip clip-1794875351605-ksilrao80"): the shot's name, never a clip id.
        const seg = str(d.segmentId);
        const shot = seg ? plainNamesNow(`shot ${seg}`) : '';
        out.push(ex({ kind: 'video', clipId, what: /^Shot /.test(shot) ? shot : 'the clip', ...(fileSeconds ? { expectSeconds: fileSeconds } : {}),
            ...(expect.seconds && expect.seconds > 0 ? { askedSeconds: expect.seconds } : {}), ...(expect.size ? { askedSize: expect.size } : {}),
            ...(expectSize ? { expectSize } : {}), ...(d.readBack === 'sound' ? { container: 'sound' as const } : {}),
            ...(d.expectSound === true ? { expectSound: true } : {}) }));
        const master = str(d.masterKey);
        if (master) out.push({ kind: 'video', mediaKey: master, what: d.readBack === 'exr16' ? 'the 16-bit EXR frames (zip)' : 'the professional master', noDecode: true,
            ...(d.readBack === 'alpha' ? { container: 'alpha' as const } : d.readBack === 'exr16' ? { container: 'exr16' as const,
                ...(expectSize ? { expectSize } : {}), ...(m && typeof m.frames === 'number' ? { expectFrames: m.frames } : {}) } : {}) });
    }
    const shotId = str(d.shotId);
    if (shotId && /^makeShotPictures?$/.test(toolKey)) {
        out.push(ex({ kind: 'image', shotId, what: `the picture on the shot card` }));
    }
    // storyboard-doors-1: a picture fix saved as a new take on a Storyboard shot — the file, AND it is the card's current take.
    const takeRef = str(d.takeRef);
    if (shotId && takeRef) out.push(ex({ kind: 'image', shotId, mediaKey: takeRef, what: 'the new take on the shot card' }));
    return out;
}

function kindOfType(type: string): MediaKind | null {
    const t = type.toLowerCase();
    if (t.startsWith('image/')) return 'image';
    if (t.startsWith('video/')) return 'video';
    if (t.startsWith('audio/')) return 'audio';
    return null;
}

function mb(size: number): string {
    return size >= 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;
}

async function checkFile(key: string, kind: MediaKind, what: string, r: LandingReaders, v: LandingVerdict,
    expect?: Pick<LandingClaim, 'expectAspect' | 'expectSeconds' | 'expectSize' | 'container' | 'noDecode' | 'expectFrames' | 'expectSound' | 'askedSeconds' | 'askedSize'>): Promise<void> {
    let f: { size: number; type: string } | null;
    try {
        f = await r.readFile(key);
    } catch (e) {
        v.problems.push(`${what}: the saved file could not be read back (${e instanceof Error ? e.message : String(e)})`);
        return;
    }
    if (!f) { v.problems.push(`${what}: no file is saved under its key — nothing really landed`); return; }
    if (f.size < (kind === 'audio' ? MIN_AUDIO_BYTES : MIN_BYTES)) { v.problems.push(`${what}: the saved file is empty (${f.size} bytes)`); return; }
    const got = expect?.container === 'exr16' && f.type === 'application/zip' ? null : kindOfType(f.type);
    // A sound must be saved AS a sound (audio/*, or a video file carrying it) — an unknown type is not proof.
    if (kind === 'audio' && got === null) { v.problems.push(`${what}: the saved file is not a sound (type "${f.type || 'none'}")`); return; }
    // A video file can carry the sound of a sound clip (mp4 with audio only) — accept video for audio, never image.
    const fits = got === null || got === kind || (kind === 'audio' && got === 'video');
    if (!fits) { v.problems.push(`${what}: the saved file is ${got === 'image' ? 'a picture' : got === 'audio' ? 'a sound' : 'a video'}, not ${kind === 'image' ? 'a picture' : kind === 'audio' ? 'a sound' : 'a video'}`); return; }
    v.checked.push(`${what} is saved (${mb(f.size)}${got === null ? (f.type ? `, ${f.type}` : ', file type not recorded') : ''})`);
    if (r.probe && !expect?.noDecode) await deepLook(key, kind, what, r.probe, v, expect);
    if (expect?.container) await containerLook(key, expect.container, what, r, v, expect);
    if (expect?.expectSound && kind === 'video') await soundLook(key, what, r, v);
}

/** OR-8: the engine says it makes sound → the saved file must carry a sound stream; none = a warning (made, not as asked). */
async function soundLook(key: string, what: string, r: LandingReaders, v: LandingVerdict): Promise<void> {
    if (!r.readBytes) { v.checked.push(`${what}: sound not looked at`); return; }
    const { hasSoundStream } = await import('@/lib/ltx-gpu-tools');
    let b: Uint8Array | null;
    try { b = await r.readBytes(key); } catch { b = null; }
    if (!b) { v.checked.push(`${what}: sound not looked at (the file could not be read)`); return; }
    if (hasSoundStream(b)) v.checked.push(`${what}: has sound`);
    else v.warnings.push(`${what} came back without sound`);
}

/** Read the saved file's bytes for the one fact a decoder can't give: alpha plane / sound stream / half-float EXR. */
async function containerLook(key: string, c: NonNullable<LandingClaim['container']>, what: string, r: LandingReaders, v: LandingVerdict,
    expect?: Pick<LandingClaim, 'expectSize' | 'expectFrames'>): Promise<void> {
    if (!r.readBytes) { v.checked.push(`${what}: not looked inside`); return; }
    const { proresHasAlpha, hasSoundStream, exrZipFacts, exrZipProblems } = await import('@/lib/ltx-gpu-tools');
    let b: Uint8Array | null;
    try { b = await r.readBytes(key); } catch { b = null; }
    if (!b) { v.problems.push(`${what}: the saved file could not be read back`); return; }
    if (c === 'exr16') { // the zip opened for real: every frame's header — 16-bit half, W×H, frame count
        const f = await exrZipFacts(b).catch(() => null);
        const p = exrZipProblems(f, { width: expect?.expectSize?.width ?? f?.width ?? 0, height: expect?.expectSize?.height ?? f?.height ?? 0,
            frames: expect?.expectFrames, exact: expect?.expectSize?.exact });
        if (p.length) v.problems.push(...p.map((x) => `${what}: ${x}`));
        else v.checked.push(`${what}: ${f!.frames} EXR frames, 16-bit half, ${f!.width}×${f!.height}`);
        return;
    }
    const [ok, yes, no] = c === 'alpha' ? [proresHasAlpha(b), 'ProRes 4444 with an alpha plane', 'has no alpha plane']
        : [hasSoundStream(b), 'has a sound stream', 'has no sound stream'];
    if (ok) v.checked.push(`${what}: ${yes}`); else v.problems.push(`${what} ${no}`);
}

/** Open the file for real: it must decode; then shape, length and black are compared to what was asked. */
async function deepLook(key: string, kind: MediaKind, what: string, probe: NonNullable<LandingReaders['probe']>,
    v: LandingVerdict, expect?: Pick<LandingClaim, 'expectAspect' | 'expectSeconds' | 'expectSize' | 'askedSeconds' | 'askedSize'>): Promise<void> {
    let p: MediaProbe | null;
    try { p = await probe(key, kind); } catch { p = null; }
    // matte-to-timeline (owner 2026-11-27): a file that could not be opened is NEVER under "Checked" — said plainly instead.
    if (!p) { v.warnings.push(`${what}: I could not open it in this browser to look inside, so its picture, size and length are NOT confirmed`); return; }
    if (!p.opens) { v.problems.push(`${what}: the saved file will not open${p.why ? ` (${p.why})` : ''} — it is broken`); return; }
    const bits: string[] = [];
    if (p.width && p.height) {
        bits.push(`${p.width}×${p.height}`);
        const want = aspectNumber(expect?.expectAspect);
        if (want && Math.abs(p.width / p.height - want) / want > ASPECT_TOLERANCE) {
            v.warnings.push(`${what} came out ${shapeName(p.width, p.height)} (${p.width}×${p.height}), not ${expect!.expectAspect} as asked`);
        }
        const z = expect?.expectSize;
        if (z && (z.exact ? p.width !== z.width || p.height !== z.height : Math.abs(p.width - z.width) > 32 || Math.abs(p.height - z.height) > 32)) {
            v.problems.push(`${what} is ${p.width}×${p.height}, not the ${z.width}×${z.height} promised before the run`);
            return;
        }
        if (expect?.askedSize && !sizeIsAsked(p.width, p.height, expect.askedSize)) v.warnings.push(`${what} is ${p.width}×${p.height} — ${expect.askedSize} was asked`);
    } else if (expect?.expectSize) {
        v.problems.push(`${what}: its size could not be read, so the promised ${expect.expectSize.width}×${expect.expectSize.height} is not confirmed`);
        return;
    }
    if (kind === 'audio' && typeof p.durationS !== 'number') { v.problems.push(`${what}: the saved sound has no readable length — nothing plays`); return; }
    if (typeof p.durationS === 'number' && kind !== 'image') {
        if (!(p.durationS > 0.1)) { v.problems.push(`${what}: the saved file has no length (0 s) — nothing plays`); return; }
        bits.push(`${p.durationS.toFixed(1)} s`);
        if (typeof expect?.expectSeconds === 'number' && expect.expectSeconds - p.durationS > 0.5) {
            v.warnings.push(`${what} is only ${p.durationS.toFixed(1)} s long, not the ${expect.expectSeconds.toFixed(1)} s reported`);
        }
        // ponytail: 0.5 s slack — LTX's 8n+1 frames make 1.04 s for 1 s; a whole second off is a different length.
        if (typeof expect?.askedSeconds === 'number' && Math.abs(expect.askedSeconds - p.durationS) > 0.5) {
            v.warnings.push(`${what} is ${p.durationS.toFixed(1)} s long — ${expect.askedSeconds} s was asked`);
        }
    }
    if (kind !== 'audio' && isBlackFrame(p)) v.warnings.push(`${what} is completely black`);
    v.checked.push(`${what} opens${bits.length ? ` (${bits.join(', ')})` : ''}`);
}

/** GPU TEST H1 (pure): is W×H the size asked? "480p" = the short side within one 64-px step; "1280×704" = each side
 *  within one 64-px step (the GPU snaps to 32 / 64). Words that are no size → true (nothing to compare). */
export function sizeIsAsked(w: number, h: number, asked: string): boolean {
    const a = asked.trim().toLowerCase().replace(/\s+/g, '');
    const px = /^(\d{2,5})[x×*](\d{2,5})$/.exec(a);
    if (px) return Math.abs(w - Number(px[1])) <= 64 && Math.abs(h - Number(px[2])) <= 64;
    const tier = a === '4k' ? 2160 : Number(/^(\d{3,4})p$/.exec(a)?.[1] ?? NaN);
    return !Number.isFinite(tier) || Math.abs(Math.min(w, h) - tier) <= 64;
}

/** Read back every claim. ok only when EVERY claim is really there. */
export async function checkLanding(claims: readonly LandingClaim[], r: LandingReaders): Promise<LandingVerdict> {
    const v: LandingVerdict = { ok: true, problems: [], checked: [], warnings: [] };
    for (const c of claims) {
        if (c.mediaKey) await checkFile(c.mediaKey, c.kind, c.what, r, v, c);
        if (c.binAssetId) {
            const b = r.binItem(c.binAssetId);
            if (!b) v.problems.push(`${c.what}: it is not in the Bin (said Bin id ${c.binAssetId})`);
            else if (c.mediaKey && b.mediaKey !== c.mediaKey) v.problems.push(`${c.what}: the Bin item holds a different file than the one made`);
            else v.checked.push(`it is in the Bin`);
        }
        if (c.clipId) {
            const clip = r.timelineClip(c.clipId);
            if (!clip) v.problems.push(`${c.what} is not on the timeline`);
            else if (!(clip.savedMediaKey === undefined ? clip.mediaKey : clip.savedMediaKey)) v.problems.push(`${c.what} is on the timeline but no saved file is behind it (it would be lost on reload)`);
            else await checkFile((clip.savedMediaKey === undefined ? clip.mediaKey : clip.savedMediaKey)!, clip.kind === 'audio' ? 'audio' : clip.kind === 'image' ? 'image' : 'video', `${c.what} (on the timeline)`, r, v,
                clip.kind === 'audio' ? { expectSeconds: c.expectSeconds, askedSeconds: c.askedSeconds } : c);
        }
        if (c.shotId) {
            const key = r.shotPicture(c.shotId);
            if (!key) v.problems.push(`${c.what}: the card has no picture`);
            else if (c.mediaKey && key !== c.mediaKey) v.problems.push(`${c.what}: the card's current take is another picture, not the one made`);
            else if (!c.mediaKey) await checkFile(key, 'image', c.what, r, v, c);
        }
    }
    v.ok = v.problems.length === 0;
    return v;
}

/** The plain line added to a passing result (shown in "Show work steps", read by the AD). */
export function checkedLine(v: LandingVerdict): string {
    return (v.checked.length ? ` Checked: ${v.checked.join('; ')}.` : '') + warningLine(v);
}

/** Marks a result that is made but NOT as asked. The reply check reads this marker. */
export const NOT_AS_ASKED = '⚠ Check this:';
export function warningLine(v: LandingVerdict): string {
    return v.warnings.length
        ? ` ${NOT_AS_ASKED} ${v.warnings.join('; ')}. Tell the director this plainly in your reply — it is made and saved, but may not be what they wanted (unless they asked for exactly this).`
        : '';
}

/** The loud failure text that REPLACES a success whose media is not really there. */
export function failedLine(original: string, v: LandingVerdict): string {
    return `The tool reported success ("${original.slice(0, 160)}${original.length > 160 ? '…' : ''}"), ` +
        `but the result check failed: ${v.problems.join('; ')}. Do NOT tell the director it was made. ` +
        `Say plainly what is missing and offer to try again.`;
}

/** Live readers (browser). Imported lazily by the executor so tests/headless never load the vault. */
export async function liveReaders(): Promise<LandingReaders> {
    const { getMedia } = await import('@/lib/media-store');
    const { readBinAssets } = await import('@/lib/bin-store');
    const { useProjectStore } = await import('@/stores/project-store');
    const { getClipKeyReader } = await import('@/components/vpb/ltx/muybridge-handle');
    return {
        readFile: async (key) => {
            const b = await getMedia(key);
            return b ? { size: b.size, type: b.type || '' } : null;
        },
        binItem: (id) => {
            const a = readBinAssets().find((x) => x.id === id);
            return a ? { mediaKey: a.mediaKey } : null;
        },
        timelineClip: (clipId) => getClipKeyReader()?.(clipId) ?? null,
        shotPicture: (shotId) =>
            useProjectStore.getState().project?.shotRows.find((r) => r.id === shotId)?.media?.imageRef ?? null,
        probe: async (key, kind) => (await import('./ad-media-probe')).probeMediaKey(key, kind),
        readBytes: async (key) => { const b = await getMedia(key); return b ? new Uint8Array(await b.arrayBuffer()) : null; },
    };
}
