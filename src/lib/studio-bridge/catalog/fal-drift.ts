/** grid-locks PART 1 (owner GO 2026-12-08) — the weekly fal check, PURE half (no fetch, no node imports).
 *
 *  The door (`../manifests/fal-catalog-door.ts` `fetchFalModelsByIds` / `fetchFalPublicPricing`) brings fal's answers;
 *  this file turns them into plain-word lines for the owner's Models page. It only REPORTS — never changes a manifest.
 *
 *  Field names copied verbatim from fal's model API (https://fal.ai/docs/platform-apis/v1/models): `endpoint_id`,
 *  `metadata.status` (active | deprecated), `retires_at`, `replacement`, `openapi` (`expand=openapi-3.0`).
 */

/** One endpoint as fal describes it today. */
export interface FalModelFacts {
    endpointId: string;
    status: string;
    retiresAt: string | null;
    replacement: string | null;
    /** input field → the values fal's schema accepts (its `enum`), as text. */
    enums: Record<string, string[]>;
    /** input fields that are on/off switches. */
    switches: string[];
}

export type FalDriftKind = 'gone' | 'retiring' | 'deprecated' | 'new-option' | 'dropped-option' | 'new-switch' | 'price';

export interface FalDriftLine {
    endpoint: string;
    manifestIds: string[];
    kind: FalDriftKind;
    /** Plain words for the owner ("fal now offers 4k for resolution — not in the app"). */
    words: string;
}

export interface FalPriceCheck { endpoint: string; state: 'same' | 'changed' | 'not-checked'; why?: string }

export interface FalDriftReport {
    checkedAt: string;
    by: 'cron' | 'owner';
    /** false = fal could not be asked; `error` says why in plain words (never "all good"). */
    ok: boolean;
    error?: string;
    endpoints: number;
    lines: FalDriftLine[];
    prices: FalPriceCheck[];
    /** endpoint → switches fal had at this check (next week's "new switch" baseline). */
    switches: Record<string, string[]>;
}

/** Input fields whose every value matters to the owner (sizes, formats, lengths, shapes). Other enums
 *  (safety levels, …) are only checked for values we SEND that fal dropped. */
const WATCHED = /resolution|size|format|duration|aspect|fps|quality|(^|_)mode$/i;

interface OpenApiSchema { $ref?: string; enum?: unknown[]; type?: string; anyOf?: OpenApiSchema[]; properties?: Record<string, OpenApiSchema> }
interface RawOpenApi { paths?: Record<string, { post?: { requestBody?: { content?: Record<string, { schema?: OpenApiSchema }> } } }>; components?: { schemas?: Record<string, OpenApiSchema> } }
interface RawFalModel { endpoint_id?: unknown; metadata?: { status?: unknown }; retires_at?: unknown; replacement?: unknown; openapi?: unknown }

const refName = (ref: string | undefined) => (ref ? ref.split('/').pop() ?? '' : '');

/** The endpoint's input schema: the POST body of `/<endpoint_id>` (fal's queue OpenAPI), else the one `*Input` schema. */
function inputSchema(api: RawOpenApi, endpointId: string): OpenApiSchema | null {
    const schemas = api.components?.schemas ?? {};
    const body = api.paths?.[`/${endpointId}`]?.post?.requestBody?.content?.['application/json']?.schema;
    if (body?.$ref && schemas[refName(body.$ref)]) return schemas[refName(body.$ref)];
    if (body?.properties) return body;
    const inputs = Object.entries(schemas).filter(([k]) => /Input$/.test(k));
    return inputs.length === 1 ? inputs[0][1] : null;
}

/** One model from fal's find-mode answer. Throws (loud) when the shape changed upstream. */
export function parseFalModelFacts(raw: unknown): FalModelFacts {
    const m = raw as RawFalModel;
    if (!m || typeof m.endpoint_id !== 'string') throw new Error('fal model API: a model is missing endpoint_id — shape changed upstream');
    const facts: FalModelFacts = {
        endpointId: m.endpoint_id,
        status: typeof m.metadata?.status === 'string' ? m.metadata.status : 'unknown',
        retiresAt: typeof m.retires_at === 'string' ? m.retires_at : null,
        replacement: typeof m.replacement === 'string' ? m.replacement : null,
        enums: {},
        switches: [],
    };
    const schema = m.openapi && typeof m.openapi === 'object' ? inputSchema(m.openapi as RawOpenApi, m.endpoint_id) : null;
    for (const [field, p] of Object.entries(schema?.properties ?? {})) {
        const options = [p, ...(p.anyOf ?? [])];
        const en = options.find((o) => Array.isArray(o.enum))?.enum;
        if (en) facts.enums[field] = en.map(String);
        if (options.some((o) => o.type === 'boolean')) facts.switches.push(field);
    }
    return facts;
}

const list = (xs: string[]) => xs.join(', ');

/** Plain lines for ONE endpoint: gone, retiring/deprecated, sizes/formats fal offers that we don't send, values we send
 *  that fal no longer takes, and switches that are new since the last check. `sent` = field → values the app sends
 *  (`falWireValues`); `lastSwitches` = the previous check's switches (undefined = first check: no "new" claims). */
