/* ═══════════════════════════════════════════════════════════════
   Make box — GENERATE (owner 2026-11-12). The director's click; no extra "are you sure".
   One action, three doors (card, AD, Make box): this file calls the SAME functions, never a copy.
     - Video → the shot card's own Make it (`getSegmentMaker()` = use-segment-runner `run` + the card's cables),
       with `pin` = the engine the box SHOWED: if the grid would now run another cell, the runner stops loudly and nothing is spent.
       "a new card" → the canvas's own "new shot here" (`getSegmentAdder`) first, then the same run.
     - Picture → the generateImage executor the Generate sheet's onGenerate reaches (runToolApproved → executeADTool),
       with the sheet's own args { prompt, providerId, aspectRatio, quality } — never a second picture pipeline.
   TAKES = N runs, one after another (serial; never parallel GPU jobs). A refusal on take k stops k+1..N and says how
   many landed. Every landed take is MEASURED from the SAVED file (W×H · seconds · sound) before its card shows.
   Deps are injected so the lock tests stub every runner (no paid calls in tests). Pure orchestration, no JSX.
   ═══════════════════════════════════════════════════════════════ */
import type { SegmentRunResult } from '@/components/vpb/ltx/use-segment-runner';
import type { ADExecuteOutcome } from '@/lib/assistant-director/ad-executor';
import type { MediaProbe } from '@/lib/assistant-director/ad-landing-check';
import { NEW_CARD, targetRefusal, type MakeTarget } from './make-target';

export interface MakeResult {
    id: string;
    /** AD-FIX H3 (KR4-9): the project this card belongs to — stamped by `addResult`; another project's chat never shows it. */
    projectId?: string;
    /** When it landed (ms). The chat card's stay counts from HERE — a take that landed while the AD window was closed
     *  is already in the drawer when the window opens (GPU smoke 2026-11-15, item 10). Absent = from when it shows. */
    madeAt?: number;
    mode: 'picture' | 'video';
    ok: boolean;
    /** The shot's take number (video) / this run's number (picture). */
    take?: number;
    /** "Take 2 of 3" — which run of this Generate. */
    run: number;
    runs: number;
    /** Plain words: what happened, or the real reason it didn't. */
    line: string;
    /** "1280×704 · 5 s · with sound" — read from the SAVED file. Absent = not measured (said in `line`). */
    measured?: string;
    /** True only when the saved file was opened and measured. */
    checked: boolean;
    mediaKey?: string;
    shotId?: string;
    clipId?: string;
    cardId?: string;
    /** "In the Bin · on the canvas as the shot's card" */
    where?: string;
    engine?: string;
    /** What Retake repeats (the same run, a new take). */
    again: RetakeSpec;
    /** Video: the vault key the shot's clip showed BEFORE this take landed (what Remove puts back). Absent = first take. */
    prevKey?: string;
    /** Video: the SAVED file carries sound (hasSound). Put back of a first take lays its sound clip only when true. */
    sound?: boolean;
    /** Picture: the run's record (Words sent to the model + Settings used). Video reads the take's own record off its clip. */
    made?: Record<string, string>;
}

export type RetakeSpec =
    | { mode: 'video'; shotId: string; pin: string }
    | { mode: 'picture'; args: PictureArgs };

export interface PictureArgs { prompt: string; providerId: string; aspectRatio: string; quality: 'hd' | '4k';
    /** A your-GPU picture recipe's maker settings (the box's saved choices) — generateImage `settings`, the ONE tool. */
    settings?: import('@/lib/maker-settings').MakerChoices }

