/* bible-page read-backs (CONFIRMS): each re-reads the PROJECT after the tool, by id — never the tool's own words.
   renameBibleCard → the entry holds the new name and no other entry has it (one name rule); setPersonOnScreen → the
   entry's saved onScreen; setLocationDetails → the place's Time of Day / Atmosphere as the card shows them (the
   adapter's split of `atmosphere`); setLookRows → the project's visualStyle holds every row asked. */
import { yes, no, data, str, project, type Confirm } from './ad-read-back-kit';
import { entityNameKey } from '@/lib/entity-name-key';

const entry = (id: unknown) => project()?.bibleEntities.find((e) => e.id === str(id));

export const BIBLE_READ_BACKS: Readonly<Record<string, Confirm>> = {
    // BIBLE CARD VERSIONS: the card's picture (imageRef) IS that version's key now.
    setBiblePictureVersion: async (_a, r) => {
        const d = data(r), e = entry(d.id);
        if (!e) return no('the entry is not in the Story Bible any more');
        const { currentVersionOf } = await import('@/lib/bible-versions');
        const cur = currentVersionOf(e);
        if (!cur || cur.v !== Number(d.version) || e.media?.imageRef !== str(d.mediaKey)) return no(`${e.name}'s card picture is ${cur ? `v${cur.v}` : 'no saved version'}`);
        return yes(`${e.name}'s card picture is v${cur.v}`);
    },
    renameBibleCard: async (_a, r) => {
        const d = data(r), e = entry(d.id);
        if (!e) return no('the entry is not in the Story Bible any more');
        if (e.name !== str(d.name)) return no(`the entry is still called ${e.name}`);
        const key = entityNameKey(e.type as never, e.name);
        const twins = (project()?.bibleEntities ?? []).filter((x) => x.id !== e.id && x.type === e.type && entityNameKey(x.type as never, x.name) === key);
        if (twins.length) return no(`another entry is also called ${e.name}`);
        const { readBibleEntry } = await import('@/lib/bible-actions');
        return yes(readBibleEntry(e.id));
    },
    setPersonBody: async (_a, r) => {
        const d = data(r), e = entry(d.id);
        if (!e) return no('that person is not in the Story Bible any more');
        const { personBody } = await import('@/lib/set3d/bodies');
        const b = personBody(e);
        if (b.kind !== d.kind || b.heightM !== d.heightM || b.byHand !== d.byHand) return no(`${e.name}'s saved body is ${b.kind}, ${b.heightM} m${b.byHand ? ' (by hand)' : ''}`);
        return yes(`${e.name}'s saved body is ${b.kind}, ${b.heightM} m${b.byHand ? ' (by hand)' : ' (from the description)'}`);
    },
    setPersonOnScreen: async (_a, r) => {
        const d = data(r), e = entry(d.id);
        if (!e) return no('that person is not in the Story Bible any more');
        const want = d.onScreen === true ? true : undefined;
        if (e.onScreen !== want) return no(`${e.name} is saved as ${e.onScreen === true ? 'on screen' : e.onScreen === false ? 'voice only' : 'what the script says'}`);
        return yes(want ? `${e.name} is saved on screen` : `${e.name} follows the script (off screen)`);
    },
    setLocationDetails: async (_a, r) => {
        const d = data(r), e = entry(d.id);
        if (!e) return no('the place is not in the Story Bible any more');
        const { bibleEntitiesToProductionBibles } = await import('@/lib/project-bible-adapter');
        const loc = bibleEntitiesToProductionBibles([e]).locations[0];
        if (!loc) return no(`${e.name} is not a place`);
        if (d.timeOfDay != null && loc.timeOfDay !== str(d.timeOfDay)) return no(`${e.name}'s Time of Day reads "${loc.timeOfDay}"`);
        if (d.atmosphere != null && (loc.weather ?? '') !== str(d.atmosphere)) return no(`${e.name}'s Atmosphere reads "${loc.weather ?? ''}"`);
        return yes(`${e.name}: Time of Day "${loc.timeOfDay}", Atmosphere "${loc.weather ?? ''}"`);
    },
    setLookRows: async (_a, r) => {
        const want = (data(r).rows ?? {}) as Record<string, string>;
        const vs = (project()?.visualStyle ?? {}) as unknown as Record<string, unknown>;
        // leftovers-ad 8 (live: "teal-orange, 16mm-vintage" on the check row): the Mood Board's own words — LOOK_ROWS' row
        // name + chip label (the table the chips draw from), never the stored values.
        const { LOOK_ROWS } = await import('@/lib/bible-look');
        const row = (k: string) => LOOK_ROWS[k as keyof typeof LOOK_ROWS];
        const said = (k: string, v: string) => `${row(k)?.name ?? 'a look row'} ${row(k)?.chips.find((c) => c.value === v)?.label ?? 'that chip'}`;
        const off = Object.entries(want).filter(([k, v]) => vs[k] !== v).map(([k]) => row(k)?.name ?? 'a look row');
        if (!Object.keys(want).length) return no('no look row came back as set');
        return off.length ? no(`the project look does not hold ${off.join(', ')}`) : yes(`the project look holds ${Object.entries(want).map(([k, v]) => said(k, v)).join(', ')}`);
    },
};
