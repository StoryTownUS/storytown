/* ═══════════════════════════════════════════════════════════════
   Assistant Director — Story Bible tools (the quick-piece order)
   ───────────────────────────────────────────────────────────────
   the owner, 2026-10-15: "in order to have a consistent storyboard you
   need the characters, the locations, the props. The constraints are what
   make the result better." So a quick piece goes:

     Idea → Look → Story Bible cards → their pictures → Storyboard → Shots

   • setLookPreset    — pick the film look first (every picture shares it)
   • addBibleCards    — a card for each character / location / prop
   • makeBiblePicture — the card's picture: generate · redo · change · surprise
                        (the SAME call + save as the Bible's own Generate —
                        the picture IS the card's picture, one place per fact)
   • bibleStatus      — which cards still need a picture (free look)
   ═══════════════════════════════════════════════════════════════ */

import { loraLines, projectLoras } from '@/lib/project-lora';
import { entityNameKey, findEntryByName, findBibleCard } from '@/lib/entity-name-key';
import { jobTurns } from '@/stores/ad-conversation-store';
import { ENGINE_PARAM } from './ad-picture-tools';
import type { ADTool, ADToolResult } from './ad-types';
import { useProjectStore } from '@/stores/project-store';
import { ensureStoryConcept, dropBlankBibleCard } from '@/lib/ensure-story-concept';
import { LOOK_PRESETS, DEFAULT_VISUAL_STYLE } from '@/lib/imageTypes';
import { setLookStyle } from '@/lib/bible-look';
import { ASPECTS } from '@/lib/aspect-options';
import type { BibleEntity, BibleEntityType } from '@/lib/schema';
import * as bibleActions from '@/lib/bible-actions';
import { offScreenKinds } from '@/lib/character-kind';
import type { EntryWords } from '@/lib/bible-actions';

const ok = (message: string, data?: unknown): ADToolResult => ({ ok: true, message, data });
const fail = (message: string): ADToolResult => ({ ok: false, message });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The cards a quick piece depends on: characters, locations, props. */
export function storyCards(): BibleEntity[] {
    return (useProjectStore.getState().project?.bibleEntities ?? []).filter(isStoryCard);
}
/** A real story card — not the blank "Untitled Scene" placeholder a new project carries. */
export function isStoryCard(e: BibleEntity): boolean {
    if (!(e.type === 'character' || e.type === 'location' || e.type === 'object')) return false;
    // (the app quietly gives it a one-word description like "interior", so judge by name + no picture)
    const desc = String(e.description ?? '').trim();
    const blank = /^untitled( scene)?$/i.test((e.name ?? '').trim()) && desc.split(/\s+/).length <= 1 && !e.imageUrl && !e.media?.imageRef;
    return !blank;
}
const hasPicture = (e: BibleEntity) => !!(e.media?.imageRef || (e.imageUrl && !e.imageUrl.startsWith('blob:')) || e.imageUrl);
/** Cards that still need a picture. KR-6 (Klotho 2026-11-17): a voice-only / mentioned-only person never does (no face);
 *  a person seen only in a photo still does (the photo needs a face). */
export function cardsMissingPictures(): BibleEntity[] {
    const cards = storyCards();
    const off = offScreenKinds(cards, useProjectStore.getState().project?.scenes);
    return cards.filter((e) => !hasPicture(e) && (off.get(e.id) ?? 'photo') === 'photo');
}
const kindWord = (t: BibleEntityType) => (t === 'object' ? 'prop' : t);

/** G1 (Klotho rerun 3): the Story Bible card a call names — `card` (its name as the director says it, or its id), else
 *  the old `cardId`. THE one finder (entity-name-key findBibleCard); throws its plain refusal (names, never ids). */
export function bibleCardOf(args: Record<string, unknown>, kinds?: readonly string[]): BibleEntity {
    const ref = [args.card, args.cardId, args.character, args.entry].find((v) => v != null && String(v).trim() !== '');
    const r = findBibleCard(useProjectStore.getState().project?.bibleEntities ?? [], ref, kinds ? { kinds } : {});
    if ('refusal' in r) throw new Error(r.refusal);
    return r.entry;
}
const refusalOf = (fn: () => unknown): string | null => { try { fn(); return null; } catch (e) { return e instanceof Error ? e.message : String(e); } };

/** KR3-2 (Klotho rerun 3) + KR5-2 (rerun 5): the paid look runs only when the director's LAST message asks to look
 *  at / compare ALL the pictures TOGETHER ("look at all", "compare all", "review every picture", "check how they
 *  match", "do they cut together?"). A look word alone is not enough: "Check the Story Bible itself: which cards still
 *  need a picture?" is the free list. No director message (an app-run call) → the guard stands aside. */
