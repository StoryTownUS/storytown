/* ═══════════════════════════════════════════════════════════════
   AD CLAIM PROOF (owner GO 2026-11-24) — a fact the AD states needs a tool of THIS turn behind it.
   ───────────────────────────────────────────────────────────────
   Klotho run 1 (handoffs/klotho-run1-holes.md): G-8 "Shot 1A has 2 tool cards" (real 4) with no read; G-10 "Pay card
   ready: Kling 4.0 Flash …" while no card was up (the make step was waiting for a choice); F-1 "upscaled" with no run.
   All three read "Honesty check · passed".

   ONE table: claim kind → the proof it needs in this director turn. Plain code, no AI call. ad-loop runs it right after
   `checkReply` passes (the SAME send-back: one hidden note, one retry; a second miss shows the reply with ⚠ Check this).
   Questions, offers, plans and the director's own words are never claims.
   ═══════════════════════════════════════════════════════════════ */

import { sentencesOf, straightQuotes, isPromise, NOT_AS_ASKED_MARK, STARTED_MARK_TEXT, NOT_DONE_LINE, type ADReceipt } from './ad-honesty';
import { MEDIA_CHECKED, READ_ONLY } from './ad-change-check';
import { frameClaims, frameProof, mayNameAShot, type ShotFrameFact } from './ad-shot-frames';

export type ClaimProofKind = 'count' | 'pay-card' | 'done' | 'saved' | 'offer-read' | 'shot-frame';

/** What the turn knows besides its receipts. `cardOpen` = a pay card is really up now (the AD store's `pending`). */
export interface ProofContext {
    cardOpen: boolean; director?: string;
    /** ad-proof-lines (G-16): reads of earlier director messages nothing changed since (ad-honesty `earlierReadsUnchanged`). */
    earlier?: readonly ADReceipt[];
    /** Shot plan Step 8: AppFacts.shotFrames + the film's people. Absent = not known = never checked. */
    frames?: Readonly<Record<string, ShotFrameFact>>;
    people?: readonly string[];
    /** Shots the app itself read this turn (its read landed). */
    readShots?: ReadonlySet<string>;
}

/** A claim with no proof: the sentence, what it claimed (plain words for the honesty line) and the tools that prove it. */
export interface ClaimMiss {
    kind: ClaimProofKind; sentence: string; what: string; tools: string[];
    /** 'shot-frame': the shot, the app's own line for it, and `unread` = nothing this turn says it (the app reads first). */
    shot?: string; line?: string; unread?: boolean;
}

/** e) WHO IS IN A SHOT: the sentence must agree with the shot (frames) AND rest on a read or a tool result of this turn. */
function shotFrameMiss(reply: string, receipts: readonly ADReceipt[], ctx: ProofContext): ClaimMiss | undefined {
    if (!ctx.frames || !mayNameAShot(reply)) return undefined;
    for (const c of frameClaims(reply, ctx.frames, ctx.people ?? [], ctx.director)) {
        if (reply.includes(c.line) && c.line.includes(c.sentence)) continue;   // the app's own line
        const proven = frameProof(c, receipts), unread = !proven && !ctx.readShots?.has(c.shot);
        // a picture / previs match: no read can say it, so only a tool result of this turn lets it pass
        if (c.names.includes('previs') ? proven && receipts.some((r) => r.ok && r.tool !== 'readCoverage' && frameProof(c, [r])) : c.ok && !unread) continue;
        return { kind: 'shot-frame', sentence: c.sentence, what: `said who or what is in ${c.shot}, and ${c.ok ? 'nothing this turn shows it' : 'the shot holds something else'}`, tools: ['readCoverage'], shot: c.shot, line: c.line, ...(unread ? { unread } : {}) };
    }
    return undefined;
}

