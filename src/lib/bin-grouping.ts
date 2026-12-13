/* ═══════════════════════════════════════════════════════════════
   Bin Grouping — Phase 5b Takes-Grouping Utility

   Pure-function grouping logic (no React dependency).
   Groups BinAssets by (owner, role) so re-rolls of the same
   shot/entity/transition appear as one card, while derivations
   (assets with lineage.modifier) stay as distinct cards.

   Spec: SPEC_BIN_MEDIA_POOL.md §4b
   Directive: DIRECTIVE_BIN_NEXT.md §5b

   RULES:
     1. Derivation → solo card. Any BinAsset with lineage?.modifier
        set is its own group with a lineage badge.
     2. Group by (owner, role):
        - owner = shotRowId ▸ entityId ▸ transitionClipId ▸ orphan
        - role  = image | video | audio
     3. Orphans (no owner FK) → each is its own group.
     4. Within a group: newest first (by createdAt). Primary = [0].
   ═══════════════════════════════════════════════════════════════ */

import { toolWordOf } from '@/lib/tool-words';
import type { BinAsset } from '@/lib/schema';

/* ─── Public Types ─── */

/** A group of related BinAssets displayed as one card in the Bin. */
export interface AssetGroup {
    /** The "representative" BinAsset (newest by default) */
    primary: BinAsset;
    /** All BinAssets in this group, sorted newest-first */
    takes: BinAsset[];
    /** Grouping key (for React `key` prop) */
    groupKey: string;
    /** Count of takes */
    takeCount: number;
    /** Optional lineage badge text (for derivation cards) */
    lineageBadge?: string;
}

/* ─── Role Buckets ─── */

/**
 * Map a BinAsset to its role bucket — derived from the mediaKey PREFIX, not
 * `type`. CRITICAL: a shot's image AND video takes are both `type: 'shot'`
 * (keys `shot-img:` vs `shot-video:`), so deriving role from `type` would
 * wrongly merge a shot's stills and its clip into one card. The key prefix is
 * the reliable role signal (see schema.ts MediaKey builders).
 */
function assetRole(asset: BinAsset): 'image' | 'video' | 'audio' {
    return mediaRole(asset.mediaKey);
}

/**
 * The media role of a mediaKey, by PREFIX — the reliable signal (NOT `type`, since
 * a shot's image and video takes are both `type:'shot'` with keys `shot-img:` vs
 * `shot-video:`). Shared by grouping AND by the card / Quick-Look video detection so
 * a shot-video renders as a <video>, not a broken <img>.
 */
export function mediaRole(mediaKey: string): 'image' | 'video' | 'audio' {
    const prefix = (mediaKey || '').split(':')[0];                // e.g. 'shot-video'
    if (prefix.includes('video')) return 'video';                 // shot-video, output-video, transition-video, export-video
    if (/audio|music|sfx|track|ambient|voice|-vo$/.test(prefix)) return 'audio'; // shot-audio/music/sfx, scene-track/ambient/vo
    return 'image';                                               // shot-img, bible-img, reframe-crop, scene-estab, zone-img, …
}

/* ─── Compose parts (hidden from the Bin) ─── */

/** Key prefixes of the pieces Compose → Flatten saves (layer pictures, masks, the JSON doc). */
export const COMPOSE_PART_PREFIXES = ['compose-doc:', 'compose-pic:', 'compose-mask:'] as const;
/** Tags Flatten / saveComposeDoc put on those pieces. */
export const COMPOSE_PART_TAGS = ['compose-layer', 'compose-mask', 'compose-doc'] as const;

/**
 * THE one test for "this Bin entry is a Compose part, not a picture the person made": by key prefix OR tag.
 * The Bin hides these from its list, counts and pick mode — never deletes them (a flattened version's
 * recipe points at the doc, which points at the pieces, so "Saved layers: Open" needs every one).
 */
export function isComposePart(asset: Pick<BinAsset, 'mediaKey'> & { tags?: string[] }): boolean {
    const key = asset.mediaKey || '';
    if (COMPOSE_PART_PREFIXES.some(p => key.startsWith(p))) return true;
    return !!asset.tags?.some(t => (COMPOSE_PART_TAGS as readonly string[]).includes(t));
}

/* ─── Owner Key ─── */

