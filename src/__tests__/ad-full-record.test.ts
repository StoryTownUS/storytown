/* AD-O1c — the full record of AD model calls: scrubbed, de-duplicated, server-gated, never in the reply's way. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    buildModelCallRecord, scrubForRecord, scrubDeep, sha256Hex, toolListOf, toolCallsOf, recordBytes,
    RECORDED_ACCOUNTS, isRecordedAccount, FULL_RECORD_PARTS, type ModelCallInput,
} from '@/lib/assistant-director/ad-full-record';
import { buildADSystemPromptParts } from '@/lib/assistant-director/ad-persona';
import { PROMPT_PARTS } from '@/lib/assistant-director/ad-metrics';

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

const FAKE_ANTHROPIC = 'sk-ant-api03-' + 'Q'.repeat(48);
const FAKE_OPENAI = 'sk-proj-' + 'Z9'.repeat(24);
const FAKE_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEyMyJ9.c2lnbmF0dXJlLXNpZ25hdHVyZQ';
const FAKE_CARD = '4242 4242 4242 4242'; // a valid Luhn test card

const rules = '\nYou can act.\nAvailable tools:\n- listScenes() [read] — lists the scenes\n- writeScene(title, text) [write] — writes a scene\n\nMore tools (ask to load an area):\n- coverage — Coverage: coverageReport, coverageNotes\n';

function input(over: Partial<ModelCallInput> = {}): ModelCallInput {
    const p = buildADSystemPromptParts({ page: 'write', adDirective: rules.slice(1) });
    return {
        system: p.texts,
        memory: '',
        messages: [{ role: 'user', content: 'Hello' }, { role: 'assistant', content: 'Hi.' }, { role: 'user', content: 'Write scene 2' }],
        sentMessages: [{ role: 'user', content: 'Hello' }, { role: 'assistant', content: 'Hi.' }, { role: 'user', content: 'Write scene 2\n\n[Page: Write · scene 2 open]' }],
        reply: 'On it.\n```ad-action\n{"tool":"writeScene","args":{"title":"Two","text":"INT. ROOM"}}\n```',
        usage: { provider: 'anthropic', model: 'm', inputTokens: 1200, outputTokens: 80, cachedInputTokens: 900, cost: 0.0042, finish: 'stop' },
        sessionId: '22222222-2222-4222-8222-222222222222',
        jobId: '33333333-3333-4333-8333-333333333333',
        stepIndex: 0,
        projectId: 'p1',
        page: 'write',
        ...over,
    };
}

describe('the parts are the same parts as the AD numbers (O1a)', () => {
    it('8 parts, same names and order (the chat history is stored message by message instead)', () => {
        // AD-M1: 'summary' rides inside the first message too (the app's summary of the older chat).
        expect([...FULL_RECORD_PARTS]).toEqual(PROMPT_PARTS.filter((p) => p !== 'history' && p !== 'summary'));
    });
    it('the part texts join back into exactly the prompt that is sent (no behaviour change)', () => {
        const p = buildADSystemPromptParts({ page: 'write', adDirective: 'RULES', langDirective: '\nSpeak Spanish.' });
        const joined = (['voice', 'character', 'operations', 'storyCraft', 'language', 'rulesAndTools'] as const).map((k) => p.texts[k]).join('');
        expect(joined).toBe(p.text);
        for (const k of Object.keys(p.parts) as (keyof typeof p.parts)[]) expect(p.texts[k].length).toBe(p.parts[k]);
    });
});

describe('the scrubber (never store keys)', () => {
    it('removes provider keys, sign-in tokens, labelled secrets and card-like numbers', () => {
        const s = scrubForRecord(`a ${FAKE_ANTHROPIC} b ${FAKE_OPENAI} c ${FAKE_JWT} d password = hunter2222 e card ${FAKE_CARD} f`);
        for (const secret of [FAKE_ANTHROPIC, FAKE_OPENAI, FAKE_JWT, 'hunter2222', FAKE_CARD]) expect(s).not.toContain(secret);
        expect(s).toContain('password = [REDACTED]');
        expect(s).toContain('[REDACTED CARD]');
    });
    it('leaves ordinary film words and numbers alone (a year, a scene count, a timecode)', () => {
        const t = 'Scene 12, 1999, 01:02:03:04, 120 pages, ID 1234567890123 is not a card';
        // 1234567890123 fails Luhn → kept
        expect(scrubForRecord(t)).toBe(t);
    });
    it('deep scrub blanks key-named fields and scrubs every string, without changing the input', () => {
        const o = { apiKey: 'abcdef123456', nested: { note: `x ${FAKE_ANTHROPIC}` }, list: [FAKE_JWT] };
        const out = scrubDeep(o);
        expect(JSON.stringify(out)).not.toMatch(/abcdef123456|sk-ant-|eyJhbGci/);
        expect(o.nested.note).toContain(FAKE_ANTHROPIC);
    });
    it('a fake key in the prompt, the messages and the reply is gone from EVERYTHING stored', () => {
        const r = buildModelCallRecord(input({
            system: { ...input().system, language: `\nKey for you: ${FAKE_ANTHROPIC}` },
            messages: [{ role: 'user', content: `use ${FAKE_OPENAI}` }],
            sentMessages: [{ role: 'user', content: `use ${FAKE_OPENAI}` }],
            reply: `ok ${FAKE_JWT}\n\`\`\`ad-action\n{"tool":"saveKey","args":{"key":"${FAKE_ANTHROPIC}","apiKey":"zzzzzz999999"}}\n\`\`\``,
        }));
        const stored = JSON.stringify(r);
        for (const secret of [FAKE_ANTHROPIC, FAKE_OPENAI, FAKE_JWT, 'zzzzzz999999']) expect(stored).not.toContain(secret);
        // and every hash is the hash of the SCRUBBED text (the database checks the same)
        for (const p of r.parts) expect(p.hash).toBe(sha256Hex(p.text));
    });
});

describe('the de-dup (each distinct text once, by sha256)', () => {
    it('a repeated part is stored once, call after call', () => {
        const store = new Map<string, string>();
        const a = buildModelCallRecord(input());
        a.parts.forEach((p) => store.set(p.hash, p.text));
        const before = store.size;
        const b = buildModelCallRecord(input({
            messages: [...input().messages, { role: 'assistant', content: 'Done.' }, { role: 'user', content: 'Now scene 3' }],
            sentMessages: [...input().messages, { role: 'assistant', content: 'Done.' }, { role: 'user', content: 'Now scene 3\n\n[Page: Write · scene 2 open]' }],
            stepIndex: 1,
        }));
        const fresh = b.parts.filter((p) => !store.has(p.hash));
        b.parts.forEach((p) => store.set(p.hash, p.text));
        // only the 2 new texts are new ("Done.", "Now scene 3"); voice, rules, the page context, the tool list,
        // "Hello", "Hi." and "Write scene 2" (stored WITHOUT its page context last call) are all reused.
        expect(fresh.map((p) => p.text).sort()).toEqual(['Done.', 'Now scene 3']);
        expect(store.size).toBe(before + 2);
        expect(b.call.sent.parts.voice!.h).toBe(a.call.sent.parts.voice!.h);
        expect(b.call.sent.parts.rulesAndTools!.h).toBe(a.call.sent.parts.rulesAndTools!.h);
    });
    it('the same text twice inside one call is one part row', () => {
        const r = buildModelCallRecord(input({
            messages: [{ role: 'user', content: 'Same' }, { role: 'assistant', content: 'Same' }, { role: 'user', content: 'go' }],
            sentMessages: [{ role: 'user', content: 'Same' }, { role: 'assistant', content: 'Same' }, { role: 'user', content: 'go' }],
        }));
        expect(r.parts.filter((p) => p.text === 'Same')).toHaveLength(1);
        expect(r.call.sent.messages[0].ref.h).toBe(r.call.sent.messages[1].ref.h);
        expect(new Set(r.call.part_hashes).size).toBe(r.call.part_hashes.length);
    });
    it('the page context is its own part (the history message keeps one hash)', () => {
        const r = buildModelCallRecord(input());
        expect(r.call.sent.pageContextOn).toBe('latest-message');
        const pc = r.parts.find((p) => p.hash === r.call.sent.parts.pageContext!.h)!;
        expect(pc.text).toBe('\n\n[Page: Write · scene 2 open]');
        expect(r.parts.find((p) => p.hash === r.call.sent.messages[2].ref.h)!.text).toBe('Write scene 2');
    });
});

describe('what was sent / what came back', () => {
    it('links to ad_metrics by job id + step index, and keeps the usage', () => {
        const { call } = buildModelCallRecord(input({ stepIndex: 4 }));
        expect(call).toMatchObject({ job_id: '33333333-3333-4333-8333-333333333333', step_index: 4, session_id: '22222222-2222-4222-8222-222222222222', cost: 0.0042 });
        expect(call.came_back.usage).toMatchObject({ inputTokens: 1200, cachedInputTokens: 900, outputTokens: 80 });
    });
    it('reads the tool list from the rules text that went out', () => {
        expect(toolListOf(rules)).toEqual({ shown: ['listScenes', 'writeScene'], more: ['coverageReport', 'coverageNotes'] });
        const { call } = buildModelCallRecord(input());
        expect(call.sent.tools).toMatchObject({ shown: 2, more: 2 });
    });
    it('reads the tool calls in the reply; a garbled block is kept as written, not dropped', () => {
        expect(toolCallsOf('```ad-action\n{"tool":"listScenes","args":{}}\n```\n```ad-action\n{nope\n```')).toEqual([
            { tool: 'listScenes', args: {} },
            { tool: null, args: null, garbled: '{nope' },
        ]);
    });
    it('the real catalog parses (the frozen describe-tools fixture)', () => {
        const fixture = read('src/__tests__/fixtures/ad-describe-tools.main-2026-11-04.txt');
        const list = toolListOf(`\nAvailable tools:\n${fixture}`);
        expect(list.shown.length).toBeGreaterThan(20);
    });
    it('storage per call after de-dup is small once the fixed parts are stored', () => {
        const a = buildModelCallRecord(input());
        const seen = new Set(a.parts.map((p) => p.hash));
        const b = buildModelCallRecord(input({ stepIndex: 1 }));
        const size = recordBytes(b, seen);
        expect(size.newParts).toBe(0);
        expect(size.callRow).toBeLessThan(4000);
    });
});

describe('who is recorded', () => {
    it('the owner list is the one in migration 018 (one list, two places, pinned here)', () => {
        const sql = read('supabase/migrations/018_ad_full_record.sql');
        for (const e of RECORDED_ACCOUNTS) expect(sql).toContain(`'${e}'`);
        expect(isRecordedAccount(` ${RECORDED_ACCOUNTS[0].toUpperCase()} `)).toBe(true);
        expect(isRecordedAccount('someone@example.com')).toBe(false);
        expect(isRecordedAccount(null)).toBe(false);
    });
});

/* ─── The server hook: consent off → nothing; on → full record; any failure → console.error, never thrown ─── */

