/* ═══════════════════════════════════════════════════════════════
   Shot description — STEP 2c: the checker (CODE, never the AI)
   ───────────────────────────────────────────────────────────────
   The writer rewords; this proves no fact was lost or invented. Every miss is
   named in plain words so the writer can fix it once — then the step stops
   loudly. A weaker picture is never sent quietly.

   Per person (judged in the sentences that name them + the sentence right
   after, for "He…/She…" follow-ons):
     - named;
     - their screenplay action is there (one of its content words);
     - their side of the frame (left / right / centre-middle);
     - their facing, in natural words (table below).
   Whole paragraph: the lens; no one who is NOT in frame. PURE.
   ═══════════════════════════════════════════════════════════════ */

import type { FacingDetail } from '@/lib/coverage/geometry';
import { nameRe, notInFrameNames, sentences, type ShotFacts, type PersonFact } from './facts';

/** Natural ways to say each facing. One table — extend it here, never in a copy. */
export const FACING_SAYINGS: Record<FacingDetail, RegExp> = {
    'toward': /\b(faces?|facing|turned|looks?|looking|toward|towards)\b[^.]{0,40}\b(us|camera|lens)\b|\btoward(s)? us\b|\bto us\b/i,
    'three-quarter-toward': /three[- ]quarters?|half[- ]turned|angled toward|\b(faces?|facing|toward|towards|turned)\b[^.]{0,40}\b(us|camera|lens)\b/i,
    'profile': /\bprofile\b|\bside[- ]on\b|from the side|sideways/i,
    'three-quarter-away': /three[- ]quarters?|half[- ]turned|turned (partly |half )?away|partly away|over (his|her|their) shoulder|away from (us|the camera)/i,
    'away': /\bback(s)? (is |are )?(to|toward|towards) (us|the camera|camera|the lens)|away from (us|the camera)|from behind|seen from behind/i,
};

const SIDE_SAYINGS: Record<NonNullable<PersonFact['side']>, RegExp> = {
    left: /\bleft\b/i,
    right: /\bright\b/i,
    centre: /\b(centre|center|middle|central)\b/i,
};

const STOP = new Set(('the a an and or but of on in at to with from into onto over under by for as is are was were be been '
    + 'his her their its this that these those he she they them him who which while then there here what when where '
    + 'up down out off about just still very some one two each other another not no').split(' '));

/** Content words of the screenplay action (≥4 letters, not names, not little words), as 5-letter stems. */
export function actionStems(actions: readonly string[], names: readonly string[]): string[] {
    const nameSet = new Set(names.map((n) => n.toLowerCase()));
    const stems = new Set<string>();
    for (const a of actions) {
        for (const w of a.toLowerCase().match(/[\p{L}]+/gu) ?? []) {
            if (w.length < 4 || STOP.has(w) || nameSet.has(w)) continue;
            stems.add(w.slice(0, 5));
        }
    }
    return [...stems];
}

/** The sentences that name this person, each with the sentence after it (He…/She… follow-ons). */
function windowFor(name: string, text: string): string {
    const ss = sentences(text);
    const re = nameRe(name);
    const out: string[] = [];
    ss.forEach((s, i) => { if (re.test(s)) { out.push(s); if (ss[i + 1]) out.push(ss[i + 1]); } });
    return out.join(' ');
}

export interface CheckResult { ok: boolean; missing: string[] }

export function checkShotDescription(text: string, facts: ShotFacts): CheckResult {
    const missing: string[] = [];
    const t = text.trim();
    if (!t) return { ok: false, missing: ['the description is empty'] };
    const allNames = facts.people.map((p) => p.name);
    for (const p of facts.people) {
        if (!nameRe(p.name).test(t)) { missing.push(`${p.name} is not named`); continue; }
        const w = windowFor(p.name, t);
        const stems = actionStems(p.actions, allNames);
        if (stems.length && !stems.some((s) => w.toLowerCase().includes(s))) {
            missing.push(`${p.name}'s action from the screenplay ("${p.actions.join(' ')}")`);
        }
        // Step 4: a person with no blocking (the package's people) has no side / facing to keep
        if (p.side && !SIDE_SAYINGS[p.side].test(w)) missing.push(`${p.name}'s place in the frame (${p.side === 'centre' ? 'centre' : p.side})`);
        if (p.facing && !FACING_SAYINGS[p.facing].test(w)) missing.push(`which way ${p.name} faces (${p.facing.replace(/-/g, ' ')})`);
    }
    // Job 15: lensMm 0 = the Lens ingredient is switched off on the card — nothing to check.
    if (facts.lensMm && !new RegExp(`\\b${facts.lensMm}\\s?-?\\s?(mm|millimet)`, 'i').test(t)) missing.push(`the ${facts.lensMm}mm lens`);
    // Owner 2026-10-31: distance in words, never exact numbers ("6.26 metres", "2.4 m", "8 feet"). The lens stays.
    const measure = t.match(/\b\d+(?:[.,]\d+)?\s?-?\s?(?:m|metres?|meters?|cm|centimet(?:re|er)s?|ft|feet|foot|inch(?:es)?)\b/i);
    if (measure) missing.push(`no exact measurements — say the distance in words, not "${measure[0]}" (the lens in mm stays)`);
    for (const n of notInFrameNames(facts)) if (nameRe(n).test(t)) missing.push(`${n} is not in this frame — leave them out`);
    // no Blocking spot: their face is sent, so they are named (shot plan Step 9: where they stand is a warning, never a stop)
    for (const n of facts.castNotPlaced) if (!nameRe(n).test(t)) missing.push(`${n} is not named`);
    return { ok: missing.length === 0, missing };
}
