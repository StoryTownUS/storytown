/* ═══════════════════════════════════════════════════════════════
   THE TECHNICAL SCRIPT — the ONE action every door runs (Step 2, owner 2026-11-16: "one action, two doors").
   Doors: every screenplay import (importScreenplayFile → the Write tab, the top menu, the AD's importScreenplay)
   starts it in the BACKGROUND (nobody waits); the AD's readScriptAgain awaits it.

   readTechnicalScript():
     Bell "Reading the script…" → POST /api/technical-script per batch (one batch for a short script, whole scenes
     past LONG_SCRIPT_CHARS) → applyTechScript → Bell + AD chat "Script read: N technical lines → M shots · the check
     repaired K lines · read by <model name>" (each repair in the console + the AD's read-back).
     Failure (no text key, model error, the lock said no twice, another project open) = a RED Bell line with the real
     reason + a "Try again" toast; the rules' shots stay and the line SAYS so. Never a green line on a failure.
   A newer read (a second import) supersedes an older one: the older answer is set aside, said in the Bell.
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayLine } from '@/lib/screenplay-model';
import { bell, sayInADChat } from '@/stores/error-log-store';
import { MODEL_LABELS } from '@/lib/llm/model-tiers';
import { sceneHashes, scenesToRead, scriptChangedSinceRead, scriptWordsHash, techCountWords } from './tech-lines';
import { mergeAnswers, scriptBatches, type TechAnswer } from './tech-script';
import type { TechApplyReport } from './apply';
import { offersOf, fixOf, type AiFix } from '@/lib/llm/brain-offer';

export interface TechReadOutcome { ok: boolean; message: string; report?: TechApplyReport; model?: string; repairs?: string[] }

const SOURCE = 'Script read';
export const READING_LINE = 'Reading the script… (Story Bible descriptions + the technical script, in the background)';

/** One batch → the checked answer (real line ids). Throws with the server's own words. */
export type TechPost = (body: { lines: ScreenplayLine[]; entities: Array<{ kind: string; name: string }>; projectId: string; auto?: true }) => Promise<{ answer: TechAnswer; repairs?: string[]; model: string; provider: string; switched?: string }>;

type TechOffer = import('@/lib/llm/brain-offer').BrainOffer;
/** The server's plain reason, with the brains it offers (empty = none / not a dead-brain failure). */
export class TechPostError extends Error {
    constructor(message: string, readonly offers: TechOffer[] = [], readonly fix?: AiFix) { super(message); this.name = 'TechPostError'; }
}
/** The failure's words: the server's plain line, else its error; never a bare status number (owner 2026-11-27). */
export function techFailureWords(data: Record<string, unknown>): string {
    if (typeof data.said === 'string' && data.said) return data.said;
    if (typeof data.error === 'string' && data.error) return data.error;
    return 'Story Town\'s server sent no reason (the connection may have dropped on the way back) — try again';
}

/** The real POST (browser): the user's own keys + their chosen brain ride in the body, never logged. */
export const postTechScript: TechPost = async (body) => {
    const [{ getAuthHeaders }, { getLLMKeyBag, getSelectedBrain }] = await Promise.all([import('@/lib/getAuthHeaders'), import('@/lib/llm/llm-keys-client')]);
    const res = await fetch('/api/technical-script', {
        method: 'POST', headers: await getAuthHeaders(),
        body: JSON.stringify({ ...body, llmKeys: getLLMKeyBag(), brain: getSelectedBrain() }),
    });
    let data: Record<string, unknown> = {};
    try { data = await res.json(); } catch { /* reported below */ }
    if (!res.ok) throw new TechPostError(techFailureWords(data), offersOf(data), fixOf(data));
    return data as unknown as Awaited<ReturnType<TechPost>>;
};

let generation = 0;
let inFlight: Promise<TechReadOutcome> | null = null;
let post: TechPost = postTechScript;

