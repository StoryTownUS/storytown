/* ═══════════════════════════════════════════════════════════════
   Story Town — useEntityExtraction Hook
   
   Debounced bridge between the screenplay editor and the Bible.
   Runs extractEntities() after edits, then merges new entities
   into project-store via bible-actions without clobbering user
   data (images, descriptions, etc.).
   
   NOTE: Previously wrote to bible-store (deprecated). Now writes
   directly to project-store via bible-actions so entities appear
   immediately in all UI views (Story Bible, Storyboard, etc.)
   without needing to navigate through Writer's Room first.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useEffect, useRef, useCallback, useState } from 'react';
import { resolveMarks, markText } from '@/lib/script-breakdown';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useProjectStore } from '@/stores/project-store';
import * as bibleActions from '@/lib/bible-actions';
import { bell } from '@/stores/error-log-store';
import { restoreReadCards } from '@/lib/technical-script/apply';
import { entityAutoId, entityNameKey } from '@/lib/entity-name-key';
import {
    extractEntities,
    type ExtractedEntities,
    type CharacterEntity,
    type LocationEntity,
    type SceneNode,
} from '@/lib/entity-extractor';
import type { CharacterBible, LocationBible, ObjectBible } from '@/lib/agents/types';
import type { BibleEntity, Project } from '@/lib/schema';

const DEBOUNCE_MS = 1000; // 1 second after last edit
const EMPTY_ENTITIES: import('@/lib/schema').BibleEntity[] = [];

// Ghost names — never create bible entries for these
const GHOST_NAMES = new Set([
    'he', 'she', 'they', 'it', 'him', 'her', 'them',
    'the man', 'the woman', 'the boy', 'the girl',
    'man', 'woman', 'boy', 'girl',
    'narrator', 'voice', 'v.o.',
]);

/* ─── Merge helpers ─── */

/** Create a new CharacterBible from extracted entity (name only — no images) */
function charEntityToBible(entity: CharacterEntity): CharacterBible {
    return {
        id: entityAutoId('character', entity.name),
        name: entity.normalizedName,
        role: entity.isProtagonist ? 'principal' : 'supporting',
        appearance: {
            raceOrSpecies: '',
            gender: 'Unspecified',
            hair: '',
            clothing: '',
            age: '',
            distinguishing: '',
        },
        personality: '',
        firstAppearanceShotId: '',
        shotIds: [],
    };
}

/** Create a new LocationBible from extracted entity */
function locEntityToBible(entity: LocationEntity): LocationBible {
    return {
        id: entityAutoId('location', entity.normalizedName),
        name: entity.normalizedName,
        environment: entity.environment,
        timeOfDay: entity.timeOfDay.toLowerCase(),
        keyFeatures: [],
        angles: [],
        shotIds: [],
    };
}

/** Create a new ObjectBible from extracted entity */
function propEntityToBible(prop: { name: string; mentionCount: number }): ObjectBible {
    return {
        id: entityAutoId('object', prop.name),
        name: prop.name,
        description: '',
        significance: '',
        visualDetails: '',
        shotIds: [],
    };
}

/** The screenplay's characters / places / props → the Story Bible (add new, prune stale auto entries, never clobber
 *  the user's). THE script → Bible merge: the editor's debounced hook below AND the script shelf call it. */