const rpc = vi.fn();
let user: { id: string; email: string } | null = null;
let consent: boolean | null = null;
vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: { getUser: async () => (user ? { data: { user }, error: null } : { data: { user: null }, error: { message: 'bad token' } }) },
        from: (table: string) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: table === 'guest_passes' || consent === null ? null : { research_consent: consent }, error: null }) }) }) }),
        rpc,
    }),
}));
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';

describe('recordModelCallFull (the chat route\'s post-reply hook)', () => {
    beforeEach(() => { rpc.mockReset(); rpc.mockResolvedValue({ data: true, error: null }); user = null; consent = null; });

    it('research switch OFF → no text is sent anywhere (numbers only)', async () => {
        user = { id: 'u2', email: 'someone@example.com' };
        consent = false;
        const { recordModelCallFull } = await import('@/lib/assistant-director/ad-full-record-server');
        expect(await recordModelCallFull('tok', input())).toEqual({ stored: false, why: 'research switch is off' });
        expect(rpc).not.toHaveBeenCalled();
    });

    it('no research row at all → off', async () => {
        user = { id: 'u2', email: 'someone@example.com' };
        const { recordModelCallFull } = await import('@/lib/assistant-director/ad-full-record-server');
        expect((await recordModelCallFull('tok', input())).stored).toBe(false);
        expect(rpc).not.toHaveBeenCalled();
    });

    it('research switch ON → the full record goes through the one write RPC, scrubbed', async () => {
        user = { id: 'u2', email: 'someone@example.com' };
        consent = true;
        const { recordModelCallFull } = await import('@/lib/assistant-director/ad-full-record-server');
        const r = await recordModelCallFull('tok', input({ messages: [{ role: 'user', content: `k ${FAKE_ANTHROPIC}` }], sentMessages: [{ role: 'user', content: `k ${FAKE_ANTHROPIC}` }] }));
        expect(r).toEqual({ stored: true, why: 'research' });
        expect(rpc).toHaveBeenCalledTimes(1);
        const [fn, args] = rpc.mock.calls[0];
        expect(fn).toBe('record_ad_model_call');
        expect(args.p_call).toMatchObject({ job_id: '33333333-3333-4333-8333-333333333333', step_index: 0 });
        expect(args.p_parts.length).toBeGreaterThan(3);
        expect(JSON.stringify(args)).not.toContain(FAKE_ANTHROPIC);
        expect(JSON.stringify(args)).not.toContain('"user_id"'); // the database takes the id from the token
    });

    it('the owner is always recorded, switch or not', async () => {
        user = { id: 'u-ale', email: RECORDED_ACCOUNTS[0] };
        consent = false;
        const { recordModelCallFull } = await import('@/lib/assistant-director/ad-full-record-server');
        expect(await recordModelCallFull('tok', input())).toEqual({ stored: true, why: 'owner' });
    });

    it('a cloud failure is console.error with the real reason, never thrown', async () => {
        user = { id: 'u-ale', email: RECORDED_ACCOUNTS[0] };
        rpc.mockResolvedValue({ data: null, error: { message: 'Could not find the function public.record_ad_model_call in the schema cache' } });
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { recordModelCallFull } = await import('@/lib/assistant-director/ad-full-record-server');
        const r = await recordModelCallFull('tok', input());
        expect(r.stored).toBe(false);
        expect(r.why).toMatch(/018_ad_full_record\.sql/);
        expect(err.mock.calls[0][0]).toMatch(/model call not saved: .*018_ad_full_record\.sql/);
        err.mockRestore();
    });

    it('a signed-out call stores nothing', async () => {
        const { recordModelCallFull } = await import('@/lib/assistant-director/ad-full-record-server');
        expect((await recordModelCallFull('tok', input())).stored).toBe(false);
        expect(rpc).not.toHaveBeenCalled();
    });
});

