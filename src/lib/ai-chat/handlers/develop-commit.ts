/* ═══════════════════════════════════════════════════════════════
   AI Chat — Develop Commit Handler

   Handles two commit paths for the 'develop' surface:

   1. Conversational (kind: 'conversational')
      User chatted their way to a treatment → hydrates wizard-store
      → navigates to Writer's Room.

   2. Structured (kind: 'structured')
      User dropped a storyboard document → creates project with
      scenes, shots, and bible entities → navigates to Storyboard.

   Uses a discriminated union on `extraction.kind` for type safety.
   This is the ONLY path for the develop surface to write to
   canonical state when the AI assistant commits.

   Phase B — see implementation_plan.md §3.
   ═══════════════════════════════════════════════════════════════ */

import type { CommitHandler, CommitResult } from '../commit-handler';
import type { DevelopExtraction } from '../prompts/develop-producer';
import { useProjectStore } from '@/stores/project-store';
import { useWritingStore } from '@/stores/story-store';
import { screenplayLinesOf } from '@/lib/screenplay-record';
import { planScriptTies, tieFields, type ScriptPlan } from './develop-commit-script';

/* ─── PostHog Helper (inline to avoid circular deps) ─── */

function emitCommitEvent(event: string, props: Record<string, unknown>) {
    try {
        if (typeof window !== 'undefined' && (window as any).posthog?.capture) {
            (window as any).posthog.capture(event, props);
        }
    } catch { /* non-critical */ }
}

/* ─── Structured Extraction Shape ─── */

/** Enriched entity from extraction (name + metadata) */
interface ExtractedEntity {
    name: string;
    role?: string;        // principal | supporting | background
    type?: string;        // interior | exterior | mixed (locations only)
    description?: string; // brief visual description — what the camera sees
}

/** Normalize extraction entity: accepts both legacy "name" strings and rich objects */
function normalizeEntity(raw: string | ExtractedEntity): ExtractedEntity {
    if (typeof raw === 'string') return { name: raw };
    return raw;
}

/** The shape returned by /api/extract-document with confidence: 'structured' */
export interface StructuredDocumentExtraction {
    kind: 'structured';
    confidence: 'structured';
    projectName: string;
    storyVision: string;
    keywords?: string[];
    /** Characters — accepts both legacy flat strings and enriched objects */
    characters?: Array<string | ExtractedEntity>;
    /** Locations — accepts both legacy flat strings and enriched objects */
    locations?: Array<string | ExtractedEntity>;
    scenes: Array<{
        heading: string;
        order: number;
        timeStartSec?: number;
        timeEndSec?: number;
        description: string;
        shots: Array<{
            action: string;
            dialogue?: string;
            voiceover?: string;
            framing?: string;
            /** Entity names referenced in this shot (from extraction) */
            entity_refs?: string[];
        }>;
    }>;
}

/** Beat proposals from a deterministically-mapped beat sheet
 *  (beatsheet-mapper.ts). Lands into the CURRENT project's story
 *  document via story-store.addBeat — never creates a project. */
export interface BeatsheetCommitExtraction {
    kind: 'beatsheet';
    workingTitle?: string;
    /** Merge guard (§7): when the project already has beats the user
     *  chooses — 'append' adds alongside, 'replace' swaps the structure.
     *  Default 'append'. Never silently doubles the story. */
    mode?: 'append' | 'replace';
    beats: Array<{
        title: string;
        /** The beat text — the document's Visual (HANDOFF §10b #2) */
        text: string;
        dramaticPurpose?: string;
        emotionalTone?: string;
        voiceOver?: string;
    }>;
}

/** Prose treatment → story spine. The document's own words land as a
 *  treatment section; the AI-proposed vision/entities were approved by
 *  the user on the proposal card (LLM proposes, user disposes). */
export interface TreatmentCommitExtraction {
    kind: 'treatment';
    /** Proposed story vision / logline (LLM-extracted, user-approved) */
    storyVision?: string;
    /** The document's full prose — never rewritten */
    treatmentText: string;
    /** New entities to create (unmatched ones only; matches shown on card) */
    newCharacters?: string[];
    newLocations?: string[];
}

/** A single loose end the user chose to place (loose-ends tray law).
 *  target decides the home; text is the document's own words. */
export interface LooseEndCommitExtraction {
    kind: 'loose-end';
    target: 'final-beat' | 'story-vision' | 'project-title';
    label: string;
    text: string;
}

/** Beat revisions proposed by the assistant and approved by the user.
 *  Identified by current order index; only text changes — riders stay. */
export interface BeatRevisionCommitExtraction {
    kind: 'beat-revision';
    revisions: Array<{
        /** 0-based position in the current beat list */
        order: number;
        after: string;
    }>;
}

/** Look proposals from a deterministically-mapped visual bible.
 *  Matches are resolved at proposal time and SHOWN to the user
 *  ("Miami → Miami Highway") — never assumed silently. */
export interface VisualBibleCommitExtraction {
    kind: 'visual-bible';
    /** Philosophy + cinematography + references → project visual tone */
    visualTone?: string;
    subjects: Array<{
        /** Name as written in the document */
        name: string;
        /** Existing Bible entity id, or null → create new */
        matchId: string | null;
        entityType: 'location' | 'character';
        /** Look text (lighting / palette / costume, tagged lines) */
        look: string;
        /** Costume-only portion (characters) — also lands in wardrobe */
        costume?: string;
    }>;
}

/** Look revisions proposed by the assistant and approved by the user.
 *  "after" fully replaces the entity's look; a location keeps its
 *  time-of-day, a character keeps everything but description. */
export interface LookRevisionCommitExtraction {
    kind: 'look-revision';
    revisions: Array<{
        entityId: string;
        after: string;
    }>;
}

