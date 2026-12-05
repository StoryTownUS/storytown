/* ═══════════════════════════════════════════════════════════════
   Continuity — the AD's script-supervisor eye (the owner, 2026-10-15)
   ───────────────────────────────────────────────────────────────
   Automatic, never asked for: once every story card has its picture,
   and after every shot picture, the AD LOOKS at the pictures together
   and flags what won't cut together (a marble-table café vs a croissant
   on wood). It never changes anything itself — it tells the director and
   offers the fix (usually a Change on the card that's off).
   H-RT-16 (owner 2026-11-13): an automatic look is a PAID call nobody asked
   for — it runs only when the director turned "Automatic continuity checks"
   on in Settings → Assistant Director (default off). Callers that run it on
   their own pass `{ auto: true }`; an asked look (bibleStatus lookAtAll, a
   picture edit's own fix check) never does.
   ═══════════════════════════════════════════════════════════════ */

import { offerFromBody } from '@/lib/llm/brain-offer';
import { useProjectStore } from '@/stores/project-store';
import { readShot } from '@/lib/shot-read';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import type { BibleEntity } from '@/lib/schema';
import { capPictures, picturesChars, PICTURE_SIDES, REQUEST_BUDGET_CHARS, type ContinuityPic } from '@/lib/continuity-check-limits';

export interface ContinuityIssue { cards: string[]; what: string; fix: string; box?: import('@/lib/coverage/mask-box').MaskBox }
export interface ContinuityResult { ok: boolean; issues: ContinuityIssue[]; message: string; model?: string; switched?: string; /** The same "no key can run it" line was already said — an AUTOMATIC check stays quiet (`autoLine`). */ repeat?: boolean; redoOffer?: Array<{ call: { tool: string; args: Record<string, unknown> }; lead: string }> }

const kindWord = (t: string) => (t === 'object' ? 'prop' : t);
const MAX_SIDE = PICTURE_SIDES[0]; // enough to see a table's material; smaller sizes only when the request is too big

/** Read a stored picture (by media key or url) as a downsized JPEG data URL. */
async function pictureAsDataUrl(ref: string | undefined, url?: string, maxSide: number = MAX_SIDE): Promise<string | null> {
    let blob: Blob | null = null;
    try {
        if (ref) blob = await (await import('@/lib/media-store')).getMedia(ref);
        if (!blob && url && !url.startsWith('blob:')) blob = await fetch(url).then((r) => r.blob());
        if (!blob && url) blob = await fetch(url).then((r) => r.blob()); // a live blob: url still works in this tab
    } catch { blob = null; }
    if (!blob) return null;
    try {
        const bmp = await createImageBitmap(blob);
        const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas');
        c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
        c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', 0.85);
    } catch {
        return await new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = rej; fr.readAsDataURL(blob!); });
    }
}

/** A picture to send: where it lives, so it can be read again smaller when the request is too big. */
interface PicSource { label: string; ref?: string; url?: string }

/** AD-CRASH-1 #3: read the pictures for ONE look — no more than the route reads (capPictures keeps the checked
 *  LAST picture in shot/card mode), each as big as the request budget allows (PICTURE_SIDES). Never over budget. */
async function readPictures(mode: 'bible' | 'shot' | 'card', sources: readonly PicSource[]): Promise<{ pics: ContinuityPic[]; left: number; tooBig: boolean }> {
    const { pics: chosen, left } = capPictures(mode, sources);
    for (const side of PICTURE_SIDES) {
        const pics: ContinuityPic[] = [];
        for (const s of chosen) {
            const d = await pictureAsDataUrl(s.ref, s.url, side);
            if (d) pics.push({ label: s.label, dataUrl: d });
        }
        if (picturesChars(pics) <= REQUEST_BUDGET_CHARS) return { pics, left, tooBig: false };
    }
    return { pics: [], left, tooBig: true };
}

/** PURE (tested). The words when the request never got an answer — a dropped connection, the server
 *  restarting, a request the host refused to read. Plain, loud, and nothing is claimed as checked. */
export function unreachableLine(): string {
    return "The continuity check couldn't reach StoryTown's server — the connection dropped before an answer came back, so nothing was checked. Check the internet connection and ask again.";
}

