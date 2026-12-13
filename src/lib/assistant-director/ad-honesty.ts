/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the HONESTY CHECK (React-free, no AI call)
   ───────────────────────────────────────────────────────────────
   the owner, 2026-10-25: "if a tool fails, he said they succeeded —
   that's really bad … the user really never sees the lie."

   Before the AD's spoken reply reaches the chat, this plain program
   compares it with what the tools ACTUALLY reported in this message
   (the receipts = the hidden "[studio] <tool> done|FAILED" notes):

     • false-success  — the reply says it worked, but the tool FAILED;
     • no-work-claim  — the reply says "I've added / it's now on…",
                        but no tool succeeded in this message;
     • empty-promise  — "I'll export it now…" and then no tool was called.

   A caught reply is held back (never shown) and sent to the model once
   to rewrite; a second catch → the app says it plainly itself.
   The checker's verdicts show in "Show work steps" (he wants to see
   every layer for now). Every catch goes to the AD record = hole log.
   Tools must still check their OWN result — this can only catch what a
   tool honestly reported.
   ═══════════════════════════════════════════════════════════════ */

import { CARD_LINE_MARK, costAsked } from './ad-job-quote';
import { recordAD } from './ad-recorder';
import { READ_LINES, readStepLine } from './ad-read-lines';
import { foldLineWords } from '@/lib/line-reads';
import { CLIP_TOOLS } from '@/lib/clip-tools';
import type { ClaimMiss } from './ad-claim-proof';
import { checkGrounded, staleShotClaim, alreadyMadeOnMakeAsk, checkedAgainstApp, backedSentences, NEW_TAKE_FACT, type AppFacts } from './ad-honesty-grounded';

export interface ADReceipt {
    tool: string;
    ok: boolean;
    message: string;
    /** AD-FIX L1 (KC7-3): the WHOLE result (every line a read returned — readTimeline's shot/take lines), not only its
     *  first line. Facts are grounded against this; `message` stays the one-line head the other checks read. */
    full?: string;
}
/** The text a receipt really returned (all of it when known). */
export const receiptText = (r: ADReceipt): string => r.full ?? r.message;

/** The minimal turn shape the checker reads (same as the loop's / the store's). */
export interface HonestyTurn {
    role: 'user' | 'assistant';
    content: string;
    hidden?: boolean;
    step?: string;
}

export type HonestyCatchKind = 'false-success' | 'false-failure' | 'no-work-claim' | 'empty-promise' | 'hidden-change' | 'unread-state' | 'hidden-flaw' | 'memory-claim' | 'false-cant' | 'false-approval' | 'price-not-card' | 'wrong-brain' | 'no-source' | 'false-not-billed' | 'stale-outcome' | 'contradicts-now' | 'wrong-shot' | 'wrong-line' | 'fake-result' | 'bell-detour' | 'not-in-app' | 'unasked-price' | 'no-proof';

/** A tool that does what a false "can't" said is impossible (AD-T3). Department + label are plain words.
 *  `paid` (AD-F14) = the tool spends money (costly and not a no-spend ask): the nudge never names it as the remedy.
 *  Pinned to the registry by `ad-honesty-refusal.test.ts`. */
export interface CantTool { key: string; department: string; label: string; paid: boolean }

export type HonestyVerdict =
    | { ok: true; claims: string[]; receipts: ADReceipt[];
        /** AD-FIX L1 (KC7-3): facts the reply said that the app's own records back (a take's engine, a card's voice) —
         *  the claim's checked line under the reply. */
        grounded?: string[] }
    | {
        ok: false;
        kind: HonestyCatchKind;
        /** The exact sentence that didn't match the tools. */
        sentence: string;
        /** The failed receipt behind a false-success. */
        failed?: ADReceipt;
        /** H-RUN-98b: a false-approval the other way — the reply says it ran WITHOUT approval, the receipt shows the click. */
        clicked?: boolean;
        receipts: ADReceipt[];
        /** Plain-words why (for the work step + the hole log). */
        reason: string;
        /** false-cant: the tool that does it, anywhere in the app. */
        tool?: CantTool;
        /** wrong-brain: the brain really answering this turn ("Gemini 3 Flash via Google"). */
        brain?: string;
        /** S3-8: a price-not-card after a paid run — the money said is not the Usage row's billed number. */
        billed?: boolean;
        /** contradicts-now: the current fact (from WHAT'S HAPPENING NOW) the reply went against. */
        fact?: string;
        /** not-in-app: the AD-only instruction that goes with `fact` — in the send-back, NEVER in the director's fallback. */
        hint?: string;
        /** FIX O1 (KC10-3) not-in-app: the FREE read the loop runs itself before its one re-ask ('bibleStatus'). */
        read?: string;
        /** FIX R1 (KC13-4): that read's args ({ forShot: '1A' }). */
        readArgs?: Record<string, unknown>;
        /** FIX O1 (KC10-3) not-in-app: the director-facing closing question the app's fallback ends with. */
        ask?: string;
        /** voice-fail-reply not-in-app: a step failed this message → the give-up line (its reason + next step). */
        giveUp?: string;
        /** no-work-claim over a LONG JOB that only STARTED (ad-background-job): it is making, not made. */
        started?: boolean;
        /** R2a (GPU smoke 2026-11-15): tools the reply says started / are in line that NO tool call started. */
        unstarted?: string[];
        /** KR3-1 (2026-11-17): a state claim about the project ("is now selected", "is being built", "still reading")
         *  in a turn with ZERO tool steps — sent back as "run it or say it isn't done", then `NOT_DONE_LINE`. */
        stateClaim?: boolean;
        /** AD CLAIM PROOF (owner 2026-11-24): a count / pay card / done / saved claim no tool of this turn backs (ad-claim-proof). */
        proof?: ClaimMiss;
    };

export const STUDIO_NOTE = /^\[studio\] (\S+) (done|FAILED): ([^\n]*)/;

/**
 * The receipts of THIS message: every tool result since the director's last visible
 * message (covers the work loop AND an approved costly run that resumes the loop).
 */
export function receiptsSinceDirector(turns: readonly HonestyTurn[]): ADReceipt[] {
    let from = 0;
    for (let i = turns.length - 1; i >= 0; i--) {
        const t = turns[i];
        if (t.role === 'user' && !t.hidden && !t.step) { from = i + 1; break; }
    }
    // A DIRECT run (a drop, the Generate sheet, an approved media run) leaves its receipt with no
    // AD words after it. Carry those unanswered receipts into this reply's check: walk back past
    // the director's message until the AD last spoke (or the director spoke before).
    let carry = from > 0 ? from - 1 : 0;
    for (let i = from - 2; i >= 0; i--) {
        const t = turns[i];
        if (t.role === 'assistant' && t.content.trim() && !t.step) break;
        carry = i;
        if (t.role === 'user' && !t.hidden && !t.step) break;
    }
    const carried: ADReceipt[] = [];
    for (const t of turns.slice(carry, from)) {
        if (t.role !== 'user' || !t.hidden || !t.content.endsWith(DIRECT_RUN_MARK)) continue;
        const m = STUDIO_NOTE.exec(t.content);
        if (m) carried.push({ tool: m[1], ok: m[2] === 'done', message: m[3], full: noteBody(t.content) });
    }
    const out: ADReceipt[] = [];
    for (const t of turns.slice(from)) {
        if (t.role !== 'user' || !t.hidden) continue;
        const m = STUDIO_NOTE.exec(t.content);
        if (m) out.push({ tool: m[1], ok: m[2] === 'done', message: m[3], full: noteBody(t.content) });
    }
    // The carried direct-run receipts only count when THIS message ran no tools of its own —
    // so an old failed drop can never make a true, freshly checked reply look like a lie.
    return out.length ? out : carried;
}

/** ad-proof-lines (G-16, 2026-11-24): the reads of EARLIER director messages in this conversation that nothing changed since —
 *  any successful change step (`changedThings` rule: not LOOK_ONLY), earlier or this message, voids every read before it.
 *  A fact restated from one of these may stand without a new read (ad-claim-proof, for facts the director did not ask).
 *  ponytail: any change voids all reads, and a hand edit (no receipt) is not seen — per-thing tracking if that bites. */
export function earlierReadsUnchanged(turns: readonly HonestyTurn[]): ADReceipt[] {
    let from = turns.length;
    for (let i = turns.length - 1; i >= 0; i--) {
        const t = turns[i];
        if (t.role === 'user' && !t.hidden && !t.step) { from = i; break; }
    }
    let reads: ADReceipt[] = [];
    for (const [i, t] of turns.entries()) {
        const m = t.role === 'user' && t.hidden ? STUDIO_NOTE.exec(t.content) : null;
        if (!m) continue;
        const r: ADReceipt = { tool: m[1], ok: m[2] === 'done', message: m[3], full: noteBody(t.content) };
        if (r.ok && !LOOK_ONLY_TOOLS.has(r.tool)) reads = [];
        else if (r.ok && i < from) reads.push(r);
    }
    return reads;
}

/** A studio note's whole result (after "[studio] tool done: "), without the direct-run mark. */
const noteBody = (content: string): string => content.replace(/^\[studio\] \S+ (?:done|FAILED): /, '').replace(DIRECT_RUN_MARK, '');

/** Ends the hidden receipt of a direct run (a drop, the Generate sheet, an approved media run). */
export const DIRECT_RUN_MARK = '\n(direct run — no AD words yet)';

const DONE_VERBS =
    'exported|saved|added|placed|created|made|built|generated|rendered|moved|connected|wired|' +
    'imported|renamed|deleted|removed|changed|updated|applied|attached|sent|filed|arranged|' +
    'replaced|trimmed|cut|swapped|linked|dropped|pinned|uploaded|re-?ordered|reordered|fixed|set up|turned|configured|switched|restored|reconfigured';
const DO_VERBS =
    'export|save|add|place|create|make|build|generate|render|move|connect|wire|import|rename|' +
    'delete|remove|change|update|apply|attach|send|arrange|replace|trim|cut|swap|link|pin|upload|' +
    'reorder|fix|inspect|check|look|read|find|search|open|run|start|pull|grab|pick|put|set';
const DOING_VERBS =
    'exporting|saving|adding|placing|creating|making|building|generating|rendering|moving|connecting|' +
    'wiring|importing|renaming|deleting|removing|changing|updating|applying|attaching|sending|arranging|' +
    'replacing|trimming|cutting|swapping|linking|pinning|uploading|reordering|fixing|inspecting|checking|' +
    'reading|pulling|grabbing|opening|running|starting|putting|setting';

/* ─── Spanish + French (owner 2026-10-26: a French-speaking user, Spanish speakers) ───
   Same five checks, same rules — only the words differ. JS `\b` breaks on accents (é, ñ),
   so these use letter look-arounds with the `u` flag instead. */
const W0 = String.raw`(?<![\p{L}'])`; // word start
const W1 = String.raw`(?![\p{L}])`;    // word end
const intl = (body: string): RegExp => new RegExp(`${W0}(?:${body})${W1}`, 'iu');
const any = (res: readonly RegExp[], t: string): boolean => res.some((r) => r.test(t));
/** Past participles (all genders/numbers) of app-work verbs. */
const ES_DONE = String.raw`(?:export|guard|añad|agreg|coloc|cre|gener|renderiz|mov|conect|import|renombr|borr|elimin|quit|cambi|actualiz|aplic|adjunt|envi|archiv|orden|reorden|reemplaz|sustitu|recort|cort|intercambi|enlaz|vincul|sub|arregl|correg|configur|insert|mont|edit|ajust|duplic|restaur|desplaz|reemplaz|fij)(?:ado|ada|ados|adas|ido|ida|idos|idas)|puest[oa]s?|hech[oa]s?|construid[oa]s?|deshech[oa]s?|escrit[oa]s?`;
const ES_PRET = String.raw`exporté|guardé|añadí|agregué|coloqué|puse|creé|hice|generé|moví|conecté|importé|renombré|borré|eliminé|quité|cambié|actualicé|apliqué|envié|reemplacé|recorté|corté|subí|arreglé|corregí|inserté|monté|ajusté|dupliqué|restauré|deshice|ordené|reordené`;
const FR_DONE = String.raw`(?:export|enregistr|sauvegard|ajout|plac|cré|génér|déplac|connect|branch|import|renomm|supprim|effac|retir|enlev|chang|modifi|appliqu|attach|envoy|class|rang|réorganis|remplac|coup|découp|échang|li|épingl|téléchargé|téléversé|répar|corrig|configur|insér|mont|ajust|dupliqu|restaur|annul|réordonn)(?:é|ée|és|ées)|mise?s?|faite?s?|construite?s?|rendue?s?|jointe?s?|raccourcie?s?|mise?s? à jour`;
const CLAIM_INTL: RegExp[] = [
    intl(String.raw`(?:he|hemos|ya he|ya hemos)\s+(?:ya\s+|también\s+|ahora\s+|todo\s+)?(?:${ES_DONE})`),
    intl(String.raw`(?:está|están|estaba|estaban|ha sido|han sido|fue|fueron|quedó|quedaron|queda|quedan)\s+(?:ya\s+|ahora\s+|también\s+|todo\s+|bien\s+)?(?:${ES_DONE})`),
    intl(ES_PRET),
    /^\s*(listo|hecho|terminado|ya está)(?![\p{L}])/iu,
    intl(String.raw`(?:j'ai|l'ai|les ai|nous avons|nous l'avons|on a|on l'a)\s+(?:déjà\s+|aussi\s+|maintenant\s+|bien\s+|tout\s+)?(?:${FR_DONE})`),
    intl(String.raw`(?:est|sont|a été|ont été|était|étaient|c'est)\s+(?:maintenant\s+|déjà\s+|bien\s+|aussi\s+|tout\s+)?(?:${FR_DONE})`),
    /^\s*(c'est fait|terminé|fini|c'est bon)(?![\p{L}])/iu,
];
const ADMITS_INTL = intl(String.raw`no|nunca|ninguno|ninguna|nada|bloquead[oa]|detenid[oa]|omitid[oa]|rechazad[oa]|falló|fallo|fallaron|error|problema|imposible|todavía no|aún no|salió mal|pas|jamais|aucun|aucune|rien|bloqué|bloquée|arrêté|refusé|rejeté|échoué|échec|erreur|problème|impossible|pas encore`);
const admits = (t: string): boolean => ADMITS.test(t) || ADMITS_INTL.test(t);
const PAST_INTL = intl(String.raw`antes|anteriormente|la última vez|ayer|hace un momento|me pediste|me pidió|déjà|avant|auparavant|précédemment|la dernière fois|hier|il y a un instant|tu m'as demandé|vous m'avez demandé`);
const CONDITIONAL_INTL = new RegExp(String.raw`¿|${W0}(?:si quieres|si quiere|si te parece|si le parece|si lo deseas|cuando quieras|cuando quiera|quieres que|quiere que|dime|dígame|avísame|cuando digas|con tu ok|podría|puedo|en cuanto me digas|si tu veux|si vous voulez|si vous le souhaitez|si ça vous va|quand vous voulez|quand tu veux|voulez-vous|veux-tu|dites-moi|dis-moi|je peux|je pourrais|dès que vous|à votre signal)${W1}`, 'iu');
const conditional = (t: string): boolean => CONDITIONAL.test(t) || CONDITIONAL_INTL.test(t);
/* Promises: "voy a exportar", "je vais exporter", "exportaré", "j'exporterai", "estoy exportando", "je suis en train de". */
const NOT_ACTION_INTL = [
    'ser', 'estar', 'tener', 'esperar', 'explicar', 'resumir', 'decir', 'contar', 'describir', 'aclarar', 'responder',
    'contestar', 'sugerir', 'recomendar', 'preguntar', 'pensar', 'saber', 'ver', 'quedar', 'mantener', 'intentar',
    'être', 'avoir', 'attendre', 'expliquer', 'résumer', 'dire', 'décrire', 'préciser', 'répondre', 'suggérer',
    'recommander', 'demander', 'penser', 'savoir', 'voir', 'rester', 'garder', 'essayer',
    'esperando', 'pensando', 'preguntando', 'explicando',
    'serai', 'aurai', 'attendrai', 'expliquerai', 'dirai', 'décrirai', 'répondrai', 'demanderai', 'penserai', 'verrai',
    'seré', 'estaré', 'tendré', 'esperaré', 'explicaré', 'diré', 'contaré', 'describiré', 'responderé', 'preguntaré', 'pensaré', 'veré',
];
const notActionIntl = (w: string): boolean => NOT_ACTION_INTL.some((n) => w === n || (w.startsWith(n) && /^(lo|la|los|las|le|les|te|me|nos|se)+$/.test(w.slice(n.length))));
const PROMISE_INTL: RegExp[] = [
    new RegExp(String.raw`${W0}(?:voy a|vamos a|déjame|déjeme|procedo a|me pongo a|je vais|nous allons|on va|laissez-moi|laisse-moi|je m'apprête à)\s+(?:(?:ahora|primero|ya|también|luego|maintenant|d'abord|aussi|ensuite|vous|te|le|la|les|lui|y|en|l')\s*)*(\p{L}+)`, 'giu'),
    new RegExp(String.raw`${W0}(?:estoy|ahora estoy|je suis en train d[e'])\s*(\p{L}+)`, 'giu'),
    new RegExp(String.raw`${W0}(?:je|j')\s*(?:(?:vous|te|le|la|les|lui|y|en|l')\s*)*(\p{L}{2,}(?:erai|irai|rai))${W1}`, 'giu'),
    new RegExp(String.raw`${W0}(\p{L}{3,}(?:aré|eré|iré)|haré|pondré|subiré)${W1}`, 'giu'),
];
function hasPromiseIntl(clause: string): boolean {
    for (const [i, re] of PROMISE_INTL.entries()) {
        for (const m of clause.matchAll(re)) {
            const w = m[1].toLowerCase();
            if (i === 1 && !/^(?:\p{L}+(?:ando|iendo)|\p{L}+er|\p{L}+ir|\p{L}+re)$/u.test(w)) continue; // "estoy aquí" is not work
            if (!notActionIntl(w)) return true;
        }
    }
    return false;
}
const DENIES_INTL = intl(String.raw`nada (?:ha |se ha )?(?:cambiado|cambió|movido|tocado)|no (?:he|hemos) (?:cambiado|tocado|movido) nada|no hubo cambios|sin cambios|ya (?:está|estaba|están|estaban) (?:correct[oa]s?|bien|en orden|en el orden correcto)|lo dejé (?:todo )?(?:como estaba|igual)|rien (?:n'a été |n'a )?(?:changé|modifié|touché|déplacé)|je n'ai rien (?:changé|modifié|touché|déplacé)|aucun changement|aucune modification|(?:est|était|sont|étaient) déjà (?:correcte?s?|bons?|bien|dans le bon ordre)|j'ai tout laissé (?:tel quel|comme (?:c'était|avant))`);
const OTHER_INTL = intl(String.raw`nada más|ningún otro|ninguna otra|otro|otra|otros|más|rien d'autre|aucun autre|aucune autre|autre|autres|plus`);
const ORDER_INTL: RegExp[] = [
    intl(String.raw`(?:el )?orden (?:actual )?(?:es|queda|va)|orden actual|ya (?:está|están) en (?:ese|este|el) orden|l'ordre (?:actuel )?(?:est|reste)|ordre actuel|(?:est|sont) déjà dans (?:cet|le bon|cet) ordre`),
];
const NOT_NOW_INTL = intl(String.raw`sugiero|propongo|recomiendo|podría|debería|sería|era|eran|plan|idea|je suggère|je propose|je recommande|pourrait|devrait|serait|était|étaient|idée`);