/** Discriminated union — what the develop surface commits */
export type DevelopCommitExtraction =
    | (DevelopExtraction & { kind: 'conversational' })
    | StructuredDocumentExtraction
    | BeatsheetCommitExtraction
    | LooseEndCommitExtraction
    | BeatRevisionCommitExtraction
    | VisualBibleCommitExtraction
    | LookRevisionCommitExtraction
    | TreatmentCommitExtraction;

/* ─── Framing Mapper ─── */

/** Map free-text framing strings to canonical Framing type */
function mapFramingString(raw?: string): import('@/lib/schema').Framing {
    if (!raw) return 'MCU';
    const lower = raw.toLowerCase().trim();
    if (lower.includes('wide') || lower === 'ws') return 'WS';
    if (lower.includes('medium') && !lower.includes('close') || lower === 'ms') return 'MS';
    if (lower.includes('close-up') || lower.includes('closeup') || lower === 'cu') return 'CU';
    if (lower.includes('extreme') || lower === 'ecu') return 'ECU';
    if (lower.includes('medium close') || lower === 'mcu') return 'MCU';
    return 'MCU'; // default
}

/* ─── Conversational Commit ─── */

async function commitConversational(extraction: DevelopExtraction & { kind: 'conversational' }): Promise<CommitResult> {
    if (!extraction.storyVision || !extraction.projectName) {
        return {
            ok: false,
            reason: 'Missing project name or story vision',
            retryable: true,
        };
    }

    if (!extraction.sequenceMode) {
        return {
            ok: false,
            reason: 'Story mode (narrative/freeform) not yet determined',
            retryable: true,
        };
    }

    // ── Guard: ensure active project context (Pattern C) ──
    // All downstream store writes (wizard-store, story-store, project-store)
    // are project-scoped. Without an active project, they silently no-op,
    // producing a "success" that wrote nothing.
    //
    // After a hard page reload (New Project → /?mode=chat → /develop),
    // the project exists in IDB but useProjectHydration may not have
    // completed yet. Attempt rehydration here before failing.
    const storeState = useProjectStore.getState();
    let activeProject = storeState.project;
    // Hoisted so both the rehydration block and fallback telemetry block can access it
    let rememberedId: string | null = null;
    try { rememberedId = localStorage.getItem('storytown-active-project-id'); } catch { /* ok */ }
    console.log('[develop-commit] Guard check — in-memory project:', activeProject?.id ?? 'null', activeProject?.name ?? 'null', 'isHydrated:', storeState.isHydrated);
    if (!activeProject?.id) {
        // Try to rehydrate from IDB using the remembered project ID
        console.log('[develop-commit] No in-memory project — localStorage rememberedId:', rememberedId);
        if (rememberedId) {
            console.log('[develop-commit] Attempting IDB rehydration:', rememberedId);
            const loaded = await useProjectStore.getState().loadProjectByIdAsync(rememberedId);
            console.log('[develop-commit] IDB rehydration result:', loaded ? 'SUCCESS' : 'FAILED');
            if (loaded) {
                activeProject = useProjectStore.getState().project;
                console.log('[develop-commit] Post-rehydration project:', activeProject?.id, activeProject?.name);
            }
        }
    }
    if (!activeProject?.id) {
        // Last resort: auto-create a project from extraction data.
        // This handles the case where the user navigated directly to /develop
        // (e.g., via bookmark, URL bar, or a code path that skips WelcomePage)
        // and had a full conversation without an underlying project.
        const projectName = extraction.projectName || 'Untitled';
        console.warn('[develop-commit] No project found anywhere — auto-creating:', projectName);
        emitCommitEvent('ai_chat_auto_create_fallback', {
            surface: 'develop',
            projectName,
            hadRememberedId: !!rememberedId,
            referrer: typeof window !== 'undefined' ? window.location.href : 'unknown',
        });
        useProjectStore.getState().newProject(projectName);
        // Await IDB persistence so the project survives any subsequent navigation
        const newProj = useProjectStore.getState().project;
        if (newProj) {
            try {
                const { getRepository } = await import('@/lib/repository');
                const { isUnsavedBlankProject } = await import('@/stores/project-store');
                // Blank → not saved yet; the commit below fills it and the normal save takes over.
                if (!isUnsavedBlankProject(newProj)) await getRepository().saveProject(newProj);
            } catch (e) {
                console.warn('[develop-commit] Auto-create IDB persist failed (non-fatal):', e);
            }
            activeProject = newProj;
        }
    }
    if (!activeProject?.id) {
        console.error('[develop-commit] FATAL: Failed to create or load project. Aborting.');
        return {
            ok: false,
            reason: 'Failed to initialize project. Please try again.',
            retryable: true,
        };
    }
    console.log('[develop-commit] Active project:', activeProject.id, activeProject.name);

    try {
        // Build concept from treatment
        if (extraction.treatment || extraction.storyVision) {
            const concept = {
                id: 0,
                title: extraction.projectName || 'Untitled',
                structureUsed: 'from-chat',
                script: extraction.treatment || extraction.storyVision || '',
                storySummary: extraction.storyVision || '',
                treatment: extraction.treatment,
                shots: [],
                captions: '',
                cta: '',
                disclaimer: '',
                screenplay: '',
            };

            // Write concept to project-store (canonical SSoT)
            const projStore = useProjectStore.getState();
            if (projStore.project) {
                const existsInProject = projStore.project.concepts?.some(c => c.id === concept.id);
                if (existsInProject) {
                    projStore.updateConcept(concept.id, concept);
                } else {
                    projStore.addConcept(concept as import('@/lib/types').GeneratedConcept);
                }
                projStore.setSelectedConceptId(concept.id);
                console.log('[develop-commit] Concept written to project-store (from-chat, id:', concept.id, ')');
            }
        }

        // Set duration if captured
        if (extraction.duration) {
            const { usePipelineUIStore } = await import('@/stores/pipeline-ui-store');
            usePipelineUIStore.getState().setEditorialSettings({ targetDuration: extraction.duration });
        }

        // Advance pipeline phase
        useProjectStore.getState().setPhase('design');

        // Sync project name to project-store (the UI header reads from here, not wizard-store)
        if (extraction.projectName) {
            useProjectStore.getState().updateProjectMeta({ name: extraction.projectName });
            console.log('[develop-commit] Project name synced to project-store:', extraction.projectName);
        }

        // ── Write treatment directly to writing store (race-free) ──
        // This replaces the old localStorage round-trip that caused the
        // hydration race in use-story-projection.ts. The store action
        // handles TreatmentSection creation with proper ID and timestamp.
        //
        // NOTE (#51 — loud-failure shim): If an existing treatment is found,
        // we warn loudly but still write the new one alongside it. The old
        // "silent skip" hid bugs; the old "silent destroy" violated the #40
        // spec (which requires a confirmation modal). This shim is deliberately
        // non-destructive — the user sees both and can delete the stale one
        // manually. The proper re-accept modal lands with #40.
        if (extraction.treatment) {
            try {
                const ws = useWritingStore.getState();
                if (!ws.document) ws.loadForProject(activeProject.id);
                const existing = useWritingStore.getState().document?.treatment ?? [];
                if (existing.length > 0) {
                    console.warn(
                        '[ai-chat/develop-commit] Existing treatment detected (%d sections). ' +
                        'Writing new treatment alongside it. #40 will add a re-accept modal.',
                        existing.length
                    );
                }
                useWritingStore.getState().addTreatmentSection(extraction.treatment);
                // Flush immediately — navigation may happen before debounce fires
                useWritingStore.getState().persistNow();
                console.log('[ai-chat/develop-commit] Treatment written to writing store');
            } catch (err) {
                console.warn('[ai-chat/develop-commit] Writing store treatment write failed (non-fatal):', err);
            }
        }

        // ── Phase 1a: Write logline to story-store (Q1 — separate field) ──
        // Use storyVision as the logline source. It's the one-sentence pitch
        // the AD extracted from the conversation.
        if (extraction.storyVision) {
            try {
                const ws = useWritingStore.getState();
                if (!ws.document) ws.loadForProject(activeProject.id);
                useWritingStore.getState().setLogline(extraction.storyVision);
                useWritingStore.getState().persistNow();
                console.log('[ai-chat/develop-commit] Logline written to story-store:', extraction.storyVision.slice(0, 60) + '...');
            } catch (err) {
                console.warn('[ai-chat/develop-commit] Logline write failed (non-fatal):', err);
            }
        }

        console.log('[ai-chat/develop-commit] Conversational commit — wizard store hydrated:', {
            projectName: extraction.projectName,
            sequenceMode: extraction.sequenceMode,
            duration: extraction.duration,
            readiness: extraction.readiness,
        });

        return {
            ok: true,
            destination: 'writers-room',
            navigateTo: '/develop?tab=story',
            toast: 'Treatment locked in. Opening Story Development.',
        };
    } catch (err) {
        console.error('[ai-chat/develop-commit] Conversational error:', err);
        return {
            ok: false,
            reason: err instanceof Error ? err.message : 'Unknown error during commit',
            retryable: false,
        };
    }
}

