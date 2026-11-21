#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════
   Export the AD experience record → training-ready files (research zone)
   ───────────────────────────────────────────────────────────────
   Reads YOUR ad_session_events from the StoryTown cloud (your own
   rows only — RLS, signed in as you) and writes, to
   ~/StoryTown/research-data/<date>/ (outside the repo, never committed):

     events.jsonl    every raw event, as stored (the source of truth;
                     scores are always recomputed from these)
     sessions.jsonl  one line per session in chat-message form
                     ({"messages":[{role,content}…], "meta":{…}}) —
                     the shape fine-tuning tools read with little or no
                     conversion. Tool steps appear as assistant tool
                     calls + their results; verdicts + later edits are
                     kept in meta, linked to the reply/item by id.
     report.txt      counts per kind/source, sessions with GAPS in their
                     sequence (an event that never landed — loud), and
                     sessions left out as tests.

   By default ONLY source=director-chat is exported for training; tests
   (Axon via MCP) are counted and listed, never mixed in (guard 10).

   Auth: needs your Supabase access token (your signed-in session). Axon
   reads it from the signed-in test browser over CDP (localStorage key
   "sb-<project>-auth-token" → access_token) and passes it via
   AD_EXPORT_TOKEN. The token is never written to disk or printed.

   Run:  AD_EXPORT_TOKEN=... node scripts/ad-record-export.mjs [--include-tests]
   ═══════════════════════════════════════════════════════════════ */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const envFile = join(here, '..', '.env.local');
