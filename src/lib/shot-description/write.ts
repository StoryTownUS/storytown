/* ═══════════════════════════════════════════════════════════════
   Shot description — STEP 2: write it (one action, two doors)
   ───────────────────────────────────────────────────────────────
   writeShotDescription(shotId) is THE action: the AD tool and the card's button
   both call it. Facts (code) → writer (one text call, the user's keys) → checker
   (code) → one retry naming the misses → saved on the shot, or a LOUD stop.
   shotDescriptionState(shotId) is the state; composeForPicture(shotId) is THE gate the picture asks before it
   spends (Step 4: the package or a plain stop; the Composer always runs; never the old prompt).
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { buildShotFacts, factsHash, factsSheet, type ShotFacts } from './facts';
import { checkShotDescription } from './check';
import { actionsByName, type ActionLine } from './facts';
import { castOfLines } from '@/lib/technical-script/tech-lines';
import { isBackgroundGroup } from '@/lib/background-cast';
import { ingredientsOffOf, partsWithoutOff, factsWithoutOff, castIngredientId } from '@/lib/shot-ingredients';
import { buildShotPackage, packageStop, packageSheet, type PackageStop } from '@/lib/shot-package';

/** The shot's facts right now. null + reason (+ fix) = the shot's PACKAGE is missing something (Step 4: a loud stop). */
export async function currentShotFacts(shotId: string): Promise<{ facts: ShotFacts | null; reason?: string; fix?: PackageStop['fix'] }> {
    const p = useProjectStore.getState().project;
    const row = p?.shotRows.find((r) => r.id === shotId);
    if (!p || !row) return { facts: null, reason: "That shot isn't on the storyboard." };
    const lines = useScreenplayStore.getState().document?.lines ?? [];
    // Step 4 (owner 2026-11-16): the PACKAGE first — words, a location, only present people with cards — or a stop.
    const pkg = buildShotPackage(row, p, lines);
    const stop = packageStop(pkg);
    if (stop) return { facts: null, reason: stop.message, ...(stop.fix ? { fix: stop.fix } : {}) };
    const ca = await import('@/components/coverage/coverage-actions');
    const cov = ca.shotPictureWords(shotId);
    // Job 15: the card's switched-off ingredients never reach the Prompt Composer (cast off = not named).
    const off = ingredientsOffOf(row);
    const sceneId = Object.keys(p.coverage ?? {}).find((sId) => p.coverage![sId].lines.some((l) => l.shotId === shotId)) ?? row.sceneId;
    const time = p.scenes.find((s) => s.id === sceneId)?.timeOfDay ?? '';
    // A person seen only in a photo may be named as the photo's subject (never as someone in the room).
    const inPhoto = new Set(pkg.props.flatMap((pr) => pr.shows ?? []).map((n) => n.trim().toLowerCase()));
    const allCharacterNames = p.bibleEntities.filter((e) => e.type === 'character' && !e.isGroup && !inPhoto.has(e.name.trim().toLowerCase())).map((e) => e.name);
    const shotName = ca.currentShotNames().get(shotId) ?? 'this shot';
    const common = { package: packageSheet(pkg), shotAction: row.action ?? '', time };
    // H-RUN-31: the size is the CARD's (the shot row's shotFraming — what the card, the shot list and "Reads as" say).
    const { sizeLabel } = await import('@/lib/coverage/lining');
    const parts = cov?.parts ? { ...partsWithoutOff(cov.parts, off), ...(row.shotFraming ? { size: sizeLabel(row.shotFraming) } : {}) } : null;
    if (!parts || (!parts.foreground.length && !parts.middle.length && !parts.background.people.length)) {
        // Step 4: no blocking (or the camera sees nobody) → the package's people, unplaced. An INSERT shows the thing,
        // no one in the frame. Never "none" → the old prompt (a tester S18).
        const people = pkg.shot.viewType === 'insert' ? [] : pkg.present;
        const wordLines = pkg.words.lines.length ? pkg.words.lines.map((l) => l.text) : [pkg.words.text];
        const names = new Set(people.map((x) => x.name.trim().toLowerCase()));
        // KR4-3: "He…" = the tech line's present person / the scene's previous lines' subject — never a group
        const sceneLines = p.scenes.find((s) => s.id === row.sceneId)?.techLines ?? [];
        const byId = new Map(p.bibleEntities.map((e) => [e.id, e]));
        const firstAt = sceneLines.findIndex((t) => pkg.words.lines.some((w) => w.id === t.id));
        const before = firstAt > 0 ? sceneLines.slice(0, firstAt).map((t) => t.text) : [];
        const actionLines: ActionLine[] = pkg.words.lines.length
            ? pkg.words.lines.map((w) => {
                const tl = sceneLines.find((t) => t.id === w.id);
                return { text: w.text, present: castOfLines(tl ? [tl] : []).map((id) => byId.get(id)?.name ?? '').filter(Boolean) };
            })
            : wordLines;
        const known = [...new Map([...people.map((x) => ({ name: x.name, isGroup: !!byId.get(x.id) && isBackgroundGroup(byId.get(x.id)!) })),
            ...p.bibleEntities.filter((e) => e.type === 'character').map((e) => ({ name: e.name, isGroup: isBackgroundGroup(e) }))]
            .map((x) => [x.name.trim().toLowerCase(), x])).values()];
        const byName = actionsByName(actionLines, known, before);
        return {
            facts: factsWithoutOff({
                shotName, size: pkg.shot.size ?? 'a shot', lensMm: 0, distanceM: null,
                people: people.map((x) => ({ id: x.id, name: x.name, actions: byName.get(x.name.trim().toLowerCase()) ?? [] })),
                behind: '', light: '', moment: pkg.words.text,
                notInFrame: [...new Set(allCharacterNames.filter((n) => !names.has(n.trim().toLowerCase())))],
                castNotPlaced: [],
                ...(common.shotAction.trim() ? { shotAction: common.shotAction.trim() } : {}),
                ...(time.trim() ? { time: time.trim().toUpperCase() } : {}),
                package: common.package,
            }, off),
        };
    }
    const script = ca.currentSceneScripts().find((x) => x.sceneId === sceneId);
    const actionLines = (script?.lines ?? []).filter((l) => l.type === 'action').map((l) => l.text);
    let scriptWhere: Map<string, string> | undefined;
    try {
        scriptWhere = new Map((sceneId ? ca.scriptSpotsOf(sceneId) : []).filter((s) => s.where).map((s) => [s.id, s.where]));
    } catch { scriptWhere = undefined; /* no room plan → no screenplay places; the blocking still holds */ }
    // The package's people = who should be in frame (present on the lines; a placed camera narrows it)
    const shotCastNames = pkg.present.filter((x) => !off.has(castIngredientId(x.id))).map((x) => ({ id: x.id, name: x.name }));
    const facts = factsWithoutOff({
        ...buildShotFacts({
            shotName, parts, stagingText: cov!.promptText, sceneActionLines: actionLines,
            // Step 4: the moment = the package's words (the shot's tech lines), else its script words
            moment: pkg.words.text,
            scriptWhere, allCharacterNames, shotCastNames,
            groupNames: p.bibleEntities.filter((e) => e.type === 'character' && isBackgroundGroup(e)).map((e) => e.name),
            // H-RUN-31 (live 2026-11-11): the card's action and the scene's time are facts.
            shotAction: common.shotAction, time,
        }),
        package: common.package,
    }, off);
    return { facts };
}

