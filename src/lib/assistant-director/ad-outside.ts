/* ═══════════════════════════════════════════════════════════════
   The outside door (MCP-ready — NOT advertised)
   ───────────────────────────────────────────────────────────────
   Alejandro, 2026-10-15: "the AD is behaving as an MCP… our software
   should be ready for it." The AD already drives the app through ONE
   list of named tools (AD_TOOLS). This file DERIVES the list an outside
   AI may see from that same registry — there is no second copy to keep
   in sync. Change a tool and the AD, the "+" drawer and this list all
   change together.

   Which tools are open: a per-area allow-list (Story Bible, storyboard,
   pictures, Writer's Room import/check). Muybridge and other areas still
   being designed stay CLOSED until Alejandro is happy with them — flip a
   tool on by adding `outside: true` to it or its area below.

   House rules ride along unchanged — the outside door never bypasses
   them: every [costly] tool still needs the director's yes, keys stay in
   the user's own browser (the door relays into their open, signed-in
   app; it holds no keys), identity by id.

   Step 2 (later, after Muybridge settles): the relay itself.

   2026-10-18 — DECISION (Alejandro): the MCP is INTERNAL ONLY. "It's not for outside apps … it's for us
   because we will be training. So we need the AD to work as if as MCP, but it's really local." There is no
   outside door to build; this allow-list is parked. Our local MCP uses internalTools() = every AD tool.
   ═══════════════════════════════════════════════════════════════ */

import { AD_TOOLS, MORE_TOOLS_KEY } from './ad-tools';
import type { ADTool } from './ad-types';

/** Areas open to an outside AI today, by tool key. Everything else is closed by default. */
const OPEN_TODAY = new Set([
    // look + frame
    'setFrameShape', 'setLookPreset', 'listFilmLooks', 'setFilmLook',
    // Story Bible
    'addBibleCards', 'makeBiblePicture', 'bibleStatus', 'setCastTier', 'showCastTiers',
    // storyboard + pictures
    'readProject', 'scriptMap', 'readScene', 'findInScript', 'storyboardQuickPiece', 'makeShotPicture', 'editShotPictureArea', 'composeShotPicture', 'listPictureModels', 'setPictureModel',
    // Writer's Room: bring a script in, check it, name the project
    'importScreenplay', 'runFilmCheck', 'renameProject',
    // getting around
    'openSection',
]);

export function isOpenOutside(t: ADTool): boolean {
    return t.outside === true || OPEN_TODAY.has(t.key);
}

/** Names in the open list that are NOT real tools (a rename would land here). Empty = healthy. */
export function staleOutsideNames(): string[] {
    const keys = new Set(AD_TOOLS.map((t) => t.key));
    return [...OPEN_TODAY].filter((k) => !keys.has(k));
}

/** What an outside AI is told about one tool — straight from the AD's own definition. */
export interface OutsideTool {
    name: string;
    title: string;
    description: string;
    /** JSON-Schema-style inputs (the MCP shape). */
    inputSchema: { type: 'object'; properties: Record<string, { type: string; description: string; enum?: readonly string[] }>; required: string[] };
    /** true = the director must approve every call (never skipped from outside). */
    asksFirst: boolean;
}

const JSON_TYPE: Record<string, string> = { string: 'string', number: 'number', boolean: 'boolean', enum: 'string', object: 'object' };

function describe(t: ADTool): OutsideTool {
    return {
        name: t.key,
        title: t.label,
        description: t.description,
        inputSchema: {
            type: 'object',
            properties: Object.fromEntries(t.params.map((p) => [p.id, {
                type: JSON_TYPE[p.type] ?? 'string',
                description: p.description,
                ...(p.options ? { enum: p.options } : {}),
            }])),
            required: t.params.filter((p) => p.required).map((p) => p.id),
        },
        asksFirst: t.classification === 'costly',
    };
}

/** The outside list (PARKED — see the header), derived from AD_TOOLS every time — one source of truth. */
export function outsideTools(): OutsideTool[] {
    return AD_TOOLS.filter(isOpenOutside).map(describe);
}

/** OUR internal MCP (2026-10-18, Alejandro: "the MCP idea is for us internally … it's for us because we will be
 *  training"): EVERY AD tool, Muybridge included, the same list the AD itself has. Used by the local MCP servers
 *  (scripts/ad-mcp-server.ts offline, scripts/ad-mcp-live-bridge.ts in his open app). Never published. */
export function internalTools(): OutsideTool[] {
    // The "more tools" door (AD-T2) only means something inside the AD's page-scoped loop; MCP sees every tool already.
    return AD_TOOLS.filter((t) => t.key !== MORE_TOOLS_KEY).map(describe);
}
