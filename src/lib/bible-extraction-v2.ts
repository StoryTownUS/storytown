/* ═══════════════════════════════════════════════════════════════
   Bible deep-extraction — client orchestrator
   Ties Pass 1 (deterministic index) → retrieval → Pass 2 (semantic).

   Flow (spec §3, §5):
   1. Pass 1 (entity-extractor.buildSceneEntityIndex) gives the scene↔entity
      index + creativeBeats — computed locally, free.
   2. For each entity, slice ONLY its scenes (retrieval — never the whole script).
   3. Pick register: 'generative' if the entity overlaps a creative beat, else
      'faithful'.
   4. POST /api/extract-entities-v2 with the slice + StoryContext + register.
   5. Map the JSON result into CharacterLook[] / LocationState[] on the entity.

   BYOK: keys read from the user's provider store (client) and passed in the
   request body — never env.
   ═══════════════════════════════════════════════════════════════ */

import { offerFromBody, saySwitched } from '@/lib/llm/brain-offer';
import type {
    ScreenplayLine,
} from '@/lib/screenplay-model';
import type {
    SceneEntityIndex,
    StoryContext,
    CharacterLook,
    LocationState,
    BibleEntityType,
} from '@/lib/schema';
import { segmentIntoScenes } from '@/lib/screenplay-model';
import { getProviderConfig } from '@/lib/providerStore';
import { getLLMKeyBag, getSelectedBrain } from '@/lib/llm/llm-keys-client';
import { fetchAI } from '@/lib/fetchAI';

/* ─── Types ─── */

export interface EntityToExtract {
    id: string;
    name: string;
    kind: 'character' | 'location' | 'prop';
}

export interface ExtractedEntityResult {
    entityId: string;
    entityName?: string;
    kind: 'character' | 'location' | 'prop';
    register: 'faithful' | 'generative';
    isGroup?: boolean;
    profile?: {
        gender?: string; age?: string; hair?: string; distinguishing?: string;
        wardrobe?: string; personality?: string; psychologicalProfile?: string;
        description?: string;
    };
    looks?: CharacterLook[];
    states?: LocationState[];
    /** The brain can't answer (out of credits / bad key, the pop-up was shown) — the rest of the batch isn't asked. */
    aiDown?: boolean;
    zones?: Array<{ name: string; description: string; interactive?: boolean }>;
    error?: string;
}

/* ─── Retrieval: build a per-entity beat slice from the index ─── */

/**
 * Return the concatenated scene text for ONLY the scenes where `entityId`
 * appears — the retrieval slice that keeps Pass 2 cheap at 90 pages.
 */
export function sliceBeatsForEntity(
    entityId: string,
    lines: ScreenplayLine[],
    index: SceneEntityIndex,
    opts?: { kind?: 'character' | 'location' | 'prop'; name?: string },
): { beats: string; sceneIds: string[] } {
    const scenes = segmentIntoScenes(lines);

    // LOCATIONS are not keyed in the character/prop index — they ARE scenes.
    // Match by scene heading containing the location name.
    if (opts?.kind === 'location' && opts.name) {
        const needle = opts.name.toUpperCase()
            .replace(/^(INT\.|EXT\.|INT\/EXT\.|I\/E\.)\s*/i, '')
            .replace(/\s*[-–—]\s*(DAY|NIGHT|DAWN|DUSK|MORNING|EVENING|CONTINUOUS|LATER|TIMELESS).*$/i, '')
            .trim();
        const chunks: string[] = [];
        const sceneIds: string[] = [];
        scenes.forEach((sc, i) => {
            if ((sc.heading || '').toUpperCase().includes(needle)) {
                chunks.push(sc.lines.map((l) => l.text).join('\n'));
                sceneIds.push((sc as { id?: string }).id ?? `sc${i + 1}`);
            }
        });
        return { beats: chunks.join('\n\n'), sceneIds };
    }

    const sceneIds = index.entityScenes[entityId] ?? [];
    if (sceneIds.length === 0) return { beats: '', sceneIds: [] };

    const wanted = new Set(sceneIds);
    const chunks: string[] = [];
    scenes.forEach((sc, i) => {
        const scId = (sc as { id?: string }).id ?? `sc${i + 1}`;
        if (wanted.has(scId) || wanted.has(`sc${i + 1}`)) {
            // v1.14: each scene is labelled so the AI can say WHERE a look starts ("sceneHint": "Sc 4").
            chunks.push(`[Sc ${i + 1}]\n` + sc.lines.map((l) => l.text).join('\n'));
        }
    });
    return { beats: chunks.join('\n\n'), sceneIds };
}

