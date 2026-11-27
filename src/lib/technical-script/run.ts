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
import { scriptChangedSinceRead, scriptWordsHash, techCountWords } from './tech-lines';
import { mergeAnswers, scriptBatches, type TechAnswer } from './tech-script';
import type { TechApplyReport } from './apply';

export interface TechReadOutcome { ok: boolean; message: string; report?: TechApplyReport; model?: string; repairs?: string[] }

const SOURCE = 'Script read';
export const READING_LINE = 'Reading the script… (Story Bible descriptions + the technical script, in the background)';

/** One batch → the checked answer (real line ids). Throws with the server's own words. */
export type TechPost = (body: { lines: ScreenplayLine[]; entities: Array<{ kind: string; name: string }>; projectId: string }) => Promise<{ answer: TechAnswer; repairs?: string[]; model: string; provider: string }>;

/** The real POST (browser): the user's own keys + their chosen brain ride in the body, never logged. */
export const postTechScript: TechPost = async (body) => {
    const [{ getAuthHeaders }, { getLLMKeyBag, getSelectedBrain }] = await Promise.all([import('@/lib/getAuthHeaders'), import('@/lib/llm/llm-keys-client')]);
    const res = await fetch('/api/technical-script', {
        method: 'POST', headers: await getAuthHeaders(),
        body: JSON.stringify({ ...body, llmKeys: getLLMKeyBag(), brain: getSelectedBrain() }),
    });
    let data: Record<string, unknown> = {};
    try { data = await res.json(); } catch { /* reported below */ }
    if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : `the script-reading service answered ${res.status}`);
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

/* ─── leo-script-read (owner 2026-11-23): EVERY screenplay gets the read — typed, pasted, AD-written ───
   The app shell (hooks/use-auto-script-read) calls `readIfScriptChanged()` when the writer pauses (AUTO_READ_IDLE_MS)
   or leaves the Write tab. It reads ONLY when the words differ from the last whole read (`Project.scriptReadHash`).
   One read at a time: a running read is waited for, then checked again. An auto read that FAILED (no key…) is said once
   (red Bell + Try again); auto reads then wait until the words change again — the Bell never repeats every pause. */
export const AUTO_READ_IDLE_MS = 20_000;
let autoTriedHash = '';

export async function readIfScriptChanged(): Promise<TechReadOutcome | null> {
    if (inFlight) await inFlight.catch(() => undefined);
    const [{ useProjectStore }, { useScreenplayStore }] = await Promise.all([import('@/stores/project-store'), import('@/stores/screenplay-store')]);
    const p = useProjectStore.getState().project;
    const lines = useScreenplayStore.getState().document?.lines ?? [];
    // ponytail: no scene heading = the read can't land a single line (it fails every time) → no automatic paid read;
    // the director's own read (Coverage / AD) still runs and says why. Upgrade: read heading-less scripts as one scene.
    // L-2 (Film Rule −1): only a heading, no action / dialogue yet = nothing a camera can see → skip, silently.
    if (!p || !lines.some((l) => l.type === 'scene-heading' && l.text.trim()) || !hasSeenWords(lines) || !scriptChangedSinceRead(p, lines)) return null;
    const hash = `${p.id}:${scriptWordsHash(lines)}`;
    if (hash === autoTriedHash || running) return null;
    autoTriedHash = hash;
    return readTechnicalScript({ auto: true });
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
    const fail = (why: string): TechReadOutcome => {
        const message = `The script read failed: ${why}. The shots from the script rules stay for now (character descriptions may still be in them).`;
        bell(message, 'error', undefined, SOURCE);
        void import('@/hooks/use-app-toast').then(({ toast }) => toast(message, { duration: 60_000, action: { label: 'Try again', onClick: () => { void readTechnicalScript(); } } }))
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
        const repairs: string[] = [];
        for (const batch of scriptBatches(sent)) {
            const r = await post({ lines: batch, entities, projectId });
            parts.push(r.answer);
            repairs.push(...(r.repairs ?? []));
            model = r.model;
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
                const message = 'The screenplay changed while it was being read — it is read again when you pause.';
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
            if (!sceneId) useProjectStore.getState().restoreProjectFields({ scriptReadHash: scriptWordsHash(lines) });
            return r;
        });
        const filled = report.filled.length ? ` Story Bible filled: ${report.filled.join('; ')}.` : '';
        const made = report.entriesCreated.length ? ` New entries: ${report.entriesCreated.join(', ')}.` : '';
        const kept = report.keptUserShots ? ` ${report.keptUserShots} shot${report.keptUserShots === 1 ? '' : 's'} with your work kept.` : '';
        const fixed = repairs.length ? ` · the check repaired ${repairs.length} line${repairs.length === 1 ? '' : 's'}` : '';
        const message = `${sceneId ? 'Scene re-read' : 'Script read'}: ${techCountWords({ lines: report.techLines, titles: report.titles })} in ${report.scenes} scene${report.scenes === 1 ? '' : 's'} → ${report.shots} shots${fixed} · read by ${MODEL_LABELS[model] ?? model}.${filled}${made}${kept}`;
        bell(message, 'success', undefined, SOURCE);
        sayInADChat(message);
        if (repairs.length) console.info(`[technical-script] the check repaired:\n- ${repairs.join('\n- ')}`);
        return { ok: true, message, report, model, repairs };
    } catch (e) {
        if (mine !== generation) return { ok: false, message: 'An older read of the script was set aside: a newer one is running.' };
        return fail(e instanceof Error ? e.message : String(e));
    }
}