export const ASKS_TO_LOOK = /\b(?:look|looks|looking|check|checking|review|reviewing|compare|comparing|see)\b/i;
const ALL_TOGETHER = /\b(?:all|every|each|together|side by side|match|matches|matching|consistent|fit)\b/i;
const TOGETHER_ONLY = /\b(?:together|side by side|match|matches|matching|consistent|compare|comparing)\b/i;
const NEEDS_LIST = /\b(?:need|needs|needing|missing|without|lack|lacks|left)\b/i;
export function asksToLookTogether(words: string): boolean {
    if (/\bcut together\b/i.test(words)) return true;
    if (!ASKS_TO_LOOK.test(words) || !ALL_TOGETHER.test(words)) return false;
    return !NEEDS_LIST.test(words) || TOGETHER_ONLY.test(words); // "check which cards all need a picture" = the list
}
export function lookWasAsked(): boolean {
    const last = [...jobTurns()].reverse().find((t) => t.role === 'user' && !t.hidden && !t.step);
    return !last || asksToLookTogether(last.content);
}
const paidLook = (args: Record<string, unknown> | undefined) => args?.lookAtAll === true && lookWasAsked();

/* ─── setFrameShape ─── */

/** The Storyboard format menu's list (aspect-options ASPECTS) — the same words, never a copy (storyboard-doors-1). */
export const FRAME_SHAPES = ASPECTS.map((a) => a.label);

export const setFrameShape: ADTool = {
    key: 'setFrameShape',
    area: 'storyboard',
    label: 'Set the frame shape',
    description:
        `Set the frame shape for every picture in the project: one of ${FRAME_SHAPES.join(', ')} (Auto = same shape as now). ` +
        "It is the SAME setting as the storyboard's format menu. Ask the director early (16:9 for widescreen, 9:16 for phone, 1:1 square). " +
        "Saying \"locked: 16:9\" is not enough — set it. Free and reversible.",
    classification: 'reversible',
    params: [{ id: 'shape', type: 'string', required: true, description: `One of ${FRAME_SHAPES.join(', ')}.` }],
    run: async (args) => {
        const said = String(args.shape ?? '').trim().toLowerCase();
        const pick = ASPECTS.find((a) => a.v === said || a.label.toLowerCase() === said);
        if (!pick) return fail(`Pick one of ${FRAME_SHAPES.join(', ')}.`);
        const { useOutputAspect } = await import('@/stores/output-aspect-store');
        useOutputAspect.getState().setAspect(pick.v === 'auto' ? null : pick.v); // the menu's own write (RenderSettings AspectSelect)
        const st = useProjectStore.getState();
        if (st.project && pick.v !== 'auto') st.setVisualStyle({ ...(st.project.visualStyle ?? DEFAULT_VISUAL_STYLE), aspectRatio: pick.v as never });
        return ok(`Frame shape set to ${pick.label} for every picture.`, { shape: pick.v });
    },
};

/* ─── setCastTier ─── */

export const setCastTier: ADTool = {
    key: 'setCastTier',
    area: 'bible',
    label: 'Set who a person is in the film',
    description:
        "Set a Story Bible person's tier: principal (the scene is about them), supporting (a speaking part) or " +
        'background (a silent extra — placed behind the action, never a single or a close-up). The SAME as right-clicking ' +
        "the card → Principal / Supporting / Background. Unset = the script's guess (speaks → principal, silent → " +
        'background). A crowd is not a tier — it is a background group. Several at once: pass names (a list) — the ' +
        "SAME move as picking names in the Bible's Cast panel. Free and reversible.",
    classification: 'reversible',
    params: [
        { id: 'name', type: 'string', required: false, description: "One person's name as on their Bible card (or their id)." },
        { id: 'names', type: 'string', required: false, description: 'Several people at once: a list of names (or a comma list).' },
        { id: 'tier', type: 'string', required: true, description: 'principal, supporting or background.' },
    ],
    run: async (args) => {
        const tier = String(args.tier ?? '').trim().toLowerCase();
        const { CAST_TIER_WORDS, CAST_TIERS } = await import('@/lib/background-cast');
        if (!(CAST_TIERS as readonly string[]).includes(tier)) return fail('Pick Principal, Supporting or Background.');
        const asked: string[] = (Array.isArray(args.names) ? args.names.map(String)
            : args.names != null && args.names !== '' ? String(args.names).split(',')
                : args.name != null && args.name !== '' ? [String(args.name)] : []).map((s) => s.trim()).filter(Boolean);
        if (asked.length === 0) return fail('Say who: a name (or names, a list).');
        const people = (useProjectStore.getState().project?.bibleEntities ?? []).filter((e) => e.type === 'character');
        const find = (n: string) => people.find((x) => (x.name ?? '').trim().toLowerCase() === n.toLowerCase()) ?? people.find((x) => x.id === n);
        const ids = asked.map((n) => find(n)?.id ?? n); // an unknown name goes in as-is: setCastTier reports it
        if (asked.length === 1 && !find(asked[0])) {
            return fail(`There is no "${asked[0]}" in the Story Bible. People: ${people.map((x) => x.name).join(', ') || 'none'}.`);
        }
        const { moveCast, moveReport } = await import('@/components/bible/cast-folders');
        const r = moveCast(ids, tier as never);
        const nameOf = (id: string) => people.find((x) => x.id === id)?.name ?? id;
        const word = CAST_TIER_WORDS[tier as keyof typeof CAST_TIER_WORDS];
        if (r.failed.length) {
            return asked.length === 1 ? fail(r.failed[0].reason) : { ok: false, message: moveReport(r, nameOf), data: { tier, ...r } };
        }
        return ok(`${r.moved.map(nameOf).join(', ')} ${r.moved.length === 1 ? 'is' : 'are'} now ${word}.`, { tier, ids: r.moved, ...(r.moved.length === 1 ? { id: r.moved[0] } : {}) });
    },
};