/** Does this entity overlap any creative beat? → use the generative register. */
export function pickRegister(
    entityId: string,
    index: SceneEntityIndex,
): 'faithful' | 'generative' {
    const entityScenes = new Set(index.entityScenes[entityId] ?? []);
    const hit = index.creativeBeats.some((b) => entityScenes.has(b.sceneId));
    return hit ? 'generative' : 'faithful';
}

/* ─── BYOK key bag from the client provider store ─── */

function llmKeysFromStore() {
    const cfg = getProviderConfig();
    return {
        openaiKey: cfg.openaiKey,
        googleKey: cfg.googleKey,
        anthropicKey: cfg.anthropicKey,
        openrouterKey: cfg.openrouterKey,
        ...getLLMKeyBag(), brain: getSelectedBrain(), // H-RT-22: the picked brain + the whole key bag (fal too)
    };
}

/* ─── Map the route's JSON into schema types ─── */

/** v1.14: "Sc 4" / "scene 4" / "4" → the strip scene id (sc4), only if the character is in it.
    Unknown → undefined (the look comes onto the desk without being worn anywhere — never guessed). */
export function sceneFromHint(hint: unknown, sceneIds: string[]): string | undefined {
    const m = String(hint ?? '').match(/(?:sc(?:ene)?\.?\s*)?(\d{1,4})/i);
    if (!m) return undefined;
    const id = `sc${Number(m[1])}`;
    return sceneIds.includes(id) ? id : undefined;
}

function mapLooks(
    raw: unknown,
    register: 'faithful' | 'generative',
    sceneIds: string[],
): CharacterLook[] {
    const looksRaw = (raw as { looks?: unknown[] })?.looks;
    if (!Array.isArray(looksRaw)) return [];
    const now = Date.now();
    return looksRaw.map((l) => {
        const o = l as Record<string, unknown>;
        const joinArr = (v: unknown) => Array.isArray(v) ? v.map(String).filter(Boolean).join(', ') : (v ? String(v) : undefined);
        return {
            id: crypto.randomUUID(),
            name: String(o.keyword ?? o.description ?? 'look'),
            keyword: o.keyword ? String(o.keyword) : undefined,
            description: o.description ? String(o.description) : undefined,
            emotional: o.emotional ? String(o.emotional) : undefined,
            // Per-look OVERRIDES — keep the extracted wardrobe/makeup as free text so the
            // look actually differs from base (this is what the writer changed this scene).
            wardrobe: joinArr(o.wardrobe),
            makeup: joinArr(o.makeup),
            // Also keep the id-link arrays (resolved to real cards later).
            wardrobeIds: [],
            makeupIds: [],
            propIds: [],
            sceneId: sceneFromHint(o.sceneHint, sceneIds),
            source: register === 'generative' ? 'ai-creative' : 'ai-faithful',
            rationale: o.rationale ? String(o.rationale) : undefined,
            accepted: false,
            createdAt: now,
        } as CharacterLook;
    });
}

function mapStates(raw: unknown): LocationState[] {
    const statesRaw = (raw as { states?: unknown[] })?.states;
    if (!Array.isArray(statesRaw)) return [];
    const now = Date.now();
    return statesRaw.map((s) => {
        const o = s as Record<string, unknown>;
        return {
            id: crypto.randomUUID(),
            keyword: String(o.keyword ?? 'state'),
            description: o.description ? String(o.description) : undefined,
            affectsZoneIds: [],
            source: 'ai-faithful',
            accepted: false,
            createdAt: now,
        } as LocationState;
    });
}

/* ─── Extract ONE entity (Pass 2) ─── */

