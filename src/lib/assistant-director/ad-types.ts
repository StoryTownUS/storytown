/* ═══════════════════════════════════════════════════════════════
   Assistant Director (AD) — Core Types
   ───────────────────────────────────────────────────────────────
   The AD is StoryTown's in-app agent — a crew member that moves the
   production forward. It was built under the name "Open Thought";
   the two are ONE thing (see docs/AD_ACTION_SURFACE.md).

   This module defines the "hands" contract: a tool is a named lever
   with a model-facing description, typed params, and a safety class.
   Pattern copied from src/components/vpb/tool-manifest.ts (the
   run-modifier registry), generalized for whole-app actions.
   ═══════════════════════════════════════════════════════════════ */

/**
 * Safety classification — the leash (HOW_STORYTOWN_WORKS §1.1).
 *  - 'reversible' : safe to auto-run (navigation, easily-undone edits). No money/GPU.
 *  - 'costly'     : spends money/GPU OR deletes work. MUST get user approval first.
 */
export type ADToolClass = 'reversible' | 'costly';

/** One typed parameter of a tool (drives validation + any generated UI). */
export interface ADToolParam {
    id: string;
    type: 'string' | 'number' | 'boolean' | 'enum' | 'object';
    /** For type:'enum' — the allowed values. */
    options?: readonly string[];
    required?: boolean;
    /** Model-facing description of what this parameter means. */
    description: string;
    /**
     * OPTIONAL (AD-CALL-1), for a type:'number' param only: the AD gave words where a number belongs (a scene's
     * heading for its number). Return the ONE value clearly meant + how to say it, the close choices when
     * several fit (never guess), or null when nothing fits (the plain "must be a number" refusal stands).
     */
    pickFromText?: (text: string, args: Record<string, unknown>) => ADParamPick | null | Promise<ADParamPick | null>;
    /** OPTIONAL, for a type:'enum' param: the director's plain words for each option ("Instant Shave" → 'instant-shave',
     *  "Sound effects" → 'foley'). The executor's repair maps them (letters + digits only, any case) before closeChoice. */
    optionNames?: (() => Readonly<Record<string, string>>) | Readonly<Record<string, string>>;
}

/** What a param's `pickFromText` found: the value to run with, or the close choices to ask about. */
export type ADParamPick = { value: unknown; said: string } | { choices: string[] };

/**
 * The result of executing a tool. Loud by contract (house law: never a
 * silent catch behind a green success) — `ok:false` carries the real error.
 */
export interface ADToolResult {
    ok: boolean;
    /** Short human/model-facing summary of what happened (or why it didn't). */
    message: string;
    /** Optional structured payload fed back into the agent loop. */
    data?: unknown;
    /**
     * AD-F15: what the DIRECTOR reads on the step / result line, when it must differ from `message`
     * (a shot as "Shot 1", a Bin item by its Bin name — no ids, MediaKeys or file codes). The model's
     * hidden note and the honesty check still read `message` (with the ids it needs). Absent → `message`.
     */
    say?: string;
    /** On failure: WHY, as a type (honesty list #12, ad-errors.ts). Stamped by the executor. */
    errorKind?: import('./ad-errors').ADErrorKind;
    /** Owner rule 2026-11-11: what this step changed that the director did NOT ask for (plain words; set by the
     *  executor's unasked-change look). The loop shows it as a loud app line with ONE Undo (the Ctrl+Z door). */
    unasked?: string;
    /** A LONG JOB NEVER HOLDS THE AD CHAT (owner 2026-11-14, ad-background-job): a tool whose maker ACCEPTED a long job
     *  returns a "Started —" result at once with the run here. The executor strips it and lands it later (landing check
     *  + ONE chat/Bell line). Never set on a finished result. */
    landing?: Promise<ADToolResult>;
}

/**
 * OPTIONAL menu presentation — how this lever shows in the AD "+" capabilities
 * menu (discoverability). Co-located with the tool so the menu AUTO-BUILDS from
 * the registry and can never drift: add a tool with a `menu` block and it appears
 * automatically. Omit `menu` to keep a tool hidden from the menu (still callable
 * by the model). Icons are mapped by `icon` name in the overlay (lib stays JSX-free).
 */
export interface ADToolMenu {
    /** Group heading, e.g. 'Create' | 'Bring in' | 'Direct'. */
    group: string;
    /** Friendly, filmmaker-facing label, e.g. 'Make an image'. */
    label: string;
    /** Starter text dropped into the composer when picked (user types the rest). */
    starter?: string;
    /** Icon name mapped to a lucide icon in the overlay (e.g. 'image','film'). */
    icon?: string;
    /** Special pick action instead of priming text, e.g. 'file' → open file picker. */
    action?: 'prime' | 'file';
    /** Sort order within the group (lower first). */
    order?: number;
}

