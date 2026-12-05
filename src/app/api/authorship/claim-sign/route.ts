/* Content Credentials claim signer (Authorship Phase 4 step 4; C2PA "direct COSE handling").
   POST, body = the CLAIM bytes the browser's c2pa-web built (CBOR: hashes of the file + assertions — never the
   picture or sound itself), header `x-c2pa-reserve-size` = the space the file reserved for the signature,
   Bearer = the user's own Supabase session → 200 application/cose: a complete COSE_Sign1 signed with storyi's claim
   signing key and certificate chain.

   Conformance (C2PA Generator Product Security Requirements v0.2, Distributed class, Level 1):
   - O.2 the key lives only in this server's environment (AUTHORSHIP_C2PA_KEY, PKCS#8 PEM, a Vercel Sensitive
     variable = encrypted at rest), is imported non-extractable, checked against the first certificate of
     AUTHORSHIP_C2PA_CERTS before any use, never sent anywhere and never logged. Rotation = replace both values.
   - O.2 the edge (the app in the browser) is authenticated with the user's session before anything is signed; the
     claim must name storyi and our spec version (we don't sign other tools' claims).
   - O.5 TLS (Vercel: TLS 1.3). Audit line per signature: account prefix + key id + claim fingerprint, no content.
   Missing variables → 503 (the app saves the file with the notice only and says so on the Bell). */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { checkSignIn, cloudUnreachableResponse } from '@/lib/sign-in-check';
import { rateLimit } from '@/lib/rate-limit';
import { APP_NAME } from '@/lib/authorship/app/notice';
import { C2PA_SPEC_VERSION } from '@/lib/authorship/c2pa/manifest';
import { coseSign1, loadClaimSigner, readClaim, type ClaimSigner } from '@/lib/authorship/c2pa/cose';

const MAX_CLAIM = 256 * 1024;
const MIN_RESERVE = 1024, MAX_RESERVE = 64 * 1024;

let signerP: Promise<ClaimSigner> | null = null;
let signerFor = '';

function claimSigner(): Promise<ClaimSigner> | null {
    const key = process.env.AUTHORSHIP_C2PA_KEY, chain = process.env.AUTHORSHIP_C2PA_CERTS;
    if (!key || !chain) return null;
    const id = `${key.length}:${chain}`;
    if (signerP && signerFor === id) return signerP;
    signerFor = id;
    signerP = loadClaimSigner(key, chain);
    signerP.catch(() => { signerP = null; });
    return signerP;
}

const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');

export async function POST(request: NextRequest) {
    const header = request.headers.get('authorization');
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const reserve = Number(request.headers.get('x-c2pa-reserve-size'));
    if (!Number.isInteger(reserve) || reserve < MIN_RESERVE || reserve > MAX_RESERVE) {
        return NextResponse.json({ error: `x-c2pa-reserve-size must be ${MIN_RESERVE}..${MAX_RESERVE}` }, { status: 400 });
    }
    const len = Number(request.headers.get('content-length') ?? 0);
    if (len > MAX_CLAIM) return NextResponse.json({ error: 'The claim is too large' }, { status: 413 });

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const sp = claimSigner();
    if (!url || !anon || !sp) return NextResponse.json({ error: 'Content Credentials are not set up on this server yet' }, { status: 503 });

    const db = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
    // rec-never-silent: could not reach sign-in → 503 offline (the sender keeps its outbox), never "Unauthorized".
    const who = await checkSignIn(token, db);
    if ('unreachable' in who) return cloudUnreachableResponse(who.detail);
    if ('no' in who) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const user = who.user;

    const rl = await rateLimit(request, 'claim-sign', user.id);
    if (rl.limited) return NextResponse.json({ error: 'Too many files at once: wait a minute' }, { status: 429 });

    const claim = new Uint8Array(await request.arrayBuffer());
    if (!claim.length || claim.length > MAX_CLAIM) return NextResponse.json({ error: 'The claim is empty or too large' }, { status: 413 });
    let facts;
    try { facts = readClaim(claim); } catch (e) { return NextResponse.json({ error: `Not a claim: ${(e as Error).message}` }, { status: 400 }); }
    if (facts.generator !== APP_NAME) return NextResponse.json({ error: `Only ${APP_NAME} claims are signed here` }, { status: 400 });
    if (facts.specVersion !== C2PA_SPEC_VERSION) return NextResponse.json({ error: `The claim must state spec version ${C2PA_SPEC_VERSION}` }, { status: 400 });

    let signer: ClaimSigner;
    try { signer = await sp; } catch (err) {
        console.error('[authorship/claim-sign]', (err as Error).message); // names the problem, never the key
        return NextResponse.json({ error: 'The Content Credentials key on this server is wrong' }, { status: 500 });
    }
    let cose: Uint8Array;
    try { cose = await coseSign1({ claim, certs: signer.certs, sign: signer.sign, padTo: reserve }); }
    catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }); }

    const fp = new Uint8Array(await crypto.subtle.digest('SHA-256', claim as BufferSource));
    console.log(`[authorship/claim-sign] signed u:${user.id.slice(0, 8)} key=${signer.keyId} claim=${hex(fp.subarray(0, 12))}`);
    return new NextResponse(cose as BodyInit, { status: 200, headers: { 'content-type': 'application/cose', 'cache-control': 'no-store' } });
}
