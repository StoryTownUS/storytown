/* ═══════════════════════════════════════════════════════════════
   Story Town — Canonical Schema (v1)
   
   The 3 primitives that ARE the product:
     1. Scene       — a dramatic unit (= Slack Channel)
     2. ShotRow     — a camera moment (= Slack Message / Monday Item)
     3. BibleEntity — a production reference (= Pinned Item)
   
   Everything else is a VIEW of these 3 tables.
   
   Rules:
     - ShotRow is the ONLY persisted shot object
     - Engine transients (ShotSkeleton, ShotContext) are never stored
     - All UI surfaces read from these primitives
     - Screenplay is a document; shots are a plan; Muybridge is execution
   ═══════════════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════════════
   EDITING MODEL — Architectural Invariant (v1, LOCKED)
   
   1. A ShotRow's `id` is assigned ONCE at creation. Never re-minted.
   2. `order` is the position — recomputed freely. Disposable.
   3. Display labels (1A, 1B…) are derived at render time from
      scene + order. Never stored as identity, never used as a key.
   4. All media keys off `id` only (shot-img:{projectId}:{id}).
   5. Reorder = update `order`. Insert = one new `id`, shift others'
      `order`. Delete = remove that row. Rebuild = reconcile in place
      by provenance (action text), preserving `id` + media.
   6. Duplicate = new `id`, `parentId` = source's id. Variant display
      (1A(A)/1A(B)), NOT renumbered into the sequence.
   7. Preserve media when shot text changes. Mark stale, never
      auto-delete.
   ═══════════════════════════════════════════════════════════════ */

/* ─── Shot Dimensions (Parametric Shot System — v1 LOCKED) ─── */

/** Distance to subject. C15: the full scale, ADDITIVE (the first 5 codes are unchanged, old projects load
 *  as they were). Order, labels, lens, colours and Simple groups live in ONE table: lib/coverage/lining.ts
 *  LINE_SIZES — EWS Extreme Wide · MST Master · WS Wide · FS Full · MWS Medium Wide · MS Medium ·
 *  MCU Medium Close-Up · CU Close-Up · BCU Big Close-Up · ECU Extreme Close-Up · INS Insert · MAC Macro. */
export type Framing = 'WS' | 'MS' | 'MCU' | 'CU' | 'ECU' | 'EWS' | 'MST' | 'FS' | 'MWS' | 'BCU' | 'INS' | 'MAC';

/** Framing micro-adjustment without enum explosion */
export type FramingModifier = 'loose' | 'tight';

/** Subject arrangement in frame */
export type Composition = 'single' | 'two-shot' | 'over-shoulder' | 'group';

/** Perception override — NOT composition */
export type ViewType = 'standard' | 'pov' | 'insert';

/** Camera behavior */
export type Movement = 'static' | 'push-in' | 'pull-out' | 'pan' | 'tilt' | 'tracking' | 'handheld' | 'crane' | 'dolly' | 'whip-pan' | 'zoom';

/** Narrative purpose of this shot */
export type ShotFunction = 'standard' | 'establishing' | 'reaction' | 'insert-detail';

/** Cut relationship to previous shot — drives edit logic */
export type ShotRelation = 'cut' | 'reverse' | 'match' | 'push';

/** Pacing hint for the edit */
export type DurationHint = 'short' | 'medium' | 'long';

/** Reverse bridge: parametric → legacy label for display during migration */
export function toShotTypeLabel(framing: Framing, comp: Composition, view: ViewType): string {
    if (view === 'pov') return 'POV';
    if (view === 'insert') return 'INSERT';
    if (comp === 'over-shoulder') return `${framing} · OTS`;
    if (comp === 'two-shot') return `${framing} · 2-SHOT`;
    if (comp === 'group') return framing === 'WS' ? 'WIDE' : `${framing} · GRP`;
    return framing;
}

export type ShotStatus =
    | 'suggested'     // auto-generated, awaiting user decision
    | 'draft'         // user-created but not finalized
    | 'approved'      // locked for production (Muybridge reads these)
    | 'generating'    // AI generation in progress
    | 'done'          // image/video generated successfully
    | 'error'         // generation failed
    | 'archived';     // soft-deleted / replaced

/**
 * Screenplay ↔ ShotRow sync status.
 * 
 * - synced:       ShotRow matches the current scene revision
 * - needs_review: Scene was edited after this shot was created/updated
 * - detached:     User explicitly broke the link (manual shot, no source)
 */
export type ScreenplaySyncStatus = 'synced' | 'needs_review' | 'detached';

export type BibleEntityType = 'character' | 'location' | 'object' | 'wardrobe' | 'makeup' | 'lora';
// 'lora' (owner 2026-11-19) = a trained LoRA, a PROJECT asset (never a story entity): user-made, never pruned or
// extracted from the script, never sent to a prompt. Its data is `BibleEntity.lora`. Map: docs/ad/project-loras.md.
// 'object' = Prop (kept for stored-data back-compat). 'wardrobe'/'makeup' added for the
// deep-extraction model (Bible v2): garments and makeup/FX states as their own cards,
// referenced from a character's Look by id.

/** Pipeline phase — replaces the old generate → review → edit */
export type PipelinePhase = 'write' | 'design' | 'produce';

/* ─── Scene ─── */

/**
 * A dramatic unit in the screenplay.
 * Equivalent to a Slack Channel or Monday Board Group.
 * 
 * The scene is the container. ShotRows live inside it.
 * Screenplay lines are document content; the Scene is the structural unit.
 */
export interface Scene {
    id: string;
    
    /** Scene heading: "EXT. WOODS. DAY" */
    heading: string;
    
    /** Location name (extracted from heading) */
    location: string;
    
    /** Time of day (extracted from heading) */
    timeOfDay: string;
    
    /** Characters present in this scene (entity IDs) */
    characterIds: string[];
    
    /** Position in the screenplay (0-based) */
    order: number;
    
    /** Dramatic purpose — why this scene exists */
    dramaticPurpose?: string;
    
    /** Emotional tone of the scene */
    emotionalTone?: string;
    
    /**
     * Revision counter — increments on every screenplay edit
     * that touches this scene's content.
     * ShotRows track which revision they were based on.
     */
    revision: number;
    
    /** User-set accent color for visual organization */
    color?: string;

    /** storyboard-doors-3 (2026-11-25): the scene header's TEXT notes (the Storyboard's "+ note"), saved with the project.
     *  One writer: lib/storyboard-doors `setSceneNotes` (the header and the AD's editSceneNotes). A PICTURE note
     *  (bible-durable-fix 2026-11-26) is saved too: its picture is `imageRef`, a MediaKey (MediaKey.sceneNote via
     *  putMediaToBin) — never a data:/blob: URL. */
    notes?: { id: string; text: string; imageRef?: string }[];

    /**
     * Made straight on the storyboard with no screenplay behind it (the AD's quick-piece
     * storyboard, 2026-10-15). Such a scene is never a "leftover from an earlier draft",
     * so the storyboard shows it as a normal scene instead of "Not in the script anymore".
     */
    storyboardOnly?: boolean;

    /**
     * Job 3 (2026-11-09, owner): a LOOSE scene — made on the Muybridge canvas (a Coverage & Blocking card, a location's
     * floor plan), not in the screenplay. HIDDEN from the Storyboard, the shot list, Write, the rule checks and the AD's
     * scene readers until "Attach to scene"; never removed by script cleanup. Absent = a normal scene.
     * Its ONE made-up script line (coverage-actions `looseLineId`) lives only in memory, never in the screenplay.
     */
    loose?: true;
    /** Job 4: a loose scene whose blocking was ATTACHED to this screenplay scene ("Attach to scene", coverage-card.ts).
     *  The Coverage & Blocking card follows it while the loose scene holds nothing (Ctrl+Z brings the blocking back → the
     *  card shows the loose scene again). Absent = never attached. */
    attachedTo?: string;

    /** Persistent media assets for this scene */
    media?: SceneMedia;

    /**
     * Content hash of the screenplay text + style vector at last extraction.
     * Persisted so the auto-populate guard survives component remounts
     * and page reloads. Only updated after a real bulkReplace mutation.
     * If the screenplay text hasn't changed, extraction is skipped entirely.
     */
    compiledContentHash?: string;

    /** Step 2 (owner 2026-11-16): the TECHNICAL SCRIPT of this scene — "numbered lines, ONE IDEA PER LINE, in the
     *  writer's own words", made by one AI read on import (src/lib/technical-script). Once set, this scene's auto shots
     *  are built from these lines (one shot per action/dialogue line) and the script rules no longer rebuild them.
     *  Absent = not read yet (the rules' shots stand). */
    techLines?: TechLine[];
    /** Step 3b: Story Bible id → the name the AI read gave it (presence / speaker). A card that went missing is shown
     *  (and brought back) by this name — never "someone". */
    techNames?: Record<string, string>;
    /** shot-box-tie (owner 2026-11-30): the scene's screenplay lines as the last read saw them — [line id, words hash
     *  (tech-lines `lineHash`)]. The automatic read sends ONLY the lines not here (changed / new); absent = read before
     *  2026-12-01 (that scene is read whole once). */
    readLines?: Array<[string, string]>;

    createdAt: number;
    updatedAt: number;
}

/** Who a named person is on a technical line (owner 2026-11-16): in the room, only talked about, in a memory, only in
 *  a photo, or a voice only (V.O. / phone / off-screen). Only 'present' puts them in a shot's cast. */
export type TechPresence = 'present' | 'mentioned' | 'memory' | 'photo' | 'voice';

/** One line of the technical script: one idea, the writer's own words, tied to the screenplay lines it came from.
 *  A character description is NEVER a TechLine (it lives on the Story Bible entry). "EPISODE n:" = a divider. */
/** S24: one spoken take — a voice preview (Story Bible card) or a line read (Coverage). Durable `mediaKey` only. */
export interface VoiceTake {
    id: string;
    /** The house voice used (ELEVEN_VOICES name). */
    voiceId: string;
    mediaKey: string;
    /** The exact words sent to speech. */
    words: string;
    seconds?: number;
    /** The price shown before the run (USD), when known. */
    usd?: number | null;
    /** The engine in words ("Eleven v3 voice · fal"). */
    engine: string;
    createdAt: number;
}

/** S24: a line read = a take on ONE dialogue tech line in its speaker's card voice. */
export interface LineRead extends VoiceTake {
    techLineId: string;
    sceneId: string;
    speakerId: string;
    /** The tech line's text when read — differs from the line now → "the line changed since this read" (kept). */
    lineText: string;
}

/** Where the script puts a person against a thing of the room (shot plan Step 5). */
export type PlaceRelation = 'at' | 'in' | 'on' | 'under' | 'behind' | 'beside' | 'through';

/** One person's place / action on a technical line, read from its words (shot plan Step 5, owner 2026-12-02). */
export interface TechStaging {
    /** Story Bible entry id. */
    who: string;
    does?: 'enters' | 'leaves' | 'moves' | 'sits' | 'lies' | 'stands' | 'stays';
    /** `inferred` = the thing is not named ("under the covers" = the bed). */
    place?: { noun: string; relation: PlaceRelation; inferred?: true };
    /** A previs movement id. */
    action?: string;
    /** The words it was read from: a slice of the line's text. */
    quote: string;
    /** The director's own: a re-read keeps it. */
    by?: 'hand';
}

