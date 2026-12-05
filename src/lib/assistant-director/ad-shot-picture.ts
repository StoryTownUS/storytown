/* ═══════════════════════════════════════════════════════════════
   Assistant Director — shot pictures (made ON the shot)
   ───────────────────────────────────────────────────────────────
   The picture is made by the storyboard's own generator, by shot id,
   so the shot's Bible pictures ride along as references and the frame
   lands on the card (never a loose image in the chat).

   The constraint (the owner, 2026-10-15): Bible pictures come first.
   If a card a shot uses has no picture, the AD explains the risk
   ("he'll look different in every shot") and only goes ahead when the
   director insists (`anyway: true`) — the director keeps the final say,
   and the choice is recorded on the result.
   ═══════════════════════════════════════════════════════════════ */

import { ENGINE_PARAM } from './ad-picture-tools'; import { acceptPictureWarn, notePictureWarn, pictureWarnAsk } from './ad-pay-warnings';
import type { ADTool, ADToolResult } from './ad-types';
import { useProjectStore } from '@/stores/project-store';
import { waitStoppable } from './ad-wait';
import { storyboardShotName } from './ad-plain-names';
import { readShot } from '@/lib/shot-read'; import { offScreenKinds } from '@/lib/character-kind';
import { useMadePending, dropPending } from '@/components/vpb/made-pending';
// shot-picture-edit is imported LAZILY inside run() (like editShotPictureArea): a static import pulls the
// image-editor + media-store chain into the AD tool registry and breaks registry tests' mocks.

const SHOT_TIMEOUT_MS = 150_000;

/** The Bible cards a shot uses that still have no picture (by id). */
export async function shotCardsWithoutPictures(shotId: string): Promise<string[]> {
    const p = useProjectStore.getState().project;
    const row = p?.shotRows.find((r) => r.id === shotId);
    if (!p || !row) return [];
    const ids = [...(readShot(p, shotId, (await import('@/stores/screenplay-store')).useScreenplayStore.getState().document?.lines ?? [])?.picture ?? []), ...(row.locationId ? [row.locationId] : []), ...(row.propIds ?? [])];
    // AD-FIX F1: a voice / mentioned-only person is never in the picture → never "missing" (a photo-only one keeps a face).
    const off = offScreenKinds(p.bibleEntities, p.scenes);
    return ids
        .map((id) => p.bibleEntities.find((e) => e.id === id))
        .filter((e): e is NonNullable<typeof e> => !!e && !(e.media?.imageRef || e.imageUrl) && off.get(e.id) !== 'voice' && off.get(e.id) !== 'mentioned')
        .map((e) => e.name);
}

/** The shot as the board names it right now: "shot 1A" (storyboardShotName — the code the card shows). */
function shotLabel(shotId: string): string {
    const code = shotCode(shotId);
    return code ? `shot ${code}` : 'this shot';
}

/** "1A" — scene number + letter, the code the storyboard card shows today. null = not a row. */
function shotCode(shotId: string): string | null {
    return storyboardShotName(shotId, useProjectStore.getState().project)?.replace(/^Storyboard Shot /, '') ?? null;
}

/** The shot's first words (its action, else its prompt), for the confirm: the director sees WHICH shot. */
function firstWords(shotId: string): string {
    const row = useProjectStore.getState().project?.shotRows.find((r) => r.id === shotId);
    const words = (row?.action?.trim() || row?.prompt?.trim() || '').split(/\s+/).filter(Boolean);
    return words.length ? `${words.slice(0, 8).join(' ')}${words.length > 8 ? '…' : ''}` : '';
}

/** "shot 1A (“Amanda wakes on the couch…”)" — the label + first words of the shot a tool will REALLY act on. */
function shotNamed(shotId: string): string {
    const w = firstWords(shotId);
    return w ? `${shotLabel(shotId)} (“${w}”)` : shotLabel(shotId);
}

/** "1A" / "shot 1A" / "Storyboard Shot 1A" / "Shot 1A of scene 1" → "1A" (KR-13: the storyboard label, any page). */
const normCode = (s: string) => s.replace(/\s+(of|in)\s+scene\s+\S+\s*$/i, '').replace(/^\s*(storyboard\s+)?shot\s*/i, '').replace(/\s+/g, '').toUpperCase();

/**
 * Step 4b (live: the director asked for 1A, the confirm + the picture went to 1C). THE shot a call acts on: by its
 * `shot` code ("1A" — resolved by the shot's CURRENT code, to its id) and/or its `shotId`. Both given and they
 * disagree → a plain refusal, never a silent other shot. Returns the id, or the reason.
 */
