/* Authorship witness (spec §6b, Phase 2 step 4).
   POST { seals: [{ seal: {statement, sig}, key: {kind, alg, jwk} }] } (Bearer = the user's own Supabase session)
   → { results: [{ chain, seal, witness } | { chain, seal, waiting: 'not_logged' } | { chain, seal, problem }] }.

   Our server co-signs a seal with ITS clock: ES256 over JCS({statement, received}). Before signing it checks
   1. the creator's device signature on the statement (with the key whose id the statement names), and
   2. that the sealed decision is already in the server fingerprint log FOR THIS ACCOUNT with the same fingerprint
      (RLS shows only the caller's rows) — so we only ever vouch for a head we logged ourselves.
   Not logged yet → `waiting` (the app sends its fingerprints and asks again). ONE witness per seal, forever: the
   first one given is stored (authorship_witnesses, migration 026, RLS = the caller's own rows) and every later ask —
   another tab, another browser, at the same moment — gets that same witness back. No content arrives. The signing key is OUR server's own key (env AUTHORSHIP_WITNESS_KEY, a private P-256 JWK) — not an AI
   provider key, never sent anywhere, never logged. Missing → 503, the app keeps waiting. */

import { NextRequest, NextResponse } from 'next/server';
import { isPersonalMode } from '@/lib/personal-mode';
import { forwardToAccount } from '@/lib/personal-account/forward';
import { createClient } from '@supabase/supabase-js';
import { checkSignIn, cloudUnreachableResponse } from '@/lib/sign-in-check';
import { keyId, verifyES256, isPublicJwk } from '@/lib/authorship/keys';
import { statementBytes, witnessBytes } from '@/lib/authorship/seal';
import { checkStatementShape } from '@/lib/authorship/shape';
import { b64uEncode } from '@/lib/authorship/encoding';
import { CURRENT_WITNESS_KEY, STORYTOWN_WITNESS_KEYS, witnessProblem } from '@/lib/authorship/witness';
import { canonicalize } from '@/lib/authorship/canonical';
import type { PublicKeyRecord, SealStatement, Witness } from '@/lib/authorship/types';

const MAX_SEALS = 20;

interface Ask { seal: { statement: SealStatement; sig: string }; key: PublicKeyRecord }
type Result = { chain: string; seal: number } & ({ witness: Witness } | { waiting: 'not_logged' } | { problem: string });

let signKey: Promise<CryptoKey> | null = null;
let signKeyFor = '';

/** The server's private witness key, checked against the PUBLISHED public key (a wrong env value fails loudly). */
function witnessSigner(): Promise<CryptoKey> | null {
    const raw = process.env.AUTHORSHIP_WITNESS_KEY;
    if (!raw) return null;
    if (signKey && signKeyFor === raw) return signKey;
    signKeyFor = raw;
    signKey = (async () => {
        const j = JSON.parse(raw) as JsonWebKey;
        const pub = STORYTOWN_WITNESS_KEYS[CURRENT_WITNESS_KEY].jwk;
        if (j.kty !== 'EC' || j.crv !== 'P-256' || j.x !== pub.x || j.y !== pub.y || typeof j.d !== 'string') {
            throw new Error('AUTHORSHIP_WITNESS_KEY does not match the published witness key');
        }
        return crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: j.x, y: j.y, d: j.d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    })();
    signKey.catch(() => { signKey = null; });
    return signKey;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped client, same as createClient(url, anon) below
type Db = ReturnType<typeof createClient<any>>;
const missingTable = (code?: string) => code === 'PGRST205' || code === '42P01';

/** THE witness for this account's seal: the first one ever given, forever (migration 026). Asked again → the same
 *  one. Not stored yet → the one a device already pushed to the cloud seal copy (old data), else a fresh signature;
 *  then insert-if-absent and READ BACK, so two asks at once both get the row that won. */
async function firstWitness(db: Db, st: SealStatement, sig: string, signer: CryptoKey):
    Promise<{ witness: Witness } | { problem: string } | { status: number; error: string }> {
    const read = () => db.from('authorship_witnesses').select('witness').eq('chain', st.chain).eq('seal', st.seal).maybeSingle();
    let got = await read();
    if (got.error) {
        return missingTable(got.error.code)
            ? { status: 503, error: 'The witness store is not set up on this server yet (migration 026)' }
            : { status: 500, error: got.error.message };
    }
    if (!got.data) {
        let w: Witness | null = null;
        const cloud = await db.from('authorship_chains').select('seals').eq('chain', st.chain).maybeSingle();
        if (cloud.error && !missingTable(cloud.error.code)) return { status: 500, error: cloud.error.message };
        for (const line of ((cloud.data?.seals as string | undefined) ?? '').split('\n')) {
            if (!line) continue;
            try {
                const c = JSON.parse(line) as { statement: SealStatement; sig: string; witness: Witness | null };
                if (c.witness && canonicalize(c.statement) === canonicalize(st) && c.sig === sig && !witnessProblem(st, c.witness)) w = c.witness;
            } catch { /* a line we can't read is not a witness */ }
        }
        if (!w) {
            const received = new Date().toISOString();
            const s = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signer, witnessBytes(st, received).slice()));
            w = { key: CURRENT_WITNESS_KEY, received, sig: b64uEncode(s) };
        }
        const ins = await db.from('authorship_witnesses').insert({ chain: st.chain, seal: st.seal, witness: w });
        if (ins.error && ins.error.code !== '23505') return { status: 500, error: ins.error.message }; // 23505 = another ask won
        got = await read();
        if (got.error || !got.data) return { status: 500, error: got.error?.message ?? 'the witness was stored but could not be read back' };
    }
    const stored = got.data.witness as Witness;
    const problem = witnessProblem(st, stored);
    return problem ? { problem: `this account already holds another witness for seal ${st.seal} (${problem})` } : { witness: stored };
}