export interface TechLine {
    /** Stable id `tl-…` (kept across re-reads when the line's words are the same). Identity by id, never position. */
    id: string;
    kind: 'action' | 'dialogue' | 'divider';
    /** The writer's words, cut and sorted, never rephrased. */
    text: string;
    /** Dialogue: the speaker's Story Bible entry id. */
    speaker?: string;
    /** The screenplay line ids (ScreenplayLine.id) these words come from. */
    sourceLineIds: string[];
    /** Story Bible entry id → how that person is on this line. */
    presence: Record<string, TechPresence>;
    /** Where each person is and how, in the line's own words (Step 5). Absent = the line says nothing / an older read. */
    staging?: TechStaging[];
    /** Who the director set by hand on this line (null = not on it): a re-read keeps it. */
    presenceByHand?: Record<string, TechPresence | null>;
    /** Step 3: a small hash of the source screenplay lines' words when this line was read (`sourceHash`). A different
     *  hash now = the screenplay changed here since the read ("Re-read this scene"). Absent = read before Step 3. */
    sourceHash?: string;
}

/* ─── Media Reference Types ─── */

/**
 * All media references are keys into media-store (IndexedDB blobs).
 * NEVER store blob: or data: URLs in these fields.
 * UI reads runtime blob URLs from media-url-cache, not from the schema.
 *
 * ┌─────────────────────────────────────────────────────────────┐
 * │  KEY CONVENTION (always project-scoped)                     │
 * │                                                             │
 * │  Shot media:    "shot-{type}:{projectId}:{shotId}"          │
 * │  Bible media:   "bible-{type}:{projectId}:{entityId}"       │
 * │  Zone media:    "zone-img:{projectId}:{zoneId}"             │
 * │  Scene media:   "scene-{type}:{projectId}:{sceneId}"        │
 * │  Export media:  "export-{type}:{projectId}:{filename}"      │
 * │                                                             │
 * │  Examples:                                                  │
 * │    "shot-img:proj-123:sr-456"                               │
 * │    "shot-video:proj-123:sr-456"                             │
 * │    "shot-audio:proj-123:sr-456"                             │
 * │    "bible-img:proj-123:be-789"                              │
 * │    "bible-wardrobe:proj-123:be-789"                         │
 * └─────────────────────────────────────────────────────────────┘
 */

/* ─── A1 Phase 2: Non-destructive crop configuration ─── */

/**
 * CropPath — lives on Reframe node data in the Muybridge canvas.
 * Describes a non-destructive crop rect over a square master image.
 * One master → many CropPaths → simultaneous 16:9, 9:16, close-up deliverables.
 * A single position = static reframe; start + endKeyframe = Ken Burns (pan/zoom).
 */
export interface CropPath {
    id: string;
    /** Target aspect ratio: '16:9', '9:16', '1:1', '4:3', '3:4', or 'custom' */
    aspectRatio: string;
    /** Normalized crop rect (0–1 relative to master dimensions) */
    x: number;
    y: number;
    w: number;
    h: number;
    /** Ken Burns: optional end-position keyframe (pan/zoom destination) */
    endKeyframe?: {
        x: number;
        y: number;
        w: number;
        h: number;
    };
    /** Easing for Ken Burns animation */
    easing?: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out';
    /** Rotation in degrees (future — 0 for now) */
    rotation?: number;
}

/* ─── Shot Media (per ShotRow) ─── */

/**
 * Every generated or uploaded binary asset for a single shot.
 * Each field is an IndexedDB key → resolved to blob URL at runtime.
 */
export interface ShotMedia {
    // ── Visual ──
    
    /** Storyboard frame — the hero image for this shot */
    imageRef?: string;
    
    /** Small preview (256px) — for list views, thumbnails, timeline strips */
    thumbnailRef?: string;
    
    /** Generated video clip — the motion version of this shot */
    videoRef?: string;
    
    /** Public CDN URL for the video (e.g. fal.media, replicate CDN).
     *  Primary source for cross-device sync — survives IndexedDB eviction.
     *  IndexedDB blob (videoRef) is the fast local cache. */
    videoCdnUrl?: string;
    
    // ── Audio ──
    
    /** TTS voiceover / narration audio (MP3/WAV blob) */
    audioRef?: string;
    
    /** Per-shot music/score clip (from AI music gen or uploaded) */
    musicRef?: string;
    
    /** Sound effects layer (ambient, foley, etc.) */
    sfxRef?: string;
    
    // ── Compositing & 3D ──
    
    /** Depth map — for parallax, 3D camera moves, WorldLabs input */
    depthMapRef?: string;
    
    /** Segmentation mask — for compositing, inpainting, rotoscoping */
    maskRef?: string;
    
    // ── Post-production ──
    
    /** Color grading LUT (Look-Up Table) — .cube file as blob */
    lutRef?: string;
    
    // ── Image Versioning (Phase 3A.5 — canonical names) ──
    
    /** Image takes / A-B-C versions (array of IndexedDB keys) */
    imageVersions?: string[];

    /** TAKES RULE (owner 2026-11-08): refs of takes HIDDEN from the card by "Keep selected".
     *  A hidden take is never deleted — it stays in imageVersions + the media vault, and the card's
     *  "Older takes" control (or AD setShotTake) brings it back. Identity by ref. */
    hiddenImageTakes?: string[];
    
    /** Image version metadata — tracks what each take was (for UI display) */
    imageVersionMeta?: Array<{
        ref: string;
        generatedAt: number;
        provider?: string;
        label?: string;       // "Take A", "Orbit Left", "Inpaint v2"
        prompt?: string;       // the exact text sent to the picture model
        modelAsked?: string;   // model id the request named (t_88288b47)
        modelAnswered?: string; // model id the RESPONSE says answered — the take's real recipe
        modelWarning?: string; // plain warning when asked ≠ answered (shown on the take)
        /** shapes-menu: "made at 21:9 (6336×2688), trimmed to 2.39:1 (6336×2651)" — the engine lacked the exact shape. */
        shapeNote?: string;
        /** Fix-one-part takes only (t_489e743b): the box that was changed (0–1 fractions) and how. */
        box?: { left: number; top: number; right: number; bottom: number };
        editPath?: 'instruct-edit' | 'inpaint';
        /** Compose takes only (Job 12): the saved layers doc (reopen key), its size and the steps that made it. */
        compose?: { docKey: string; layerCount: number; width: number; height: number; steps?: unknown[] };
        /** Local Crop / Adjust steps the AD ran on this take (Job 20), and the size they left. */
        local?: { steps: unknown[]; width: number; height: number };
        /** BIBLE CARD VERSIONS (2026-11-26): which version of each Story Bible picture this take was made with
         *  (written at make time by lib/bible-versions madeWithVersions; absent = made before versions were recorded). */
        entityVersions?: import('@/lib/bible-versions').EntityVersionRef[];
        /** Shot plan Step 9: what the take was made from (absent = made before this was kept). Written by landShotPicture only. */
        madeFrom?: PictureMadeFrom;
    }>;
    
    // ── Video Versioning (A8 — mirrors image versioning) ──
    
    /** Video takes / A-B-C versions (array of IndexedDB keys) */
    videoVersions?: string[];
    
    /** Video version metadata — tracks what each take was (for UI display) */
    videoVersionMeta?: Array<{
        ref: string;
        generatedAt: number;
        provider?: string;
        label?: string;       // "Take A", "Take B"
    }>;
    
    // ── Deprecated aliases (Phase 3A wrote these; Phase 3B migrates them) ──
    
    /** @deprecated Use imageVersions. Written by Phase 3A, migrated in Phase 3B. */
    versions?: string[];
    /** @deprecated Use imageVersionMeta. Written by Phase 3A, migrated in Phase 3B. */
    versionMeta?: Array<{
        ref: string;
        generatedAt: number;
        provider?: string;
        label?: string;
    }>;
    
    // ── A1 Phase 2: Square master for non-destructive crop ──
    
    /** 1:1 master image (typically 4K) — source for Reframe node crops.
     *  When present, Reframe nodes crop from this instead of imageRef.
     *  Existing shots: undefined → imageRef serves as the delivery frame directly. */
    masterImageRef?: string;
}

/* ─── Bible Media (per BibleEntity) ─── */

/**
 * Media assets for a production bible entry (character, location, prop).
 * Stored on BibleEntity.media — same pattern as ShotRow.media.
 */
export interface BibleMedia {
    // ── Character ──
    
    /** Primary reference image (face, full body, etc.) */
    imageRef?: string;
    
    /** Wardrobe reference image (separate from face reference) */
    wardrobeRef?: string;
    
    /** Character turnaround sheet (front/side/back composite) */
    turnaroundRef?: string;
    
    /** Expression sheet (multiple expressions composite) */
    expressionSheetRef?: string;
    
    // ── Location ──
    
    /** Primary establishing shot / reference image */
    // (uses imageRef above)
    
    /** 360° environment map or panorama */
    panoramaRef?: string;
    
    /** 3D world file (WorldLabs output, GLTF, etc.). t_b58d8805 "Build 3D set": our own copy of the
     *  World Labs 500k splat (.spz), a MediaKey (MediaKey.bibleWorldPart) — never the signed CDN URL.
     *  panoramaRef above = that set's 360° pano. The build's facts live on BibleEntity.set3d. */
    worldRef?: string;

    /** t_b58d8805: the 3D set's collision mesh (.glb), a MediaKey (MediaKey.bibleWorldPart). */
    colliderRef?: string;

    /** @deprecated RETIRED (t_673ac818): the 4 side pictures are no longer made or used — kept so old projects load.
     *  Coverage (t_fe6673ff): the location's 4 SIDE pictures — what you see looking North / East / South /
     *  West (outside = the 4 directions). Each is a MediaKey (MediaKey.bibleSide), saved via putMediaToBin.
     *  The Coverage floor plan shows each on its compass side. See src/lib/coverage/location-sides.ts. */
    sideRefs?: Partial<Record<import('@/lib/coverage/location-sides').LocationSide, string>>;
    
    // ── Prop / Object ──
    
    /** Reference photo (user-uploaded or generated) */
    referenceRef?: string;

    /** Location Reference Photos (max 5) — MediaKeys saved via putMediaToBin (t_a47c5f86: the Writer's Room
     *  location pictures moved here). Read back as LocationBible.referenceImageUrls by project-bible-adapter. */
    locationRefs?: string[];
    
    // ── Shared ──
    
    /** @deprecated Use imageVersions. Old unstructured version array. */
    versions?: string[];
    
    // ── Image Versioning (canonical — matches ShotMedia pattern) ──
    
    /** Image takes — IDB keys, parallel to imageVersionMeta */
    imageVersions?: string[];
    