/* ─── Structured Commit ─── */

async function commitStructured(extraction: StructuredDocumentExtraction): Promise<CommitResult> {
    if (!extraction.projectName) {
        return { ok: false, reason: 'No project name extracted', retryable: true };
    }
    if (!extraction.scenes?.length) {
        return { ok: false, reason: 'No scenes extracted', retryable: true };
    }

    const projectStore = useProjectStore.getState();

    // NOTE: No collision guard here. newProject() (Step 1) creates a fresh
    // project and replaces whatever's loaded — including the default test
    // fixture. The user explicitly clicked "Activate Project" which is
    // sufficient confirmation. The original v3 #5 guard and the isDirty
    // replacement both false-positived on cold start because:
    //   - v3 #5: default test project has scenes → rejected
    //   - isDirty: _mutate() sets isDirty:true during bible image rehydration
    // If we need a guard in the future, it must distinguish "user has
    // deliberately saved this project" from "internal housekeeping mutations".

    try {
        // ── Step 1: Create project ──
        projectStore.newProject(extraction.projectName);
        emitCommitEvent('ai_chat_commit', {
            surface: 'develop',
            step: 'newProject',
            projectName: extraction.projectName,
        });

        // ── Step 1b: Screenplay cleanup ──
        // Under Pattern C, screenplay-store auto-switches to the new project's
        // empty bucket when newProject() fires (project-store subscription).
        // No explicit reset needed — and calling reset() would destroy data
        // from other projects.

        // Re-read state after newProject (it creates a fresh project)
        const ps = useProjectStore.getState();

        // ── Step 2: Set project meta ──
        try {
            if (extraction.storyVision) {
                ps.updateProjectMeta({ storyVision: extraction.storyVision });
            }
            // Structured docs are scene-driven → narrative mode (v3 #3)
            ps.setSequenceMode('narrative');
        } catch (err) {
            emitCommitEvent('ai_chat_error', {
                surface: 'develop',
                category: 'commit_failed',
                step: 'setProjectMeta',
            });
            console.warn('[ai-chat/develop-commit] setProjectMeta failed:', err);
        }

        // ── Step 2b: Write treatment to writing store ──
        // Idempotency: only write if treatment is empty (prevents duplicates on re-commit)
        if (extraction.storyVision) {
            try {
                // Ensure writing store document is initialized (addTreatmentSection
                // silently no-ops if document is null)
                const ws = useWritingStore.getState();
                if (!ws.document) ws.loadForConcept(0);
                const hasExisting = useWritingStore.getState().document?.treatment?.length ?? 0;
                if (hasExisting === 0) {
                    useWritingStore.getState().addTreatmentSection(extraction.storyVision);
                    // Flush immediately — navigation may happen before debounce fires
                    useWritingStore.getState().persistNow();
                    console.log('[ai-chat/develop-commit] Treatment written to writing store (structured path)');
                } else {
                    console.log('[ai-chat/develop-commit] Treatment already exists — skipping (idempotency)');
                }
            } catch (err) {
                console.warn('[ai-chat/develop-commit] Writing store treatment write failed (non-fatal):', err);
            }
        }

        // ── Step 3: Set sequence mode (structured docs are scene-driven) ──
        try {
            ps.setSequenceMode('narrative');
        } catch (err) {
            console.warn('[ai-chat/develop-commit] setSequenceMode failed:', err);
        }

        // ── Step 4: Create bible entities FIRST (deduped) ──
        // Bible entities must exist before shot creation so the entity-name→ID
        // map is available for inline binding in the shot loop.
        // Reordered from old Step 5 → Step 4 per Finding #11 Required Change #1.
        const entityByName = new Map<string, import('@/lib/schema').BibleEntity>();
        try {
            const currentStore = useProjectStore.getState();

            // Normalize extraction entities: accept both "name" strings and { name, description } objects
            const normalizedChars = (extraction.characters || []).map(normalizeEntity);
            const normalizedLocs = (extraction.locations || []).map(normalizeEntity);

            if (normalizedChars.length) {
                for (const char of normalizedChars) {
                    // NOTE: Dedup uses case-insensitive exact name equality.
                    // This catches "officer" vs "Officer" but NOT "Officer Diaz" vs
                    // "the officer" vs "Doral police officer". For projects with
                    // ~5 entities this is fine. Longer screenplays may produce
                    // duplicates. Real fix: canonical-name resolution at extraction
                    // time (prompt instructs model to use most specific name form).
                    const exists = currentStore.entitiesByType('character')
                        .some((e) => e.name.toLowerCase() === char.name.toLowerCase());
                    if (!exists) {
                        const entity = currentStore.addBibleEntity('character', char.name, char.description);
                        entityByName.set(char.name.toLowerCase(), entity);
                    } else {
                        const existing = currentStore.entitiesByType('character')
                            .find((e) => e.name.toLowerCase() === char.name.toLowerCase());
                        if (existing) entityByName.set(char.name.toLowerCase(), existing);
                    }
                }
            }

            if (normalizedLocs.length) {
                for (const loc of normalizedLocs) {
                    const exists = currentStore.entitiesByType('location')
                        .some((e) => e.name.toLowerCase() === loc.name.toLowerCase());
                    if (!exists) {
                        const entity = currentStore.addBibleEntity('location', loc.name, loc.description);
                        entityByName.set(loc.name.toLowerCase(), entity);
                    } else {
                        const existing = currentStore.entitiesByType('location')
                            .find((e) => e.name.toLowerCase() === loc.name.toLowerCase());
                        if (existing) entityByName.set(loc.name.toLowerCase(), existing);
                    }
                }
            }

            console.log(`[ai-chat/develop-commit] Bible entities created: ${entityByName.size} (${normalizedChars.length} chars, ${normalizedLocs.length} locs)`);
        } catch (bibleErr) {
            emitCommitEvent('ai_chat_error', {
                surface: 'develop',
                category: 'commit_failed',
                step: 'addBibleEntity',
            });
            console.warn('[ai-chat/develop-commit] Bible entity creation failed (non-fatal):', bibleErr);
        }

        // ── Step 4b: the screenplay — every shot is tied to its script line AT CREATION ──
        // No screenplay yet → the scenes are written INTO it (a heading per scene, an action line per shot,
        // through the screenplay store's own updateLines — the Write page's door) and each shot is tied to the
        // line written from it. A screenplay already there → each shot is tied to its line by its words
        // (lib/script-line-match.ts); not sure → left untied and said so below. Never guessed.
        const notes: string[] = [];
        let plan: ScriptPlan | null = null;
        try {
            const existing = screenplayLinesOf(useProjectStore.getState().selectedConcept(), 'narrative');
            plan = planScriptTies(extraction.scenes, existing);
            if (plan.newLines) {
                const { useScreenplayStore } = await import('@/stores/screenplay-store');
                useScreenplayStore.getState().updateLines(plan.newLines, 'generated');
                const saved = new Set((screenplayLinesOf(useProjectStore.getState().selectedConcept(), 'narrative') ?? []).map((l) => l.id));
                if (!plan.newLines.every((l) => saved.has(l.id))) throw new Error('the screenplay did not save');
            }
        } catch (err) {
            plan = null;
            const why = err instanceof Error ? err.message : String(err);
            emitCommitEvent('ai_chat_error', { surface: 'develop', category: 'commit_failed', step: 'writeScreenplay' });
            console.error('[ai-chat/develop-commit] screenplay write failed:', err);
            notes.push(`The scenes were not written into the screenplay (${why}) — the shots are not tied to script lines; place them in Coverage.`);
        }
        const tieOf = (sceneIdx: number, shotIdx: number): Partial<import('@/lib/schema').ShotRow> => {
            if (!plan) return { source: 'auto' };
            const tie = plan.ties[sceneIdx]?.[shotIdx] ?? null;
            // A Writer's Room shot is the director's shot of those words: the script read never re-makes it.
            return tie ? { source: 'user', ...tieFields(tie) } : { source: 'user' };
        };
        let untied = 0;
        const shotFailures: string[] = [];

        // ── Step 5: Create scenes + shots with inline entity binding ──
        // Collect created ShotRow IDs to back-patch the synthetic concept (Option B, Finding #9).
        // Without this, synthetic concept has shotIds like "shot-0-1" while project-store
        // has UUIDs like "sr-abc123" → useShotSync's find() never matches → duplicates.
        // Inline binding: shotData.entity_refs is resolved against entityByName (built in Step 4)
        // directly in the shot loop — no post-hoc string lookup (Required Change #1).
        const createdShotIds: string[] = [];
        let substringFallbackCount = 0;
        for (let sceneIdx = 0; sceneIdx < extraction.scenes.length; sceneIdx++) {
            const sceneData = extraction.scenes[sceneIdx];

            try {
                const scene = useProjectStore.getState().addScene(sceneData.heading);

                // Set scene description as dramatic purpose
                if (sceneData.description) {
                    useProjectStore.getState().updateScene(scene.id, {
                        dramaticPurpose: sceneData.description,
                    });
                }

                // Calculate duration per shot
                const sceneDuration =
                    sceneData.timeEndSec != null && sceneData.timeStartSec != null
                        ? sceneData.timeEndSec - sceneData.timeStartSec
                        : 0;
                const shotCount = Math.max(sceneData.shots?.length || 1, 1);
                const perShotDuration = sceneDuration > 0 ? sceneDuration / shotCount : 3;

                // Create shot rows with inline entity binding
                if (sceneData.shots?.length) {
                    for (let shotIdx = 0; shotIdx < sceneData.shots.length; shotIdx++) {
                        const shotData = sceneData.shots[shotIdx];
                        try {
                            const tie = tieOf(sceneIdx, shotIdx);
                            if (plan && !tie.sourceLineIds) untied++;
                            const created = useProjectStore.getState().addShotRow(scene.id, shotData.action, {
                                scriptText: shotData.dialogue || undefined,
                                voiceover: shotData.voiceover || undefined,
                                shotFraming: mapFramingString(shotData.framing),
                                durationSeconds: perShotDuration,
                                status: 'suggested',
                                ...tie,
                            });
                            createdShotIds.push(created.id);

                            // ── INLINE ENTITY BINDING (Finding #11, Required Change #1) ──
                            // Bind using shotData.entity_refs directly — shotData and created
                            // are both in scope, no post-hoc string lookup needed.
                            // updateShotRow with characterIds/locationId triggers TRIGGER 2
                            // in project-store → resolveShotRefs() → resolvedRefs cached.
                            if (shotData.entity_refs?.length && entityByName.size > 0) {
                                const charIds: string[] = [];
                                let locId: string | undefined;
                                for (const refName of shotData.entity_refs) {
                                    const entity = entityByName.get(refName.toLowerCase());
                                    if (!entity) continue;
                                    if (entity.type === 'character') charIds.push(entity.id);
                                    if (entity.type === 'location' && !locId) locId = entity.id;
                                }
                                if (charIds.length > 0 || locId) {
                                    useProjectStore.getState().updateShotRow(created.id, {
                                        characterIds: charIds,
                                        locationId: locId,
                                    });
                                }
                            } else if (entityByName.size > 0) {
                                // Fallback: substring match when entity_refs is absent
                                // (legacy extractions without entity_refs).
                                // Logs a warning + emits telemetry so regressions in extraction quality are visible.
                                substringFallbackCount++;
                                console.warn(`[develop-commit] entity_refs missing on shot "${shotData.action.slice(0, 50)}..." — falling back to substring match`);
                                emitCommitEvent('ai_chat_entity_refs_fallback', {
                                    surface: 'develop',
                                    shotAction: shotData.action.slice(0, 80),
                                    entityCount: entityByName.size,
                                });
                                const actionLower = created.action.toLowerCase();
                                const charIds: string[] = [];
                                let locId: string | undefined;
                                for (const [name, entity] of entityByName) {
                                    if (actionLower.includes(name)) {
                                        if (entity.type === 'character') charIds.push(entity.id);
                                        if (entity.type === 'location' && !locId) locId = entity.id;
                                    }
                                }
                                if (charIds.length > 0 || locId) {
                                    useProjectStore.getState().updateShotRow(created.id, {
                                        characterIds: charIds,
                                        locationId: locId,
                                    });
                                }
                            }
                        } catch (shotErr) {
                            emitCommitEvent('ai_chat_error', {
                                surface: 'develop',
                                category: 'commit_failed',
                                step: 'addShotRow',
                                sceneIndex: sceneIdx,
                            });
                            console.error(`[ai-chat/develop-commit] addShotRow failed (scene ${sceneIdx}):`, shotErr);
                            // Loud: the director hears it in the commit result (count + reason), not just the console.
                            shotFailures.push(`scene ${sceneIdx + 1}: ${shotErr instanceof Error ? shotErr.message : String(shotErr)}`);
                        }
                    }
                } else {
                    // No shots — create one shot from scene description
                    const tie = tieOf(sceneIdx, 0);
                    if (plan && !tie.sourceLineIds) untied++;
                    const created = useProjectStore.getState().addShotRow(scene.id, sceneData.description, {
                        durationSeconds: perShotDuration,
                        status: 'suggested',
                        ...tie,
                    });
                    createdShotIds.push(created.id);
                }
            } catch (sceneErr) {
                emitCommitEvent('ai_chat_error', {
                    surface: 'develop',
                    category: 'commit_failed',
                    step: 'addScene',
                    sceneIndex: sceneIdx,
                });
                console.error(`[ai-chat/develop-commit] addScene failed (index ${sceneIdx}):`, sceneErr);
                notes.push(`Scene ${sceneIdx + 1} ("${sceneData.heading}") could not be made: ${sceneErr instanceof Error ? sceneErr.message : String(sceneErr)}.`);
                // Continue with next scene — don't abort the whole commit
            }
        }
        if (shotFailures.length) {
            notes.unshift(`${shotFailures.length} shot${shotFailures.length === 1 ? '' : 's'} could not be made (${shotFailures.join('; ')}).`);
        }
        if (untied) {
            notes.push(`${untied} shot${untied === 1 ? '' : 's'} not tied to a line — place ${untied === 1 ? 'it' : 'them'} in Coverage.`);
        }

        // Step 5b removed (Slice 6): wizard-store back-patch no longer needed.
        // project-store shotRows have canonical UUIDs — no synthetic concept to align.

        // ── Step 6: Advance phase ──
        useProjectStore.getState().setPhase('design');

        // ── Step 7: Flush to IDB immediately ──
        // scheduleSave uses a 1s debounce — if the user navigates within
        // that window the project is lost. saveNow() is the immediate path.
        // NOTE: saveNow() automatically captures a wizard snapshot
        // (form, output, selectedConceptId, currentStep) into the project
        // before persisting, so the synthetic concept survives page reloads.
        useProjectStore.getState().saveNow();

        const finalProject = useProjectStore.getState().project;
        const boundShotCount = finalProject?.shotRows.filter(sr => (sr.characterIds?.length ?? 0) > 0 || sr.locationId).length ?? 0;
        console.log('[ai-chat/develop-commit] Structured commit complete:', {
            projectName: extraction.projectName,
            scenes: finalProject?.scenes.length,
            shots: finalProject?.shotRows.length,
            entities: finalProject?.bibleEntities.length,
            boundShots: boundShotCount,
            substringFallbacks: substringFallbackCount,
        });

        return {
            ok: true,
            destination: 'storyboard',
            navigateTo: '/?mode=visualize',
            toast: `Project created with ${extraction.scenes.length} scenes.${notes.length ? ' ' + notes.join(' ') : ''} Opening Storyboard.`,
            ...(notes.length ? { notes } : {}),
        };
    } catch (err) {
        console.error('[ai-chat/develop-commit] Structured commit error:', err);
        return {
            ok: false,
            reason: err instanceof Error ? err.message : 'Unknown error during structured commit',
            retryable: false,
        };
    }
}

