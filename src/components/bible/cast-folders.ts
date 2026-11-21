/* ═══════════════════════════════════════════════════════════════
   Job 18 — Cast folders (owner backlog #13): Principal / Supporting / Background.

   PURE + store-free: who sits in which folder, and "move these people to that tier" in one go.
   The Cast panel (BackgroundCastPanel) AND the AD's setCastTier both run moveCast — one action,
   two doors. moveCast never stops at the first failure: it moves the others and reports each miss.
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity } from '@/lib/schema';
import { CAST_TIERS, castTierOf, isBackgroundGroup, type CastTier } from '@/lib/background-cast';
import { setCastTier } from '@/lib/bible-actions';
import { offScreenKinds, screenLineCounts, type OffScreenKind } from '@/lib/character-kind';

/** One person in a folder (id from the Bible entity — never a list position). */
export interface CastPerson {
    id: string;
    name: string;
    tier: CastTier;
}

/** KLOTHO-A: `voices` = the OFF-SCREEN people (character-kind offScreenKinds) — never in a tier; `kind` says which
 *  (voice / photo / mentioned — the panel shows them under one "Off screen" heading). */
export type CastFolders = Record<CastTier, CastPerson[]> & { voices?: { id: string; name: string; kind: OffScreenKind }[] };

export const EMPTY_CAST_FOLDERS: CastFolders = { principal: [], supporting: [], background: [], voices: [] };

const byName = (a: CastPerson, b: CastPerson) => {
    const an = a.name.toLowerCase(), bn = b.name.toLowerCase();
    if (an !== bn) return an < bn ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/** Every single person (characters, not crowds) by tier, each folder sorted by name. */
export function castFolders(entities: readonly BibleEntity[], spokenNames: ReadonlySet<string>, scenes?: Parameters<typeof offScreenKinds>[1]): CastFolders {
    const out: Required<CastFolders> = { principal: [], supporting: [], background: [], voices: [] };
    const voices = offScreenKinds(entities, scenes);
    const onScreen = screenLineCounts(scenes).present;
    for (const e of entities) {
        if (e.type !== 'character' || isBackgroundGroup(e)) continue;
        const name = (e.name ?? '').trim() || e.id;
        const kind = voices.get(e.id);
        if (kind) { out.voices.push({ id: e.id, name, kind }); continue; }
        const tier = castTierOf(e, spokenNames, onScreen);
        out[tier].push({ id: e.id, name, tier });
    }
    for (const t of CAST_TIERS) out[t].sort(byName);
    out.voices.sort((a, b) => byName({ ...a, tier: 'principal' }, { ...b, tier: 'principal' }));
    return out;
}

export interface MoveCastResult {
    moved: string[];
    failed: { id: string; reason: string }[];
}

/** Set `tier` on every id (through the ONE door, setCastTier). A miss is recorded, the rest still move. */
export function moveCast(
    ids: readonly string[],
    tier: CastTier,
    set: (id: string, tier: CastTier) => unknown = setCastTier,
): MoveCastResult {
    const moved: string[] = [];
    const failed: MoveCastResult['failed'] = [];
    for (const id of [...new Set(ids)]) {
        try { set(id, tier); moved.push(id); }
        catch (err) { failed.push({ id, reason: err instanceof Error ? err.message : String(err) }); }
    }
    return { moved, failed };
}

/** Plain words for a partial move: "2 of 3 moved — <reason>". Empty when everything moved. */
export function moveReport(r: MoveCastResult, nameOf?: (id: string) => string | undefined): string {
    if (r.failed.length === 0) return '';
    const total = r.moved.length + r.failed.length;
    const why = r.failed.map((f) => {
        const n = nameOf?.(f.id);
        return n ? `${n}: ${f.reason}` : f.reason;
    }).join('; ');
    return `${r.moved.length} of ${total} moved — ${why}`;
}
