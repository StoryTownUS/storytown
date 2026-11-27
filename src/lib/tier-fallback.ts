/* ═══════════════════════════════════════════════════════════════
   Tier-Aware Model Fallback — Shared Helper
   
   Single source of truth for the free-tier detection + retry logic.
   Called by both /api/chat (LLM) and the Studio Bridge routing (image/video).
   
   Pattern: try preferred model → on billing-403, retry ONCE with
   the fallback model → cache the tier. No loops, no silent cross-
   provider switching.
   
   The per-provider model pairs (preferred → fallback) live as data
   in the manifests (freeTierFallback field). This helper is the
   *policy*; manifests are the *config*.
   ═══════════════════════════════════════════════════════════════ */

export interface TierFallbackOptions {
    /** Provider name for logging (e.g. 'google') */
    provider: string;
    /** The model we'd prefer to use */
    preferredModel: string;
    /** The free-tier model to fall back to, or null if none exists (Veo) */
    fallbackModel: string | null;
    /** Called when tier is detected — caller caches this */
    onTierDetected?: (tier: 'free' | 'paid') => void;
}

export interface TierFallbackResult {
    /** The HTTP response (from preferred or fallback) */
    response: Response;
    /** The model that actually succeeded */
    model: string;
    /** Detected tier */
    tier: 'free' | 'paid';
}

/**
 * Billing-shaped 403/402 detector.
 * Returns true when the error body looks like a billing/tier gate
 * (not a bad key, expired token, or API-not-enabled setup error).
 *
 * TIGHT keywords only — must not match:
 *   - "PERMISSION_DENIED" (bad/restricted key)
 *   - "API not enabled" (setup error — user hasn't turned on the API)
 *   - Generic "access denied" (wrong project, IP restriction, etc.)
 *
 * Matched against Google's actual billing-gate phrases:
 *   - "billing account"
 *   - "billing is not enabled"
 *   - "requires a billing-enabled"
 *   - "enable billing" (as a phrase, not just "enable")
 *   - "quota" + "billing" together
 */
function isBillingGate(status: number, body: string): boolean {
    if (status !== 403 && status !== 402) return false;
    const lower = body.toLowerCase();
    return (
        lower.includes('billing account') ||
        lower.includes('billing is not enabled') ||
        lower.includes('requires a billing') ||
        lower.includes('enable billing') ||
        lower.includes('without a billing') ||
        lower.includes('project has been denied') ||
        (lower.includes('quota') && lower.includes('billing'))
    );
}

export class BillingRequiredError extends Error {
    public readonly provider: string;
    public readonly preferredModel: string;
    public readonly originalStatus: number;
    public readonly originalBody: string;

    constructor(provider: string, preferredModel: string, status: number, body: string) {
        const message = provider === 'google' && preferredModel.includes('veo')
            ? 'Google video (Veo) requires a billing-enabled Google account — there is no free version. Enable billing at console.cloud.google.com/billing, or use a free video provider like fal.ai LTX.'
            : `This model (${preferredModel}) requires a billing-enabled account. Enable billing at console.cloud.google.com/billing.`;
        super(message);
        this.name = 'BillingRequiredError';
        this.provider = provider;
        this.preferredModel = preferredModel;
        this.originalStatus = status;
        this.originalBody = body;
    }
}

/**
 * Try the preferred model. If it returns a billing-shaped 403/402:
 *   - If fallbackModel exists → retry ONCE with it.
 *   - If fallbackModel is null (Veo) → throw BillingRequiredError.
 *   - If fallback also fails → throw the original error.
 *
 * On success, calls onTierDetected with the detected tier.
 * 
 * @param callFn - Function that makes the actual fetch. Receives a model
 *   name and returns a Response. The caller owns request construction;
 *   this helper only controls WHICH model to try.
 */
export async function withTierFallback(
    callFn: (model: string) => Promise<Response>,
    opts: TierFallbackOptions,
): Promise<TierFallbackResult> {
    const { provider, preferredModel, fallbackModel, onTierDetected } = opts;

    // ── 1. Try the preferred model ──
    const preferred = await callFn(preferredModel);

    if (preferred.ok) {
        onTierDetected?.('paid');
        return { response: preferred, model: preferredModel, tier: 'paid' };
    }

    // Read the error body (clone first so the caller can still read it)
    const errBody = await preferred.text();

    // ── 2. Is this a billing gate? ──
    if (!isBillingGate(preferred.status, errBody)) {
        // Not billing — it's a real error (bad key, rate limit, etc.)
        // Return a synthetic failed response with the body we already consumed
        return {
            response: new Response(errBody, {
                status: preferred.status,
                statusText: preferred.statusText,
                headers: { 'content-type': 'application/json' },
            }),
            model: preferredModel,
            tier: 'paid', // no tier signal either way
        };
    }

    // ── 3. Billing gate detected — can we downgrade? ──
    if (fallbackModel === null) {
        // No free alternative (e.g. Veo)
        throw new BillingRequiredError(provider, preferredModel, preferred.status, errBody);
    }

    console.warn(
        `[tier-fallback] Billing-gate: ${provider}/${preferredModel} returned ${preferred.status}. ` +
        `Retrying with free-tier model ${fallbackModel}.`,
    );

    // ── 4. Retry ONCE with the fallback ──
    const fallback = await callFn(fallbackModel);

    if (fallback.ok) {
        console.log(`[tier-fallback] Free-tier fallback succeeded: ${provider}/${fallbackModel}`);
        onTierDetected?.('free');
        return { response: fallback, model: fallbackModel, tier: 'free' };
    }

    // ── 5. Fallback also failed — surface the ORIGINAL error ──
    console.error(
        `[tier-fallback] Fallback ${fallbackModel} also failed (${fallback.status}). ` +
        `Surfacing original error from ${preferredModel}.`,
    );
    return {
        response: new Response(errBody, {
            status: preferred.status,
            statusText: preferred.statusText,
            headers: { 'content-type': 'application/json' },
        }),
        model: preferredModel,
        tier: 'paid',
    };
}

// ═══════════════════════════════════════════════════════════════
// ▸ EXPORTS for isBillingGate (used by test + bridge routing)
// ═══════════════════════════════════════════════════════════════
export { isBillingGate };