export function resolveShotArgs(args: Record<string, unknown>): { id: string } | { error: string } {
    const p = useProjectStore.getState().project;
    const id = String(args.shotId ?? '').trim();
    const asked = typeof args.shot === 'string' && args.shot.trim() ? normCode(args.shot) : '';
    if (asked) {
        const hit = p?.shotRows.find((r) => shotCode(r.id) === asked);
        if (!hit) return { error: `There is no shot ${asked} on the storyboard right now — nothing was made. Read the project (readProject shotRows[].label) for the current shot codes.` };
        if (id && id !== hit.id) {
            const other = p?.shotRows.some((r) => r.id === id) ? shotNamed(id) : 'a shot that is not on the storyboard';
            return { error: `You asked for shot ${asked}, but the shot id I was given is ${other} — I stopped so I don't make the wrong shot. Nothing was made. Shot ${asked} is ${shotNamed(hit.id)}.` };
        }
        return { id: hit.id };
    }
    if (!id || !p?.shotRows.some((r) => r.id === id)) return { error: "That shot isn't on the storyboard." };
    return { id };
}

/** ad-diner-slips P-2: this call's shot has a picture that was made (paid) but did not land — the card's "Try again" state. */
export function waitingShotPicture(args: Record<string, unknown>): { id: string; name: string } | null {
    const r = resolveShotArgs(args);
    return 'id' in r && useMadePending.getState().pictures[r.id] ? { id: r.id, name: shotLabel(r.id).replace(/^s/, 'S') } : null;
}
/** The call fetches that made picture (free); newOne = the card's "Make a new one instead". */
const fetchesMade = (args: Record<string, unknown>) => !yes(args.newOne) && !!waitingShotPicture(args);

/** How long the AD waits for a background re-cut (a 3D set view) before it says so loudly. */
const CROP_WAIT_MS = 120_000;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * AD-P1: the SAME stale check the storyboard uses (shotSentRefs → STALE_CROP_WORDS). Stale → cut it again
 * with the SAME function the "Make background view" button calls (makeShotBackgroundCrop — one action, two doors),
 * waiting Stop-aware and time-limited. Returns the one line to say, or the loud reason it couldn't
 * (then no picture is asked for — nothing is spent on the picture).
 */
async function recutStaleBackground(id: string, signal?: AbortSignal): Promise<{ line: string; stop?: ADToolResult }> {
    const { shotSentRefs, shotCoverageLine, STALE_CROP_WORDS } = await import('@/lib/coverage/shot-references');
    if (shotSentRefs(id)?.staleWords !== STALE_CROP_WORDS) return { line: '' };
    const name = cap(shotLabel(id));
    const cannot = (why: string): { line: string; stop: ADToolResult } => ({
        line: '',
        stop: { ok: false, message: `${name}'s background cut is out of date and I couldn't cut it again: ${why} Nothing was made — no picture was asked for.`, data: { shotId: id, staleBackground: true } },
    });
    const where = shotCoverageLine(id);
    if (!where) return cannot("I can't find this shot's line in Coverage.");
    const { makeShotBackgroundCrop } = await import('@/components/coverage/background-crop-actions');
    const w = await waitStoppable(makeShotBackgroundCrop(where.sceneId, where.lineId, 'start'), { signal, limitMs: CROP_WAIT_MS });
    if (w.kind === 'stopped') {
        return { line: '', stop: { ok: false, errorKind: 'stopped', message: `Stopped while I was cutting ${shotLabel(id)}'s background again — no picture was asked for.` } };
    }
    if (w.kind === 'timeout') return cannot(`the 3D set view didn't come back in ${Math.round(CROP_WAIT_MS / 1000)} seconds.`);
    if (w.kind === 'error') {
        const why = (w.error instanceof Error ? w.error.message : String(w.error)).trim();
        return cannot(/[.!?]$/.test(why) ? why : `${why}.`);
    }
    // Read it back the way the storyboard will: a cut that is STILL out of date would block the picture again.
    if (shotSentRefs(id)?.staleWords === STALE_CROP_WORDS) return cannot('the new cut is still out of date (the camera, lens or set may still be moving).');
    const note = (w.value as { cleanNote?: string }).cleanNote;
    return { line: `${name}'s background cut was out of date — I cut it again.${note ? ` ${note}` : ''}` };
}

/* ─── AD-FIX F1 (Klotho rerun 2, 2026-11-17): every check BEFORE the pay card ───
   H4/KR-11: missing Bible pictures, a size the engine can't make, the scene's cast stop, the shot's package stop and
   the wrong page are all asked by `shotPictureStop` — in precheck (before any card, nothing spent) AND again at the
   top of run() BEFORE the Prompt Composer, so a refused run never changes the shot. KR-9: the go-ahead-anyway and the
   size reach the tool under every name the brains really sent (`shotPictureArgs`). */

