/* Authorship fingerprint log (spec: docs/design/authorship-ledger-v1.md, Phase 1 step 5).
   POST { items: [{ projectId, chain, seq, hash, step?, by_actor?, step_refs?, device_at?, provider?, model? }], accessToken? } → { ok, receipts: [{ chain, seq, hash, receivedAt }],
   conflicts: [{ chain, seq, hash, logged }] }.
   Only fingerprints + the words-free STEP arrive here (migration 024; built by `stepRowOf`) — never content. Each step
   field is re-checked with the same rules (`cleanStepRow`): a field that doesn't pass EXACTLY is stored null, the
   fingerprint is always kept. If the database refuses the step detail anyway, the fingerprints are logged without it
   and the reply says so (`stepError`) — loud, never lost. The SERVER sets the time (database trigger), so a logged decision is
   proof it existed by then. A (chain, seq) already logged with a DIFFERENT fingerprint is a conflict, returned loudly,
   never overwritten. Auth: the user's own Supabase session; RLS keeps rows author-only. Never the service-role key. */

import { NextRequest, NextResponse } from 'next/server';
import { isPersonalMode } from '@/lib/personal-mode';
import { forwardToAccount } from '@/lib/personal-account/forward';
import { createClient } from '@supabase/supabase-js';
import { checkSignIn, cloudUnreachableResponse } from '@/lib/sign-in-check';
import { cleanStepRow } from '@/lib/authorship/app/step-row';
import type { StepRow } from '@/lib/authorship/app/step-row';

const MAX_ITEMS = 500;
const HASH = /^sha256:[0-9a-f]{64}$/;
const CHAIN = /^[A-Za-z0-9_-]{16,64}$/;

interface Item extends Partial<Record<keyof StepRow, unknown>> { projectId: string; chain: string; seq: number; hash: string }

/** Same rules as the device: a field passes only if cleaning leaves it unchanged; anything else → null. */
function stepOf(i: Item): StepRow {
    const c = cleanStepRow(i);
    const same = (k: keyof StepRow) => JSON.stringify(c[k]) === JSON.stringify(i[k] ?? null);
    return Object.fromEntries((Object.keys(c) as (keyof StepRow)[]).map(k => [k, same(k) ? c[k] : null])) as unknown as StepRow;
}

function valid(x: unknown): x is Item {
    const i = x as Item;
    return !!i && typeof i.projectId === 'string' && i.projectId.length > 0 && i.projectId.length <= 128
        && typeof i.chain === 'string' && CHAIN.test(i.chain)
        && Number.isInteger(i.seq) && i.seq >= 0
        && typeof i.hash === 'string' && HASH.test(i.hash);
}

export async function POST(request: NextRequest) {
    // Personal copy: this computer's server has no cloud — hand it to our live server with the account token
    // (lib/personal-account). Every check below runs THERE, for that account.
    if (isPersonalMode()) return forwardToAccount(request, '/api/authorship/log');
    let raw: { items?: unknown; accessToken?: unknown };
    try { raw = await request.json(); } catch { return NextResponse.json({ error: 'Body must be JSON' }, { status: 400 }); }
    const items = Array.isArray(raw?.items) ? raw.items : null;
    if (!items) return NextResponse.json({ error: 'items[] required' }, { status: 400 });
    if (items.length === 0) return NextResponse.json({ ok: true, receipts: [], conflicts: [] });
    if (items.length > MAX_ITEMS) return NextResponse.json({ error: `At most ${MAX_ITEMS} items per call` }, { status: 413 });
    const bad = items.findIndex(i => !valid(i));
    if (bad >= 0) return NextResponse.json({ error: `Item ${bad} is not a valid fingerprint` }, { status: 400 });

    const header = request.headers.get('authorization');
    const token = header?.startsWith('Bearer ') ? header.slice(7) : (typeof raw.accessToken === 'string' ? raw.accessToken : null);
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) return NextResponse.json({ error: 'The cloud is not set up on this server' }, { status: 503 });

    const db = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
    // rec-never-silent: could not reach sign-in → 503 offline (the sender keeps its outbox), never "Unauthorized".
    const who = await checkSignIn(token, db);
    if ('unreachable' in who) return cloudUnreachableResponse(who.detail);
    if ('no' in who) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const user = who.user;

    const list = items as Item[];
    const plain = list.map(i => ({ chain: i.chain, seq: i.seq, hash: i.hash, project_id: i.projectId }));
    let ins = await db.from('authorship_fingerprints').upsert(list.map((i, k) => ({ ...plain[k], ...stepOf(i) })), { onConflict: 'chain,seq', ignoreDuplicates: true });
    let stepError: string | undefined;
    // Step columns missing (024 not run) or a CHECK refused the detail: the fingerprints must still be logged.
    if (ins.error && (ins.error.code === 'PGRST204' || ins.error.code === '42703' || ins.error.code === '23514')) {
        stepError = `Step detail refused (${ins.error.code}: ${ins.error.message})`;
        ins = await db.from('authorship_fingerprints').upsert(plain, { onConflict: 'chain,seq', ignoreDuplicates: true });
    }
    if (ins.error) {
        const missing = ins.error.code === 'PGRST205' || ins.error.code === '42P01';
        return NextResponse.json({ error: missing ? 'The authorship log table is not set up yet' : ins.error.message, code: ins.error.code },
            { status: missing ? 503 : 500 });
    }

    // Read back what is logged (ours, by RLS) to hand out server-time receipts and catch any swapped fingerprint.
    const chains = [...new Set(list.map(i => i.chain))];
    const seqs = list.map(i => i.seq);
    const got = await db.from('authorship_fingerprints').select('chain,seq,hash,received_at')
        .in('chain', chains).gte('seq', Math.min(...seqs)).lte('seq', Math.max(...seqs));
    if (got.error) return NextResponse.json({ error: got.error.message }, { status: 500 });
    const logged = new Map((got.data ?? []).map(r => [`${r.chain}:${r.seq}`, r as { hash: string; received_at: string }]));

    const receipts: { chain: string; seq: number; hash: string; receivedAt: string }[] = [];
    const conflicts: { chain: string; seq: number; hash: string; logged: string | null }[] = [];
    for (const i of list) {
        const r = logged.get(`${i.chain}:${i.seq}`);
        if (r && r.hash === i.hash) receipts.push({ chain: i.chain, seq: i.seq, hash: i.hash, receivedAt: r.received_at });
        // Not visible = another account already holds that (chain, seq): also a conflict, never a silent pass.
        else conflicts.push({ chain: i.chain, seq: i.seq, hash: i.hash, logged: r?.hash ?? null });
    }
    return NextResponse.json({ ok: conflicts.length === 0, receipts, conflicts, ...(stepError ? { stepError } : {}) });
}