let noKeySaid = false;

/** What an AUTOMATIC check (after a picture, after a set) adds to the tool's words: nothing when the plain
 *  "no key can run it" line was already said once this session (H-RUN-107). Asked checks always say it. */
export const autoLine = (r: Pick<ContinuityResult, 'message' | 'repeat'>): string => (r.repeat ? '' : r.message);

/** Exported for tests. Never throws: every failure comes back as ok:false with plain words. */
export async function askContinuityEye(mode: 'bible' | 'shot' | 'card', pictures: ContinuityPic[], context: string, left = 0): Promise<ContinuityResult> {
    // Bridge-decoupled: ask the shared key bag (falKey/ollamaBaseUrl included), never
    // hand-roll a per-route key list — the Bridge is the only place that knows which
    // keys route where (owner rule, t_54e861a2).
    const { getLLMKeyBag, getSelectedBrain } = await import('@/lib/llm/llm-keys-client');
    // H-RT-16: the brain the director named in Settings ("provider:model") is asked first — picked = run.
    const picked = getSelectedBrain()?.split(':')[0];
    const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
    let res: Response;
    try {
        res = await fetch('/api/continuity-check', {
            method: 'POST', headers: await getAuthHeaders(),
            body: JSON.stringify({ mode, pictures, context, llmKeys: getLLMKeyBag(), ...(picked ? { pickedProvider: picked } : {}) }),
        });
    } catch {
        // AD-CRASH-1 #3: a network-level failure ("Failed to fetch") used to escape as the tool's raw error.
        return { ok: false, issues: [], message: unreachableLine() };
    }
    const j = await res.json().catch(() => ({}));
    // H-RUN-107: no key (with credit) can look at pictures → said ONCE plainly; later automatic checks stay quiet.
    if (j.noKey) {
        const said = noKeySaid;
        noKeySaid = true;
        if (!said) offerFromBody(j, "The continuity check didn't run"); // ai-switch-offer: add credits / a key (said once)
        return { ok: false, issues: [], message: `The continuity check didn't run: ${j.error}`, ...(said ? { repeat: true } : {}) };
    }
    noKeySaid = false;
    if (!res.ok) {
        // ai-switch-offer: the named brain can't look → the pop-up with [Use X]. ponytail: no auto re-run — this
        // result goes back to the AD / the caller; asking again runs on the new brain.
        const why = res.status === 413 ? 'the pictures were too big to send in one go' : offerFromBody(j, "The continuity check didn't run") || j.error || `the server answered ${res.status}`;
        return { ok: false, issues: [], message: `The continuity check didn't run: ${why}.`.replace(/\.\.$/, '.') };
    }
    const issues: ContinuityIssue[] = j.issues ?? [];
    const switched = j.switched ? ` (${j.switched})` : '';
    const skipped = left > 0 ? ` (looked at ${pictures.length} pictures; ${left} more were not compared this time)` : '';
    return {
        ok: true, issues, model: j.model, ...(j.switched ? { switched: String(j.switched) } : {}),
        message: (issues.length === 0 ? 'Continuity check: everything matches.' : `Continuity check: ${issues.map((i) => `${i.what}${i.fix ? ` Fix: ${i.fix}` : ''}`).join(' ')}`) + skipped + switched,
    };
}

/** GPU TEST H4: LOOK at ONE picture (a still or a take's frame) with the vision brain and answer `question` — the SAME
 *  route, keys and seer order as the continuity check (mode 'look'). Never throws: a failure is ok:false, plain words. */
