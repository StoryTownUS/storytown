/* ═══════════════════════════════════════════════════════════════
   AI Chat — Action Block Parser
   
   Generic utility to extract fenced code blocks from streamed AI
   responses. Shared between shot surface and future agentic surfaces.
   
   Handles both complete and partial (mid-stream) responses gracefully.
   Uses the same JSON repair logic as story-chat-prompt.ts.
   ═══════════════════════════════════════════════════════════════ */

/**
 * Extract and parse fenced action blocks from an AI response.
 *
 * @param response - Full or partial AI response text
 * @param blockType - The fenced block language identifier (e.g., 'shot-actions', 'canvas-commands')
 * @returns Parsed JSON array, or empty array if no valid block found
 */
export function parseActionBlocks<T>(response: string, blockType: string): T[] {
    if (!response) return [];

    // Match: ```blockType\n...\n```
    const pattern = new RegExp(
        '```' + escapeRegex(blockType) + '\\s*\\n([\\s\\S]*?)\\n```',
        'g',
    );

    const results: T[] = [];

    let match: RegExpExecArray | null;
    while ((match = pattern.exec(response)) !== null) {
        const raw = match[1].trim();
        if (!raw) continue;

        try {
            const parsed = JSON.parse(repairJSON(raw));
            if (Array.isArray(parsed)) {
                results.push(...parsed);
            } else if (typeof parsed === 'object' && parsed !== null) {
                // Single action object — wrap in array
                results.push(parsed as T);
            }
        } catch {
            // Incomplete or malformed JSON — skip gracefully (likely mid-stream)
            console.warn(`[parse-action-blocks] Failed to parse ${blockType} block:`, raw.slice(0, 100));
        }
    }

    return results;
}

/* ─── Helpers ─── */

function escapeRegex(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Graceful JSON repair — same approach as story-chat-prompt.ts:140-159.
 * Handles common LLM JSON quirks: trailing commas, single quotes, etc.
 */
function repairJSON(raw: string): string {
    let s = raw.trim();

    // Strip markdown artifacts
    s = s.replace(/^```json\s*/i, '').replace(/```\s*$/, '');

    // Trailing comma before ] or }
    s = s.replace(/,\s*([\]}])/g, '$1');

    // Single quotes → double quotes (naive but effective for LLM output)
    // Only when the string doesn't already contain double quotes
    if (!s.includes('"') && s.includes("'")) {
        s = s.replace(/'/g, '"');
    }

    return s;
}
