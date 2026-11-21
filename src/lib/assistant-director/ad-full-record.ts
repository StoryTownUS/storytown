/* ═══════════════════════════════════════════════════════════════
   AD full record (AD-O1c) — WHAT WAS SENT and WHAT CAME BACK, word for word
   ───────────────────────────────────────────────────────────────
   Owner-approved 2026-11-05: "for my account we can see the words, the
   prompt, everything; for anybody that opts in, everything they send".

   WHO: the accounts in RECORDED_ACCOUNTS always, plus any user whose
   research switch (Settings → Plan, user_tiers.research_consent) is ON.
   The SERVER decides (ad-full-record-server.ts), never the client.
   Everyone else: numbers only (ad-metrics.ts, AD-O1a), unchanged.

   This file is PURE (no network, no stores): it turns one model call into
     · one call row  (table ad_model_calls, migration 018), and
     · its distinct texts (table ad_prompt_parts: sha256 hash → text, ONCE).
   Most texts are identical call to call (voice, rules + tools, every older
   chat message), so a call row holds only hashes + sizes; a text is stored
   the first time it is ever seen.

   Never a key: EVERY text and every value in the reply's tool calls goes
   through scrubForRecord (the app's key scrubber, redact-keys.ts, plus
   sign-in tokens, card-like numbers and "password = …" style secrets)
   BEFORE it is hashed or stored.
   SERVER ONLY in practice (node:crypto) — the chat route and the record route.
   ═══════════════════════════════════════════════════════════════ */

import { createHash } from 'node:crypto';
import { redactKeys } from '@/lib/redact-keys';
import { scrubForRecord, SCRUBBED } from './ad-secret-scrub';
import type { ADSystemPartChars } from './ad-metrics';

/** Accounts whose AD sessions are ALWAYS fully recorded (the owner). Mirrored in migration 018's SQL (a test pins it). */
export const RECORDED_ACCOUNTS: readonly string[] = ['ale@thinkingmonkeys.us'];

export function isRecordedAccount(email: string | null | undefined): boolean {
    return !!email && RECORDED_ACCOUNTS.includes(email.trim().toLowerCase());
}

/** The prompt's parts in send order (same names as the AD numbers, AD-O1a), + the chat and the tool list. */
export const FULL_RECORD_PARTS = ['voice', 'character', 'operations', 'storyCraft', 'language', 'rulesAndTools', 'memory', 'pageContext'] as const;
export type FullRecordPart = (typeof FULL_RECORD_PARTS)[number];

/* ─── The scrubber: ad-secret-scrub.ts (pure, so the browser can use it too; AD-M2a) ─── */

export { scrubForRecord } from './ad-secret-scrub';

/** Field NAMES whose value is a secret whatever it looks like (on top of redact-keys' provider-key fields). */
const SECRET_FIELD = /^(?:.*(?:api[_-]?key|apikey|secret|password|passwd|token|authorization|cookie|private[_-]?key)|key|keys|providerkeys|cardnumber|card_number|cvc|cvv)$/i;

/** Deep scrub: key-named fields blanked (redact-keys + SECRET_FIELD), then every string through scrubForRecord. Never mutates. */
export function scrubDeep<T>(value: T): T {
    const walk = (v: unknown, depth: number): unknown => {
        if (typeof v === 'string') return scrubForRecord(v);
        if (v === null || typeof v !== 'object' || depth > 12) return v;
        if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1));
        const o: Record<string, unknown> = {};
        for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
            o[k] = SECRET_FIELD.test(k) && x !== null && x !== undefined && x !== '' ? SCRUBBED : walk(x, depth + 1);
        }
        return o;
    };
    return walk(redactKeys(value), 0) as T;
}

/* ─── Hashing + the tool list + the reply's steps ─── */