/* ─── showCastTiers ─── */

export const showCastTiers: ADTool = {
    key: 'showCastTiers',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'bible',
    label: 'Show or hide people by tier in the Story Bible',
    description:
        'Choose which people the Story Bible shows: any of principal, supporting, background. A VIEW only — no card ' +
        'changes. The SAME as the Bible arrange menu → Show. Pass all three (or none) to show everyone.',
    classification: 'reversible',
    params: [{ id: 'show', type: 'string', required: true, description: 'Comma list, e.g. "principal,supporting". Empty = everyone.' }],
    run: async (args) => {
        const { CAST_TIERS, CAST_TIER_WORDS } = await import('@/lib/background-cast');
        const { useBibleViewStore } = await import('@/stores/bible-view-store');
        const want = String(args.show ?? '').toLowerCase().split(/[,\s]+/).filter(Boolean);
        const bad = want.filter((w) => !(CAST_TIERS as readonly string[]).includes(w));
        if (bad.length) return fail(`"${bad.join(', ')}" is not a tier. Use principal, supporting or background.`);
        const show = want.length ? want : [...CAST_TIERS];
        const before = [...useBibleViewStore.getState().hiddenTiers];
        useBibleViewStore.getState().setHiddenTiers(CAST_TIERS.filter((t) => !show.includes(t)));
        const hidden = useBibleViewStore.getState().hiddenTiers;
        // H-RUN-18: one call is the whole job — the reply says it is done so the AD does not run it again.
        const was = before.join(',') === hidden.join(',') ? ' (it already was — nothing to change)' : '';
        // H-RT-2 (2026-11-13): read back WHO the page shows now (the page's own rule, bibleCardList) — a background
        // GROUP card has no tier and stays on the page, so "only the principal cast" was false while it showed.
        const people = (await bibleCardList(storyCards().filter((e) => e.type === 'character'))).cards;
        const names = (pred: (c: Record<string, unknown>) => boolean) => people.filter(pred).map((c) => String(c.name));
        const onPage = names((c) => c.shown === true), off = names((c) => c.shown === false);
        const groups = names((c) => c.shown === true && c.kind === 'background group');
        const seen = ` On the page now: ${onPage.join(', ') || 'no people'}${off.length ? `; hidden: ${off.join(', ')}` : ''}.` +
            (groups.length && hidden.length ? ` ${groups.join(', ')} ${groups.length === 1 ? 'is a background group' : 'are background groups'} — a group has no tier, so the Show menu never hides it.` : '');
        return ok((hidden.length ? `Done: the Story Bible shows ${show.map((t) => CAST_TIER_WORDS[t as keyof typeof CAST_TIER_WORDS]).join(' + ')}; ${hidden.map((t) => CAST_TIER_WORDS[t]).join(' + ')} hidden` : 'Done: the Story Bible shows everyone')
            + `${was}.${seen} This view is set — no need to run it again.`, { hidden, shown: onPage, hiddenNames: off });
    },
};

/* ─── setLookPreset ─── */

