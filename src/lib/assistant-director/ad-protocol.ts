/* ═══════════════════════════════════════════════════════════════
   Assistant Director (AD) — Action Protocol
   ───────────────────────────────────────────────────────────────
   A provider-agnostic way for the model to "pull a lever": when the
   AD wants to act, it emits a fenced block:

       ```ad-action
       { "tool": "openSection", "args": { "section": "bible" } }
       ```

   We parse that out of the streamed text and run it through the
   executor. This works on EVERY provider — OpenAI, Claude, Gemini,
   and local Ollama/Muse — because it needs no proprietary
   function-calling API. That is what makes the free/local AD possible.
   ═══════════════════════════════════════════════════════════════ */

import type { ADToolCall } from './ad-types';
import { describeADToolsFor, getADTool } from './ad-tools';

const FENCE = /```ad-action\s*([\s\S]*?)```/g;

/**
 * The directive appended to the AD system prompt. Teaches the model the
 * action protocol and hands it the tool catalog for THIS step: the page's
 * tools + any department opened this request, then the "More tools" block
 * (AD-T2). The fixed rules text before "Available tools:" never changes
 * (byte-identical, pinned) so the provider cache keeps hitting.
 */
export function buildADDirective(page?: string | null, loadedAreas: readonly string[] = []): string {
    return [
        '',
        '## Acting in the app (Assistant Director tools)',
        'You are not only a thinker — you can operate Story Town. When the director',
        'asks you to DO something an available tool covers, emit a fenced block:',
        '',
        '```ad-action',
        '{ "tool": "<toolKey>", "args": { ... } }',
        '```',
        '',
        'Rules:',
        '- Emit at most ONE ad-action block per reply, as the LAST thing in the message.',
        '- You work in steps. After a READ/reversible action you will get a message starting',
        '  "[studio]" with the result — read it and continue (talk, or take the next step).',
        '  "[studio]" messages come from the app, not the director; never quote them back.',
        '- A [costly] action the director did NOT ask for pauses for their OK (one plain film-crew',
        '  sentence). When the director\'s own message asked for it ("make Sal", "go ahead") and it is',
        '  in your planJob plan, it runs straight away — their words were the OK; never make them click',
        '  a second time. The result comes back as "[studio]"; carry on with the next planned step.',
        '- Only use a tool from the catalog below; use the exact key and argument names.',
        '- Before an image/video/media action, write 1-2 vivid sentences describing what you',
        '  are about to create — the subject, setting, light, mood, framing — as a director',
        '  briefing the shot. This IS the seed for the generated prompt, so make it visual and',
        '  specific (not a terse "Proceeding now."). For non-media tools, one sentence in your voice;',
        '  the wrap-up after a job is in your full voice, the facts unchanged.',
        '- When the director has ALREADY asked you to do something ("make the picture for shot 7",',
        '  "yes, build it"), emit the ad-action in THAT reply. Never answer with "Shall I…?" — that',
        '  makes them say yes twice. A reply that only describes the next step without its ad-action',
        '  block does nothing: always put the block in.',
        '- If you lack an id you need (e.g. a shotId or look preset id), ask for it or use a',
        '  read tool (like listFilmLooks) first — never invent ids.',
        '- If the request is just conversation, do NOT emit a block.',
        // Owner, 2026-10-25: no script deletes. AD-T6 (owner approved 2026-11-06): a whole SCENE may be deleted with deleteScene
        // (asks first); removing any OTHER text from the screenplay is still not open.
        '- You CAN delete a whole scene from the screenplay with deleteScene (the app asks the director first).',
        '  You cannot remove other text from the screenplay (a line, a word) at this time. If asked, say plainly:',
        '  "I can\'t do that at this time — removing text in the script isn\'t open to me yet. You can do it yourself in the Write tab."',
        '  Never fake a delete with another tool (no script import, rewrite or storyboard delete to fake it).',
        '  Feedback and notes on the script are still fine. Adding a scene at the END of the script from a beat or',
        '  a treatment section (beatToScene / treatmentToScene) is open to you — it never changes what is written.',
        '  So is adding a scene heading (addScene) and ADDING lines inside a scene (writeSceneLines: action,',
        '  character, dialogue, parenthetical, transition) — never say you cannot write a scene\'s lines.',
        // AD-T2b (live hole 2026-11-04): a tool named only under "More tools" was read as "not available".
        // AD-CALL-1: call it directly — the department opens and it runs in the same step (no listMoreTools turn).
        '- A tool named under More tools IS available: call it directly by its exact key; its department opens and it',
        '  runs in the same step. Use listMoreTools only to read full descriptions first.',
        '  Never tell the director you can\'t do something a More-tools tool does.',
        '',
        'Available tools:',
        describeADToolsFor(page, loadedAreas),
        '',
    ].join('\n');
}