/* ─── Beatsheet Commit ─── */

/** Land deterministically-mapped beats into the current project's story
 *  document. No LLM was involved anywhere on this path. Honest failures
 *  only — no silent no-ops (addBeat no-ops on a null document, so we
 *  guard and report instead). */
async function commitBeatsheet(extraction: BeatsheetCommitExtraction): Promise<CommitResult> {
    if (!extraction.beats?.length) {
        return { ok: false, reason: 'No beats to land', retryable: false };
    }

    const project = useProjectStore.getState().project;
    if (!project?.id) {
        return {
            ok: false,
            reason: 'No active project — open or create a project first, then land the beats.',
            retryable: true,
        };
    }

    // Ensure the writing document exists (loadForProject is sync + idempotent)
    useWritingStore.getState().loadForProject(project.id);
    if (!useWritingStore.getState().document) {
        return {
            ok: false,
            reason: 'Story document failed to load — nothing was written.',
            retryable: true,
        };
    }

    // Merge guard (§7): 'replace' clears the existing structure first —
    // an explicit user choice from the proposal card, never a default.
    if (extraction.mode === 'replace') {
        const existing = [...(useWritingStore.getState().document?.beats ?? [])];
        for (const b of existing) {
            useWritingStore.getState().deleteBeat(b.id);
        }
    }

    for (const b of extraction.beats) {
        useWritingStore.getState().addBeat(b.text, undefined, {
            dramaticPurpose: b.dramaticPurpose,
            emotionalTone: b.emotionalTone,
            voiceOver: b.voiceOver,
        });
    }

    emitCommitEvent('ai_chat_commit', {
        surface: 'develop',
        step: 'beatsheet',
        beatCount: extraction.beats.length,
    });

    return {
        ok: true,
        toast: `${extraction.beats.length} beats landed in your story.`,
    };
}