export interface MakeRunDeps {
    /** The card's Make it (getSegmentMaker()). null = Muybridge isn't open. */
    maker: () => ((segmentId: string, pin?: string) => Promise<SegmentRunResult>) | null;
    /** The canvas's "new shot here" (getSegmentAdder()). null = Muybridge isn't open. */
    adder: () => ((a: { start: number; job?: 'text-to-video'; prompt?: string; modelPick?: string }) =>
        { ok: true; segment: { id: string } } | { ok: false; error: string }) | null;
    /** Where a new card goes on the timeline (the end of the cut, seconds). */
    timelineEnd: () => number;
    /** The shots in the open film (identity by id). */
    segments: () => ReadonlyArray<{ id: string; clipId?: string; prompt?: string }>;
    /** The shot store's own write (the card's pickers write through it too). */
    update: (id: string, patch: Record<string, unknown>) => void;
    /** The vault key behind a clip's CURRENT take (getClipKeyReader()). */
    clipKey: (clipId: string) => string | null;
    /** Open the SAVED file and measure it (ad-media-probe probeMediaKey). null = could not be checked here. */
    probe: (key: string, kind: 'image' | 'video') => Promise<MediaProbe | null>;
    /** Does the SAVED video file carry sound? null = could not be checked. */
    hasSound: (key: string) => Promise<boolean | null>;
    /** The generateImage executor (executeADTool) — the Generate sheet's door. */
    execute: (call: { tool: string; args: Record<string, unknown> }, opts: { approved: true }) => Promise<ADExecuteOutcome>;
}

let seq = 0;
const rid = () => `mk-${Date.now().toString(36)}-${(seq++).toString(36)}`;
const secs = (s: number) => `${Math.round(s * 10) / 10} s`;

/** Stops after take k: "Take 2 didn't work, so takes 3–4 were not started. 1 of 4 landed." */
export function stoppedLine(failedAt: number, runs: number, landed: number): string {
    if (runs <= 1) return '';
    const rest = failedAt < runs ? ` Take${failedAt + 1 === runs ? ` ${runs} was` : `s ${failedAt + 1}–${runs} were`} not started.` : '';
    return `${rest} ${landed} of ${runs} landed.`.trim();
}

export interface VideoGo {
    target: MakeTarget;
    /** The engine the box SHOWED (videoCell's pick for exactly this shot). Required: Generate never runs "best available". */
    pin: string;
    takes: number;
    /** "a new card" only: the box's settings + words, written onto the new shot before it runs. */
    draft?: Record<string, unknown> & { prompt?: string; modelPick?: string };
}

/** Make a NEW shot card through the canvas's own adder, with the box's draft written on it. Returns its id or the reason. */
export function makeNewCard(deps: MakeRunDeps, draft: VideoGo['draft'] = {}): { ok: true; id: string } | { ok: false; error: string } {
    const add = deps.adder();
    if (!add) return { ok: false, error: 'Muybridge is not open — open Muybridge, then press Generate again. Nothing was made.' };
    const { prompt, modelPick, ...rest } = draft;
    const r = add({ start: deps.timelineEnd(), job: 'text-to-video', ...(prompt ? { prompt } : {}), ...(modelPick ? { modelPick } : {}) });
    if (!r.ok) return { ok: false, error: `${r.error} Nothing was made.` };
    if (Object.keys(rest).length) deps.update(r.segment.id, rest);
    // Read back by id (never a green state behind a failed write).
    if (!deps.segments().some((s) => s.id === r.segment.id)) return { ok: false, error: 'The new card did not land on the canvas. Nothing was made.' };
    return { ok: true, id: r.segment.id };
}