export function sha256Hex(text: string): string {
    return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * The tool list as it went out: the catalog lines "- key(params) [class] — …" are the tools the AD saw;
 * the "More tools" lines name the hidden ones. Read from the rules + tools text itself (the exact thing sent).
 */
export function toolListOf(rulesAndTools: string): { shown: string[]; more: string[] } {
    const i = rulesAndTools.indexOf('\nAvailable tools:\n');
    if (i < 0) return { shown: [], more: [] };
    const shown: string[] = [];
    const more: string[] = [];
    let inMore = false;
    for (const line of rulesAndTools.slice(i).split('\n')) {
        if (line.startsWith('More tools (')) { inMore = true; continue; }
        if (!inMore) {
            const m = /^- ([A-Za-z][A-Za-z0-9]*)\(/.exec(line);
            if (m) shown.push(m[1]);
        } else {
            const m = /^- [a-z][a-z0-9-]* — .*?: ([A-Za-z0-9, ]+)$/.exec(line);
            if (m) more.push(...m[1].split(',').map((s) => s.trim()).filter(Boolean));
        }
    }
    return { shown, more };
}

export interface RecordedToolCall {
    tool: string | null;
    args: Record<string, unknown> | null;
    /** The block could not be read as { tool, args } — kept as written (scrubbed). */
    garbled?: string;
}

/** The ad-action blocks in a reply (the same fenced form ad-protocol reads), args scrubbed. */
export function toolCallsOf(reply: string): RecordedToolCall[] {
    const out: RecordedToolCall[] = [];
    const re = /```ad-action\s*([\s\S]*?)```/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(reply)) !== null) {
        const raw = m[1].trim();
        try {
            const p = JSON.parse(raw) as { tool?: unknown; args?: unknown };
            const ok = p && typeof p === 'object' && !Array.isArray(p) && typeof p.tool === 'string';
            if (!ok) { out.push({ tool: null, args: null, garbled: scrubForRecord(raw.slice(0, 4000)) }); continue; }
            const args = p.args && typeof p.args === 'object' && !Array.isArray(p.args) ? scrubDeep(p.args as Record<string, unknown>) : {};
            out.push({ tool: p.tool as string, args });
        } catch {
            out.push({ tool: null, args: null, garbled: scrubForRecord(raw.slice(0, 4000)) });
        }
    }
    return out;
}

/* ─── One model call → one call row + its distinct texts ─── */

export interface PartRow { hash: string; text: string; chars: number }
/** A reference to a stored text: its hash + its size (so the view shows sizes without fetching texts). */
export interface PartRef { h: string; n: number }

export interface ModelCallUsage {
    provider: string;
    model: string | null;
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens: number;
    cost: number | null;
    finish: string | null;
}

export interface ModelCallInput {
    /** The system prompt's parts, exactly as buildADSystemPromptParts stacked them. */
    system: Record<keyof ADSystemPartChars, string>;
    /** AD-M2a: the AD's notebooks block, last in the system prompt ('' = none sent). */
    memory: string;
    /** The chat as the app sent it (before the page context was added). */
    messages: { role: string; content: unknown; hidden?: unknown }[];
    /** The chat as it went to the model (withContextOnLatest). */
    sentMessages: { role: string; content: unknown }[];
    reply: string;
    usage: ModelCallUsage;
    sessionId: string | null;
    jobId: string | null;
    stepIndex: number | null;
    projectId: string | null;
    page: string | null;
}

export interface ModelCallRow {
    session_id: string | null;
    job_id: string | null;
    step_index: number | null;
    project_id: string | null;
    page: string | null;
    cost: number | null;
    sent: {
        parts: Record<FullRecordPart, PartRef | null>;
        messages: { role: string; ref: PartRef }[];
        /** Where the page context went: added to the END of the latest message (null = not sent). */
        pageContextOn: 'latest-message' | null;
        tools: PartRef & { shown: number; more: number } | null;
    };
    came_back: {
        text: string;
        toolCalls: RecordedToolCall[];
        usage: ModelCallUsage;
    };
    part_hashes: string[];
}

const ROLE_RE = /^[a-z]{1,20}$/;