    /** Per-version metadata — tracks what each take was (for UI display) */
    imageVersionMeta?: Array<{
        ref: string;
        generatedAt: number;
        provider?: string;
        label?: string;       // "Take A", "Re-roll", "User Note v2"
        prompt?: string;       // the exact text sent to the picture model
    }>;

    /** BIBLE CARD VERSIONS (owner 2026-11-26): every NEWLY MADE main picture, in order (v1, v2 …), MediaKeys only.
     *  The active one is the one `imageRef` points at (no second "active" field). Absent on old entries = read as
     *  versions by lib/bible-versions versionsOf (never rewritten on open). Written only by bible-media persistBibleImage
     *  and bible-versions setActiveVersion. Versions are never deleted. */
    pictureVersions?: import('@/lib/bible-versions').PictureVersion[];
}

/* ─── Scene Media (per Scene) ─── */

/**
 * Scene-level media — establishing shots, mood boards, etc.
 */
export interface SceneMedia {
    /** Establishing shot — wide view that opens the scene */
    establishingRef?: string;
    
    /** Mood board composite — visual tone reference */
    moodBoardRef?: string;
    
    /** Scene soundtrack — background music for the scene */
    soundtrackRef?: string;
    
    /** Ambient audio loop — room tone, environment sound */
    ambientRef?: string;
    
    /** Scene-level narrator voiceover (TTS output) */
    voiceoverRef?: string;
}

/* ─── Media Key Prefixes ─── */

/** 
 * Canonical key prefix builders.
 * Use these instead of hand-rolling key strings.
 */
export const MediaKey = {
    // Shot-level
    shotImage:      (pid: string, sid: string) => `shot-img:${pid}:${sid}`,
    /** Versioned shot image — takeId is `${Date.now()}-${uuid8}` at generation time */
    shotImageVersion: (pid: string, sid: string, takeId: string) => `shot-img:${pid}:${sid}:${takeId}`,
    shotThumbnail:  (pid: string, sid: string) => `shot-thumb:${pid}:${sid}`,
    shotVideo:      (pid: string, sid: string) => `shot-video:${pid}:${sid}`,
    /** Versioned shot video — takeId is `${Date.now()}-${uuid8}` at generation time */
    shotVideoVersion: (pid: string, sid: string, takeId: string) => `shot-video:${pid}:${sid}:${takeId}`,
    /** previs-3-print: a printed previs take's file — `which` previs (room + mannequins) | guide (depth). Prefix carries
     *  "video" so mediaRole() sees a clip; NOT `shot-video:` (it is never the shot's made video). */
    shotPrevis: (pid: string, sid: string, which: 'previs' | 'guide', takeId: string) => `shot-previs-video:${pid}:${sid}:${which}:${takeId}`,
    shotAudio:      (pid: string, sid: string) => `shot-audio:${pid}:${sid}`,
    shotMusic:      (pid: string, sid: string) => `shot-music:${pid}:${sid}`,
    shotSfx:        (pid: string, sid: string) => `shot-sfx:${pid}:${sid}`,
    shotDepthMap:   (pid: string, sid: string) => `shot-depth:${pid}:${sid}`,
    shotMask:       (pid: string, sid: string) => `shot-mask:${pid}:${sid}`,
    shotLut:        (pid: string, sid: string) => `shot-lut:${pid}:${sid}`,
    /** t_fecded87 / t_673ac818: a shot's background rendered from the location's 3D set; poseHash = cache per shot + pose. */
    shotBackground: (pid: string, sceneId: string, lineId: string, frame: string, poseHash: string) => `shot-bg:${pid}:${sceneId}:${lineId}:${frame}:${poseHash}`,
    
    // Bible-level
    bibleImage:     (pid: string, eid: string) => `bible-img:${pid}:${eid}`,
    /** Versioned bible image — takeId is String(Date.now()) or UUID at generation time */
    bibleImageVersion: (pid: string, eid: string, takeId: string) => `bible-img:${pid}:${eid}:${takeId}`,
    /** C12: one background extra's portrait (a seat's person card in a group). */
    bibleSeatImage: (pid: string, groupId: string, seatId: string) => `bible-seat:${pid}:${groupId}:${seatId}`,
    /** @deprecated RETIRED (t_673ac818) — old saved keys only. One side picture of a location (north/east/south/west); takeId keeps every Make / Redo / Upload its own file. */
    bibleSide:      (pid: string, eid: string, side: string, takeId: string) => `bible-side:${pid}:${eid}:${side}:${takeId}`,
    bibleWardrobe:  (pid: string, eid: string) => `bible-wardrobe:${pid}:${eid}`,
    bibleTurnaround:(pid: string, eid: string) => `bible-turnaround:${pid}:${eid}`,
    bibleExprSheet: (pid: string, eid: string) => `bible-expr:${pid}:${eid}`,
    biblePanorama:  (pid: string, eid: string) => `bible-panorama:${pid}:${eid}`,
    bibleWorld:     (pid: string, eid: string) => `bible-world:${pid}:${eid}`,
    /** t_b58d8805: one file of a location's 3D set (splat / pano / collider); takeId keeps every Rebuild its own file. */
    bibleWorldPart: (pid: string, eid: string, part: 'splat-500k' | 'pano' | 'collider', takeId: string) => `bible-world:${pid}:${eid}:${part}:${takeId}`,
    bibleReference: (pid: string, eid: string) => `bible-ref:${pid}:${eid}`,
    /** set-viewer (2026-11-29): a picture taken inside a location's 3D set (the set viewer's Take picture / AD takeSetPicture). */
    bibleSetPicture: (pid: string, eid: string, takeId: string) => `bible-set-img:${pid}:${eid}:${takeId}`,
    /** bible-durable-fix (2026-11-26): a picture dropped on a Storyboard scene header as a note. */
    sceneNote: (pid: string, sid: string, noteId: string) => `scene-note:${pid}:${sid}:${noteId}`,
    
    // Zone-level (location zones)
    zoneImage:      (pid: string, zid: string) => `zone-img:${pid}:${zid}`,
    
    // Scene-level
    sceneEstablishing: (pid: string, sid: string) => `scene-estab:${pid}:${sid}`,
    sceneMoodBoard:    (pid: string, sid: string) => `scene-mood:${pid}:${sid}`,
    sceneSoundtrack:   (pid: string, sid: string) => `scene-track:${pid}:${sid}`,
    sceneAmbient:      (pid: string, sid: string) => `scene-ambient:${pid}:${sid}`,
    sceneVoiceover:    (pid: string, sid: string) => `scene-vo:${pid}:${sid}`,
    
    // Export-level
    exportPdf:      (pid: string) => `export-pdf:${pid}`,
    exportVideo:    (pid: string) => `export-video:${pid}`,
    exportPackage:  (pid: string) => `export-pkg:${pid}`,
    
    // Output-node video (Muybridge keyframed generation result)
    outputVideo:    (pid: string, nodeId: string) => `output-video:${pid}:${nodeId}`,

    // Assistant Director — loose media generated from the AD chat (not yet
    // bound to a shot/scene/entity). takeId is `${Date.now()}-${uuid8}`.
    adGenerated:    (pid: string, takeId: string) => `ad-gen:${pid}:${takeId}`,
    // New picture (canvas / Bin right-click → Image tool Generate). takeId is `${Date.now()}-${rand8}`.
    newPicture:     (pid: string, takeId: string) => `new-pic:${pid}:${takeId}`,
    // AD video — prefix MUST contain "video" so mediaRole() renders it as a clip.
    adGeneratedVideo: (pid: string, takeId: string) => `ad-gen-video:${pid}:${takeId}`,
    // AD audio — prefix MUST contain an audio token (mediaRole matches audio|music|
    // sfx|track|ambient|voice) so it's classified as audio.
    adGeneratedVoice: (pid: string, takeId: string) => `ad-gen-voice:${pid}:${takeId}`,
    adGeneratedSfx: (pid: string, takeId: string) => `ad-gen-sfx:${pid}:${takeId}`,
    adGeneratedMusic: (pid: string, takeId: string) => `ad-gen-music:${pid}:${takeId}`,
    // S24 line reads + voice previews — prefixes carry "voice" so mediaRole() files them as audio.
    lineRead: (pid: string, techLineId: string, speakerId: string, takeId: string) => `line-read-voice:${pid}:${techLineId}:${speakerId}:${takeId}`,
    voicePreview: (pid: string, eid: string, takeId: string) => `bible-voice:${pid}:${eid}:${takeId}`,
    
    // Reframe node — cropped output image (avoids persisting giant base64 in node data)
    reframeCrop:    (pid: string, nodeId: string) => `reframe-crop:${pid}:${nodeId}`,
    
    // Transition video — canonical key for #48/#56 (shot-pair or T-{seq})
    /** Transition clip keyed by shot-pair identity */
    transitionVideo: (pid: string, identity: string) => `transition-video:${pid}:${identity}`,
    /** Versioned transition clip — takeId is `${Date.now()}-${uuid8}` at generation time */
    transitionVideoVersion: (pid: string, identity: string, takeId: string) => `transition-video:${pid}:${identity}:${takeId}`,

    // Muybridge editor (edit-first, 2026-10-16): takes made from the timeline's right-click
    // menu (Animate / New take / Edit picture). Prefix carries "video" so mediaRole() sees a clip.
    editTakeVideo: (pid: string, takeId: string) => `edit-take-video:${pid}:${takeId}`,
    editTakeImage: (pid: string, takeId: string) => `edit-take-img:${pid}:${takeId}`,

    // Muybridge canvas (t_2f9dcdbe, 2026-10-25): a full-resolution FRAME EXPORTED from a shot's
    // clip ("Export first frame" / "Export last frame"). The replacement for the old CHAIN: to
    // build on a frame you export it as a PICTURE card. `which` is 'first' | 'last'; takeId is
    // `${Date.now()}-${uuid8}` so a re-export never overwrites an earlier one.
    frameExport: (pid: string, sid: string, which: 'first' | 'last' | 'middle' | number, takeId: string) => `frame-export:${pid}:${sid}:${typeof which === 'number' ? `${which.toFixed(2)}s` : which}:${takeId}`,
} as const;

/* ─── Resolved Entity Reference (cached on ShotRow for instant generation reads) ─── */

/** A single resolved Bible entity reference — lives on ShotRow.resolvedRefs */
export interface ResolvedEntityRef {
    entityId: string;
    name: string;
    /** Runtime URL (blob: or http:) — re-created from mediaKey on cold boot */
    imageUrl: string;
    /** IndexedDB key — survives serialization (e.g. "bible-img:proj-123:be-456") */
    mediaKey?: string;
}

/* ─── ShotRow ─── */

/**
 * One camera moment. The atomic unit of Story Town.
 * Equivalent to a Slack Message or Monday Item.
 * 
 * This is the ONLY persisted shot object.
 * Everything else (ShotSkeleton, ShotContext, ApprovedShot,
 * ShotNodeData) is either a derived view or an engine transient.
 */

/** Recipe snapshot — the exact settings used to produce a generation.
 *  Persisted on each imageHistory / audioHistory entry so the Gallery
 *  can display "what was cooked" and re-cook with the same ingredients. */
