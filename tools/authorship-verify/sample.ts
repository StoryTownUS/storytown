/* Deterministic sample record for the authorship/v1 test vectors. Fixed test keys, fixed salts, fixed times:
   the same bytes every run. TEST KEYS ONLY — never used for real records. */

import { sha256 } from '@noble/hashes/sha2.js';
import {
    V1, canonicalize, commit, entryLine, nextEntry, sealHead, sealLine, startChain, b64uEncode,
} from '../../src/lib/authorship/index.ts';
import type { Entry, EntryInput, KeyFile, RecordFiles, Seal } from '../../src/lib/authorship/index.ts';
import { jwkFromSecret, keyId, secretKeySigner } from '../../src/lib/authorship/keys.ts';

const te = new TextEncoder();
const fixed = (label: string, n: number) => sha256(te.encode(`storytown authorship/v1 TEST ${label}`)).slice(0, n);

export const TEST_SECRET_A = fixed('KEY A - never use for real records', 32);
export const TEST_SECRET_B = fixed('KEY B - never use for real records', 32);
export const CHAIN_A = b64uEncode(fixed('CHAIN A', 16));
export const CHAIN_B = b64uEncode(fixed('CHAIN B', 16));
const ACCOUNT = 'sb:00000000-0000-4000-8000-000000000001';

let saltCounter = 0;
const salts: string[] = [];
function c(kind: 'text' | 'hash', value: string): string {
    const salt = fixed(`SALT ${saltCounter++}`, 16);
    const out = commit(kind, value, salt);
    salts.push(canonicalize({ c: out, kind, salt: b64uEncode(salt) }));
    return out;
}
const mediaHash = (label: string) => 'sha256:' + Array.from(fixed(`MEDIA ${label}`, 32), b => b.toString(16).padStart(2, '0')).join('');

function t(min: number, sec = 0): string {
    return new Date(Date.UTC(2026, 10, 4, 18, min, sec)).toISOString();
}

export async function buildSample(): Promise<RecordFiles> {
    saltCounter = 0;
    salts.length = 0;
    const signerA = secretKeySigner(TEST_SECRET_A);
    const signerB = secretKeySigner(TEST_SECRET_B);
    const jwkA = jwkFromSecret(TEST_SECRET_A);
    const jwkB = jwkFromSecret(TEST_SECRET_B);

    // Chain A: one browser, a short directing session, sealed at session end and at export.
    const a: Entry[] = [...startChain({
        chain: CHAIN_A, at: t(0), account: ACCOUNT, keyId: keyId(jwkA),
        projectRef: { role: 'project', id: 'proj_sample', c: c('text', 'proj_sample') },
    })];
    const add = (input: EntryInput) => { const e = nextEntry(CHAIN_A, a[a.length - 1], input); a.push(e); return e; };
    add({ type: 'write.script_saved', w: 'big', by: 'you', at: t(4), account: ACCOUNT,
        refs: [{ role: 'script', id: 'script_v3', c: c('text', 'INT. KITCHEN - NIGHT\nMaya waits by the phone.') }] });
    const asked = add({ type: 'ai.asked', w: 'choice', by: 'you', at: t(6), account: ACCOUNT,
        refs: [{ role: 'shot', id: 'shot_12', c: c('text', 'Close on Maya, phone lit, rain on the window') }] });
    add({ type: 'ai.received', w: 'edit', by: 'you', at: t(7), account: ACCOUNT, cause: asked.seq,
        refs: [{ role: 'take', id: 'take_1', c: c('hash', mediaHash('take 1')) }],
        provider: { name: 'fal', model: 'FLUX.2 [pro]', gen: c('text', 'gen-0001'), bridge: null } });
    add({ type: 'direct.rejected', w: 'choice', by: 'you', at: t(8), account: ACCOUNT,
        refs: [{ role: 'take', id: 'take_1' }], t: { ms: 8400, rev: 1 } });
    add({ type: 'direct.prompt_changed', w: 'choice', by: 'you', at: t(9), account: ACCOUNT,
        refs: [{ role: 'shot', id: 'shot_12', c: c('text', 'Close on Maya, phone dark, rain on the window') }], t: { ms: 21000, rev: 2 } });
    const seal0 = await sealHead({ head: a[a.length - 1], seal: 0, reason: 'session_end', at: t(10), signer: signerA });

    const askedAd = add({ type: 'ai.asked', w: 'choice', by: 'you', at: t(30), account: ACCOUNT,
        refs: [{ role: 'message', c: c('text', 'Make shot 12 a little wider') }] });
    add({ type: 'visualize.shot_changed', w: 'edit', by: 'ad', at: t(30, 20), account: ACCOUNT, cause: askedAd.seq,
        refs: [{ role: 'shot', id: 'shot_12', c: c('text', 'framing: medium close-up') }] });
    add({ type: 'ai.received', w: 'edit', by: 'ad', at: t(31), account: ACCOUNT, cause: askedAd.seq,
        refs: [{ role: 'take', id: 'take_2', c: c('hash', mediaHash('take 2')) }],
        provider: { name: 'fal', model: 'FLUX.2 [pro]', gen: c('text', 'gen-0002'), bridge: 'br_sample_0002' } });
    add({ type: 'direct.take_chosen', w: 'big', by: 'you', at: t(32), account: ACCOUNT,
        refs: [{ role: 'shot', id: 'shot_12' }, { role: 'take', id: 'take_2' }], t: { ms: 5200, rev: 2 } });
    add({ type: 'media.imported', w: 'edit', by: 'you', at: t(33), account: ACCOUNT,
        refs: [{ role: 'media', id: 'bin_rain_wav', c: c('hash', mediaHash('rain.wav')) }] });
    add({ type: 'finish.exported', w: 'big', by: 'you', at: t(40), account: ACCOUNT,
        refs: [{ role: 'file', c: c('hash', mediaHash('export.mp4')) }] });
    const seal1 = await sealHead({ head: a[a.length - 1], seal: 1, reason: 'export', at: t(40, 5), signer: signerA });

    // Chain B: a second browser on the same project, linked to chain A's first seal head.
    const b: Entry[] = [...startChain({
        chain: CHAIN_B, at: t(50), account: ACCOUNT, keyId: keyId(jwkB), continues: [seal0.statement.head],
    })];
    b.push(nextEntry(CHAIN_B, b[1], { type: 'bible.changed', w: 'edit', by: 'you', at: t(52), account: ACCOUNT,
        refs: [{ role: 'character', id: 'char_maya', c: c('text', 'Maya, 34, night-shift nurse') }] }));
    const sealB0 = await sealHead({ head: b[b.length - 1], seal: 0, reason: 'session_end', at: t(55), signer: signerB });

    const keys: KeyFile = { v: V1, keys: {
        [keyId(jwkA)]: { kind: 'device', alg: 'ES256', jwk: jwkA },
        [keyId(jwkB)]: { kind: 'device', alg: 'ES256', jwk: jwkB },
    } };
    const jsonl = (lines: string[]) => lines.join('\n') + '\n';
    const seals: Seal[] = [seal0, seal1, sealB0];
    return {
        [`chains/${CHAIN_A}.jsonl`]: jsonl(a.map(entryLine)),
        [`chains/${CHAIN_B}.jsonl`]: jsonl(b.map(entryLine)),
        'seals.jsonl': jsonl(seals.map(sealLine)),
        'keys.json': canonicalize(keys) + '\n',
        'salts.jsonl': jsonl(salts),
    };
}