/**
 * The page the director is on, as `use-ad-page-context.ts` sets it (PageContext.page).
 * A subset of PageContext['page'] — the live pages only (Studio was deleted 2026-11-08).
 */
export type ADPage = Extract<
    import('@/lib/open-thought-types').PageContext['page'],
    'develop' | 'bible' | 'coverage' | 'storyboard' | 'timeline' | 'welcome' | 'training'
>;

/** A department of AD tools (design 2026-11-04 §2). The list lives in `ad-areas.ts`. */
export type ADAreaId = 'project' | 'write' | 'story' | 'bible' | 'coverage' | 'storyboard' | 'muybridge' | 'sound' | 'guests' | 'training' | 'cloudgpu';

/** One department: ONE plain sentence for the future "more tools" index + the pages it belongs to. */
export interface ADArea {
    id: ADAreaId;
    /** Plain film-crew name. */
    label: string;
    /** ONE plain sentence the AD reads in the "more tools" index. */
    description: string;
    /** The pages where this department's buttons live. */
    pages: readonly ADPage[];
}

/**
 * A single AD lever. `run` is a HEADLESS executor — it calls store/service
 * actions directly and never touches React. Register reversible levers first;
 * costly ones are gated by the executor's ask-first flow.
 */
/** What the executor hands a running tool (AD-P1): the AD run's Stop signal, so a tool's own wait ends on Stop. */
export interface ADRunContext {
    signal?: AbortSignal;
    /** S25 polish: the ask card's words the director clicked Go ahead on (absent = no card was shown: Off, a cap, a script). */
    card?: string;
}

export interface ADTool {
    /** Stable id — never rename once shipped (used in logs + model calls). */
    key: string;
    /** Human label. */
    label: string;
    /** Which department (ad-areas.ts): the page where this tool's button lives. Required. */
    area: ADAreaId;
    /**
     * OPTIONAL: a READING tool (looks, changes nothing) — shown on EVERY page, whatever its department
     * (AD-T2, owner-approved list ad-per-page-lists-2026-11-04: the cross-page reach is mostly reads).
     * Set explicitly on each one; never guessed from the name. Pinned in ad-tools-by-page.test.ts.
     */
    reads?: boolean;
    /** AD-FIX H2 (KR4-2, owner 2026-11-17): a non-reading tool the AD sees on EVERY page (a person's voice is set from
     *  any page — the house voice list never needs the Bible page open). Set explicitly; pinned in ad-fix-h2-lock.test.ts. */
    everyPage?: true;
    /** Written FOR THE MODEL: what the lever does AND its consequences. */
    description: string;
    /** Safety class — decides auto-run vs ask-first. */
    classification: ADToolClass;
    /** Typed parameter schema; the runtime validates before executing. A model call naming a setting that is NOT here is
     *  refused loudly with the real list (KR-9, ad-executor `checkArgNames`) — never silently dropped. */
    params: readonly ADToolParam[];
    /** OPTIONAL (KR-9): other names the model uses for a real param (`{ goAhead: 'anyway' }`). The ONLY door for an
     *  alias: the executor renames it and says so on the result. Anything else not in `params` is refused. */
    argAliases?: Readonly<Record<string, string>>;
    /** Headless executor. Throws are caught by the executor and reported loudly. */
    run: (args: Record<string, unknown>, ctx?: ADRunContext) => ADToolResult | Promise<ADToolResult>;
    /**
     * OPTIONAL (AD-P1): the longest the AD waits for this tool before it says so loudly and moves on
     * (the executor enforces it). For a tool whose app step can hang (a 3D render). Absent = no limit.
     */
    waitLimitMs?: number;
    /**
     * OPTIONAL: keep this tool's studio note whole in the AD's history up to this many characters
     * (default FOLD_OVER_CHARS in ad-loop). Only for a compact TABLE the AD transcribes for the director
     * (listModels); a long read (a scene) still folds and is re-opened on demand.
     */
    foldOverChars?: number;
    /** OPTIONAL: how this lever appears in the "+" discoverability menu. */
    menu?: ADToolMenu;
    /**
     * OPTIONAL (costly tools): the plain-language approval question the director
     * sees, built from the actual args — what will happen, in film-crew words.
     * Never a generic "spends money/GPU" line; no prices (cost lives in Usage).
     */
    ask?: (args: Record<string, unknown>) => string;
    /**
     * OPTIONAL (free tools): ASK FIRST when THIS call would destroy or overwrite the director's work
     * (the owner, 2026-10-25 — "free / costly / destructive"). Return the plain question, or null when
     * this call only adds/edits safely. Read live state here; never guess. Costly tools don't need it —
     * they always ask. May be async (muybridge-playhead 2026-11-26: the plain names it says come from THE lookup's world).
     */
    destroys?: (args: Record<string, unknown>) => string | null | Promise<string | null>;
    /** OPTIONAL (ad-approval-loop, 2026-12-09): this free tool only ADDS something new beside its target (a tool card wired to
     *  a clip) — the target itself is never changed and Ctrl+Z takes it back. Outside Manual, a target the brain picked is
     *  not held for a yes (ad-executor). Set explicitly; never on a tool that moves / changes / deletes. */
    addsOnly?: true;
    /** OPTIONAL (owner 2026-12-04): a yes only the director gives — `destroys`' card shows in EVERY approval mode (Off too),
     *  and `run` gets `ctx.card` only from their press. E.g. markCoverageRuleOnPurpose: only the director marks "On purpose". */
    directorOnly?: true;
    /**
     * OPTIONAL (free tools with ONE paid option): true when THIS call spends money (H-RT-26: bibleStatus lookAtAll
     * = a paid look by the AI brain). The executor then treats the call exactly as a `costly` tool — the money
     * gate, the ask card with its engine, the budget — never a free run. Read the args only.
     */
    paidWhen?: (args: Record<string, unknown>) => boolean;
    /** OPTIONAL (costly tools with ONE free case): true when THIS call spends nothing (ad-diner-slips P-2: a made picture that
     *  didn't land is fetched again). Run as a free tool — no pay card. Can't tell → stays costly. */
    freeWhen?: (args: Record<string, unknown>) => boolean;
    /**
     * OPTIONAL (AD-F2): a check of THIS call's args against live app lists, run by the executor BEFORE the
     * ask card / budget gate (like the target check). Return the plain reason it can't run, or null.
     * E.g. enhanceFace: a face model the Face tool doesn't offer → refused before the director is asked.
     */
    precheck?: (args: Record<string, unknown>) => string | null | Promise<string | null>;
    /**
     * OPTIONAL (TOOLS-AD5, costly tools that are sometimes free): true when THIS call spends nothing
     * (e.g. makeToolCard on a Merge card or Grade's Exact colour — both run on this computer). The
     * budget prices it $0, so the gate runs it like any $0 job (Manual mode still asks). Read live
     * state; unknown → false (the gate asks).
     */
    freeCall?: (args: Record<string, unknown>) => boolean;
    /**
     * OPTIONAL: may an OUTSIDE AI (over MCP — not advertised) use this tool? Default false.
     * The outside list is DERIVED from AD_TOOLS (see ad-outside.ts) — never a second copy — so
     * changing a tool changes it everywhere. Areas still being designed (Muybridge) stay off.
     */
    outside?: boolean;
}