/* ─── Loose-End Commit ─── */

/** Guard shared by the small landing paths: an active project must exist
 *  and the writing document must load. Returns null + a CommitResult
 *  failure when it can't — no silent no-ops. */
function requireStoryDocument(): CommitResult | null {
    const project = useProjectStore.getState().project;
    if (!project?.id) {
        return {
            ok: false,
            reason: 'No active project — open or create a project first.',
            retryable: true,
        };
    }
    useWritingStore.getState().loadForProject(project.id);
    if (!useWritingStore.getState().document) {
        return {
            ok: false,
            reason: 'Story document failed to load — nothing was written.',
            retryable: true,
        };
    }
    return null;
}

async function commitLooseEnd(extraction: LooseEndCommitExtraction): Promise<CommitResult> {
    if (!extraction.text?.trim()) {
        return { ok: false, reason: 'Nothing to place', retryable: false };
    }

    if (extraction.target === 'final-beat') {
        const guard = requireStoryDocument();
        if (guard) return guard;
        useWritingStore.getState().addBeat(extraction.text);
        emitCommitEvent('ai_chat_commit', { surface: 'develop', step: 'loose-end', target: 'final-beat' });
        return { ok: true, toast: `"${extraction.label}" landed as your final beat.` };
    }

    if (extraction.target === 'project-title') {
        const ps = useProjectStore.getState();
        if (!ps.project?.id) {
            return { ok: false, reason: 'No active project — open or create a project first.', retryable: true };
        }
        const title = extraction.text.split('\n')[0].trim();
        ps.updateProjectMeta({ name: title });
        emitCommitEvent('ai_chat_commit', { surface: 'develop', step: 'loose-end', target: 'project-title' });
        return { ok: true, toast: `Project named "${title}".` };
    }

    // story-vision
    const ps = useProjectStore.getState();
    if (!ps.project?.id) {
        return { ok: false, reason: 'No active project — open or create a project first.', retryable: true };
    }
    const existing = ps.project.storyVision || '';
    ps.updateProjectMeta({
        storyVision: existing ? `${existing}\n\n${extraction.text}` : extraction.text,
    });
    emitCommitEvent('ai_chat_commit', { surface: 'develop', step: 'loose-end', target: 'story-vision' });
    return { ok: true, toast: `"${extraction.label}" added to your story vision.` };
}