/** Tests: the transport (the shelf answers with a recorded fixture through the real route). */
export function _setTechPostForTests(p: TechPost | null): void { post = p ?? postTechScript; }
/** The read running now (or the last one), so a caller/test can wait for it. */
export function techReadInFlight(): Promise<TechReadOutcome> | null { return inFlight; }

/** Start the read in the background (the import doors). Never throws; the Bell tells the outcome. */
export function startTechScriptRead(): Promise<TechReadOutcome> {
    const p = readTechnicalScript();
    p.catch(() => { /* readTechnicalScript never rejects; belt and braces */ });
    return p;
}

/* ─── leo-script-read (owner 2026-11-23) + script-read-on-need (owner 2026-11-27): EVERY screenplay gets the read,
   but only when its result is needed — never on a typing pause ("If I write three words and stop, then what?").
   hooks/use-auto-script-read `readScriptNow(trigger)` calls `readIfScriptChanged()` on: the screenplay's save (Ctrl+S),
   leaving the Write tab, opening a page that uses the read (Storyboard / Story Bible / Coverage), the end of an AD job
   that changed screenplay lines. It reads ONLY when the words differ from the last read (`Project.scriptReadHash`), and
   ONLY the scenes whose words changed (`Project.scriptReadScenes`, one call per scene through the `{ sceneId }` path,
   in order, one at a time); the first read / a new, deleted or renumbered scene = the whole read. On the MIDDLE tier
   (task 'technical-script-auto'); the director's own reads keep the top tier. One read at a time. An auto read that
   FAILED (no key…) is said once (red Bell + Try again); auto reads then wait until the words change again. */
let autoTriedHash = '';
let autoBusy = false;

export async function readIfScriptChanged(): Promise<TechReadOutcome | null> {
    if (autoBusy) return null; // ponytail: a trigger during a multi-scene read is dropped; the next trigger diffs again
    autoBusy = true;
    try { return await readChangedScenes(); } finally { autoBusy = false; }
}

async function readChangedScenes(): Promise<TechReadOutcome | null> {
    if (inFlight) await inFlight.catch(() => undefined);
    const [{ useProjectStore }, { useScreenplayStore }] = await Promise.all([import('@/stores/project-store'), import('@/stores/screenplay-store')]);
    const p = useProjectStore.getState().project;
    const lines = useScreenplayStore.getState().document?.lines ?? [];
    // ponytail: no scene heading = the read can't land a single line (it fails every time) → no automatic paid read;
    // the director's own read (Coverage / AD) still runs and says why. Upgrade: read heading-less scripts as one scene.
    // L-2 (Film Rule −1): only a heading, no action / dialogue yet = nothing a camera can see → skip, silently.
    if (!p || !lines.some((l) => l.type === 'scene-heading' && l.text.trim()) || !hasSeenWords(lines) || !scriptChangedSinceRead(p, lines)) return null;
    const whole = scriptWordsHash(lines);
    const hash = `${p.id}:${whole}`;
    if (hash === autoTriedHash || running) return null;
    autoTriedHash = hash;
    const plan = scenesToRead(p.scriptReadScenes, sceneHashes(p.scenes, lines));
    if (plan === 'all') return readTechnicalScript({ auto: true });
    const { sceneScripts } = await import('@/lib/coverage/lining');
    const scripts = sceneScripts([...p.scenes].sort((a, b) => a.order - b.order), lines);
    let last: TechReadOutcome | null = null;
    for (const sceneId of plan) {
        if (!hasSeenWords(scripts.find((x) => x.sceneId === sceneId)?.lines ?? [])) continue; // heading only: nothing to read
        last = await readTechnicalScript({ sceneId, auto: true });
        if (!last.ok) return last;
    }
    // every changed scene is read (or had nothing a camera sees): these words count as read
    if (useProjectStore.getState().project?.id === p.id) useProjectStore.getState().restoreProjectFields({ scriptReadHash: whole });
    return last;
}
let running = false;
/** An action or dialogue line with words — something a camera can see or hear. */
const hasSeenWords = (lines: Array<{ type: string; text: string }>) => lines.some((l) => (l.type === 'action' || l.type === 'dialogue') && l.text.trim());

