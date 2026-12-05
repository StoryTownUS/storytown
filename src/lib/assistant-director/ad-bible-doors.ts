/* ─── bible-page (owner GO 2026-11-25): AD doors for the Story Bible page's kept actions that had none ───
   (audit docs/ad/bible-doors.md). ONE ACTION, TWO DOORS — each tool calls the SAME function the button calls:
     renameBibleCard    = the card's name (person header / place + prop "Name")  → bible-actions updateCharacter / updateLocation / updateObject({ name })
     setPersonOnScreen  = the role line's "On screen" / "Off screen" button       → bible-actions setOnScreen
     setLocationDetails = Edit details → Time of Day, Atmosphere / Weather        → bible-actions updateLocation({ timeOfDay, weather })
     setLookRows        = Mood Board → Visual Signature chips + Clear             → bible-look setLookStyle
     setBiblePictureVersion = the card's versions strip click (BIBLE CARD VERSIONS) → bible-media setBibleCardVersion
   Entries by the director's words (the lookup + findBibleCard: two that fit → refused with their names). Free; each run
   is one AD step = one Ctrl+Z. Read-backs: ad-read-backs-bible (BIBLE_READ_BACKS, in CONFIRMS) read the project by id. */
import type { ADTool, ADToolResult } from './ad-types';
import { bibleCardOf } from './ad-bible-tools';
import { useProjectStore } from '@/stores/project-store';
import { findEntryByName, entityNameKey } from '@/lib/entity-name-key';
import * as bibleActions from '@/lib/bible-actions';
import { isBackgroundGroup } from '@/lib/background-cast';
import { isVoiceOnly } from '@/lib/character-kind';
import { LOOK_ROWS, LOOK_CLEAR, setLookStyle, type LookRow } from '@/lib/bible-look';
import type { VisualStyle } from '@/lib/imageTypes';
import type { BibleEntity } from '@/lib/schema';
import { BODY_KINDS, bodyKindOf, heightWords } from '@/lib/set3d/bodies';

const fail = (message: string, errorKind?: ADToolResult['errorKind']): ADToolResult => ({ ok: false, message, ...(errorKind ? { errorKind } : {}) });
const KIND_WORD = { character: 'person', location: 'place', object: 'prop' } as const;
const kindOf = (t: string) => KIND_WORD[t as keyof typeof KIND_WORD] ?? t;
/** The card the director named — THE finder (names first, an id also works); its refusal lists the names. */
const cardOr = (args: Record<string, unknown>, kinds?: readonly string[]): { e: BibleEntity } | { error: ADToolResult } => {
    try { return { e: bibleCardOf(args, kinds) }; } catch (err) { return { error: fail(`${err instanceof Error ? err.message : String(err)} Nothing was changed.`, 'wrong-target') }; }
};

export const renameBibleCard: ADTool = {
    key: 'renameBibleCard',
    area: 'bible',
    label: 'Rename a Story Bible entry',
    description: 'Rename one Story Bible entry (a person, a place or a prop) — the same as clicking the name on its open card and typing. ' +
        '`card` = its name now, `name` = the new name. One entry per person / place: a new name that is already another entry\'s ' +
        '(any spelling — caps, apostrophes, "the") is refused with that entry named. The script is not changed. Free; one Ctrl+Z puts it back.',
    classification: 'reversible',
    params: [
        { id: 'card', type: 'string', required: true, description: 'The entry: its name as it is in the Story Bible now.' },
        { id: 'name', type: 'string', required: true, description: 'The new name.' },
    ],
    run: (args) => {
        const c = cardOr(args, ['character', 'location', 'object']);
        if ('error' in c) return c.error;
        // leftovers-ad 7 (live: "the magic wand is now called the magic wand"): updateBibleEntity writes the entry IN PLACE
        // (Object.assign), so its old name is read BEFORE the change.
        const e = c.e, name = String(args.name ?? '').trim(), from = e.name;
        if (!name || !entityNameKey(e.type as never, name)) return fail(`Say the new name for ${e.name}. Nothing was changed.`, 'bad-params');
        if (name === e.name) return fail(`${e.name} is already called that. Nothing was changed.`, 'bad-params');
        const twin = findEntryByName(useProjectStore.getState().project?.bibleEntities ?? [], e.type as never, name);
        if (twin && twin.id !== e.id) return fail(`"${name}" is already the ${kindOf(twin.type)} ${twin.name} in the Story Bible (one entry per ${kindOf(twin.type)}). Nothing was changed.`, 'bad-params');
        if (e.type === 'character') bibleActions.updateCharacter(e.id, { name });
        else if (e.type === 'location') bibleActions.updateLocation(e.id, { name });
        else bibleActions.updateObject(e.id, { name });
        return { ok: true, message: `${from} is now called ${name}.`, data: { id: e.id, from, name } };
    },
};