/**
 * Derive the "owner" for grouping.
 * Returns the first non-undefined FK, or 'orphan:{id}' for unlinked assets.
 */
function ownerKey(asset: BinAsset): string {
    // bin-3d-sets: a location's 3D set is its OWN card, never a take in the location's picture stack.
    if (asset.type === 'set3d') return `set3d:${asset.entityId ?? asset.id}`;
    // previs-3-print: a shot's printed previs takes stack on their OWN card, never among the shot's picture takes.
    if (asset.type === 'previs') return `previs:${asset.shotRowId ?? asset.id}`;
    if (asset.shotRowId) return `shot:${asset.shotRowId}`;
    if (asset.entityId) return `entity:${asset.entityId}`;
    if (asset.transitionClipId) return `transition:${asset.transitionClipId}`;
    return `orphan:${asset.id}`;
}

/* ─── Lineage Badge ─── */

/**
 * Derive a human-readable lineage badge for derivation assets.
 * e.g. "↱ Reframe", "↱ Angle", "↱ Skin-Realism"
 */
function lineageBadgeText(modifier: string): string {
    // bin-labels (owner 2026-12-08: the badge said "Upscale-video"): the tool's own menu name ("Upscale", "Matte").
    return `↱ ${toolWordOf(modifier)}`;
}

/* ─── Content-hash de-dupe within a stack ───
 *
 * Storage is content-addressed (sha-256 `contentHash`), but OLD projects can
 * still hold several BinAssets that point at the same bytes (saved before the
 * change) — those must collapse into ONE dot/take in the stack, or the user
 * sees "×7" for one picture. Assets with no contentHash can't be proven
 * duplicates, so they're left alone.
 *
 * `takes` is assumed already sorted newest-first. The newest take in each
 * contentHash group is kept; if it has no saved recipe but an older take in
 * the same group does, that recipe rides forward so Recook still works.
 */
function dedupeTakesByContentHash(takes: BinAsset[]): BinAsset[] {
    if (takes.length < 2) return takes;

    // First take (newest) carrying a recipe, per hash — donor for the kept take.
    const recipeDonorByHash = new Map<string, BinAsset>();
    for (const t of takes) {
        if (!t.contentHash || !t.lineage?.recipe) continue;
        if (!recipeDonorByHash.has(t.contentHash)) recipeDonorByHash.set(t.contentHash, t);
    }

    const emittedHash = new Set<string>();
    const result: BinAsset[] = [];
    for (const t of takes) {
        if (!t.contentHash) { result.push(t); continue; }        // can't prove duplicate — keep as-is
        if (emittedHash.has(t.contentHash)) continue;              // later (older) duplicate — drop
        emittedHash.add(t.contentHash);

        const donor = recipeDonorByHash.get(t.contentHash);
        if (donor && donor.id !== t.id && !t.lineage?.recipe) {
            result.push({ ...t, lineage: { ...t.lineage, recipe: donor.lineage!.recipe, recipeLine: donor.lineage!.recipeLine } });
        } else {
            result.push(t);
        }
    }
    return result;
}

/* ─── Main Grouping Function ─── */

/**
 * Group a flat list of BinAssets into AssetGroups.
 *
 * The input array order is preserved for the overall group order
 * (the group appears at the position of its newest member in the
 * pre-sorted input). Caller is responsible for pre-sorting the
 * input array (e.g. by createdAt desc, by type, etc.).
 *
 * O(n) — single pass to bucket, then one sort per bucket.
 */
