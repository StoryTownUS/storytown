/* Content Credentials, browser side (Phase 4 step 4). The file is hashed and the manifest built HERE, inside the
   browser (c2pa-web = the C2PA SDK c2pa-rs compiled to WebAssembly). Only the claim — a list of hashes — goes to our
   server (/api/authorship/claim-sign), which returns the complete signature (COSE). The picture and sound never
   leave the computer, and the signing key never reaches it.
   `credentialSigner(deps)` returns the function export-door.ts's `setCredentialSigner` expects. */
import type { CredentialRequest } from '../app/stamp.ts';
import { manifestDefinition, MIME, opensOriginal, parentIngredient } from './manifest.ts';

/** Space reserved in the file for the signature (certificate chain + ES256 + padding). The server pads to it. */
export const RESERVE_SIZE = 20_000;
/** The WebAssembly is served by us (postinstall copies it to public/c2pa/), never a third-party CDN. */
export const WASM_URL = '/c2pa/c2pa.wasm';

export interface BrowserSignerDeps {
    token: () => Promise<string | null>;
    appVersion: string;
    fetch?: typeof fetch;
}

type C2paModule = typeof import('@contentauth/c2pa-web');
type C2pa = Awaited<ReturnType<C2paModule['createC2pa']>>;
let c2paP: Promise<{ mod: C2paModule; c2pa: C2pa }> | null = null;
function loadC2pa() {
    c2paP ??= (async () => {
        const mod = await import('@contentauth/c2pa-web');
        return { mod, c2pa: await mod.createC2pa({ wasmSrc: WASM_URL }) };
    })();
    c2paP.catch(() => { c2paP = null; });
    return c2paP;
}

/** Asks our server to sign the claim. A refusal throws with the server's own words (the Bell shows them). */
export async function signClaimRemotely(claim: Uint8Array, reserveSize: number, deps: BrowserSignerDeps): Promise<Uint8Array<ArrayBuffer>> {
    const token = await deps.token();
    if (!token) throw new Error('Sign in to add Content Credentials');
    const res = await (deps.fetch ?? fetch)('/api/authorship/claim-sign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${token}`, 'x-c2pa-reserve-size': String(reserveSize) },
        body: claim as BodyInit,
    });
    if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(`Content Credentials server: ${res.status} ${body.error ?? ''}`.trim());
    }
    const cose = new Uint8Array(await res.arrayBuffer());
    if (cose.length !== reserveSize) throw new Error(`Content Credentials server returned ${cose.length} bytes, expected ${reserveSize}`);
    return cose;
}

export function credentialSigner(deps: BrowserSignerDeps): (req: CredentialRequest) => Promise<Uint8Array> {
    return async req => {
        const { c2pa } = await loadC2pa();
        const mime = MIME[req.format];
        const def = manifestDefinition({ facts: req.facts, format: req.format, appVersion: deps.appVersion, hasParent: req.hadContentCredentials });
        const builder = await c2pa.builder.fromDefinition(def as unknown as Parameters<C2pa['builder']['fromDefinition']>[0]);
        try {
            if (opensOriginal(req.hadContentCredentials, req.facts.digitalSource)) {
                await builder.addIngredientFromBlob(parentIngredient(req.facts.title ?? 'Original') as unknown as Parameters<typeof builder.addIngredientFromBlob>[0],
                    mime, new Blob([req.original as BlobPart], { type: mime }));
            }
            const signer = {
                alg: 'es256' as const,
                reserveSize: async () => RESERVE_SIZE,
                sign: (data: Uint8Array<ArrayBuffer>, reserve: number) => signClaimRemotely(data, reserve, deps),
            };
            return await builder.sign(signer, mime, new Blob([req.bytes as BlobPart], { type: mime }));
        } finally {
            await (builder as unknown as { free?: () => Promise<void> | void }).free?.();
        }
    };
}