export const setPersonOnScreen: ADTool = {
    key: 'setPersonOnScreen',
    area: 'bible',
    label: 'Give an off-screen person a body (or back to the script)',
    description: 'The open card\'s "On screen" / "Off screen" button for a person the script has only as a voice (V.O., a phone, a photo, mentioned): ' +
        '`on` = they really appear (a face, wardrobe, a spot on the floor plan); `script` = back to what the script says (off screen). ' +
        'A background group is always on screen. Free; one Ctrl+Z puts it back.',
    classification: 'reversible',
    params: [
        { id: 'character', type: 'string', required: true, description: 'The person: their name in the Story Bible.' },
        { id: 'onScreen', type: 'enum', required: true, options: ['on', 'script'], description: 'on = they appear; script = what the script says.' },
    ],
    argAliases: { card: 'character', name: 'character' },
    run: (args) => {
        const c = cardOr(args, ['character']);
        if ('error' in c) return c.error;
        const e = c.e, want = String(args.onScreen ?? '').trim().toLowerCase();
        if (want !== 'on' && want !== 'script') return fail('Say on (they appear) or script (what the script says). Nothing was changed.', 'bad-params');
        if (isBackgroundGroup(e)) return fail(`${e.name} is a background group — a crowd is always on screen. Nothing was changed.`, 'bad-params');
        const scenes = useProjectStore.getState().project?.scenes;
        // The button shows only when the script has them off screen (or they were switched on): the same rule here.
        if (!isVoiceOnly({ ...e, onScreen: undefined }, scenes)) return fail(`The script already has ${e.name} on screen — there is no switch to set. Nothing was changed.`, 'bad-params');
        try { bibleActions.setOnScreen(e.id, want === 'on' ? true : undefined); } catch (err) { return fail(`${err instanceof Error ? err.message : String(err)} Nothing was changed.`); }
        return { ok: true, message: want === 'on' ? `${e.name} is on screen now (a face, wardrobe and a floor-plan spot).` : `${e.name} is back to what the script says: off screen.`, data: { id: e.id, onScreen: want === 'on' ? true : null } };
    },
};

export const setLocationDetails: ADTool = {
    key: 'setLocationDetails',
    area: 'bible',
    label: "Set a place's time of day / atmosphere",
    description: 'A Story Bible place\'s Edit details → Time of Day ("Golden hour", "Dawn") and Atmosphere / Weather ("light rain", "dusty heat") — ' +
        'the same two boxes. Give one or both; the place\'s look words are `addBibleCards` (description, replace:true). ' +
        'A place that already has words there asks first. Free; one Ctrl+Z puts it back.',
    classification: 'reversible',
    params: [
        { id: 'location', type: 'string', required: true, description: 'The place: its name in the Story Bible.' },
        { id: 'timeOfDay', type: 'string', required: false, description: 'Time of Day, plain words.' },
        { id: 'atmosphere', type: 'string', required: false, description: 'Atmosphere / Weather, plain words.' },
    ],
    argAliases: { card: 'location', place: 'location', weather: 'atmosphere', time: 'timeOfDay' },
    destroys: (args) => {
        const loc = locNow(args);
        if (!loc) return null; // the run refuses loudly
        const lost = [args.timeOfDay != null && loc.timeOfDay && loc.timeOfDay !== 'unspecified' && `Time of Day "${loc.timeOfDay}"`,
            args.atmosphere != null && loc.weather && `Atmosphere "${loc.weather}"`].filter(Boolean);
        return lost.length ? `Replace ${loc.name}'s ${lost.join(' and ')}? Ctrl+Z puts it back.` : null;
    },
    run: (args) => {
        const c = cardOr({ card: args.location }, ['location']);
        if ('error' in c) return c.error;
        const tod = args.timeOfDay != null ? String(args.timeOfDay).trim() : undefined;
        const w = args.atmosphere != null ? String(args.atmosphere).trim() : undefined;
        if (!tod && !w) return fail('Say the Time of Day and / or the Atmosphere. Nothing was changed.', 'bad-params');
        bibleActions.updateLocation(c.e.id, { ...(tod ? { timeOfDay: tod } : {}), ...(w ? { weather: w } : {}) });
        return { ok: true, message: `${c.e.name}: ${[tod && `Time of Day "${tod}"`, w && `Atmosphere "${w}"`].filter(Boolean).join(', ')}.`, data: { id: c.e.id, timeOfDay: tod ?? null, atmosphere: w ?? null } };
    },
};
/** The place's Time of Day / Weather as the open card shows them (project-bible-adapter's own split of `atmosphere`). */
function locNow(args: Record<string, unknown>) {
    try {
        const e = bibleCardOf({ card: args.location }, ['location']);
        const a = typeof e.atmosphere === 'string' ? e.atmosphere.split(', ') : [];
        return { name: e.name, timeOfDay: a[0] || '', weather: a[1] || '' };
    } catch { return null; }
}