export type ShotDescriptionState = 'blocked' | 'missing' | 'stale' | 'fresh';

/** The gate: 'blocked' = the shot's package is missing something (reason + fix; NO picture, no Composer call);
 *  'missing' / 'stale' = the Composer runs before the picture; 'fresh' = written from today's facts. */
export async function shotDescriptionState(shotId: string): Promise<{ state: ShotDescriptionState; reason?: string; fix?: PackageStop['fix'] }> {
    const { facts, reason, fix } = await currentShotFacts(shotId);
    if (!facts) return { state: 'blocked', reason, ...(fix ? { fix } : {}) };
    const row = useProjectStore.getState().project?.shotRows.find((r) => r.id === shotId);
    const d = row?.shotDescription;
    if (!d?.text?.trim()) return { state: 'missing' };
    return { state: d.factsHash === factsHash(facts) ? 'fresh' : 'stale' };
}

export type PictureGate = { ok: true; text: string; wrote: boolean } | { ok: false; message: string; fix?: PackageStop['fix'] };

/**
 * THE picture gate (Step 4) — the Generate button AND the AD's makeShotPicture call it (one action, two doors).
 * The Prompt Composer ALWAYS runs: a missing / out-of-date paragraph is written now from the package. A missing
 * ingredient stops with ONE plain message (+ fix). The director's OWN paragraph is never overwritten: out of date →
 * a stop. Never "none", never the old prompt.
 */
