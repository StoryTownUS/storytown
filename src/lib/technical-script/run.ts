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
import { legacyWordsHash, partialRead, readPlan, wordsOf, savedSceneHashes, sceneHashes, scriptChangedSinceRead, scriptWordsHash, techCountWords } from './tech-lines';
import type { Project } from '@/lib/schema';
import { fold, mergeAnswers, scriptBatches, type TechAnswer } from './tech-script';
import type { TechApplyReport } from './apply';
import { offersOf, fixOf, type AiFix } from '@/lib/llm/brain-offer';

export interface TechReadOutcome { ok: boolean; message: string; report?: TechApplyReport; model?: string; repairs?: string[] }

const SOURCE = 'Script read';
export const READING_LINE = 'Reading the script… (Story Bible descriptions + the technical script, in the background)';

/** One batch → the checked answer (real line ids). Throws with the server's own words. */
export type TechPost = (body: { lines: ScreenplayLine[]; entities: Array<{ kind: string; name: string }>; projectId: string; auto?: true; context?: ScreenplayLine[] }) => Promise<{ answer: TechAnswer; repairs?: string[]; model: string; provider: string; switched?: string }>;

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
   leaving the Write tab, the end of an AD job that changed screenplay lines. It reads ONLY when the words differ from
   the last read (`Project.scriptReadHash`), and ONLY the scenes whose words changed (`readPlan`: `Project.scriptReadScenes`,
   one call per scene through the `{ sceneIds }` path, in order); the first read / a heading with no project scene =
   the whole read. On the MIDDLE tier (task 'technical-script-auto'); the director's own reads keep the top tier. One
   read at a time. An auto read that FAILED (no key…) is said once (red Bell + Try again); auto reads then wait until
   the words change again.
   script-read-locks (owner 2026-11-30: "a spacebar hit is not a change … our systems can't override and reread the
   whole script and add new shots randomly … the important part is protecting the user's intention"):
   lock 1 words only (tech-lines `scriptWordsHash`; old hashes migrated here), lock 2 per scene (`readPlan`), lock 3
   opening a page never reads (no such trigger), lock 4 an AUTOMATIC read that would add / change / remove shots or
   fill the Story Bible asks ONE question first (`askConfirm`, Go ahead / Not now) — "Not now" writes nothing,
   lock 6 title-page lines are never sent (`withoutTitlePage`). */
let autoTriedHash = '';
let autoBusy = false;

export async function readIfScriptChanged(): Promise<TechReadOutcome | null> {
    if (autoBusy) return null; // ponytail: a trigger during a multi-scene read is dropped; the next trigger diffs again
    autoBusy = true;
    try { return await readChangedScenes(); } finally { autoBusy = false; }
}

async function readChangedScenes(): Promise<TechReadOutcome | null> {
    if (inFlight) await inFlight.catch(() => undefined);
    const [{ useProjectStore }, { useScreenplayStore }, { withoutTitlePage }] = await Promise.all([import('@/stores/project-store'), import('@/stores/screenplay-store'), import('@/lib/screenplay-import')]);
    let p = useProjectStore.getState().project;
    const lines = useScreenplayStore.getState().document?.lines ?? [];
    if (p) p = migrateReadHashes(p, lines, useProjectStore.getState().restoreProjectFields) ?? p;
    // ponytail: no scene heading = the read can't land a single line (it fails every time) → no automatic paid read;
    // the director's own read (Coverage / AD) still runs and says why. Upgrade: read heading-less scripts as one scene.
    // L-2 (Film Rule −1): only a heading, no action / dialogue yet = nothing a camera can see → skip, silently.
    if (!p || !lines.some((l) => l.type === 'scene-heading' && l.text.trim()) || !hasSeenWords(withoutTitlePage(lines)) || !scriptChangedSinceRead(p, lines)) return null;
    const whole = scriptWordsHash(lines);
    const hash = `${p.id}:${whole}`;
    if (hash === autoTriedHash || running) return null;
    autoTriedHash = hash;
    const plan = readPlan(p, lines);
    if (plan === 'all') return readTechnicalScript({ auto: true });
    const { sceneScripts } = await import('@/lib/coverage/lining');
    const scripts = sceneScripts([...p.scenes].sort((a, b) => a.order - b.order), lines);
    const ids = plan.filter((id) => hasSeenWords(scripts.find((x) => x.sceneId === id)?.lines ?? [])); // heading only: nothing to read
    const out = ids.length ? await readTechnicalScript({ sceneIds: ids, auto: true }) : null;
    if (out && !out.ok) return out;
    // every changed scene is read (or had nothing a camera sees): these words count as read
    if (useProjectStore.getState().project?.id === p.id) useProjectStore.getState().restoreProjectFields({ scriptReadHash: whole });
    return out;
}

/** shot-box-tie Part 1: a read of ONLY the changed lines keeps only what those lines say — a Story Bible entry the model
 *  took from the read-only context (a name no sent line says, nobody present on a fresh line) is dropped. */
function onlyTheSentLines(a: TechAnswer, sent: readonly ScreenplayLine[]): TechAnswer {
    const said = fold(sent.map((l) => l.text).join(' '));
    const people = new Set(a.scenes.flatMap((s) => s.lines.flatMap((l) => [...Object.keys(l.presence ?? {}), ...(l.speaker ? [l.speaker] : [])])).map(fold));
    return { ...a, entities: a.entities.filter((e) => said.includes(fold(e.name)) || people.has(fold(e.name))) };
}

/** Lock 1 migrate: hashes saved the old way (raw text) that still match these words are re-saved the new way, so the
 *  new hashing never makes an old project look "changed". Returns the project as re-saved (undefined = nothing to do). */
function migrateReadHashes<P extends Pick<Project, 'scenes' | 'scriptReadHash' | 'scriptReadScenes'>>(p: P, lines: readonly ScreenplayLine[], save: (f: Partial<Project>) => void): P | undefined {
    const fields: Partial<Project> = {};
    if (p.scriptReadHash && p.scriptReadHash !== scriptWordsHash(lines) && p.scriptReadHash === legacyWordsHash(lines)) fields.scriptReadHash = scriptWordsHash(lines);
    const now = sceneHashes(p.scenes, lines);
    if (p.scriptReadScenes && now?.some((n) => p.scriptReadScenes!.some((x) => x.id === n.id && x.hash !== n.hash && x.hash === n.legacy))) {
        fields.scriptReadScenes = p.scriptReadScenes.map((x) => { const n = now.find((y) => y.id === x.id); return n && x.hash === n.legacy ? { id: x.id, hash: n.hash } : x; });
    }
    if (!Object.keys(fields).length) return undefined;
    save(fields);
    return { ...p, ...fields };
}
let running = false;
/** An action or dialogue line with words — something a camera can see or hear. */
const hasSeenWords = (lines: Array<{ type: string; text: string }>) => lines.some((l) => (l.type === 'action' || l.type === 'dialogue') && l.text.trim());

/** THE read. Resolves with what happened (never rejects); a failure is a red Bell line + "Try again".
 *  Step 3: `{ sceneId }` = re-read ONE scene (Coverage's "Re-read this scene" + the AD's rereadScene): only that
 *  scene's screenplay lines are sent (one call), only its technical lines + shots change (ids kept, shots never lost).
 *  `{ sceneIds }` = the automatic read's changed scenes: one call each, ONE question, then each lands. */
export function readTechnicalScript(opts: { sceneId?: string; sceneIds?: string[]; auto?: boolean } = {}): Promise<TechReadOutcome> {
    const mine = ++generation;
    running = true;
    const p = run(mine, opts.sceneIds ?? (opts.sceneId ? [opts.sceneId] : undefined), opts.auto).finally(() => { if (mine === generation) running = false; });
    inFlight = p;
    return p;
}

/** Tests: the director's answer to the automatic read's question (null = the real ask card). */
let ask: ((title: string, message: string) => Promise<boolean>) | null = null;
export function _setReadAskForTests(a: typeof ask): void { ask = a; }
async function askDirector(title: string, message: string, okLabel = 'Go ahead', cancelLabel = 'Not now'): Promise<boolean> {
    if (ask) return ask(title, message);
    const { askConfirm } = await import('@/components/ui/confirm-host');
    return askConfirm({ title, message, okLabel, cancelLabel });
}

async function run(mine: number, sceneIds: string[] | undefined, auto = false): Promise<TechReadOutcome> {
    const [{ useProjectStore }, { useScreenplayStore }, { withoutTitlePage }] = await Promise.all([import('@/stores/project-store'), import('@/stores/screenplay-store'), import('@/lib/screenplay-import')]);
    const projectId = useProjectStore.getState().project?.id;
    const lines = (useScreenplayStore.getState().document?.lines ?? []).slice();
    const fail = (why: string, offers: TechOffer[] = [], fix?: AiFix): TechReadOutcome => {
        const message = `The script read failed: ${why.replace(/[.?]$/, '')}${/\?$/.test(why) ? '?' : '.'} The shots from the script rules stay for now (character descriptions may still be in them).`;
        bell(message, 'error', undefined, SOURCE);
        // useful-error-popups: the pop-up = WHAT · WHY · HOW + its fix buttons ([Use X] / [Add credits ↗] / [Fix key] / [Try again]).
        void import('@/lib/llm/brain-offer').then((m) => m.offerBrains({ what: 'The script read failed', message, offers, fix, retry: () => { void readTechnicalScript(); } }))
            .catch((e) => console.error('[technical-script] the Try again button could not be shown:', e));
        return { ok: false, message };
    };
    // lock 6: the whole read never sends the title page ("Title: … Author: …" is never action, never a shot)
    // shot-box-tie Part 1: an AUTOMATIC read of a scene sends ONLY its changed / new lines (`partialRead`; the scene
    // rides along as read-only `context`) — the lines the writer did not touch keep their technical lines exactly.
    const sends: Array<{ sceneId?: string; lines: ScreenplayLine[]; scene?: ScreenplayLine[] }> = [];
    if (!sceneIds) sends.push({ lines: withoutTitlePage(lines) });
    else {
        const { sceneScripts } = await import('@/lib/coverage/lining');
        const scenes = [...(useProjectStore.getState().project?.scenes ?? [])].sort((a, b) => a.order - b.order);
        const scripts = sceneScripts(scenes, lines);
        for (const sceneId of sceneIds) {
            const one = scripts.find((x) => x.sceneId === sceneId);
            if (!one) {
                const message = `The scene could not be re-read: "${scenes.find((x) => x.id === sceneId)?.heading ?? sceneId}" is not in the screenplay now.`;
                bell(message, 'error', undefined, SOURCE);
                return { ok: false, message };
            }
            const sc = scenes.find((x) => x.id === sceneId);
            const part = auto && sc?.techLines?.length ? partialRead(sc.techLines, sc.readLines, one.lines) : null;
            if (part) sends.push({ sceneId, lines: part.send, scene: one.lines.slice() });
            else {
                // said, never silent: a scene read before the app kept each line's words is read whole this one time
                if (auto && sc?.techLines?.length) bell(`Scene ${scenes.indexOf(sc) + 1} is read whole this once: it was read before the app kept each screenplay line's words. From now on only the lines you change are read.`, 'info', undefined, SOURCE);
                sends.push({ sceneId, lines: one.lines.slice() });
            }
        }
    }
    if (!projectId) return fail('no project is open');
    if (!lines.some((l) => l.text.trim())) return fail('the Writer\'s Room has no screenplay lines');
    if (sends.some((x) => !hasSeenWords(x.scene ?? x.lines))) return fail('the screenplay has only scene headings so far — write an action or dialogue line under one, then read it');
    bell(READING_LINE, 'info', undefined, SOURCE);
    try {
        const entities = (useProjectStore.getState().project?.bibleEntities ?? [])
            .filter((e) => e.type === 'character' || e.type === 'location' || e.type === 'object')
            .map((e) => ({ kind: e.type === 'object' ? 'prop' : e.type, name: e.name }));
        let model = '';
        let switched = '';
        const repairs: string[] = [];
        const answers: TechAnswer[] = [];
        for (const x of sends) {
            const heading = x.lines.find((l) => l.type === 'scene-heading');
            // a deletion / a move only: nothing new to read (no call) — the kept lines and the boxes do the rest
            if (x.scene && heading && !x.lines.some((l) => (l.type === 'action' || l.type === 'dialogue') && wordsOf(l.text))) {
                answers.push({ entities: [], scenes: [{ sceneHeadingLineId: heading.id, lines: [] }] });
                continue;
            }
            const parts: TechAnswer[] = [];
            for (const batch of scriptBatches(x.lines)) {
                const r = await post({ lines: batch, entities, projectId, ...(auto ? { auto: true as const } : {}), ...(x.scene ? { context: x.scene } : {}) }); // auto = middle tier
                parts.push(r.answer);
                repairs.push(...(r.repairs ?? []));
                model = r.model;
                if (r.switched) switched = r.switched;
            }
            const got = mergeAnswers(parts);
            answers.push(x.scene ? onlyTheSentLines(got, x.lines) : got);
        }
        const superseded = (): TechReadOutcome | null => {
            if (mine === generation) return null;
            const message = 'An older read of the script was set aside: a newer one is running.';
            bell(message, 'info', undefined, SOURCE);
            return { ok: false, message };
        };
        const moved = (): TechReadOutcome | null => {
            const now = useScreenplayStore.getState().document?.lines ?? [];
            if (now.map((l) => `${l.id}\u0000${l.text}`).join('\n') === lines.map((l) => `${l.id}\u0000${l.text}`).join('\n')) return null;
            if (auto) { // the writer kept typing: their next save / leaving Write reads the new words (never a red line for that)
                autoTriedHash = '';
                const message = 'The screenplay changed while it was being read — it is read again on your next save or when you leave Write.';
                bell(message, 'info', undefined, SOURCE);
                return { ok: false, message };
            }
            return fail('the screenplay changed while it was being read (read it again)');
        };
        const early = superseded() ?? moved();
        if (early) return early;
        if (switched) bell(`${switched} for this script read.`, 'warning', undefined, SOURCE);
        // lock 4: an AUTOMATIC read never changes the storyboard or the Story Bible by itself — ONE question first.
        const remove = new Set<string>();
        if (auto) {
            const { previewTechScript, readQuestion, READ_QUESTION_TITLE, READ_NOT_NOW, lostShotQuestion } = await import('./apply');
            const pr = useProjectStore.getState().project!;
            const previews = answers.map((a, i) => previewTechScript(pr, a, lines, { sent: sends[i].lines, scene: sends[i].scene }));
            // read-question-and-place: ONE wording (readQuestion) — the pop-up, the Bell and the AD chat say the same lines
            const question = readQuestion(previews);
            if (question) {
                bell(`${READ_QUESTION_TITLE}\n${question}`, 'info', undefined, SOURCE);
                sayInADChat(`${READ_QUESTION_TITLE}\n${question}`);
                const yes = await askDirector(READ_QUESTION_TITLE, question, 'Update storyboard', 'Not now');
                const late = superseded() ?? moved();
                if (late) return late;
                if (!yes) {
                    bell(READ_NOT_NOW, 'info', undefined, SOURCE);
                    sayInADChat(READ_NOT_NOW);
                    return { ok: false, message: READ_NOT_NOW };
                }
                // shot-box-tie Part 2: a box with the director's work whose line is gone — asked one by one; closing
                // the question = keep (it stays, "can't find its words"). Remove = the row goes; its takes stay in the Bin.
                for (const x of previews.flatMap((p) => p.lost)) {
                    const q = lostShotQuestion(x);
                    const gone = await askDirector(q.title, q.message, q.remove, q.keep);
                    if (gone) remove.add(x.id);
                }
                const after = superseded() ?? moved();
                if (after) return after;
            }
        }
        const [{ applyTechScript }, { asSystemWork }] = await Promise.all([import('./apply'), import('@/lib/assistant-director/ad-recorder')]);
        // KR3-11: the read's Bible fill is the app's own work — the AD record names it "script read", never a director-edit.
        // leo-script-read: a TYPED screenplay may have headings with no project scene yet (only the importer, the AD's
        // write and Coverage / the shot list make them) → the same materializer those doors run, before the read lands.
        const { sceneOfHeadingLine } = await import('./apply');
        const headings = lines.filter((l) => l.type === 'scene-heading' && l.text.trim()).length;
        if (!sceneIds && sceneOfHeadingLine(useProjectStore.getState().project?.scenes ?? [], lines).size < headings) {
            (await import('@/lib/materialize-scenes')).materializeScenesFromScreenplay(lines);
        }
        const { watchAgreement } = await import('@/lib/shot-agreement-news');   // the read moves who is on the lines: what that breaks is said
        const report = watchAgreement(() => asSystemWork('script read', () => {
            const total: TechApplyReport = { techLines: 0, titles: 0, shots: 0, scenes: 0, entriesCreated: [], filled: [], keptUserShots: 0 };
            sends.forEach((x, i) => {
                const r = applyTechScript(projectId, answers[i], lines, x.lines, { scene: x.scene, remove });
                total.techLines += r.techLines; total.titles += r.titles; total.shots += r.shots; total.scenes += r.scenes;
                total.entriesCreated.push(...r.entriesCreated); total.filled.push(...r.filled); total.keptUserShots += r.keptUserShots;
                // script-read-on-need: each scene's words hash = what the next automatic read compares against
                if (!x.sceneId) useProjectStore.getState().restoreProjectFields({ scriptReadHash: scriptWordsHash(lines), scriptReadScenes: savedSceneHashes(sceneHashes(useProjectStore.getState().project?.scenes ?? [], lines)) });
                else {
                    const was = useProjectStore.getState().project?.scriptReadScenes;
                    const hash = scriptWordsHash(x.scene ?? x.lines);
                    if (was) useProjectStore.getState().restoreProjectFields({ scriptReadScenes: was.some((y) => y.id === x.sceneId) ? was.map((y) => (y.id === x.sceneId ? { id: y.id, hash } : y)) : [...was, { id: x.sceneId, hash }] });
                }
            });
            return total;
        }));
        const filled = report.filled.length ? ` Story Bible filled: ${report.filled.join('; ')}.` : '';
        const made = report.entriesCreated.length ? ` New entries: ${report.entriesCreated.join(', ')}.` : '';
        const kept = report.keptUserShots ? ` ${report.keptUserShots} shot${report.keptUserShots === 1 ? '' : 's'} with your work kept.` : '';
        const fixed = repairs.length ? ` · the check repaired ${repairs.length} line${repairs.length === 1 ? '' : 's'}` : '';
        const message = `${sceneIds ? 'Scene re-read' : 'Script read'}: ${techCountWords({ lines: report.techLines, titles: report.titles })} in ${report.scenes} scene${report.scenes === 1 ? '' : 's'} → ${report.shots} shots${fixed} · read by ${MODEL_LABELS[model] ?? model}.${filled}${made}${kept}`;
        bell(message, 'success', undefined, SOURCE);
        sayInADChat(message);
        if (repairs.length) console.info(`[technical-script] the check repaired:\n- ${repairs.join('\n- ')}`);
        return { ok: true, message, report, model, repairs };
    } catch (e) {
        if (mine !== generation) return { ok: false, message: 'An older read of the script was set aside: a newer one is running.' };
        return fail(e instanceof Error ? e.message : String(e), e instanceof TechPostError ? e.offers : [], e instanceof TechPostError ? e.fix : undefined);
    }
}