/** THE read. Resolves with what happened (never rejects); a failure is a red Bell line + "Try again".
 *  Step 3: `{ sceneId }` = re-read ONE scene (Coverage's "Re-read this scene" + the AD's rereadScene): only that
 *  scene's screenplay lines are sent (one call), only its technical lines + shots change (ids kept, shots never lost). */
export function readTechnicalScript(opts: { sceneId?: string; auto?: boolean } = {}): Promise<TechReadOutcome> {
    const mine = ++generation;
    running = true;
    const p = run(mine, opts.sceneId, opts.auto).finally(() => { if (mine === generation) running = false; });
    inFlight = p;
    return p;
}

async function run(mine: number, sceneId?: string, auto = false): Promise<TechReadOutcome> {
    const [{ useProjectStore }, { useScreenplayStore }] = await Promise.all([import('@/stores/project-store'), import('@/stores/screenplay-store')]);
    const projectId = useProjectStore.getState().project?.id;
    const lines = (useScreenplayStore.getState().document?.lines ?? []).slice();
    let sent = lines;
    if (sceneId) {
        const { sceneScripts } = await import('@/lib/coverage/lining');
        const scenes = [...(useProjectStore.getState().project?.scenes ?? [])].sort((a, b) => a.order - b.order);
        const one = sceneScripts(scenes, lines).find((x) => x.sceneId === sceneId);
        if (!one) {
            const message = `The scene could not be re-read: "${scenes.find((x) => x.id === sceneId)?.heading ?? sceneId}" is not in the screenplay now.`;
            bell(message, 'error', undefined, SOURCE);
            return { ok: false, message };
        }
        sent = one.lines.slice();
    }
    const fail = (why: string, offers: TechOffer[] = [], fix?: AiFix): TechReadOutcome => {
        const message = `The script read failed: ${why.replace(/[.?]$/, '')}${/\?$/.test(why) ? '?' : '.'} The shots from the script rules stay for now (character descriptions may still be in them).`;
        bell(message, 'error', undefined, SOURCE);
        // useful-error-popups: the pop-up = WHAT · WHY · HOW + its fix buttons ([Use X] / [Add credits ↗] / [Fix key] / [Try again]).
        void import('@/lib/llm/brain-offer').then((m) => m.offerBrains({ what: 'The script read failed', message, offers, fix, retry: () => { void readTechnicalScript(); } }))
            .catch((e) => console.error('[technical-script] the Try again button could not be shown:', e));
        return { ok: false, message };
    };
    if (!projectId) return fail('no project is open');
    if (!lines.some((l) => l.text.trim())) return fail('the Writer\'s Room has no screenplay lines');
    if (!hasSeenWords(sent)) return fail('the screenplay has only scene headings so far — write an action or dialogue line under one, then read it');
    bell(READING_LINE, 'info', undefined, SOURCE);
    try {
        const entities = (useProjectStore.getState().project?.bibleEntities ?? [])
            .filter((e) => e.type === 'character' || e.type === 'location' || e.type === 'object')
            .map((e) => ({ kind: e.type === 'object' ? 'prop' : e.type, name: e.name }));
        const parts: TechAnswer[] = [];
        let model = '';
        let switched = '';
        const repairs: string[] = [];
        for (const batch of scriptBatches(sent)) {
            const r = await post({ lines: batch, entities, projectId, ...(auto ? { auto: true as const } : {}) }); // auto = middle tier
            parts.push(r.answer);
            repairs.push(...(r.repairs ?? []));
            model = r.model;
            if (r.switched) switched = r.switched;
        }
        if (mine !== generation) {
            const message = 'An older read of the script was set aside: a newer one is running.';
            bell(message, 'info', undefined, SOURCE);
            return { ok: false, message };
        }
        const now = useScreenplayStore.getState().document?.lines ?? [];
        if (now.map((l) => `${l.id}\u0000${l.text}`).join('\n') !== lines.map((l) => `${l.id}\u0000${l.text}`).join('\n')) {
            if (auto) { // the writer kept typing: their next pause reads the new words (never a red line for that)
                autoTriedHash = '';
                const message = 'The screenplay changed while it was being read — it is read again on your next save or page change.';
                bell(message, 'info', undefined, SOURCE);
                return { ok: false, message };
            }
            return fail('the screenplay changed while it was being read (read it again)');
        }
        const [{ applyTechScript }, { asSystemWork }] = await Promise.all([import('./apply'), import('@/lib/assistant-director/ad-recorder')]);
        // KR3-11: the read's Bible fill is the app's own work — the AD record names it "script read", never a director-edit.
        // leo-script-read: a TYPED screenplay may have headings with no project scene yet (only the importer, the AD's
        // write and Coverage / the shot list make them) → the same materializer those doors run, before the read lands.
        const { sceneOfHeadingLine } = await import('./apply');
        const headings = lines.filter((l) => l.type === 'scene-heading' && l.text.trim()).length;
        if (!sceneId && sceneOfHeadingLine(useProjectStore.getState().project?.scenes ?? [], lines).size < headings) {
            (await import('@/lib/materialize-scenes')).materializeScenesFromScreenplay(lines);
        }
        const report = asSystemWork('script read', () => {
            const r = applyTechScript(projectId, mergeAnswers(parts), lines, sent);
            // script-read-on-need: each scene's words hash = what the next automatic read compares against
            const scenesNow = useProjectStore.getState().project?.scenes ?? [];
            if (!sceneId) useProjectStore.getState().restoreProjectFields({ scriptReadHash: scriptWordsHash(lines), scriptReadScenes: sceneHashes(scenesNow, lines) ?? undefined });
            else {
                const was = useProjectStore.getState().project?.scriptReadScenes;
                if (was) useProjectStore.getState().restoreProjectFields({ scriptReadScenes: was.map((x) => (x.id === sceneId ? { id: sceneId, hash: scriptWordsHash(sent) } : x)) });
            }
            return r;
        });
        const filled = report.filled.length ? ` Story Bible filled: ${report.filled.join('; ')}.` : '';
        const made = report.entriesCreated.length ? ` New entries: ${report.entriesCreated.join(', ')}.` : '';
        const kept = report.keptUserShots ? ` ${report.keptUserShots} shot${report.keptUserShots === 1 ? '' : 's'} with your work kept.` : '';
        const fixed = repairs.length ? ` · the check repaired ${repairs.length} line${repairs.length === 1 ? '' : 's'}` : '';
        // ai-out-of-credits: Brain: Auto moved on — said once, plainly, before the result ("OpenAI is out of credits — using …").
        if (switched) bell(`${switched} for this script read.`, 'warning', undefined, SOURCE);
        const message = `${sceneId ? 'Scene re-read' : 'Script read'}: ${techCountWords({ lines: report.techLines, titles: report.titles })} in ${report.scenes} scene${report.scenes === 1 ? '' : 's'} → ${report.shots} shots${fixed} · read by ${MODEL_LABELS[model] ?? model}.${filled}${made}${kept}`;
        bell(message, 'success', undefined, SOURCE);
        sayInADChat(message);
        if (repairs.length) console.info(`[technical-script] the check repaired:\n- ${repairs.join('\n- ')}`);
        return { ok: true, message, report, model, repairs };
    } catch (e) {
        if (mine !== generation) return { ok: false, message: 'An older read of the script was set aside: a newer one is running.' };
        return fail(e instanceof Error ? e.message : String(e), e instanceof TechPostError ? e.offers : [], e instanceof TechPostError ? e.fix : undefined);
    }
}