export async function composeForPicture(shotId: string): Promise<PictureGate> {
    const s = await shotDescriptionState(shotId);
    if (s.state === 'blocked') return { ok: false, message: s.reason ?? "This shot's package can't be read.", ...(s.fix ? { fix: s.fix } : {}) };
    const row = useProjectStore.getState().project?.shotRows.find((r) => r.id === shotId);
    if (s.state === 'fresh') return { ok: true, text: row!.shotDescription!.text, wrote: false };
    if (s.state === 'stale' && row?.shotDescription?.editedByUser) return { ok: false, message: OWN_PARAGRAPH_STALE };
    const w = await writeShotDescription(shotId);
    return w.ok && w.text ? { ok: true, text: w.text, wrote: true } : { ok: false, message: w.message };
}

const OWN_PARAGRAPH_STALE = 'Your own Prompt Composer paragraph is out of date (the shot changed since you wrote it). Edit it, or run the Prompt Composer to write a new one.';
const notPlacedWords = (names: readonly string[]) =>
    `${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} in this shot's cast but ${names.length === 1 ? 'has' : 'have'} no place in Coverage — place them or take them off the shot.`;

/**
 * AD-FIX F1 (KR-11): every stop composeForPicture / writeShotDescription would give, asked BEFORE the pay card —
 * no Composer call, nothing saved on the shot. ok → `text` = today's fresh paragraph (what the picture will use),
 * or null (the Composer writes it at the run).
 */
export async function pictureGateStop(shotId: string, opts: { anyway?: boolean } = {}): Promise<{ ok: false; message: string; fix?: PackageStop['fix'] } | { ok: true; text: string | null }> {
    const { facts, reason, fix } = await currentShotFacts(shotId);
    if (!facts) return { ok: false, message: reason ?? "This shot's package can't be read.", ...(fix ? { fix } : {}) };
    const d = useProjectStore.getState().project?.shotRows.find((r) => r.id === shotId)?.shotDescription;
    if (d?.text?.trim() && d.factsHash === factsHash(facts)) return { ok: true, text: d.text };
    if (d?.text?.trim() && d.editedByUser) return { ok: false, message: OWN_PARAGRAPH_STALE };
    if (facts.castNotPlaced.length) return { ok: false, message: notPlacedWords(facts.castNotPlaced) };
    // AD-FIX H3 (KR-11): the Composer's fact check BEFORE the pay card — drafted + checked now, NOT saved (the run
    // saves this same checked draft). Cached by the facts' hash: the same shot words never pay twice.
    const hash = factsHash(facts);
    let d2 = drafts.get(shotId);
    if (d2?.hash !== hash) {
        const w = await draftShotDescription(facts);
        // a writer that didn't answer (key, network) is said now and asked again next time — only the check's verdict is kept
        if (!w.ok && !w.missing) return { ok: false, message: w.message };
        d2 = { hash, ...(w.ok ? { text: w.text } : { message: w.message }) };
        drafts.set(shotId, d2);
    }
    if (d2.text) return { ok: true, text: d2.text };
    if (opts.anyway) return { ok: true, text: null }; // the run asks the Composer once more (never an unchecked paragraph)
    return { ok: false, message: d2.message ?? 'The Prompt Composer could not write this shot.' };
}

/** Checked drafts (and failures) by shot id, for the facts hash they were made from. ponytail: in memory, per tab. */
const drafts = new Map<string, { hash: string; text?: string; message?: string }>();