export interface GenerationRecipe {
    /** The compiled prompt text sent to the provider */
    prompt?: string;
    /** Provider that executed the generation */
    provider?: string;
    /** Camera body from Bible visual style */
    cameraBody?: string;
    /** Lens type from Bible visual style */
    lensType?: string;
    /** Focal length from ShotRow */
    focalLength?: string;
    /** Aperture from ShotRow */
    aperture?: string;
    /** Shot framing at generation time */
    framing?: string;
    /** Shot angle at generation time */
    angle?: string;
    /** Bible entity IDs referenced in this generation */
    entityIds?: string[];
    /** BIBLE CARD VERSIONS (2026-11-26): the version of each Bible picture used (lib/bible-versions madeWithVersions). */
    entityVersions?: import('@/lib/bible-versions').EntityVersionRef[];
    /** Voice ID used (for audio generations) */
    voiceId?: string;
    /** Dialogue text (for audio generations) */
    dialogueText?: string;
}

/** Shot plan Step 9 (A4): what a shot picture was made from. `people` = Bible ids left to right; `turn` = where the camera
 *  looks on the plan, in whole degrees; spots to 0.1 m; `room` = where the room's things are in frame, in words. */
export interface PictureMadeFrom {
    people: string[];
    camera: { x: number; y: number; turn: number; lensMm: number } | null;
    room: string[];
}

/** One shot warning marked "on purpose": `key` = what the warning said (lib/shot-on-purpose). `at` = epoch ms. */
export interface ShotOnPurpose {
    id: string;
    finding: 'first-frame' | 'size' | 'picture' | 'previs' | 'lengths';
    key: string;
    reason?: string;
    by: 'director' | 'AD';
    at: number;
}

export interface ShotRow {
    // ── Identity ──
    id: string;
    
    /** FK → Scene.id */
    sceneId: string;
    
    /** Position within the scene (0, 1, 2...) */
    order: number;
    
    /** Parent shot ID — for splits, alts, inserts */
    parentId?: string;

    /** Step 2: the technical-script line (Scene.techLines[].id) this shot is built on. Absent = a rules shot / the user's. */
    techLineId?: string;
    /** Step 3: EVERY technical-script line this shot covers (one line, a run of lines = a sequence, or an insert over a
     *  line), in script order. Written together with `techLineId` (= the first) for now; readers use `linesOfShot`. */
    techLineIds?: string[];
    /** shot-box-tie Part 3 (owner 2026-11-30): this shot's letter in its scene ("A" of 1A), given ONCE and kept — a
     *  deleted / added shot never renames another (lib/shot-letters; stamped by the project store). Absent = not stamped
     *  yet (named by its place, as before). */
    shotLetter?: string;
    /** shot-box-tie: why the shot is "needs_review" in plain words ("can't find its words", "its words changed — the
     *  picture may not match"). Absent = "check this shot". */
    reviewNote?: string;

    // ── Narrative (from screenplay / user) ──
    
    /** What happens: "Jake faces Evan, steps closer" */
    action: string;
    
    /** Dramatic question: "What will Jake do?" */
    dramaticQuestion?: string;
    
    /** Display label: "Wide — Jake faces the crowd" */
    beatLabel?: string;
    
    /** Beat classification: hook|setup|body|turn|resolution|... */
    beatType?: string;
    
    /** Script text / dialogue for this moment */
    scriptText?: string;
    
    /** Narrator voiceover — ready for TTS */
    voiceover?: string;
    
    /** Who/what is on screen with vivid detail */
    subjectDescription?: string;
    
    /** Where — evocative environment description */
    setting?: string;
    
    /** Mood + color palette + art direction */
    emotion?: string;

    // ── Entity references (FK → BibleEntity.id) ──
    
    /** Characters in this shot */
    characterIds: string[];
    
    /** Location for this shot (usually inherited from Scene) */
    locationId?: string;
    
    /** Props visible in this shot */
    propIds?: string[];

    // ── Camera (Parametric — 5 dimensions, v1 LOCKED) ──
    
    /** Distance to subject: WS | MS | MCU | CU | ECU */
    shotFraming?: Framing;
    
    /** Micro-adjustment: loose | tight */
    framingModifier?: FramingModifier;
    
    /** Subject arrangement: single | two-shot | over-shoulder | group */
    shotComposition?: Composition;
    
    /** Perception override: standard | pov | insert */
    viewType?: ViewType;
    
    /** Camera behavior: static | push-in | pull-out | pan | tracking | handheld */
    movement?: Movement;

    /** Camera angle (creative axis): eye-level | high | low | dutch | overhead | worm */
    cameraAngle?: import('@/lib/camera-vocabulary').CameraAngleId;

    /** previs-2b: the camera's height in metres, set by standing there in the 3D room (Camera view / Set start). Absent =
     *  the Angle's height (background-crop CAMERA_HEIGHT). Picking an Angle clears it. */
    cameraHeightM?: number;

    /** Focal length per shot: 14mm | 24mm | 35mm | 50mm | 85mm | 135mm | 200mm */
    focalLength?: import('@/lib/camera-vocabulary').FocalLengthId;
    
    /** Aperture per shot: f/1.2 | f/1.4 | f/2 | f/2.8 | f/4 | f/5.6 | f/8 | f/11 | f/16 */
    aperture?: import('@/lib/camera-vocabulary').ApertureId;
    
    /** Narrative purpose: standard | establishing | reaction | insert-detail */
    shotFunction?: ShotFunction;

    /** Cut relationship to previous shot */
    relationToPrev?: ShotRelation;
    
    /** Pacing hint for the edit */
    durationHint?: DurationHint;
    
    /** Visual frame layout: rule-of-thirds, centered, golden-spiral */
    frameLayout?: string;
    
    /** Full camera lock (from cinematographer or user) */
    grammarLock?: {
        framing?: string;
        angle?: string;
        movement?: string;
        subjectScale?: string;
        composition?: string;
        locked?: boolean;
    };

    // ── Visual (AI output) ──
    
    /** The generation prompt (derived from action + bible + camera, user-editable) */
    prompt: string;
    
    /**
     * Persistent media references — keys into media-store (IndexedDB).
     * NEVER store blob: or data: URLs here. Only media-store keys.
     * UI reads runtime URLs from media-url-cache, not from ShotRow.
     */
    media?: ShotMedia;
    
    /** @deprecated Use media.imageRef + media-url-cache. Runtime only — DO NOT PERSIST. */
    imageUrl?: string;
    
    /** All generated image versions — survives page refresh, enables version cycling */
    imageHistory?: Array<{ url: string; generatedAt: number; provider?: string; recipe?: GenerationRecipe }>;
    
    /** Which version index is currently displayed (into imageHistory) */
    activeImageVersion?: number;
    
    /** All generated audio versions (VO, SFX, music) — parallel to imageHistory */
    audioHistory?: Array<{
        url: string;
        generatedAt: number;
        provider?: string;
        /** 'vo' = voiceover, 'sfx' = sound effect, 'music' = score */
        type: 'vo' | 'sfx' | 'music';
        recipe?: GenerationRecipe;
    }>;
    
    /** Which audio version index is currently active (into audioHistory) */
    activeAudioVersion?: number;
    
    /** User-provided reference images for guided re-generation */
    referenceImageUrls?: string[];

    /** Eagerly-resolved Bible entity references for generation.
     *  Updated when: entity image changes, entity binding changes, project loaded.
     *  Generation reads THIS — no store hunting.
     *  imageUrl is the runtime blob/http URL (re-created from mediaKey on cold boot).
     *  mediaKey is the IndexedDB key (survives serialization). */
    resolvedRefs?: {
        characters: ResolvedEntityRef[];
        locations:  ResolvedEntityRef[];
        objects:    ResolvedEntityRef[];
    };
    
    /** Orbit re-generation direction (for spatial exploration variants) */
    orbitDirection?: 'left' | 'right' | 'up' | 'down';
    
    /** Per-shot framing override (e.g., "wide", "close-up") set in VPB */
    framingOverride?: string;
    
    /** Per-shot angle override (e.g., "low-angle", "bird's-eye") set in VPB */
    angleOverride?: string;

    /** A1: Per-shot aspect ratio override (e.g. '9:16'). Falls back to project default when absent. */
    aspectRatioOverride?: string;

    /** A1: Per-shot resolution override (e.g. '4K'). Falls back to provider default when absent. */
    resolutionOverride?: string;

    /** previs-3-print (2026-11-30): PRINTED previs takes of this shot (the 3D room's Print). Never deleted by a new print;
     *  newest = picked; `previsPicked` = a take number the director picked; `previsNextTake` = the counter (a number is never
     *  reused). Rules: lib/set3d/previs-print.ts. */
    previsTakes?: import('@/lib/set3d/previs-print').PrevisTake[];
    previsPicked?: number;
    previsNextTake?: number;
    /** shot-lengths (owner 2026-12-01): the PREVIS length the director set in the 3D room's play bar / Blocking / the AD
     *  (setPrevisLength). Own field, NOT `durationSeconds`: that one is rewritten by script reads and old Muybridge paths,
     *  which must never move a length the director chose. Absent = `durationSeconds` (old projects play as before).
     *  Rules: lib/shot-lengths.ts. */
    previsLengthS?: number;
    /** previs-4-card: its Previs card was put on the Muybridge canvas automatically (once, on the first take) — removing the
     *  card never brings it back by itself. */
    previsCardPlaced?: true;
    
    /** @deprecated Use media.videoRef + media-url-cache. Runtime only — DO NOT PERSIST. */
    videoUrl?: string;

    // ── Montage sequence ──
    
    /** If present, this shot expands into sub-shots (SubShot from types.ts) */
    sequence?: unknown[];
    
    /** User's creative brief for the sequence */
    sequenceDirection?: string;

    // ── Cinematographer output ──
    
    /** Cinematographer analysis result */
    cinematography?: unknown;
    
    /** Zone routing — location spatial zone */
    zoneId?: string;
    overrideZoneId?: string;
    lockZone?: boolean;
    compositionMode?: 'generate' | 'composite';
    
    
    /** Performance flag — AI struggles with human performance */
    performanceRequired?: boolean;
    
    /** Source of truth for this shot's visual output */
    sourceType?: 'generated' | 'performance';
    
    /** Legacy, unused: id of a phone take from the retired take store (AD-M0). Kept so old project files still load. */
    performanceTakeId?: string;

    // ── Camera Setup (Physical Cinema Layer) ──
    
    /** Camera setup this shot belongs to (for grouping by physical position) */
    setupId?: string;
    /** Setup classification */
    setupType?: 'wide' | 'single' | 'two-shot' | 'insert';
    /** Which side of the axis (for singles in dialogue coverage) */
    setupSide?: 'A' | 'B';
    
    /** Beat cluster ID — groups shots that came from the same dramatic beat */
    beatId?: string;

    // ── Status (Monday-style columns) ──
    
    status: ShotStatus;
    
    /** Who created this shot */
    source: 'auto' | 'user';

    // ── Screenplay traceability ──
    