/* ─── Beat Revision Commit ─── */

/** Apply user-approved beat rewrites. Only the text changes — the beat's
 *  riders, links, and position stay. Fails honestly on any index that
 *  doesn't match the current structure (no partial silent apply). */
async function commitBeatRevision(extraction: BeatRevisionCommitExtraction): Promise<CommitResult> {
    if (!extraction.revisions?.length) {
        return { ok: false, reason: 'No revisions to apply', retryable: false };
    }
    const guard = requireStoryDocument();
    if (guard) return guard;

    const doc = useWritingStore.getState().document!;
    const sorted = [...doc.beats].sort((a, b) => a.order - b.order);

    // Validate every target BEFORE applying any (all-or-nothing)
    for (const r of extraction.revisions) {
        if (!sorted[r.order]) {
            return {
                ok: false,
                reason: `Beat ${r.order + 1} doesn't exist anymore — the structure changed. Ask for a fresh proposal.`,
                retryable: false,
            };
        }
        if (!r.after?.trim()) {
            return { ok: false, reason: `Empty rewrite for beat ${r.order + 1} — nothing applied.`, retryable: false };
        }
    }

    for (const r of extraction.revisions) {
        useWritingStore.getState().updateBeat(sorted[r.order].id, r.after);
    }

    emitCommitEvent('ai_chat_commit', {
        surface: 'develop',
        step: 'beat-revision',
        revisionCount: extraction.revisions.length,
    });
    return {
        ok: true,
        toast: `${extraction.revisions.length} beat${extraction.revisions.length === 1 ? '' : 's'} revised.`,
    };
}

