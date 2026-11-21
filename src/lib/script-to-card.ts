/* ═══════════════════════════════════════════════════════════════
   Script → character card (v1.14). What a script read (Deep Extraction)
   found lands in ONE place each:
     - who they are       → the card's one-paragraph profile
     - costume / makeup changes → looks on the Wardrobe / Makeup & Hair desks,
       worn from the scene where each change starts
   The user's own words are never overwritten (see character-profile.ts).
   Nothing fails silently: errors go to the bell.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { appToast } from '@/hooks/use-app-toast';
import { segmentIntoScenes, type ScreenplayLine } from '@/lib/screenplay-model';
import { characterPresence } from '@/lib/character-breakdown';
import {
    normalizeBoard, adoptScriptLooks, type DeptKind, type ScriptLook,
} from '@/lib/department-board';
import {
    profileParagraph, reconcileProfile, characterScriptSig, type ProfileFields, type ProfileState,
} from '@/lib/character-profile';
import type { BibleEntity, StoryContext } from '@/lib/schema';
import { useScreenplayStore } from '@/stores/screenplay-store';

const SOURCE = 'Script → card';
const norm = (s: string) => s.replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();

/** The strip's scene ids (sc1…scN) and the ones this character is in. */
function scenesFor(lines: ScreenplayLine[], name: string) {
    const ids = segmentIntoScenes(lines).map((_, i) => `sc${i + 1}`);
    const present = new Set(characterPresence(lines, name).sceneIdx.map((i) => ids[i]).filter(Boolean));
    return { ids, present };
}

/** What the old separate fields said — joined once, so nothing a character had is lost. */
export function legacyProfileFields(e: Partial<BibleEntity> & { appearance?: Record<string, string>; personality?: string }): ProfileFields {
    // the saved record keeps hair + features joined as "hair; features"
    const phys = (e.physicalDescription ?? '').split(';').map((x) => x.trim()).filter(Boolean);
    return {
        gender: e.gender ?? e.appearance?.gender,
        age: e.age ?? e.appearance?.age,
        hair: e.appearance?.hair ?? (phys.length > 1 ? phys[0] : undefined),
        distinguishing: e.appearance?.distinguishing ?? (phys.length > 1 ? phys.slice(1).join('; ') : phys[0]),
        personality: e.personality ?? e.description,
        psychologicalProfile: e.psychologicalProfile,
    };
}

/** The paragraph a card shows: the saved profile, or (first time) the old fields joined. */
export function currentProfile(e: BibleEntity | undefined): ProfileState {
    if (!e) return {};
    if (e.profile?.text !== undefined) return e.profile;
    const text = profileParagraph(legacyProfileFields(e as never));
    return text ? { text, source: 'script', fromScript: text } : {};
}

export interface ScriptReadResult {
    entityName?: string;
    entityId: string;
    profile?: ProfileFields & { wardrobe?: string };
    looks?: Array<{ id: string; name: string; keyword?: string; sceneId?: string; wardrobe?: string; makeup?: string; hair?: string; description?: string; source?: string; rationale?: string }>;
}

/**
 * Put one character's script read onto their card + desks.
 * Returns what changed, for the toast / report.
 */
export function applyScriptRead(entityId: string, r: ScriptReadResult, lines: ScreenplayLine[]): { profile: 'set' | 'pending' | 'same'; looksAdded: number } {
    const st = useProjectStore.getState();
    const e = st.project?.bibleEntities?.find((x) => x.id === entityId);
    if (!e) { appToast.error('A character from the script could not be found in the Bible.', r.entityName ?? entityId, SOURCE); return { profile: 'same', looksAdded: 0 }; }
    try {
        const updates: Partial<BibleEntity> = {};

        // 1. who they are → one paragraph
        const para = profileParagraph(r.profile);
        const next = para ? reconcileProfile(currentProfile(e), para) : null;
        let profile: 'set' | 'pending' | 'same' = 'same';
        if (next) { updates.profile = next; profile = next.pending ? 'pending' : 'set'; }

        // 2. costume / makeup changes → desk looks worn from their scene
        const { ids, present } = scenesFor(lines, e.name);
        const looks: ScriptLook[] = (r.looks ?? []).map((l) => ({
            id: l.id, name: l.keyword || l.name, sceneId: l.sceneId, wardrobe: l.wardrobe, makeup: l.makeup, hair: l.hair,
            description: l.description, source: l.source, rationale: l.rationale,
        }));
        // the base wardrobe is Look 1's first note when the desk is new (seeded from the card)
        let looksAdded = 0;
        const departments = { ...(e.departments ?? {}) };
        for (const dept of ['wardrobe', 'makeup'] as DeptKind[]) {
            const seed = dept === 'wardrobe' ? (r.profile?.wardrobe || e.wardrobe) : [r.profile?.hair && `hair: ${r.profile.hair}`, r.profile?.distinguishing].filter(Boolean).join(' · ');
            const before = normalizeBoard(departments[dept], seed || undefined);
            const after = adoptScriptLooks(before, dept, looks, ids, present);
            if (after !== before || !departments[dept]) {
                looksAdded += after.columns.filter((c) => c.kind === 'look').length - before.columns.filter((c) => c.kind === 'look').length;
                departments[dept] = after;
            }
        }
        updates.departments = departments;
        updates.scriptReadSig = characterScriptSig(lines, e.name);
        st.updateBibleEntity(entityId, updates as never);
        return { profile, looksAdded };
    } catch (err) {
        appToast.error(`The script read for ${e.name} could not be saved on the card.`, err instanceof Error ? err.message : String(err), SOURCE);
        return { profile: 'same', looksAdded: 0 };
    }
}