/**
 * Extract the FIRST ad-action block from model text.
 * Returns the parsed call + the text with the block stripped (for display),
 * or null if there is no valid block.
 */
export function parseADAction(text: string): { call: ADToolCall; cleanText: string } | null {
    const read = readADAction(text);
    return read.kind === 'action' ? { call: read.call, cleanText: read.cleanText } : null;
}

/**
 * AD-S1 part B: tell PROSE (no ad-action fence at all) apart from a GARBLED call (the fence is
 * there but can't be read — bad JSON, no tool name, or never closed). The loop sends a garbled
 * call back to the AD once, never treats it as talk. `cleanText` = the words with the broken
 * block cut out (the raw block never reaches the director).
 */
export type ADActionRead =
    | { kind: 'action'; call: ADToolCall; cleanText: string }
    | { kind: 'prose'; cleanText?: string } // cleanText: the words with stray <|…|> model tokens cut (slips G-36)
    | { kind: 'garbled'; reason: string; plain: string; cleanText: string };

const OPEN_MARK = /```ad-action/;

/** R1b (GPU smoke 2026-11-15, Haiku): the call written as a ```json block or a bare `{ "tool": …, "args": … }` line
 *  instead of an ad-action fence — it was PRINTED in the chat and nothing ran. A known tool's call is read as the
 *  action (same gates as any call); the words around it stay. */