const NUM = String.raw`\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve`;
/** a) COUNT / LIST — the project nouns and the reads that count as proof (each must be a READ_ONLY tool; the lock checks). */
export const COUNT_READS: ReadonlyArray<{ noun: string; re: string; reads: readonly string[] }> = [
    { noun: 'card', re: 'cards?', reads: ['readToolCards', 'readCanvas', 'bibleStatus', 'readProject', 'openBibleCard'] },
    { noun: 'clip', re: 'clips?', reads: ['readTimeline', 'readPlayOrder', 'readMediaAssets', 'listClipVersions', 'readProject'] },
    { noun: 'shot', re: 'shots?', reads: ['readStoryboard', 'readTimeline', 'readProject', 'readScene', 'scriptMap', 'readCoverage', 'readTechScript', 'readPlayOrder'] },
    { noun: 'scene', re: 'scenes?', reads: ['readProject', 'readScene', 'scriptMap', 'findInScript'] },
    { noun: 'take', re: 'takes?|versions?', reads: ['readStoryboard', 'readTimeline', 'listClipVersions', 'checkClipTakes', 'listLineReads', 'readTakeWords'] },
    { noun: 'timeline', re: 'timelines?|tracks?', reads: ['readTimeline', 'readProject'] },
    { noun: 'Bin item', re: 'bin items?|items? in the bin|files? in the bin', reads: ['listBin', 'readMediaAssets'] },
    { noun: 'Story Bible entry', re: 'characters?|locations?|props?|places?', reads: ['bibleStatus', 'readProject', 'readBackgroundCast'] },
    { noun: 'picture', re: 'pictures?|images?|stills?', reads: ['readStoryboard', 'bibleStatus', 'readProject', 'readToolCards', 'readCanvas', 'listBin', 'readTimeline'] },
];
// Filler between the number and the noun ("2 tool cards", "three Upscale cards") — never a small word, so
// "5 seconds on the timeline" is no timeline count.
const FILLER = String.raw`(?:(?!(?:on|in|at|of|the|a|an|for|to|with|from|and|or|per|is|are|was|were|has|have|each|that|this)\b)[A-Za-z][\w-]*\s+){0,3}?`;
const countRe = (re: string) => new RegExp(String.raw`(?<![\w.:×/$-])(${NUM})\s+${FILLER}(?:${re})\b`, 'i');
const AFTER_THE = /\b(?:the|which|any|each|every|no|this|that)\s+$/i; // "the one card", "which one shot" — not a count