const ANYWAY_KEYS = ['anyway', 'goAhead', 'go_ahead', 'force', 'withoutBiblePictures', 'withoutPictures', 'skipBiblePictures'];
const SIZE_KEYS = ['size', 'resolution', 'pictureSize'];
const yes = (v: unknown) => v === true || v === 1 || (typeof v === 'string' && /^(true|yes|y|1|ok|okay|sure|anyway|go ahead)$/i.test(v.trim()));

/** The call's args as the tool reads them: `anyway` (boolean, from any alias) + `size` (string, from any alias). */
export function shotPictureArgs(args: Record<string, unknown>): Record<string, unknown> & { anyway: boolean; size?: string } {
    const anyway = ANYWAY_KEYS.some((k) => yes(args[k]));
    const size = SIZE_KEYS.map((k) => args[k]).find((v): v is string => typeof v === 'string' && !!v.trim());
    return { ...args, anyway, ...(size ? { size: size.trim() } : {}) };
}

/** The asked size on the storyboard's engine for this shot's film shape — or nothing asked (today's default). */
async function askedSize(id: string, size: string | undefined) {
    if (!size) return null;
    const [{ pictureCell, shotPictureSize }, { useOutputAspect }] = await Promise.all([
        import('@/lib/image-tools/picture-cell'), import('@/stores/output-aspect-store'),
    ]);
    const row = useProjectStore.getState().project?.shotRows.find((r) => r.id === id);
    const cell = pictureCell('text-to-image', undefined, {}, "Make a shot's picture"); // the storyboard's own pick, via the one decider
    if ('error' in cell) return { error: cell.error };
    return shotPictureSize(cell.engine, row?.aspectRatioOverride || useOutputAspect.getState().aspect || '16:9', size);
}

/** The shot's fresh Prompt Composer paragraph as last checked (by shot id) — what the card shows (KR-12). null = the
 *  Composer writes it at the run. ponytail: filled by the async check, read by the sync ask(). */
const composedFor = new Map<string, string | null>(), missingFor = new Map<string, string[]>(); // missingFor: the cards without a picture, filled and read the same way

/** Every reason this call can't run, in the order a director fixes them — or null. Never writes, never spends. */
export async function shotPictureStop(raw: Record<string, unknown>): Promise<{ message: string; data?: Record<string, unknown> } | null> {
    const args = shotPictureArgs(raw);
    const r = resolveShotArgs(args);
    if ('error' in r) return { message: r.error };
    const id = r.id;
    const code = shotCode(id) ?? '';
    if (fetchesMade(args)) return storyboardOpenStop(id, code); // P-2: nothing is made — only the page has to be open
    const p = useProjectStore.getState().project!;
    const missing = await shotCardsWithoutPictures(id); missingFor.set(id, missing);
    if (missing.length && !args.anyway) {
        return {
            message: `${missing.join(', ')} ${missing.length === 1 ? 'has' : 'have'} no Bible picture yet, so ${shotLabel(id)} may not match the other shots. Nothing was made. ` +
                `Make the missing Bible pictures first (makeBiblePicture), or — only if the director says go ahead anyway — call makeShotPicture { "shot": "${code}", "anyway": true }.`,
            data: { needBiblePictures: missing },
        };
    }
    const size = await askedSize(id, args.size);
    if (size && 'error' in size) return { message: size.error, data: { size: args.size } };
    const row = p.shotRows.find((x) => x.id === id)!;
    const { pictureCastStop } = await import('@/lib/coverage/scene-check');
    const cast = pictureCastStop(p, row.sceneId);
    if (cast) return { message: `${cap(shotLabel(id))}: ${cast} Nothing was made.`, data: { shotId: id, castStop: cast } };
    const { pictureGateStop } = await import('@/lib/shot-description/write');
    const gate = await pictureGateStop(id, { anyway: args.anyway });
    if (!gate.ok) return { message: `${shotLabel(id)}: ${gate.message}`, data: { shotId: id, packageStop: gate.message, ...(gate.fix ? { fix: gate.fix.label } : {}) } };
    composedFor.set(id, gate.text); await notePictureWarn(id); // decision 3: the card says its open warnings
    return storyboardOpenStop(id, code);
}