export const setLookPreset: ADTool = {
    key: 'setLookPreset',
    area: 'bible',
    label: 'Pick the film look',
    description:
        'Set the film look for the whole project BEFORE any picture is made, so every Bible picture and shot ' +
        `shares it. presetId = one of: ${LOOK_PRESETS.map((l) => `${l.id} (${l.label} — ${l.note})`).join('; ')}. ` +
        'Offer two or three that fit the idea and let the director pick. Free and reversible.',
    classification: 'reversible',
    params: [{ id: 'presetId', type: 'string', required: true, description: 'The look id from the list.' }],
    run: (args) => {
        const preset = LOOK_PRESETS.find((l) => l.id === String(args.presetId ?? '').trim());
        if (!preset) return fail(`I don't know that look. Pick one of: ${LOOK_PRESETS.map((l) => l.label).join(', ')}.`);
        // bible-page: the SAME write as the Mood Board's Start From tile (lib/bible-look setLookStyle — reads it back, throws).
        try { setLookStyle(preset.style); } catch (e) { return fail(e instanceof Error ? e.message : String(e)); }
        return ok(`Film look set to "${preset.label}" (${preset.note}).`, { look: preset.id });
    },
};

/* ─── addBibleCards ─── */

interface CardIn { name: string; looks?: string; wardrobe?: string; age?: string; gender?: string; personality?: string; description?: string; location?: string; replace?: boolean }

/** The import's one-word stand-in for a location ("interior" / "exterior") — not the director's words, so it counts as empty. */
const isPlaceholderWords = (v: unknown) => typeof v === 'string' && /^(int|ext|interior|exterior|int\/ext|i\/e)\.?$/i.test(v.trim());