/** b) "pay card ready / shown / here / waiting for your Go ahead". */
const PAY_CARD = /\bpay card\b(?:\s+(?:is|'s))?\s+(?:now\s+)?(?:ready|shown|up|here|open|waiting)\b|\b(?:here(?:'s| is)|i(?:'ve| have)\s+(?:put up|opened|shown))\s+the pay card\b|\bwaiting (?:for|on) your go[- ]ahead\b/i;
/** c) DONE claims of paid / media work. "was made on Kling 4.0" (a take's record, KC7-3) is NOT one. */
const DONE = /\bi(?:'ve| have)?\s+(?:just\s+|now\s+|already\s+)?(?:upscaled|made|rendered|generated|finished|created)\b|\b(?:is|are|has been|have been|was|were)\s+(?:now\s+|just\s+)?(?:upscaled|rendered|generated)\b|\bupscaled to\b|\b(?:is|are|'s)\s+(?:now on the timeline|on the timeline now)\b/i;
/** Words that only paid media work can make true. */
const MEDIA_WORDS = /\b(?:upscaled|rendered|generated)\b/i;
/** "I made a mistake / an error" — an admission, never a done claim. */
const SLIP = /\bmade (?:a |an |the )?(?:mistake|error|typo|slip|wrong)\b/i;
/** c) the honest reuse wording — allowed when a READ of this turn shows it. */
const REUSE = /\b(?:already (?:had|has|have|was|were|is|are)|from before|earlier|previously|an? (?:older|earlier) (?:one|result|take|run))\b/i;
/** Media / paid work tools — a done claim needs one of these (landed, not only Started) this turn. */
const DONE_TOOLS = (): ReadonlySet<string> => new Set([...MEDIA_CHECKED, 'finishFilm', 'runPictureToolCard']);
/** d) "saved to the cloud / the project is saved". */
const SAVED = /\bsaved (?:it |the project |everything |your project )?to the cloud\b|\b(?:project|everything|film)\s+(?:is|was|has been)\s+(?:now\s+)?saved\b|\bi(?:'ve| have)?\s+saved the project\b/i;
const SAVE_TOOLS = ['saveProjectToCloud'];

/** G-27 (brain compare, Inkling 2 Mini: "If you want the exact clip count, I'll read the timeline — one quick look."):
 *  the AD OFFERS a free look instead of taking it. About a thing the director asked → the app takes that look itself. */
const OFFERS_LOOK = /\b(?:i'll|i will|i can|let me|want me to|shall i|should i|happy to)\s+(?:go\s+|quickly\s+)?(?:read|check|look(?:\s+at)?|count|open|pull up)\b/i;
/** G-33 (Gemini 3.6 Flash: "Can I make a video shot from words only, with no picture? Where?" → "You can do it in two
 *  places inside Muybridge:" held as a Story Bible count): a how-to / where-is question about the app's own features. */
const HOW_TO = /\b(?:how (?:do|can|could|would|should) (?:i|we)|can i|could i|is there a way|where (?:is|are|do|can|would|should)\b)|\bwhere\s*\?/i;
const ASKS_COUNT = /\bhow many\b|\bcount\b|\bnumber of\b/i;
/** A sentence about the app's own places (where a feature lives) — not a count of the project's things. */
const APP_PLACE = /\b(?:muybridge|settings|the app|story ?town|menus?|bottom bar|tool ?bar|tabs?|panels?|buttons?|pages?|sidebar|header)\b/i;

/** Never a claim: a question, an offer, a plan, a hedge, a negation of the claim. */
const NOT_A_CLAIM = /\?|\b(?:want me|shall i|should i|would you|do you|if you|could|can i|let me|i'll|i will|going to|about to|plan to|once you|when you|haven'?t (?:checked|read|looked)|not (?:checked|read|looked)|without (?:checking|reading)|no pay card|isn'?t|not yet)\b/i;

const ok = (rs: readonly ADReceipt[], tools: Iterable<string>) => { const t = new Set(tools); return rs.some((r) => r.ok && t.has(r.tool)); };
const text = (r: ADReceipt) => r.full ?? r.message;

/** The first claim of the reply that no tool of this turn backs (or none). Pure (tested). */
export function unprovenClaim(reply: string, receipts: readonly ADReceipt[], ctx: ProofContext): ClaimMiss | undefined {
    const frame = shotFrameMiss(reply, receipts, ctx);
    if (frame) return frame;
    const director = straightQuotes(ctx.director ?? '').toLowerCase();
    // The director's own words, quoted back, are never the AD's claim.
    const unquoted = straightQuotes(reply).replace(/["“][^"“”\n]*["”]/g, '"…"');
    // ad-proof-lines (G-16): the nouns THIS director line asks about — their sentences are judged first, and only a fact
    // the director did NOT ask may rest on an earlier read of this conversation that nothing changed since.
    const asked = COUNT_READS.filter((c) => new RegExp(String.raw`\b(?:${c.re})\b`, 'i').test(director));
    const answers = (x: string) => asked.some((c) => countRe(c.re).test(x));
    const all = sentencesOf(unquoted);
    const howTo = HOW_TO.test(director) && !ASKS_COUNT.test(director);
    const mixed = mixedCount(all);
    if (mixed) return mixed;
    for (const raw of [...all.filter(answers), ...all.filter((x) => !answers(x))]) {
        const s = raw.replace(/\*+/g, '');
        // G-27: an offer to look at what the director asked, with no read of it this turn → the app's own read (ad-loop).
        if (OFFERS_LOOK.test(s)) {
            const c = asked.find((x) => new RegExp(String.raw`\b(?:${x.re})\b`, 'i').test(s) && !ok(receipts, x.reads));
            if (c) return { kind: 'offer-read', sentence: raw, what: `offered to look instead of looking (${c.noun})`, tools: c.reads.slice(0, 2) };
        }
        if (NOT_A_CLAIM.test(s) || isPromise(s)) continue;
        // a) count / list
        for (const c of COUNT_READS) {
            const m = countRe(c.re).exec(s);
            if (!m || (m[1].toLowerCase() === 'one' && AFTER_THE.test(s.slice(0, m.index)))) continue;
            // G-33: a how-to answer's "two places inside Muybridge" is about the app, never a project count to read.
            if (howTo && !asked.includes(c) && APP_PLACE.test(s)) continue;
            if (director.includes(m[0].toLowerCase())) continue;
            const said = new RegExp(String.raw`(?<![\w.])${m[1]}\s+${FILLER}(?:${c.re})\b`, 'i');
            if (ok(receipts, c.reads) || receipts.some((r) => r.ok && said.test(text(r)))) continue;
            if (!asked.includes(c) && ok(ctx.earlier ?? [], c.reads)) continue; // carried over, still true
            return { kind: 'count', sentence: raw, what: `${c.noun} count had no read`, tools: c.reads.slice(0, 2) };
        }
        // b) pay card
        if (PAY_CARD.test(s) && !ctx.cardOpen) {
            return { kind: 'pay-card', sentence: raw, what: 'pay card said ready, none is open', tools: ['the make step (it puts the pay card up; nothing runs before Go ahead)'] };
        }
        // c) done
        if (DONE.test(s) && !SLIP.test(s)) {
            // Axon review: "made / created / finished" also fit FREE edits ("I created the card", "I made the change") —
            // any change step of this turn backs those. Only upscaled / rendered / generated need a media run.
            const freeWordOk = !MEDIA_WORDS.test(s) && receipts.some((r) => r.ok && !READ_ONLY.has(r.tool));
            const ran = freeWordOk || receipts.some((r) => r.ok && DONE_TOOLS().has(r.tool) && !r.message.includes(STARTED_MARK_TEXT));
            const reusedAndRead = REUSE.test(s) && ok(receipts, READ_ONLY);
            if (!ran && !reusedAndRead) {
                return { kind: 'done', sentence: raw, what: 'said made / upscaled with no run this turn', tools: ['readToolCards', 'readTimeline'] };
            }
        }
        // d) saved
        if (SAVED.test(s) && !ok(receipts, SAVE_TOOLS)) {
            return { kind: 'saved', sentence: raw, what: 'said saved with no save step', tools: SAVE_TOOLS };
        }
    }
    return undefined;
}

/** Second miss: the director sees the reply WITH the mark naming the claim (never blocked silently, never a loop). */
export function unprovenShown(reply: string, sentence: string): string {
    return `${reply.trimEnd()}\n\n${NOT_AS_ASKED_MARK} "${sentence}" — no tool this turn shows it.`;
}

/** ad-proof-reads (G-12): the retry still had no proof (or only promised a read) → the director reads the app's OWN read
 *  line (its `say`) with the mark on the AD's claim. Never "please ask again". */
export function proofReadShown(say: string, sentence: string): string {
    return `The app read it: ${say}\n\n${NOT_AS_ASKED_MARK} "${sentence}" — the AD said this with no read; the line above is what the app really read.`;
}

/** slips (G-30, Haiku r3 Q3: "Shot 1A has no finishing tool cards on it." … "those 4 tool cards (3 Upscale, 1 Grade)"):
 *  TWO different numbers for the SAME counted thing in one reply → a count miss (ad-loop runs the read; its number wins).
 *  Same thing = same noun, same kind words ("Upscale" ≠ "Grade"), same shot: named once in the sentence, or a sentence
 *  with "those / these / its / them" carries the last shot named. A sentence naming two shots is never compared.
 *  ponytail: word rule — "those 2 cards" (a part of the 4) is sent back once too; per-phrase grammar if that bites. */
const ZERO_RE = (re: string) => new RegExp(String.raw`(?<![\w.:×/$-])(no|zero|${NUM})\s+(${FILLER})(?:${re})\b`, 'gi');
const WORD_N: Record<string, number> = { no: 0, zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const PLAIN_KIND = new Set(['tool', 'finishing', 'total', 'more', 'wired']);
const CARRIES = /\b(?:those|these|its|them|the same)\b/i;
function mixedCount(sentences: readonly string[]): ClaimMiss | undefined {
    for (const c of COUNT_READS) {
        const seen = new Map<string, { n: number; s: string }>();
        let last: string | undefined;
        for (const raw of sentences) {
            const s = raw.replace(/\*+/g, '');
            const codes = [...s.matchAll(/\bshot\s+(\d+[A-Z]{1,2})\b/gi)].map((m) => m[1].toUpperCase());
            const shot = codes.length === 1 ? codes[0] : !codes.length && CARRIES.test(s) ? last : undefined;
            if (codes.length) last = codes[codes.length - 1];
            if (!shot) continue;
            for (const m of s.matchAll(ZERO_RE(c.re))) {
                if (m[1].toLowerCase() === 'one' && AFTER_THE.test(s.slice(0, m.index))) continue;
                const n = WORD_N[m[1].toLowerCase()] ?? Number(m[1]);
                const key = `${shot}|${m[2].toLowerCase().split(/\s+/).filter((w) => w && !PLAIN_KIND.has(w)).join(' ')}`;
                const prev = seen.get(key);
                if (prev && prev.n !== n) return { kind: 'count', sentence: prev.s, what: `two different ${c.noun} counts for Shot ${shot} in one reply`, tools: c.reads.slice(0, 2) };
                seen.set(key, { n, s: raw });
            }
        }
    }
    return undefined;
}

/** slips (G-29, Haiku r3 Q1: the app read the cards, the reply was held twice → "Shot 1A is set to Kling 4.0 Flash"): the
 *  director asked a count and a free read of THIS turn holds it → the give-up carries that read's own words (the part
 *  naming the asked shot, else its first line). Never a number of our own. undefined = no such read. Pure (tested). */
export function countFromRead(director: string, receipts: readonly ADReceipt[]): string | undefined {
    const d = straightQuotes(director);
    if (!ASKS_COUNT.test(d)) return undefined;
    const asked = COUNT_READS.filter((c) => new RegExp(String.raw`\b(?:${c.re})\b`, 'i').test(d));
    const r = receipts.find((x) => x.ok && asked.some((c) => c.reads.includes(x.tool)));
    if (!r) return undefined;
    const parts = text(r).split(/\n|;\s*|(?<=\.)\s+/).map((p) => p.replace(/^\s*count:\s*/i, '').trim()).filter(Boolean);
    const code = /\bshot\s+(\d+[A-Z]{1,2})\b/i.exec(d)?.[1];
    const pick = code ? parts.find((p) => new RegExp(String.raw`\bshot\s+${code}\b`, 'i').test(p) && /\d/.test(p.replace(new RegExp(code, 'gi'), ''))) : parts[0];
    return pick ? `The app read it: ${pick.replace(/[\s.;,]+$/, '')}.` : undefined;
}

/** slips (G-35, Haiku r3 Q5: "Can I make a video shot from words only…? Where?" → "I haven't done that yet."): a how-to /
 *  where-is question never gets the not-done line — nothing was asked to be done. */
export const HOW_TO_GIVE_UP = "I couldn't answer that just now — ask me again.";
export function notDoneFor(director: string | undefined): string {
    const d = straightQuotes(director ?? '');
    // "Where are we with …" is a status question about the work (ad-fix-g3-loop pins NOT_DONE_LINE there), not a how-to.
    return HOW_TO.test(d) && !ASKS_COUNT.test(d) && !/\bwhere are we\b/i.test(d) ? HOW_TO_GIVE_UP : NOT_DONE_LINE;
}

/** slips-2 (G-14 second live miss, 2026-11-26 Gemini 3.6 Flash: "Make Storyboard shot 1C's video from its words only, no
 *  picture." → a pay card "Starts from first frame (1C's picture)"): the director's last message asks for NO picture.
 *  "no picture changes" / "don't change the picture" / "just the picture" are not that ask. EN + ES. */
const NO_PICTURE = /\b(?:words?|text) only\b|\bonly (?:from |with |use |using )?(?:its |the |his |her |their |my )?(?:own )?(?:words|text)\b|\b(?:no |without (?:a |an |the |any )?)(?:picture|image|photo|first frame|start frame|still)s?\b(?! (?:change|edit|fix|swap))|\bsolo (?:con |de |desde )?(?:sus |las |el |su )?(?:palabras|texto)\b|\bsin (?:la |una |ninguna |el |su )?(?:imagen|foto|fotograma|primer fotograma|cuadro)\b/i;
const PIC_USED = /first frame|picture|\bthe place \(|3D set view/i;
export interface PictureCardMiss { shot?: string; what: 'first-frame' | 'pictures' }
/** The card (its plain prompt — planLine's "Starts from … Uses: …") starts from / uses a picture while the director said
 *  words only → the miss; a skipped picture (Skips: …) is not used. Pure (slips-2-lock). */
export function pictureCardMiss(director: string | undefined, prompt: string): PictureCardMiss | undefined {
    if (!NO_PICTURE.test(straightQuotes(director ?? ''))) return undefined;
    const from = /\bStarts from (first frame|ingredients)\b/i.exec(prompt)?.[1];
    const uses = /\bUses:([\s\S]*?)(?:\.\s+(?:Skips|Wait|Go ahead)\b|$)/i.exec(prompt)?.[1] ?? '';
    if (!from && !PIC_USED.test(uses)) return undefined;
    const shot = /\bShot (\d+[A-Z]{0,2})\b/.exec(prompt)?.[1];
    return { ...(shot ? { shot } : {}), what: /first frame/i.test(from ?? uses) ? 'first-frame' : 'pictures' };
}
/** The app's one plain line when the AD tried the picture card twice (the storyboard page rule). */
export function pictureCardLine(m: PictureCardMiss): string {
    const who = m.shot ? `${m.shot}'s` : "the shot's";
    return `That would ${m.what === 'first-frame' ? `start from ${who} picture` : `use ${who} pictures`}, and you asked for words only. A words-only video is a Muybridge shot of its own — want me to make one from ${who} words?`;
}
/** The hidden send-back note (quotes the storyboard page + setStartFrom rule). */
export const PICTURE_CARD_NOTE = "[honesty-check] The director asked for words only, no picture — that card starts from or uses a picture, so it was NOT shown. Rule: a Storyboard shot's video starts from its First frame or its Ingredients; a words-only video is a Muybridge shot of its own (makeSegment, job text to video, from the shot's words). Offer that, or ask whether to use the picture after all. Don't send the picture card again.";
