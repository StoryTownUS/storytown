/**
 * Character KINDS — deterministic predicates shared by every pipeline that
 * treats characters differently by what they ARE, not just their type field.
 *
 * Two kinds matter today (the owner, 2026-10-19, Klotho run):
 *
 * 1. UNSEEN VOICES — narrators, V.O. They are audio, not bodies. They must
 *    ride the sound path (dialogue/VO lines) but NEVER the image path: no
 *    portrait references attached to shots, no prompt lines. "That guy never
 *    appears in the image world." A portrait for one is purely a Bible mood
 *    asset ("atmospheric, symbolic, no visible person").
 *
 * 2. ENSEMBLES — sections, orchestras, crews. Name says group. They get a
 *    group portrait ("every member visible"), not "one person only". Detection
 *    is NAME-ONLY: personality text often merely MENTIONS a group (the
 *    Narrator "connects the orchestra's harmony…") without being one.
 */

export const UNSEEN_VOICE_RE = /\b(unseen|narrator|voice[- ]?over|v\.?o\.?)\b/i;

/** True for voice-only characters (Narrator, Voice-Over, …) — audio path only. */
export function isUnseenVoice(name: string | undefined | null): boolean {
    return !!name?.trim() && UNSEEN_VOICE_RE.test(name);
}

export const ENSEMBLE_NAME_RE = /\b(section|orchestra|ensemble|choir|chorus|band|players|crowd|group|troupe|crew|company|bandmates|musicians)\b/i;

/** True for group characters (Horn Section, Symphony Orchestra, …). Name-only. */
export function isEnsembleName(name: string | undefined | null): boolean {
    return !!name?.trim() && ENSEMBLE_NAME_RE.test(name);
}

/* ─── KLOTHO-A (owner 2026-11-17): OFF-SCREEN people — THE one rule ───
   A person whose every technical-script line has them as voice / mentioned / photo / memory (never 'present'), or
   whose NAME says voice (V.O., narrator, voice over), is OFF SCREEN, never a body: never a Principal, never a mark on
   the floor plan, never "In frame". The director's hand toggle (`onScreen`) wins.
   KLOTHO-A2 (owner 2026-11-17, Josh-in-the-wedding-photo): ONE function, three answers (offScreenKind):
     'voice'     — only heard (voice lines) or a V.O./narrator name, or the hand switch → no face, no desks, Voice field
     'photo'     — seen only in a photo / picture (maybe also mentioned / heard) → KEEPS the face (the photo needs it),
                   no wardrobe/makeup desks, no tier; their picture rides in the photo prop
     'mentioned' — only mentioned / remembered → no face asked, no desks
   No tech lines name them at all → on screen (an old project / a card the script never read keeps its body).
   Every door asks THIS function (Bible card, cast tiers, blocking, shot cast, the AD) — never a second copy. */

type PersonLike = { id: string; name?: string | null; type?: string; onScreen?: boolean; castKind?: string; isGroup?: boolean };
type TechLineLike = { kind?: string; speaker?: string; presence?: Readonly<Record<string, string>> };
type SceneLike = { techLines?: readonly TechLineLike[] | null };

export type OffScreenKind = 'voice' | 'photo' | 'mentioned';

/** Per person: how many tech lines have them ON SCREEN ('present', or speaking with no other presence), whether
 *  any line names them at all, and every presence they have. One pass over the film. */
export function screenLineCounts(scenes: readonly SceneLike[] | null | undefined): { present: Map<string, number>; named: Set<string>; states: Map<string, Set<string>> } {
    const present = new Map<string, number>(), named = new Set<string>(), states = new Map<string, Set<string>>();
    const saw = (id: string, st: string) => { named.add(id); let x = states.get(id); if (!x) states.set(id, x = new Set()); x.add(st); };
    for (const s of scenes ?? []) for (const tl of s.techLines ?? []) {
        if (tl.kind === 'divider') continue;
        const here = new Set<string>();
        for (const [id, st] of Object.entries(tl.presence ?? {})) { saw(id, st); if (st === 'present') here.add(id); }
        if (tl.kind === 'dialogue' && tl.speaker) { const st = tl.presence?.[tl.speaker] ?? 'present'; saw(tl.speaker, st); if (st === 'present') here.add(tl.speaker); }
        for (const id of here) present.set(id, (present.get(id) ?? 0) + 1);
    }
    return { present, named, states };
}

/** Every OFF-SCREEN person among `entities` → their kind (characters only; a crowd group is always a body). */
export function offScreenKinds(entities: readonly PersonLike[] | null | undefined, scenes: readonly SceneLike[] | null | undefined): Map<string, OffScreenKind> {
    const out = new Map<string, OffScreenKind>();
    let counts: ReturnType<typeof screenLineCounts> | null = null;
    for (const e of entities ?? []) {
        if (e.type !== undefined && e.type !== 'character') continue;
        if (e.castKind === 'background-group' || e.isGroup) continue;
        if (e.onScreen === true) continue;
        if (e.onScreen === false || isUnseenVoice(e.name)) { out.set(e.id, 'voice'); continue; }
        counts ??= screenLineCounts(scenes);
        if (!counts.named.has(e.id) || counts.present.has(e.id)) continue;
        const st = counts.states.get(e.id) ?? new Set();
        out.set(e.id, st.has('photo') ? 'photo' : st.has('voice') ? 'voice' : 'mentioned');
    }
    return out;
}

/** One person: 'voice' | 'photo' | 'mentioned' | null (on screen). */
export function offScreenKind(e: PersonLike | null | undefined, scenes: readonly SceneLike[] | null | undefined): OffScreenKind | null {
    return (e && offScreenKinds([e], scenes).get(e.id)) || null;
}

/** The ids of every OFF-SCREEN person (all three kinds) — never a body, never on the floor plan, never In frame. */
export function voiceOnlyIds(entities: readonly PersonLike[] | null | undefined, scenes: readonly SceneLike[] | null | undefined): Set<string> {
    return new Set(offScreenKinds(entities, scenes).keys());
}

/** One person: off screen (any kind)? (see offScreenKinds) */
export function isVoiceOnly(e: PersonLike | null | undefined, scenes: readonly SceneLike[] | null | undefined): boolean {
    return !!offScreenKind(e, scenes);
}

/** The card's plain word for each kind. */
export const OFF_SCREEN_WORDS: Record<OffScreenKind, string> = { voice: 'Voice only', photo: 'In a photo only', mentioned: 'Mentioned only' };

/** The plain refusal every placing door says. */
export const voiceOnlyWords = (name: string, kind: OffScreenKind = 'voice') =>
    `${name || 'That person'} is ${kind === 'voice' ? 'a voice only' : kind === 'photo' ? 'seen only in a photo' : 'only mentioned'} — not placed on the floor.`;