    /**
     * Which screenplay line IDs this shot was derived from.
     * One action line → zero, one, or many ShotRows.
     * ShotRow is its own object, not a mirror of screenplay lines.
     */
    sourceLineIds?: string[];

    /** v1.16 Bible entities the script found in this shot that the user took OFF it (✕ on a script chip).
     *  The script proposes, the user decides — these stay off until the user adds them back. */
    castExcludeIds?: string[];

    /** Shot plan Step 2 — people the DIRECTOR added to this shot (kept apart from `characterIds`, where the script read
     *  also writes the lines' people). ✕ (`castExcludeIds`) wins over it. Unset on old saves: nothing changes. */
    castAddIds?: string[];

    /** Shot plan Step 7 (decision 10) — warnings the director marked "on purpose" (lib/shot-on-purpose). Unset on old saves. */
    agreementOnPurpose?: ShotOnPurpose[];

    /** v1.17 who last chose this shot's Size · Angle · Lens: 'user' (by hand — the cinematographer never
     *  pre-ticks these), 'cinematographer' (accepted from the coverage panel), or unset (the engine's default). */
    cameraSetBy?: 'user' | 'cinematographer';

    /** v1.19 per-shot character choices (the owner: "we need to select what version of the character
     *  should be attached in this particular shot"). Keyed by BibleEntity id. Unset = follow the scene.
     *   - lookId: a Wardrobe look (desk column id) worn in THIS shot only
     *   - refs:   the exact reference pictures (MediaKeys) sent to the image AI for this character;
     *             unset = the defaults (worn look ★ pictures + the card's face + Cast photos) */
    castChoice?: Record<string, { lookId?: string; refs?: string[] }>;
    /** Owner law 2026-10-30 — the LAST step before the picture: the shot's facts (blocking, facing, lens, the
     *  screenplay's actions) written as a director would describe the frame (lib/shot-description). The picture
     *  sends THIS paragraph. `factsHash` = the facts it was written from: when they change it is out of date and the
     *  picture refuses until it is rewritten. `editedByUser` = the director typed in it (the checker still runs). */
    shotDescription?: { text: string; factsHash: string; writtenAt: string; editedByUser?: boolean; model?: string };

    /** v1.19 the script text the user last dismissed ("Keep") on the "Used for the picture" tab —
     *  the "Script changed" notice stays hidden until the script's text for this shot changes AGAIN. */
    descKeptFor?: string;

    /** Job 15: ingredient ids switched OFF for this shot's picture (`cast:<entityId>`, `background`, `set`,
     *  `lens`, `lights`, `script` — lib/shot-ingredients.ts). Unset = every ingredient on. Identity by id. */
    ingredientsOff?: string[];
    
    /**
     * 0-based index of the FIRST sentence within its source line.
     * Together with sourceLineIds[0], forms the anchor pointer into the script.
     * Used for position-based ordering (interleave user + auto shots by text position).
     */
    sourceSentenceIndex?: number;
    
    /**
     * 0-based index of the LAST sentence claimed by this shot.
     * Together with sourceSentenceIndex, defines the range [start, end] of
     * sentences masked from the robot. For single-sentence shots this equals
     * sourceSentenceIndex. Omitted → defaults to sourceSentenceIndex.
     */
    sourceSentenceEndIndex?: number;

    /**
     * v1.9 — the EXACT script words this shot covers (line id + character range + the
     * words). A shot is a piece of the screenplay shown a second way: hover lights these
     * words; editing the shot edits them. Set for every shot the WRITER makes (and kept
     * forever — templates never re-derive it); template shots are linked from their
     * description at display time.
     */
    scriptSpans?: import('@/lib/shot-script-link').ScriptSpan[];
    
    /**
     * Which scene revision this shot was created/last-updated from.
     * If Scene.revision > basedOnSceneRevision, the shot may be stale.
     */
    basedOnSceneRevision: number;
    
    /**
     * Sync status relative to the screenplay.
     * - synced: matches current scene revision
     * - needs_review: scene changed since this shot was created
     * - detached: user manually broke the link
     */
    screenplaySyncStatus: ScreenplaySyncStatus;

    // ── Timing ──
    
    /** Duration in seconds for the final cut */
    durationSeconds: number;
    
    /** Non-destructive trim: in-point (seconds from clip start). Default: 0 */
    trimIn?: number;
    
    /** Non-destructive trim: out-point (seconds from clip start). Default: durationSeconds */
    trimOut?: number;

    /** Pan and Scan: crop offset when exporting to non-native aspect ratio.
     *  x/y are normalized 0-1, where 0.5 = center (default).
     *  Only used when export format differs from source (e.g. 16:9 → 9:16). */
    cropOffset?: { x: number; y: number };

    // ── Metadata ──
    
    createdAt: number;
    updatedAt: number;
    
    /** User annotation / director's note */
    notes?: string;
    
    /** IDs of shots that were merged into this one (merge traceability) */
    mergedFromIds?: string[];

    // ── Extension ──
    
    /** Extensible metadata — for engine transients, plugin data, experiments.
     *  NEVER depend on specific keys in core logic. This is the escape hatch
     *  that prevents future schema pressure on ShotRow. */
    meta?: Record<string, unknown>;

    // ── Drift Detection (invisible to user) ──
    
    /** Hash of prompt + bible refs + camera params at generation time.
     *  When computeGenerationHash(shot) !== this value, visual content is stale. */
    generationHash?: string;

    /** Hash of voiceover text at TTS generation time.
     *  When computeVoiceoverHash(currentVO) !== this value, audio is stale. */
    voiceoverHash?: string;
}

/* ─── BibleEntity ─── */

/**
 * A production reference — character, location, or prop.
 * Equivalent to a Monday Pinned Item.
 * 
 * Unified type: the `type` field distinguishes character vs location vs object.
 * ShotRows reference entities by ID, not by name string.
 */
export interface BibleEntity {
    id: string;
    type: BibleEntityType;
    
    /** Display name: "JAKE", "EXT. WOODS", "SHOVEL" */
    name: string;
    
    /** Rich description for prompt generation */
    description: string;
    
    /** @deprecated — use media.imageRef + media-store instead */
    imageUrl?: string;
    
    /** Which shots reference this entity */
    shotIds: string[];
    
    /** Source: extracted by entity-extractor or manually created */
    source: 'extracted' | 'user';
    /** Step 3b (owner 2026-11-16): the AI script read made or filled this card → the rules' Bible merge never prunes it. */
    fromScriptRead?: boolean;
    
    /** Persistent media assets — indexed by media-store keys */
    media?: BibleMedia;
    
    // ── Character-specific ──
    age?: string;
    gender?: string;
    physicalDescription?: string;
    /** Deep-extraction: true = plural background crowd (e.g. "Readers"), NOT a principal.
     *  Kills the "Readers-as-character" bug; such entries render as crowd/atmosphere. */
    isGroup?: boolean;
    /** Coverage C10 — background performers (all optional; old projects load unchanged).
     *  'background-group' = a named group of extras ("Orchestra", "Concert audience"). Missing =
     *  principal (or the old `isGroup` flag). See src/lib/background-cast.ts. */
    castKind?: import('@/lib/background-cast').CastKind;
    /** Who this person is in the film (owner 2026-10-30): 'principal' (the scene is about them), 'supporting' (a
     *  speaking part) or 'background' (a silent extra: placed behind the action, never a single or a close-up).
     *  Missing = the guess from the script (speaks → principal, silent → background). A crowd is NOT a tier —
     *  it is a background GROUP (castKind). See castTierOf in src/lib/background-cast.ts. */
    castTier?: import('@/lib/background-cast').CastTier;
    /** KLOTHO-A (owner 2026-11-17): the director's hand answer to "is this person a body on screen?". Missing = the
     *  script decides (`voiceOnlyIds` in src/lib/character-kind.ts: no 'present' tech line / a V.O. name = voice only).
     *  true = On screen (a body: face, wardrobe, floor plan) even so; false = Voice only even so. */
    onScreen?: boolean;
    /** blocking-3d-polish (owner 2026-11-29): this person's mark colour (a PERSON_PALETTE hex) on the Blocking diagram,
     *  floor plan and 3D stand-ins — saved the first time they are placed, so adding / removing a character never
     *  changes it. Missing = not placed yet. See src/lib/coverage/person-colour.ts. */
    markColour?: string;
    /** previs-1b-bodies (owner 2026-11-29): this person's body in the 3D room (kind + height). Missing or byHand false =
     *  worked out LIVE from age / gender / looks words (lib/set3d/bodies bodyFromBible); byHand true = the director's
     *  own pick on the Body row, kept until "Match the description". Door: bible-actions setPersonBody. */
    body?: import('@/lib/set3d/bodies').SavedBody;
    /** Group only: how many people. */
    headcount?: number;
    /** Group only: plain words for the look (ages, wardrobe, era). Picture = media.imageRef as usual. */
    look?: string;
    /** Group only: the seats/positions, STABLE ids ("violins-r2-s3"). A featured seat names its principal. */
    seats?: import('@/lib/background-cast').BackgroundSeat[];
    /** Principal only: featured FROM a group — still sits in that seat (the group keeps it). */
    groupLink?: import('@/lib/background-cast').GroupLink;
    /** Principal only: the prop they carry, plain words ("violin"). */
    prop?: string;
    wardrobe?: string;
    /** @deprecated — use media.wardrobeRef + media-store instead */
    wardrobeImageUrl?: string;
    psychologicalProfile?: string;
    /** Approved alternate LOOKS (wardrobe/age/lighting changes across the film). Each is
     *  individually @-callable in the Storyboard/Muybridge. The base image is the default. */
    looks?: CharacterLook[];

    /** @deprecated RETIRED (t_673ac818): no longer read — kept so old projects load.
     *  Location only (t_fe6673ff): plain words for what is on each side ("a red brick wall with a neon sign").
     *  The pictures are media.sideRefs. */
    sideWords?: Partial<Record<import('@/lib/coverage/location-sides').LocationSide, string>>;

    /** Location only (t_b58d8805): the "Build 3D set" job + its result — status (building / ready / failed),
     *  the World Labs operationId (saved as soon as it exists → a reload resumes the SAME build, no second
     *  charge), worldId, metric scale, floor offset, which pictures it was built from (side, MediaKey, azimuth),
     *  model, builtAt. The downloaded files are media.worldRef / panoramaRef / colliderRef.
     *  See src/lib/coverage/location-set.ts. */
    set3d?: import('@/lib/coverage/location-set').LocationSet3D;

    /** v1.12 Department desks (Wardrobe, Makeup & Hair): looks, options, notes, the
     *  director's picks. Pictures are MediaKeys. See src/lib/department-board.ts. */
    departments?: Partial<Record<import('@/lib/department-board').DeptKind, import('@/lib/department-board').DeptBoard>>;

