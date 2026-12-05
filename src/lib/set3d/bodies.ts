/* ═══════════════════════════════════════════════════════════════
   previs-1b-bodies (owner GO 2026-11-29) — the BODY of each person in the 3D room. PURE.
     BODY_KINDS      THE table: seven bodies, each = a default height, the mesh (a MOTION_LIBRARIES id — the SAME rig
                     as the movements, so every movement plays on every body) and its PROPORTIONS = bone scales on that
                     shared rig (no new models). A new body = one row here.
     bodyFromBible   the plain rule (no AI, no spend): the Bible person's age / gender / looks words → { kind, heightM }
     personBody      what the room draws: the hand-set body (byHand) or, missing / byHand false, bodyFromBible LIVE —
                     so editing age "7" → "12" grows the mannequin
     heightRange     the Height slider: the kind's default ±40%
   The free Quaternius "Universal Base Characters" Superhero bodies were checked (2026-11-30) and NOT used: their bones
   are Unreal-named (pelvis, spine_01…), the movements' are Rigify-named (DEF-hips…) — the movements would not play.
   So every kind is the base mannequin (public/motion/quaternius-ual-standard.glb) with its own bone scales.
   ═══════════════════════════════════════════════════════════════ */

export type BodyKindId = 'adult-man' | 'adult-woman' | 'teen' | 'child' | 'toddler' | 'big' | 'small-creature';

/** A body's shape, as scales RELATIVE to the base mannequin (1 = as in the file). The whole body is then scaled to its
 *  height, so a head 1.25 = a head bigger for the body. Uniform per bone (never stretched: no shear while it moves). */
export interface BodyProportions { head?: number; legs?: number; arms?: number; shoulders?: number; hips?: number }

export interface BodyKind {
    id: BodyKindId;
    /** Plain name in the Body row. */
    name: string;
    /** Default height (m) — the Height slider centres here. */
    heightM: number;
    /** The rigged mesh: a MOTION_LIBRARIES id (lib/set3d/movements). */
    mesh: string;
    shape: BodyProportions;
}

export const BODY_KINDS: readonly BodyKind[] = [
    { id: 'adult-man', name: 'Adult man', heightM: 1.75, mesh: 'ual', shape: {} },
    { id: 'adult-woman', name: 'Adult woman', heightM: 1.65, mesh: 'ual', shape: { shoulders: 0.88, hips: 1.08, arms: 0.97 } },
    { id: 'teen', name: 'Teen', heightM: 1.55, mesh: 'ual', shape: { head: 1.06, shoulders: 0.92, hips: 0.95, legs: 1.02 } },
    { id: 'child', name: 'Child', heightM: 1.2, mesh: 'ual', shape: { head: 1.25, legs: 0.85, arms: 0.88, shoulders: 0.9 } },
    { id: 'toddler', name: 'Toddler / baby', heightM: 0.8, mesh: 'ual', shape: { head: 1.45, legs: 0.7, arms: 0.78, shoulders: 0.85 } },
    { id: 'big', name: 'Big / monster', heightM: 2.4, mesh: 'ual', shape: { head: 0.88, shoulders: 1.15, arms: 1.1, hips: 1.08 } },
    { id: 'small-creature', name: 'Small creature', heightM: 0.6, mesh: 'ual', shape: { head: 1.3, legs: 0.82, arms: 0.9, shoulders: 0.9 } },
];

export const bodyKindOf = (id: string | undefined): BodyKind | undefined => BODY_KINDS.find((k) => k.id === id);

/** The Bible person's saved body (BibleEntity.body). */
export interface SavedBody { kind: BodyKindId; heightM: number; byHand: boolean }
/** What the room draws. `neutral` = the rule found no gender (the Adult man mesh, said "Adult" in the Body row). */
export interface PersonBody { kind: BodyKindId; heightM: number; byHand: boolean; neutral?: boolean }

/** The Height slider: ±40% of the kind's default. */
export const HEIGHT_SPREAD = 0.4;
export function heightRange(kind: BodyKindId): { min: number; max: number } {
    const h = bodyKindOf(kind)!.heightM;
    return { min: round2(h * (1 - HEIGHT_SPREAD)), max: round2(h * (1 + HEIGHT_SPREAD)) };
}
const round2 = (n: number) => Math.round(n * 100) / 100;
/** A height kept inside its kind's slider, to the centimetre. */
export function clampHeight(kind: BodyKindId, heightM: number): number {
    const { min, max } = heightRange(kind);
    return round2(Math.min(max, Math.max(min, heightM)));
}

/** previs-2b: the middle of the head above the floor (m) — where a shot framed on this person aims. A head is ~1/7.5 of
 *  the height (the kind's `head` scale makes it bigger), its middle half a head down from the top.
 *  ponytail: proportion rule, not the rig's DEF-head bone — read the bone if a body's head ever sits off this. */
export function headHeightM(b: { kind?: BodyKindId; heightM: number }): number {
    const head = (b.heightM / 7.5) * (bodyKindOf(b.kind)?.shape.head ?? 1);
    return round2(b.heightM - head / 2);
}

/** "1.20 m" */
export const heightWords = (m: number) => `${m.toFixed(2)} m`;

type BibleLike = { age?: string; gender?: string; physicalDescription?: string; description?: string; body?: SavedBody };