export const addBibleCards: ADTool = {
    key: 'addBibleCards',
    area: 'bible',
    label: 'Add Story Bible cards',
    description:
        'Create the Story Bible cards a quick piece needs — BEFORE any storyboard. One card for each character, ' +
        'location and story prop. Props: only things the story actually uses (the croissant that gets stolen), not ' +
        'every object in the room; clothing belongs to the character as wardrobe, not as a prop. Reuses a card with ' +
        'the same name. `cards` = { characters?:[{name, looks(how they LOOK: species, age, face, hair, build — be ' +
        'specific), wardrobe?, age?, gender?, personality?}], locations?:[{name, description(what it looks like, time ' +
        'of day, light)}], props?:[{name, description(what it looks like), location?(the location NAME it lives in — ' +
        'set it whenever the prop sits on or interacts with that place; leave it out only for things the character ' +
        'brings)}] }. Any card may carry replace:true — then the words you give REPLACE what the card already says ' +
        '(same as the director retyping them on the card); use it only when the director asks to change a card\'s words. ' +
        'Without replace, an existing card keeps its own words and the reply says so. ' +
        'Free — no pictures yet. Picture order after this: LOCATIONS first, then props, then characters.',
    classification: 'reversible',
    // ask first (owner: the AD asks before editing): replace:true overwrites the director's own card words.
    // Adding new cards / filling empty fields never asks; only a replace does (same shape as pickRoom).
    destroys: (args) => {
        const c = (args.cards ?? {}) as Record<string, unknown>
        const list = (['characters', 'locations', 'props'] as const)
            .flatMap((k) => (Array.isArray(c[k]) ? (c[k] as Array<{ name?: unknown; replace?: unknown }>) : []))
        // 2026-11-09 (AD made Lena, then asked to "replace" her empty words): ask only when a card ALREADY has
        // real words of its own — a new name or an empty card has nothing to lose.
        const entries = (useProjectStore.getState().project?.bibleEntities ?? []).filter((e) => e.type !== 'lora')
        const hasWords = (name: unknown) => entries.some((e) => !!entityNameKey(e.type, String(name ?? '')) && entityNameKey(e.type, e.name) === entityNameKey(e.type, String(name ?? ''))
            && [...Object.values(bibleActions.entryWords(e)), e.age, e.gender].some((v) => typeof v === 'string' && v.trim() && !isPlaceholderWords(v)))
        const names = list.filter((x) => x && x.replace === true && hasWords(x.name)).map((x) => String(x.name ?? 'a card'))
        return names.length ? `Replace the words on ${names.join(', ')} with new words? (Ctrl+Z brings them back.)` : null
    },
    params: [{ id: 'cards', type: 'object', required: true, description: 'The cards (see description).' }],
    run: (args) => {
        const c = (args.cards ?? {}) as { characters?: CardIn[]; locations?: CardIn[]; props?: CardIn[] };
        const st = useProjectStore.getState();
        if (!st.project) return fail('No project is open.');
        // The Bible page opens on the project's story — make sure there is one, or the cards are invisible.
        ensureStoryConcept();
        const made: string[] = []; const reused: string[] = []; const rewritten: string[] = []; const keptOwn: string[] = [];
        // One Story Bible: every write goes through the Story Bible's own actions (bible-actions createEntry /
        // writeEntry) — a look lands in the entry's look paragraph and wardrobe, where the picture maker reads them.
        const upsert = (type: BibleEntityType, card: CardIn, words: EntryWords, facts: Partial<BibleEntity> = {}) => {
            const name = String(card?.name ?? '').trim();
            if (!name) return;
            const s = useProjectStore.getState();
            const found = findEntryByName(s.project!.bibleEntities, type, name);   // ONE NAME RULE
            if (!found) {
                const e = bibleActions.createEntry(type, name, words, facts);
                made.push(`${kindWord(type)} ${e.name}`);
                return;
            }
            // Fill only what's empty — never overwrite what the director wrote — unless asked to replace.
            // The import's one-word placeholder ("interior") is not the director's words: it counts as empty.
            const have = bibleActions.entryWords(found);
            const fill: EntryWords = {}; let kept = false;
            for (const [k, v] of Object.entries(words) as [keyof EntryWords, string | undefined][]) {
                if (!v?.trim()) continue;
                const cur = have[k];
                if (card.replace || !cur.trim() || isPlaceholderWords(cur)) fill[k] = v;
                else if (cur.trim() !== v.trim()) kept = true;
            }
            const factFill = Object.fromEntries(Object.entries(facts).filter(([k, v]) => v && (card.replace || !(found as unknown as Record<string, unknown>)[k])));
            if (Object.keys(factFill).length) bibleActions.setEntryFacts(found.id, factFill);
            if (Object.keys(fill).length) bibleActions.writeEntry(found.id, fill);
            const wrote = Object.keys(fill).length + Object.keys(factFill).length > 0;
            if (card.replace && wrote) rewritten.push(name);
            else if (kept) keptOwn.push(name);
            else reused.push(name);
        };
        for (const ch of c.characters ?? []) upsert('character', ch,
            { look: ch.looks?.trim() || undefined, wardrobe: ch.wardrobe?.trim() || undefined, innerLife: ch.personality?.trim() || undefined },
            { age: ch.age?.trim() || undefined, gender: ch.gender?.trim() || undefined });
        for (const l of c.locations ?? []) upsert('location', l, { look: l.description?.trim() || undefined });
        for (const pr of c.props ?? []) {
            const home = pr.location?.trim()
                ? findEntryByName(useProjectStore.getState().project!.bibleEntities, 'location', pr.location!.trim())
                : undefined;
            upsert('object', pr, { look: pr.description?.trim() || undefined }, home ? { homeLocationId: home.id } : {});
        }
        if (!made.length && !reused.length && !rewritten.length && !keptOwn.length) return fail('No cards to add — give me at least one name.');
        dropBlankBibleCard(isStoryCard);
        const missing = cardsMissingPictures().map((e) => ({ id: e.id, name: e.name, kind: kindWord(e.type) }));
        return ok(
            (made.length ? `Added ${made.join(', ')} to the Story Bible.` : '') + (reused.length ? ` Already there: ${reused.join(', ')}.` : '') +
            (rewritten.length ? ` New words on: ${rewritten.join(', ')}.` : '') +
            (keptOwn.length ? ` KEPT their own words (yours were NOT written): ${keptOwn.join(', ')} — send again with replace:true to change them.` : ''),
            { cards: storyCards().map((e) => ({ id: e.id, name: e.name, kind: kindWord(e.type), hasPicture: hasPicture(e) })), needPictures: missing, showCards: true },
        );
    },
};

/* ─── makeBiblePicture ─── */

/** AD-FIX H3 (KR4-11): the `size` asked on a Bible picture, on the engine this call runs, for the card's own shape —
 *  the ONE size function makeShotPicture uses (picture-cell). null = no size asked (the usual size). */
export async function bibleAskedSize(args: Record<string, unknown>) {
    const asked = typeof args.size === 'string' && args.size.trim() ? args.size.trim() : '';
    if (!asked) return null;
    const card = bibleCardOf(args);
    const [{ BIBLE_PICTURE_ASPECT }, pc] = await Promise.all([import('@/lib/resolution-floor'), import('@/lib/image-tools/picture-cell')]);
    const cell = pc.pictureCell('text-to-image', args.engine ? String(args.engine) : undefined, {}, 'Story Bible picture');
    if ('error' in cell) return { error: cell.error };
    const kind = card.type === 'location' || card.type === 'object' ? card.type : 'character';
    return pc.biblePictureSize(cell.engine, BIBLE_PICTURE_ASPECT[kind], asked);
}