const ROW_KEYS = Object.keys(LOOK_ROWS) as LookRow[];
/** A chip by its on-screen label ("Portra", "Teal&Orange", "Default") or its id — exact, any case. */
export function chipOf(row: LookRow, said: string): string | null {
    const w = said.trim().toLowerCase();
    return LOOK_ROWS[row].chips.find((c) => c.label.toLowerCase() === w || c.value === w)?.value ?? null;
}

export const setLookRows: ADTool = {
    key: 'setLookRows',
    area: 'bible',
    label: 'Set the film look rows',
    description: 'Mood Board → Visual Signature: set any of the six rows by the chip\'s name on screen — ' +
        ROW_KEYS.map((k) => `${k} (${LOOK_ROWS[k].name}: ${LOOK_ROWS[k].chips.map((c) => c.label).join(', ')})`).join('; ') +
        '. `clear: true` = the Clear tile (all six off). A whole ready look is setLookPreset. Every later Bible picture and shot uses it; ' +
        'nothing is made now. Free; one Ctrl+Z puts it back.',
    classification: 'reversible',
    params: [
        ...ROW_KEYS.map((k) => ({ id: k, type: 'string' as const, required: false, description: `${LOOK_ROWS[k].name}: a chip name.` })),
        { id: 'clear', type: 'boolean', required: false, description: 'true = Clear (back to no look) before the rows given.' },
    ],
    // Clear throws away the director's picks: asks first when any row is set (the Mood Board's tile is one click + Ctrl+Z).
    destroys: (args) => {
        if (args.clear !== true) return null;
        const vs = (useProjectStore.getState().project?.visualStyle ?? {}) as unknown as Record<string, string | undefined>;
        const set = ROW_KEYS.filter((k) => vs[k] && vs[k] !== 'none').map((k) => `${LOOK_ROWS[k].name} ${LOOK_ROWS[k].chips.find((c) => c.value === vs[k])?.label ?? vs[k]}`);
        return set.length ? `Clear the film look (${set.join(' · ')})? Ctrl+Z puts it back.` : null;
    },
    run: (args) => {
        const partial: Partial<VisualStyle> = args.clear === true ? { ...LOOK_CLEAR } : {};
        for (const k of ROW_KEYS) {
            if (args[k] == null || String(args[k]).trim() === '') continue;
            const v = chipOf(k, String(args[k]));
            if (!v) return fail(`"${String(args[k])}" is not a ${LOOK_ROWS[k].name} chip (${LOOK_ROWS[k].chips.map((c) => c.label).join(', ')}). Nothing was changed.`, 'bad-params');
            (partial as Record<string, string>)[k] = v;
        }
        if (!Object.keys(partial).length) return fail('Say a row and its chip (e.g. Grain: 16mm), or clear: true. Nothing was changed.', 'bad-params');
        try { setLookStyle(partial); } catch (err) { return fail(err instanceof Error ? err.message : String(err)); }
        const said = ROW_KEYS.filter((k) => k in partial).map((k) => `${LOOK_ROWS[k].name} ${LOOK_ROWS[k].chips.find((c) => c.value === (partial as Record<string, string>)[k])!.label}`);
        return { ok: true, message: `${args.clear === true ? 'Cleared the look. ' : ''}Film look: ${said.join(' · ')}.`, data: { rows: partial } };
    },
};

/* BIBLE CARD VERSIONS (owner 2026-11-26): "go back" = the card's versions strip click → bible-media setBibleCardVersion
   (the SAME function). Always asks (the card picture is replaced); nothing is deleted; shots already made keep their
   version. Read-back by id: imageRef = that version's key. */