    /** v1.14 The character in ONE paragraph, from the script (Deep Extraction) or written by the user.
     *  The same text goes into every image prompt for them. See src/lib/character-profile.ts. */
    profile?: import('@/lib/character-profile').ProfileState;
    /** v1.14 fingerprint of this character's script pages at the last AI read (→ "Script changed"). */
    scriptReadSig?: string;
    /** v1.14 "Cast as": an actor / reference people — photos are MediaKeys; they ride into the image editor's References. */
    castRef?: { actor?: string; refs: Array<{ id: string; mediaKey: string; label?: string }> };
    /** S24 (owner 2026-11-16): a character is a FACE AND A VOICE. `id` = a house voice (lib/house-voices ELEVEN_VOICES,
     *  ElevenLabs via fal); `previews` = the paid samples made on the card (takes, kept, never deleted). */
    voice?: { id: string; previews?: VoiceTake[] };

    /** 'lora' entries only (owner 2026-11-19): what it learned, its kept versions (files in the user's training
     *  storage — never a blob:), the version in use and "Use on new shots". See src/lib/project-lora.ts. */
    lora?: import('@/lib/project-lora').ProjectLora;

    /** Look Workshop preset applied to this entity (#72 B3) — id into
     *  useLookStore.presets. Generation for this entity should route through
     *  that preset's ComfyUI workflow + params. */
    lookPresetId?: string;
    /** Props: the location (Bible id) this prop lives in. Location first — its picture is made on
     *  that place's surfaces. Empty = a prop the user brings (pictured on a neutral surface). */
    homeLocationId?: string;
    
    // ── Location-specific ──
    architecturalStyle?: string;
    atmosphere?: string;
    /** Location only (bible-durable-fix 2026-11-26): the "Extras / Background" box. Writer: bible-actions updateLocation. */
    extras?: string;

    // ── Prop-specific (bible-durable-fix 2026-11-26: these boxes used to vanish) — writer: bible-actions updateObject ──
    visualDetails?: string;
    significance?: string;
    currentState?: string;
    
    /** Visual zones / camera angles for this location */
    zones?: LocationZone[];

    /** Temporal states of this location (Bible v2) — Pristine → Shattered. */
    states?: LocationState[];
    
    /** Index into media.imageVersions[]. Read via display helper, never inline. */
    activeImageVersion?: number;
    
    createdAt: number;
    updatedAt: number;
}

/** An approved alternate look for a character (or prop) — one card holds many.
 *  Each becomes its own @-handle (e.g. @Ethan · school). */
export interface CharacterLook {
    id: string;
    /** Short name shown in the @-handle, e.g. "school", "age 40". */
    name: string;
    /** Optional descriptive note (wardrobe details, etc.). */
    description?: string;
    /** Durable media-store key for the look image. */
    imageRef?: string;
    /** Session display URL (blob/data); re-resolve from imageRef after reload. */
    imageUrl?: string;
    /** Optional scene binding — surfaced as a SUGGESTION in that scene (not auto-applied). */
    sceneId?: string;
    createdAt?: number;

    // ── Deep-extraction (Bible v2) — all optional, additive ──
    /** Key-word half of the scene-anchored name, e.g. "Mud", "Newborn", "Renaissance". */
    keyword?: string;
    /** Scene number for display: `Nous · Sc.4 · Mud`. Pairs with sceneId (the address). */
    sceneNumber?: number;
    /** Join links — by id, never by name (house law: identity by id).
     *  → BibleEntity ids of type 'wardrobe' / 'makeup' / 'object'(prop). */
    wardrobeIds?: string[];
    makeupIds?: string[];
    propIds?: string[];
    /** Emotional / physical state ("exhausted, triumphant"). */
    emotional?: string;
    // ── Per-look OVERRIDES (Bible v2) — free-text deltas on the base profile. A look
    //    inherits the base card's values; these override ONLY what changed this scene.
    //    (Distinct from wardrobeIds/makeupIds which link to Wardrobe/Makeup CARDS.)
    /** Wardrobe for this look, e.g. "torn dress, mud-caked". Empty = inherit base clothing. */
    wardrobe?: string;
    /** Makeup / FX for this look, e.g. "dirt, scratches". Empty = inherit base. */
    makeup?: string;
    /** Hair for this look if it changed, e.g. "wet, matted". Empty = inherit base hair. */
    hair?: string;
    /** Trust line: how this look came to exist + (for creative) why. */
    source?: 'deterministic' | 'ai-faithful' | 'ai-creative' | 'user';
    /** For ai-creative looks: the AI's rationale, shown to the user. */
    rationale?: string;
    /** User has reviewed/accepted an AI-proposed look. */
    accepted?: boolean;
}

/** A visual zone within a location (camera angle / setup / spatial sub-place). */
export interface LocationZone {
    id: string;
    label: string;
    description: string;
    imageUrl?: string;
    isCanonical?: boolean;

    // ── Deep-extraction (Bible v2) — all optional, additive ──
    /** Durable media-store key (never a blob: value). */
    imageRef?: string;
    /** Edge case: a zone the character interacts with / a VFX event (the City
     *  billboard that becomes a portal). Referenced from a beat like a prop;
     *  NOT promoted to its own card unless the user asks. */
    interactive?: boolean;
    vfx?: boolean;
    source?: 'deterministic' | 'ai-faithful' | 'ai-creative' | 'user';
    rationale?: string;
    accepted?: boolean;
}

/** A temporal STATE of a location (its equivalent of a character's Look) —
 *  same place, changed over time (Library: Pristine → Shattered). */
export interface LocationState {
    id: string;
    /** Key-word half of the name: `Library · Sc.2 · Shattered`. */
    keyword: string;
    /** Scene anchor. */
    sceneId?: string;
    sceneNumber?: number;
    description?: string;
    /** Which zones this state changes (empty = whole location). */
    affectsZoneIds?: string[];
    imageRef?: string;
    imageUrl?: string;
    source?: 'deterministic' | 'ai-faithful' | 'ai-creative' | 'user';
    rationale?: string;
    accepted?: boolean;
    createdAt?: number;
}

/* ─── Deep-Extraction: scene↔entity index + story context (Bible model v2, Phase 1) ───
 * Produced by the deterministic "Pass 1" indexer. First-class so it powers cheap
 * per-entity retrieval (Pass 2), scene-anchored naming, and incremental re-extraction.
 * All fields land on Project as OPTIONAL — old projects load unchanged; the index is
 * built on the next extraction run. See .hermes/plans/bible-extraction-spec.md.
 */

/** A beat the writer left deliberately open — where the AI may shift to a creative register. */
export interface CreativeBeat {
    sceneId: string;                 // FK → Scene.id
    kind: 'montage' | 'timeless' | 'dream' | 'portal' | 'style-morph';
    /** The line/beat text or range that triggered the flag (for the AI + the user). */
    note?: string;
}

/** The scene↔entity index — Pass 1 output; retrieval + naming + dirty-scene re-extract. */
export interface SceneEntityIndex {
    /** entityId → scene ids it appears in (feeds per-entity retrieval). */
    entityScenes: Record<string, string[]>;
    /** scene id → entity ids present (inverse; drives incremental re-extraction). */
    sceneEntities: Record<string, string[]>;
    /** Beats flagged as creative-opportunity (montage / timeless / style-morph). */
    creativeBeats: CreativeBeat[];
    builtAt: number;
    /** Hash of the source screenplay lines — cache key for incremental extraction. */
    sourceHash: string;
}

/** Global story intent — rides every Pass-2 call so creative output serves the whole. */
export interface StoryContext {
    logline?: string;
    synopsis?: string;
    tone?: string;
    themes?: string[];
}

/* ─── Sequence Mode ─── */

/** Directing grammar: narrative (beat-driven) or freeform (manual/montage) */
export type SequenceMode = 'narrative' | 'freeform';

/* ─── Canvas Wiring (#67) ─── */

/**
 * Muybridge canvas wiring state — persisted in project store (#67).
 * Edges = user-drawn wires (sequence edges are auto-generated and excluded).
 * Extra nodes = output, prompt, emotion, sticky, FX, transition, import, group nodes.
 * Positions = x/y for all nodes (shot cards + extras).
 *
 * Cross-lane contract: John's Finish Studio reads this to derive the cut chain.
 * Storyboard order is the spine; wired transition/output clips join at the
 * joints they connect; floating clips never export.
 */
export interface CanvasWiring {
    /**
     * Schema version — increment if shape changes.
     * v1: shot endpoints keyed by POSITION (`shot-{index}`) — legacy, read-only.
     * v2 (#51b): shot endpoints keyed by PERMANENT identity (`shotrow-{shotRowId}`).
     *     Position is presentation; identity is the shotRow id. A wire saved in v2
     *     survives script edits — adding a shot can never re-route the cut.
     */
    version: 1 | 2;
    /** Node positions: nodeId → {x, y} */
    positions: Record<string, { x: number; y: number }>;
    /**
     * The camera the user left the canvas at (t_a86c69b4): the flow-px point at the pane's
     * top-left corner (`x`, `y`) and the scale (`zoom`). This is what makes opening Muybridge
     * show the BOARD instead of an empty corner: with no saved viewport the pane opens on flow
     * (0,0) scale 1, which on a spread project is empty space above-left of every card.
     * Optional — absent on projects that have never been framed since this shipped.
     */
    viewport?: { x: number; y: number; zoom: number };
    /** User-created extra nodes (output, prompt, emotion, sticky, FX, etc.) */
    extras: Array<{
        id: string;
        type: string;
        position: { x: number; y: number };
        data: Record<string, unknown>;
    }>;
    /**
     * t_fe4e1d17 — THE MUYBRIDGE'S OWN ORDER (the gold cable / timeline).
     *
     * Ids of the shots as they sat on the Muybridge timeline, in order:
     * `shotrow-{shotRowId}` for a shot with a canonical ShotRow, `shot-{index}`
     * for a legacy shot (and sequence sub-shots). The Storyboard may add or
     * remove shots but may NEVER reorder this — the gold cable is the sequence.
     * Absent (older projects) → the Muybridge seeds ONCE from the Storyboard.
     */
    shotOrder?: string[];
    /** User-drawn edges (sequence edges are auto-generated and excluded) */
    edges: Array<{
        id: string;
        source: string;
        target: string;
        sourceHandle?: string;
        targetHandle?: string;
        type?: string;
    }>;
}

/* ─── Bin Asset Index (§7 of SPEC_BIN_MEDIA_POOL) ─── */

/** Classification of a Bin asset's origin / purpose */
export type BinAssetType =
    | 'shot'       // hero still from a ShotRow
    | 'angle'      // angle variant
    | 'pov'        // POV variant
    | 'expand'     // expand variant
    | 'upscale'    // upscaled version
    | 'edit'       // edited version (paint, inpaint)
    | 'reframe'    // reframe/crop output
    | 'gen'        // generic generation
    | 'transition' // transition clip
    | 'audio'      // voiceover / SFX / music
    | 'bible'      // Bible entity reference image
    | 'import'     // user-imported file
    | 'previs'     // previs-3-print (2026-11-30): a printed previs take — ONE card per take (the Previs file); its Motion
                   // guide is its part (lib/set3d/previs-bin.ts). Identity = mediaKey / shotRowId.
    | 'set3d';     // bin-3d-sets (2026-11-29): a location's 3D set file (MediaKey.bibleWorldPart). ONE Bin card per set =
                   // its 360° pano; the splat + collider are its parts (lib/bin-set3d.ts). Identity = mediaKey/entityId.