export const makeBiblePicture: ADTool = {
    key: 'makeBiblePicture',
    area: 'bible',
    label: "Make a Bible card's picture",
    description:
        "Make the reference picture for ONE Story Bible card: `card` = its NAME as the director says it (\"the Conductor\", " +
        "\"ORCHESTRA\", \"the hall\") — or its id. Every shot " +
        "copies this picture, so it comes first. mode: 'generate' (first take) | 'redo' (fresh take) | 'change' " +
        "(keep it, apply `note`) | 'surprise' (bold different take). The picture is built from the CARD (age, look, wardrobe); a " +
        "`note` may only ADD what the card leaves empty — one that contradicts the card (age, gender, hair / eye colour) is refused " +
        "with nothing made: change the card first (addBibleCards replace:true). A size the director asks for goes in `size` (\"smallest\", \"largest\", " +
        "\"1K\", \"2K\", \"4K\" or pixels) — the engine's real size, or a plain refusal naming what it can make. The picture lands on the card in the Story Bible. Spends, so it asks first.",
    classification: 'costly',
    params: [
        { id: 'card', type: 'string', required: false, description: 'The card: its name as the director says it (any case), or its id. Several cards fit → refused with their names.' },
        { id: 'cardId', type: 'string', required: false, description: 'Older name for `card` (an id or a name) — still accepted.' },
        { id: 'mode', type: 'string', required: false, description: "generate | redo | change | surprise (default generate)." },
        { id: 'note', type: 'string', required: false, description: "For 'change': what to change." },
        { id: 'size', type: 'string', required: false, description: 'Only when the director asked for a size: "smallest", "largest", "1K", "2K", "4K" or pixels like "1584x672". Left out = the usual size.' },
        ENGINE_PARAM,
    ],
    argAliases: { entry: 'card', name: 'card', character: 'card', resolution: 'size', pictureSize: 'size' },
    // G1: an unknown / unclear card is refused BEFORE any ask card, with the real names. H3: a size the engine can't make too.
    precheck: async (args) => {
        const bad = refusalOf(() => bibleCardOf(args));
        if (bad) return bad;
        const s = await bibleAskedSize(args);
        return s && 'error' in s ? s.error : null;
    },
    ask: (args) => {
        let name = 'this card';
        let warn: string | null = null;
        try { const c = bibleCardOf(args); name = c.name; warn = bibleActions.noLookYet(c); } catch { /* precheck already refused it */ }
        const mode = String(args.mode ?? 'generate');
        if (mode === 'redo') return `Make a fresh picture for ${name}?`;
        if (mode === 'change') return `Change ${name}'s picture: ${String(args.note ?? '').trim()}?`;
        if (mode === 'surprise') return `Try a surprise take on ${name}?`;
        return `Make the picture for ${name}? Every shot will copy it.${warn ? ` ${warn}` : ''}`;
    },
    run: async (args) => {
        const { makeBibleCardPicture } = await import('@/lib/bible-picture');
        const mode = (['generate', 'redo', 'change', 'surprise'].includes(String(args.mode)) ? String(args.mode) : 'generate') as 'generate' | 'redo' | 'change' | 'surprise';
        let card: BibleEntity;
        try { card = bibleCardOf(args); } catch (e) { return fail(e instanceof Error ? e.message : String(e)); }
        const sized = await bibleAskedSize(args);
        if (sized && 'error' in sized) return fail(sized.error);
        const r = await makeBibleCardPicture(card.id, mode, args.note ? String(args.note) : undefined, args.engine ? String(args.engine) : undefined, sized?.resolution);
        const missing = cardsMissingPictures().map((e) => e.name);
        // Automatic continuity (the owner, 2026-10-15): once the whole set has pictures — and again
        // after any later change — LOOK at them together and report what won't cut together.
        let continuity: { message: string; issues: unknown[] } | undefined;
        if (r.ok && missing.length === 0 && storyCards().length > 1) {
            const { checkBibleContinuity, autoLine } = await import('./ad-continuity');
            const c = await checkBibleContinuity({ auto: true });
            continuity = { ...c, message: autoLine(c) };
        }
        return { ok: r.ok, message: r.message + (r.ok && missing.length ? ` (${missing.length} other card${missing.length === 1 ? ' has' : 's have'} no picture yet — only make them if the director asks.)` : r.ok ? ' Every card has its picture.' : '') + (continuity?.message ? ` ${continuity.message}` : ''),
            data: { cardId: card.id, showCards: true, stillNeedPictures: missing, ...(continuity ? { continuity: continuity.issues } : {}) } }; // ad-ask-not-retry FIX 2: what is left = information, never an order
    },
};

/* ─── bibleStatus ─── */