const versionArg = (args: Record<string, unknown>) => Number(String(args.version ?? '').trim().replace(/^v/i, ''));
export const setBiblePictureVersion: ADTool = {
    key: 'setBiblePictureVersion',
    area: 'bible',
    label: "Put an earlier picture version back on a Story Bible card",
    description: 'Make one of a Story Bible entry\'s kept picture versions its card picture again ("go back to Leo\'s first picture") — the same as ' +
        'clicking that version in the card\'s versions strip. `card` = the entry, `version` = its number (v1, v2 … — bibleStatus entry=<name> lists them). ' +
        'Nothing is deleted; shots already made keep the version they were made with (new shots use this one) — a shot made before versions were recorded: which picture it used is NOT known (never call it v1 or older). Asks first; free; one Ctrl+Z puts it back.',
    classification: 'reversible',
    params: [
        { id: 'card', type: 'string', required: true, description: 'The entry: its name in the Story Bible.' },
        { id: 'version', type: 'string', required: true, description: 'The version number, e.g. "1" or "v1".' },
    ],
    argAliases: { entry: 'card', name: 'card', v: 'version' },
    destroys: async (args) => {
        const c = cardOr(args, ['character', 'location', 'object']);
        if ('error' in c) return null; // the run refuses loudly
        const { currentVersionOf } = await import('@/lib/bible-versions');
        const now = currentVersionOf(c.e)?.v, want = versionArg(args);
        return now === want ? null : `Make v${want} ${c.e.name}'s card picture again${now ? ` (it shows v${now} now)` : ''}? Shots already made keep their version. Ctrl+Z puts it back.`;
    },
    run: async (args) => {
        const c = cardOr(args, ['character', 'location', 'object']);
        if ('error' in c) return c.error;
        const v = versionArg(args);
        if (!Number.isInteger(v) || v < 1) return fail(`Say which version of ${c.e.name}'s picture (v1, v2 …). Nothing was changed.`, 'bad-params');
        const { setBibleCardVersion } = await import('@/lib/bible-media');
        const r = await setBibleCardVersion(c.e.id, v);
        if (!r.ok) return fail(r.message, 'bad-params');
        const key = useProjectStore.getState().project?.bibleEntities.find((x) => x.id === c.e.id)?.media?.imageRef;
        return { ok: true, message: r.message, data: { id: c.e.id, version: v, mediaKey: key ?? null } };
    },
};

/** previs-1b-bodies (owner GO 2026-11-29): a person's body in the 3D room = the Body row on their Story Bible card (and
 *  the room's person card) → bible-actions setPersonBody. Appended LAST in AD_TOOLS (cache order), not in the list below. */
export const setPersonBody: ADTool = {
    key: 'setPersonBody',
    area: 'bible',
    label: 'Set a character\'s body (size) in the 3D room',
    description: 'A Story Bible person\'s body for the 3D room\'s mannequin: a body kind (Adult man, Adult woman, Teen, Child, Toddler / baby, Big / monster, Small creature) and/or a height in metres (within the kind: its default ±40%). ' +
        'Unset, it is worked out by itself from the card\'s age, gender and looks words (no need to set it when the card says "7" or "a hulking monster"). ' +
        '`match` = back to that ("Match the description"). The same as the Body row on the person\'s card. Free; one Ctrl+Z puts it back.',
    classification: 'reversible',
    params: [
        { id: 'character', type: 'string', required: true, description: 'The person: their name in the Story Bible.' },
        { id: 'body', type: 'string', required: false, description: `One of: ${BODY_KINDS.map((k) => k.name).join(', ')} — or "match" (back to the description).` },
        { id: 'heightM', type: 'number', required: false, description: 'Height in metres, like 1.20 (a smaller kid, a bigger kid).' },
    ],
    argAliases: { card: 'character', name: 'character', kind: 'body', height: 'heightM' },
    run: (args) => {
        const c = cardOr(args, ['character']);
        if ('error' in c) return c.error;
        const e = c.e, said = String(args.body ?? '').trim().toLowerCase();
        const match = /^(match|match the description|auto|automatic)$/.test(said);
        const kind = said && !match ? BODY_KINDS.find((k) => k.name.toLowerCase() === said || k.id === said || k.name.toLowerCase().split(' / ').includes(said)) : undefined;
        if (said && !match && !kind) return fail(`"${String(args.body)}" is not a body. Pick one of: ${BODY_KINDS.map((k) => k.name).join(', ')}. Nothing was changed.`, 'bad-params');
        const heightM = args.heightM === undefined || args.heightM === '' ? undefined : Number(args.heightM);
        if (!match && !kind && heightM === undefined) return fail('Say the body kind, a height in metres, or "match". Nothing was changed.', 'bad-params');
        let got;
        try { got = bibleActions.setPersonBody(e.id, match ? null : { ...(kind ? { kind: kind.id } : {}), ...(heightM !== undefined ? { heightM } : {}) }); } catch (err) { return fail(`${err instanceof Error ? err.message : String(err)} Nothing was changed.`); }
        const name = bodyKindOf(got.kind)!.name;
        return { ok: true, message: `${e.name}'s body: ${name}, ${heightWords(got.heightM)}${match ? ' (from the description)' : ''}.`, data: { id: e.id, kind: got.kind, heightM: got.heightM, byHand: got.byHand } };
    },
};

export const AD_BIBLE_DOOR_TOOLS: readonly ADTool[] = [renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows];