/* ─── Visual Bible Commit ─── */

/** Land approved looks into the Bible. Matched subjects APPEND to the
 *  entity's look field (never overwrite user content); unmatched
 *  subjects become new entities. All through project-store. */
async function commitVisualBible(extraction: VisualBibleCommitExtraction): Promise<CommitResult> {
    if (!extraction.subjects?.length && !extraction.visualTone) {
        return { ok: false, reason: 'Nothing to land', retryable: false };
    }
    const ps = useProjectStore.getState();
    if (!ps.project?.id) {
        return { ok: false, reason: 'No active project — open or create a project first.', retryable: true };
    }

    const appendText = (existing: string | undefined, addition: string) =>
        existing?.trim() ? `${existing.trim()}\n\n${addition}` : addition;

    if (extraction.visualTone) {
        ps.updateProjectMeta({
            visualTone: appendText(ps.project.visualTone, extraction.visualTone),
        });
    }

    // The Bible card reads entity.atmosphere as the compound
    // "timeOfDay, weather" (split on ', '; part 2 = the Atmosphere/
    // Weather box) and entity.description as the Key Features list.
    // Look text must land as ONE comma-free chunk in the weather slot
    // so the card shows it where the user expects (owner, 07-12).
    const asWeatherChunk = (look: string) =>
        look.split('\n').join(' · ').replace(/,\s*/g, ' ');
    const withLookInWeather = (existingAtmos: string | undefined, look: string) => {
        const parts = (existingAtmos || '').split(', ');
        const tod = parts[0] || 'unspecified';
        const existingWeather = parts.slice(1).join(' ').trim();
        const chunk = asWeatherChunk(look);
        return `${tod}, ${existingWeather ? `${existingWeather} · ` : ''}${chunk}`;
    };

    // One Story Bible (H-RUN-65): a character's look lands in the entry's look paragraph and the costume in its
    // wardrobe — through the Story Bible's own actions, where the picture maker reads them. A place keeps the
    // look in its Atmosphere / Weather (updateLocation). Appends; never overwrites the director's words.
    const bibleActions = await import('@/lib/bible-actions');
    let landed = 0;
    let created = 0;
    for (const s of extraction.subjects) {
        if (!s.look?.trim()) continue;
        const entities = useProjectStore.getState().project?.bibleEntities ?? [];
        const existing = s.matchId ? entities.find((e) => e.id === s.matchId) : undefined;
        const charWords = { look: s.look, ...(s.costume ? { wardrobe: s.costume } : {}) };
        if (existing) {
            if (existing.type === 'location') {
                const [tod, ...weather] = withLookInWeather(existing.atmosphere, s.look).split(', ');
                bibleActions.updateLocation(existing.id, { timeOfDay: tod, weather: weather.join(', ') });
            } else {
                bibleActions.writeEntry(existing.id, charWords, 'append');
            }
            landed++;
        } else {
            bibleActions.createEntry(s.entityType, s.name, s.entityType === 'location' ? {} : charWords,
                s.entityType === 'location' ? { atmosphere: withLookInWeather(undefined, s.look) } : {});
            created++;
        }
    }

    emitCommitEvent('ai_chat_commit', {
        surface: 'develop',
        step: 'visual-bible',
        landed,
        created,
        tone: !!extraction.visualTone,
    });
    const parts = [
        landed ? `${landed} look${landed === 1 ? '' : 's'} added to your Bible` : '',
        created ? `${created} new ${created === 1 ? 'entity' : 'entities'} created` : '',
        extraction.visualTone ? 'visual tone set' : '',
    ].filter(Boolean);
    return { ok: true, toast: `${parts.join(', ')}.` };
}

