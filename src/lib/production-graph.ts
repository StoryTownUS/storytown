/* ═══════════════════════════════════════════════════════════════
   Production Graph — The First AD

   Deterministic state machine that scans the Project and answers:
     - What's stale?  (scene edited but shots not updated)
     - What's missing? (shot references undefined character)
     - What's blocked? (can't generate — no location defined)
     - What needs attention next?

   NO AI. NO LLM. Pure computation on the existing data.

   This is the truth layer. Every rule is explicit and auditable.
   ═══════════════════════════════════════════════════════════════ */

import type { Project, Scene, BibleEntity } from '@/lib/schema';

/* ─── Node Types ─── */

export type NodeType = 'scene' | 'shot' | 'character' | 'location' | 'object';

export type NodeHealth =
    | 'healthy'       // all dependencies met, up to date
    | 'stale'         // upstream changed, needs review
    | 'incomplete'    // missing required data
    | 'blocked'       // dependency not met, cannot proceed
    | 'orphaned';     // no upstream reference

export interface ProductionNode {
    id: string;
    type: NodeType;
    name: string;
    health: NodeHealth;
    /** What's wrong (empty if healthy) */
    issues: ProductionIssue[];
    /** IDs this node depends on */
    dependsOn: string[];
    /** IDs that depend on this node */
    dependedBy: string[];
}

/* ─── Issue Types ─── */

export type IssueSeverity = 'info' | 'warning' | 'blocker';

export type IssueCode =
    | 'shot_stale'              // scene revised after shot was created
    | 'character_undefined'     // shot references character not in Bible
    | 'location_undefined'      // scene has no location defined
    | 'character_no_image'      // character has no reference image
    | 'location_no_image'       // location has no reference image
    | 'shot_no_scene'           // shot has no parent scene
    | 'scene_no_shots'          // scene has no shots planned
    | 'shot_no_image'           // approved shot has no generated image
    | 'shot_no_prompt'          // shot has no generation prompt
    | 'orphan_entity'           // bible entity not referenced by any shot
    | 'missing_dialogue'        // scene has characters but no dialogue
    | 'sequence_gap';           // shot ordering has gaps

export interface ProductionIssue {
    code: IssueCode;
    severity: IssueSeverity;
    /** Human-readable description */
    message: string;
    /** ID of the node with the issue */
    nodeId: string;
    /** ID of the related node (e.g., the missing character) */
    relatedNodeId?: string;
}

/* ─── Production Graph ─── */

export interface ProductionGraph {
    /** All nodes indexed by ID */
    nodes: Map<string, ProductionNode>;
    /** All issues found */
    issues: ProductionIssue[];
    /** Summary counts */
    summary: GraphSummary;
    /** When this graph was last computed */
    computedAt: number;
}

export interface GraphSummary {
    totalScenes: number;
    totalShots: number;
    totalCharacters: number;
    totalLocations: number;
    healthyCount: number;
    staleCount: number;
    incompleteCount: number;
    blockedCount: number;
    orphanedCount: number;
    /** Top priority: what needs attention RIGHT NOW */
    nextAction: string | null;
}

/* ─── Graph Builder ─── */

/**
 * Scan a Project and build the complete dependency graph.
 * Pure function — no side effects, no state mutation.
 *
 * Rules (deterministic, zero AI):
 *
 * IF scene.revision > shot.basedOnSceneRevision → shot is STALE
 * IF shot.characterIds contains ID not in bibleEntities → BLOCKED
 * IF scene has no locationId AND no shots have locationId → INCOMPLETE
 * IF bible entity has no shotIds referencing it → ORPHANED
 * IF shot.status === 'approved' AND no media.imageRef → INCOMPLETE
 */