export function driftLinesFor(
    endpoint: string,
    manifestIds: string[],
    facts: FalModelFacts | null,
    sent: Map<string, Set<string>> | undefined,
    lastSwitches: string[] | undefined,
): FalDriftLine[] {
    const line = (kind: FalDriftKind, words: string): FalDriftLine => ({ endpoint, manifestIds, kind, words });
    if (!facts) return [line('gone', `fal no longer lists ${endpoint} — a run would fail`)];
    const out: FalDriftLine[] = [];
    if (facts.retiresAt) out.push(line('retiring', `fal is retiring ${endpoint} on ${facts.retiresAt.slice(0, 10)}${facts.replacement ? ` → ${facts.replacement}` : ''}`));
    else if (facts.status === 'deprecated') out.push(line('deprecated', `fal marks ${endpoint} deprecated${facts.replacement ? ` → ${facts.replacement}` : ' (no replacement named)'}`));
    for (const [field, accepted] of Object.entries(facts.enums)) {
        const ours = sent?.get(field);
        if (ours) {
            const dropped = [...ours].filter((v) => !accepted.includes(v));
            if (dropped.length) out.push(line('dropped-option', `the app sends ${field} ${list(dropped)} — fal no longer accepts it (fal takes ${list(accepted)})`));
        }
        if (!WATCHED.test(field)) continue;
        const extra = accepted.filter((v) => !ours?.has(v));
        if (!extra.length) continue;
        out.push(line('new-option', ours
            ? `fal now offers ${field} ${list(extra)} — not in the app`
            : `fal offers ${field} ${list(accepted)} — the app never sends ${field} (fal's default is used)`));
    }
    if (lastSwitches) {
        const fresh = facts.switches.filter((s) => !lastSwitches.includes(s) && !sent?.has(s));
        if (fresh.length) out.push(line('new-switch', `fal added the on/off setting${fresh.length > 1 ? 's' : ''} ${list(fresh)} — not in the app`));
    }
    return out;
}

/** fal's PUBLIC price from the endpoint's llms.txt "## Pricing" section — only when it states ONE amount per ONE
 *  unit we can compare (second / image). Anything else → null + why (never a guess). */
export type FalPublicPrice = { usd: number; unit: 'second' | 'image'; size?: string } | { why: string };
export function parseFalPublicPrice(llmsTxt: string): FalPublicPrice {
    const sec = llmsTxt.match(/^##\s*Pricing\s*$([\s\S]*?)(?=^##\s)/m)?.[1] ?? llmsTxt.match(/^##\s*Pricing\s*$([\s\S]*)/m)?.[1];
    if (!sec) return { why: 'fal\'s page has no Pricing section' };
    const words = sec.split(/For example|For more details/i)[0];
    const amounts = [...new Set([...words.matchAll(/\$\s?(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1])))];
    if (amounts.length !== 1) return { why: amounts.length ? `fal lists ${amounts.length} prices in words (by size or sound)` : 'fal\'s Pricing section names no amount' };
    const size = words.match(/\b(480p|720p|1080p|1440p|2160p|4k)\b/i)?.[1].toLowerCase();
    const at = size ? { size: size === '2160p' ? '4k' : size } : {};
    if (/per\s+(?:every\s+)?second|each second|every second|\/\s?s(?:ec)?\b/i.test(words)) return { usd: amounts[0], unit: 'second', ...at };
    if (/per\s+(?:image|picture)|each image|every image/i.test(words)) return { usd: amounts[0], unit: 'image', ...at };
    return { why: 'fal prices it by another unit (megapixel, run, characters…)' };
}

/** Compare fal's public price with the app's own (same unit). > 5% apart = a 'price' line. */
export function priceCheck(
    endpoint: string,
    manifestIds: string[],
    fal: FalPublicPrice | null,
    /** The app's price at fal's named size (`fal.size`), else at the cell's own first priced size. */
    ours: { usd: number; unit: 'second' | 'image' } | null,
): { check: FalPriceCheck; line?: FalDriftLine } {
    if (!fal) return { check: { endpoint, state: 'not-checked', why: 'fal\'s price page did not answer' } };
    if ('why' in fal) return { check: { endpoint, state: 'not-checked', why: fal.why } };
    if (!ours) return { check: { endpoint, state: 'not-checked', why: 'the app has no single price for this endpoint' } };
    if (ours.unit !== fal.unit) return { check: { endpoint, state: 'not-checked', why: `fal prices per ${fal.unit}, the app per ${ours.unit}` } };
    const apart = Math.abs(fal.usd - ours.usd) / Math.max(ours.usd, 1e-9);
    if (apart <= 0.05) return { check: { endpoint, state: 'same' } };
    return {
        check: { endpoint, state: 'changed' },
        line: { endpoint, manifestIds, kind: 'price', words: `fal's price changed: the app shows $${ours.usd} → fal now says $${fal.usd} per ${fal.unit}${fal.size ? ` at ${fal.size}` : ''}` },
    };
}