/**
 * Build the record for one call. Every text is scrubbed FIRST, then hashed; a text that appears twice
 * (in this call or any other) is the same hash, so it is one part row. Empty parts store nothing.
 */
export function buildModelCallRecord(a: ModelCallInput): { call: ModelCallRow; parts: PartRow[] } {
    const parts = new Map<string, PartRow>();
    const put = (raw: string): PartRef | null => {
        if (!raw) return null;
        const text = scrubForRecord(raw);
        const hash = sha256Hex(text);
        if (!parts.has(hash)) parts.set(hash, { hash, text, chars: text.length });
        return { h: hash, n: text.length };
    };
    const textOf = (c: unknown): string => (typeof c === 'string' ? c : JSON.stringify(c ?? ''));

    // The page context rides on the latest message: store the history message as the app sent it, and the
    // added ending once as the pageContext part (so every older message keeps ONE hash call after call).
    const hist = Array.isArray(a.messages) ? a.messages : [];
    const sent = Array.isArray(a.sentMessages) ? a.sentMessages : [];
    let pageContext = '';
    let messages = hist;
    if (hist.length > 0 && sent.length === hist.length) {
        const before = textOf(hist[hist.length - 1].content);
        const after = textOf(sent[sent.length - 1].content);
        if (after !== before) {
            if (after.startsWith(before)) pageContext = after.slice(before.length);
            else messages = sent; // unexpected shape → keep exactly what went out
        }
    } else if (sent.length > 0) {
        messages = sent;
    }

    const sys = a.system;
    const rec: Record<FullRecordPart, PartRef | null> = {
        voice: put(sys.voice),
        character: put(sys.character),
        operations: put(sys.operations),
        storyCraft: put(sys.storyCraft),
        language: put(sys.language),
        rulesAndTools: put(sys.rulesAndTools),
        memory: put(a.memory),
        pageContext: put(pageContext),
    };
    const msgRefs = messages.map((m) => ({
        role: typeof m.role === 'string' && ROLE_RE.test(m.role) ? m.role : 'user',
        ref: put(textOf(m.content)) ?? { h: sha256Hex(''), n: 0 },
    }));
    const list = toolListOf(sys.rulesAndTools);
    const toolsRef = list.shown.length + list.more.length > 0 ? put(JSON.stringify(list)) : null;

    const call: ModelCallRow = {
        session_id: a.sessionId,
        job_id: a.jobId,
        step_index: a.stepIndex,
        project_id: a.projectId,
        page: a.page,
        cost: typeof a.usage.cost === 'number' && Number.isFinite(a.usage.cost) ? a.usage.cost : null,
        sent: {
            parts: rec,
            messages: msgRefs,
            pageContextOn: pageContext ? 'latest-message' : null,
            tools: toolsRef ? { ...toolsRef, shown: list.shown.length, more: list.more.length } : null,
        },
        came_back: {
            text: scrubForRecord(a.reply),
            toolCalls: toolCallsOf(a.reply),
            usage: scrubDeep(a.usage),
        },
        part_hashes: [],
    };
    // An empty message still points somewhere real: make sure its (empty) text row exists.
    for (const m of msgRefs) if (m.ref.n === 0 && !parts.has(m.ref.h)) parts.set(m.ref.h, { hash: m.ref.h, text: '', chars: 0 });
    call.part_hashes = [...parts.keys()];
    return { call, parts: [...parts.values()] };
}

/** Rough size of one record as stored (call row JSON + the texts NOT already stored). For the storage estimate. */
export function recordBytes(r: { call: ModelCallRow; parts: PartRow[] }, alreadyStored: ReadonlySet<string> = new Set()): { callRow: number; newParts: number } {
    const enc = (s: string) => Buffer.byteLength(s, 'utf8');
    return {
        callRow: enc(JSON.stringify(r.call)),
        newParts: r.parts.filter((p) => !alreadyStored.has(p.hash)).reduce((a, p) => a + enc(p.text) + 64, 0),
    };
}