export function buildProductionGraph(project: Project): ProductionGraph {
    const nodes = new Map<string, ProductionNode>();
    const issues: ProductionIssue[] = [];

    // Index entities for fast lookup
    const entityMap = new Map<string, BibleEntity>();
    for (const entity of project.bibleEntities) {
        entityMap.set(entity.id, entity);
    }

    const sceneMap = new Map<string, Scene>();
    for (const scene of project.scenes) {
        sceneMap.set(scene.id, scene);
    }

    // Track which entities are actually referenced
    const referencedEntityIds = new Set<string>();

    // ── Build Scene Nodes ──

    for (const scene of project.scenes) {
        const sceneShots = project.shotRows.filter(s => s.sceneId === scene.id);
        const sceneIssues: ProductionIssue[] = [];
        const dependsOn: string[] = [];
        const dependedBy: string[] = sceneShots.map(s => s.id);

        // Check: scene has shots?
        if (sceneShots.length === 0) {
            sceneIssues.push({
                code: 'scene_no_shots',
                severity: 'info',
                message: `Scene "${scene.heading}" has no shots planned`,
                nodeId: scene.id,
            });
        }

        // Check: scene characters are defined?
        for (const charId of scene.characterIds) {
            dependsOn.push(charId);
            referencedEntityIds.add(charId);
            if (!entityMap.has(charId)) {
                sceneIssues.push({
                    code: 'character_undefined',
                    severity: 'warning',
                    message: `Scene "${scene.heading}" references undefined character "${charId}"`,
                    nodeId: scene.id,
                    relatedNodeId: charId,
                });
            }
        }

        const health = sceneIssues.some(i => i.severity === 'blocker') ? 'blocked'
            : sceneIssues.some(i => i.severity === 'warning') ? 'incomplete'
            : sceneIssues.length > 0 ? 'stale'
            : 'healthy';

        nodes.set(scene.id, {
            id: scene.id,
            type: 'scene',
            name: scene.heading,
            health,
            issues: sceneIssues,
            dependsOn,
            dependedBy,
        });

        issues.push(...sceneIssues);
    }

    // ── Build Shot Nodes ──

    for (const shot of project.shotRows) {
        const shotIssues: ProductionIssue[] = [];
        const dependsOn: string[] = [shot.sceneId];
        const scene = sceneMap.get(shot.sceneId);

        // Check: shot's scene exists?
        if (!scene) {
            shotIssues.push({
                code: 'shot_no_scene',
                severity: 'blocker',
                message: `Shot "${shot.beatLabel || shot.id}" has no parent scene`,
                nodeId: shot.id,
            });
        }

        // Check: shot is stale? (scene revised after shot was created)
        if (scene && shot.basedOnSceneRevision < scene.revision) {
            shotIssues.push({
                code: 'shot_stale',
                severity: 'warning',
                message: `Shot "${shot.beatLabel || shot.id}" is based on scene revision ${shot.basedOnSceneRevision}, but scene is at revision ${scene.revision}`,
                nodeId: shot.id,
                relatedNodeId: scene.id,
            });
        }

        // Check: shot references undefined characters?
        for (const charId of shot.characterIds) {
            dependsOn.push(charId);
            referencedEntityIds.add(charId);
            if (!entityMap.has(charId)) {
                shotIssues.push({
                    code: 'character_undefined',
                    severity: 'blocker',
                    message: `Shot "${shot.beatLabel || shot.id}" references undefined character "${charId}"`,
                    nodeId: shot.id,
                    relatedNodeId: charId,
                });
            }
        }

        // Check: shot references undefined location?
        if (shot.locationId) {
            dependsOn.push(shot.locationId);
            referencedEntityIds.add(shot.locationId);
            if (!entityMap.has(shot.locationId)) {
                shotIssues.push({
                    code: 'location_undefined',
                    severity: 'warning',
                    message: `Shot "${shot.beatLabel || shot.id}" references undefined location "${shot.locationId}"`,
                    nodeId: shot.id,
                    relatedNodeId: shot.locationId,
                });
            }
        }

        // Check: shot has no prompt?
        if (!shot.prompt && shot.status !== 'archived') {
            shotIssues.push({
                code: 'shot_no_prompt',
                severity: 'info',
                message: `Shot "${shot.beatLabel || shot.id}" has no generation prompt`,
                nodeId: shot.id,
            });
        }

        // Check: approved/done shot has no image?
        if ((shot.status === 'approved' || shot.status === 'done') && !shot.media?.imageRef) {
            shotIssues.push({
                code: 'shot_no_image',
                severity: 'info',
                message: `Shot "${shot.beatLabel || shot.id}" is ${shot.status} but has no image`,
                nodeId: shot.id,
            });
        }

        // Track referenced props
        for (const propId of (shot.propIds || [])) {
            dependsOn.push(propId);
            referencedEntityIds.add(propId);
        }

        const health = shotIssues.some(i => i.severity === 'blocker') ? 'blocked'
            : shot.screenplaySyncStatus === 'needs_review' ? 'stale'
            : shotIssues.some(i => i.severity === 'warning') ? 'incomplete'
            : 'healthy';

        nodes.set(shot.id, {
            id: shot.id,
            type: 'shot',
            name: shot.beatLabel || shot.action?.slice(0, 40) || shot.id,
            health,
            issues: shotIssues,
            dependsOn,
            dependedBy: [],
        });

        issues.push(...shotIssues);
    }

    // ── Build Entity Nodes ──

    for (const entity of project.bibleEntities) {
        if (entity.type === 'lora') continue; // a project LoRA is not a story entity (never an orphan)
        const entityIssues: ProductionIssue[] = [];
        const dependedBy = project.shotRows
            .filter(s =>
                s.characterIds.includes(entity.id) ||
                s.locationId === entity.id ||
                (s.propIds || []).includes(entity.id)
            )
            .map(s => s.id);

        const entityType: NodeType = entity.type === 'character' ? 'character'
            : entity.type === 'location' ? 'location'
            : 'object';

        // Check: entity not referenced by any shot?
        if (!referencedEntityIds.has(entity.id) && dependedBy.length === 0) {
            entityIssues.push({
                code: 'orphan_entity',
                severity: 'info',
                message: `${entity.type} "${entity.name}" is not referenced by any shot`,
                nodeId: entity.id,
            });
        }

        // Check: character has no image?
        if (entity.type === 'character' && !entity.imageUrl && !entity.media?.imageRef) {
            entityIssues.push({
                code: 'character_no_image',
                severity: 'info',
                message: `Character "${entity.name}" has no reference image`,
                nodeId: entity.id,
            });
        }

        // Check: location has no image?
        if (entity.type === 'location' && !entity.imageUrl && !entity.media?.imageRef) {
            entityIssues.push({
                code: 'location_no_image',
                severity: 'info',
                message: `Location "${entity.name}" has no reference image`,
                nodeId: entity.id,
            });
        }

        const health = entityIssues.some(i => i.code === 'orphan_entity') ? 'orphaned'
            : entityIssues.length > 0 ? 'incomplete'
            : 'healthy';

        nodes.set(entity.id, {
            id: entity.id,
            type: entityType,
            name: entity.name,
            health,
            issues: entityIssues,
            dependsOn: [],
            dependedBy,
        });

        issues.push(...entityIssues);
    }

    // ── Build Summary ──

    const healthCounts = { healthy: 0, stale: 0, incomplete: 0, blocked: 0, orphaned: 0 };
    for (const node of nodes.values()) {
        healthCounts[node.health]++;
    }

    const nextAction = determineNextAction(issues, project);

    const summary: GraphSummary = {
        totalScenes: project.scenes.length,
        totalShots: project.shotRows.length,
        totalCharacters: project.bibleEntities.filter(e => e.type === 'character').length,
        totalLocations: project.bibleEntities.filter(e => e.type === 'location').length,
        healthyCount: healthCounts.healthy,
        staleCount: healthCounts.stale,
        incompleteCount: healthCounts.incomplete,
        blockedCount: healthCounts.blocked,
        orphanedCount: healthCounts.orphaned,
        nextAction,
    };

    return {
        nodes,
        issues,
        summary,
        computedAt: Date.now(),
    };
}