export function groupBinAssets(assets: BinAsset[]): AssetGroup[] {
    if (assets.length === 0) return EMPTY_GROUPS;

    // Buckets: groupKey → BinAsset[]
    const buckets = new Map<string, BinAsset[]>();
    // Track insertion order of group keys
    const keyOrder: string[] = [];
    // Derivation solo cards (separate list to preserve order)
    const derivations: AssetGroup[] = [];
    // Track where derivations appear in the stream for interleaving
    const insertionOrder: Array<{ type: 'group'; key: string } | { type: 'derivation'; index: number }> = [];

    for (const asset of assets) {
        // Rule 1: derivations are NOT grouped — they're their own card
        if (asset.lineage?.modifier) {
            const idx = derivations.length;
            derivations.push({
                primary: asset,
                takes: [asset],
                groupKey: `derivation:${asset.id}`,
                takeCount: 1,
                lineageBadge: lineageBadgeText(asset.lineage.modifier),
            });
            insertionOrder.push({ type: 'derivation', index: idx });
            continue;
        }

        // Rule 2: group by (owner, role)
        const key = `${ownerKey(asset)}:${assetRole(asset)}`;

        if (!buckets.has(key)) {
            buckets.set(key, []);
            keyOrder.push(key);
            insertionOrder.push({ type: 'group', key });
        }
        buckets.get(key)!.push(asset);
    }

    // Build the group map (sorted newest-first within each bucket)
    const groupMap = new Map<string, AssetGroup>();
    for (const key of keyOrder) {
        const rawTakes = buckets.get(key)!;
        // Sort newest first (stable within the pre-sorted input)
        rawTakes.sort((a, b) => b.createdAt - a.createdAt);
        // Collapse takes that share a contentHash — same bytes, one dot. The
        // ×N badge (takeCount) must count distinct PICTURES, not raw BinAssets.
        const takes = dedupeTakesByContentHash(rawTakes);
        groupMap.set(key, {
            primary: takes[0],
            takes,
            groupKey: key,
            takeCount: takes.length,
        });
    }

    // Interleave groups and derivations in original encounter order
    const result: AssetGroup[] = [];
    const emitted = new Set<string>();

    for (const entry of insertionOrder) {
        if (entry.type === 'derivation') {
            result.push(derivations[entry.index]);
        } else {
            // Only emit a group once (on first encounter)
            if (!emitted.has(entry.key)) {
                emitted.add(entry.key);
                result.push(groupMap.get(entry.key)!);
            }
        }
    }

    return result;
}

/**
 * Given the FULL asset list and one asset id, return the ids of every asset in
 * the same display group (same owner+role bucket) — i.e. all takes of that asset.
 * A derivation (`lineage.modifier`) or an orphan stands alone → returns [assetId].
 *
 * Used so dragging/filing a grouped card moves the WHOLE asset (all its re-rolls),
 * not just the active take — honoring "one home per asset" (SPEC §4a/§4b). Pass the
 * unfiltered list so takes currently sitting in other folders are caught too.
 */
export function groupSiblingIds(assets: BinAsset[], assetId: string): string[] {
    const target = assets.find(a => a.id === assetId);
    if (!target || target.lineage?.modifier) return [assetId];
    const key = `${ownerKey(target)}:${assetRole(target)}`;   // orphan keys embed the id → only ever match self
    const ids = assets
        .filter(a => !a.lineage?.modifier && `${ownerKey(a)}:${assetRole(a)}` === key)
        .map(a => a.id);
    return ids.length ? ids : [assetId];
}

/** Stable empty array */
const EMPTY_GROUPS: AssetGroup[] = [];

/**
 * Honest Bin count: "N items" (tiles the user sees) plus "· M versions" only
 * when M differs from N (M = distinct files across those tiles — i.e. the
 * summed, de-duped takeCount). Plain words, no "takes" jargon — the Bin
 * previously showed a bare number that counted raw takes while the grid
 * showed far fewer tiles ("All Assets 8" with 2 tiles on screen).
 */
export function formatBinCount(items: number, versions: number): string {
    const itemWord = `${items} item${items === 1 ? '' : 's'}`;
    if (versions === items) return itemWord;
    return `${itemWord} · ${versions} version${versions === 1 ? '' : 's'}`;
}

/**
 * #34 — resolve which take of a group is the chosen one.
 *
 * LTX stores this as `activeTakeIndex` on its Asset. We store the take's ID instead
 * (`BinAsset.activeTakeId`, on the group's primary): our takes[] is re-sorted newest-first
 * on every grouping pass, so a saved index silently re-points at a different take as soon
 * as another take lands. An ID doesn't drift.
 *
 * Unset, or pointing at a take that's since been deleted → the newest take.
 */
export function activeTakeIndexOf(primary: BinAsset, takes: BinAsset[] | undefined): number {
    if (!takes || takes.length === 0 || !primary.activeTakeId) return 0;
    const i = takes.findIndex(t => t.id === primary.activeTakeId);
    return i >= 0 ? i : 0;
}