export function mergeScriptIntoBible(lines: import('@/lib/screenplay-model').ScreenplayLine[], marks: string[] = [], markedProps: string[] = []): ExtractedEntities {
    const extracted = extractEntities(lines, marks);
    for (const name of markedProps) {
        if (!extracted.props.some((p) => entityNameKey('object', p.name) === entityNameKey('object', name))) {
            extracted.props.push({ name, mentionCount: 1, firstMentionScene: 0, scenesMentioned: [] });
        }
    }

    // ── Merge into project-store via bible-actions ──
    // Key rules:
    // 1. NEVER overwrite user-provided data (images, descriptions).
    // 2. ADD new entities that don't already exist.
    // 3. PRUNE auto-generated entities that no longer appear in the screenplay.

    // Read current state directly from project-store
    const currentEntities = useProjectStore.getState().project?.bibleEntities ?? [];

    // Build a ProductionBibles-like view for comparison
    // (bible-actions.addCharacter checks for duplicates internally, but we still
    //  need to compare for pruning and role updates)
    const currentChars: { id: string; name: string; imageUrl?: string; role?: string }[] = [];
    const currentLocs: { id: string; name: string; imageUrl?: string }[] = [];
    const currentObjs: { id: string; name: string; imageUrl?: string }[] = [];

    for (const e of currentEntities) {
        if (e.type === 'character') currentChars.push({ id: e.id, name: e.name, imageUrl: e.imageUrl, role: (e as any).role });
        if (e.type === 'location') currentLocs.push({ id: e.id, name: e.name, imageUrl: e.imageUrl });
        if (e.type === 'object') currentObjs.push({ id: e.id, name: e.name, imageUrl: e.imageUrl });
    }

    // Build sets of names the screenplay actually contains
    const screenplayCharNames = new Set(
        extracted.characters.map((c) => entityNameKey('character', c.name))
    );
    const screenplayLocNames = new Set(
        extracted.locations.map((l) => entityNameKey('location', l.normalizedName))
    );
    const screenplayPropNames = new Set(
        extracted.props.map((p) => entityNameKey('object', p.name))
    );

    // ── STEP 1: Prune stale entries — ONLY a card the rules made that nothing else touched (Step 3b, owner
    //    2026-11-16: the AI read's mentioned-only people were removed silently). Undoable + said in the Bell. ──
    const project = useProjectStore.getState().project;
    const used = project ? usedEntryIds(project) : new Set<string>();
    const canGo = (id: string) => {
        const e = currentEntities.find((x) => x.id === id);
        return !!e && rulesMadeAndEmpty(e) && !used.has(id);
    };
    const staleCharIds = currentChars.filter((c) => canGo(c.id) && !screenplayCharNames.has(entityNameKey('character', c.name))).map((c) => c.id);
    const staleLocIds = currentLocs.filter((l) => canGo(l.id) && !screenplayLocNames.has(entityNameKey('location', l.name))).map((l) => l.id);
    const staleObjIds = currentObjs.filter((o) => canGo(o.id) && !screenplayPropNames.has(entityNameKey('object', o.name))).map((o) => o.id);

    const gone = [...staleCharIds, ...staleLocIds, ...staleObjIds].map((id) => currentEntities.find((e) => e.id === id)!.name);
    if (gone.length) {
        for (const id of staleCharIds) bibleActions.removeCharacter(id);
        for (const id of staleLocIds) bibleActions.removeLocation(id);
        for (const id of staleObjIds) bibleActions.removeObject(id);
        bell(`Removed ${gone.length} empty card${gone.length > 1 ? 's' : ''} the script no longer names: ${gone.join(', ')} — Ctrl+Z brings ${gone.length > 1 ? 'them' : 'it'} back`, 'info', undefined, 'Story Bible');
    }

    // ── STEP 2: Add new entities via bible-actions ──
    // bible-actions.addCharacter already checks for duplicates by ID,
    // but we also check by name to avoid near-duplicates.
    const existingCharNames = new Set(
        currentChars.filter(c => !staleCharIds.includes(c.id)).map((c) => entityNameKey('character', c.name))
    );
    for (const charEntity of extracted.characters) {
        // Ghost filter guards against generic prose caps — but a "ghost"
        // name that SPEAKS is a real character (owner-reported: the
        // protagonist is literally cued "WOMAN" and was filtered out).
        if (GHOST_NAMES.has(charEntity.name.toLowerCase().trim()) && charEntity.dialogueCount === 0) continue;
        if (!existingCharNames.has(entityNameKey('character', charEntity.name))) {
            bibleActions.addCharacter(charEntityToBible(charEntity));
            existingCharNames.add(entityNameKey('character', charEntity.name));
        }
    }

    // Update roles for existing characters based on screenplay analysis
    for (const charEntity of extracted.characters) {
        const existing = currentChars.find(
            (c) => entityNameKey('character', c.name) === entityNameKey('character', charEntity.name)
        );
        if (existing && existing.id.startsWith('auto-')) {
            const newRole = charEntity.isProtagonist ? 'principal' : 'supporting';
            if (existing.role !== newRole) {
                bibleActions.updateCharacter(existing.id, { role: newRole } as any);
            }
        }
    }

    const existingLocNames = new Set(
        currentLocs.filter(l => !staleLocIds.includes(l.id)).map((l) => entityNameKey('location', l.name))
    );
    for (const locEntity of extracted.locations) {
        const key = entityNameKey('location', locEntity.normalizedName);
        if (!existingLocNames.has(key)) {
            bibleActions.addLocation(locEntityToBible(locEntity));
            existingLocNames.add(key);
        }
    }

    // Merge props — add new ones only
    const existingObjNames = new Set(
        currentObjs.filter(o => !staleObjIds.includes(o.id)).map((o) => entityNameKey('object', o.name))
    );
    for (const prop of extracted.props) {
        const key = entityNameKey('object', prop.name);
        if (!existingObjNames.has(key)) {
            bibleActions.addObject(propEntityToBible(prop));
            existingObjNames.add(key);
        }
    }
    restoreReadCards(); // Step 3b: cards the read named that an older prune removed come back (said in the Bell)
    return extracted;
}