/** The storyboard is open (opened here when it isn't), or the plain reason it can't be. */
async function storyboardOpenStop(id: string, code: string): Promise<{ message: string; data?: Record<string, unknown> } | null> {
    if (typeof window === 'undefined') return { message: 'Pictures are made in the browser.' };
    if (!window.location.pathname.startsWith('/storyboard')) {
        // AD-FIX F4 (H7/KR-13): one ask from the director — the tool opens the Storyboard itself with the SAME
        // navigator + wait the openSection door uses, then goes on to the card. No navigator (headless) → plain refusal.
        const { getADNavigator, openSectionAndWait, notOpenedLine } = await import('./ad-page-wait');
        const nav = getADNavigator();
        if (!nav) return { message: `Found ${shotNamed(id)} on the storyboard, but I can't open the storyboard from here. Open it (openSection storyboard), then call makeShotPicture { "shot": "${code}" } again. Nothing was made.`, data: { shotId: id } };
        const out = await openSectionAndWait('storyboard', nav);
        if (out.kind === 'failed') return { message: `The Storyboard didn't open: ${out.reason}. Nothing was made.`, data: { shotId: id } };
        if (out.kind === 'timeout' || out.kind === 'stopped') return { message: `${notOpenedLine('storyboard', nav)} Nothing was made.`, data: { shotId: id } };
    }
    return null;
}

const firstWordsOf = (text: string, n: number) => { const w = text.trim().split(/\s+/).filter(Boolean); return `${w.slice(0, n).join(' ')}${w.length > n ? '…' : ''}`; };