/** Video: N takes of the card's Make it, serial, each read back from the saved file. */
export async function runVideoTakes(go: VideoGo, deps: MakeRunDeps, onResult: (r: MakeResult) => void): Promise<{ landed: number; shotId?: string }> {
    const fail = (line: string, shotId?: string, run = 1): { landed: number; shotId?: string } => {
        onResult({ id: rid(), mode: 'video', ok: false, run, runs: go.takes, line, checked: false, ...(shotId ? { shotId } : {}),
            again: { mode: 'video', shotId: shotId ?? '', pin: go.pin } });
        return { landed: 0, ...(shotId ? { shotId } : {}) };
    };
    const refused = targetRefusal(go.target, deps.segments(), 'video');
    if (refused) return fail(refused);
    if (!go.pin) return fail('No engine is picked for this shot — pick one on the ENGINE chip. Nothing was spent.');
    const make = deps.maker();
    if (!make) return fail('Muybridge is not open — open Muybridge, then press Generate again. Nothing was made.');
    let shotId = go.target as string;
    if (go.target === NEW_CARD) {
        const card = makeNewCard(deps, go.draft);
        if (!card.ok) return fail(card.error);
        shotId = card.id;
    }
    let landed = 0;
    for (let k = 1; k <= go.takes; k++) {
        // Stale target (the shot deleted while takes ran): refuse, never run on another shot.
        if (!deps.segments().some((s) => s.id === shotId)) {
            const tail = stoppedLine(k - 1, go.takes, landed);   // take k never started
            fail(`That shot is no longer in the film.${tail ? ` ${tail}` : ''}`, shotId, k);
            return { landed, shotId };
        }
        // What the shot's clip shows now (by key) — Remove from timeline puts THIS back. No clip yet = first take.
        const clipBefore = deps.segments().find((s) => s.id === shotId)?.clipId;
        const prevKey = clipBefore ? deps.clipKey(clipBefore) ?? undefined : undefined;
        let r: SegmentRunResult;
        try { r = await make(shotId, go.pin); } catch (e) { r = { ok: false, segmentId: shotId, error: e instanceof Error ? e.message : String(e) }; }
        if (!r.ok || !('clipId' in r)) {
            const why = !r.ok ? r.error : 'pending' in r ? `${r.message} It lands on the card when it is done.` : r.message;
            const tail = stoppedLine(k, go.takes, landed);
            onResult({ id: rid(), mode: 'video', ok: false, run: k, runs: go.takes, line: `${why}${tail ? ` ${tail}` : ''}`, checked: false, shotId,
                again: { mode: 'video', shotId, pin: go.pin } });
            return { landed, shotId };
        }
        const m = { ...(await measureVideo(r, k, go, deps)), ...(prevKey ? { prevKey } : {}) };
        if (!m.ok) { const tail = stoppedLine(k, go.takes, landed); onResult({ ...m, line: `${m.line}${tail ? ` ${tail}` : ''}` }); return { landed, shotId }; }
        landed++;
        onResult(m);
    }
    return { landed, shotId };
}

/** S3-2 (owner 2026-11-13: one action, many doors): a take made OUTSIDE the box (the AD's makeSegment / generateVideo)
 *  becomes the SAME result as a Generate take — measured from the saved file, Retake = this shot + engine again. */
export async function takeResult(r: Extract<SegmentRunResult, { clipId: string }>, pin: string, deps: MakeRunDeps, prevKey?: string): Promise<MakeResult> {
    const m = await measureVideo(r, 1, { target: r.segmentId, pin, takes: 1 }, deps);
    return prevKey ? { ...m, prevKey } : m;
}

async function measureVideo(r: Extract<SegmentRunResult, { clipId: string }>, k: number, go: VideoGo, deps: MakeRunDeps): Promise<MakeResult> {
    const base = { id: rid(), madeAt: Date.now(), mode: 'video' as const, ok: true, take: r.take, run: k, runs: go.takes, shotId: r.segmentId, clipId: r.clipId,
        engine: r.engine, where: 'In the Bin · in the shot\'s card on the canvas', again: { mode: 'video' as const, shotId: r.segmentId, pin: go.pin } };
    const key = deps.clipKey(r.clipId);
    if (!key) return { ...base, checked: false, line: `Take ${r.take} was made with ${r.engine}, but its saved file could not be read back — check the card before you use it.` };
    const [p, sound] = await Promise.all([deps.probe(key, 'video'), deps.hasSound(key)]);
    if (!p) return { ...base, mediaKey: key, checked: false, line: `Take ${r.take} was made with ${r.engine} and saved; this browser could not open it to measure it.` };
    if (!p.opens) return { ...base, ok: false, mediaKey: key, checked: false, line: `Take ${r.take} was saved but does not play (${p.why ?? 'unreadable'}).` };
    const measured = [p.width && p.height ? `${p.width}×${p.height}` : null, p.durationS ? secs(p.durationS) : null,
        sound == null ? 'sound not checked' : sound ? 'with sound' : 'no sound'].filter(Boolean).join(' · ');
    return { ...base, mediaKey: key, checked: true, measured, ...(sound != null ? { sound } : {}), line: `Take ${r.take} made with ${r.engine}.` };
}