/** Ids anything points at: tech lines (presence / speaker), scenes' cast, shots' cast / props / place. */
function usedEntryIds(p: Pick<Project, 'scenes' | 'shotRows'>): Set<string> {
    const ids = new Set<string>();
    const add = (xs: readonly (string | undefined)[] | undefined) => xs?.forEach((x) => x && ids.add(x));
    for (const sc of p.scenes) {
        add(sc.characterIds);
        for (const t of sc.techLines ?? []) add([...Object.keys(t.presence ?? {}), t.speaker]);
    }
    for (const r of p.shotRows) { add(r.characterIds); add(r.castAddIds ?? []); add(r.propIds); add([r.locationId]); }
    return ids;
}

const full = (v: unknown): boolean =>
    typeof v === 'string' ? !!v.trim() : Array.isArray(v) ? v.length > 0 : !!v && typeof v === 'object' ? Object.values(v).some(full) : v != null && v !== false;

/** A card the rules made (auto id) that the AI read never made / filled and that holds nothing: no words, no picture,
 *  no takes, no voice, no looks. Only such a card may be pruned. The rules' own defaults (a place's
 *  interior/exterior description and time of day, a person's role / "Unspecified" gender) are not the user's work. */
export function rulesMadeAndEmpty(e: BibleEntity): boolean {
    if (!(e.id.startsWith('auto-') || /^(char|loc|obj)-\d/.test(e.id)) || e.fromScriptRead) return false;
    if (e.description?.trim() && !RULES_DESCRIPTIONS.has(e.description.trim())) return false;
    const { id: _i, type: _t, name: _n, description: _d, shotIds: _s, source: _so, createdAt: _c, updatedAt: _u, atmosphere: _a, gender: _g, ...rest } = e;
    const { role: _r, ...others } = rest as typeof rest & { role?: unknown };
    void [_i, _t, _n, _d, _s, _so, _c, _u, _a, _g, _r];
    return !full(others);
}
const RULES_DESCRIPTIONS = new Set(['interior', 'exterior', 'mixed']);

/* ─── Hook ─── */

export function useEntityExtraction() {
    const document = useScreenplayStore((s) => s.document);
    
    // Read from project-store (source of truth)
    const bibleEntities = useProjectStore((s) => s.project?.bibleEntities ?? EMPTY_ENTITIES);

    const [entities, setEntities] = useState<ExtractedEntities | null>(null);
    const [sceneGraph, setSceneGraph] = useState<SceneNode[]>([]);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastHashRef = useRef<string>('');

    /** Run extraction and merge into project-store via bible-actions */
    const runExtraction = useCallback(() => {
        if (!document?.lines || document.lines.length === 0) return;

        // Content hash to avoid redundant runs
        // v1.9: names the writer marked as characters (e.g. someone who never speaks).
        const proj = useProjectStore.getState().project;
        const concept = proj?.concepts?.find((c) => c.id === proj.selectedConceptId);
        const marks = concept?.screenplayDoc?.characterMarks ?? [];
        // v1.10: props the writer marked in the breakdown go to the Bible too.
        const markedProps = resolveMarks(concept?.screenplayDoc?.breakdownMarks, document.lines)
            .filter((r) => r.at && r.mark.category === 'prop')
            .map((r) => markText(r.mark))
            .filter(Boolean);
        const hash = document.lines.map((l) => `${l.type}:${l.text}`).join('\n') + '|' + marks.join(',') + '|' + markedProps.join(',');
        if (hash === lastHashRef.current) return;
        lastHashRef.current = hash;

        const extracted = mergeScriptIntoBible(document.lines, marks, markedProps);
        setEntities(extracted);
        setSceneGraph(extracted.sceneGraph);
    }, [document, bibleEntities]);

    // Debounced trigger on document changes
    useEffect(() => {
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(runExtraction, DEBOUNCE_MS);
        return () => {
            if (timerRef.current) clearTimeout(timerRef.current);
        };
    }, [document?.lines, runExtraction]);

    return { entities, sceneGraph };
}