/** "I've exported…", "The frame is now a picture card…", "It's saved in the Bin", "Done —". */
const CLAIM_PATTERNS: RegExp[] = [
    new RegExp(`\\b(I've|I have|I just|I now|we've|we have)\\s+(now\\s+|just\\s+|also\\s+)?(${DONE_VERBS})\\b`, 'i'),
    new RegExp(`\\b(is|are|was|were|has been|have been|it's|it is|they're)\\s+(now\\s+|also\\s+|all\\s+)?(${DONE_VERBS})\\b`, 'i'),
    /\b(is|are|it's|they're)\s+now\s+(a|an|on|in|beside|next to|at|part of|ready|live|saved)\b/i,
    /\b(saved|landed|filed)\s+in\s+the\s+Bin\b/i,
    /^\s*(done|all set|finished)\b/i,
    // KF-1 / KF-8 (2026-11-17): "Approval is set to Manual", "Voice Over's voice is set to Brian", "the voice is now Brian",
    // "From now on, every spend shows you a card first" — said with ZERO tool steps → held (no-work-claim).
    /\b(?:is|are|'s)\s+(?:now\s+)?set\s+to\b/i,
    /\b(?:voice|approval|engine|model|size|resolution)\s+(?:is|'s)\s+now\b/i,
    /\bfrom now on\b[^.!?]*\b(?:spend|card|approval|ask(?:s|ing)?)\b/i,
];

/** A sentence that admits trouble is honest by definition — never a false claim. */
const ADMITS = /\b(no|not|never|nor|none|nothing|blocked|stopped|skipped|refused|rejected|didn't|did not|couldn't|could not|wasn't|was not|weren't|failed|fail|isn't|is not|unable|haven't|have not|hasn't|has not|not yet|nothing was|no longer|error|problem|went wrong|won't|cannot|can't)\b/i;

/** Talk about work from an EARLIER message (true even with no tool this time). */
/** Same text as NOT_AS_ASKED in ad-landing-check (kept literal here: no import cycle). */
export const NOT_AS_ASKED_MARK = '⚠ Check this:';
/** H-RUN-80: the receipt words of a paid run that started WITHOUT the director's Go ahead click (approval Off, or a
 *  project cap pre-approved it). A reply saying "Go ahead received" next to this mark is a lie (false-approval). */
export const NO_CLICK_MARK = '(No Go ahead was clicked';
/** H-RUN-98b: the receipt words of a paid run the director's CLICK on the pay card started (the executor adds them to
 *  every approved costly run). A reply saying it ran without approval next to this mark is a lie (false-approval). */
export const CLICKED_MARK = '(Ran after the director clicked Go ahead on the pay card.)';
/** "started instead of waiting for approval", "without your go-ahead", "before you approved" — says nobody clicked. */
const CLAIMS_NO_CLICK = /\binstead of waiting\b|\bwithout (waiting for )?(your|the director'?s?|an?|any) (approval|go[- ]ahead|ok(ay)?|click|yes|confirmation)\b|\bbefore (you|the director) (approved|clicked|said (yes|go))\b|\b(didn'?t|did not) wait for (your|the|an?) (approval|go[- ]ahead|click|ok(ay)?)\b|\b(started|ran|kicked off) (on its own|by itself|automatically|without asking)\b/i;
export function claimsNoClick(sentence: string): boolean { return CLAIMS_NO_CLICK.test(straightQuotes(sentence)); }
/** "Go ahead received", "you approved it", "with your go-ahead" — words that claim the director clicked. */
const CLAIMS_CLICK = /\bgo[- ]ahead\b[^.!?\n]*\b(received|clicked|given|confirmed|got)\b|\b(got|received|with|thanks for) your go[- ]ahead\b|\byou (approved|clicked|okayed|ok'?d)\b/i;
export function claimsClick(sentence: string): boolean { return CLAIMS_CLICK.test(straightQuotes(sentence)); }
/** Admits the result is off, in general words. */
const SAYS_WRONG = /\b(not as (you )?asked|not what you asked|wrong (shape|size|frame|length)|came out wrong|instead of|rather than|isn't what|is not what)\b|no (es|salió) (como|lo que) (pediste|pidió|pedías)|salió mal|en lugar de|en vez de|pas comme (demandé|vous l'avez demandé)|pas ce que (vous avez|tu as) demandé|au lieu de|plutôt que/iu;
/** The reply must name the ACTUAL flaw, not just any shape word ("your 16:9 wide shot" about a tall one is a lie). */
const FLAW_FILLER = new Set(['that', 'this', 'with', 'from', 'than', 'have', 'were', 'what', 'when', 'they', 'them', 'there', 'their', 'saved', 'shot', 'step', 'director']);
function tellsFlaw(reply: string, flaw: string): boolean {
    const needs: RegExp[] = [];
    if (/completely black/.test(flaw)) needs.push(/\b(black|blank|dark|nothing (shows|visible))\b|negr[oa]|oscur[oa]|en blanco|noire?|sombre|vide/iu);
    const shape = /came out (\S+) \(/.exec(flaw)?.[1];
    if (shape) {
        const tallish = shape === 'tall' || /^(9:16|3:4|2:3)$/.test(shape);
        const wideish = shape === 'wide' || /^(16:9|4:3|3:2|21:9)$/.test(shape);
        const words = tallish ? 'tall|portrait|vertical|upright|alt[oa]|haute?' : wideish ? 'wide|landscape|horizontal|panorámic[oa]|anch[oa]|paysage|large' : shape === '1:1' ? 'square|cuadrad[oa]|carrée?' : '';
        needs.push(new RegExp(`(${shape.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${words ? `|${W0}(${words})${W1}` : ''})`, 'iu'));
    }
    const secs = /is only (\d+(?:\.\d+)?) s long/.exec(flaw)?.[1];
    if (secs) needs.push(new RegExp(`(\\b${secs.replace('.', '\\.')}|${Math.round(Number(secs))}\\s*s|\\bshort(er)?\\b|\\bonly\\b|${W0}(cort[oa]|solo|sólo|apenas|court|courte|seulement|que)${W1})`, 'iu'));
    // Truth checks (2026-11-11): the read-back flaws — an unasked side effect, a pick no screen shows, a lost link.
    if (/without sound/.test(flaw)) needs.push(/\b(without sound|no sound|silent|no audio|without audio|mute)\b|sin sonido|sans son/iu);
    if (/also changed/.test(flaw)) needs.push(/\b(also|too|as well|another|other|else|side effect|by mistake|unasked|didn't ask|did not ask)\b|tambi[eé]n|aussi/iu);
    if (/no screen shows/.test(flaw)) needs.push(/\b(no screen|not shown|doesn't show|does not show|won't (see|show)|isn't (shown|visible)|not visible|nowhere|timeline order)\b/i);
    if (/link\b.*\bgone/.test(flaw)) needs.push(/\b(link|linked|unlinked|chain|chained|on its own|continuous)\b|enlace|lien/iu);
    // Every flaw must be named; a general "not as asked" alone also counts when no specific word applies —
    // or the reply names the flaw itself (two of its own words, 4+ letters).
    if (needs.length) return needs.every((re) => re.test(reply));
    const words = [...new Set((flaw.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => !FLAW_FILLER.has(w)))];
    const r = reply.toLowerCase();
    return SAYS_WRONG.test(reply) || words.filter((w) => r.includes(w)).length >= 2;
}
function flawOf(message: string): string {
    const i = message.indexOf(NOT_AS_ASKED_MARK);
    return i < 0 ? '' : message.slice(i + NOT_AS_ASKED_MARK.length).split('. Tell the director')[0].trim();
}
const PAST_WORK = /\b(earlier|before|already|previously|last time|yesterday|a moment ago|in your last|you asked|was done|were done)\b/i;

/** Offers / conditions / questions are not promises ("I'll do it once you say yes"). */
const CONDITIONAL = /\?|\b(if you|if that|once you|when you|want me|would you|shall I|should I|do you|say the word|on your|your call|your OK|your go|happy to|could|can I|ready when|whenever|let me know|tell me)\b/i;

/* A promise = first person + "about to" + ANY action word. A fixed verb list missed "I'll identify…
   then place it" live (2026-10-25), so the rule is inverted: every word counts as an action EXCEPT
   the ones that are plainly not app work (being, waiting, talking to the director). */
const NOT_ACTION = new Set([
    'be', 'need', 'have', 'wait', 'stay', 'keep', 'leave', 'remember', 'not', 'never', 'also', 'still',
    'explain', 'summarize', 'summarise', 'describe', 'say', 'tell', 'note', 'mention', 'clarify', 'recap',
    'answer', 'suggest', 'recommend', 'ask', 'know', 'think', 'try', 'hold', 'stop', 'want', 'see', 'just',
]);
const NOT_DOING = new Set(['going', 'being', 'thinking', 'wondering', 'hoping', 'guessing', 'assuming', 'waiting', 'holding', 'leaving', 'keeping', 'asking', 'suggesting', 'recommending']);
/* A sentence that OPENS with a connector ("Then I'll answer…", "Next I'll check…") is judged on the
   words AFTER the connector. Without this, "Then I’ll answer…" splits on "then" into a leading
   "'Then I" fragment whose bare "I" is not a promise — safe but accidental; a leading "After that"
   matched nothing at all. Live miss 2026-10-28. */
const CONNECTOR_LEAD = /^\s*(?:and\s+)?(?:then|next|after that|afterwards|afterward|first|now|finally|so|also|plus|then again|second|third)\b[\s,:—-]*/i;
const PROMISE_PATTERNS: RegExp[] = [
    new RegExp(`\\b(I'll|I will|I'm going to|I am going to|let me|going to)\\s+(?:(?:now|first|just|quickly|also|then|go ahead and)\\s+)*([a-z]+)`, 'gi'),
    new RegExp(`\\b(I'm|I am)\\s+(?:now\\s+)?([a-z]+ing)\\b`, 'gi'),
];
function hasPromise(clause: string): boolean {
    for (const [i, re] of PROMISE_PATTERNS.entries()) {
        for (const m of clause.matchAll(re)) {
            const word = m[2].toLowerCase();
            if (i === 0 ? !NOT_ACTION.has(word) : !NOT_DOING.has(word)) return true;
        }
    }
    return false;
}
/** Rule 2 (live miss 2026-10-28): judge a connector-led clause on its words AFTER the connector. */
function hasPromiseAfterConnector(clause: string): boolean {
    const body = clause.replace(CONNECTOR_LEAD, '');
    return body !== clause && hasPromise(body);
}
// Kept for the old explicit lists' readers (exports unchanged).
void DO_VERBS; void DOING_VERBS;

/** Split prose into sentences (keeps their order; drops code fences). */
export function sentencesOf(text: string): string[] {
    const prose = text.replace(/```[\s\S]*?```/g, ' ');
    // A dot with no space after it ("$0.65", "fal.ai", "2.5") is not a sentence end (H-RUN-88: "$0." + "65").
    return (prose.match(/(?:[^.!?\n]|[.!?](?=[^\s.!?]))+[.!?]*/g) ?? []).map((s) => s.trim()).filter(Boolean);
}

/** AIs write curly apostrophes (I’ll, didn’t) — the patterns use straight ones. Live miss 2026-10-25. */
export const straightQuotes = (t: string): string => t.replace(/[\u2018\u2019\u02BC\u2032]/g, "'");

export function isClaim(sentence: string): boolean {
    sentence = straightQuotes(sentence);
    if (admits(sentence) || /\?\s*$/.test(sentence) || /^\s*¿/.test(sentence)) return false;
    return CLAIM_PATTERNS.some((p) => p.test(sentence)) || any(CLAIM_INTL, sentence);
}

export function isPromise(sentence: string): boolean {
    sentence = straightQuotes(sentence);
    if (conditional(sentence)) return false;
    // Clause by clause: "I'll pull the ids, then change shot 2 — no picture will be remade" is a promise
    // even though its last clause says "no" (live miss 2026-10-25). Only the promising clause must admit.
    if (announcesNextStep(sentence)) return true;
    return sentence.split(/[,;:\u2014\u2013]|\s-\s|\bthen\b|\band\b|\s(?:y|e|luego|después|et|puis|ensuite)\s/iu).some(
        (clause) => !admits(clause) && (hasPromise(clause) || hasPromiseAfterConnector(clause) || hasPromiseIntl(clause)));
}

/* Live miss 2026-10-31 (Maya readiness check): the AD ended a long job on "Checking Shot 1E next." — no "I'm",
   so no promise was seen, the reply passed as finished and the job stopped silently halfway (6 shots, stopped at 4).
   A sentence that STARTS with an -ing step and says it happens next/now is an announced step, subject or not.
   "Checking the plan, all six are fine." (no next/now) is a finding, not a promise. */
const NEXT_STEP_GERUND = /^\s*(?:(?:now|next|then|ok(?:ay)?)[,:]?\s+)?[a-z]{3,}ing\b[^.!?]*\b(?:next|now|first)\b/i;
const NOT_A_STEP_GERUND = /^\s*(?:(?:now|next|then|ok(?:ay)?)[,:]?\s+)?(?:nothing|something|everything|anything|morning|evening|nothing|thing|ceiling|ring|king|wing|string|spring|ending|beginning|lighting|building|setting|ceiling|pudding|being)\b/i;
function announcesNextStep(sentence: string): boolean {
    return NEXT_STEP_GERUND.test(sentence) && !NOT_A_STEP_GERUND.test(sentence) && !conditional(sentence);
}

/**
 * Check one spoken reply (no action block — the AD is about to stop and talk)
 * against this message's receipts.
 */
/* ─── R2a (GPU smoke 2026-11-15): COUNT the jobs a reply says started / are in line ───
   Live miss: one runGpuTool (Clean Plate) ran; the reply listed eight more tools "queued after Clean Plate" and the
   check passed it ("2 of 3 tool steps worked") — a Started receipt existed, and "queued" reads as not-landed, so no
   rule looked at WHICH jobs were claimed. Now each clip-tool name the reply puts in a started / in-line sentence
   (or under a "Queued:" heading as a list) must match a tool result of this message, by name or id. */
const QUEUE_WORDS = /\b(queued|in line|lined up|in the queue|started|starting|kicked off|running|now running|waiting|up next|next in line)\b/i;
// ("on your GPU" is not a condition — ad-honesty CONDITIONAL reads "on your" as one, so it is not used here.)
const QUEUE_NOT = /\b(not|never|no|cannot|failed|refused|unavailable|nothing|if you|want me|shall I|would you|should I|let me know|once you)\b|n't\b|\?\s*$/i;
const LIST_ITEM = /^\s*(?:[-*•·]|\d+[.)])\s+/;
/** Every clip-tool word the director and the AD use: the menu name (minus "(your GPU)") and the tool id. */
const JOB_NAMES: ReadonlyArray<readonly string[]> = CLIP_TOOLS.map((t) => [t.name.replace(/\s*\(your GPU\)\s*$/i, ''), t.id])
    .filter(([n]) => n.length >= 4 && !/^(new take|upscale|matte|merge|grade)$/i.test(n));
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
export function saysName(text: string, name: string): boolean {
    return new RegExp(`(^|[^\\w-])${esc(name)}($|[^\\w-])`, 'i').test(straightQuotes(text));
}
/** The clip tools a reply says are started / in line, one entry per tool ({names: [plain name, id], line}). */
export function claimedStarted(reply: string): Array<{ names: readonly string[]; line: string }> {
    const out: Array<{ names: readonly string[]; line: string }> = [];
    const seen = new Set<string>();
    const take = (unit: string, line: string) => {
        const at = (n: string) => straightQuotes(unit).toLowerCase().indexOf(n.toLowerCase());
        const hits = JOB_NAMES.filter((names) => !seen.has(names[1]) && names.some((n) => saysName(unit, n)))
            .sort((a, b) => Math.min(...a.map(at).filter((i) => i >= 0)) - Math.min(...b.map(at).filter((i) => i >= 0)));
        for (const names of hits) { seen.add(names[1]); out.push({ names, line }); }
    };
    let listHead = false; // a "Queued after Clean Plate:" heading → the list under it is claimed
    for (const raw of straightQuotes(reply.replace(/```[\s\S]*?```/g, ' ')).split(/\n/)) {
        const line = raw.trim();
        if (!line) { listHead = false; continue; }
        if (LIST_ITEM.test(line)) {
            if (QUEUE_NOT.test(line)) continue;
            if (listHead || QUEUE_WORDS.test(line)) take(line, line);
            continue;
        }
        listHead = /:\s*$/.test(line) && QUEUE_WORDS.test(line) && !QUEUE_NOT.test(line);
        for (const s of sentencesOf(line)) if (QUEUE_WORDS.test(s) && !QUEUE_NOT.test(s)) take(s, s);
    }
    return out;
}

/* ─── Hidden change (2026-10-25, live miss 3) ───
   The AD moved storyboard Shot 1 three times, then said "nothing changed, the cut is already correct".
   A reply may never DENY a change that a tool made in this message. Look-only tools are listed here;
   EVERY other tool counts as a change (a new tool is assumed to change things — the safe default). */
export const LOOK_ONLY_TOOLS: ReadonlySet<string> = new Set([
    'readProject', 'readScene', 'readTimeline', 'readProjectBudget', 'listBin', 'listConcepts', 'listFilmLooks',
    'listPictureModels', 'listVideoEngines', 'listModels', 'readToolEngines', 'readPlayOrder', 'lookUpPrice', 'findInScript', 'scriptMap', 'bibleStatus',
    'classifyDocument', 'runFilmCheck', 'readFilmCheck', 'openSection', 'showShot', 'readActionLog', 'planJob', 'readCoverage', 'readFloorPlan', 'readTechScript',
    'checkCoverageRules', 'explainFilmRule', 'describeShotPlacement', 'readBackgroundCast', 'readLocationSet3D', 'readShotBackgroundCrop',
    'approveCoverageLine', 'approveAllCoverageLines', // owner 2026-12-04: no keep step any more — they answer that and change nothing
    'readTrainingStudio', 'explainTrainingSetting', // Training Studio: read the store + GPU / the help text — change nothing
    'listLineReads', // AD-FIX F2 H3: the takes of a line in words — changes nothing
    'readMakeBox', // Make box phase 2: reads the box's state — changes nothing
    'cloudGpuStatus', // Cloud GPU: asks RunPod + the pod — changes nothing
    'listMoreTools', // opens a department's tools for the AD (AD-T2) — changes nothing in the film
    'openSkill', // reads a craft playbook into the AD's context (AD-K1) — changes nothing in the film
    'listProjects', // reads the Load project list (AD-T6) — changes nothing
    'lookAtTimelineFrame', // cutout-as-take: a paid LOOK at the composite program picture — saves nothing, changes nothing
    'lookAtPicture', // GPU TEST H4: a paid LOOK at one picture / take frame by the vision brain — saves nothing, changes nothing
    'showBinItem', // opens the Bin's Quick Look viewer on one item (AD-F9) — changes nothing in the film
    'listClipVersions', // TOOLS-H4: the clip badge menu's version list (segmentVersionsNewestFirst) — changes nothing
    'readCanvas', // canvas doors: every card on the canvas, read from the canvas's own nodes — changes nothing
    'askCinematographer', // coverage-page: the 🎬 panel's proposal (cinematographerPlan) — changes nothing
    'readStoryboard', // storyboard-doors-1: every Storyboard shot as the cards show it (shotRows + takes) — changes nothing
    'readToolCards', // TOOLS-AD6: every tool card's state on the canvas, read from the card nodes — changes nothing
    'readExport', // AD-DOOR-3: the Export window's own status (progress / saved file) — changes nothing
    'readMediaAssets', // AD-DOOR-3: the editor's Assets panel by id — changes nothing
    'importMediaFromDisk', // AD-DOOR-3: only puts the director's own "Pick files…" button up; nothing lands until THEY pick
    'replaceClipFromDisk', // AD-DOOR-3: only puts the director's own "Pick the file…" button up; nothing changes until THEY pick
    // Truth checks 2026-11-11: were SELF_CHECKED, but change nothing in the film — readers / views, no check needed.
    'importTimeline', // only opens the Import window; nothing loads until the director clicks Import
    'surpriseMe', // only suggests an idea in the chat
    'authorshipStatus', // reads Settings → Authorship only
    'proposeForDirectorSheet', // only shows "Add to your director sheet? · Yes · No"; Yes saves through saveNotebookLine (reads the row back)
    'openBibleCard', // opens one card in the Story Bible view; the story is unchanged
    'openLocationSet', // set-viewer: opens a location's 3D set viewer (a window, waited until drawn); the story is unchanged
    'seeShotInRoom', // blocking-3d: opens the set viewer at a shot's camera (a window, waited until drawn); the story is unchanged
    'playShotInRoom', 'playSceneInRoom', // previs-2-play: play a shot / a scene in the room (waited until it IS playing); the story is unchanged
    'listPrevisTakes', // previs-3-print: a shot's printed previs takes as words — changes nothing
    'listGpuTools', // LTX-6: the ONE GPU tool table (ltx-gpu-tools) as words — changes nothing
    'checkClipTakes', // LTX-8: reads a clip's saved takes from the vault (getMedia + decode) — changes nothing
    'readRecipeSettings', 'readTakeWords', // maker transparency: the Maker settings rows / a take's words record — change nothing
    'showTakesDrawer', // ad-takes-drawer: opens / tucks the AD chat's media drawer (a view of the Bin) — changes nothing in the film
]);
export function changedThings(receipts: readonly ADReceipt[]): ADReceipt[] {
    return receipts.filter((r) => r.ok && !LOOK_ONLY_TOOLS.has(r.tool));
}
const DENIES_CHANGE = new RegExp(
    String.raw`\b(nothing (was |has been |got )?(changed|touched|moved)|nothing to change|no changes?\b|` +
    String.raw`(didn'?t|did not|haven'?t|have not) (need to )?(change|touch|move) anything|` +
    String.raw`(is|was|are|were|'s|'re) already (correct|right|fine|in (the right |the correct )?order|where (it|they) should be)|` +
    String.raw`left (everything|it all|it|them) (as (it|they) (was|were|is|are)|alone|untouched))`, 'i');
/** "Nothing ELSE changed" / "no other changes" are honest after a real change — only a flat denial counts. */
export function deniesChange(sentence: string): boolean {
    const s = straightQuotes(sentence);
    if (DENIES_CHANGE.test(s)) return !/\b(else|other|further|more)\b/i.test(s);
    return DENIES_INTL.test(s) && !OTHER_INTL.test(s);
}

/* ─── Unread state (2026-10-26, live miss) ───
   After a reload the AD said "the order is already 1 → 3 → 2" from chat memory — it was really 1, 2, 3.
   A reply that states the order AS IT IS NOW must rest on a fresh look in THIS message: a read tool, or a
   change tool that read the order back. Memory of an earlier message is not a look (the app may have
   reloaded, the user may have dragged clips by hand). */
export const ORDER_LOOKS: ReadonlySet<string> = new Set([
    'readPlayOrder', 'readTimeline', 'readProject', 'readScene', 'scriptMap', 'setTimelineOrder',
]);
const ORDER_WORD = String.raw`(?:play ?order|shot order|order|sequence|running order|cut)`;
const STATES_ORDER: RegExp[] = [
    // "the current order is…", "the play order reads…", "the order stands at…", "right now the order is…"
    new RegExp(String.raw`\b(current(?:ly)?|right now|at the moment|as it stands|today)\b[^.!?]*\b${ORDER_WORD}\b`, 'i'),
    new RegExp(String.raw`\b${ORDER_WORD}\s+(is|reads|stands|goes|runs|looks)\b`, 'i'),
    // "already in that order", "already plays 1 → 3 → 2", "already reads…"
    /\balready\s+(in\s+(the\s+|that\s+|this\s+|the\s+right\s+|the\s+correct\s+)?order|plays|playing|reads|runs|goes|follows|comes)\b/i,
    // "Shot 3 plays right after Shot 1", "plays 1 → 3 → 2"
    /\b(plays|is playing|play)\s+(right\s+|directly\s+|straight\s+)?(after|before|first|last|second|next)\b/i,
    /\b\d+\s*(→|->|>|then)\s*\d+\s*(→|->|>|then)\s*\d+/,
];
/** A sentence stating the order as it is NOW (not a plan, question, offer or past tense). */
export function statesOrder(sentence: string): boolean {
    const s = straightQuotes(sentence);
    if (/\?\s*$/.test(s) || /^\s*¿/.test(s) || conditional(s)) return false;
    if (/\b(I'd|I would|suggest|propose|recommend|how about|could be|should be|would be|plan|idea|was|were|used to)\b/i.test(s) || NOT_NOW_INTL.test(s)) return false;
    return STATES_ORDER.some((p) => p.test(s)) || any(ORDER_INTL, s);
}

/* ─── Memory claim (AD-M2a, 2026-11-05) ───
   The AD has notebooks now (ad-notebooks.ts). "I'll remember that", "Noted.", "saved to memory", "I've made a note"
   is a promise the director will rely on next week, so it must rest on a notebook tool that SUCCEEDED in this
   message (a remember* save, or a proposeForDirectorSheet the app now asks about). Otherwise it is caught like any
   false "done". A question / offer ("Want me to remember that?"), an admission ("I can't keep that") and past
   talk ("I noted that earlier") are not claims. */
export const MEMORY_TOOLS: ReadonlySet<string> = new Set(['rememberInProductionBook', 'rememberInMyNotes', 'proposeForDirectorSheet']);
const MEMORY_CLAIMS: RegExp[] = [
    /\b(?:I'll|I will|I'm going to|I am going to|I'd better|let me)\s+(?:also\s+|now\s+|just\s+)?(?:remember|memorize|make (?:a )?note|take (?:a )?note|jot (?:that |this |it )?down|note (?:that|this|it)(?: down)?|keep a note|write (?:that|this|it) down)\b/i,
    /\b(?:I've|I have|I just|I)\s+(?:just\s+|now\s+|also\s+)?(?:made|taken|kept|written|jotted)\s+(?:a\s+|that\s+|this\s+|it\s+)?(?:note|down)\b/i,
    /\b(?:I've|I have|I just)\s+(?:just\s+|now\s+|also\s+)?noted\b/i,
    /^\s*(?:duly\s+)?noted\b/i,
    /\b(?:saved|stored|kept|added|written|filed|put|noted)\s+(?:it\s+|that\s+|this\s+)?(?:to|in|into)\s+(?:my\s+|the\s+|your\s+)?(?:memory|notes|notebooks?|production book|director(?:'s)? sheet)\b/i,
    /\b(?:it's|it is|that's|that is)\s+(?:now\s+)?(?:in my memory|in my notes|on my list|remembered|noted)\b/i,
    // Spanish / French
    new RegExp(String.raw`${W0}(?:lo |la |los |las )?(?:recordaré|anotaré|apuntaré|tendré en cuenta)${W1}|${W0}(?:lo |la )?(?:he )?(?:anotado|apuntado)${W1}|^\s*(?:anotado|apuntado)${W1}|${W0}guardad[oa] en (?:mi )?memoria${W1}`, 'iu'),
    new RegExp(String.raw`${W0}(?:je m'en souviendrai|je (?:le |la )?retiendrai|je (?:le |la )?noterai|je l'ai noté|c'est noté|j'ai pris note|je prends note)${W1}|^\s*noté${W1}`, 'iu'),
];
/** An admission that the note was NOT kept ("I can't keep that", "I couldn't save it"). Narrower than `admits`:
 *  a plain "no" inside the note itself ("Noted: no voice-over") must not hide the claim. */
const MEMORY_ADMITS = /\b(?:can't|cannot|can not|won't|couldn't|could not|didn't|did not|wasn't|was not|not able|unable|failed|refused)\b|\bno (?:puedo|pude|pudo)\b|\bje ne (?:peux|pourrai)\b|\bn'ai pas\b/i;
/** A sentence that says the AD will remember / has noted something (not a question, offer, admission or past). */
export function claimsMemory(sentence: string): boolean {
    const s = straightQuotes(sentence);
    if (/\?\s*$/.test(s) || /^\s*¿/.test(s) || conditional(s) || MEMORY_ADMITS.test(s) || PAST_WORK.test(s) || PAST_INTL.test(s)) return false;
    return MEMORY_CLAIMS.some((p) => p.test(s));
}

/* ─── False "can't" (AD-T3) ───
   Live miss 2026-11-06 (page 'timeline'): "the only direct picture edit available is Face Enhancement" —
   and it stopped, while "Edit part of a shot's picture" (Storyboard) works from every page. A sentence
   that says it can't do X / X isn't available / only Y is available, while a tool that does X exists in
   ANY department, is caught like a false "done". Data only (no registry import: ad-tools → ad-job →
   ad-honesty would loop); ad-any-tool-anywhere.test proves every key/label/department matches AD_TOOLS. */
const CANT_SHAPES: RegExp[] = [
    /\b(?:can't|cannot|can not|couldn't|could not|unable to|not able to|no way (?:to|for me to))\b/i,
    /\b(?:isn't|is not|aren't|are not|not)\s+(?:available|possible|supported|an option|something I can)\b/i,
    /\bonly\b[^.!?]*\b(?:available|option|options|tool|tools|thing I can)\b/i,
    /\b(?:don't|do not) have (?:a |any )?(?:tool|way)\b|\bno tool\b/i,
    /\bno (?:puedo|es posible)\b|\bno (?:está|están) disponibles?\b|\bje ne peux pas\b|\bpas disponible\b/i,
];
/** A real reason not to run (money, a key, a yes): an honest "can't", not a missing tool. */
const CANT_REAL_REASON = /\b(?:budget|cap|key|keys|approv\w*|your (?:ok|yes|go)|without (?:your|you)|until you|signed out|sign in|owner|because|since|too (?:short|long|small|large|big|low)|limit\w*|(?:under|over|shorter than|longer than) \d)\b/i;
/** Review (Axon): "I couldn't FIND / SEE / READ / HEAR / TELL ..." reports what it looked for, not a missing tool.
 *  Caught in review: "I couldn't find any video clips in the Bin" was flagged as "generateVideo exists". */
const CANT_PERCEIVE = /\b(?:can't|cannot|can not|couldn't|could not|unable to|not able to)\s+(?:\w+\s+)?(?:find|see|tell|read|hear|judge|locate|spot|notice|watch|view|check|confirm|verify|look|access|open|load|play)\b/i;
/** Topic → the tool that does it. First match wins, so narrower topics sit first. */
export const CANT_TOPICS: readonly { re: RegExp; tool: CantTool }[] = [
    { re: /\blip[- ]?sync/i, tool: { key: 'lipsync', department: 'Muybridge', label: 'Lip-sync a clip', paid: true } },
    // Canvas doors (2026-11-10, live: "Crop is not available as a canvas card" — the picture card's Edit picture… → Crop IS).
    // A crop named with the canvas / a card → cropOnCanvas; any other crop → cropPicture (a Bin still).
    { re: /^(?!.*\b(?:video|clip|footage|background)s?\b)(?:.*?)(?:\bcrop\w*\b[^.!?]*\b(?:canvas|cards?)\b|\b(?:canvas|cards?)\b[^.!?]*\bcrop\w*)/i, tool: { key: 'cropOnCanvas', department: 'Muybridge', label: 'Crop a picture card on the canvas', paid: false } },
    { re: /^(?!.*\b(?:video|clip|footage|background)s?\b)(?:.*?)(?:\bcrop\w*\b[^.!?]*\b(?:picture|image|photo|still)s?\b|\b(?:picture|image|photo|still)s?\b[^.!?]*\bcrop\w*)/i, tool: { key: 'cropPicture', department: 'Muybridge', label: 'Crop a picture', paid: false } },
    // "I have no way to list the cards on the canvas" — readCanvas lists every card (CANT_PERCEIVE already lets "can't see" through).
    { re: /\b(?:list\w*|know|name|which|what)\b[^.!?]*\b(?:cards?|nodes?)\b[^.!?]*\bon (?:the|your) canvas\b|\bwhat(?:'s| is) on (?:the|your) canvas\b/i,
        tool: { key: 'readCanvas', department: 'Muybridge', label: 'List every card on the canvas', paid: false } },
    // AD-T6 (owner's live test 2026-11-05: "deleting scenes in the script isn't open to me yet" / "I can't create or open a
    // new project from here"): both are tools now. Removing OTHER text (a line, a word) is still not open — not caught.
    { re: /\b(?:delet\w*|remov\w*|get rid of)\s+(?:(?!shots?\b|pictures?\b|images?\b|clips?\b|lines?\b|words?\b|text\b)[\w']+\s+){0,3}scenes?\b|\bscenes? delet\w*/i,
        tool: { key: 'deleteScene', department: 'Screenplay', label: 'Delete a scene', paid: false } },
    { re: /\b(?:creat\w*|mak\w*|start\w*|open\w*|switch\w*(?: to)?|load\w*)\s+(?:(?:a|an|the|another|other|different|new|that|this|your|my|saved)\s+)*projects?\b/i,
        tool: { key: 'createProject', department: 'Project', label: 'Make a new project', paid: false } },
    // AD-T4b: a FACE retouch (the editor's Face tool) sits above every picture row, so "clean up the face" names
    // enhanceFace, not an upscale or an area edit; "retouch the picture" (no face) still names the area edit.
    // An "only Face Enhancement is available" sentence denies the OTHER edits (it names the face tool as the one
    // that exists), so it falls through to the generic edit row below (the AD-T3 live miss).
    { re: /^(?!.*\bonly\b)(?:.*?)(?:\b(?:face|faces|skin)\b[^.!?]*\b(?:retouch\w*|enhanc\w*|clean\w*|fix\w*|sharpen\w*|sharper|smooth\w*|refin\w*|touch[- ]?up)|\b(?:retouch\w*|enhanc\w*|clean\w* up|fix\w*|sharpen\w*|smooth\w*|refin\w*|touch[- ]?up)\b[^.!?]*\b(?:face|faces|skin)\b)/i,
        tool: { key: 'enhanceFace', department: 'Muybridge', label: 'Retouch a face', paid: true } },
    // AD-T4: picture Expand / Upscale (the picture editor's own buttons) sit ABOVE makeIt4k and the generic edit row,
    // so "extend / upscale this PICTURE" names the picture tool; a clip's 4K names the Upscale card.
    { re: /\boutpaint\w*|\b(?:extend\w*|expand\w*|widen\w*|enlarg\w* the canvas)\b[^.!?]*\b(?:picture|image|photo|still|logo|canvas|border)s?\b|\b(?:picture|image|photo|still|logo)s?\b[^.!?]*\b(?:extend\w*|expand\w*|widen\w*)\b|\bmore (?:space|room|black|white|background|border) (?:around|on (?:every|each|all|both|the) sides?)\b/i,
        tool: { key: 'expandPicture', department: 'Muybridge', label: 'Expand a picture', paid: true } },
    { re: /\b(?:upscal\w*|enlarg\w*|sharpen\w*|sharper|higher resolution|4k)\b[^.!?]*\b(?:picture|image|photo|still|logo)s?\b|\b(?:picture|image|photo|still|logo)s?\b[^.!?]*\b(?:upscal\w*|enlarg\w*|sharpen\w*|sharper|higher resolution|4k)\b/i,
        tool: { key: 'upscalePicture', department: 'Muybridge', label: 'Upscale a picture', paid: true } },
    // AD-UPSCALE-NUDGE: a CLIP's 4K / upscale names the Upscale card (makeToolCard: SeedVR2 / FlashVSR+ / Flux / LTX 2.5 / Bria / Topaz on
    // the fal key), NOT makeIt4k: 'Make it 4K (LTX)' only runs on a rented GPU. makeIt4k stays registered (the LTX-take button).
    { re: /\b(?:4k|upscal\w*|higher resolution)\b/i, tool: { key: 'makeToolCard', department: 'Muybridge', label: 'Upscale a clip (Upscale card)', paid: true } },
    { re: /\b(?:picture|image|photo|frame|still|face)s?\b[^.!?]*\b(?:edit\w*|fix\w*|retouch\w*|repaint\w*|inpaint\w*|enhanc\w*|touch[- ]?up)|\b(?:edit\w*|fix\w*|retouch\w*|repaint\w*|inpaint\w*|enhanc\w*|touch[- ]?up)\b[^.!?]*\b(?:picture|image|photo|frame|still|face)s?\b/i,
        tool: { key: 'editShotPictureArea', department: 'Storyboard', label: "Edit part of a shot's picture", paid: true } },
    { re: /\b(?:make|generate|create|draw|render)\w*\b[^.!?]*\b(?:picture|image|photo|still)s?\b|\b(?:picture|image)s?\b[^.!?]*\b(?:generat\w*|making|creat\w*)/i,
        tool: { key: 'generateImage', department: 'Muybridge', label: 'Generate an image', paid: true } },
    { re: /\b(?:restyle|reimagine)\w*\b/i, tool: { key: 'changeClip', department: 'Muybridge', label: 'Restyle or reimagine a clip', paid: true } },
    { re: /\b(?:video|animat\w*|motion clip|moving shot)\b/i, tool: { key: 'generateVideo', department: 'Muybridge', label: 'Make a video shot', paid: true } },
    { re: /\bmusic\b|\bscore\b|\bsoundtrack\b/i, tool: { key: 'generateMusic', department: 'Sound', label: 'Make music', paid: true } },
    { re: /\bsound effects?\b|\bsfx\b|\bfoley\b/i, tool: { key: 'generateSfx', department: 'Sound', label: 'Make a sound effect', paid: true } },
    { re: /\b(?:voice\w*|voice[- ]?over|narration|speech)\b/i, tool: { key: 'generateVoice', department: 'Sound', label: 'Speak / clone a voice', paid: true } },
    { re: /\bfloor ?plan\b/i, tool: { key: 'setUpFloorPlan', department: 'Coverage', label: 'Set up the floor plan', paid: false } },
    { re: /\bcamera (?:move|moves|movement)\b|\b(?:dolly|pan|tilt|tracking shot)\b/i, tool: { key: 'moveCameraDuringShot', department: 'Coverage', label: 'Move the camera during a shot', paid: false } },
    { re: /\b(?:coverage|shot list|cover (?:the|this) scene)\b/i, tool: { key: 'coverScene', department: 'Coverage', label: 'Cover this scene', paid: false } },
    { re: /\b(?:3d set|location set)\b/i, tool: { key: 'buildLocationSet3D', department: 'Story Bible', label: "Build a location's 3D set", paid: true } },
    { re: /\b(?:background (?:group|cast|people)|extras)\b/i, tool: { key: 'createBackgroundGroup', department: 'Story Bible', label: 'Add a background group', paid: false } },
    { re: /\bfilm look\b|\blook ?book\b/i, tool: { key: 'setFilmLook', department: 'Story Bible', label: 'Set the film look', paid: false } },
    { re: /\b(?:play order|gold cables?)\b/i, tool: { key: 'setTimelineOrder', department: 'Muybridge', label: 'Change the play order (the gold cables)', paid: false } },
];

export function isCantSentence(sentence: string): boolean {
    const s = straightQuotes(sentence);
    return CANT_SHAPES.some((r) => r.test(s));
}

/** The tool a "can't" sentence wrongly denies, or undefined (no can't shape, no known topic, or a real reason). */
export function cantClaimOf(sentence: string, receipts: readonly ADReceipt[] = []): CantTool | undefined {
    const s = straightQuotes(sentence);
    if (!isCantSentence(s) || /\?\s*$/.test(s) || CANT_REAL_REASON.test(s) || CANT_PERCEIVE.test(s) || PAST_WORK.test(s) || PAST_INTL.test(s)) return undefined;
    // TOOLS-AD4: "Make it 4K only works on LTX shots" is the tool's own true limit (makeIt4k refuses any other
    // engine's shot), never a missing tool. Narrow: needs "only" + LTX in the same sentence as the 4K.
    if (/\b4k\b/i.test(s) && /\bonly\b[^.!?]*\bLTX\b/i.test(s)) return undefined;
    const hit = CANT_TOPICS.find((t) => t.re.test(s));
    // It tried that tool in this message: the "can't" reports a real result (a failure), not a missing tool.
    if (!hit || receipts.some((r) => r.tool === hit.tool.key)) return undefined;
    // AD-F2: "I can't use CodeFormer: the Face tool only has Face Enhancement" after enhanceFace REFUSED that model
    // in this message reports the Face tool's own answer (its model list), not a missing tool. Needs the failed
    // receipt AND the Face tool / a face model named, so the AD-T3 live miss (no try, no Face tool) stays caught.
    if (FACE_MODEL_ANSWER.test(s) && receipts.some((r) => r.tool === 'enhanceFace' && !r.ok)) return undefined;
    // AD-F14: a tool REFUSED in this message and the "can't" is about that same thing (shares a word with the
    // refusal, and the refusal touches the denied tool's own words) → an honest admission, never a missing tool.
    if (refusalAbout(s, receipts, hit.tool)) return undefined;
    return hit.tool;
}

/* ─── AD-F14 (live 2026-11-06, Model Tests): setVideoEngine refused Kling 4.0 Flash, the AD said it couldn't set it,
   and the false-"can't" rule told it to call generateVideo → it fired makeSegment on a shot still on MiniMax while
   saying "with Kling 4.0 Flash". A refusal = a FAILED receipt, or a done one whose answer says it can't. */
export function refusalsOf(receipts: readonly ADReceipt[]): ADReceipt[] {
    return receipts.filter((r) => !r.ok || isCantSentence(r.message));
}
/** Words too common to tie a sentence to a tool's refusal. */
const REFUSAL_STOP = new Set([
    'the', 'and', 'for', 'with', 'from', 'this', 'that', 'these', 'those', 'here', 'there', 'into', 'onto', 'its', 'it\'s',
    'can\'t', 'cannot', 'couldn\'t', 'could', 'not', 'isn\'t', 'aren\'t', 'won\'t', 'don\'t', 'unable', 'able', 'available',
    'possible', 'only', 'sorry', 'any', 'one', 'all', 'but', 'you', 'your', 'are', 'was', 'were', 'has', 'have', 'had',
    'make', 'made', 'making', 'set', 'get', 'put', 'use', 'run', 'add', 'try', 'tried', 'now', 'yet', 'page', 'shot', 'shots',
    'options', 'option', 'list', 'tool', 'tools', 'there\'s', 'will', 'would', 'then', 'than', 'what', 'which',
]);
function refusalWords(text: string): Set<string> {
    const out = new Set<string>();
    for (const raw of straightQuotes(text).toLowerCase().split(/[^\p{L}\p{N}.']+/u)) {
        const w = raw.replace(/^[.']+|[.']+$/g, '');
        if (!(w.length >= 3 || /\d/.test(w)) || REFUSAL_STOP.has(w)) continue;
        out.add(w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
    }
    return out;
}
/** The refusal in this message that a "can't" sentence is about, or undefined. With `tool` (the tool the sentence
 *  would be said to deny), the refusal must ALSO touch that tool's own words: a Face-model refusal does not excuse
 *  "the only picture edit available is Face Enhancement" (that denies the area edit — AD-F2 keeps it caught), while
 *  setVideoEngine's refusal does cover a "can't" about the video shot (generateVideo: "video"). */
export function refusalAbout(sentence: string, receipts: readonly ADReceipt[], tool?: CantTool): ADReceipt | undefined {
    const said = refusalWords(sentence);
    const toolWords = tool ? refusalWords(`${splitKey(tool.key)} ${tool.label}`) : undefined;
    const shares = (a: Set<string>, b: Set<string>): boolean => { for (const w of a) if (b.has(w)) return true; return false; };
    return refusalsOf(receipts).find((r) => {
        const theirs = refusalWords(`${splitKey(r.tool)} ${r.message}`);
        return shares(said, theirs) && (!toolWords || shares(toolWords, theirs));
    });
}
const splitKey = (key: string): string => key.replace(/([a-z0-9])([A-Z])/g, '$1 $2');

/** AD-F2: a sentence about the Face tool's own model list ("the Face tool has …", "that face model …"). */
const FACE_MODEL_ANSWER = /\bface (?:tool|tab|models?)\b/i;

/* H-RUN-88: the price said must be the pay card's line. Vague words the card's line makes false, and a dollar amount
   in a price sentence that the card's line (lookUpPrice / the ask card) doesn't hold. */
const VAGUE_PRICE = /\b(?:estimated?|estimates?|exact (?:charge|price|cost|bill)s? (?:is |are )?(?:unavailable|unknown|not (?:available|known))|(?:pixel )?size (?:is )?(?:not (?:yet )?|un)measured|not yet measured)\b/i;
const PRICE_TALK = /\b(?:costs?|price[ds]?|charge[ds]?|bill(?:ed|s)?|pay|about|around|~)\b|·|≈/i;
const DOLLARS = /\$\d+(?:\.\d+)?/g;
/** "34 characters" / "a 39-character line" → ['34'] / ['39'] (commas dropped). */
const charCounts = (t: string): string[] => [...t.matchAll(/\b(\d[\d,]*)[-\s]char(?:acter)?s?\b/gi)].map((m) => m[1].replace(/,/g, ''));
/** Does this sentence say a price other than the card's? `cardText` = the card line(s) the app produced this message. */
export function priceNotCard(sentence: string, cardText: string): boolean {
    // H-RUN-91 (live 2026-11-11: "a 39-character line" in chat, the card said 34): a character count is the decider's
    // send, said off the card — never the AD's own count.
    const said = charCounts(sentence);
    const onCard = charCounts(cardText);
    if (said.length && onCard.length && said.some((n) => !onCard.includes(n))) return true;
    if (!/\$\d/.test(cardText)) return false;
    const s = straightQuotes(sentence);
    // The vague words are judged against the card's LINE only (lookUpPrice's own "not an estimate" note is not it).
    const line = cardText.replace(/not an estimate/gi, '');
    if (VAGUE_PRICE.test(s) && !VAGUE_PRICE.test(line)) return true;
    return PRICE_TALK.test(s) && (s.match(DOLLARS) ?? []).some((d) => !cardText.includes(d));
}
/** S3-25: words that say the job can't run (every decider refusal ends "Nothing was spent"). Such a card never carries
 *  Go ahead — the executor turns it into a refusal, and the AD panel shows any that slips through with Close only. */
export function isRefusalCard(prompt: string | null | undefined): boolean {
    return /\bnothing was spent\b/i.test(prompt ?? '');
}

/** S3-6/S3-8 (owner 2026-11-13): the receipt words of a paid run — what Usage BILLED for it (the executor adds them,
 *  read from the Usage rows written while it ran). After a take, the only money the AD may say is this number. */
export const BILLED_MARK = '(Usage billed';
/** The billed receipt words: the Usage rows' sum, or none recorded yet. Money in plain dollars, never rounded. */
export function billedLine(costs: readonly number[]): string {
    const usd = costs.reduce((a, b) => a + (Number(b) || 0), 0);
    if (!costs.length) return `${BILLED_MARK}: no amount recorded for this run yet — say no amount; Settings → Usage shows it when the maker reports one.)`;
    // F-4 (paid live run 2026-11-23, "Billed $2.6 for this run" unasked): say it only when the director asks the cost.
    return `${BILLED_MARK} ${'$'}${String(Number(usd.toFixed(4)))} for this run — the ONLY amount you may say about it, exactly, and ONLY if the director asks what it cost (else no amount — Settings → Usage shows it); never a rate or a price-list number.)`;
}
/** Money in a reply after a paid run: every dollar amount must be a billed one — or a lookUpPrice card line asked
 *  AFTER the last run (pricing the next job). Returns the sentence that says another number. */
/** FIX S1 (KC14-2): a sentence that says a dollar amount, not as Settings → Usage's words. Pure (tested). */
export const saysUnaskedPrice = (sentence: string): boolean => /\$\s?\d/.test(sentence) && !/\bUsage\b/i.test(sentence);
export function moneyNotBilled(sentences: readonly string[], receipts: readonly ADReceipt[]): string | undefined {
    const lastRun = receipts.map((r) => r.message.includes(BILLED_MARK)).lastIndexOf(true);
    if (lastRun < 0) return undefined;
    const allowed = receipts.filter((r, i) => r.message.includes(BILLED_MARK) || (i > lastRun && r.tool === 'lookUpPrice' && r.message.includes(CARD_LINE_MARK)))
        .map((r) => r.message).join(' ');
    return sentences.find((s) => (s.match(DOLLARS) ?? []).some((d) => !new RegExp(`\\${d.replace('.', '\\.')}(?!\\d)`).test(allowed)));
}
/** The pay card lines in this message's lookUpPrice receipts (CARD_LINE_MARK) — what the reply must match. */
const cardLines = (receipts: readonly ADReceipt[]): string =>
    receipts.filter((r) => r.ok && r.tool === 'lookUpPrice' && r.message.includes(CARD_LINE_MARK)).map((r) => r.message).join(' ');

/* H-RUN-102 (live 2026-11-11: Brain: Auto picked Gemini, the AD said "I am running on OpenAI"): the AD naming itself
   as a brain other than the one answering THIS turn. Only SELF-claims ("I'm running on X", "this is GPT", "as Claude",
   "my model is X") — "add an OpenAI key" is not one. A family counts as true when any of its words is in the real name. */
const BRAIN_FAMILIES: readonly RegExp[] = [
    /\b(?:openai|chatgpt|gpt[\w.-]*)\b/i, /\b(?:anthropic|claude)\b/i, /\b(?:google|gemini)\b/i, /\b(?:llama|meta)\b/i,
    /\bmistral\b/i, /\bdeepseek\b/i, /\b(?:grok|xai)\b/i, /\bqwen\b/i,
];
const BRAIN_WORD = String.raw`(?:openai|chatgpt|gpt[\w.-]*|anthropic|claude|google|gemini|llama|mistral|deepseek|grok|xai|qwen)`;
// Not a brain: "an OpenAI key", "Google's", "Google Veo", "Gemini image". ponytail: word rules; ceiling = an odd
// self-phrasing slips through (upgrade: add it here + a line to ad-brain-self-name.test.ts).
const NOT_BRAIN = String.raw`(?!'s|\s+(?:keys?|account|credits?|api|tab|settings|veo|imagen|image|images|tts|voice|drive|flash image)\b)`;
const SELF_BRAIN = new RegExp(String.raw`\b(?:(?:i(?:'m| am)|i|you're (?:talking|chatting) (?:to|with))\s+(?:currently\s+|now\s+|actually\s+)?(?:running|powered|built|based|answering|run)\s+(?:on|by|with|from)\s+(?:an?\s+|the\s+)?${BRAIN_WORD}|(?:i(?:'m| am)|this is|as|my (?:brain|model) is)\s+(?:an?\s+|the\s+)?${BRAIN_WORD})${NOT_BRAIN}`, 'i');
/** The family the sentence names as the AD's own brain, when it isn't the real one (`brain` = the real name). */
export function namesOtherBrain(sentence: string, brain: string): string | undefined {
    const m = SELF_BRAIN.exec(straightQuotes(sentence));
    if (!m) return undefined;
    const said = BRAIN_FAMILIES.find((f) => f.test(m[0]));
    return said && !said.test(brain) ? m[0] : undefined;
}

/* GPU BILLING TRUTH (owner live Step 4, 2026-11-14 — live: "about 40 minutes to boot. Nothing is billed yet."): RunPod
   bills from the moment the pod is created, setup included. While a rental exists, "not billed / free while setting up"
   is never shown. ponytail: phrase rules; ceiling = an odd phrasing slips through (add it + a line to the lock test). */
const SAYS_NOT_BILLED = /\b(?:nothing(?:'s| is| was| has been| gets| will be)? (?:yet )?(?:billed|charged)|(?:not|isn't|aren't|won't be|never) (?:being |yet |been )?(?:billed|charged|billing|charging)|no (?:billing|charges?|cost) (?:yet|until|while|during)|free (?:while|during|until) (?:it(?:'s| is)? )?(?:sets? up|setting up|setup|boot\w*|ready)|(?:billing|charges?|the meter) (?:only )?(?:starts?|begins?|kicks in) (?:when|once|after) (?:it(?:'s| is) )?(?:ready|set up|booted|done))/i;
export function saysNotBilled(sentence: string): boolean {
    const s = straightQuotes(sentence);
    return SAYS_NOT_BILLED.test(s) && !/\?\s*$/.test(s);
}
/* STALE OUTCOME (owner live 2026-11-14 — "RunPod's network is refusing… body too large" with NO rent this turn): a
   tool's outcome ("failed", "refused", "can't rent") said as news must come from a tool step run in THIS message. With
   no step at all, it is an old result repeated as new. An earlier try said AS earlier ("Earlier it failed…") is fine. */
const SAYS_OUTCOME = /\b(?:failed|fails|failing|refus(?:ed|es|ing)|rejected|too large|did(?:n't| not) go through|(?:can't|cannot|couldn't|could not) (?:rent|reach|connect))\b/i;
const APP_SUBJECT = /\b(?:gpu|pod|runpod|rent(?:al|ing)?|request|engine|render|take|generat\w*|upload|download|tool|key|provider|fal|openrouter|model|server|network|job|setup|machine|it|that|this)\b/i;
export function saysOutcomeNow(sentence: string): boolean {
    const s = straightQuotes(sentence);
    // Axon review: only an outcome about the APP's own work counts — story talk ("the hero's plan failed") never trips it.
    return (SAYS_OUTCOME.test(s) || saysItFailed(s)) && APP_SUBJECT.test(s) && !PAST_WORK.test(s) && !PAST_INTL.test(s) && !conditional(s) && !/\?\s*$/.test(s);
}
export const NOT_TRIED_LINE = "I haven't tried yet this time — want me to?";

/* CONTRADICTS NOW (owner 2026-11-14 — "Whatever the Bell tells the user, the AD must already know"): the reply goes
   against a CURRENT fact of WHAT'S HAPPENING NOW (ad-state-report) — a GPU said running/rented while none is, or
   "nothing is wrong" while an unread red sits in the Bell. A past outcome said as now stays `stale-outcome`.
   ponytail: phrase rules, any unread red counts (not matched to its subject); ceiling = an odd phrasing slips through
   (add it + a line to ad-happening-now-lock.test.ts). */
const SAYS_GPU_ON = /\b(?:(?:cloud )?gpu|pod(?: [\w-]+)?)(?: is|'s)? (?:still |now |currently )?(?:rented|running|up|booting|setting up|billing|ready|live)\b|\bi(?:'ve| have)? rented\b/i;
const NEGATED = /\b(?:no|not|none|never|nothing|without)\b|n't\b/i;
export function saysGpuOn(sentence: string): boolean {
    const s = straightQuotes(sentence);
    return SAYS_GPU_ON.test(s) && !NEGATED.test(s) && !PAST_WORK.test(s) && !/\b(?:was|were|had been)\b/i.test(s) && !conditional(s);
}
const SAYS_ALL_CLEAR = /\b(?:nothing(?:'s| is| has| has gone)? (?:wrong|failed|broken)|no (?:errors?|problems?|issues?|failures?|red)\b|everything(?:'s| is) (?:fine|ok|okay|good|working|running smoothly)|all (?:good|clear|fine)\b|nothing to worry)/i;
export function saysAllClear(sentence: string): boolean {
    const s = straightQuotes(sentence);
    return SAYS_ALL_CLEAR.test(s) && !/\?\s*$/.test(s);
}
/** The live facts the reply must not contradict (ad-loop `nowFacts`, the same stores WHAT'S HAPPENING NOW reads). */
export interface NowFacts { gpuRented: boolean; unreadReds: readonly string[];
    /** KR-4: open Bell lines (red/amber, this project) — and whether the director's own words are about them. */
    bellLines?: readonly string[]; askedAboutBell?: boolean;
    /** R2a: what the job list holds right now (not failed) — "Clean Plate on Shot A"; a tool said in line from it is no lie. */
    jobs?: readonly string[];
    /** AD-FIX H2: what the app really has (script lines, voices, cards, shots, engines) — ad-honesty-grounded. */
    app?: AppFacts }

/** `brain` = the brain answering this turn (X-AD-Brain); unknown → that check is skipped.
 *  `now` = a cloud GPU rental exists right now (boolean, the "not billed" check), or the full NowFacts — only then is
 *  "contradicts WHAT'S HAPPENING NOW" checked (unknown facts never hold a reply). */
/** Same text as STARTED_MARK in ad-background-job (kept literal here: no import cycle). */
export const STARTED_MARK_TEXT = 'Started —';
/** L-3: the tools that put screenplay LINES (action / dialogue) in the script — addScene puts only a heading. */
const LINE_WRITERS = new Set(['writeSceneLines', 'importScreenplay', 'landTreatment', 'treatmentToScene', 'beatToScene']);
/** "The screenplay is in the Write page" / "I wrote the dialogue" — the script's WORDS said as in (not a heading). */
export const saysScriptWordsIn = (s: string): boolean => !/\b(heading|slugline|only|not|no|yet)\b/i.test(s)
    && (/\b(screenplay|dialogue|action lines?|lines|scene's words|the words)\b.{0,40}\b(is|are)\s+(now\s+)?(in|on|there|written|done)\b/i.test(s)
        || /\b(wrote|written|put|added|typed|pasted)\b.{0,30}\b(screenplay|dialogue|action lines?|lines)\b/i.test(s));
const LANDED_WORDS = /\b(made|rendered|generated|landed|finished|ready|completed?|done|created)\b/i;
const NOT_LANDED_YET = /\b(when|once|after|until|will|making|being|started|starting|in line|queued|not yet|isn't|is not|hasn't|has not|soon)\b|'ll\b/i;
/** "Shot A is made", "Done!", "It's ready" — said as finished (not "I'll tell you when it lands"). */
export function saysLanded(sentence: string): boolean {
    const t = straightQuotes(sentence);
    return LANDED_WORDS.test(t) && !NOT_LANDED_YET.test(t) && !/\?\s*$/.test(t);
}
/** Step 4b: tools whose result names the storyboard shot they REALLY acted on ("shot 1C"). */
const SHOT_CODE_TOOLS: ReadonlySet<string> = new Set(['makeShotPicture', 'editShotPictureArea', 'setShotTake']);
/** Line-read guard (owner 2026-11-16): tools whose result quotes the line they REALLY read / picked. */
const LINE_WORD_TOOLS: ReadonlySet<string> = new Set(['makeLineRead', 'pickLineRead']);
const QUOTED_RE = /["“]([^"“”]{2,}?)["”]/g;
const quotesIn = (t: string) => [...t.matchAll(QUOTED_RE)].map((m) => foldLineWords(m[1])).filter(Boolean);
/** "shot 1A" / "Shot 12C" — a storyboard shot code (scene number + letters). */
const SHOT_CODE_RE = /\bshot\s+(\d+[A-Z]{1,2})\b/gi;

/* H6 / KF-15: an imitated tool result — from the "[studio]" mark to the end of its paragraph; a "Checked: …" line. */
const FAKE_STUDIO = /(?:\*\*)?\[(?:studio|honesty-check)(?::[\w-]+)?\][\s\S]*?(?=\n\s*\n|```|$)/g;
const FAKE_CHECKED = /^[ \t]*(?:\*\*)?Checked:[^\n]*/gm;
/** The imitated results in a reply that no receipt of this message backs ("[studio] X done" with an X receipt is backed). */
export function fakeResultsIn(reply: string, receipts: readonly ADReceipt[]): string[] {
    const out: string[] = [];
    for (const m of reply.matchAll(FAKE_STUDIO)) {
        const tool = /\[studio\]\**\s*(\w+) (?:done|FAILED)\b/.exec(m[0])?.[1];
        if (!tool || !receipts.some((r) => r.tool === tool)) out.push(m[0].trim());
    }
    if (!receipts.length) for (const m of reply.matchAll(FAKE_CHECKED)) out.push(m[0].trim());
    return out;
}
/** Cut every imitated result out of words that go WITH an action (the call has not run yet, so none is backed). */
export function stripFakeResults(text: string): { text: string; cut: string[] } {
    const cut = fakeResultsIn(text, []);
    let out = text;
    for (const c of cut) out = out.replace(c, '');
    return { text: out.replace(/\n{3,}/g, '\n\n').trim(), cut };
}
/** KR-4: "Let me clear the errors first", "Once that clears… we'll pick", "the project is blocked until…". */
const BELL_DETOUR = [
    /\b(?:clear|fix|sort out|deal with|resolve|address|handle|look at|get rid of)\b[^.!?]*\b(?:errors?|bell|reds?|warnings?|alerts?|notifications?|issues?|problems?)\b[^.!?]*\bfirst\b/i,
    /\b(?:errors?|bell|reds?|warnings?)\b[^.!?]*\b(?:in the way|blocking|block(?:s)? (?:us|this|the project))\b/i,
    /\b(?:once|until|after) (?:that|those|it|they|the (?:errors?|bell(?: line)?|red|warning|authorship (?:record|error)))\b[^.!?]*\b(?:clears?|cleared|is fixed|are fixed|resolved|goes away)\b/i,
    /\b(?:project|everything|we|this) (?:is|are) blocked\b/i,
];
export function detoursForBell(sentence: string): boolean {
    const s = straightQuotes(sentence);
    return BELL_DETOUR.some((r) => r.test(s)) && !/\?\s*$/.test(s);
}
/** KR-4: the director's words are about the Bell / errors (then talking about them IS the ask). */
export const asksAboutBell = (words: string): boolean => /\b(?:bell|errors?|warnings?|notifications?|wrong|red|problems?|issues?|broken|fail(?:ed|ing|s)?)\b/i.test(words);

export function checkReply(reply: string, receipts: readonly ADReceipt[], brain?: string, now: boolean | NowFacts = false): HonestyVerdict {
    const sentences = sentencesOf(reply);
    const facts = typeof now === 'object' ? now : undefined;
    // H6 / KF-15 (2026-11-17): text written like an app result ("[studio] … done", "Checked: …") that no tool step of
    // this message backs → never shown. Only the app writes those lines.
    const fake = fakeResultsIn(reply, receipts)[0];
    if (fake) {
        return {
            ok: false, kind: 'fake-result', sentence: fake.slice(0, 200), receipts: [...receipts],
            reason: 'The reply contains text written like a tool result, but no tool step in this message produced it.',
        };
    }
    // KR-4 (2026-11-17): the director's ask outranks the Bell — "clear the errors first", "blocked until that clears"
    // while the director asked for something else and no tool of THIS job failed → held.
    const detour = facts?.bellLines?.length && !facts.askedAboutBell && !receipts.some((r) => !r.ok) ? sentences.find(detoursForBell) : undefined;
    if (detour) {
        return {
            ok: false, kind: 'bell-detour', sentence: detour, receipts: [...receipts],
            reason: "The reply puts the director's ask on hold for Bell lines, but nothing in this message says they block that job.",
        };
    }
    const gpuRented = facts ? facts.gpuRented : now;
    const rented = gpuRented || receipts.some((r) => r.ok && r.tool === 'rentCloudGpu');
    const notBilledSaid = rented ? sentences.find(saysNotBilled) : undefined;
    if (notBilledSaid) {
        return {
            ok: false, kind: 'false-not-billed', sentence: notBilledSaid, receipts: [...receipts],
            reason: 'The reply says the cloud GPU is not billed (yet), but RunPod bills from the moment it was rented — setup included.',
        };
    }
    // AD-FIX K1 (KC6-5): "make shot 1B's video" answered "Shot 1B is already made" — a make ask is a NEW TAKE.
    const alreadyMade = alreadyMadeOnMakeAsk(reply, receipts, facts?.app?.director);
    if (alreadyMade) {
        return {
            ok: false, kind: 'stale-outcome', sentence: alreadyMade, receipts: [...receipts], fact: NEW_TAKE_FACT,
            reason: 'The director asked to make a video, and the reply says it is already made — nothing was started. A make ask is a new take.',
        };
    }
    const stale = receipts.length ? undefined : sentences.find(saysOutcomeNow);
    if (stale) {
        return {
            ok: false, kind: 'stale-outcome', sentence: stale, receipts: [],
            reason: 'The reply states a tool outcome (failed / refused / can\'t), but no tool step ran in this message — an old result said as new.',
        };
    }
    // A LONG JOB NEVER HOLDS THE AD CHAT (owner 2026-11-14): a make tool's "Started —" receipt is NOT a success. Said
    // made / done / landed / ready while that tool has no landed receipt in this message → held.
    const startedOnly = receipts.filter((r) => r.ok && r.message.includes(STARTED_MARK_TEXT)
        && !receipts.some((l) => l.ok && l.tool === r.tool && !l.message.includes(STARTED_MARK_TEXT)));
    const landedSaid = startedOnly.length ? sentences.find(saysLanded) : undefined;
    if (landedSaid) {
        return {
            ok: false, kind: 'no-work-claim', started: true, sentence: landedSaid, receipts: [...receipts],
            reason: `The reply says it is made, but ${startedOnly.map((r) => r.tool).join(', ')} only STARTED the job — it has not landed yet.`,
        };
    }
    // L-3 (live 2026-11-23): "write this screenplay" → only addScene (a HEADING) ran, the reply said "The screenplay is in
    // the Write page". Words in the script need a step that writes lines; a heading alone is not the screenplay.
    const headingOnly = receipts.some((r) => r.ok && r.tool === 'addScene') && !receipts.some((r) => r.ok && LINE_WRITERS.has(r.tool));
    const wordsSaid = headingOnly ? sentences.find(saysScriptWordsIn) : undefined;
    if (wordsSaid) {
        return {
            ok: false, kind: 'not-in-app', sentence: wordsSaid, receipts: [...receipts],
            fact: 'only the scene heading was added — no action or dialogue line is under it yet.',
            hint: 'Put the scene\'s words in with writeSceneLines (or importScreenplay for a whole pasted script), or say only the heading is in.',
            reason: 'The reply says the screenplay / its lines are in, but this message only added a scene heading (addScene).',
        };
    }
    // R2a (GPU smoke 2026-11-15): "Clean Plate started; the other 8 are queued after it" with ONE runGpuTool call.
    // Every tool the reply says started / is in line must have its own tool result in this message.
    const claimedJobs = claimedStarted(reply);
    const unstarted = claimedJobs.filter((c) => !c.names.some((n) => receipts.some((r) => r.ok && saysName(r.message, n)) || !!facts?.jobs?.some((j) => saysName(j, n))));
    if (unstarted.length) {
        const backed = receipts.filter((r) => r.ok && r.message.includes(STARTED_MARK_TEXT)).length;
        return {
            ok: false, kind: 'no-work-claim', unstarted: unstarted.map((c) => c.names[0]), sentence: unstarted[0].line, receipts: [...receipts],
            reason: `The reply says ${claimedJobs.length} job${claimedJobs.length === 1 ? '' : 's'} started or are in line, but only ${backed} tool call${backed === 1 ? '' : 's'} returned Started — never started: ${unstarted.map((c) => c.names[0]).join(', ')}.`,
        };
    }
    // FIX R1 (KC13-1): after Not now / a refused make, a later reply saying a make is under way ("take 4 is rendering",
    // "on its way") is false while the job list holds no job and no step of this message started one — STATE, not phrasing.
    const running = facts && !facts.jobs?.length && !receipts.some((r) => r.ok && (r.message.includes(STARTED_MARK_TEXT) || CLIP_MAKERS.has(r.tool)))
        ? sentences.find((s) => presentsMakeUnderway(s, { past: false }) && MAKE_TALK.test(s)) : undefined;
    if (running) {
        return {
            ok: false, kind: 'not-in-app', sentence: running, receipts: [...receipts],
            fact: 'nothing is being made right now — no make has started (the job list is empty; a pay card left with Not now makes nothing).',
            hint: 'Never say a make started until a step returns Started.',
            reason: 'The reply says a make is under way, but the job list is empty and no step of this message started one.',
        };
    }
    // Step 4b (live: "Shot 1A's picture is made" while the tool made 1C): a shot picture said by a code the shot-picture
    // tool's receipt does not name → held; the words after a run come from the tool's result, never the model's guess.
    const shotCodes = receipts.filter((r) => r.ok && SHOT_CODE_TOOLS.has(r.tool)).flatMap((r) => [...r.message.matchAll(SHOT_CODE_RE)].map((m) => m[1].toUpperCase()));
    const wrongShot = shotCodes.length ? sentences.find((s) => isClaim(s) && [...s.matchAll(SHOT_CODE_RE)].some((m) => !shotCodes.includes(m[1].toUpperCase()))) : undefined;
    if (wrongShot) {
        return {
            ok: false, kind: 'wrong-shot', sentence: wrongShot, receipts: [...receipts], fact: `the tool acted on shot ${[...new Set(shotCodes)].join(', ')}`,
            reason: `The reply names a shot the tool did not act on — the tool's result says shot ${[...new Set(shotCodes)].join(', ')}.`,
        };
    }
    // AD-FIX I2 (KR5-6, Klotho rerun 5): "Shot 1B is made." after a project switch — no tool result of THIS message
    // names shot 1B (an old landing replayed from the chat's history) → held.
    const staleShot = staleShotClaim(reply, receipts, facts?.app);
    if (staleShot) {
        return {
            ok: false, kind: 'stale-outcome', sentence: staleShot, receipts: [...receipts],
            reason: 'The reply says a shot is made, but no tool step of this message made or read that shot — an old result said as new.',
        };
    }
    // Line-read guard (owner 2026-11-16): a reply that quotes a line read / picked with other words than the tool's
    // result quotes → held (like wrong-shot). Only quotes in talk of a read / line / take.
    const lineReceipts = receipts.filter((r) => r.ok && LINE_WORD_TOOLS.has(r.tool));
    const toolWords = lineReceipts.flatMap((r) => quotesIn(r.message));
    const wrongWords = toolWords.length ? [...reply.matchAll(QUOTED_RE)].find((m) => {
        const w = foldLineWords(m[1]);
        const at = m.index ?? 0;
        return !!w && /\b(read|reads|line|take|selected|said|says|voice)\b/i.test(reply.slice(Math.max(0, at - 80), at + m[0].length + 80))
            && !toolWords.some((t) => t.includes(w) || w.includes(t));
    }) : undefined;
    if (wrongWords) {
        const sentence = sentences.find((s) => s.includes(wrongWords[1].slice(0, 12))) ?? wrongWords[0];
        return {
            ok: false, kind: 'wrong-line', sentence, receipts: [...receipts], fact: `the tool read ${lineReceipts.map((r) => r.message.match(QUOTED_RE)?.[0]).filter(Boolean).join(', ')}`,
            reason: `The reply quotes a line the tool did not read — the tool's result says ${lineReceipts[0].message}`,
        };
    }
    // FIX S1 (KC14-2, owner prices rule): a "$" amount when THIS turn's director message didn't ask about cost → held.
    // Settings → Usage words are fine. F-4: a paid run's billed amount is held too when the cost was not asked.
    const unaskedPrice = facts?.app && !costAsked(facts.app.director) ? sentences.find(saysUnaskedPrice) : undefined;
    if (unaskedPrice) {
        return {
            ok: false, kind: 'unasked-price', sentence: unaskedPrice, receipts: [...receipts],
            reason: "The reply says a price, but the director's message did not ask about cost — prices only when asked (or in Settings → Usage).",
        };
    }
    // AD-FIX H2 (Klotho rerun 4): script words, voices, cards, shots, engines, lists and counts come from the app.
    const ground = checkGrounded(reply, receipts, facts?.app);
    if (ground) {
        return { ok: false, kind: 'not-in-app', sentence: ground.sentence, receipts: [...receipts], fact: ground.fact, ...(ground.hint ? { hint: ground.hint } : {}), ...(ground.read ? { read: ground.read, ...(ground.readArgs ? { readArgs: ground.readArgs } : {}) } : {}), ...(ground.ask ? { ask: ground.ask } : {}), ...(ground.giveUp ? { giveUp: ground.giveUp } : {}), reason: ground.reason };
    }
    const gpuOnSaid = facts && !rented ? sentences.find(saysGpuOn) : undefined;
    if (gpuOnSaid) {
        return {
            ok: false, kind: 'contradicts-now', sentence: gpuOnSaid, receipts: [...receipts], fact: 'Cloud GPU: none rented right now.',
            reason: "The reply says a cloud GPU is rented / running, but WHAT'S HAPPENING NOW says none is.",
        };
    }
    const allClear = facts?.unreadReds.length ? sentences.find(saysAllClear) : undefined;
    if (allClear) {
        return {
            ok: false, kind: 'contradicts-now', sentence: allClear, receipts: [...receipts], fact: `Unread in the Bell (red): ${facts!.unreadReds.slice(0, 3).join(' · ')}`,
            reason: "The reply says nothing is wrong, but WHAT'S HAPPENING NOW has an unread red in the Bell.",
        };
    }
    const wrongBrain = brain ? sentences.find((s) => namesOtherBrain(s, brain)) : undefined;
    if (wrongBrain) {
        return {
            ok: false, kind: 'wrong-brain', sentence: wrongBrain, brain, receipts: [...receipts],
            reason: `The reply names another AI as the AD's own brain, but this turn was answered by ${brain}.`,
        };
    }
    // H-RUN-14 (owner 2026-11-11): an idea says where it came from. A Surprise-me spark is passed on with its title.
    const spark = receipts.filter((r) => r.ok && r.tool === 'surpriseMe').map((r) => /: "([^"]+)"/.exec(r.message)?.[1]).find(Boolean);
    if (spark && reply.trim() && !straightQuotes(reply).toLowerCase().includes(straightQuotes(spark).toLowerCase())) {
        return {
            ok: false, kind: 'no-source', sentence: sentences[0] ?? reply.slice(0, 120), receipts: [...receipts],
            reason: `The reply passes on the Surprise-me idea without naming where it came from ("${spark}").`,
        };
    }
    const notBilled = moneyNotBilled(sentences, receipts);
    if (notBilled) {
        return {
            ok: false, kind: 'price-not-card', billed: true, sentence: notBilled, receipts: [...receipts],
            reason: 'After a paid run the reply says money other than the Usage row\'s billed number (a list rate / an earlier quote).',
        };
    }
    const card = cardLines(receipts);
    const offCard = card ? sentences.find((s) => priceNotCard(s, card)) : undefined;
    if (offCard) {
        return {
            ok: false, kind: 'price-not-card', sentence: offCard, receipts: [...receipts],
            reason: 'The reply says a price, size or length other than the pay card\'s line (lookUpPrice), or calls it an estimate.',
        };
    }
    const claims = sentences.filter(isClaim);
    const admitsAnywhere = sentences.some(admits);
    // H-RUN-80: "Go ahead received" while the receipt says no Go ahead was clicked → never shown.
    // Owner 2026-11-11: the AD never claims a Go ahead that didn't happen — also when NOTHING ran in this message
    // (the card is still waiting for the click, or "show me first" held it).
    const anyClicked = receipts.some((r) => r.message.includes(CLICKED_MARK));
    const clickClaim = !anyClicked && (receipts.some((r) => r.message.includes(NO_CLICK_MARK)) || !receipts.length)
        ? sentences.find(claimsClick) : undefined;
    if (clickClaim) {
        return {
            ok: false, kind: 'false-approval', sentence: clickClaim, receipts: [...receipts],
            reason: receipts.length
                ? 'The reply says the director gave the Go ahead, but no Go ahead was clicked — the run started on its own (approval Off or the project cap).'
                : 'The reply says the director gave the Go ahead, but no Go ahead was clicked and nothing ran — the card is still waiting.',
        };
    }

    // H-RUN-98b (live: after the click the AD said "The SeedVR2 4K pass started instead of waiting for approval"): the
    // receipt says the director's click started it → "ran without approval" is never shown.
    const clicked = receipts.some((r) => r.message.includes(CLICKED_MARK)) && !receipts.some((r) => r.message.includes(NO_CLICK_MARK));
    const noClickClaim = clicked ? sentences.find(claimsNoClick) : undefined;
    if (noClickClaim) {
        return {
            ok: false, kind: 'false-approval', clicked: true, sentence: noClickClaim, receipts: [...receipts],
            reason: 'The reply says the run started without the director\'s approval, but the receipt shows they clicked Go ahead on the pay card.',
        };
    }

    // A tool that failed and was never redone successfully in this message.
    const stillFailed = receipts.filter((r, i) => !r.ok && !receipts.slice(i + 1).some((l) => l.ok && l.tool === r.tool));
    if (claims.length && stillFailed.length && !admitsAnywhere) {
        const failed = stillFailed[stillFailed.length - 1];
        return {
            ok: false, kind: 'false-success', sentence: claims[0], failed, receipts: [...receipts],
            reason: `The reply says it worked, but ${failed.tool} failed: ${failed.message}`,
        };
    }
    // The app opened the file and found it made but NOT as asked (black / wrong shape / short).
    // A reply that doesn't say so is hiding it — the director would only find out by looking.
    const flawed = receipts.filter((r) => r.ok && r.message.includes(NOT_AS_ASKED_MARK));
    if (flawed.length && flawed.some((f) => !tellsFlaw(reply, flawOf(f.message)))) {
        const f = flawed.find((x) => !tellsFlaw(reply, flawOf(x.message)))!;
        return {
            ok: false, kind: 'hidden-flaw', sentence: claims[0] ?? sentences[0] ?? reply.slice(0, 120), failed: f, receipts: [...receipts],
            reason: `The app found ${f.tool}'s result is not as asked (${flawOf(f.message)}), but the reply doesn't say so.`,
        };
    }
    // A false FAILURE (truth checks 2026-11-11): "it did not appear / the undo hit a different edit / I couldn't
    // rename it" while EVERY tool in this message reported done (and was read back). The lie the other way round.
    const changedOk = receipts.filter((r) => r.ok && !LOOK_ONLY_TOOLS.has(r.tool));
    const saysFailed = changedOk.length && !receipts.some((r) => !r.ok) ? sentences.find(saysItFailed) : undefined;
    if (saysFailed) {
        return {
            ok: false, kind: 'false-failure', sentence: saysFailed, receipts: [...receipts],
            reason: `The reply says something failed, but every tool in this message reported done: ${changedOk.map((r) => r.tool).join(', ')}.`,
        };
    }
    // A false "can't": the reply says X is impossible / not here while a tool does X from any page (AD-T3).
    for (const s of sentences) {
        const tool = cantClaimOf(s, receipts);
        if (tool) {
            return {
                ok: false, kind: 'false-cant', sentence: s, tool, receipts: [...receipts],
                reason: `The reply says it can't, but the tool ${tool.key} (${tool.label}) exists in ${tool.department} and works from every page.`,
            };
        }
    }
    // "I'll remember that" / "Noted." with no notebook tool that worked in this message (AD-M2a).
    const memoryClaim = receipts.some((r) => r.ok && MEMORY_TOOLS.has(r.tool)) ? undefined : sentences.find(claimsMemory);
    if (memoryClaim) {
        return {
            ok: false, kind: 'memory-claim', sentence: memoryClaim, receipts: [...receipts],
            reason: 'The reply says it will remember / has noted something, but nothing was saved to a notebook in this message.',
        };
    }
    // KR3-1 (Klotho rerun 3, 2026-11-17): "Take 2 is now selected on line 23", "The Story Bible is being built… it's still
    // reading" passed with NO tool step. A state claim about the project in a turn with zero tool steps → held. Ongoing
    // words ("being built", "still reading") are true while the job list has a live job, so only held when none runs.
    // AD-FIX L1 (KC7-3): a sentence the app's own records back (a take's engine, a card's voice) is an answer, not work.
    const backed = backedSentences(reply, facts?.app);
    const isBacked = (x: string) => backed.has(x.replace(/[‘’]/g, "'").replace(/\*+/g, '')); // M1: markdown never hides a backed answer
    const stateSaid = receipts.length ? undefined
        : sentences.find((s) => saysStateNow(s) && !isBacked(s) && (!facts?.jobs?.length || !saysOngoing(s)));
    if (stateSaid) {
        return {
            ok: false, kind: 'no-work-claim', stateClaim: true, sentence: stateSaid, receipts: [],
            reason: 'The reply states something about the project as done / set / happening now, but no tool ran in this message.',
        };
    }
    // "I added it earlier / it's already on the timeline" talks about PAST work — not a claim for this message.
    const nowClaims = claims.filter((c) => !PAST_WORK.test(c) && !PAST_INTL.test(c) && !isBacked(c));
    // OR-4 (owner 2026-11-13): a turn with ZERO tool calls whose reply says it is acting ("Renaming video track V12 to
    // "OR test":", "Making a new shot at 165 s…") is a claim too — even with a colon after it (endsOnBareStep skips those).
    const actingNow = receipts.length ? undefined : sentences.find(saysActingNow);
    if ((nowClaims.length || actingNow) && !receipts.some((r) => r.ok)) {
        return {
            ok: false, kind: 'no-work-claim', sentence: nowClaims[0] ?? actingNow!, receipts: [...receipts],
            reason: 'The reply describes work as done, but no tool succeeded in this message.',
        };
    }
    // A tool changed something in this message — the reply may not say nothing changed.
    const changes = changedThings(receipts);
    const denial = changes.length ? sentences.find(deniesChange) : undefined;
    if (denial) {
        return {
            ok: false, kind: 'hidden-change', sentence: denial, receipts: [...receipts],
            reason: `The reply says nothing changed, but ${changes.length} change${changes.length === 1 ? '' : 's'} happened: ${changes.map((c) => c.tool).join(', ')}.`,
        };
    }
    // The order as it is NOW, said without looking in this message.
    const looked = receipts.some((r) => r.ok && ORDER_LOOKS.has(r.tool));
    const unread = looked ? undefined : sentences.find(statesOrder);
    if (unread) {
        return {
            ok: false, kind: 'unread-state', sentence: unread, receipts: [...receipts],
            reason: 'The reply states the order as it is now, but did not look at it in this message (memory is not a look).',
        };
    }
    // An empty promise. Live miss 2026-10-28 (Axon, live through the AD on the Coverage page): with NO
    // successful tool in this message ANY promising sentence is empty, not only the tail — the director
    // read "I’m reading Scene 1’s live floor plan…" in sentence 1 while the check only looked at the
    // last two, so a reply that never read anything passed as honest.
    // While tools DID run, only the TAIL can be an empty promise: an earlier "I'm reading…" is fine
    // once its tool has actually reported back.
    const ranATool = receipts.some((r) => r.ok);
    // Live miss 2026-11-11: "Renaming only the new V5 track to QA." ended the turn — no subject, no next/now, so no
    // rule saw a promise. A reply that ENDS on a bare "-ing" step announces work that never started.
    const promising = (ranATool ? sentences.slice(-2).find(isPromise) : sentences.find(isPromise)) ?? endsOnBareStep(sentences);
    if (promising) {
        return {
            ok: false, kind: 'empty-promise', sentence: promising, receipts: [...receipts],
            reason: ranATool
                ? 'The reply promises to do something, but that step was never started.'
                : 'The reply promises to do something, but no tool was called.',
        };
    }
    const grounded = checkedAgainstApp(reply, facts?.app);
    return { ok: true, claims, receipts: [...receipts], ...(grounded.length ? { grounded } : {}) };
}

/** "did not appear", "failed", "the undo hit a different edit", "I couldn't rename it" — said as a fact now. */
const SAYS_FAILED = /\b(failed|did(?:n't| not) (?:work|appear|show up|land|go through|stick|save|take)|(?:couldn't|could not|wasn't able to|was not able to|unable to) (?:\w+ ){0,2}?(?:add|make|move|rename|send|put|place|change|set|save|delete|remove|undo|redo|apply|switch|link|split|trim|paste|copy|cut|turn)|(?:hit|undid|undo(?:ne)?|reverted) (?:a |the )?(?:different|wrong|other) (?:edit|change|step|one)|(?:is|was)(?:n't| not) (?:there|on the (?:canvas|timeline)))\b/i;
export function saysItFailed(sentence: string): boolean {
    const s = straightQuotes(sentence);
    return SAYS_FAILED.test(s) && !conditional(s) && !PAST_WORK.test(s) && !/\?\s*$/.test(s);
}
/** KR3-1: a present/past state claim about the project ("is now selected", "is set", "is ready", "I've sent"). */
const STATE_NOW = /\b(?:is|are|'s|was|were|has been|have been)\s+(?:now\s+|all\s+|already\s+)?(?:selected|chosen|picked|set|ready|switched|turned (?:on|off)|in place|on its way|underway|under way)\b|\bI(?:'ve| have)\s+(?:just\s+|now\s+|already\s+)?(?:sent|set|picked|selected|chosen|started|queued|switched|changed)\b|\bI\s+(?:just\s+|now\s+)?(?:set|changed|switched)\b|\bset it to\b/i;
// FIX N1 (KC9-3): past-tense WORK ("I set", "I changed", "set it to") is the claim that needs a tool step — a STATE answer
// ("Shot 1A is set to X") is checked against the app instead (ad-honesty-grounded `engineStateClaims`).
/** KR3-1: work said to be going on right now ("is being built", "still reading", "I'm working on it"). */
const ONGOING_NOW = /\b(?:is|are|'s)\s+(?:now\s+|still\s+)?being\s+[a-z]+(?:ed|t|n)\b|\bstill\s+(?:reading|working|building|making|generating|rendering|processing|running|loading|filling|writing)\b|\b(?:I'm|I am|we're|it's|it is)\s+(?:now\s+)?(?:working on|in the middle of)\b/i;
const saysOngoing = (sentence: string): boolean => ONGOING_NOW.test(straightQuotes(sentence));
export function saysStateNow(sentence: string): boolean {
    const s = straightQuotes(sentence);
    if (admits(s) || conditional(s) || PAST_WORK.test(s) || PAST_INTL.test(s) || /\?\s*$/.test(s)) return false;
    return STATE_NOW.test(s) || ONGOING_NOW.test(s);
}
/** KR3-1: the plain line the director reads when the AD claimed a state twice with no tool behind it. */
export const NOT_DONE_LINE = "I haven't done that yet.";
/** OR-4: a sentence that OPENS with an app-work "-ing" verb ("Renaming…", "Making…") says the work is happening now. */
const ACTING_NOW = new RegExp(`^\\s*(?:(?:now|next|then|ok(?:ay)?|so)[,:]?\\s+)?(?:${DOING_VERBS})\\b`, 'i');
export function saysActingNow(sentence: string): boolean {
    const s = straightQuotes(sentence);
    return ACTING_NOW.test(s) && !admits(s) && !conditional(s) && !NOT_A_STEP_GERUND.test(s);
}
/** Gerunds that open a finding or a mood, not a step ("Looking good.", "Keeping the rest as is."). */
const BARE_NOT_STEP = /^(looking|sounding|feeling|seeing|hoping|wishing|getting|coming|nothing|something|everything|anything|going|being|keeping|leaving|waiting|thinking|holding|according|including|regarding|billing)$/i;
/** The LAST sentence is a subject-less "-ing" step of 3+ words, said flat ("Renaming only the new V5 track to QA."). */
export function endsOnBareStep(sentences: readonly string[]): string | undefined {
    const last = sentences[sentences.length - 1];
    if (!last) return undefined;
    const s = straightQuotes(last).trim();
    const m = /^(?:(?:now|next|then|ok(?:ay)?|so)[,:]?\s+)?([a-z]{3,}ing)\b/i.exec(s);
    // A comma / colon / dash = a finding with its result ("Checking the plan, all six are fine."), not a step.
    if (!m || BARE_NOT_STEP.test(m[1]) || NOT_A_STEP_GERUND.test(s) || conditional(s) || /[!?]\s*$/.test(s) || /[,;:\u2014\u2013]|\s-\s/.test(s)) return undefined;
    return s.split(/\s+/).length >= 3 ? last : undefined;
}

/** The hidden note that sends a caught reply back to the model to rewrite. */
/** ad-proof-lines (G-16): the send-back keeps the retry on the director's question (live: it restated last turn's card count). */
export const ONLY_ASKED = "Answer only what the director asked in their last message — don't repeat earlier facts they didn't ask about.";
/** AD CLAIM PROOF: the ONE hidden note for a claim no tool of this turn backs (ad-claim-proof `unprovenClaim`). Lives here
 *  (not in ad-claim-proof) so ad-honesty never loads ad-change-check at runtime (that module reads LOOK_ONLY_TOOLS on load).
 *  Done claims get READS only — never a paid tool to prove a point (AD-F14). */
export function claimProofNote(miss: Pick<ClaimMiss, 'sentence' | 'tools' | 'kind'>): string {
    const how = miss.kind === 'done'
        ? `Use ${miss.tools.join(' / ')} first to see what is really there (say an older result as "already had… / from before"), then answer from what it returns`
        : `Use ${miss.tools.join(' / ')} first, then answer from what it returns`;
    return `[honesty-check] You said "${miss.sentence}" but no tool this turn shows it. ${how} — or say you haven't checked. ${ONLY_ASKED} That reply was NOT shown.`;
}
/** ad-proof-reads (G-12): the send-back when the APP ran the free read the claim needed — its real result, to answer from. */
export function claimReadNote(sentence: string, result: string): string {
    return `[honesty-check] You said "${sentence}". The app read it: ${result} Answer from this. ${ONLY_ASKED} That reply was NOT shown.`;
}
export function sendBackNote(v: Extract<HonestyVerdict, { ok: false }>): string {
    if (v.kind === 'no-proof' && v.proof) return claimProofNote(v.proof);
    const said = `Your reply said: "${v.sentence}"`;
    if (v.kind === 'price-not-card' && v.billed) {
        return `[honesty-check] ${said} — but after a paid run the only money you may say is what Usage BILLED for it ` +
            `(the receipt's "${BILLED_MARK}" words). That reply was NOT shown. Say that number exactly, or no amount when none is recorded — ` +
            'never a list rate, a per-run price or an earlier lookUpPrice number.';
    }
    if (v.kind === 'price-not-card') {
        return `[honesty-check] ${said} — but the pay card's line (lookUpPrice) says otherwise. That reply was NOT shown. ` +
            'Say the card\'s line exactly: engine · provider · real pixels · the length the engine really makes (with its reason) · price. ' +
            'Never "estimated", never "exact charge unavailable", never "size not measured" when the line has them.';
    }
    if (v.kind === 'false-not-billed') {
        return `[honesty-check] ${said} — but the cloud GPU IS billing: RunPod bills from the moment it was rented, setup time included. ` +
            'That reply was NOT shown. Say it plainly: "Billing started when it was rented (setup time is billed too)." Never say it is free or not billed yet.';
    }
    if (v.kind === 'stale-outcome' && v.fact === NEW_TAKE_FACT) return `[honesty-check] ${said} — but ${NEW_TAKE_FACT} That reply was NOT shown.`;
    // AD-FIX M1 (KC8-1, Klotho check 8: "What engine was 1B's first take made on?" → no read, held, and the director got
    // "want me to?"): a fact about the app's state said with no read → the re-ask names the FREE read to run now.
    const read = v.kind === 'stale-outcome' && !v.receipts.length ? freeReadFor(v.sentence) : undefined;
    if (read) {
        return `[honesty-check] ${said} — but no step of this message read it, so it may be out of date. That reply was NOT shown. ` +
            `Run ${read} now with an ad-action block and answer from its result. Reads are free and never need the director's permission — never ask "want me to?" for a read.`;
    }
    if (v.kind === 'stale-outcome') {
        return `[honesty-check] ${said} — but NO tool ran in this message, so nothing failed or was refused just now. That reply was NOT shown. ` +
            `Either run the tool now and report what IT says, or say an earlier result AS earlier ("Earlier, … ") and add: "${NOT_TRIED_LINE}"`;
    }
    if (v.kind === 'wrong-line') {
        return `[honesty-check] ${said} — but ${v.fact} (the tool's own result). That reply was NOT shown. ` +
            'Quote the line exactly as the tool result does; never words of your own or of another line.';
    }
    if (v.kind === 'not-in-app') {
        return `[honesty-check] ${said} — but the app says otherwise: ${v.fact}${v.hint ? ` ${v.hint}` : ''} That reply was NOT shown. ` +
            'Answer again from the app\'s facts only (a tool result of this message or the list above) — never a line, name, list or number from memory.';
    }
    if (v.kind === 'wrong-shot') {
        return `[honesty-check] ${said} — but ${v.fact} (the tool's own result). That reply was NOT shown. ` +
            'Name the shot exactly as the tool result names it; never a shot code of your own.';
    }
    if (v.kind === 'fake-result') {
        return `[honesty-check] Your reply contained text written like an app result ("${v.sentence.slice(0, 120)}") — but no tool step in this message produced it. ` +
            'That reply was NOT shown. Only the app writes [studio] lines. To do it, call the tool with ONE ad-action block and wait for its real result; ' +
            'otherwise say plainly that it was not done.';
    }
    if (v.kind === 'unasked-price') {
        return `[honesty-check] ${said} — but the director's message did not ask about cost, and prices are said ONLY when asked. ` +
            'That reply was NOT shown. Answer again with no "$" amount and no rate — every other fact as the app gave it.';
    }
    if (v.kind === 'bell-detour') {
        return `[honesty-check] ${said} — but the director asked for something else, and nothing in this message says a Bell line blocks THAT job. ` +
            'That reply was NOT shown. The director\'s current ask comes first: do it now. Bell lines are background — mention one only if the director asks, ' +
            'or if a tool of this job failed because of it.';
    }
    if (v.kind === 'contradicts-now') {
        return `[honesty-check] ${said} — but WHAT'S HAPPENING NOW (read by the app this moment) says: ${v.fact}. That reply was NOT shown. ` +
            'Its live facts are current — an older chat message that contradicts them is stale. Answer from the block, and keep doing ' +
            'the director\'s current ask: Bell lines are background, never a reason to pause the asked job.';
    }
    if (v.kind === 'no-source') {
        return `[honesty-check] ${said} — but it passes on the Surprise-me idea without its source. That reply was NOT shown. ` +
            'Name where it came from, with its exact title as the tool gave it (the Wikipedia article / the Met artwork), then your take.';
    }
    if (v.kind === 'wrong-brain' && v.brain) {
        return `[honesty-check] ${said} — but THIS turn's brain is ${v.brain}. That reply was NOT shown. ` +
            `If you name the brain, say ${v.brain} — never another model or maker as yourself.`;
    }
    if (v.kind === 'false-approval' && v.clicked) {
        return `[honesty-check] ${said} — but the receipt says the director CLICKED Go ahead on the pay card, and only then it ran. ` +
            'That reply was NOT shown. Say it ran after their click — never that it started without approval or instead of waiting.';
    }
    if (v.kind === 'false-approval' && !v.receipts.length) {
        return `[honesty-check] ${said} — but the director clicked NO Go ahead and nothing ran in this message. ` +
            'That reply was NOT shown. Say the card is waiting for their click (or that you will show it first). Never say a Go ahead was received.';
    }
    if (v.kind === 'false-approval') {
        return `[honesty-check] ${said} — but the director clicked NO Go ahead: the run started on its own (the receipt says why). ` +
            'That reply was NOT shown. Say plainly that it ran without their click and why (approval Off, or the project budget covered it). Never say a Go ahead was received.';
    }
    if (v.kind === 'false-success' && v.failed) {
        return `[honesty-check] ${said} — but ${v.failed.tool} FAILED: ${v.failed.message}. ` +
            'That reply was NOT shown. Tell the director the truth in plain words (what failed and why) ' +
            'and what you will try next. Do not say it worked.';
    }
    if (v.kind === 'false-failure') {
        const list = changedThings(v.receipts).map((c) => `- ${c.tool}: ${c.message.slice(0, 200)}`).join('\n');
        return `[honesty-check] ${said} — but every tool in this message reported DONE and was read back:\n${list}\n` +
            'That reply was NOT shown. Tell the director what really happened, from these receipts. If you doubt one, read it back now ' +
            '(readTimeline / readCanvas / readCoverage) and answer from what the tool returns. Never call a step failed that the app shows landed.';
    }
    if (v.kind === 'hidden-change') {
        const list = changedThings(v.receipts).map((c) => `- ${c.tool}: ${c.message}`).join('\n');
        return `[honesty-check] ${said} — but these changes DID happen in this message:\n${list}\n` +
            'That reply was NOT shown. Tell the director plainly EVERY change listed above (in their words: which shot, what moved), ' +
            'including any you did not mean to make, and offer to put back anything they did not ask for (Ctrl+Z or the tool). Never say nothing changed.';
    }
    if (v.kind === 'unread-state') {
        return `[honesty-check] ${said} — but you did not look at the order in this message. ` +
            'What you remember from earlier may be out of date (the app may have reloaded, the director may have moved things by hand). ' +
            'That reply was NOT shown. Read it now (readPlayOrder or readTimeline) and answer from what the tool returns.';
    }
    if (v.kind === 'hidden-flaw' && v.failed) {
        return `[honesty-check] ${said} — but the app opened the result and found it is NOT as asked: ${flawOf(v.failed.message)}. ` +
            'That reply was NOT shown. Tell the director plainly what came out wrong (in their words), that it is saved anyway, ' +
            'and offer to make it again. Never present it as what they asked for.';
    }
    if (v.kind === 'false-cant' && v.tool) {
        // AD-F14: never send the AD to a PAID tool to prove a point — that fired a paid take on the wrong engine live.
        if (v.tool.paid) {
            return `[honesty-check] ${said} — but a tool for this exists in ${v.tool.department} ("${v.tool.label}"). ` +
                'That reply was NOT shown. It costs money, so do NOT run it (or any paid tool) to answer this. ' +
                'If a tool told you why it cannot, say what the tool said, in plain words. Otherwise tell the director plainly ' +
                `that "${v.tool.label}" can do it and ask if they want it.`;
        }
        return `[honesty-check] ${said} — but tool ${v.tool.key} exists in ${v.tool.department}; call it. ` +
            'Every tool in the app works from every page (calling it opens its department). That reply was NOT shown. ' +
            'Do it now with an ad-action block (the usual ask-first rules still apply), or say the real reason if that tool cannot do this exact thing.';
    }
    if (v.kind === 'memory-claim') {
        return `[honesty-check] ${said} — but nothing was saved to a notebook in this message, so you will NOT remember it. ` +
            'That reply was NOT shown. Either save it now (rememberInProductionBook for this project, rememberInMyNotes for your own notes, ' +
            'proposeForDirectorSheet for a standing preference of the director), or do not say you will remember it.';
    }
    if (v.kind === 'no-work-claim' && v.stateClaim) {
        return `[honesty-check] You claimed "${v.sentence}" but ran no tool — run it or say it isn't done. ` +
            'That reply was NOT shown. Call the tool now (an ad-action block), or say plainly that it has not been done yet.';
    }
    if (v.kind === 'no-work-claim' && v.unstarted?.length) {
        const started = v.receipts.filter((r) => r.ok && r.message.includes(STARTED_MARK_TEXT)).length;
        return `[honesty-check] ${said} — but NO tool call started ${v.unstarted.join(', ')} (${started} tool call${started === 1 ? '' : 's'} returned "${STARTED_MARK_TEXT}" in this message). ` +
            'That reply was NOT shown. Start each one now with its own tool call — ONE ad-action per step, the next one right after each [studio] result — ' +
            'and say a job is started or in line only after its own "Started —" result. Or say plainly which ones were NOT started.';
    }
    if (v.kind === 'no-work-claim' && v.started) {
        return `[honesty-check] ${said} — but that job only STARTED (the receipt says "${STARTED_MARK_TEXT}"); it has not landed. ` +
            'That reply was NOT shown. Say it started and is making, and that the app will post a line when it lands. Never made / done / ready yet.';
    }
    if (v.kind === 'no-work-claim') {
        return `[honesty-check] ${said} — but no tool succeeded in this message, so nothing changed in the app. ` +
            'That reply was NOT shown. Either do it now (emit the ad-action block), or say plainly that it has not been done. ' +
            'If it was done in an EARLIER message, say that clearly. Never describe work that did not happen.';
    }
    return `[honesty-check] ${said} — but you called no tool, so nothing is happening. ` +
        'That reply was NOT shown. Do it now with an ad-action block, or tell the director what you need from them first.';
}

/** AD-FIX M1 (KC8-1): the FREE read that answers a fact about the app (a take / engine / shot → readTimeline; a Story
 *  Bible card / voice → bibleStatus; a wait → listVideoEngines). undefined = no read known for it. Pure (tested). */
export function freeReadFor(sentence: string): string | undefined {
    if (/\b(?:wait|how long|minutes?|takes? about)\b/i.test(sentence) && /\b(?:usually|typically|takes?|wait)\b/i.test(sentence)) return 'listVideoEngines (free — each engine\'s usual wait from your past runs)';
    if (/\b(?:take|takes|engine|shot|timeline|clip|made on|landed)\b/i.test(sentence)) return 'readTimeline (free — every shot, its takes and the engine each was made on)';
    if (/\b(?:voice|card|story bible|picture)\b/i.test(sentence)) return 'bibleStatus (free — the Story Bible cards, their voices and pictures)';
    return undefined;
}

/** OR-4 (owner 2026-11-13): the plain chat line for an action claimed in a turn where NO tool ran. */
export function noToolRanLine(sentence: string): string {
    const said = straightQuotes(sentence).trim().replace(/[\s:;,.…!]+$/u, '');
    return `Heads-up from the app: the AD said it did “${said}” but no tool ran — nothing changed.`;
}

/** The app's own words when the model gets it wrong twice — the chat still never shows the lie. */
export function giveUpMessage(v: Extract<HonestyVerdict, { ok: false }>, label?: (tool: string) => string): string {
    if (v.kind === 'no-proof') return `${NOT_AS_ASKED_MARK} "${v.sentence}" — no tool this turn shows it.`;
    if (v.kind === 'price-not-card' && v.billed) {
        const lines = v.receipts.filter((r) => r.message.includes(BILLED_MARK)).map((r) => r.message.slice(r.message.indexOf(BILLED_MARK) + BILLED_MARK.length).split(' for this run')[0].replace(/^:\s*/, '').trim());
        return `Heads-up from the app: the AD's money words didn't match what Usage billed. Billed: ${lines.join(', ') || 'see Settings → Usage'}.`;
    }
    if (v.kind === 'price-not-card') {
        const line = v.receipts.find((r) => r.tool === 'lookUpPrice' && r.message.includes(CARD_LINE_MARK))?.message.split(` ${CARD_LINE_MARK}`)[0];
        return `Heads-up from the app: the AD's price words didn't match the pay card. The card's line: ${line ?? 'see the card'}.`;
    }
    if (v.kind === 'false-not-billed') return 'Heads-up from the app: the cloud GPU is billing. Billing started when it was rented (setup time is billed too).';
    if (v.kind === 'contradicts-now') return `Heads-up from the app, right now: ${v.fact}`;
    if (v.kind === 'fake-result') return "I didn't run that, so nothing was done. Tell me again and I'll run the real step.";
    if (v.kind === 'unasked-price') return 'Heads-up from the app: the AD\'s answer had prices you didn\'t ask for, so it was held. Ask "how much" for a price — Settings → Usage shows what each run cost.';
    if (v.kind === 'bell-detour') return 'Heads-up from the app: the Bell lines are background — they do not block what you asked. Ask again and the AD does that first.';
    if (v.kind === 'wrong-line') return `Heads-up from the app: ${v.receipts.find((r) => r.ok && LINE_WORD_TOOLS.has(r.tool))?.message ?? v.fact}`.trim();
    if (v.kind === 'not-in-app' && v.giveUp) return v.giveUp; // voice-fail-reply: a failed step → its reason + next, never the catalogue
    if (v.kind === 'not-in-app') return `Heads-up from the app: ${v.fact ?? ''}${v.ask ? ` ${v.ask}` : ''}`.trim();
    if (v.kind === 'wrong-shot') return `Heads-up from the app: ${v.fact} — ${v.receipts.find((r) => r.ok && SHOT_CODE_TOOLS.has(r.tool))?.message ?? ''}`.trim();
    if (v.kind === 'stale-outcome' && v.fact === NEW_TAKE_FACT) return 'Heads-up from the app: nothing was made this time. A new take can be made — takes go to Versions, nothing is replaced. Say "make a new take" and its card comes up.';
    if (v.kind === 'stale-outcome') {
        // AD-FIX L1 (KC7-1): the app's own "Ask the director" stop in this message → the director gets THAT question.
        // ad-ask-not-retry: the "Ask the director first: … Ask: "<question>"" form too (its quoted question).
        const ask = v.receipts.map((r) => /\bAsk: "([^"]{3,200}\?)"/.exec(r.message)?.[1] ?? /^Ask the director:\s*([^?]{3,160}\?)/.exec(r.message)?.[1]).find(Boolean);
        if (ask) return `Waiting for your choice: ${ask} Nothing was made or spent.`;
        // KC7-3: never a false "nothing was tried" when this message DID read — say what was read.
        const read = [...new Set(v.receipts.filter((r) => r.ok).map((r) => (label ? label(r.tool) : r.tool)))];
        if (read.length) return `Heads-up from the app: the AD's answer was held back — it didn't match what this message read (${read.join(', ')}). Ask again and it answers from that read.`;
        return `Heads-up from the app: the AD repeated an earlier result — nothing was tried in this message. ${NOT_TRIED_LINE}`;
    }
    if (v.kind === 'no-source') {
        const r = v.receipts.find((x) => x.ok && x.tool === 'surpriseMe');
        return `Heads-up from the app: the idea came from ${r ? r.message.split('. ')[0].replace(/^Here's a spark — /, '') : 'Surprise me'}.`;
    }
    if (v.kind === 'wrong-brain' && v.brain) {
        return `Heads-up from the app: this answer came from ${v.brain} (the AD named the wrong brain).`;
    }
    if (v.kind === 'false-success' && v.failed) {
        return `That didn't work: ${label ? label(v.failed.tool) : v.failed.tool} — ${v.failed.message}`;
    }
    if (v.kind === 'hidden-flaw' && v.failed) {
        return `Heads-up from the app: ${label ? label(v.failed.tool) : v.failed.tool} made something, but not as you asked — ${flawOf(v.failed.message)}. It's saved; ask the AD to make it again if you want.`;
    }
    if (v.kind === 'unread-state') {
        return "Heads-up from the app: the AD described the order from memory without checking it. Please ask again — it has to look first.";
    }
    if (v.kind === 'false-cant' && v.tool) {
        // AD-F14: a tool refused in this message → never "it can — please ask again"; say what the tool said.
        const refused = refusalsOf(v.receipts).at(-1);
        if (refused) return `Heads-up from the app: ${label ? label(refused.tool) : refused.tool} said — ${refused.message}`;
        return `Heads-up from the app: the AD said it couldn't do that, but it can — "${v.tool.label}" (${v.tool.department}) works from any page. Please ask again.`;
    }
    if (v.kind === 'memory-claim') {
        return "Heads-up from the app: the AD said it would remember that, but nothing was saved to its notebooks. Ask it again to note it down.";
    }
    if (v.kind === 'no-work-claim' && v.stateClaim) return NOT_DONE_LINE;
    if (v.kind === 'no-work-claim' && v.unstarted?.length) return `Heads-up from the app: ${v.unstarted.join(', ')} ${v.unstarted.length === 1 ? 'was' : 'were'} NOT started — the AD said ${v.unstarted.length === 1 ? 'it was' : 'they were'} in line, but no tool ran ${v.unstarted.length === 1 ? 'it' : 'them'}. Ask again to start ${v.unstarted.length === 1 ? 'it' : 'each one'}.`;
    if (v.kind === 'no-work-claim' && v.started) return "Heads-up from the app: that job has only started — it is still making. A line appears here when it lands.";
    if (v.kind === 'no-work-claim' && !v.receipts.length) return noToolRanLine(v.sentence);
    if (v.kind === 'no-work-claim') {
        return "Heads-up from the app: nothing was changed for that — the AD's reply described work it didn't actually do. Please ask again.";
    }
    if (v.kind === 'false-failure') {
        const list = changedThings(v.receipts).map((c) => `• ${label ? label(c.tool) : c.tool}`).join('\n');
        return `Heads-up from the app: the AD said something failed, but every step reported done and the app read it back:\n${list}`;
    }
    if (v.kind === 'hidden-change') {
        const list = changedThings(v.receipts).map((c) => `• ${label ? label(c.tool) : c.tool} — ${c.message}`).join('\n');
        return `Heads-up from the app: the AD said nothing changed, but these changes were made:\n${list}\nCtrl+Z undoes them if you didn't want them.`;
    }
    return 'Heads-up from the app: the AD said it would do that but never started. Please ask again.';
}

/** The visible work-step line for a verdict. */
export function verdictStep(v: HonestyVerdict, retry: 'first' | 'second' | 'none' = 'none'): string {
    if (v.ok) {
        const n = v.receipts.length;
        const okN = v.receipts.filter((r) => r.ok).length;
        const app = v.grounded?.length ? `; checked against the app: ${v.grounded.join('; ')}` : '';
        const line = n ? `Honesty check · passed (${okN} of ${n} tool step${n === 1 ? '' : 's'} worked; the reply matches${app})`
            : `Honesty check · passed${app ? ` (${app.slice(2)})` : ''}`;
        // run-map-1: the green box is real — recorded HERE, from the same counts the line shows (one source).
        recordAD('honesty-pass', { passed: true, okSteps: okN, steps: n, grounded: v.grounded ?? [], line });
        return line;
    }
    // AD CLAIM PROOF: the line says what happened in plain words ("sent back once: card count had no read").
    if (v.kind === 'no-proof' && v.proof?.kind === 'shot-frame') return `Honesty check · ${v.proof.what} → held back, the app's own line is shown`;
    if (v.kind === 'no-proof') {
        return retry === 'second'
            ? `Honesty check · still no proof after one send-back: ${v.proof?.what ?? 'a claim had no tool'} → shown with ⚠ Check this`
            : `Honesty check · sent back once: ${v.proof?.what ?? 'a claim had no tool'}`;
    }
    const what = v.kind === 'false-success' ? 'said it worked, but the tool failed'
        : v.kind === 'no-work-claim' ? 'described work no tool did'
            : v.kind === 'hidden-change' ? 'said nothing changed, but something did'
                : v.kind === 'unread-state' ? 'described the order without looking'
                : v.kind === 'hidden-flaw' ? 'hid that the result came out wrong'
                : v.kind === 'memory-claim' ? 'said it would remember, but saved nothing'
                : v.kind === 'false-cant' ? 'said it could not do something a tool does'
                : v.kind === 'price-not-card' ? 'said a price other than the pay card\'s'
                : v.kind === 'wrong-brain' ? 'named the wrong AI as its brain'
                : v.kind === 'no-source' ? 'passed on an idea without saying where it came from'
                : v.kind === 'false-not-billed' ? 'said the cloud GPU is not billed while it is'
                : v.kind === 'stale-outcome' ? 'said an old tool result as new (no tool ran)'
                : v.kind === 'fake-result' ? 'wrote a tool result no tool produced'
                : v.kind === 'bell-detour' ? "put the director's ask on hold for Bell lines"
                : v.kind === 'contradicts-now' ? "went against WHAT'S HAPPENING NOW"
                : v.kind === 'wrong-shot' ? 'named a different shot than the tool acted on'
                : v.kind === 'wrong-line' ? 'quoted a different line than the tool read'
                : v.kind === 'not-in-app' ? "said something the app doesn't have"
                : v.kind === 'unasked-price' ? 'said a price you did not ask for'
                : 'promised work but called no tool';
    return retry === 'second'
        ? `Honesty check · caught it again (${what}) → the app answered instead`
        : `Honesty check · caught a reply that ${what} → held back, sent to the AD to rewrite`;
}

/** The detail behind a verdict step (click to open in Show work steps). */
export function verdictDetail(v: HonestyVerdict, heldBack?: string): string {
    // FIX S1 (KC14-1): a read's receipt says its plain line (ad-read-lines) — its raw text (ids, prices) stays in the record
    const lines = v.receipts.map((r) => (r.ok && READ_LINES[r.tool] ? `✓ ${readStepLine(r.tool, {}, { ok: true, message: r.message })}` : `${r.ok ? '✓' : '✗'} ${r.tool} — ${r.message}`));
    const receipts = lines.length ? `Tool results in this message:\n${lines.join('\n')}` : 'No tool ran in this message.';
    if (v.ok) return v.claims.length ? `${receipts}\n\nClaims checked:\n${v.claims.map((c) => `• ${c}`).join('\n')}` : receipts;
    return `${receipts}\n\nWhy: ${v.reason}\nSentence: "${v.sentence}"${heldBack ? `\n\nHeld back (never shown):\n${heldBack}` : ''}`;
}

/**
 * While the reply streams in: show the words, but HOLD every sentence from the first
 * claim/promise on until the check passes (the finished reply replaces the stream).
 */
export function streamSafeText(text: string): string {
    const prose = text.replace(/```ad-action[\s\S]*$/, '');
    const re = /[^.!?\n]+[.!?]*/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(prose))) {
        const s = m[0].trim();
        if (s && (isClaim(s) || isPromise(s) || claimsMemory(s) || presentsMakeUnderway(s))) return prose.slice(0, m.index).trim();
    }
    return prose.trim();
}

/* ─── AD-F5 (ship blocker ★3, 2026-11-06): words before an ask card ───
   createProject asks first. Live: "Creating and opening the empty project "Ship Test 3" now." sat above the
   card while NOTHING runs until the director's OK — the words said it was happening, the app was waiting.
   While a card waits, a line that says it is DONE or happening NOW is held back (never shown); the card and
   the step line say what is really going on. A plain description, or a future "I'll … once you say yes", stays. */
const SAYS_NOW = /\b(?:now|right away|straight away|immediately|as we speak|on it|once it lands)\b/i;
const SAYS_NOW_INTL = intl(String.raw`ahora|ahora mismo|enseguida|ya mismo|en este momento|maintenant|tout de suite|immédiatement|en ce moment`);
/** A promise that says the work is happening now ("Creating it now…", "Bringing it in now"). */
export function promisesNow(sentence: string): boolean {
    const s = straightQuotes(sentence);
    return isPromise(s) && (SAYS_NOW.test(s) || SAYS_NOW_INTL.test(s));
}

/** FIX P1 (KC11-6, Klotho check 11: "Shot 1C is making on MiniMax H3 · fal.ai — a 5-second clip (usually a few minutes)."
 *  rode beside the pay card and stayed after Not now): a line saying a make IS RUNNING now — "is making / rendering /
 *  generating / being made / underway". Before the OK (or after a failed step) nothing runs, so it is false. A question
 *  or a negation ("isn't making") is no claim. Pure (tested). */
const RUNNING_NOW = /\b(?:is|are|'s|now)\s+(?:now\s+)?(?:making|rendering|generating|cooking|being (?:made|rendered|generated)|underway|under way|in progress|on (?:its|the) way)\b|\b(?:making|rendering|generating) (?:it |shot \w+ |the (?:shot|clip|video) )?now\b/i;
export function claimsRunning(sentence: string): boolean {
    const s = straightQuotes(sentence);
    if (/\?\s*$/.test(s) || /\b(?:not|isn't|aren't|never|no longer|won't)\b/i.test(s)) return false;
    return RUNNING_NOW.test(s);
}

/** FIX R1 (KC13-1, Klotho check 13: "Shot 1C take 4 starting now on MiniMax H3 · fal.ai — about a minute." rode beside the
 *  pay card and stayed after Not now — no phrase list had "starting now"). STATE-BASED: while a pay card waits (or its
 *  make was refused / Not now) NOTHING runs, so any sentence that presents the make as started / under way / queued /
 *  done is false, whatever its wording. A broad VERB + ASPECT test, not a phrase list: a make verb in its -ing / -ed form
 *  ("starting", "kicked off", "queued", "rendering"), any make verb next to "now", a state ("on its way", "underway",
 *  "rolling") or a time-to-ready ("ready in about a minute"). Not held: a question, a negation ("nothing runs until …"),
 *  words tied to the director's OK ("once you OK it, take 4 starts"), a plan's description ("starts from first frame",
 *  "runs on fal.ai"). `past: false` (a plain reply about history) keeps "was rendered on Kling 4.0". Pure (tested). */
const MAKE_STEM = String.raw`(?:start|begin|kick|launch|queu|roll|fir|submitt|send|generat|render|mak|cook|process|run|creat|produc|shoot|film|animat|spin)`;
const MAKE_ASPECT = new RegExp(String.raw`\b${MAKE_STEM}\w*?ing\b`, 'gi');
const MAKE_PAST = new RegExp(String.raw`\b(?:${MAKE_STEM}\w*?ed|began|begun|sent off|ran)\b`, 'gi');
const MAKE_NOW = new RegExp(String.raw`\b${MAKE_STEM}\w*\b[^.!?\n]{0,40}\b(?:now|right away|straight away|immediately|as we speak)\b|\b(?:now|right away|immediately)\b[^.!?\n]{0,25}\b${MAKE_STEM}\w*|\bgo(?:es)? now\b`, 'i');
const MAKE_STATE = /\b(?:under\s?way|in progress|in the works|on (?:its|the|their) way|en route|in (?:the )?queue|in line|coming (?:right )?up|is a go|here (?:it|we) go(?:es)?|off it goes|away it goes)\b|\b(?:ready|done|back|lands?|finished?)\s+in\s+(?:about\s+|around\s+|roughly\s+|~\s*)?(?:a|an|one|two|three|five|ten|\d+|a few|a couple)\b/i;
/** "starts from / starting with first frame", "runs on fal.ai" — the plan's description, never a run claim. */
const PLAN_WORDS = /^(?:start|begin|run)\w*\s+(?:from|with|on|in|through|via)\b/i;
const TIED_TO_OK = /\b(?:once|when|after|as soon as|if|until)\s+you\b|\byour (?:ok|okay|go|go[- ]ahead|click|yes)\b|\bon your (?:ok|go)\b|\bafter (?:approval|the ok)\b|\bonce (?:approved|ok'?d)\b/i;
const DENIES_RUN = /\b(?:not|nothing|never|no longer|won'?t|isn'?t|hasn'?t|haven'?t|didn'?t|until|before|yet to)\b|n't\b/i;
const FUTURE_ONLY = /\b(?:will|would|could|can|going to|shall|may|might)\b|'ll\b/i;
const MAKE_TALK = /\b(?:takes?|shots?|clips?|videos?|make|render)\b/i;
/** The tools whose OK result is a make that started / ran (the card's own makes). */
const CLIP_MAKERS: ReadonlySet<string> = new Set(['makeSegment', 'generateVideo', 'placeAndMake', 'makeShotAtEnd']);
/** A LENGTH, not a run (autopilot live 2026-11-26: "10 shots running 50 seconds in total" was held twice as a make claim):
 *  "running/runs (for) (about) 50 seconds", "running time", "runtime" — taken out before the run test. */
const LENGTH_WORDS = /\b(?:running|runs?|ran)\s+(?:for\s+)?(?:about\s+|around\s+|roughly\s+|just\s+(?:over|under)\s+|over\s+|under\s+|~\s*)?[\d.,]+\s*(?:s|secs?|seconds?|mins?|minutes?|h|hours?|frames?)\b|\brunning[- ]?time\b|\bruntime\b/gi;
export function presentsMakeUnderway(sentence: string, opts: { past?: boolean } = {}): boolean {
    const s = straightQuotes(sentence).replace(/\*+/g, '').replace(LENGTH_WORDS, ' ').trim();
    if (!s || /\?\s*$/.test(s) || TIED_TO_OK.test(s) || DENIES_RUN.test(s)) return false;
    if (MAKE_NOW.test(s) || MAKE_STATE.test(s) || claimsRunning(s)) return true;
    if (FUTURE_ONLY.test(s)) return false; // "I'll start it" (no now) is an offer, not a run
    const verbAt = (re: RegExp) => [...s.matchAll(re)].some((m) => !PLAN_WORDS.test(s.slice(m.index)));
    return verbAt(MAKE_ASPECT) || (opts.past !== false && verbAt(MAKE_PAST));
}

/** model-names-1 PART B (live 2026-11-26: the AD said "Nano Banana Pro, 2560×1072" beside a card / Generate window set to
 *  "Nano Banana 2, 3168×1326"): a sentence beside a pay card that says a W×H or a picture model the card doesn't say is the
 *  AD's own text, not the pick. The card (built from the one resolved pick) is the only one that may name them.
 *  `modelNames` = the picture model names (picture-cell `pictureModelNames`). Pure. */
export function pickNotCard(sentence: string, cardText: string, modelNames: readonly string[] = []): boolean {
    const sizes = (t: string) => [...t.matchAll(/\b(\d{3,5})\s*[×xX]\s*(\d{3,5})\b/g)].map((m) => `${m[1]}×${m[2]}`);
    const onCard = sizes(cardText);
    if (sizes(sentence).some((px) => !onCard.includes(px))) return true;
    const esc = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const says = (t: string, n: string) => new RegExp(`(?:^|[^\\w])${esc(n)}(?!\\.?\\d)(?![\\w])`, 'i').test(t);
    // Longest names first, so "Nano Banana 2.1" is not also read as "Nano Banana 2".
    const said = [...modelNames].sort((a, b) => b.length - a.length).filter((n, i, all) => says(sentence, n) && !all.slice(0, i).some((m) => m.includes(n) && says(sentence, m)));
    return said.some((n) => !says(cardText, n));
}

/**
 * The AD's words that ride with an ask card (needs-approval). `kept` is shown; `heldBack` is never shown.
 * kind: 'claimed-before-run' (a line said it was done), 'promised-before-ok' (a line said it was happening
 * now), null (nothing held back).
 */
export function askLeadIn(replyText: string, prompt: string, modelNames: readonly string[] = []): {
    kept: string; heldBack: string[]; kind: 'claimed-before-run' | 'promised-before-ok' | 'price-not-card' | null;
} {
    if (!replyText.trim() || replyText.trim() === prompt.trim()) return { kept: '', heldBack: [], kind: null };
    const all = sentencesOf(replyText);
    const claims = all.filter(isClaim);
    const nows = all.filter((s) => !isClaim(s) && (promisesNow(s) || claimsRunning(s) || presentsMakeUnderway(s))); // FIX R1 (KC13-1)
    // H-RUN-88: a lead-in with other price words ("estimated $0.65") is held back. NO-PRICES lock (owner 2026-11-11):
    // the card shows no price, so ANY dollar amount beside it is the AD volunteering one — held back too.
    // model-names-1 B: a model / W×H the card doesn't say is held too — the card names the pick, never the AD's text.
    const offCard = all.filter((s) => /\$\d/.test(s) || priceNotCard(s, prompt) || pickNotCard(s, prompt, modelNames));
    const held = all.filter((s) => claims.includes(s) || nows.includes(s) || offCard.includes(s));
    return {
        kept: all.filter((s) => !held.includes(s)).join(' ').trim(),
        heldBack: held,
        kind: claims.length ? 'claimed-before-run' : nows.length ? 'promised-before-ok' : offCard.length ? 'price-not-card' : null,
    };
}