function askProblem(a: Ask): string | null {
    if (!a || typeof a !== 'object' || !a.seal || typeof a.seal !== 'object') return 'malformed';
    const shape = checkStatementShape(a.seal.statement);
    if (shape) return `bad ${shape}`;
    const k = a.key;
    if (!k || k.alg !== 'ES256' || (k.kind !== 'device' && k.kind !== 'passkey') || !isPublicJwk(k.jwk)) return 'bad key';
    if (keyId(k.jwk) !== a.seal.statement.key) return 'the key is not the one the seal names';
    if (typeof a.seal.sig !== 'string' || !verifyES256(k.jwk, statementBytes(a.seal.statement), a.seal.sig)) {
        return "the creator's signature doesn't verify";
    }
    return null;
}

export async function POST(request: NextRequest) {
    // Personal copy: this computer's server has no cloud — hand it to our live server with the account token
    // (lib/personal-account). Every check below runs THERE, for that account.
    if (isPersonalMode()) return forwardToAccount(request, '/api/authorship/witness');
    let raw: { seals?: unknown };
    try { raw = await request.json(); } catch { return NextResponse.json({ error: 'Body must be JSON' }, { status: 400 }); }
    const asks = Array.isArray(raw?.seals) ? raw.seals as Ask[] : null;
    if (!asks) return NextResponse.json({ error: 'seals[] required' }, { status: 400 });
    if (asks.length > MAX_SEALS) return NextResponse.json({ error: `At most ${MAX_SEALS} seals per call` }, { status: 413 });
    if (!asks.length) return NextResponse.json({ results: [] });

    const header = request.headers.get('authorization');
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const signerP = witnessSigner();
    if (!url || !anon || !signerP) return NextResponse.json({ error: 'The witness is not set up on this server yet' }, { status: 503 });
    let signer: CryptoKey;
    try { signer = await signerP; } catch (err) {
        console.error('[authorship/witness]', (err as Error).message); // names the problem, never the key
        return NextResponse.json({ error: 'The witness key on this server is wrong' }, { status: 500 });
    }

    const db = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
    // rec-never-silent: could not reach sign-in → 503 offline (the sender keeps its outbox), never "Unauthorized".
    const who = await checkSignIn(token, db);
    if ('unreachable' in who) return cloudUnreachableResponse(who.detail);
    if ('no' in who) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const user = who.user;

    const results: Result[] = [];
    for (const a of asks) {
        const st = a?.seal?.statement;
        const id = { chain: typeof st?.chain === 'string' ? st.chain : '?', seal: Number.isInteger(st?.seal) ? st.seal : -1 };
        const problem = askProblem(a);
        if (problem) { results.push({ ...id, problem }); continue; }
        const got = await db.from('authorship_fingerprints').select('hash').eq('chain', st.chain).eq('seq', st.seq).maybeSingle();
        if (got.error) return NextResponse.json({ error: got.error.message, code: got.error.code }, { status: got.error.code === 'PGRST205' ? 503 : 500 });
        if (!got.data) { results.push({ ...id, waiting: 'not_logged' }); continue; }
        if (got.data.hash !== st.head) { results.push({ ...id, problem: 'the server log holds a different fingerprint for the sealed decision' }); continue; }
        const w = await firstWitness(db, st, a.seal.sig, signer);
        if ('status' in w) return NextResponse.json({ error: w.error }, { status: w.status });
        results.push({ ...id, ...w });
    }
    return NextResponse.json({ results });
}