/**
 * One indexed asset in the Bin.
 * The Bin is the single source of truth for all project media.
 * A Card on the canvas is a *view* of a Bin asset, not a separate copy.
 *
 * id:        Minted once, never re-minted.
 * mediaKey:  Points into media-store (IDB/cloud). The blob lives there.
 * folderId:  Links to a BinFolder (auto-source or manual).
 * lineage:   Tracks which asset + modifier produced this one.
 */
export interface BinAsset {
    id: string;
    /** Key into media-store — the actual blob reference */
    /** sha-256 of the stored bytes. Same file = same hash = one Bin item (DESIGN-media-store-once). */
    contentHash?: string;
    mediaKey: string;
    /** FK → BinFolder.id — auto (source) or manual grouping */
    folderId?: string;
    /** What kind of asset this is */
    type: BinAssetType;
    /** Human-readable label (e.g. "1A T2", "Reframe of 1A") */
    label?: string;
    /** The person named it through Rename (bin-store `renameBinAsset` — the Bin's own Rename or the AD's
     *  renameBinItem on the director's word). Only then does `label` win over the plain made-with name. */
    labelTyped?: true;
    /** Derivation lineage — how this asset was created */
    lineage?: {
        /** The BinAsset.id this was derived from */
        sourceAssetId?: string;
        /** Which modifier/capability produced it */
        modifier?: string;
        /**
         * Full provenance recipe — what produced this asset.
         * DIRECTIVE_MODIFIER_LIFECYCLE Step 2: this is the gate that licenses an
         * ephemeral card to poof (no persisted recipe → no poof) and the save-file
         * that Recook (Step 6) rebuilds the node from.
         */
        recipe?: {
            tool: string;
            params: Record<string, unknown>;
            engine: string;
            sourceLabel?: string;
            timestamp: number;
            /** take-reuse: the take a shot-wired Change it card SENT (card-source-take `CardTake`, by id) — Reuse wires it again. */
            sourceTake?: { segmentId: string; key: string };
        };
        /** Human-readable one-liner for the Info panel, e.g. "Cropped to 16:9 from 1H". */
        recipeLine?: string;
    };
    /**
     * #34 — which take of this group is the chosen one. LTX stores the same idea on its
     * Asset as `activeTakeIndex`; we store the take's id instead, because our takes[] is
     * rebuilt newest-first on every grouping pass, so an index silently re-points at a
     * different take the moment a new one lands. Unset / stale id → newest take.
     * Lives on the group's primary asset, which is the group's stable anchor.
     */
    activeTakeId?: string;
    /** A still's real pixel size, read ONCE from the file (bin-store `binStillSize`) and kept here so the Bin
     *  panel and the AD's listBin say the same WxH and later lists don't decode again. Unset = not read yet. */
    width?: number;
    height?: number;
    /** bin-labels (owner 2026-12-08): what the FILE really is, read from its own bytes when it is filed (putMediaToBin)
     *  or once later (bin-file-facts `fillBinFacts`). `binAssetKind` reads this first — never guessed from the key. */
    fileKind?: 'still' | 'video' | 'audio';
    /** bin-labels: the file's own facts, read ONCE from its bytes (bin-file-facts). Unset field = not known. */
    facts?: BinFileFacts;
    /** True when this asset is used on the timeline / in the cut */
    usedOnTimeline: boolean;
    /** Free-form tags for filtering */
    tags?: string[];
    /** FK → ShotRow.id (when this asset belongs to a shot) */
    shotRowId?: string;
    /** FK → BibleEntity.id (when this asset belongs to a bible entity) */
    entityId?: string;
    /** FK → TransitionClip.id (when this asset is a transition) */
    transitionClipId?: string;
    createdAt: number;
}

/** bin-labels: a Bin file's facts from its own bytes (never from the ask). `checked` = the read ran (so it never repeats). */
export interface BinFileFacts {
    checked: true;
    seconds?: number;
    fps?: number;
    sound?: boolean;
    /** "MP4 · H.264", "ProRes 422 HQ", "WebM with alpha", "PNG" … */
    fileType?: string;
    bytes?: number;
    /** The read never answered in time (bin-file-facts BIN_FACTS_TIMEOUT_MS) — the tile says "couldn't read". */
    unread?: true;
}

/**
 * A folder in the Bin — groups related assets.
 * Auto-source folders are created automatically when a modifier generates
 * variants from a hero asset. Manual folders are user-created.
 */
export interface BinFolder {
    id: string;
    /** Display name: "Coverage from 1A" or user-created label */
    label: string;
    /** How this folder was created */
    type: 'auto-source' | 'manual';
    /** For auto-folders: the hero BinAsset.id that spawned this folder */
    sourceAssetId?: string;
    /** FK → BinFolder.id — parent folder. undefined = root level (project Bin). */
    parentId?: string;
    createdAt: number;
}

/* ─── Project ─── */

/**
 * Top-level container — the single serializable blob.
 * Equivalent to a Slack Workspace or Monday Board.
 */
export interface Project {
    /** Schema version for migration */
    version: number;
    
    /** Unique project ID */
    id: string;
    
    /** Display name */
    name: string;
    
    /** Author */
    writtenBy?: string;
    
    /** Story vision — the creative north star */
    storyVision: string;

    /** One-sentence logline — the story's spine. Authored early (Writer's Room),
     *  or generated from an imported screenplay. Feeds StoryContext for every
     *  Pass-2 deep-extraction call, so the AI's creative register serves the whole. */
    logline?: string;

    /** World context: "1970s Buenos Aires", "Space station" */
    storyWorld?: string;
    
    /** leo-script-read: the words hash (tech-lines `scriptWordsHash`) of the screenplay the last WHOLE script read read —
     *  a typed / pasted / AD-written screenplay is read again only when its words differ (lib/technical-script/run). */
    scriptReadHash?: string;
    /** script-read-on-need (owner 2026-11-27): each read scene's words hash, in script order — the automatic read
     *  sends only the scenes whose hash changed (a new / deleted / renumbered scene = the whole read). */
    scriptReadScenes?: Array<{ id: string; hash: string }>;

    // ── The 3 primitives ──
    scenes: Scene[];
    shotRows: ShotRow[];
    bibleEntities: BibleEntity[];

    // ── Deep-extraction (Bible model v2, Phase 1) — optional, built on extraction ──
    /** Pass-1 scene↔entity index: retrieval, scene-anchored naming, incremental re-extract. */
    sceneEntityIndex?: SceneEntityIndex;
    /** Global story intent (logline/synopsis/themes) — rides every Pass-2 extraction call. */
    storyContext?: StoryContext;
    
    // ── Visual style (Camera DNA) ──
    /** Project-wide camera DNA — film stock, color grade, grain, era, camera body, lens type.
     *  Imported from VisualStyle (imageTypes.ts). Persisted here = survives session. */
    visualStyle?: import('@/lib/imageTypes').VisualStyle;
    
    // ── Pipeline phase ──
    currentPhase: PipelinePhase;
    
    /** Timestamp when user first entered Finish (produce) phase.
     *  Set once by setPhase('produce'), never re-stamped.
     *  Used by derivePhase() to determine produce state. */
    finishStartedAt?: number | null;
    
    /** Directing grammar: narrative (beat-driven scene coverage) or freeform (montage/manual) */
    sequenceMode: SequenceMode;
    
    // ── Flattened form data (ex-ConsoleFormState) ──
    // These fields were previously nested inside wizard-store's form blob.
    // Now they live directly on Project for single-source-of-truth reads.
    
    /** Content intention: story, promo, explainer, trailer, documentary */
    contentType?: import('@/lib/types').ContentType;
    
    /** Emotional arc / genre */
    emotionalArc?: import('@/lib/types').EmotionalArc;
    
    /** Story scope: micro → saga */
    storyScale?: import('@/lib/types').StoryScale;
    
    /** Auteur persona that shapes narrative DNA */
    writerVoice?: import('@/lib/types').WriterVoice;
    
    /** Source mode: from scratch or from photos */
    sourceMode?: import('@/lib/types').SourceMode;
    
    /** Semantic attractors (3-7 keywords) */
    keywords: string[];
    
    /** Things to avoid */
    antiKeywords: string[];
    
    /** Visual style direction for image generation */
    visualTone?: string;
    
    /** Output aspect ratio / platform */
    platform: import('@/lib/types').Platform;
    
    /** Facts that must appear verbatim in the final video */
    mustIncludeFacts: string[];
    
    /** Creative mixing board — 5-axis tonal control */
    sliders: import('@/lib/types').SliderValues;
    
    /** Narrative structure template */
    structureType: import('@/lib/types').StructureType;
    
    /** Risk tolerance for AI generation */
    riskMode: import('@/lib/types').RiskMode;
    
    /** Pacing mode */
    pacing: import('@/lib/types').PacingMode;
    
    /** Auto-classified message type (user-overridable) */
    messageType?: import('@/lib/types').MessageType;
    
    /** Project mode: standard single-story or campaign (multi-story) */
    projectMode?: 'standard' | 'campaign';
    
    /** Include voiceover narration in shot generation */
    includeVoiceover?: boolean;
    
    /** Global time of day — overridden per-scene when set */
    timeOfDay?: string;
    
    // ── Migration stamp ──
    /** Set when form data was migrated from wizardSnapshot → flat fields.
     *  If present, migration is a no-op on next load. */
    _formMigratedAt?: number | null;
    /** One Story Bible (2026-11-11): set once the old Writer's-Room "Physical" text (kept in a character's
     *  description) was folded into the entry's look (profile.text). See src/lib/one-bible-migrate.ts. */
    _oneBibleAt?: number;
    
    // ── Wizard state snapshot (for full round-trip persistence) ──
    /** Embedded snapshot of the wizard store state so concepts/treatment/scenes survive refresh */
    wizardSnapshot?: {
        form: Record<string, unknown>;
        output: Record<string, unknown> | null;
        currentStep: number;
        selectedConceptId: number | null;
        storySection?: string;
    };
    
    // ── Generation output (SSoT — replaces wizard-store.output, Slice 6) ──
    // NOTE: Concepts store narrative metadata only (title, treatment, screenplay,
    // scenes, beatSheet). Shots are NOT stored on concepts — they live exclusively
    // on project.shotRows[]. The relationship is: a concept generates shots →
    // those shots become canonical shotRows[] → conceptId on ShotRow traces origin.
    
    /** Generated concepts from the AI pipeline. SSoT since Slice 6.
     *  Guaranteed non-null by ensureFormDefaults(). */
    concepts: import('@/lib/types').GeneratedConcept[];
    
    /** Validation results from the generation pipeline.
     *  Guaranteed non-null by ensureFormDefaults(). */
    validationResults: import('@/lib/types').ValidationResult[];
    
    /** Currently selected concept ID (number — matches GeneratedConcept.id).
     *  Guaranteed non-undefined by ensureFormDefaults(). */
    selectedConceptId: number | null;
    