/** Find the Bible character a script result belongs to (by name). */
export function entityIdForResult(r: { entityId: string; entityName?: string }): string | undefined {
    const all = useProjectStore.getState().project?.bibleEntities ?? [];
    const want = [norm(r.entityName ?? ''), norm(r.entityId)].filter(Boolean);
    return all.find((x) => x.type === 'character' && want.includes(norm(x.name)))?.id;
}

/** The story header every script read carries (logline / synopsis). */
export function storyContextNow(): StoryContext {
    const project = useProjectStore.getState().project;
    const concept = project?.concepts?.find((c) => c.id === project?.selectedConceptId) ?? project?.concepts?.[0];
    return {
        logline: project?.logline?.trim()
            || (concept as { storySummary?: string; logline?: string } | undefined)?.storySummary
            || (concept as { logline?: string } | undefined)?.logline,
        synopsis: (concept as { synopsis?: string } | undefined)?.synopsis,
    };
}

/**
 * "↻ Read from script" on one card: the AI reads ONLY this character's scenes
 * (the user's own key, one call), then the result lands on the card + desks.
 * Loud: every failure is a toast + bell entry.
 */
export async function readCharacterFromScript(entityId: string): Promise<boolean> {
    const e = useProjectStore.getState().project?.bibleEntities?.find((x) => x.id === entityId);
    const lines = (useScreenplayStore.getState().document?.lines ?? []) as ScreenplayLine[];
    if (!e) { appToast.error('This character could not be found.', entityId, SOURCE); return false; }
    if (!lines.length) { appToast.error('There is no screenplay to read yet.', undefined, SOURCE); return false; }
    try {
        const [{ buildSceneEntityIndex }, { extractEntityV2 }] = await Promise.all([
            import('@/lib/entity-extractor'), import('@/lib/bible-extraction-v2'),
        ]);
        const descriptors = segmentIntoScenes(lines).map((sc, i) => ({ id: `sc${i + 1}`, heading: sc.heading, timeOfDay: '', order: i + 1 }));
        const index = buildSceneEntityIndex(lines, descriptors as never);
        const key = e.name.toUpperCase();
        // the index keys characters by their CAPS name; fall back to the scenes they're named in
        if (!index.entityScenes[key]?.length) {
            const { ids, present } = scenesFor(lines, e.name);
            index.entityScenes[key] = ids.filter((id) => present.has(id));
        }
        // never spin forever: a read that takes over 3 minutes is reported as failed (toast + bell)
        const r = await Promise.race([
            extractEntityV2({ id: key, name: e.name, kind: 'character' }, lines, index, storyContextNow()),
            new Promise<{ error: string }>((res) => setTimeout(() => res({ error: 'No answer from the AI after 3 minutes (check your AI key / connection).' }), 180_000)),
        ]) as Awaited<ReturnType<typeof extractEntityV2>>;
        if (r.error) { appToast.error(`Couldn\u2019t read ${e.name} from the script.`, r.error, SOURCE); return false; }
        const out = applyScriptRead(entityId, r, lines);
        const bits = [
            out.profile === 'set' ? 'description updated' : out.profile === 'pending' ? 'the script has a new description for you to check' : 'description unchanged',
            out.looksAdded > 0 ? `${out.looksAdded} look${out.looksAdded > 1 ? 's' : ''} added to the desks` : '',
        ].filter(Boolean).join(' · ');
        appToast.success(`${e.name} read from the script: ${bits}`);
        return true;
    } catch (err) {
        appToast.error(`Couldn\u2019t read ${e.name} from the script.`, err instanceof Error ? err.message : String(err), SOURCE);
        return false;
    }
}

/**
 * Looks an EARLIER script read saved on the character (before v1.14 they went onto
 * `looks`, which the strip stopped showing in v1.13). Bring them onto the desks once.
 * Returns how many looks were added (0 = nothing to do).
 */
export function adoptSavedScriptLooks(entityId: string, lines: ScreenplayLine[]): number {
    const st = useProjectStore.getState();
    const e = st.project?.bibleEntities?.find((x) => x.id === entityId);
    if (!e) return 0;
    const saved = (e.looks ?? []).filter((l) => (l.source === 'ai-faithful' || l.source === 'ai-creative') && !l.id.startsWith('dept-'));
    if (!saved.length) return 0;
    const { ids, present } = scenesFor(lines, e.name);
    const looks: ScriptLook[] = saved.map((l) => ({
        id: l.id, name: l.keyword || l.name, sceneId: l.sceneId, wardrobe: l.wardrobe, makeup: l.makeup, hair: l.hair,
        description: l.description, source: l.source, rationale: l.rationale,
    }));
    const departments = { ...(e.departments ?? {}) };
    let added = 0;
    let changed = false;
    for (const dept of ['wardrobe', 'makeup'] as DeptKind[]) {
        const fresh = looks.filter((l) => !(departments[dept]?.adopted ?? []).includes(l.id));
        if (!fresh.length) continue;
        const seed = dept === 'wardrobe' ? e.wardrobe : legacyProfileFields(e as never).hair ? `hair: ${legacyProfileFields(e as never).hair}` : undefined;
        const before = normalizeBoard(departments[dept], seed);
        const after = adoptScriptLooks(before, dept, looks, ids, present);
        if (after !== before) {
            added += after.columns.filter((c) => c.kind === 'look').length - before.columns.filter((c) => c.kind === 'look').length;
            departments[dept] = after;
            changed = true;
        }
    }
    if (!changed) return 0;
    try { st.updateBibleEntity(entityId, { departments } as never); }
    catch (err) { appToast.error(`The script\u2019s looks for ${e.name} could not be added to the desks.`, err instanceof Error ? err.message : String(err), SOURCE); return 0; }
    return added;
}
