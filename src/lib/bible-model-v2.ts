/* ═══════════════════════════════════════════════════════════════
   Bible Model v2 — PROPOSAL (Phase 1 of the deep-extraction spec)
   ───────────────────────────────────────────────────────────────
   This file is a DRAFT. It is imported NOWHERE yet — it compiles in
   isolation so the owner/Axon can review concrete types before any
   change ripples through schema.ts (the constitution, 9 consumers).

   Design goals (from .hermes/plans/bible-extraction-spec.md):
   - Five card types joined by Looks: Character, Wardrobe, Makeup,
     Location, Prop.
   - Character = spine + Looks (states over time).
   - Location = spine + Zones (spatial) + States (temporal).
   - Scene↔entity INDEX is first-class (retrieval + scene-anchored naming).
   - Two-register extraction (faithful vs generative); creative output
     is flagged + carries a rationale (the trust line).

   RECONCILIATION NOTE: schema.ts ALREADY has BibleEntity.looks
   (CharacterLook) and BibleEntity.zones (LocationZone). v2 EXTENDS
   those rather than replacing them — see bible-model-v2-proposal.md
   for the exact additive migration.
   ═══════════════════════════════════════════════════════════════ */

/* ─── Card taxonomy ─── */
// Extends the current union ('character' | 'location' | 'object')
// with two NEW first-class card types. 'object' is kept as the prop type
// (renamed conceptually to "prop" in UI; the stored value stays 'object'
// for back-compat with existing projects).
export type BibleCardType =
    | 'character'
    | 'wardrobe'   // NEW — garments/accessories as their own trackable cards
    | 'makeup'     // NEW — makeup/FX states as their own trackable cards
    | 'location'
    | 'object';    // = Prop (kept as 'object' for stored-data back-compat)

/* ─── Scene anchor — the address half of every name (spec §2.7) ─── */
export interface SceneAnchor {
    sceneId: string;      // FK → Scene.id
    sceneNumber: number;  // 1-based, for display ("Sc.4")
}

/* ─── Provenance — the trust line (spec §3 register + flag) ─── */
export interface EntityProvenance {
    /** How this card/look/state came to exist. */
    source: 'deterministic' | 'ai-faithful' | 'ai-creative' | 'user';
    /** For ai-creative output: WHY the AI proposed it (shown to the user). */
    rationale?: string;
    /** User has reviewed/accepted an AI-proposed item. */
    accepted?: boolean;
    createdAt: number;
}

/* ─── LOOK v2 — a character's STATE at a point in time ─────────────
   Extends the existing CharacterLook. Adds the join links (wardrobe/
   makeup/prop by id), emotional state, scene anchor, provenance, and
   the scene-anchored + key-word name. */
export interface LookV2 {
    id: string;
    /** Key word half of the name, e.g. "Mud", "Newborn", "Renaissance". */
    keyword: string;
    /** Scene anchor half — display becomes `Nous · Sc.4 · Mud`. */
    anchor: SceneAnchor;
    /** Free note (details the page gives, or the AI proposes). */
    description?: string;
    /** Join links — by id, never by name (house law: identity by id). */
    wardrobeIds: string[];   // → Wardrobe card ids
    makeupIds: string[];     // → Makeup card ids
    propIds: string[];       // → Prop (object) card ids held/worn in this state
    /** Emotional/physical state ("exhausted, triumphant"). */
    emotional?: string;
    /** Durable media-store key for the look image (never a blob: value). */
    imageRef?: string;
    provenance: EntityProvenance;
}

/* ─── LOCATION ZONE v2 — a spatial sub-place ("location within location")
   Extends LocationZone. A zone can be tagged interactive/vfx (the
   billboard→portal edge case) without a 6th card type. */
export interface ZoneV2 {
    id: string;
    /** e.g. "CRT wall", "Reading tables", "Front doors". */
    name: string;
    description: string;
    imageRef?: string;
    isCanonical?: boolean;
    /** Edge case (spec §2.6): a zone the character interacts with / a VFX
     *  event (the City billboard that becomes a portal). Referenced from a
     *  beat like a prop; NOT promoted to its own card unless the user asks. */
    interactive?: boolean;
    vfx?: boolean;
    provenance: EntityProvenance;
}

/* ─── LOCATION STATE — a temporal change (the location's "Looks") ─── */
export interface LocationStateV2 {
    id: string;
    keyword: string;         // "Shattered", "Pristine"
    anchor: SceneAnchor;     // display: `Library · Sc.2 · Shattered`
    description?: string;
    /** Which zones this state changes (empty = whole location). */
    affectsZoneIds: string[];
    imageRef?: string;
    provenance: EntityProvenance;
}

/* ─── WARDROBE card (NEW) ─── */
export interface WardrobeCard {
    id: string;
    type: 'wardrobe';
    name: string;            // "Torn dress", "Headphones"
    description: string;
    material?: string;
    condition?: string;      // "clean", "torn", "muddy"
    imageRef?: string;
    /** Scenes this garment appears in (from the index). */
    sceneIds: string[];
    provenance: EntityProvenance;
}

/* ─── MAKEUP card (NEW) ─── */
export interface MakeupCard {
    id: string;
    type: 'makeup';
    name: string;            // "Mud & dirt", "Clean", "Sweat"
    description: string;
    imageRef?: string;
    sceneIds: string[];
    provenance: EntityProvenance;
}

/* ─── The scene↔entity INDEX — first-class (spec §5) ─────────────────
   Produced by Pass 1 (deterministic). Makes Pass 2 retrieval cheap and
   powers scene-anchored naming + incremental re-extraction. */
export interface SceneEntityIndex {
    /** entityId → scene ids it appears in. */
    entityScenes: Record<string, string[]>;
    /** scene id → entity ids present (inverse, for dirty-scene re-extract). */
    sceneEntities: Record<string, string[]>;
    /** Beats flagged as creative-opportunity (montage/timeless/style-morph). */
    creativeBeats: CreativeBeat[];
    builtAt: number;
    /** Hash of the source lines — cache key for incremental extraction. */
    sourceHash: string;
}

export interface CreativeBeat {
    sceneId: string;
    kind: 'montage' | 'timeless' | 'dream' | 'portal' | 'style-morph';
    /** The line/beat range that triggered the flag. */
    note?: string;
}

/* ─── STORY CONTEXT header — global intent, rides every Pass-2 call (§5.1) ─── */
export interface StoryContext {
    logline?: string;
    synopsis?: string;
    tone?: string;
    themes?: string[];
}

/* ─── Extraction register (spec §3) ─── */
export type ExtractionRegister = 'faithful' | 'generative';

/* ─── isGroup — kills the "Readers" bug (spec §3) ─────────────────────
   Added to the character card: a plural background crowd is flagged, not
   made a full character. */
export interface CharacterGroupFlag {
    isGroup?: boolean;   // true = crowd/atmosphere (Readers), not a principal
}