/* ─── Next Action Determination ─── */

/**
 * Determine what needs attention RIGHT NOW.
 * Priority: blocker → stale shots → missing images → incomplete entities
 */
function determineNextAction(issues: ProductionIssue[], _project: Project): string | null {
    // Priority 1: Blockers
    const blockers = issues.filter(i => i.severity === 'blocker');
    if (blockers.length > 0) {
        return `🚫 ${blockers.length} blocker${blockers.length > 1 ? 's' : ''}: ${blockers[0].message}`;
    }

    // Priority 2: Stale shots
    const staleShots = issues.filter(i => i.code === 'shot_stale');
    if (staleShots.length > 0) {
        return `⚠️ ${staleShots.length} shot${staleShots.length > 1 ? 's' : ''} out of sync with screenplay`;
    }

    // Priority 3: Missing character images (affects generation quality)
    const noCharImg = issues.filter(i => i.code === 'character_no_image');
    if (noCharImg.length > 0) {
        return `📷 ${noCharImg.length} character${noCharImg.length > 1 ? 's' : ''} need reference images`;
    }

    // Priority 4: Missing location images
    const noLocImg = issues.filter(i => i.code === 'location_no_image');
    if (noLocImg.length > 0) {
        return `📷 ${noLocImg.length} location${noLocImg.length > 1 ? 's' : ''} need reference images`;
    }

    // Priority 5: Scenes without shots
    const noShots = issues.filter(i => i.code === 'scene_no_shots');
    if (noShots.length > 0) {
        return `📋 ${noShots.length} scene${noShots.length > 1 ? 's' : ''} need shot planning`;
    }

    return null;
}