export async function lookWithEye(ref: { mediaKey?: string; blob?: Blob }, label: string, question: string): Promise<{ ok: boolean; message: string; seen?: string; answer?: string; model?: string }> {
    let dataUrl: string | null = null;
    for (const side of PICTURE_SIDES) {
        dataUrl = ref.blob ? await blobAsDataUrl(ref.blob, side) : await pictureAsDataUrl(ref.mediaKey, undefined, side);
        if (!dataUrl || dataUrl.length <= REQUEST_BUDGET_CHARS) break;
    }
    if (!dataUrl) return { ok: false, message: `I couldn't open ${label} to look at it — nothing was sent.` };
    const { getLLMKeyBag, getSelectedBrain } = await import('@/lib/llm/llm-keys-client');
    const picked = getSelectedBrain()?.split(':')[0];
    const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
    let res: Response;
    try {
        res = await fetch('/api/continuity-check', {
            method: 'POST', headers: await getAuthHeaders(),
            body: JSON.stringify({ mode: 'look', pictures: [{ label, dataUrl }], context: question, llmKeys: getLLMKeyBag(), ...(picked ? { pickedProvider: picked } : {}) }),
        });
    } catch {
        return { ok: false, message: unreachableLine().replace('The continuity check', 'The look') };
    }
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, message: `The look didn't run: ${offerFromBody(j, "The look didn't run") || j.error || `the server answered ${res.status}`}`.replace(/\.?$/, '.') };
    return { ok: true, seen: String(j.seen ?? ''), answer: String(j.answer ?? ''), model: j.model,
        message: `Looked at ${label}${j.model ? ` (${j.model})` : ''}. Seen: ${j.seen}${j.answer ? ` Answer: ${j.answer}` : ''}${j.switched ? ` (${j.switched})` : ''}` };
}

/** A blob (a grabbed frame) as a downsized JPEG data URL — the same downsizing as a stored picture. */
async function blobAsDataUrl(blob: Blob, maxSide: number): Promise<string | null> {
    try {
        const bmp = await createImageBitmap(blob);
        const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas');
        c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
        c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', 0.85);
    } catch { return null; }
}

/** H-RT-16: the automatic look is on only when the director switched it on in Settings → Assistant Director. */
export const autoContinuityOn = (): boolean => useADSettingsStore.getState().autoContinuity === true;
/** An automatic look that is switched off: no call, nothing to say. */
const off = (o: { auto?: boolean }): ContinuityResult | null => (o.auto && !autoContinuityOn() ? { ok: true, issues: [], message: '' } : null);

const TOO_BIG: ContinuityResult = { ok: false, issues: [], message: "The continuity check didn't run: the pictures are too big to send even at a small size." };

function storyCardsWithPictures(): BibleEntity[] {
    const p = useProjectStore.getState().project;
    return (p?.bibleEntities ?? []).filter((e) => (e.type === 'character' || e.type === 'location' || e.type === 'object') && (e.media?.imageRef || e.imageUrl)
        && !(/^untitled( scene)?$/i.test(e.name.trim())));
}

/** Where each Bible picture lives (read later, at the size the request allows). */
function bibleSources(only?: Set<string>): PicSource[] {
    const rank = (t: string) => (t === 'location' ? 0 : t === 'object' ? 1 : 2);
    return storyCardsWithPictures().sort((a, b) => rank(a.type) - rank(b.type))
        .filter((e) => !only || only.has(e.id))
        .map((e) => ({ label: `${e.name} (${kindWord(e.type)}, Story Bible)`, ref: e.media?.imageRef, url: e.imageUrl }));
}

/** The Bible set against itself — run once every story card has its picture. */
export async function checkBibleContinuity(o: { auto?: boolean } = {}): Promise<ContinuityResult> {
    const skip = off(o); if (skip) return skip;
    const { pics, left, tooBig } = await readPictures('bible', bibleSources());
    if (tooBig) return TOO_BIG;
    if (pics.length < 2) return { ok: true, issues: [], message: 'Nothing to compare yet.' };
    const p = useProjectStore.getState().project;
    const homes = (p?.bibleEntities ?? []).filter((e) => e.type === 'object' && e.homeLocationId)
        .map((e) => `${e.name} lives in ${p!.bibleEntities.find((l) => l.id === e.homeLocationId)?.name ?? 'its location'}`);
    return askContinuityEye('bible', pics, homes.join('; '), left);
}

/** ONE new Story Bible picture against its own card's words (owner, 2026-10-30: "the AD needs to check the picture
 *  against the actual description"). Same eye, same route, third mode. Never changes anything — it reports. */