/** Picture: N runs of the Generate sheet's generateImage executor, serial, each read back from the saved file. */
export async function runPictureTakes(args: PictureArgs, takes: number, deps: MakeRunDeps, onResult: (r: MakeResult) => void): Promise<{ landed: number }> {
    let landed = 0;
    for (let k = 1; k <= takes; k++) {
        const again: RetakeSpec = { mode: 'picture', args };
        let out: ADExecuteOutcome;
        try { out = await deps.execute({ tool: 'generateImage', args: { ...args } }, { approved: true }); } catch (e) {
            out = { status: 'done', result: { ok: false, message: e instanceof Error ? e.message : String(e) } };
        }
        const res = out.status === 'done' ? out.result : null;
        if (!res?.ok) {
            const why = res?.message ?? 'The picture was not made — the app asked for an approval the Make box can\'t give.';
            const tail = stoppedLine(k, takes, landed);
            onResult({ id: rid(), mode: 'picture', ok: false, run: k, runs: takes, line: `${why}${tail ? ` ${tail}` : ''}`, checked: false, again });
            return { landed };
        }
        const d = (res.data ?? {}) as { image?: { mediaKey?: string; label?: string; made?: Record<string, string> }; cardId?: string };
        const key = d.image?.mediaKey;
        const where = `In the Bin${d.image?.label ? ` as "${d.image.label}"` : ''}${d.cardId ? ' · on the canvas as a picture card' : ' · not on the canvas (open Muybridge to place it)'}`;
        const base = { id: rid(), mode: 'picture' as const, ok: true, take: k, run: k, runs: takes, ...(d.cardId ? { cardId: d.cardId } : {}), ...(d.image?.made ? { made: d.image.made } : {}), where, again, line: res.message };
        if (!key) { landed++; onResult({ ...base, checked: false, line: `${res.message} Its saved file could not be found to measure.` }); continue; }
        const p = await deps.probe(key, 'image');
        if (p && !p.opens) {
            const tail = stoppedLine(k, takes, landed);
            onResult({ ...base, ok: false, mediaKey: key, checked: false, line: `The picture was saved but does not open (${p.why ?? 'unreadable'}).${tail ? ` ${tail}` : ''}` });
            return { landed };
        }
        landed++;
        onResult({ ...base, mediaKey: key, checked: !!p, ...(p?.width && p.height ? { measured: `${p.width}×${p.height}` } : {}),
            ...(p ? {} : { line: `${res.message} This browser could not open it to measure it.` }) });
    }
    return { landed };
}

/* ─── Remove from timeline (owner 2026-11-13) — the take leaves the timeline, NEVER deleted (TAKES RULE) ───
   The EXISTING take door only: the version switcher (use-clip-ai, by media key — never a takes[] position) puts the
   shot's PREVIOUS current take back; the removed take stays on the shot as an older take.
   A FIRST take (owner 2026-11-13, "remove means remove — you leave the take on the bin"): the shot's clip leaves the
   timeline through the shot-take doors (muybridge-handle liftShotClip / placeShotTake) — clips only; the asset stays in
   the Bin with its vault key, the shot keeps its take and shows its box again. Put back = the runner's own insert, same asset. */
export interface TakeDoors {
    /** The vault key the clip shows right now (getClipKeyReader()). */
    clipKey: (clipId: string) => string | null;
    /** getSegmentVersionSwitcher() — null = Muybridge isn't open. */
    switcher: ((clipId: string, mediaKey: string) => { ok: true } | { ok: false; error: string }) | null;
    /** The clip the shot has on the timeline now (by shot id). null = none. */
    shotClip: (shotId: string) => string | null;
    /** getShotTakeDoors() — null = Muybridge isn't open. */
    takes: { lift: (shotId: string) => ShotMove; place: (shotId: string, withSound: boolean) => ShotMove } | null;
}
type ShotMove = { ok: true; clipId: string } | { ok: false; error: string };
const NOT_OPEN = 'Muybridge is not open — open it, then try again. Nothing changed.';
export type TakeMove = { ok: true; line: string } | { ok: false; line: string };
/** What Remove / Put back read off a take: a Make result, or any Bin asset on a shot (the AD drawer, ad-drawer-5). */
export type TakeOnShot = Pick<MakeResult, 'take' | 'run' | 'clipId' | 'mediaKey' | 'prevKey' | 'shotId' | 'sound'>;

