'use client';
/* ═══════════════════════════════════════════════════════════════
   What made this take — plain words on two surfaces (Card R2, 2026-10-22).

   ONE component, drawn twice: on the shot card's BACK (under the prompt) and at the TOP of the
   shot's Properties panel. It reads the take's own `settings`, the record the runner wrote when the
   picture was drawn (Card R1, `takeSettings` in ltx/use-segment-runner.ts) — so it keeps describing
   the take that is in the cut, even after the owner moves the panel.

   Owner style: plain text + numbers, no boxes, no pills. `Prompt` is skipped — the card back already
   shows the prompt above this block.

   A take made before 22 Oct carries no settings: ONE muted line, never an empty block.
   ═══════════════════════════════════════════════════════════════ */

import { takeWordsOf, WORDS_SENT, WORDS_TYPED, WORDS_APP, APP_REWRITE, ENHANCER_TOLD, RECIPE_RAN } from '@/lib/maker-readback';
import { LTX_ENHANCER_SYSTEM_PROMPTS, LTX_ENHANCER_SOURCE } from '@/lib/ltx-enhancer-prompts';
import './maker-settings.css';

/** The take's recorded settings — `null` when the shot has no take / the take predates the record. */
export type TakeSettings = Record<string, string> | null | undefined;

const WORD_KEYS = new Set([WORDS_SENT, WORDS_TYPED, WORDS_APP, APP_REWRITE, ENHANCER_TOLD, RECIPE_RAN]); // + the recipe id (a code name; drawn as the Draft/Final label)

/** MAKER TRANSPARENCY (owner rule 2026-11-14): the words that reached the model, the typed words beside them when
 *  different, every StoryTown rewrite, and — behind a disclosure — what the GPU's enhancer is told. Read through
 *  `takeWordsOf`, the SAME reader the AD's readTakeWords uses. A take with no words record shows nothing here. */
export function TakeWords({ settings }: { settings: TakeSettings }) {
    const w = takeWordsOf(settings);
    if (!w.sent && !w.app) return null;
    return (
        <div className="take-words" data-take-words="">
            {w.sent && <div><span className="take-words__k">{WORDS_SENT}: </span><span className="take-words__text" data-words-sent="">{w.sent}</span></div>}
            {w.typed && <div><span className="take-words__k">{WORDS_TYPED}: </span><span className="take-words__text" data-words-typed="">{w.typed}</span></div>}
            {w.rewrite && <div><span className="take-words__k">{APP_REWRITE}: </span><span className="take-words__text" data-app-rewrite="">{w.rewrite}</span></div>}
            {w.app && w.app !== w.sent && <div><span className="take-words__k">{WORDS_APP}: </span><span className="take-words__text">{w.app}</span></div>}
            {w.enhancer && (
                <details data-enhancer-told="">
                    <summary>What the enhancer is told</summary>
                    <pre>{LTX_ENHANCER_SYSTEM_PROMPTS[w.enhancer]}</pre>
                    <a href={LTX_ENHANCER_SOURCE} target="_blank" rel="noreferrer">Source: ComfyUI comfy_extras/nodes_textgen.py</a>
                </details>
            )}
        </div>
    );
}

/** Old takes say so, honestly — the exact words the owner asked for. */
export const NO_SETTINGS_NOTE = 'settings not recorded (made before 22 Oct)';

/** Said when a result has no words record (made before it was recorded) — never a blank, never the typed words. */
export const NO_WORDS_NOTE = 'not recorded for this take';
export const SETTINGS_USED = 'Settings used';

/** VIDEO-J4 (owner 2026-11-18): each reference picture is listed ONCE — the runner's record spells a picture ref as
 *  `<label> (picture)` and the label already says it ("CONDUCTOR's picture (picture)"). The record is not rewritten,
 *  only how every door reads it. Pure. */
export function oneRefWord(settings: TakeSettings): TakeSettings {
    const v = settings?.['Reference pictures'];
    return v ? { ...settings, 'Reference pictures': v.replace(/ \(picture\)(?=,|$)/g, '') } : settings;
}

/** THE result record (owner rule 2026-11-14), on EVERY result card whichever door started the run — the shot card's
 *  back, Properties, the Make box / AD chat card and the canvas tool cards: "Words sent to the model" + "Settings used".
 *  `Take 3 — made with` heads it when a take number is given. */
export function TakeSettingsList({ settings, takeNumber, muted = false }: {
    settings: TakeSettings;
    /** 1-based take number — omitted in the Properties panel, which already says "This take". */
    takeNumber?: number;
    /** Draw the lines dimmer (the Properties panel's own tone). */
    muted?: boolean;
}) {
    const rows = settings
        ? Object.entries(oneRefWord(settings)!).filter(([k, v]) => k !== 'Prompt' && !WORD_KEYS.has(k) && String(v).trim() !== '')
        : [];
    const w = takeWordsOf(settings);
    return (
        <div className={`take-settings${muted ? ' is-muted' : ''}`} data-take-record="">
            {takeNumber ? <div className="take-settings__title">Take {takeNumber} — made with</div> : null}
            {w.sent || w.app ? <TakeWords settings={settings} /> : (
                <div className="take-words" data-take-words=""><span className="take-words__k">{WORDS_SENT}: </span><span className="take-words__text" data-words-sent="">{NO_WORDS_NOTE}</span></div>
            )}
            <div className="take-settings__title take-settings__title--used" data-settings-used="">{SETTINGS_USED}</div>
            {rows.length ? rows.map(([k, v]) => (
                <div className="take-settings__row" key={k}>
                    <span className="take-settings__k">{k}</span>
                    <span className="take-settings__v">{v}</span>
                </div>
            )) : <div className="take-settings--none">{NO_SETTINGS_NOTE}</div>}
        </div>
    );
}

export default TakeSettingsList;

/* ═══ HONEST TAKE LABEL (owner 2026-11-14) ═══ the card + the panel always say WHICH take is shown. When the newest
   try failed, the picture is still the last GOOD take — say both: "Showing Take 4 (Aleph 2.0) · Take 5 (Seedance 2.5)
   didn't work: <reason>". Never "Take 5 — made with Aleph" (the failed try made no take). */
export interface ShownTake { count: number; active: number; model?: string }
export interface FailedTry { engine?: string; reason?: string }

/** The engine's own "X failed: " prefix off the error (the line already names the engine once). */
export function plainReason(error: string | undefined): string {
    const r = (error ?? '').replace(/^[^:\n]{1,120}? failed: /, '').trim();
    return r || 'the engine gave no reason';
}

export function shownTakeLine(t: ShownTake | null, failed?: FailedTry | null): string {
    const by = (e?: string) => (e ? ` (${e})` : '');
    if (!t) return failed ? `Didn’t work${by(failed.engine)}: ${plainReason(failed.reason)}` : '';
    const shown = `Take ${t.active + 1}${by(t.model)}`;
    if (!failed) return `Showing ${shown}`;
    return `Showing ${shown} · Take ${t.count + 1}${by(failed.engine)} didn’t work: ${plainReason(failed.reason)}`;
}