export const bibleStatus: ADTool = {
    key: 'bibleStatus',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'bible',
    label: 'Check the Story Bible',
    description: 'Free look at the Story Bible cards (characters, locations, props) and which still need a picture — "what still needs a picture?" / "which cards still need a picture?" = this, with NO lookAtAll. entry=<name> reads ONE entry back in full (its exact words now), its picture versions (v1, v2 …, which one the card shows) and which shots used which version ("what used Leo\'s coat?"). Each character line says its voice ("voice Brian" / "no voice yet") — "does X have a voice?" = this. When cards still need a picture, say which and END the reply with the question which to make (or none) — never make one they did not ask for.',
    classification: 'reversible',
    params: [
        { id: 'lookAtAll', type: 'boolean', required: false, description: 'true (the boolean) ONLY when the director says to LOOK AT / CHECK / REVIEW / COMPARE ALL the Story Bible pictures together ("look at all the pictures", "do they cut together?"). A PAID look by your AI brain — the director gets an ask card first. It runs on the cards that HAVE a picture (two or more) — cards with no picture never block it; the reply names them. There is NO "the set must be complete" rule: when the director asks to look, call it. Leave it out for every other question (reading the Bible, a list, which cards need a picture, before making a picture) — bibleStatus alone is free and lists them. Any value but true = the free list. When the director\'s last message does not ask to look at ALL the pictures TOGETHER (a plain "check which cards need a picture" does not), true is ignored and the free list comes back.' },
        { id: 'entry', type: 'string', required: false, description: 'One entry\'s name as the director says it ("the Conductor", "Voice Over") or its id: read that Story Bible entry back IN FULL (look, wardrobe, inner life, tier, facts) — exactly what it says now.' },
    ],
    // H-RT-26: the look is the one PAID option — it goes through the ask card like every other spend.
    // KR-5 (Klotho 2026-11-17): only the boolean true is the paid look — "yes", "characters", "true" were six unasked pay cards.
    argAliases: { card: 'entry', cardId: 'entry', name: 'entry' },
    paidWhen: (args) => paidLook(args),
    ask: (args) => (paidLook(args) ? 'Look at every Story Bible picture together and say what will not cut together?' : ''),
    run: async (args) => {
        // H-RUN-108: the full words of ONE entry, read from the Story Bible itself — never a guess.
        if (args?.entry) {
            const lora = findBibleCard(projectLoras(useProjectStore.getState().project), args.entry, { kinds: ['lora'] });
            if ('entry' in lora) return ok(`Project LoRA:\n${loraLines({ bibleEntities: [lora.entry], scenes: useProjectStore.getState().project?.scenes ?? [] }).join('\n')}`, { entry: String(args.entry), lora: lora.entry.id });
            try {
                // BIBLE CARD VERSIONS (2026-11-26): + its picture versions and which shots used which (lib/bible-versions usedIn).
                const words = bibleActions.readBibleEntry(String(args.entry)) + '.';
                const p = useProjectStore.getState().project;
                const e = bibleCardOf({ card: args.entry });
                const { versionsReport } = await import('@/lib/bible-versions');
                return ok(`${words}${p ? ` ${versionsReport(p, e.id)}` : ''}`, { entry: String(args.entry) });
            }
            catch (e) { return fail(e instanceof Error ? e.message : String(e)); }
        }
        const cards = storyCards();
        const missing = cardsMissingPictures();
        const list = await bibleCardList(cards);
        // Project LoRAs (owner 2026-11-19): the Story Bible's LoRAs group — trained files, not story cards, never need a picture.
        const loras = loraLines(useProjectStore.getState().project);
        if (loras.length) list.text += `\nProject LoRAs (the Story Bible's LoRAs group — trained, not story cards):\n${loras.join('\n')}`;
        // KR3-2: lookAtAll the director did not ask for (no look / check / review words) → the free list, said so.
        const unasked = args?.lookAtAll === true && !lookWasAsked()
            ? ' (The paid look at all the pictures did NOT run — the director asked for the list, not a look. This is the free list.)' : '';
        if (unasked) args = { ...args, lookAtAll: undefined };
        if (args?.lookAtAll === true) {
            // LOOK at every Bible picture together (the same eye that runs after a set is made).
            // H-RUN-17 (2026-11-13): the look ALSO carries every card's picture + shown/hidden state ("which cards have
            // no picture?" was answered "the check didn't name them"). H-RT-16: only the AD's call runs this (the
            // app's word-triggered look step is gone).
            const { checkBibleContinuity } = await import('./ad-continuity');
            const v = await checkBibleContinuity();
            return { ok: v.ok, message: `${v.message}${list.text}`, data: { look: true, showCards: true, continuity: v.issues, cards: list.cards, ...list.hidden } };
        }
        // FIX P1 (KC11-5): the fact (the director's step row: `say`) and the AD-only hint (how to answer) are split — the
        // step row never prints "Ask the director … End your reply with …".
        const fact = cards.length === 0 ? 'The Story Bible is empty.'
            : missing.length === 0 ? `Every card that needs a picture has one (${plural(cards.length, 'card')}; voice-only and mentioned-only people need none). The Bible is full — the storyboard can proceed.`
            : `${missing.length} of ${cards.length} cards still need a picture: ${missing.map((c) => `${c.name} (${list.cards.find((x) => x.id === c.id)?.shown === false ? 'hidden' : 'shown'})`).join(', ')}. Each shot's picture is built from these.`;
        const hint = missing.length && cards.length ? ` Ask the director which to make — a picture is made only when they ask for it. End your reply with: "Which should I make — ${missing.map((c) => c.name).join(', ')}, or none?"` : '';
        return { ...ok(fact + hint + list.text + unasked, { cards: list.cards, showCards: true, ...list.hidden }), ...(hint ? { say: fact + list.text + unasked } : {}) };
    },
};

