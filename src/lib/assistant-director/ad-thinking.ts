/* ═══════════════════════════════════════════════════════════════
   AD — private thinking vs the reply (live leak 2026-11-10, Muybridge)
   ───────────────────────────────────────────────────────────────
   Some brains write their reasoning INTO the answer text: tagged
   (<think>…</think>, <thinking>, <reasoning>, the gpt-oss "analysis"
   channel) or untagged ("…Need action block last. Since 2+ change steps
   planJob first. Let's emit."). That text is the AD's thinking — it belongs
   in the "Thought for Ns" row (Show work steps), NEVER in the reply bubble.
   `splitThinking` is applied to every reply before it is read (ad-loop,
   ad-media-wrapup, the live stream), so it holds for every brain.
   ═══════════════════════════════════════════════════════════════ */

const TAGGED = /<(think|thinking|reasoning|reflection)>([\s\S]*?)(?:<\/\1>|$)/gi;
// gpt-oss "harmony" format leaking raw: analysis channel(s) = thinking, final channel = reply.
const HARMONY_ANALYSIS = /<\|channel\|>\s*(?:analysis|commentary)\s*<\|message\|>([\s\S]*?)(?=<\|end\|>|<\|start\|>|<\|channel\|>|$)/gi;
const HARMONY_TOKENS = /<\|(?:start|end|return|channel|message|constrain)\|>(?:assistant|final)?/gi;
const ACTION_FENCE = /```ad-action[\s\S]*?(?:```|$)/;

/* Untagged reasoning: words a reply to the director never says — the app's machinery, or the model
   planning its own answer. Two DIFFERENT markers = thinking (one alone can be an honest slip). */
const MARKERS: readonly RegExp[] = [
    /\baction block\b/i,
    /\bad-action\b/i,
    /\blet'?s emit\b|\bemit (?:the|an?|it)\b/i,
    /\bplanJob\b/,
    /\[studio[:\]]/i,
    /\b(?:system prompt|studio note|honesty check|tool call)\b/i,
    /\bwe (?:must|need to|should)\b/i,
    /\b(?:could|should) (?:say|mention|reply|answer)\b/i,
    /\bthe user\b/i,
    /\bneed (?:an? )?(?:action|tool|block)\b/i,
];

/* H-RUN-49 (live: a true answer + "First action open skill.final with block."): ONE sentence of machinery inside a real
   reply. These words never belong in a reply to the director, so a sentence with one is thinking on its own. */
const MACHINERY: readonly RegExp[] = [
    /\bad-action\b/i,
    /\bplanJob\b/,
    /\[studio[:\]]/i,
    /\b(?:skill|channel|message)\.(?:final|analysis|commentary)\b/i, // "skill.final" leftovers
    /\b(?:first|next) action\b[^.!?]*\b(?:block|open|call|emit)\b/i,
    /\bwith block\b/i,                                 // not "action block": a screenplay word
    /\blet'?s emit\b/i,
];
const sentenceSplit = (p: string) => p.match(/(?:[^.!?\n]|[.!?](?=[^\s.!?]))+[.!?]*\s*/g) ?? [];

/** True when untagged prose is the model planning its reply, not the reply. */
export function looksLikeThinking(prose: string): boolean {
    const p = prose.replace(/[‘’]/g, "'");
    return MARKERS.filter((re) => re.test(p)).length >= 2;
}

/**
 * Split a model reply into its private thinking and what the director may read.
 * `said` keeps any ad-action block (a real action is never lost with the thinking).
 */
export function splitThinking(reply: string): { thinking: string; said: string } {
    const parts: string[] = [];
    let said = reply.replace(TAGGED, (_m, _tag, body: string) => { parts.push(body.trim()); return ''; });
    said = said.replace(HARMONY_ANALYSIS, (_m, body: string) => { parts.push(body.trim()); return ''; });
    said = said.replace(HARMONY_TOKENS, '').trim();
    const fence = ACTION_FENCE.exec(said)?.[0] ?? '';
    const prose = fence ? said.replace(fence, '').trim() : said;
    if (prose && looksLikeThinking(prose)) {
        parts.push(prose);
        said = fence;
    } else if (prose) {
        const leaked = sentenceSplit(prose).filter((x) => MACHINERY.some((re) => re.test(x.replace(/[‘’]/g, "'"))));
        if (leaked.length) {
            parts.push(leaked.map((x) => x.trim()).join(' '));
            let kept = prose;
            for (const x of leaked) kept = kept.replace(x, '');
            said = [kept.replace(/[ \t]{2,}/g, ' ').trim(), fence].filter(Boolean).join('\n\n');
        }
    }
    return { thinking: parts.filter(Boolean).join('\n\n'), said: said.trim() };
}