/* ─── Look Revision Commit ─── */

/** Apply user-approved look rewrites. Validates every target before
 *  applying any (all-or-nothing). Locations keep their time-of-day
 *  (the look lands in the weather slot the Bible card displays);
 *  characters replace description only. */
async function commitLookRevision(extraction: LookRevisionCommitExtraction): Promise<CommitResult> {
    if (!extraction.revisions?.length) {
        return { ok: false, reason: 'No look revisions to apply', retryable: false };
    }
    const ps = useProjectStore.getState();
    if (!ps.project?.id) {
        return { ok: false, reason: 'No active project — open or create a project first.', retryable: true };
    }
    const entities = ps.project.bibleEntities ?? [];
    for (const r of extraction.revisions) {
        if (!entities.find((e) => e.id === r.entityId)) {
            return {
                ok: false,
                reason: 'One of the entities no longer exists — the Bible changed. Ask for a fresh proposal.',
                retryable: false,
            };
        }
        if (!r.after?.trim()) {
            return { ok: false, reason: 'Empty look rewrite — nothing applied.', retryable: false };
        }
    }

    const asWeatherChunk = (look: string) =>
        look.split('\n').join(' · ').replace(/,\s*/g, ' ');

    for (const r of extraction.revisions) {
        const entity = useProjectStore.getState().project!.bibleEntities.find((e) => e.id === r.entityId)!;
        if (entity.type === 'location') {
            // the Story Bible's own Atmosphere / Weather (keeps the time of day)
            const tod = (entity.atmosphere || '').split(', ')[0] || 'unspecified';
            (await import('@/lib/bible-actions')).updateLocation(entity.id, { timeOfDay: tod, weather: asWeatherChunk(r.after) });
        } else {
            // One Story Bible: a character's look IS the entry's look paragraph (the picture maker's input).
            (await import('@/lib/bible-actions')).writeEntry(entity.id, { look: r.after });
        }
    }

    emitCommitEvent('ai_chat_commit', {
        surface: 'develop',
        step: 'look-revision',
        revisionCount: extraction.revisions.length,
    });
    return {
        ok: true,
        toast: `${extraction.revisions.length} look${extraction.revisions.length === 1 ? '' : 's'} revised in your Bible.`,
    };
}

/* ─── Treatment Commit ─── */

/** Land an approved treatment: vision appends to project meta, the
 *  document's prose becomes a treatment section (never rewritten),
 *  approved new entities join the Bible. */
async function commitTreatment(extraction: TreatmentCommitExtraction): Promise<CommitResult> {
    if (!extraction.treatmentText?.trim()) {
        return { ok: false, reason: 'No treatment text to land', retryable: false };
    }
    const guard = requireStoryDocument();
    if (guard) return guard;

    const ps = useProjectStore.getState();
    if (extraction.storyVision?.trim()) {
        const existing = ps.project?.storyVision || '';
        ps.updateProjectMeta({
            storyVision: existing.trim()
                ? `${existing.trim()}\n\n${extraction.storyVision.trim()}`
                : extraction.storyVision.trim(),
        });
    }

    useWritingStore.getState().addTreatmentSection(extraction.treatmentText);

    let created = 0;
    for (const name of extraction.newCharacters ?? []) {
        if (name?.trim()) { ps.addBibleEntity('character', name.trim()); created++; }
    }
    for (const name of extraction.newLocations ?? []) {
        if (name?.trim()) { ps.addBibleEntity('location', name.trim()); created++; }
    }

    emitCommitEvent('ai_chat_commit', {
        surface: 'develop',
        step: 'treatment',
        entitiesCreated: created,
        visionSet: !!extraction.storyVision,
    });
    const parts = [
        'treatment landed',
        extraction.storyVision ? 'story vision updated' : '',
        created ? `${created} new ${created === 1 ? 'entity' : 'entities'}` : '',
    ].filter(Boolean);
    return { ok: true, toast: `${parts.join(', ')}.` };
}

/* ─── Main Handler (dispatches on kind) ─── */

/**
 * developCommitHandler — the unified commit handler for the 'develop' surface.
 *
 * Dispatches to conversational or structured path based on `extraction.kind`.
 * If `kind` is missing (legacy/default), falls back to conversational.
 */
export const developCommitHandler: CommitHandler<DevelopCommitExtraction> = async ({
    extraction,
}): Promise<CommitResult> => {
    const kind = extraction.kind || 'conversational';

    if (kind === 'structured') {
        return commitStructured(extraction as StructuredDocumentExtraction);
    }
    if (kind === 'beatsheet') {
        return commitBeatsheet(extraction as BeatsheetCommitExtraction);
    }
    if (kind === 'loose-end') {
        return commitLooseEnd(extraction as LooseEndCommitExtraction);
    }
    if (kind === 'beat-revision') {
        return commitBeatRevision(extraction as BeatRevisionCommitExtraction);
    }
    if (kind === 'visual-bible') {
        return commitVisualBible(extraction as VisualBibleCommitExtraction);
    }
    if (kind === 'look-revision') {
        return commitLookRevision(extraction as LookRevisionCommitExtraction);
    }
    if (kind === 'treatment') {
        return commitTreatment(extraction as TreatmentCommitExtraction);
    }
    return commitConversational(extraction as DevelopExtraction & { kind: 'conversational' });
};