export async function extractEntityV2(
    entity: EntityToExtract,
    lines: ScreenplayLine[],
    index: SceneEntityIndex,
    storyContext: StoryContext,
): Promise<ExtractedEntityResult> {
    const { beats, sceneIds } = sliceBeatsForEntity(entity.id, lines, index, { kind: entity.kind, name: entity.name });
    if (!beats) {
        return { entityId: entity.id, kind: entity.kind, register: 'faithful', error: 'no beats for entity' };
    }
    const register = pickRegister(entity.id, index);
    const creativeBeats = register === 'generative'
        ? index.creativeBeats.filter((b) => (index.entityScenes[entity.id] ?? []).includes(b.sceneId))
        : undefined;

    try {
        const res = await fetchAI('/api/extract-entities-v2', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                entityName: entity.name,
                entityKind: entity.kind,
                entityBeats: beats,
                storyContext,
                register,
                creativeBeats,
                ...llmKeysFromStore(),
            }),
        });
        if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            // ai-switch-offer: no brain can answer → the pop-up ([Use X] switches the brain; extract again to re-run).
            const said = offerFromBody(body, `${entity.name} could not be read from the script`);
            return { entityId: entity.id, entityName: entity.name, kind: entity.kind, register, error: said || body?.error || `HTTP ${res.status}`, ...(said ? { aiDown: true } : {}) };
        }
        const data = await res.json();
        saySwitched(data);
        const result = data.result;
        return {
            entityId: entity.id,
            entityName: entity.name,
            kind: entity.kind,
            register,
            isGroup: Boolean((result as { isGroup?: boolean })?.isGroup),
            profile: (result as { profile?: ExtractedEntityResult['profile'] })?.profile,
            looks: entity.kind === 'character' ? mapLooks(result, register, sceneIds) : undefined,
            states: entity.kind === 'location' ? mapStates(result) : undefined,
            zones: (result as { zones?: ExtractedEntityResult['zones'] })?.zones,
        };
    } catch (err) {
        // Loud error — surface, never swallow behind a green state.
        const message = err instanceof Error ? err.message : 'extraction failed';
        return { entityId: entity.id, entityName: entity.name, kind: entity.kind, register, error: message };
    }
}

/* ─── Extract MANY entities (sequential — keeps BYOK spend legible + ordered) ─── */

export async function extractEntitiesV2(
    entities: EntityToExtract[],
    lines: ScreenplayLine[],
    index: SceneEntityIndex,
    storyContext: StoryContext,
    onProgress?: (done: number, total: number, current: string) => void,
): Promise<ExtractedEntityResult[]> {
    const out: ExtractedEntityResult[] = [];
    for (let i = 0; i < entities.length; i++) {
        onProgress?.(i, entities.length, entities[i].name);
        const down = out.find((r) => r.aiDown);
        // One pop-up per batch: once the brain can't answer, the rest carry the same plain line (no more paid calls).
        // eslint-disable-next-line no-await-in-loop
        out.push(down ? { entityId: entities[i].id, entityName: entities[i].name, kind: entities[i].kind, register: 'faithful', error: down.error } : await extractEntityV2(entities[i], lines, index, storyContext));
    }
    onProgress?.(entities.length, entities.length, 'done');
    return out;
}

/** Helper: map a BibleEntityType to the extractor's entity kind. */
export function entityKindFromType(t: BibleEntityType): 'character' | 'location' | 'prop' {
    if (t === 'location') return 'location';
    if (t === 'object') return 'prop';
    return 'character';
}

/* ─── Write-back: apply extraction results onto the matching Bible cards ─── */

import { useBibleStore } from '@/stores/bible-store';

function norm(s: string): string {
    return s.toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
}

/** Strip INT./EXT. + time-of-day from a location name for matching. */
function normLoc(s: string): string {
    return norm(s
        .replace(/^(INT\.|EXT\.|INT\/EXT\.|I\/E\.)\s*/i, '')
        .replace(/\s*[-–—]\s*(DAY|NIGHT|DAWN|DUSK|MORNING|EVENING|CONTINUOUS|LATER|TIMELESS).*$/i, ''));
}

export interface ApplyReport {
    charactersUpdated: number;
    locationsUpdated: number;
    charactersCreated: number;
    locationsCreated: number;
    looksAdded: number;
    unmatched: string[];
}

/** Title-case a normalized/uppercase entity name for a freshly created card. */
function titleCaseName(s: string): string {
    return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).trim();
}

/** Guess a location's environment bucket from its scene heading. */
function envFromName(name: string): 'interior' | 'exterior' | 'mixed' {
    if (/^\s*ext\.?/i.test(name) || /\bEXT\b/i.test(name)) return 'exterior';
    if (/^\s*int\.?/i.test(name) || /\bINT\b/i.test(name)) return 'interior';
    return 'mixed';
}

/**
 * Write extraction results into the existing Bible cards (user-driven — call
 * from an "Apply to cards" action). Fills base profile fields and APPENDS looks;
 * never generates images. Matches entities to cards by normalized name.
 */