describe('the chat route: after the reply, never in its way', () => {
    const src = read('src/app/api/chat/open-thought/route.ts');
    it('runs inside next/server after(), so the reply is never blocked or changed', () => {
        expect(src).toMatch(/after\(async \(\) => \{ await recordModelCallFull\(token, input\); \}\)/);
        // the reply text is the same variable the response sends; the hook only reads it
        expect(src).toMatch(/reply: text,/);
    });
    it('the browser never decides who is recorded (no consent flag read from the body)', () => {
        expect(src).not.toMatch(/research_?consent|researchConsent|recording/i);
    });
});

describe('migration 018 (safe to run twice; off deletes the AD record too)', () => {
    const sql = read('supabase/migrations/018_ad_full_record.sql');
    it('is idempotent', () => {
        expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.ad_prompt_parts/);
        expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.ad_model_calls/);
        expect(sql).not.toMatch(/CREATE TABLE public\./);
        for (const m of sql.matchAll(/CREATE POLICY "([^"]+)"/g)) expect(sql).toContain(`DROP POLICY IF EXISTS "${m[1]}"`);
        for (const m of sql.matchAll(/CREATE (?:UNIQUE )?INDEX (\w+)/g)) expect(m[1]).toBe('IF');
        expect(sql).not.toMatch(/ADD COLUMN(?! IF NOT EXISTS)/);
    });
    it('adds NO consent column and NO new switch (reuses user_tiers.research_consent)', () => {
        expect(sql).not.toMatch(/ALTER TABLE[^;]*user_tiers/i);
        expect(sql).toMatch(/t\.research_consent/);
    });
    it('the part table: hash pk, text, first_seen; the hash must be the text\'s sha256', () => {
        expect(sql).toMatch(/hash\s+text PRIMARY KEY/);
        expect(sql).toMatch(/first_seen\s+timestamptz/);
        expect(sql).toMatch(/hash = encode\(sha256\(convert_to\(text, 'UTF8'\)\), 'hex'\)/);
        expect(sql).toMatch(/ON CONFLICT \(hash\) DO NOTHING/);
    });
    it('turning research off deletes the user\'s recorded AD conversation (RPC and trigger)', () => {
        const rpcBody = sql.slice(sql.indexOf('FUNCTION public.set_research_consent'));
        expect(rpcBody).toMatch(/delete_ad_full_record\(uid\)/);
        const trig = sql.slice(sql.indexOf('FUNCTION public.withdraw_research_signals'), sql.indexOf('FUNCTION public.set_research_consent'));
        expect(trig).toMatch(/delete_ad_full_record\(NEW\.id\)/);
        const del = sql.slice(sql.indexOf('FUNCTION public.delete_ad_full_record'), sql.indexOf('FUNCTION public.withdraw_research_signals'));
        expect(del).toMatch(/DELETE FROM public\.ad_session_events WHERE user_id = p_uid/);
        expect(del).toMatch(/DELETE FROM public\.ad_model_calls WHERE user_id = p_uid/);
        expect(del).toMatch(/DELETE FROM public\.ad_prompt_parts/);
        expect(del).toMatch(/NOT EXISTS/); // a text another call still uses stays
    });
    it('the write path re-checks who is recorded and takes the user from the token', () => {
        const w = sql.slice(sql.indexOf('FUNCTION public.record_ad_model_call'), sql.indexOf('-- 5.'));
        expect(w).toMatch(/uid uuid := auth\.uid\(\)/);
        expect(w).toMatch(/IF NOT public\.ad_full_record_on\(uid\) THEN\s+RETURN false/);
        expect(sql).toMatch(/WITH CHECK \(auth\.uid\(\) = user_id AND public\.ad_full_record_on\(auth\.uid\(\)\)\)/);
    });
    it('nobody reads the tables but the owner page (no read policies, grants revoked)', () => {
        expect(sql).toMatch(/REVOKE ALL ON public\.ad_prompt_parts FROM anon, authenticated/);
        expect(sql).toMatch(/REVOKE ALL ON public\.ad_model_calls FROM anon, authenticated/);
        expect(sql).not.toMatch(/ON public\.ad_(model_calls|prompt_parts) FOR SELECT/);
    });
    it('is not applied by anything in the app (write-only file)', () => {
        expect(sql).toMatch(/WRITE ONLY — Axon applies/);
    });
});