/** AD-FIX L1 (KC7-2/KC7-7): a person's voice as the card's Voice row holds it — "does the conductor have a voice?" is
 *  answered from this read. A background group / non-person has no voice row. */
export const voiceWords = (e: BibleEntity): string => (e.type !== 'character' ? '' : e.voice?.id ? `, voice ${e.voice.id}` : ', no voice yet');

/** H-RUN-17: every Story Bible card with its picture state AND whether the Story Bible page shows it right now —
 *  the page's own rule (BibleStudio isHiddenByTier): a person is hidden when their tier is in the Show menu's
 *  hidden list; a background GROUP card has no tier, so it is always shown. Words = the entry's own (entryWords). */
export async function bibleCardList(cards: readonly BibleEntity[]): Promise<{ text: string; cards: Array<Record<string, unknown>>; hidden: { hiddenTiers?: string[] } }> {
    const { castTierOf, speakingNames, isBackgroundGroup } = await import('@/lib/background-cast');
    const { useScreenplayStore } = await import('@/stores/screenplay-store');
    const { useBibleViewStore } = await import('@/stores/bible-view-store');
    const spoken = speakingNames(useScreenplayStore.getState().document?.lines ?? []);
    const hiddenTiers: readonly string[] = useBibleViewStore.getState().hiddenTiers;
    const group = (e: BibleEntity) => e.type === 'character' && isBackgroundGroup(e);
    // KLOTHO-A: THE voice-only rule (same as the card): no tier, no face, never on the floor plan or in frame
    const { offScreenKinds, screenLineCounts, OFF_SCREEN_WORDS } = await import('@/lib/character-kind');
    const P = useProjectStore.getState().project;
    const kinds = offScreenKinds(P?.bibleEntities, P?.scenes), voices = new Set(kinds.keys()), onScreen = screenLineCounts(P?.scenes).present;
    const tierOf = (e: BibleEntity) => e.type === 'character' && !group(e) && !voices.has(e.id) ? castTierOf(e, spoken, onScreen) : undefined;
    const isHidden = (e: BibleEntity) => { const t = tierOf(e); return !!t && hiddenTiers.includes(t); };
    const line = (e: BibleEntity) => `${e.name} (${group(e) ? 'background group' : kindWord(e.type)}${tierOf(e) ? `, ${tierOf(e)}` : ''}${kinds.get(e.id) ? `, ${OFF_SCREEN_WORDS[kinds.get(e.id)!].toUpperCase()} — ${kinds.get(e.id) === 'photo' ? 'keeps a face for the photo' : 'no face'}, never on the floor plan, never in frame` : ''}): ` +
        `${hasPicture(e) ? 'has a picture' : 'no picture yet'}, ${isHidden(e) ? 'hidden on the Story Bible page' : 'shown'}${voiceWords(e)}`;
    return {
        text: cards.length ? ` Cards: ${cards.map(line).join('; ')}.` : '',
        cards: cards.map((e) => {
            const words = bibleActions.entryWords(e); // so the AD can check what it wrote (look / wardrobe / inner life)
            return { id: e.id, name: e.name, kind: group(e) ? 'background group' : kindWord(e.type), hasPicture: hasPicture(e),
                shown: !isHidden(e), ...(tierOf(e) ? { tier: tierOf(e) } : {}), ...(kinds.get(e.id) ? { voiceOnly: true, offScreen: kinds.get(e.id) } : {}),
                ...Object.fromEntries(Object.entries(words).filter(([, v]) => typeof v === 'string' && v.trim())) };
        }),
        hidden: hiddenTiers.length ? { hiddenTiers: [...hiddenTiers] } : {},
    };
}