/** A Composer miss in the director's words ("doesn't say what CONDUCTOR does"). */
function plainMiss(m: string): string {
    const a = m.match(/^(.+)'s action from the screenplay \("(.*)"\)$/);
    return a ? `it doesn't say what ${a[1]} does ("${a[2]}")` : m;
}

/** Writer + checker, one retry — the paragraph is NOT saved. Shared by the precheck and writeShotDescription. */
async function draftShotDescription(facts: ShotFacts): Promise<{ ok: true; text: string } | { ok: false; message: string; text?: string; missing?: string[] }> {
    const sheet = factsSheet(facts);
    let text: string;
    let check: { ok: boolean; missing: string[] };
    try {
        text = await askWriter(sheet, []);
        check = checkShotDescription(text, facts);
        if (!check.ok) {
            text = await askWriter(sheet, check.missing);
            check = checkShotDescription(text, facts);
        }
    } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
    if (!check.ok) {
        return {
            ok: false, text, missing: check.missing,
            message: `The Prompt Composer lost facts twice, so it was NOT saved and no picture will use it: ${check.missing.map(plainMiss).join('; ')}. `
                + "Nothing was made. Fix the shot's words (updateShotAction), or say go ahead anyway (the Composer tries once more).",
        };
    }
    return { ok: true, text };
}

/** The stop's fix button: open the card (by id) or the Story Bible. Same one-shot hand-off as "Open card ↗". */
export function openStopFix(fix: NonNullable<PackageStop['fix']>): void {
    if (typeof window === 'undefined') return;
    if (fix.entityId) {
        try { window.sessionStorage.setItem('st-open-bible-card', JSON.stringify({ id: fix.entityId, type: 'character' })); }
        catch (e) { console.error('[shot package] the card could not be handed to the Story Bible:', e); }
    }
    window.location.assign('/bible');
}

async function askWriter(sheet: string, fix: string[]): Promise<string> {
    // Bridge-decoupled: the shared key bag (falKey/ollamaBaseUrl included) is the ONE
    // source of truth — never hand-roll a per-route key list (owner rule, t_54e861a2).
    // H-RT-22 (2026-11-13): + the brain picked in Settings → it runs, like every other writing call (was: always the
    // tier's auto pick → a dead OpenAI key while the director's brain was Claude via fal).
    const { getLLMKeyBag, getSelectedBrain } = await import('@/lib/llm/llm-keys-client');
    const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
    const res = await fetch('/api/enhance-shot-prompt', {
        method: 'POST', headers: await getAuthHeaders(),
        body: JSON.stringify({
            mode: 'shot-description', facts: sheet, fix,
            llmKeys: getLLMKeyBag(),
            brain: getSelectedBrain(),
        }),
    });
    // ai-fallback-honest: the route's plain words reach the AD ("OpenAI says your credits ran out — …"); a gateway's
    // HTML page is named for what it is (the connection dropped), never a bare "HTTP 502" the AD calls a hiccup.
    const raw = await res.text().catch(() => '');
    let j: { description?: string; error?: string } = {};
    try { j = JSON.parse(raw); } catch { /* not JSON — a proxy's page; said below */ }
    if (!res.ok || !j.description) {
        const { connectionDroppedLine } = await import('@/lib/assistant-director/ad-model-retry');
        throw new Error(`The Prompt Composer didn't answer: ${j.error || connectionDroppedLine(res.status, raw) || `HTTP ${res.status}`}`);
    }
    return String(j.description);
}

export interface WriteResult { ok: boolean; message: string; text?: string; missing?: string[] }

/** THE action. Never saves an unchecked paragraph; never fails quietly. */
export async function writeShotDescription(shotId: string): Promise<WriteResult> {
    const { facts, reason } = await currentShotFacts(shotId);
    if (!facts) return { ok: false, message: reason ?? "Couldn't read this shot's facts." };
    // Early fail: cast members with no blocking spot — stop BEFORE the paid call (loud, never silent)
    if (facts.castNotPlaced.length > 0) {
        return { ok: false, message: notPlacedWords(facts.castNotPlaced) };
    }
    // H3: the checked draft the precheck made for these same facts is used as is (never paid twice)
    const hash = factsHash(facts);
    const cached = drafts.get(shotId);
    const w = cached?.hash === hash && cached.text ? { ok: true as const, text: cached.text } : await draftShotDescription(facts);
    drafts.delete(shotId);
    if (!w.ok) return { ok: false, message: w.message, ...(w.text ? { text: w.text } : {}), ...(w.missing ? { missing: w.missing } : {}) };
    const text = w.text;
    useProjectStore.getState().updateShotRow(shotId, {
        shotDescription: { text, factsHash: hash, writtenAt: new Date().toISOString() },
    });
    return { ok: true, text, message: `Shot description for ${facts.shotName} written and checked (every person, action, place, facing${facts.lensMm ? ` and the ${facts.lensMm}mm lens` : ''} are in it).` };
}

/** The director typed in the box: saved as theirs, but the checker still runs (loud, never silent). */
export async function editShotDescription(shotId: string, text: string): Promise<WriteResult> {
    const { facts, reason } = await currentShotFacts(shotId);
    if (!facts) return { ok: false, message: reason ?? "Couldn't read this shot's facts." };
    const check = checkShotDescription(text, facts);
    useProjectStore.getState().updateShotRow(shotId, {
        shotDescription: { text, factsHash: factsHash(facts), writtenAt: new Date().toISOString(), editedByUser: true },
    });
    return check.ok
        ? { ok: true, text, message: 'Your Prompt Composer paragraph is saved; every fact is still in it.' }
        : { ok: true, text, missing: check.missing, message: `Saved as you wrote it. Heads-up — it no longer says: ${check.missing.join('; ')}.` };
}
