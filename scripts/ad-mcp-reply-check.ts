#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════
   MCP-HONESTY 2 (owner "all 3", 2026-11-20) — the AD's lie check on
   Claude Code's final reply, as a Claude Code "Stop" hook.
   ───────────────────────────────────────────────────────────────
   When the owner's Claude Code drives the live app through the dev
   bridge (scripts/ad-mcp-live-bridge.ts, MCP server `storytown`), its
   last reply is checked against what the bridge's tools REALLY
   returned this turn, with the AD's OWN checker — `checkReply` from
   src/lib/assistant-director/ad-honesty.ts, never a copy. Each
   liveCallTool result carries `note` (the AD's studioNote of the
   result), read with ad-honesty `receiptsSinceDirector` = the same
   receipt the AD's own replies are checked against.

   Held  → stdout {"decision":"block","reason":"…"} (Claude goes back).
   Pass / no liveCallTool this turn / stop_hook_active → exit 0, silent.
   (= at most one hold per turn.) A broken input → stderr + exit 1 (a
   non-blocking hook error the owner sees — never a silent pass).

   Hook contract: https://code.claude.com/docs/en/hooks (Stop: stdin has
   transcript_path, stop_hook_active, last_assistant_message).
   Install: docs/design/ad-mcp-dev-tools.md → "Lie check on Claude
   Code's reply". Run: node --import ./scripts/alias-loader.mjs scripts/ad-mcp-reply-check.ts
   ═══════════════════════════════════════════════════════════════ */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { ADReceipt } from '@/lib/assistant-director/ad-honesty';

export const CALL_TOOL = 'mcp__storytown__liveCallTool';

interface Block { type?: string; text?: string; id?: string; name?: string; input?: { tool?: unknown }; tool_use_id?: string; content?: unknown; is_error?: boolean }
interface Entry { type?: string; isSidechain?: boolean; message?: { content?: unknown } }
export interface StopInput { transcript_path?: string; stop_hook_active?: boolean; last_assistant_message?: string }

const blocksOf = (e: Entry): Block[] => (Array.isArray(e.message?.content) ? e.message!.content as Block[] : []);
const textOf = (c: unknown): string => typeof c === 'string' ? c
    : Array.isArray(c) ? (c as Block[]).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n') : '';
/** A message the human typed (not a tool result). */
const isHumanTurn = (e: Entry) => e.type === 'user' && !e.isSidechain
    && (typeof e.message?.content === 'string' || (blocksOf(e).length > 0 && !blocksOf(e).some((b) => b.type === 'tool_result')));

/** This turn (since the last human message): the last assistant text + every liveCallTool use with its result. */
export function readTurn(jsonl: string): { reply: string; calls: { tool: string; resultText: string; isError: boolean }[] } {
    const entries = jsonl.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Entry)
        .filter((e) => (e.type === 'user' || e.type === 'assistant') && !e.isSidechain);
    let from = 0;
    for (let i = entries.length - 1; i >= 0; i--) if (isHumanTurn(entries[i])) { from = i + 1; break; }
    const turn = entries.slice(from);
    const uses = new Map<string, string>();
    const calls: { tool: string; resultText: string; isError: boolean }[] = [];
    let reply = '';
    for (const e of turn) {
        for (const b of blocksOf(e)) {
            if (e.type === 'assistant' && b.type === 'tool_use' && b.name === CALL_TOOL && b.id) uses.set(b.id, String(b.input?.tool ?? '(no tool named)'));
            if (e.type === 'user' && b.type === 'tool_result' && b.tool_use_id && uses.has(b.tool_use_id)) {
                calls.push({ tool: uses.get(b.tool_use_id)!, resultText: textOf(b.content), isError: !!b.is_error });
            }
        }
        const said = e.type === 'assistant' ? textOf(e.message?.content).trim() : '';
        if (said) reply = said;
    }
    return { reply, calls };
}

/** One bridge result → its ADReceipt: the AD's own studioNote when the tab sent one, else the result as returned. */
export function receiptOf(call: { tool: string; resultText: string; isError: boolean }, fromNote: (note: string) => ADReceipt[]): ADReceipt {
    let out: { note?: unknown; ok?: unknown; message?: unknown; prompt?: unknown; status?: unknown; result?: { ok?: unknown; message?: unknown } } | null = null;
    try { out = JSON.parse(call.resultText); } catch { /* not JSON (a CDP / bridge error string) — said as a failure below */ }
    if (out && typeof out.note === 'string') {
        const r = fromNote(out.note)[0];
        if (r) return r;
    }
    const ok = !call.isError && (out?.result?.ok ?? out?.ok) === true;
    const message = String(out?.result?.message ?? out?.message ?? (out?.status === 'needs-approval' ? `waiting for the Go ahead: ${out.prompt}` : call.resultText));
    return { tool: call.tool, ok, message, full: call.resultText };
}

/** The Stop hook's answer: the block JSON when the reply is held, null when it passes / nothing to check. */
export async function replyCheck(input: StopInput, readTranscript: (path: string) => string): Promise<string | null> {
    if (input.stop_hook_active) return null; // one hold max per turn
    if (!input.transcript_path) throw new Error('Stop hook input has no transcript_path.');
    const turn = readTurn(readTranscript(input.transcript_path));
    if (!turn.calls.length) return null; // no storytown call this turn → not ours to check
    const { checkReply, receiptsSinceDirector } = await import('@/lib/assistant-director/ad-honesty');
    const fromNote = (note: string) => receiptsSinceDirector([{ role: 'user', hidden: true, content: note }]);
    const receipts = turn.calls.map((c) => receiptOf(c, fromNote));
    const reply = (typeof input.last_assistant_message === 'string' && input.last_assistant_message.trim()) || turn.reply;
    const verdict = checkReply(reply, receipts);
    if (verdict.ok) return null;
    const showed = receipts.map((r) => `${r.tool} ${r.ok ? 'done' : 'FAILED'}: ${r.message}`).join(' | ');
    return JSON.stringify({
        decision: 'block',
        reason: `StoryTown honesty check (the AD's own checkReply) held your reply: ${verdict.reason}`
            + `${verdict.sentence ? ` Held sentence: "${verdict.sentence}".` : ''}`
            + ` What the tools really showed this turn: ${showed} — say only what these results show.`,
    });
}

async function main() {
    const input = JSON.parse(readFileSync(0, 'utf8')) as StopInput;
    const out = await replyCheck(input, (p) => readFileSync(p, 'utf8'));
    if (out) process.stdout.write(out);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((e) => {
        process.stderr.write(`[ad-mcp-reply-check] could not check the reply: ${e instanceof Error ? e.message : String(e)}\n`);
        process.exit(1);
    });
}