export const makeShotPicture: ADTool = {
    key: 'makeShotPicture',
    area: 'storyboard',
    label: "Make a shot's picture",
    description:
        "Make the picture for ONE storyboard shot. Name it by its storyboard label as `shot` (\"1A\", \"shot 2C\", \"Shot 1A of scene 1\") — " +
        "the tool finds it on the storyboard from ANY page (no readTimeline / Muybridge lookup needed); a `shotId` from readProject also works, " +
        "and when both are given the tool refuses if they disagree. Say the shot code the tool's result names, never your own guess. " +
        "The picture is made on the shot itself, using its Bible pictures so it matches. Every check runs BEFORE the pay card: missing Bible " +
        "pictures, the size, the scene's cast on the floor plan, the shot's package; off the storyboard the tool opens the Storyboard itself (no openSection call needed). " +
        "A storyboard label like 1A is ALWAYS looked up by makeShotPicture directly — never via readTimeline, Muybridge or Coverage setups. A refusal is a plain answer: say it and its fix, nothing was spent. " +
        "Missing Bible pictures: offer them first (makeBiblePicture); pass anyway=true only when the director says go ahead regardless. " +
        "A size the director asks for goes in `size` (\"smallest\", \"largest\", \"1K\", \"2K\", \"4K\" or pixels) — the engine's real size, or a plain refusal naming what it can make. " +
        "The Prompt Composer writes the shot's paragraph (the card shows it) — do NOT write your own shot paragraph or describe the picture before the card. Spends, so it asks first. " +
        "When the result says the picture was made but couldn't be downloaded / saved, call it again for the same shot: it fetches THAT picture (the card's Try again), free, no card — never offer a new paid one.",
    classification: 'costly',
    freeWhen: fetchesMade,
    params: [
        { id: 'shot', type: 'string', required: false, description: 'The storyboard label the director said, e.g. "1A" (readProject shotRows[].label). Pass it whenever the director named one.' },
        { id: 'shotId', type: 'string', required: false, description: 'The storyboard shot id (from readProject shotIds / shotRows[].id).' },
        { id: 'anyway', type: 'boolean', required: false, description: 'true = the director chose to go ahead without all Bible pictures.' },
        { id: 'size', type: 'string', required: false, description: 'Only when the director asked for a size: "smallest", "largest", "1K", "2K", "4K" or pixels like "1584x672". Left out = the film\'s usual size.' },
        { id: 'newOne', type: 'boolean', required: false, description: 'true ONLY when a made picture is waiting to be fetched and the director asked for a NEW one instead (paid). Left out = the waiting picture is fetched, free.' },
    ],
    // F1 × F3: the executor refuses unknown setting names BEFORE the tool runs, so the names the brains really sent
    // (Klotho rerun 2: Sonnet `goAhead`, Haiku `resolution`) must be declared here to reach shotPictureArgs.
    argAliases: {
        goAhead: 'anyway', go_ahead: 'anyway', force: 'anyway', withoutBiblePictures: 'anyway', withoutPictures: 'anyway', skipBiblePictures: 'anyway',
        resolution: 'size', pictureSize: 'size',
    },
    precheck: async (args) => (await shotPictureStop(args))?.message ?? null,
    ask: (raw) => {
        const args = shotPictureArgs(raw);
        const r = resolveShotArgs(args);
        if ('error' in r) return r.error;
        const missing = missingFor.get(r.id) ?? [];
        const label = shotNamed(r.id);
        // KR-12: the card shows the Prompt Composer's REAL paragraph (the one the picture uses), never the AD's own words.
        const text = composedFor.get(r.id);
        const said = text ? ` Prompt Composer: “${firstWordsOf(text, 40)}”` : text === null ? ' The Prompt Composer writes its paragraph from the shot first.' : '', open = fetchesMade(args) ? '' : pictureWarnAsk(r.id);
        if (missing.length && args.anyway) return `Make ${label} without pictures for ${missing.join(', ')}? It may not match the other shots.${said}${open}`;
        return `Make the picture for ${label}, using its Bible pictures?${said}${open}`;
    },
    run: async (raw, ctx): Promise<ADToolResult> => {
        const args = shotPictureArgs(raw);
        // KR-11: the same checks as before the card, BEFORE the Prompt Composer — a refused run never changes the shot.
        const stop = await shotPictureStop(args);
        if (stop) return { ok: false, message: stop.message, ...(stop.data ? { data: stop.data } : {}) };
        const id = (resolveShotArgs(args) as { id: string }).id;
        const fetching = fetchesMade(args);
        const p = useProjectStore.getState().project!;
        const missing = await shotCardsWithoutPictures(id);
        const size = fetching ? null : await askedSize(id, args.size);
        const sized = size && 'resolution' in size ? size : null;
        // Step 4 (owner 2026-11-16): THE picture gate the Generate button uses (one action, two doors) — the shot's
        // package (words, a location, only present people with cards) or ONE plain stop; the Prompt Composer ALWAYS
        // runs (written now when missing / out of date). Never the old prompt.
        const { composeForPicture } = await import('@/lib/shot-description/write');
        const gate = fetching ? { ok: true as const } : await composeForPicture(id);
        if (!gate.ok) return { ok: false, message: `${shotLabel(id)}: ${gate.message}`, data: { shotId: id, packageStop: gate.message, ...(gate.fix ? { fix: gate.fix.label } : {}) } };
        const { pinShotPictureSize } = await import('@/lib/image-tools/picture-cell');
        const before = p.shotRows.find((r) => r.id === id)?.media?.imageRef;
        const signal = ctx?.signal;
        // AD-P1 (live hole, Maya 1A/1B): an out-of-date background cut BLOCKS the picture (owner rule) — so the
        // AD cuts it again FIRST with the button's own function, says so, then makes the picture. Never a hang.
        const cut: Awaited<ReturnType<typeof recutStaleBackground>> = fetching ? { line: '' } : await recutStaleBackground(id, signal);
        if (cut.stop) return cut.stop;
        const said = (m: string) => (cut.line ? `${cut.line} ${m}` : m);
        // P-2: the director asked for a new one → let the made one go, as the card's "Make a new one instead" does.
        if (!fetching && waitingShotPicture(args)) dropPending('pictures', id);
        // Watch the app's own warnings while this shot renders (e.g. "couldn't load 1 Bible picture —
        // rendering without it"). the owner 2026-10-15: the AD said "made it with its Bible pictures"
        // while the app was warning the face was missing. The AD must catch what the app says.
        const { useErrorLogStore } = await import('@/stores/error-log-store');
        const startedAt = Date.now(), dropAccepted = await acceptPictureWarn(id, fetching ? undefined : ctx?.card);
        // One wait, three plain ends: the storyboard's answer (word for word), Stop (listener + timer cleared
        // at once), or the time limit (said loudly). Never a silent spinner.
        const result = await new Promise<{ ok: boolean; message?: string; stopped?: boolean }>((resolve) => {
            let t: ReturnType<typeof setTimeout> | undefined;
            const end = (d: { ok: boolean; message?: string; stopped?: boolean }) => {
                if (t !== undefined) clearTimeout(t);
                pinShotPictureSize(id, null); dropAccepted();
                window.removeEventListener('storytown:shot-picture-result', on);
                signal?.removeEventListener('abort', onStop);
                resolve(d);
            };
            const on = (e: Event) => {
                const d = (e as CustomEvent<{ shotId: string; ok: boolean; message?: string }>).detail;
                if (d?.shotId !== id) return;
                end(d);
            };
            const onStop = () => end({ ok: false, stopped: true, message: `Stopped — I stopped waiting for ${shotLabel(id)}'s picture. If the storyboard had already started it, it may still land on the card.` });
            if (signal?.aborted) { onStop(); return; }
            t = setTimeout(() => end({ ok: false, message: `The picture for ${shotLabel(id)} took too long (${Math.round(SHOT_TIMEOUT_MS / 1000)} seconds), so I stopped waiting — look at the storyboard card; it may still land.` }), SHOT_TIMEOUT_MS);
            signal?.addEventListener('abort', onStop);
            window.addEventListener('storytown:shot-picture-result', on);
            pinShotPictureSize(id, sized?.resolution ?? null); // H8: the asked size rides this ONE render (by shot id)
            window.dispatchEvent(new CustomEvent('storytown:make-shot-picture', { detail: { shotId: id } }));
        });
        if (result.stopped) return { ok: false, message: `${result.message ?? 'Stopped.'}${cut.line ? ` (Before that: ${cut.line})` : ''}`, errorKind: 'stopped' };
        if (!result.ok && waitingShotPicture({ shotId: id })) {
            return { ok: false, say: said(result.message!), data: { shotId: id, waiting: true },
                message: said(`${result.message} Your next step for ${shotLabel(id)} is makeShotPicture { "shotId": "${id}" } again: it fetches this same picture — free, no card. Never offer a new paid one unless the director asks for a new one.`) };
        }
        if (!result.ok) return { ok: false, message: said(result.message || "The shot's picture didn't come back."), ...(cut.line ? { data: { shotId: id, recut: true } } : {}) };
        const warnings = useErrorLogStore.getState().entries
            .filter((e) => e.timestamp >= startedAt && /Bible|reference|picture|rendering without/i.test(e.message))
            .map((e) => e.message);
        // Check our own work: did a NEW picture actually land on the card?
        const after = useProjectStore.getState().project?.shotRows.find((r) => r.id === id)?.media?.imageRef;
        const landed = !!after && after !== before;
        if (fetching && landed) return { ok: true, data: { shotId: id }, message: `The picture already made for ${shotNamed(id)} is now on its card. Nothing new was made and nothing was spent.${warnings.length ? ` The app warned: ${warnings.join(' ')}` : ''}` };
        const label = shotNamed(id); // Step 4b: the REAL shot (code + first words), never the model's guess
        if (landed && warnings.length) {
            return {
                ok: false,
                message: said(`The picture for ${label} landed, but the app warned: ${warnings.join(' ')} — it may not match the Bible. Offer to redo it.`),
                data: { shotId: id, warnings },
            };
        }
        // Automatic continuity on every shot: the frame against the Bible pictures it should match.
        let continuity: { message: string; issues: unknown[] } | undefined;
        if (landed) {
            const { checkShotContinuity, autoLine } = await import('./ad-continuity');
            const c = await checkShotContinuity(id, { auto: true });
            continuity = { ...c, message: autoLine(c) };
        }
        return {
            ok: landed,
            ...(continuity ? { data: { shotId: id, withoutBible: missing, continuity: continuity.issues } } : {}),
            message: said((continuity?.message ? `${continuity.message} ` : '') + (landed
                ? `Made the picture for ${label}${sized ? ` at ${sized.pixels}` : ''}${missing.length ? ` (without Bible pictures for ${missing.join(', ')}, as you chose)` : ' with its Bible pictures'}.`
                : `The storyboard finished but no new picture landed on ${label} — look at the card for the reason.`)),
            ...(continuity ? {} : { data: { shotId: id, withoutBible: missing } }),
        };
    },
};