export async function checkPictureAgainstCard(card: BibleEntity, imageRef: string | undefined, imageUrl?: string, o: { auto?: boolean } = {}): Promise<ContinuityResult> {
    const skip = off(o); if (skip) return skip;
    // One Story Bible: the entry's own look + wardrobe (bible-actions entryWords — what the picture maker sent).
    const { entryWords } = await import('@/lib/bible-actions');
    const w = entryWords(card);
    const words = [w.look, w.wardrobe ? `Wearing: ${w.wardrobe}` : ''].map((x) => String(x ?? '').trim()).filter(Boolean);
    if (!words.length) return { ok: false, issues: [], message: `"${card.name}" has no description to check the picture against.` };
    const d = await pictureAsDataUrl(imageRef, imageUrl);
    if (!d) return { ok: false, issues: [], message: `Couldn't read the new picture of "${card.name}" to check it.` };
    const label = `${card.name} (${kindWord(card.type)}, Story Bible)`;
    const r = await askContinuityEye('card', [{ label, dataUrl: d }], `The card "${card.name}" (${kindWord(card.type)}) says: ${[...new Set(words)].join(' ')}`);
    // Its real name, as Settings → Usage shows it: the continuity check — of this picture against its Story Bible entry.
    if (r.ok) r.message = (r.issues.length === 0 ? `Continuity check against ${card.name}'s Story Bible entry: it matches.` : `Continuity check: does NOT match ${card.name}'s Story Bible entry: ${r.issues.map((i) => i.what).join(' ')}`) + (r.switched ? ` (${r.switched})` : '');
    return r;
}

/** One shot frame against the Bible cards it uses. */
export async function checkShotContinuity(shotId: string, o: { auto?: boolean } = {}): Promise<ContinuityResult> {
    const skip = off(o); if (skip) return skip;
    const p = useProjectStore.getState().project;
    const row = p?.shotRows.find((r) => r.id === shotId);
    if (!p || !row?.media?.imageRef) return { ok: false, issues: [], message: 'That shot has no picture to check.' };
    const people = readShot(p, shotId, (await import('@/stores/screenplay-store')).useScreenplayStore.getState().document?.lines ?? [])?.picture ?? [];
    const ids = new Set([...people, ...(row.locationId ? [row.locationId] : []), ...(row.propIds ?? [])]);
    const sources = bibleSources(ids);
    if (sources.length === 0) return { ok: true, issues: [], message: 'Nothing to compare this shot with.' };
    // The frame goes LAST (the route compares the last picture against the ones before it); capPictures keeps it.
    const { pics, left, tooBig } = await readPictures('shot', [...sources, { label: 'The storyboard frame', ref: row.media.imageRef }]);
    if (tooBig) return TOO_BIG;
    if (pics.length < 2 || pics[pics.length - 1].label !== 'The storyboard frame') return { ok: true, issues: [], message: 'Nothing to compare this shot with.' };
    return askContinuityEye('shot', pics, `The shot: ${row.action}`, left);
}

/** What the eye found: a box (+ `note` when it's somewhere other than the user said), or no box + `seen` =
 *  one line of what IS there. (t_8897179e) */
export type LocateResult = { box: import('@/lib/coverage/mask-box').MaskBox; note?: string } | { box: null; seen: string };

const seenLine = (what: string | undefined) => (what ?? '').trim() || 'nothing I can name there';
const noteLine = (what: string | undefined) => { const t = (what ?? '').trim(); return t && !/^found\.?$/i.test(t) ? t : undefined; };

/** Locate a specific piece to change in a shot picture. THROWS when the check didn't run (missing key / HTTP) —
 *  a failed check must never read as "not there". */