const LOOSE_CALL = /```(?:json)?\s*(\{[\s\S]*?\})\s*```|(\{\s*"tool"\s*:\s*"[^"]+"[\s\S]*?\})\s*$/m;
function looseCall(text: string): ADActionRead | null {
    const m = LOOSE_CALL.exec(text);
    if (!m) return null;
    const cleanText = text.replace(m[0], '').trim();
    // H6(b) 2026-11-17: a block that IS a call ("tool": …) but can't run is said back in-loop, never treated as talk.
    // An unknown name / unreadable JSON stays talk (R1b: "Here is an example: {"tool": "noSuchTool"}" is prose); a REAL
    // tool with broken args is a call that can't run → told back.
    let v: unknown;
    try { v = JSON.parse(m[1] ?? m[2]); } catch { return null; }
    const o = v as { tool?: unknown } | null;
    const real = !!o && typeof o === 'object' && typeof o.tool === 'string' && !!getADTool(o.tool);
    return callFrom(v, cleanText, real ? 'outside an ad-action block' : null);
}

/** One `{ tool, args }` object → the action; anything else → the "was not run" note (or prose when `how` is null). */
function callFrom(v: unknown, cleanText: string, how: string | null): ADActionRead | null {
    const o = v as { tool?: unknown; args?: unknown } | null;
    const bad = (why: string) => (how ? unrun(`the call was written ${how}, and ${why}`, cleanText) : null);
    if (!o || typeof o !== 'object' || Array.isArray(o)) return bad('it is not ONE { "tool": …, "args": { … } } object');
    if (typeof o.tool !== 'string' || !getADTool(o.tool)) return bad(`there is no tool called "${String(o.tool)}"`);
    if (o.args != null && (typeof o.args !== 'object' || Array.isArray(o.args))) return bad('"args" is not an object');
    return { kind: 'action', call: { tool: o.tool, args: argsOf(o as Record<string, unknown>) }, cleanText };
}

/** KR5-3 (Klotho rerun 5): settings written NEXT TO "tool" instead of inside "args" ({ "tool": …, "voice": "George" })
 *  are read as args — never "Missing required parameter voice" when the voice was given. A key in `args` wins. */
function argsOf(o: Record<string, unknown>): Record<string, unknown> {
    const { tool: _t, args, ...loose } = o;
    return { ...loose, ...((args ?? {}) as Record<string, unknown>) };
}

const unrun = (reason: string, cleanText: string): ADActionRead => ({
    kind: 'garbled', reason: `${reason} — that call was NOT run`, plain: 'the step was written in the wrong format', cleanText,
});

/** H6(b) / KF-14 (2026-11-17): "<function_calls> [{"tool": …, "args": …}]" — another model's call format. ONE known
 *  call with an args object runs as that call (same gates); anything else is told back in-loop as not run. */
const FUNCTION_CALLS = /<function_calls>([\s\S]*?)(?:<\/function_calls>|$)/;
function functionCalls(text: string): ADActionRead | null {
    const m = FUNCTION_CALLS.exec(text);
    if (!m) return null;
    const cleanText = text.replace(m[0], '').trim();
    let v: unknown;
    try { v = JSON.parse(m[1].trim()); } catch {
        return unrun('the call was written as <function_calls> (not an ad-action block) and could not be read', cleanText);
    }
    const list = Array.isArray(v) ? v : [v];
    if (list.length !== 1) return unrun(`the call was written as <function_calls> with ${list.length} calls — one ad-action block per reply`, cleanText);
    return callFrom(list[0], cleanText, 'as <function_calls> (not an ad-action block)');
}

/** slips (G-36, Inkling 2 Small r3: "Reading the cards now.<|content_invoke_tool_json|>{"name":"readToolCards","args":…}
 *  <|end_message|>" reached the director): a brain's OWN tool-call tokens. A call inside them runs as that call (same
 *  path as <function_calls>, "name" read as "tool"); an unreadable one is told back; any other <|…|> token is cut. */
const SPECIAL_TOKEN = /<\|[^|<>\n]{1,60}\|>/g;
const TOKEN_CALL = /<\|[^|<>\n]{0,60}(?:tool|invoke|call|function)[^|<>\n]{0,60}\|>\s*(\{[\s\S]*?\})\s*(?=<\||$)/i;
export const dropSpecialTokens = (text: string): string => text.replace(SPECIAL_TOKEN, ' ').replace(/[ \t]{2,}/g, ' ').trim();
function tokenCall(text: string): ADActionRead | null {
    const m = TOKEN_CALL.exec(text);
    if (!m) return null;
    const cleanText = dropSpecialTokens(text.replace(m[0], ''));
    let v: unknown;
    try { v = JSON.parse(m[1]); } catch {
        return unrun("the call was written in the brain's own <|…|> tokens (not an ad-action block) and could not be read", cleanText);
    }
    const o = v as { name?: unknown; tool?: unknown } | null;
    if (o && typeof o === 'object' && o.tool == null && typeof o.name === 'string') { const { name, ...rest } = o; v = { ...rest, tool: name }; }
    return callFrom(v, cleanText, "in the brain's own <|…|> tokens (not an ad-action block)");
}

export function readADAction(text: string): ADActionRead {
    const read = readADActionRaw(text);
    if (!new RegExp(SPECIAL_TOKEN.source).test(text)) return read; // never .test on the /g one (lastIndex)
    // ponytail: one more pass over the words — the token cut lives here, the ONE parse point every door reads.
    if (read.kind === 'prose') return { kind: 'prose', cleanText: dropSpecialTokens(text) };
    return { ...read, cleanText: dropSpecialTokens(read.cleanText) };
}
function readADActionRaw(text: string): ADActionRead {
    const parsed = parseFenced(text);
    if (parsed.kind !== 'prose') return parsed;
    const open = OPEN_MARK.exec(text);
    if (!open) return tokenCall(text) ?? functionCalls(text) ?? looseCall(text) ?? { kind: 'prose' };
    return {
        kind: 'garbled',
        reason: 'the ad-action block was never closed (no closing ```)',
        plain: 'the step was cut off before it ended',
        cleanText: text.slice(0, open.index).trim(),
    };
}

function parseFenced(text: string): ADActionRead {
    FENCE.lastIndex = 0;
    const match = FENCE.exec(text);
    if (!match) return { kind: 'prose' };

    const raw = match[1].trim();
    const cleanText = text.replace(match[0], '').trim();
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch (e) {
        // Malformed JSON — never acted on, never shown; the loop sends it back with the reason.
        return { kind: 'garbled', reason: `the JSON could not be read (${e instanceof Error ? e.message : String(e)})`, plain: 'the step was written in a broken form', cleanText };
    }

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return { kind: 'garbled', reason: 'the block is not a JSON object like { "tool": ..., "args": { ... } }', plain: 'the step was written in a broken form', cleanText };
    }
    if (typeof (parsed as { tool?: unknown }).tool !== 'string' || !(parsed as { tool: string }).tool.trim()) {
        return { kind: 'garbled', reason: 'the block has no "tool" name', plain: "the step didn't say what to do", cleanText };
    }
    const args = (parsed as { args?: unknown }).args;
    if (args != null && (typeof args !== 'object' || Array.isArray(args))) {
        return { kind: 'garbled', reason: '"args" must be an object { ... }', plain: "the step's details were in a broken form", cleanText };
    }

    const call: ADToolCall = { tool: (parsed as { tool: string }).tool, args: argsOf(parsed as Record<string, unknown>) };
    return { kind: 'action', call, cleanText };
}