/**
 * AD-M2a: the APP's line under a reply after a notebook tool ran (built from the tool result, never from
 * the AI's words — ad-loop recordStep adds it). UI-only: never sent to the model.
 *  - saved:   "Saved to the production book: '<text>' · Undo" (Undo archives line `lineId`)
 *  - propose: "Add to your director sheet: '<text>'? · Yes · No" (Yes saves it, author 'director')
 */
export type ADNotebookMemo =
    | { kind: 'saved'; notebook: 'production' | 'personality'; lineId: string; text: string; /** "the production book" / "Pyotr's notes" */ where: string }
    | { kind: 'propose'; id: string; text: string; /** AD-M2b: the director's answer, kept with the turn (local + cloud) so a reload never asks again. */ answer?: 'added' | 'not-added' };

/** A model-emitted request to pull a lever. */
export interface ADToolCall {
    tool: string;
    args: Record<string, unknown>;
}

/** H-RT-26: a free tool's PAID option (`paidWhen`) is run as a costly tool — the same ask card / money gate as
 *  every other spend. Lives here (not in ad-executor) so the loop and the job line count it as a spend too. */
export function asCalled<T extends ADTool | undefined>(tool: T, args: Record<string, unknown>): T {
    if (tool?.classification === 'costly' && tool.freeWhen) {
        try { if (tool.freeWhen(args)) return { ...tool, classification: 'reversible' }; } catch (e) { console.warn(`[AD] freeWhen failed for "${tool.key}" — asking first`, e); }
    }
    if (!tool || tool.classification === 'costly' || !tool.paidWhen) return tool;
    let paid = true; // can't tell → treat as paid (ask), never a free spend
    try { paid = tool.paidWhen(args); } catch (e) { console.warn(`[AD] paidWhen failed for "${tool.key}" — asking first`, e); }
    return paid ? { ...tool, classification: 'costly' } : tool;
}
