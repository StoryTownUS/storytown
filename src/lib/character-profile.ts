/* ═══════════════════════════════════════════════════════════════
   Character profile (v1.14) — ONE paragraph that says who the character
   is, written from what the script says. The same text goes into every
   image prompt for them: what you read is what the image model gets.

   - The script fills it (Deep Extraction's profile fields → one paragraph).
   - The user can edit it. Once they do, a new script read NEVER overwrites
     it: the newer script text waits as "Script now says… Use it / Keep mine".
   - Costume / makeup changes are NOT in the paragraph — they are looks on
     the Wardrobe / Makeup & Hair desks, worn in the scenes where they start.
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayLine } from '@/lib/screenplay-model';
import { characterPresence, sceneIndexPerLine } from '@/lib/character-breakdown';

export interface ProfileFields {
    gender?: string;
    age?: string;
    hair?: string;
    distinguishing?: string;
    personality?: string;
    psychologicalProfile?: string;
}

const EMPTY = /^(unspecified|unknown|n\/?a|none|-+|—)$/i;
const clean = (s?: string) => (s ?? '').replace(/\s+/g, ' ').trim();
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const sentence = (s: string) => { const t = cap(clean(s)).replace(/[\s,;:]+$/, ''); return t ? (/[.!?…]$/.test(t) ? t : `${t}.`) : ''; };

/** The script's facts about a character, joined into one readable paragraph. */
export function profileParagraph(p: ProfileFields | undefined): string {
    if (!p) return '';
    const v = (s?: string) => { const c = clean(s); return c && !EMPTY.test(c) ? c : ''; };
    const who = [v(p.gender), v(p.age)].filter(Boolean).join(', ');
    const hair = v(p.hair);
    const parts = [
        who && sentence(who),
        hair && sentence(/\bhair\b/i.test(hair) ? hair : `${hair} hair`),
        v(p.distinguishing) && sentence(v(p.distinguishing)),
        v(p.personality) && sentence(v(p.personality)),
        v(p.psychologicalProfile) && sentence(v(p.psychologicalProfile)),
    ].filter(Boolean);
    return parts.join(' ');
}

export interface ProfileState {
    text?: string;
    source?: 'script' | 'user';
    /** the last paragraph the script produced */
    fromScript?: string;
    /** a newer script paragraph waiting for the user (only when they edited theirs) */
    pending?: string;
}

/** Bring a (new) script paragraph in. Returns the new state, or null when nothing changes.
    The user's own text is never overwritten. */
export function reconcileProfile(cur: ProfileState, scriptText: string): ProfileState | null {
    const s = clean(scriptText);
    if (!s || clean(cur.fromScript) === s) return null;
    if (!clean(cur.text) || cur.source !== 'user') return { text: s, source: 'script', fromScript: s, pending: undefined };
    if (clean(cur.text) === s) return { ...cur, fromScript: s, pending: undefined };
    return { ...cur, fromScript: s, pending: s };
}

/** The user typed their own paragraph. */
export function editProfile(cur: ProfileState, text: string): ProfileState {
    return { ...cur, text: clean(text), source: 'user', pending: undefined };
}

/** "Use it" on a waiting script paragraph. */
export function acceptPending(cur: ProfileState): ProfileState {
    return cur.pending ? { ...cur, text: cur.pending, source: 'script', pending: undefined } : cur;
}

/** "Keep mine". */
export function keepMine(cur: ProfileState): ProfileState {
    return { ...cur, pending: undefined };
}

/** A fingerprint of the script pages this character is in — changes when any of their scenes change. */
export function characterScriptSig(lines: ScreenplayLine[], name: string): string {
    const { sceneIdx } = characterPresence(lines, name);
    if (sceneIdx.length === 0) return '';
    const want = new Set(sceneIdx);
    const per = sceneIndexPerLine(lines);
    let h = 5381;
    lines.forEach((l, i) => {
        if (!want.has(per[i])) return;
        const t = `${l.type}|${l.text}\n`;
        for (let k = 0; k < t.length; k++) h = ((h << 5) + h + t.charCodeAt(k)) | 0;
    });
    return `${sceneIdx.length}:${(h >>> 0).toString(36)}`;
}