/* ─── Queries ─── */

/** Get all issues for a specific node */
export function getNodeIssues(graph: ProductionGraph, nodeId: string): ProductionIssue[] {
    return graph.nodes.get(nodeId)?.issues || [];
}

/** Get all stale shots for a scene */
export function getStaleShots(graph: ProductionGraph, sceneId: string): ProductionNode[] {
    return Array.from(graph.nodes.values()).filter(n =>
        n.type === 'shot' &&
        n.health === 'stale' &&
        n.dependsOn.includes(sceneId)
    );
}

/** Get all blocked nodes */
export function getBlockedNodes(graph: ProductionGraph): ProductionNode[] {
    return Array.from(graph.nodes.values()).filter(n => n.health === 'blocked');
}

/** Get all orphaned entities */
export function getOrphanedEntities(graph: ProductionGraph): ProductionNode[] {
    return Array.from(graph.nodes.values()).filter(n => n.health === 'orphaned');
}

/** Get issues grouped by severity */
export function getIssuesBySeverity(graph: ProductionGraph): Record<IssueSeverity, ProductionIssue[]> {
    return {
        blocker: graph.issues.filter(i => i.severity === 'blocker'),
        warning: graph.issues.filter(i => i.severity === 'warning'),
        info: graph.issues.filter(i => i.severity === 'info'),
    };
}

/** Get a compact "wake-up context" string (~170 tokens) for OT system prompt injection */
export function getWakeUpContext(graph: ProductionGraph, projectName: string): string {
    const s = graph.summary;
    const parts: string[] = [
        `Project: "${projectName}" | ${s.totalScenes} scenes, ${s.totalShots} shots, ${s.totalCharacters} chars, ${s.totalLocations} locs`,
    ];

    if (s.blockedCount > 0) parts.push(`🚫 ${s.blockedCount} blocked`);
    if (s.staleCount > 0) parts.push(`⚠️ ${s.staleCount} stale`);
    if (s.incompleteCount > 0) parts.push(`📝 ${s.incompleteCount} incomplete`);
    if (s.orphanedCount > 0) parts.push(`👻 ${s.orphanedCount} orphaned`);
    if (s.nextAction) parts.push(`Next: ${s.nextAction}`);

    return parts.join('\n');
}

/** Get downstream nodes affected by a change to a specific node */
export function getDownstream(graph: ProductionGraph, nodeId: string): ProductionNode[] {
    const visited = new Set<string>();
    const result: ProductionNode[] = [];

    function walk(id: string) {
        const node = graph.nodes.get(id);
        if (!node || visited.has(id)) return;
        visited.add(id);
        result.push(node);
        for (const depId of node.dependedBy) {
            walk(depId);
        }
    }

    // Start from the node's dependents (not the node itself)
    const startNode = graph.nodes.get(nodeId);
    if (startNode) {
        for (const depId of startNode.dependedBy) {
            walk(depId);
        }
    }

    return result;
}
