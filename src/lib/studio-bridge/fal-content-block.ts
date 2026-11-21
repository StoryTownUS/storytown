/* ═══════════════════════════════════════════════════════════════
   fal-content-block.ts — the ONE fal content-check refusal helper.

   WHY (card AD-13): a fal content check refusing a job reached the
   user/AD as raw JSON, e.g.

     All providers failed for "keyframed-multi": fal-flux3: Flux 3
     result fetch failed: HTTP 422: {"detail":[{..."type":
     "content_policy_violation"...,"categories":["model_moderated"]}]}

   The maker's filter refusing a shot is NOT a broken key or engine —
   it is a normal, expected outcome with a plain fix (try another
   model, or change the pictures/words). Every fal manifest must say
   that in one shared place, never a per-model copy.

   WHAT IT DOES:
     - `parseFalContentBlock(status, body)` — TRUE only for HTTP 422
       with a body whose `detail[].type === 'content_policy_violation'`
       (fal's real shape). Any other 422 (malformed input, etc.) is
       deliberately NOT a content block and keeps its old mapping.
     - `contentBlockMessage(modelName)` — the one plain sentence
       shown as the Bell HEADLINE; the raw upstream detail rides
       alongside (Bell detail line / error `errors[]`), never as the
       headline.

   BYOK: pure string work — no key, no env, no logging of anything but
   the upstream body the provider already returned.
   ═══════════════════════════════════════════════════════════════ */

/** The result of inspecting a fal error for a content-policy refusal. */
export interface FalContentBlock {
    /** True only for HTTP 422 whose detail[] carries a content_policy_violation. */
    blocked: boolean;
    /**
     * The verbatim upstream detail that proves the refusal (the raw JSON we
     * NEVER put in the headline). Empty when `blocked` is false.
     */
    detail: string;
}

const NOT_BLOCKED: FalContentBlock = { blocked: false, detail: '' };

/**
 * Detects fal's content-check refusal: HTTP 422 + `detail[].type ===
 * 'content_policy_violation'`. Never throws — an unparseable body is simply
 * "not a content block" (the caller's generic mapping then applies, unchanged).
 */
export function parseFalContentBlock(status: number, body?: string): FalContentBlock {
    if (status !== 422 || !body) return NOT_BLOCKED;

    // fal returns {"detail":[{ "type": "content_policy_violation", "categories": [...] }]}
    // but detail can also be an OBJECT ({"type":...}) or a bare string. Handle all three.
    let parsed: unknown;
    try {
        parsed = JSON.parse(body);
    } catch {
        // Not JSON at all — fall back to a plain substring test so a
        // non-JSON 422 that still names the policy type is not missed.
        return /content_policy_violation/i.test(body)
            ? { blocked: true, detail: body.slice(0, 300) }
            : NOT_BLOCKED;
    }

    const details = extractDetails(parsed);
    for (const d of details) {
        const type = typeof d.type === 'string' ? d.type : '';
        // Some fal endpoints also spell it 'content_policy_violation' inside `msg`.
        const msg = typeof d.msg === 'string' ? d.msg : '';
        if (type === 'content_policy_violation' || /content_policy_violation/i.test(msg)) {
            return { blocked: true, detail: body.slice(0, 300) };
        }
    }
    return NOT_BLOCKED;
}

/** Pulls the `detail` entries (array or single object) out of a fal error body. */
function extractDetails(parsed: unknown): Array<Record<string, unknown>> {
    if (!parsed || typeof parsed !== 'object') return [];
    const detail = (parsed as Record<string, unknown>).detail;
    const list = Array.isArray(detail) ? detail : detail != null ? [detail] : [];
    return list.filter((d): d is Record<string, unknown> => !!d && typeof d === 'object');
}

/**
 * The ONE plain sentence for a content-check refusal. `<model>` is the HUMAN
 * model name (e.g. "Flux 3", "MiniMax H3 Max Turbo") — never a raw id.
 *
 * Deliberately names the maker (fal/BFL/…), so the user knows StoryTown did
 * not censor them, and gives the two real fixes. "Nothing landed" is honest:
 * a refused job produces no asset and (fal) is not charged for it.
 */
export function contentBlockMessage(modelName: string): string {
    const who = modelName?.trim() || 'The model';
    return `${who}'s content check blocked this shot (the maker's filter, not StoryTown). ` +
        `Nothing landed. Try another model or change the pictures/words.`;
}

/**
 * Message-level detector for the ASYNC path. Async fal manifests throw their
 * own plain Errors (e.g. `Flux 3 result fetch failed: HTTP 422: {...}`), so by
 * the time routing catches them there is no separate status/body — only the
 * message string. This sniffs `HTTP 4xx: <json>` out of that message and runs
 * the SAME detector, so a content refusal on a poll/result fetch is caught too.
 *
 * Returns `{ status, body }` when the message carries an HTTP status + body,
 * else null. Deliberately concrete (not fuzzy) — it only fires on the exact
 * "HTTP <code>: <body>" shape the fal manifests produce.
 */
export function extractHttpFromMessage(message: string): { status: number; body: string } | null {
    const m = /HTTP (\d{3}):\s*([\s\S]+)$/.exec(message);
    if (!m) return null;
    const status = Number(m[1]);
    if (!Number.isFinite(status)) return null;
    // fal nests the real JSON after the status; a trailing "(url: …)" from the
    // result-fetch error is stripped so JSON.parse sees a clean body.
    const body = m[2].replace(/\s*\(url:\s*[^)]*\)\s*$/, '').trim();
    return { status, body };
}

/**
 * The ONE classifier every fal manifest / errorMapper calls first. Returns the
 * full `MappedError`-shaped refusal (`category:'content_filtered'`,
 * `kind:'content-blocked'`, plain `userMessage`, verbatim `detail`) when the
 * status+body IS a fal content check refusal, or `null` when it is not — so a
 * caller's existing mapping (422 = bad input, 401 = key, …) is left untouched.
 *
 * Kept here (not in a manifest) so a new fal provider gets the behaviour by
 * calling ONE function, and a wording/category fix lands in one place.
 */
export function falContentBlockMapping(
    status: number,
    body: string | undefined,
    modelName: string,
): { category: 'content_filtered'; userMessage: string; retryable: false; kind: 'content-blocked'; detail: string } | null {
    const { blocked, detail } = parseFalContentBlock(status, body);
    if (!blocked) return null;
    return {
        category: 'content_filtered',
        userMessage: contentBlockMessage(modelName),
        retryable: false,
        kind: 'content-blocked',
        detail,
    };
}