export const editShotPictureArea: ADTool = {
    key: 'editShotPictureArea',
    area: 'storyboard',
    label: "Edit part of a shot's picture",
    description:
        "A wrong PART of a storyboard picture (stools in the wrong place, a stray object, a bad sign) → edit just that part " +
        "with this; only redo the whole picture (makeShotPicture) if most of it is wrong. Box optional: if left out I find the " +
        "piece myself. Keeps the old take. Spends, so it asks first. " +
        "`fix` names the change plainly (\"remove the red stools in front of the counter\") — the default engine is the Image tool's edit-by-instruction model (Nano Banana Pro), which needs the thing named; only the box is pasted back. " +
        "Use `after` to say what the area should SHOW afterwards (\"plain diner floor\") — if a mask/fill model was picked for Inpaint only `after` is sent, so never name the removed thing in `after`. " +
        "edits the CURRENT take; to start from an older take, call setShotTake first.",
    classification: 'costly',
    params: [
        { id: 'shotId', type: 'string', required: true, description: 'The storyboard shot id (from readProject shotIds).' },
        { id: 'fix', type: 'string', required: true, description: 'What to change in that part of the picture.' },
        { id: 'box', type: 'object', required: false, description: 'Optional box: { left: 0–1, top: 0–1, right: 0–1, bottom: 0–1 }. If omitted, the fix text is used to locate the area.' },
        { id: 'after', type: 'string', required: false, description: 'What the area should SHOW afterwards (e.g. "plain diner floor"); never name the removed thing here — a fill model would draw it.' },
        ENGINE_PARAM,
    ],
    ask: (args) => {
        const id = String(args.shotId ?? '');
        const label = shotLabel(id);
        const fix = String(args.fix ?? '').trim();
        return `Fix just that part of ${label}: ${fix}?`;
    },
    run: async (args): Promise<ADToolResult> => {
        const id = String(args.shotId ?? '');
        const p = useProjectStore.getState().project;
        if (!p?.shotRows.some((r) => r.id === id)) return { ok: false, message: "That shot isn't on the storyboard." };

        const shotRow = p.shotRows.find((r) => r.id === id);
        if (!shotRow?.media?.imageRef) {
            return { ok: false, message: "That shot has no picture to edit — make it first with makeShotPicture." };
        }

        if (typeof window === 'undefined') return { ok: false, message: 'Picture editing runs in the browser.' };

        const onStoryboard = window.location.pathname.startsWith('/storyboard');
        if (!onStoryboard) {
            if (args.navigateForMe) {
                return {
                    ok: true,
                    message: 'Navigated to the storyboard — now ask again to edit the shot picture.',
                    data: { navigateTo: '/storyboard', autoRetry: true },
                };
            }
            return { ok: false, message: 'Open the storyboard first (openSection storyboard), then ask again.', data: { navigateTo: '/storyboard' } };
        }

        const fix = String(args.fix ?? '').trim();
        if (!fix) {
            return { ok: false, message: 'Say what to change in that part of the picture.' };
        }

        try {
            const { editShotPictureArea: editShotPictureAreaFn } = await import('@/lib/shot-picture-edit');
            const result = await editShotPictureAreaFn({
                shotId: id,
                fix,
                box: args.box,
                ...(args.engine ? { engine: String(args.engine) } : {}),
                after: typeof args.after === 'string' && args.after.trim() ? args.after.trim() : undefined,
            });

            const label = shotLabel(id);
            // No silent switch: every answer says which engine made the take (t_489e743b)
            const madeWith = result.engine?.note ? ' ' + result.engine.note : '';
            // Honest door: if fixDone is false, return ok:false with the note
            if (!result.fixDone) {
                return {
                    ok: false,
                    message: `The edit ran but it didn't take: ${result.fixNote}. The new try is saved as a take (old takes kept) — I can try again with a bigger area or a different picture model. Want me to go back to the previous take? (I can switch it back.)${madeWith}`,
                    data: { shotId: id, pictureKey: result.pictureKey, box: result.box, engine: result.engine },
                };
            }
            return {
                ok: true,
                message: `Fixed that part of ${label}; the old take is kept.${result.fixNote && result.fixNote !== 'Change verified' ? ' ' + result.fixNote : ''}${madeWith}${result.continuity ? ' ' + result.continuity : ''}`,
                data: { shotId: id, pictureKey: result.pictureKey, box: result.box, engine: result.engine },
            };
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'unknown error';
            return { ok: false, message: `Editing ${shotLabel(id)} failed: ${msg}` };
        }
    },
};