const has = (text: string, re: RegExp) => re.test(text);
const BIG = /\b(monsters?|monstrous|giants?|gigantic|huge|hulking|ogres?|trolls?|colossal|behemoth|titan)\b/;
const CREATURE = /\b(creatures?|gnomes?|goblins?|imps?|fairy|fairies|pixies?|sprites?|critters?)\b/;
const TINY = /\btiny\b/;
const TODDLER = /\b(baby|babies|infant|newborn|toddlers?)\b/;
// singular only: "her children" in a mother's description is not her body
const CHILD = /\b(kid|child|little (boy|girl)|schoolboy|schoolgirl|young (boy|girl))\b/;
const TEEN = /\b(teens?|teenage|teenager|teenaged|adolescent)\b/;
const WOMAN = /\b(f|female|woman|women|girl|lady|mother|grandmother|wife|she)\b/;
const MAN = /\b(m|male|man|men|boy|gentleman|father|grandfather|husband|he)\b/;
const TALL = /\b(tall|towering|lanky)\b/;
const SHORT = /\b(short|petite|diminutive)\b/;

/** The kind an age says: a number (0–3 toddler, 4–12 child, 13–17 teen, else adult) or its words. null = no age. */
function kindOfAge(text: string, numbers: boolean): BodyKindId | null {
    const n = numbers ? text.match(/\d{1,3}/) : text.match(/\b(\d{1,3})[- ]years?[- ]old\b/)?.slice(1);
    if (n) { const a = Number(n[0]); return a <= 3 ? 'toddler' : a <= 12 ? 'child' : a <= 17 ? 'teen' : 'adult-man'; }
    if (has(text, TODDLER)) return 'toddler';
    if (has(text, TEEN)) return 'teen';
    if (has(text, CHILD)) return 'child';
    return null;
}

// ponytail: plain word match over the person's own words — a word about SOMEONE ELSE in the description ("her baby")
// can mislead it; the Body row's hand pick (byHand) is the fix. Upgrade path: the AD fills body on extraction.
/** THE rule: the Bible person's own words → their body. No AI, no spend. Order: monster words → Big; creature words →
 *  Small creature; the age (its number, then age words in the age, then in the looks words); gender → Adult woman /
 *  Adult man; nothing known → Adult (neutral). "tall" +6%, "short" / "petite" −6%. */
export function bodyFromBible(e: BibleLike): Omit<PersonBody, 'byHand'> {
    const low = (s?: string) => (s ?? '').toLowerCase();
    const age = low(e.age), gender = low(e.gender);
    const looks = `${low(e.physicalDescription)} ${low(e.description)}`;
    const all = `${age} ${gender} ${looks}`;
    const ageKind = kindOfAge(age, true) ?? kindOfAge(looks, false);
    let kind: BodyKindId;
    let neutral = false;
    if (has(all, BIG)) kind = 'big';
    else if (has(all, CREATURE) || (!ageKind && has(all, TINY))) kind = 'small-creature';
    else if (ageKind && ageKind !== 'adult-man') kind = ageKind;
    else if (has(gender, WOMAN) || (!has(gender, MAN) && has(looks, WOMAN) && !has(looks, MAN))) kind = 'adult-woman';
    else { kind = 'adult-man'; neutral = !has(gender, MAN) && !has(looks, MAN); }
    const k = bodyKindOf(kind)!;
    const factor = has(looks, TALL) ? 1.06 : has(looks, SHORT) ? 0.94 : 1;
    return { kind, heightM: round2(k.heightM * factor), ...(neutral ? { neutral } : {}) };
}

/** What the room draws for this person: their hand-set body, else the rule — re-read every time (never stored). */
export function personBody(e: BibleLike | undefined): PersonBody {
    const s = e?.body;
    if (s?.byHand && bodyKindOf(s.kind) && Number.isFinite(s.heightM)) return { kind: s.kind, heightM: clampHeight(s.kind, s.heightM), byHand: true };
    return { ...bodyFromBible(e ?? {}), byHand: false };
}

/** Changes whenever any person's drawn body changes (the room redraws on it). */
export function bodiesKey(bible: readonly ({ id: string; type: string } & BibleLike)[] | undefined): string {
    return (bible ?? []).filter((e) => e.type === 'character').map((e) => { const b = personBody(e); return `${e.id}:${b.kind}:${b.heightM}`; }).join('|');
}

/** The rig's bones each proportion scales (names as in the file; three.js strips their dots). */
export const BODY_BONES = {
    hips: 'DEF-hips', spine: 'DEF-spine.001', head: 'DEF-head',
    thighs: ['DEF-thigh.L', 'DEF-thigh.R'], shoulders: ['DEF-shoulder.L', 'DEF-shoulder.R'], upperArms: ['DEF-upper_arm.L', 'DEF-upper_arm.R'],
} as const;

/** A kind's proportions as each bone's OWN (local) scale — a bone's scale carries to its children, so each one divides
 *  out its parent's: hips × H, spine ÷ H (the torso stays), thighs legs ÷ H, shoulders S, upper arms arms ÷ S, head.
 *  `hipsLift` = the hips' height × legs (shorter legs → the feet stay on the floor). */
export function bodyBoneScales(kind: BodyKindId): { scales: Record<string, number>; hipsLift: number } {
    const { head = 1, legs = 1, arms = 1, shoulders = 1, hips = 1 } = bodyKindOf(kind)!.shape;
    const B = BODY_BONES;
    const scales: Record<string, number> = { [B.hips]: hips, [B.spine]: 1 / hips, [B.head]: head };
    for (const b of B.thighs) scales[b] = legs / hips;
    for (const b of B.shoulders) scales[b] = shoulders;
    for (const b of B.upperArms) scales[b] = arms / shoulders;
    for (const k of Object.keys(scales)) if (Math.abs(scales[k] - 1) < 1e-9) delete scales[k];
    return { scales, hipsLift: legs };
}