/** Show the take with `key` on the clip, then read it back. */
function showTake(clipId: string, key: string, d: TakeDoors): { ok: true } | { ok: false; line: string } {
    if (!d.switcher) return { ok: false, line: 'Muybridge is not open — open it, then try again. Nothing changed.' };
    const r = d.switcher(clipId, key);
    if (!r.ok) return { ok: false, line: `${r.error} Nothing changed.` };
    if (d.clipKey(clipId) !== key) return { ok: false, line: 'The timeline did not switch — check the clip\'s Take ◀ ▶. Nothing was deleted.' };
    return { ok: true };
}

export function removeFromTimeline(r: TakeOnShot, d: TakeDoors): TakeMove {
    const n = r.take ?? r.run;
    if (!r.clipId || !r.mediaKey) return { ok: false, line: `Take ${n}'s saved file was not read back, so the box can't tell which take to take off — use Take ◀ ▶ on the clip. Nothing changed.` };
    if (!r.prevKey) return liftFirstTake(r, n, d);
    if (d.clipKey(r.clipId) !== r.mediaKey) return { ok: false, line: `Take ${n} is not on the timeline now (another take is showing). Nothing changed.` };
    const s = showTake(r.clipId, r.prevKey, d);
    return s.ok ? { ok: true, line: `Take ${n} is off the timeline — the earlier take is back. Take ${n} stays on the shot as an older take.` } : s;
}

/** One click brings it back: the removed take shows on the timeline again (same door). */
export function putBackOnTimeline(r: TakeOnShot, d: TakeDoors): TakeMove {
    const n = r.take ?? r.run;
    if (!r.clipId || !r.mediaKey) return { ok: false, line: 'This take has no saved file to put back. Nothing changed.' };
    if (!r.prevKey) return placeFirstTake(r, n, d);
    const s = showTake(r.clipId, r.mediaKey, d);
    return s.ok ? { ok: true, line: `Take ${n} is back on the timeline.` } : s;
}

/** First take off: the clip leaves the timeline, the take stays in the Bin and on the shot. Read back by shot id. */
function liftFirstTake(r: TakeOnShot, n: number, d: TakeDoors): TakeMove {
    if (!r.shotId) return { ok: false, line: `Take ${n} is not tied to a shot, so the box can't tell which clip to take off. Nothing changed.` };
    const cid = d.shotClip(r.shotId);
    if (!cid || d.clipKey(cid) !== r.mediaKey) return { ok: false, line: `Take ${n} is not on the timeline now. Nothing changed.` };
    if (!d.takes) return { ok: false, line: NOT_OPEN };
    const l = d.takes.lift(r.shotId);
    if (!l.ok) return { ok: false, line: `${l.error} Nothing changed.` };
    if (d.shotClip(r.shotId) || d.clipKey(cid)) return { ok: false, line: `Take ${n} is still on the timeline — check the shot. Nothing was deleted.` };
    return { ok: true, line: `Take ${n} is off the timeline — it stays in the Bin and on the shot. Put back on timeline brings it back.` };
}

/** First take back: the SAME asset re-placed at the shot's range (the runner's insert), read back by key. */
function placeFirstTake(r: TakeOnShot, n: number, d: TakeDoors): TakeMove {
    if (!r.shotId) return { ok: false, line: `Take ${n} is not tied to a shot. Nothing changed.` };
    if (!d.takes) return { ok: false, line: NOT_OPEN };
    const p = d.takes.place(r.shotId, r.sound === true);
    if (!p.ok) return { ok: false, line: `${p.error} Nothing changed.` };
    if (d.clipKey(p.clipId) !== r.mediaKey) return { ok: false, line: `A clip went back on the shot's spot, but it does not show take ${n} — check it.` };
    return { ok: true, line: `Take ${n} is back on the timeline.${r.sound == null ? ' Its sound was never checked, so no sound clip was laid under it.' : ''}` };
}