export const setShotTake: ADTool = {
    key: 'setShotTake',
    area: 'storyboard',
    label: "Pick which take is current on a shot",
    description:
        "Switch a storyboard shot to a different take (Take A/B/C...). Use when the director says 'go back to Take B' or 'make Take C the current one'. " +
        "Params: shotId (from readProject), take (a letter 'B' or label 'Take B'). Returns the ref that is now current. " +
        "Reversible and free — does NOT spend money. Use BEFORE editShotPictureArea if you need to edit an older take.",
    classification: 'reversible',
    menu: { group: 'Direct', label: 'Switch to a different take', starter: 'Make Take ', icon: 'layers', order: 4 },
    params: [
        { id: 'shotId', type: 'string', required: true, description: 'The storyboard shot id (from readProject shotIds).' },
        { id: 'take', type: 'string', required: true, description: 'The take letter or label (e.g., "B", "Take B").' },
    ],
    ask: (args) => {
        const id = String(args.shotId ?? '');
        const label = shotLabel(id);
        const take = String(args.take ?? '').trim();
        return `Switch ${label} back to Take ${take}?`;
    },
    run: async (args): Promise<ADToolResult> => {
        const id = String(args.shotId ?? '');
        const p = useProjectStore.getState().project;
        if (!p?.shotRows.some((r) => r.id === id)) return { ok: false, message: "That shot isn't on the storyboard." };

        const shotRow = p.shotRows.find((r) => r.id === id);
        if (!shotRow?.media?.imageRef) {
            return { ok: false, message: "That shot has no picture — make it first with makeShotPicture." };
        }

        const take = String(args.take ?? '').trim();
        if (!take) {
            return { ok: false, message: 'Say which take to switch to (e.g., "B", "Take B").' };
        }

        try {
            const { setShotCurrentTake } = await import('@/lib/shot-picture-edit');
            const wasRef = shotRow.media.imageRef;
            const newRef = setShotCurrentTake(id, take);
            // The storyboard card draws its OWN state (hydrated once) — switch it the way its take buttons do,
            // or the director keeps seeing the old picture (live: "Shot 2 is now on Take A", picture unchanged).
            const { getVpbTakeShower } = await import('@/hooks/use-auto-save');
            const show = getVpbTakeShower();
            const shown = show ? show(id, newRef) : null;
            const label = shotLabel(id);
            // Find the label for the reply
            const meta = shotRow.media.imageVersionMeta?.find((m) => m.ref === newRef);
            const takeLabel = meta?.label || take;
            const Label = `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
            const card = shown === false ? ' The open storyboard card could not switch its picture to it — ask the director to click that take on the card.' : '';
            return {
                ok: true,
                message: (wasRef === newRef ? `${Label}: ${takeLabel} was already the current take.` : `${Label}: ${takeLabel} is now the current take.`) + card,
                data: { shotId: id, takeRef: newRef },
            };
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'unknown error';
            return { ok: false, message: msg };
        }
    },
};

/* ─── leftovers-ad 12 (owner rule: one action, two doors): the shot card's "Keep selected" = keepShotTake ───
   The SAME lib/shot-picture-edit keepShotTake the card's handleKeepSelected calls (VpbShotCard) — never a copy here.
   The take becomes current + kept (✓); every other take is HIDDEN under Older takes, never deleted. */
export const keepShotTakeTool: ADTool = {
    key: 'keepShotTake',
    area: 'storyboard',
    label: 'Keep selected (keep a take, hide the others)',
    description:
        "The storyboard shot card's Keep selected — the SAME function the button calls: the take becomes the current, kept one (✓) and " +
        'every other take is HIDDEN under Older takes, never deleted (setShotTake brings one back). Only when the director asks to keep a take. ' +
        'shotId = the Storyboard shot ("1A"); take = a letter "B" or label "Take B" (missing = the current take). Free; nothing is made.',
    classification: 'reversible',
    params: [
        { id: 'shotId', type: 'string', required: true, description: 'The Storyboard shot ("1A", or its id from readStoryboard).' },
        { id: 'take', type: 'string', required: false, description: 'The take to keep: a letter ("B") or label ("Take B"). Missing = the current take.' },
    ],
    run: async (args): Promise<ADToolResult> => {
        const id = String(args.shotId ?? '').trim();
        const row = useProjectStore.getState().project?.shotRows.find((r) => r.id === id);
        if (!row) return { ok: false, message: "That shot isn't on the storyboard. Nothing was kept.", errorKind: 'wrong-target' };
        if (!row.media?.imageVersions?.length) return { ok: false, message: `${shotLabel(id)} has no picture yet, so there is no take to keep — make one first (makeShotPicture). Nothing was kept.`, errorKind: 'wrong-target' };
        const take = String(args.take ?? '').trim() || row.media.imageRef || '';
        try {
            const { keepShotTake } = await import('@/lib/shot-picture-edit');
            const { kept, hidden } = keepShotTake(id, take);
            // The open card draws its own state: show the kept take the way its take buttons do (as setShotTake).
            const { getVpbTakeShower } = await import('@/hooks/use-auto-save');
            const shown = getVpbTakeShower()?.(id, kept) ?? null;
            const label = shotLabel(id), Label = `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
            const takeLabel = row.media.imageVersionMeta?.find((m) => m.ref === kept)?.label || 'its take';
            const card = shown === false ? ' The open storyboard card could not switch its picture to it — ask the director to look at the card.' : '';
            return {
                ok: true,
                message: `${Label}: ${takeLabel} is kept (✓); ${hidden.length} older take${hidden.length === 1 ? '' : 's'} hidden under Older takes, none deleted.${card}`,
                data: { shotId: id, takeRef: kept, hidden },
            };
        } catch (err) {
            return { ok: false, message: `${err instanceof Error ? err.message : String(err)} Nothing was kept.` };
        }
    },
};