const env = {};
try {
    for (const line of readFileSync(envFile, 'utf8').split('\n')) {
        const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
        if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
} catch { /* fall back to process.env */ }
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const TOKEN = process.env.AD_EXPORT_TOKEN;
const includeTests = process.argv.includes('--include-tests');

function die(msg) { console.error(`✗ ${msg}`); process.exit(1); }

/** Pure: events → { sessions, report }. Exported shape is tested in src/__tests__/ad-record-export.test.ts. */
export function buildExport(events, { includeTests: inc = false } = {}) {
    const bySession = new Map();
    for (const e of events) {
        if (!bySession.has(e.session_id)) bySession.set(e.session_id, []);
        bySession.get(e.session_id).push(e);
    }
    const sessions = [];
    const gaps = [];
    const tests = [];
    for (const [sid, evs] of bySession) {
        evs.sort((a, b) => a.seq - b.seq);
        const seqs = evs.map((e) => e.seq);
        const missing = [];
        for (let s = 1; s <= seqs[seqs.length - 1]; s++) if (!seqs.includes(s)) missing.push(s);
        if (missing.length) gaps.push({ session: sid, missing });
        const sources = [...new Set(evs.map((e) => e.source))];
        const isTest = sources.some((s) => s !== 'director-chat');
        if (isTest) tests.push({ session: sid, sources, events: evs.length });
        if (isTest && !inc) continue;

        const messages = [];
        const verdicts = [];
        const edits = [];
        const approvals = [];
        const usage = [];
        let start = null;
        for (const e of evs) {
            const p = e.payload || {};
            switch (e.kind) {
                case 'session-start': start = p; break;
                case 'director-message': messages.push({ role: 'user', content: String(p.text ?? '') }); break;
                case 'document-dropped':
                    messages.push({ role: 'user', content: `[dropped document "${p.fileName}" · ${p.chars} characters · sent as ${p.sentAs}]` });
                    break;
                case 'ad-reply':
                    messages.push({ role: 'assistant', content: String(p.text ?? ''), rec_id: e.id });
                    if (p.usage) usage.push({ reply: e.id, ...p.usage, sentChars: p.sentChars });
                    break;
                case 'tool-step':
                    messages.push({
                        role: 'assistant', content: '',
                        tool_calls: [{ id: e.id, type: 'function', function: { name: p.tool, arguments: JSON.stringify(p.args ?? {}) } }],
                    });
                    messages.push({
                        role: 'tool', tool_call_id: e.id,
                        content: JSON.stringify({ status: p.status, ok: p.ok, message: p.message, question: p.question, made: p.made, data: p.data }),
                    });
                    break;
                case 'approval': approvals.push({ at: e.client_at, ...p }); break;
                case 'verdict': verdicts.push({ at: e.client_at, ...p }); break;
                case 'director-edit': edits.push({ at: e.client_at, ...p }); break;
            }
        }
        sessions.push({
            messages,
            meta: {
                session_id: sid,
                project_id: evs[0].project_id,
                started: evs[0].client_at,
                sources,
                persona: start?.persona ?? null,
                app_version: start?.appVersion ?? null,
                models: [...new Set(usage.map((u) => u.model).filter(Boolean))],
                tokens_in: usage.reduce((a, u) => a + (u.inputTokens || 0), 0),
                tokens_out: usage.reduce((a, u) => a + (u.outputTokens || 0), 0),
                cost: usage.reduce((a, u) => a + (u.cost || 0), 0),
                cut_off_replies: usage.filter((u) => /^(length|max_tokens|MAX_TOKENS)$/.test(String(u.finish || ''))).length,
                verdicts, approvals, edits,
                gaps: missing,
            },
        });
    }
    const count = (k) => events.filter((e) => e.kind === k).length;
    return {
        sessions,
        report: {
            events: events.length,
            sessionsTotal: bySession.size,
            sessionsExported: sessions.length,
            byKind: Object.fromEntries(['session-start', 'director-message', 'document-dropped', 'ad-reply', 'tool-step', 'approval', 'verdict', 'director-edit'].map((k) => [k, count(k)])),
            gaps,
            tests,
        },
    };
}

async function fetchAll() {
    const out = [];
    const page = 1000;
    for (let from = 0; ; from += page) {
        const res = await fetch(`${URL_}/rest/v1/ad_session_events?select=*&order=created_at.asc`, {
            headers: { apikey: ANON, Authorization: `Bearer ${TOKEN}`, Range: `${from}-${from + page - 1}`, 'Range-Unit': 'items' },
        });
        if (!res.ok) die(`The cloud refused the export: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
        const rows = await res.json();
        out.push(...rows);
        if (rows.length < page) break;
    }
    return out;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
    if (!URL_ || !ANON) die('Supabase URL / anon key not found (.env.local).');
    if (!TOKEN) die('Set AD_EXPORT_TOKEN to your signed-in session token (see the header of this file).');
    const events = await fetchAll();
    const { sessions, report } = buildExport(events, { includeTests });
    const dir = join(homedir(), 'StoryTown', 'research-data', new Date().toISOString().slice(0, 10));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'events.jsonl'), events.map((e) => JSON.stringify(e)).join('\n') + (events.length ? '\n' : ''));
    writeFileSync(join(dir, 'sessions.jsonl'), sessions.map((s) => JSON.stringify(s)).join('\n') + (sessions.length ? '\n' : ''));
    const lines = [
        `AD record export · ${new Date().toISOString()}`,
        `events: ${report.events} · sessions: ${report.sessionsTotal} · exported for training: ${report.sessionsExported}`,
        `by kind: ${Object.entries(report.byKind).map(([k, v]) => `${k} ${v}`).join(' · ')}`,
        report.gaps.length ? `⚠ ${report.gaps.length} session(s) have MISSING events: ${report.gaps.map((g) => `${g.session} (seq ${g.missing.join(',')})`).join('; ')}` : 'no missing events',
        report.tests.length ? `${report.tests.length} test session(s) ${includeTests ? 'INCLUDED' : 'left out'}: ${report.tests.map((t) => `${t.session} [${t.sources.join(',')}]`).join('; ')}` : 'no test sessions',
    ];
    writeFileSync(join(dir, 'report.txt'), lines.join('\n') + '\n');
    console.log(lines.join('\n'));
    console.log(`→ ${dir}`);
    if (report.gaps.length) process.exitCode = 2;
}
