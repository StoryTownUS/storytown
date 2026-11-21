/* ═══════════════════════════════════════════════════════════════
   bible-mentions — "@Sal" in ANY prompt box → the Story Bible entry, by id.

   A pick from the @ list saves a MentionLink { id, text } beside the box's words, so a
   renamed entry still resolves (the words keep "@Sal", the link keeps the id). A bare
   "@Sal" (typed by hand, or written by the AD) resolves by name through the SAME scanner
   the Storyboard uses (shot-ref-resolver mentionNames / mentionMatchesName).
   An "@Name" that resolves to nothing is reported in `missing` — never silently dropped.
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity } from '@/lib/schema';
import { mentionNames, mentionMatchesName } from '@/lib/shot-ref-resolver';

/** A picked mention: the entry's id + the words written after "@" when it was picked. */
export interface MentionLink { id: string; text: string }

/** The kinds the @ list offers (Characters · Locations · Props). */
export const MENTION_KINDS: ReadonlyArray<BibleEntity['type']> = ['character', 'location', 'object'];

export interface MentionsFound {
    /** Entries the words name, in first-seen order, each once. `text` = the words after "@". */
    found: Array<{ entity: BibleEntity; text: string }>;
    /** "@Name"s that name nothing (removed entry, typo) — shown as a plain warning. */
    missing: string[];
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const atRe = (t: string) => new RegExp(`@${esc(t)}(?![A-Za-z0-9_])`, 'i');

/** Which Bible entries the words name. Links first (by id), then bare "@Name"s by name. */
export function mentionsIn(text: string, links: readonly MentionLink[] | undefined, entities: readonly BibleEntity[]): MentionsFound {
    const found: MentionsFound['found'] = [];
    const missing: string[] = [];
    const byId = new Map(entities.map(e => [e.id, e]));
    let rest = text;
    for (const l of links ?? []) {
        if (!l.text || !atRe(l.text).test(rest)) continue;   // the words no longer carry it → not sent
        rest = rest.replace(new RegExp(atRe(l.text).source, 'gi'), ' ');
        const e = byId.get(l.id);
        if (!e) { if (!missing.includes(l.text)) missing.push(l.text); continue; }
        if (!found.some(f => f.entity.id === e.id)) found.push({ entity: e, text: l.text });
    }
    const pool = entities.filter(e => MENTION_KINDS.includes(e.type));
    for (const m of mentionNames(rest)) {
        // Longest name wins ("Sal" vs "Sally"); a mention naming nothing → missing (its first word).
        const hit = pool.filter(e => mentionMatchesName(m, e.name.toLowerCase()))
            .sort((a, b) => b.name.length - a.name.length)[0];
        if (!hit) { const w = m.split(/\s+/)[0]; if (w && !missing.some(x => x.toLowerCase() === w)) missing.push(w); continue; }
        if (!found.some(f => f.entity.id === hit.id)) found.push({ entity: hit, text: hit.name });
    }
    return { found, missing };
}

const clip = (t: string | undefined, n: number) => { const w = (t ?? '').trim().replace(/\s+/g, ' '); return w.length > n ? `${w.slice(0, n - 1)}…` : w; };

/** What a model reads for an entry: its CURRENT name + its look, and for a character the wardrobe
 *  section of its card ("wearing …") — always, pictures or not. */
export function entryWords(e: BibleEntity): string {
    const look = clip(e.physicalDescription || e.description, 160);
    const wear = e.type === 'character' ? clip(e.wardrobe, 120) : '';
    const parts = [look, wear && `wearing ${wear}`].filter(Boolean);
    return parts.length ? `${e.name} (${parts.join('; ')})` : e.name;
}

/** The words as sent: each named "@Name" → the entry's current name + look (first time),
 *  its name after that (`withLook: false` = the name only — spoken words, music, sound);
 *  every other "@Word" loses its "@" so no model reads a stray "@". */
export function mentionWords(text: string, links: readonly MentionLink[] | undefined, entities: readonly BibleEntity[], withLook = true): string {
    if (!text.includes('@')) return text;
    const { found } = mentionsIn(text, links, entities);
    let out = text;
    for (const { entity, text: t } of found) {
        let first = true;
        out = out.replace(new RegExp(atRe(t).source, 'gi'), () => { const w = first && withLook ? entryWords(entity) : entity.name; first = false; return w; });
    }
    return out.replace(/@([A-Za-z][A-Za-z0-9_-]*)/g, '$1');
}

/** Links whose "@text" is still in the words (drop the rest when the words change). */
export function keepLinks(text: string, links: readonly MentionLink[] | undefined): MentionLink[] {
    return (links ?? []).filter(l => atRe(l.text).test(text));
}

/**
 * The reference PICTURES the words name — each entry's saved picture by MediaKey
 * (bible-canvas `bibleReferenceOf`, the same door "New picture with Sal" uses), then, for a
 * character, the wardrobe picture on its card (`media.wardrobeRef`) — read as data URIs for the
 * request. Also returns the words as sent (name + look + wardrobe) and plain-word warnings
 * (removed entries, entries with no picture yet). THE one function for every run that reads a
 * prompt — pictures (Image tool, canvas tool cards via run-modifier, the AD's generateImage) AND
 * video shots (use-segment-runner) — so wardrobe rides the same way everywhere.
 */
export async function mentionReferenceImages(text: string, links?: readonly MentionLink[]): Promise<{
    words: string;
    refs: Array<{ type: 'character' | 'location' | 'object'; label: string; dataUrl: string; entityId: string; role: 'picture' | 'wardrobe' }>;
    warnings: string[];
}> {
    if (!text.includes('@')) return { words: text, refs: [], warnings: [] };
    const { useProjectStore } = await import('@/stores/project-store');
    const entities = useProjectStore.getState().project?.bibleEntities ?? [];
    const { found, missing } = mentionsIn(text, links, entities);
    const warnings = missing.map(missingWarning);
    const refs: Awaited<ReturnType<typeof mentionReferenceImages>>['refs'] = [];
    if (found.length) {
        const [{ bibleReferenceOf }, { resolveMediaUrl }, { imageUrlToDataUrlForApi }] = await Promise.all([
            import('@/components/vpb/bible-canvas'), import('@/lib/media-url-cache'), import('@/lib/image-utils'),
        ]);
        const type = (e: BibleEntity) => e.type as 'character' | 'location' | 'object';
        for (const { entity } of found) {
            try {
                const r = bibleReferenceOf(entity.id);
                const url = await resolveMediaUrl(r.mediaKey);
                if (!url) warnings.push(`${entity.name}'s picture could not be read — it is not sent.`);
                else refs.push({ type: type(entity), label: entity.name, dataUrl: await imageUrlToDataUrlForApi(url, 1536), entityId: entity.id, role: 'picture' });
            } catch (err) {
                warnings.push(err instanceof Error ? err.message : String(err));
            }
            // The wardrobe section of a character's card: its picture rides right after the character's own.
            const wardrobeKey = entity.type === 'character' ? entity.media?.wardrobeRef : undefined;
            if (wardrobeKey) {
                try {
                    const url = await resolveMediaUrl(wardrobeKey);
                    if (!url) warnings.push(`${entity.name}'s wardrobe picture could not be read — only the words "wearing …" are sent.`);
                    else refs.push({ type: type(entity), label: `${entity.name} — wardrobe`, dataUrl: await imageUrlToDataUrlForApi(url, 1536), entityId: entity.id, role: 'wardrobe' });
                } catch (err) {
                    warnings.push(`${entity.name}'s wardrobe picture: ${err instanceof Error ? err.message : String(err)}`);
                }
            }
        }
    }
    return { words: mentionWords(text, links, entities), refs, warnings };
}

export const missingWarning = (name: string) => `"@${name}" is not in the Story Bible (removed or renamed) — nothing is sent for it.`;

/** A wired Story Bible card whose entry is gone (canvas cables, Job 4) — said on the cable's target, never dropped silently. */
export const WIRED_GONE_WARNING = 'A Story Bible card wired in here points to an entry that was removed from the Story Bible — nothing is sent for it.';

/**
 * Job 4 (2026-11-09) — ONE action, two doors: a Story Bible card WIRED into a picture tool / shot goes along EXACTLY as
 * an @mention. Each wired entry id the words don't already name becomes "@Name" + a MentionLink by id (the @ list's own
 * pick), so mentionReferenceImages / mentionWords / videoReferencePlan read ONE list — wired and @-mentioned never twice.
 * The name is read now (a rename follows); an id with no entry → `warnings` (plain words, nothing sent).
 */
export function withWiredEntries(text: string, links: readonly MentionLink[] | undefined, ids: readonly string[], entities: readonly BibleEntity[]): { text: string; links: MentionLink[]; warnings: string[] } {
    const named = new Set(mentionsIn(text, links, entities).found.map(f => f.entity.id));
    const out: MentionLink[] = [...(links ?? [])];
    const warnings: string[] = [];
    let words = text;
    for (const id of ids) {
        const e = entities.find(x => x.id === id);
        if (!e) { if (!warnings.includes(WIRED_GONE_WARNING)) warnings.push(WIRED_GONE_WARNING); continue; }
        if (named.has(id)) continue;
        named.add(id);
        words = `${words.trimEnd()}${words.trim() ? ' ' : ''}@${e.name}`;
        out.push({ id, text: e.name });
    }
    return { text: words, links: out, warnings };
}

/* ─── REFERENCE PICTURES (owner 2026-11-13): a reference with NO picture is said plainly and NEVER sent. ─── */

/** THE picture of an entry, or the plain line that it has none. bible-canvas `bibleReferenceOf` reads THIS rule
 *  (`media.imageRef`) — never a second copy of it. */
export function referencePictureOf(e: Pick<BibleEntity, 'name' | 'media'>): { mediaKey: string } | { none: string } {
    const key = e.media?.imageRef;
    return key ? { mediaKey: key } : { none: `${e.name} has no picture yet — make its picture in the Story Bible first.` };
}

/** Reference pictures picked by id (Make box slot, a wired Bible card) that have NO picture — the entries, by id. */
export function refsWithoutPicture(ids: readonly string[], entities: readonly BibleEntity[]): BibleEntity[] {
    return ids.map((id) => entities.find((e) => e.id === id))
        .filter((e): e is BibleEntity => !!e && 'none' in referencePictureOf(e));
}

/** The ONE refusal line when any picked/wired reference has no picture (owner 2026-11-13 follow-up):
 *  "Diner Regulars has no picture yet — take it out (×) or Make its picture." — else null. A gone id is not this line
 *  (WIRED_GONE_WARNING says it). Card, AD and Make box doors all call this before any run. */
export function refsWithoutPictureLine(ids: readonly string[], entities: readonly BibleEntity[]): string | null {
    const names = refsWithoutPicture(ids, entities).map((e) => e.name);
    if (!names.length) return null;
    return names.length === 1
        ? `${names[0]} has no picture yet — take it out (×) or Make its picture.`
        : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} have no picture yet — take them out (×) or make their pictures.`;
}

/** Typed "@Name"s in the WORDS (not reference pictures): what the run will say, said BEFORE Generate — a name that
 *  names nothing, an entry with no picture (its name + look still go in the words). */
export function mentionWarnings(text: string, links: readonly MentionLink[] | undefined, entities: readonly BibleEntity[]): string[] {
    if (!text.includes('@')) return [];
    const { found, missing } = mentionsIn(text, links, entities);
    return [
        ...missing.map(missingWarning),
        ...found.filter((f) => 'none' in referencePictureOf(f.entity)).map((f) => `${f.entity.name} has no picture yet — only the words are sent for it, no picture.`),
    ];
}