export async function locateInShotPicture(shotId: string, fix: string): Promise<LocateResult> {
    const p = useProjectStore.getState().project;
    const row = p?.shotRows.find((r) => r.id === shotId);
    if (!p || !row?.media?.imageRef) throw new Error('That shot has no picture to look at.');
    const frame = await pictureAsDataUrl(row.media.imageRef);
    if (!frame) throw new Error("Couldn't read the shot picture to find the piece to change.");

    // First ask for a TIGHT box around ONLY the named objects — and say what IS there if not found
    const result = await askContinuityEye('card', [{ label: 'The shot picture', dataUrl: frame }], 'Find exactly this piece to change: ' + fix
        + '. If you see it: return ONE issue with a TIGHT box around ONLY that, nothing else; in "what" write FOUND if it is where the user said,'
        + ' otherwise say in one short line where it really is (e.g. "the stools are at the right, not bottom-left").'
        + ' If you do NOT see it: return ONE issue with NO box, and in "what" say in one short line what IS in the area the user mentioned.');
    // A check that didn't run (missing key / HTTP) is an error — never "I don't see it" (t_8897179e)
    if (result.ok === false) throw new Error(result.message);

    const first = result.issues[0];
    if (!first?.box) {
        // Object not found — caller reports without spending
        return { box: null, seen: seenLine(first?.what) };
    }
    let note = noteLine(first.what);
    let box: import('@/lib/coverage/mask-box').MaskBox = first.box;

    // Check if the box is too big (>25% of frame area)
    if (box) {
        const boxArea = (box.right - box.left) * (box.bottom - box.top);
        if (boxArea > 0.25) {
            // Ask once more with a warning
            const retryResult = await askContinuityEye('card', [{ label: 'The shot picture', dataUrl: frame }], 'too big — box only the ' + fix + ', nothing else');
            if (retryResult.ok === false) throw new Error(retryResult.message);
            const retryBox = retryResult.issues[0]?.box ?? null;
            // Check again and throw if still too big
            if (retryBox) {
                const retryArea = (retryBox.right - retryBox.left) * (retryBox.bottom - retryBox.top);
                if (retryArea > 0.25) {
                    throw new Error('I couldn\'t box just the ' + fix + ' — show me where.');
                }
                box = retryBox;
                note = noteLine(retryResult.issues[0]?.what) ?? note;
            } else {
                // Retry didn't find anything either
                return { box: null, seen: seenLine(retryResult.issues[0]?.what) };
            }
        }
    }

    // Pad the box by 4% on each side for blending (clamped 0–1)
    const pad = 0.04;
    box = {
        left: Math.max(0, box.left - pad),
        top: Math.max(0, box.top - pad),
        right: Math.min(1, box.right + pad),
        bottom: Math.min(1, box.bottom + pad),
    };

    return note ? { box, note } : { box };
}

/** Check if a picture fix was actually made — returns ok:true only if the change is visible.
 *  Also detects COLLATERAL changes: important things in the box that changed but weren't asked for
 *  (props, work surfaces, food, hands). Any collateral → an issue.
 *  `beforeRef` = the picture BEFORE the edit. Without it the eye only sees the after picture and can't know
 *  what was lost — pass it whenever you have it (editShotPictureArea always does).
 */
export async function checkPictureFix(shotId: string, fix: string, beforeRef?: string): Promise<ContinuityResult> {
    const p = useProjectStore.getState().project;
    const row = p?.shotRows.find((r) => r.id === shotId);
    if (!p || !row?.media?.imageRef) return { ok: false, issues: [], message: 'That shot has no picture to check.' };
    const frame = await pictureAsDataUrl(row.media.imageRef);
    if (!frame) return { ok: false, issues: [], message: "Couldn't read the shot picture to check the fix." };

    if (beforeRef) {
        const before = await pictureAsDataUrl(beforeRef);
        if (!before) return { ok: false, issues: [], message: "Couldn't read the picture from before the edit to check the fix." };
        return askContinuityEye('card', [{ label: 'Before the edit', dataUrl: before }, { label: 'After the edit', dataUrl: frame }],
            'Compare the two pictures INSIDE the edited area. Was this change made? ' + fix + '. Also list any IMPORTANT thing inside the edited area that is in the BEFORE picture and is gone or changed in the AFTER picture but was NOT asked for (props in use, work surfaces, food, hands) — say "not asked for" in that issue. Report an issue if the fix was NOT made OR if there are collateral changes.');
    }

    // No before picture: after-only check — weaker, it can't see what was lost.
    return askContinuityEye('card', [{ label: 'The shot picture after the edit', dataUrl: frame }],
        'Was this change made? ' + fix + '. Also list any IMPORTANT thing inside the edited area that looks gone or changed but was NOT asked for (props in use, work surfaces, food, hands) — say "not asked for" in that issue. Report an issue if the fix was NOT made OR if there are collateral changes.');
}