export function applyResultsToCards(results: ExtractedEntityResult[]): ApplyReport {
    const store = useBibleStore.getState();
    const characters = store.productionBibles?.characters ?? [];
    const locations = store.productionBibles?.locations ?? [];
    const report: ApplyReport = { charactersUpdated: 0, locationsUpdated: 0, charactersCreated: 0, locationsCreated: 0, looksAdded: 0, unmatched: [] };

    for (const r of results) {
        if (r.error) continue;
        // A plural background crowd (e.g. "Readers") is not a card — skip it.
        if (r.isGroup) continue;

        if (r.kind === 'character') {
            let card = characters.find((c) => norm(c.name) === norm(r.entityId) || norm(c.name) === norm(r.entityName ?? ''));
            let wasCreated = false;

            // No card for a character the script contains → CREATE it (user deleted it, or
            // it was never carded). Apply should recreate what's in the screenplay.
            if (!card) {
                const p = r.profile;
                const newId = crypto.randomUUID();
                const created: import('@/lib/agents/types').CharacterBible = {
                    id: newId,
                    name: titleCaseName(r.entityName || r.entityId),
                    imageVariants: [],
                    role: 'principal',
                    appearance: {
                        raceOrSpecies: '',
                        gender: p?.gender || 'Unspecified',
                        hair: p?.hair || '',
                        clothing: p?.wardrobe || '',
                        age: p?.age || '',
                        distinguishing: p?.distinguishing || '',
                    },
                    personality: p?.personality || '',
                    psychologicalProfile: p?.psychologicalProfile,
                    firstAppearanceShotId: '',
                    shotIds: [],
                    looks: [],
                };
                store.addCharacterBible(created);
                report.charactersCreated += 1;
                card = created;
                wasCreated = true;
            }

            // Base profile → card fields (only fill what the model returned).
            const p = r.profile;
            const updates: Record<string, unknown> = {};
            if (p && !wasCreated) {
                const appearance = { ...(card.appearance ?? {}) } as Record<string, string>;
                if (p.gender) appearance.gender = p.gender;
                if (p.age) appearance.age = p.age;
                if (p.hair) appearance.hair = p.hair;
                if (p.distinguishing) appearance.distinguishing = p.distinguishing;
                if (p.wardrobe) appearance.clothing = p.wardrobe;
                updates.appearance = appearance;
                if (p.personality) updates.personality = p.personality;
                if (p.psychologicalProfile) updates.psychologicalProfile = p.psychologicalProfile;
            }

            // Append looks (dedupe by name; never image-generate).
            const existingLooks = card.looks ?? [];
            const existingNames = new Set(existingLooks.map((l) => norm(l.name)));
            const newLooks = (r.looks ?? [])
                .filter((l) => !existingNames.has(norm(l.keyword || l.name)))
                .map((l) => ({
                    id: l.id,
                    name: l.keyword || l.name,
                    description: l.description,
                    sceneId: l.sceneId,
                    wardrobe: l.wardrobe,
                    makeup: l.makeup,
                    hair: l.hair,
                    emotional: l.emotional,
                }));
            if (newLooks.length) {
                updates.looks = [...existingLooks, ...newLooks];
                report.looksAdded += newLooks.length;
            }

            if (Object.keys(updates).length) {
                store.updateCharacterBible(card.id, updates as never);
                if (!wasCreated) report.charactersUpdated += 1;
            }
        }

        if (r.kind === 'location') {
            const locName = r.entityName ?? r.entityId;
            let card = locations.find((l) => normLoc(l.name) === normLoc(locName));
            let wasCreated = false;

            // No card for a location in the script → CREATE it.
            if (!card) {
                const newId = crypto.randomUUID();
                const created: import('@/lib/agents/types').LocationBible = {
                    id: newId,
                    name: titleCaseName(locName),
                    imageVariants: [],
                    angles: [],
                    environment: envFromName(locName),
                    timeOfDay: 'unspecified',
                    keyFeatures: r.profile?.description ? [r.profile.description] : [],
                    shotIds: [],
                    looks: [],
                };
                store.addLocationBible(created);
                report.locationsCreated += 1;
                card = created;
                wasCreated = true;
            }

            const updates: Record<string, unknown> = {};
            if (r.profile?.description && !wasCreated) updates.description = r.profile.description;
            // Zones/states → appended as looks on the location card (state changes).
            const existingLooks = card.looks ?? [];
            const existingNames = new Set(existingLooks.map((l) => norm(l.name)));
            const newLooks = [
                ...(r.zones ?? []).map((z) => ({ id: crypto.randomUUID(), name: `Zone · ${z.name}`, description: z.description })),
                ...(r.states ?? []).map((s) => ({ id: s.id, name: s.keyword, description: s.description })),
            ].filter((l) => !existingNames.has(norm(l.name)));
            if (newLooks.length) {
                updates.looks = [...existingLooks, ...newLooks];
                report.looksAdded += newLooks.length;
            }
            if (Object.keys(updates).length) {
                store.updateLocationBible(card.id, updates as never);
                if (!wasCreated) report.locationsUpdated += 1;
            }
        }
    }
    return report;
}