    // ── Project-level exports ──
    
    /** Cached project exports (PDF, video, archive) */
    media?: ProjectMedia;

    /** Coverage C2: per scene (key = Scene.id) the floor plan, camera setups, lined-script
     *  lines and actor spots. Absent on older projects; built from the shots on first use. */
    coverage?: Record<string, import('@/lib/coverage/model').SceneCoverage>;
    
    /** Coverage C9: Storyboard "By moment" view preference (true = by-moment, false/absent = by-shot). */
    storyboardMomentView?: boolean;
    /** Shape-not-resolution (owner 2026-11-25): the project's ONE main shape ('16:9', '2.39:1'…). null = follow the
     *  platform default; undefined = an older project not moved yet (stores/output-aspect-store takes the browser's old
     *  value once). Read/written only through useOutputAspect. */
    outputAspect?: string | null;
    /** TV-style safe lines on Storyboard pictures + the Muybridge viewer (on screen only, never baked into a picture):
     *  action safe 90 % + title safe 80 %, plus centred "also for" shape frames. Off by default. */
    safeLines?: { on: boolean; also?: string[] };
    /** S24: every line read made on Coverage (takes, by tech-line id; never deleted). See src/lib/line-reads.ts. */
    lineReads?: LineRead[];
    /** S24: tech-line id → the SELECTED read's id (the director's pick; a new read never replaces it). */
    lineReadPick?: Record<string, string>;
    
    // ── Muybridge Transitions (#48/#56) ──
    
    /** Canonical transition clip registry — the Bin reads this, not IDB scans.
     *  Each entry tracks a generated transition clip with its identity, take, and metadata. */
    transitionClips?: TransitionClip[];
    
    /** Monotonic counter for free-cable transition serials (T-1, T-2, ...).
     *  Never reused — increment-only. Starts at 1 when first output node is created. */
    nextTransitionSerial?: number;
    
    // ── Bin (asset index + folders) ──
    
    /** Indexed assets in the Bin — the SSoT for all project media metadata.
     *  Each entry wraps a media-store key with type, lineage, and folder info.
     *  Optional for backward compatibility — empty means pre-Bin project. */
    binAssets?: BinAsset[];
    
    /** Bin folders — auto-source groupings and user-created collections.
     *  Optional for backward compatibility. */
    binFolders?: BinFolder[];

    /** MEDIA SHAPE IS DATA (owner 2026-11-13): each picture / video's real [width, height] by its MediaKey, saved
     *  the moment it lands (media-store `putMedia` → lib/media-shape.ts). Cards and Arrange read it first. */
    mediaShapes?: Record<string, [number, number]>;
    
    // ── Muybridge Canvas Wiring (#67) ──
    
    /** Canvas wiring state (edges, extra nodes, positions).
     *  Replaces localStorage persistence — travels with the project file.
     *  Consumed by Finish Studio to derive the cut chain. */
    canvasWiring?: CanvasWiring;

    /** MUYB-CLOUD step 1: does the Muybridge cut/shots have anything in it? Kept up to date by
     *  `markProjectHasWork` (project-store.ts) — the ONE writer, called from the two Muybridge save
     *  choke points (`saveLtxProject`, segment-store's `save`). `isRealProject` reads `clipCount > 0`
     *  so a project worked ONLY in Muybridge (never touched elsewhere) still counts as real. `clipCount` = the saved
     *  cut's real clip count (ltx-persist only); `shotCount` = the shot list's shots (segment-store only). */
    muybridge?: { clipCount: number; shotCount?: number };

    /** MUYB-CLOUD step 2: the Muybridge cut + its shots travel WITH the project (project_data),
     *  not just this browser's localStorage. Written by `syncMuybridgeCut` (project-store.ts),
     *  merging the two independent choke points (`saveLtxProject`'s `cut`, segment-store's
     *  `segments`) through the normal debounced `persistProject` path.
     *  `cut` is ltx-persist.ts's own `Saved` blob (already blob-free: vault keys / `local:` links) —
     *  typed loosely here so schema.ts stays decoupled from the LTX bridge's internals.
     *  On open, `reconcileCloudMuybridgeCut` (ltx-persist.ts) writes this into localStorage BEFORE
     *  the editor mounts, but ONLY when `savedAt` is newer than the local copy's own `savedAt`.
     *  MUYB-CLOUD fix 3: the shots have their OWN clock, `segmentsSavedAt` — independent of the
     *  cut's `savedAt`, stamped by segment-store's `save` path. A cloud copy with equal/more shots
     *  only wins when its `segmentsSavedAt` is strictly newer than this browser's own shots-save
     *  clock; a cloud copy with FEWER shots never wins regardless of either clock. */
    muybridgeCut?: { savedAt: number; cut: unknown; segments: import('@/lib/segments').Segment[]; segmentsSavedAt?: number };

    // ── Metadata ──
    createdAt: number;
    updatedAt: number;
}

/* ─── Transition Clip (#48/#56) ─── */

/**
 * A registered transition clip generated in the Muybridge node graph.
 * 
 * Identity model:
 *   - Shot-pair: fromShotRowId + toShotRowId (primary — when both frames wire to shots)
 *   - Free-cable: containerSerial "T-{seq}" (fallback — imported images, grabbed frames, etc.)
 * 
 * Label: storyboard shot codes (SC1: 1C→1D), derived at render time from shot beatLabels.
 * Takes: A/B/C — never overwrite, never delete prior blob (Rule 7).
 * 
 * Dual-write: generation writes to both canonical key and legacy output-video:{pid}:{nodeId}.
 * Sunset: one release after Gallery reads canonical-only, delete legacy write.
 */
export interface TransitionClip {
    /** Canonical IDB media key (= transition-video:{pid}:{identity}:{takeId}) */
    id: string;
    
    /** FK → ShotRow.id for the "from" shot (first/start keyframe).
     *  undefined for free-cable transitions (T-{seq}). */
    fromShotRowId?: string;
    
    /** FK → ShotRow.id for the "to" shot (last/end keyframe).
     *  undefined for free-cable transitions (T-{seq}). */
    toShotRowId?: string;
    
    /** Free-cable serial: "T-3". Set when the container's source is not a shot node.
     *  Monotonic, never reused — from project.nextTransitionSerial. */
    containerSerial?: string;
    
    /** AI provider that generated this clip (e.g. "google-veo", "fal-ltx") */
    provider: string;
    
    /** Output resolution (e.g. "1080p", "4K") */
    resolution: string;
    
    /** Clip duration in seconds */
    durationSec: number;
    
    /** Timestamp when this take was generated */
    generatedAt: number;
    
    /** Canonical IDB media key (same as id — for clarity in reads) */
    mediaKey: string;
    
    /** Legacy IDB key: output-video:{pid}:{nodeId}. Kept for hydration fallback.
     *  Sunset: delete after one release of canonical-only Gallery reads. */
    legacyMediaKey?: string;
    
    /** Original CDN URL (e.g. fal.media) — for cross-device sync */
    cdnUrl?: string;
    
    /** Human-readable label: "SC1: 1C→1D" or "T-3".
     *  Derived at registration time from shot beatLabels, cached for sort/display. */
    label: string;
    
    /** Take letter: "A", "B", "C" — position in the take sequence for this identity */
    takeLetter: string;
    
    /** Frozen provenance: label of the "from" source frame at generation time.
     *  e.g. "1A T2" (shot code + image take number). Written once, never re-derived.
     *  undefined for free-cable transitions or pre-provenance clips. */
    fromLabelAtGen?: string;
    
    /** Frozen provenance: label of the "to" source frame at generation time.
     *  e.g. "1B T3" (shot code + image take number). Written once, never re-derived.
     *  undefined for free-cable transitions or pre-provenance clips. */
    toLabelAtGen?: string;
}

/* ─── Project Media ─── */

/**
 * Project-level export artifacts — final deliverables.
 * These are large files generated on demand (storyboard PDF, final cut, etc.)
 */
export interface ProjectMedia {
    /** Storyboard PDF export */
    pdfRef?: string;
    
    /** Final cut / assembled video */
    videoRef?: string;
    
    /** Bundled project archive (ZIP with all assets) */
    packageRef?: string;
    
    /** Master soundtrack / music mix */
    soundtrackRef?: string;
    
    /** Project thumbnail / poster */
    posterRef?: string;
}

/* ─── Schema Version ─── */

export const PROJECT_SCHEMA_VERSION = 3;

/* ─── Factory Functions ─── */

let _idCounter = 0;
function uid(prefix: string): string {
    // Use crypto.randomUUID when available for truly unique IDs.
    // The old Date.now() + counter approach caused collisions after page reloads.
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
    }
    return `${prefix}-${Date.now()}-${++_idCounter}-${Math.random().toString(36).slice(2, 6)}`;
}

export function createScene(heading: string, order: number): Scene {
    const parts = heading.match(/^(INT\.|EXT\.|INT\.\/EXT\.|INTERIOR\.|EXTERIOR\.|INTERIOR\/EXTERIOR\.)\s*(.+?)(?:\s*[-–—,]\s*(.+))?$/i);
    return {
        id: uid('sc'),
        heading,
        location: parts ? parts[2].trim() : heading,
        timeOfDay: parts?.[3]?.trim() || 'DAY',
        characterIds: [],
        order,
        revision: 1,
        createdAt: Date.now(),
        updatedAt: Date.now(),
    };
}

export function createShotRow(
    sceneId: string,
    order: number,
    action: string,
    opts?: Partial<ShotRow>,
): ShotRow {
    return {
        id: uid('sr'),
        sceneId,
        order,
        action,
        characterIds: [],
        shotFraming: 'MCU',
        prompt: '',
        status: 'suggested',
        source: 'auto',
        basedOnSceneRevision: 1,
        screenplaySyncStatus: 'synced',
        durationSeconds: 3,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        ...opts,
    };
}

export function createBibleEntity(
    type: BibleEntityType,
    name: string,
    description: string = '',
): BibleEntity {
    return {
        id: uid('be'),
        type,
        name,
        description,
        shotIds: [],
        source: 'extracted',
        createdAt: Date.now(),
        updatedAt: Date.now(),
    };
}

export function createProject(name: string): Project {
    // Project IDs must be valid UUIDs for Supabase's `id uuid` column
    const id = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    return {
        version: PROJECT_SCHEMA_VERSION,
        id,
        name,
        storyVision: '',
        scenes: [],
        shotRows: [],
        bibleEntities: [],
        currentPhase: 'write',
        finishStartedAt: null,
        sequenceMode: 'narrative',
        // Flattened form defaults
        keywords: [],
        antiKeywords: [],
        platform: 'vertical',
        mustIncludeFacts: [],
        sliders: { voice: 50, tension: 50, poetics: 30, wit: 10, texture: 50 },
        structureType: 'classic-three-acts',
        riskMode: 'standard',
        pacing: 'moderate',
        projectMode: 'standard',
        includeVoiceover: false,
        timeOfDay: 'DAY',
        // Slice 6: generation output SSoT
        concepts: [],
        validationResults: [],
        selectedConceptId: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
    };
}
