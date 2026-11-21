/* Proof package (Authorship Phase 3 step 2; plan ~/StoryTown/internal/plans/authorship-phase3-plan.md, mockup
   internal/mockups/authorship-phase3-v2.html, owner-approved Nov 5 2026).
   One file per film: the creator's fresh signed claim + the record WITHOUT salts + a one-page certificate PDF + two
   credit pictures + a README saying how to check it without us. The record sits under `authorship/` at the root so
   the open checker and storytown.us/verify read the package exactly like a .storytown file.
   Public views never show the AD split (owner: the AD only acts on the creator's direction).
   Loud: any problem throws with the real reason; a package is never made from a record that doesn't check out. */

import { REVEALED_FILE } from '../reveal.ts';
import { verifyRecord } from '../verify.ts';
import type { RecordFiles, Report } from '../verify.ts';
import type { Entry } from '../types.ts';
import type { BlockCheck } from '../ots/headers.ts';

export const VERIFY_URL = 'https://storytown.us/verify';
/** The published open checker (MIT; format + checker only — the app stays closed). */
export const CHECKER_URL = 'https://github.com/StoryTownUS/authorship-verify';

export interface CertificateFacts {
    title: string;
    credit: string;
    /** Device dates (first → last decision). Shown as "Made"; only Bitcoin is a trusted date. */
    first: string | null;
    last: string | null;
    decisions: number;
    generations: number;
    /** AI models used, by the maker's official name, most-used first. */
    models: string[];
    imported: number;
    seals: number;
    witnessed: number;
    /** Earliest Bitcoin block holding a seal that covers the claim, with its time if a block source confirmed it. */
    bitcoin: { height: number; time: string | null } | null;
    /** The link the QR code and the cards point at. */
    link: string;
}

/** Facts for the certificate and the cards — straight from the checker's report, never from the app's own state. */
export function certificateFacts(
    report: Report, files: RecordFiles, nameOf: (provider: { name: string; model: string }) => string,
    blocks: BlockCheck[] = [], link = VERIFY_URL,
): CertificateFacts {
    if (!report.ok) throw new Error(`The record doesn't check out: ${report.errors[0]?.message ?? 'unknown problem'}`);
    if (!report.claim) throw new Error('The record has no sealed claim (name + title)');
    const claim = report.claim;
    const uses = new Map<string, number>();
    for (const path of Object.keys(files).filter(p => p.startsWith('chains/')).sort()) {
        for (const line of files[path].slice(0, -1).split('\n')) {
            const e = JSON.parse(line) as Entry;
            if (e.type !== 'ai.received' || !e.provider) continue;
            const label = nameOf({ name: e.provider.name, model: e.provider.model });
            uses.set(label, (uses.get(label) ?? 0) + 1);
        }
    }
    const models = [...uses.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([m]) => m);
    // Bitcoin: seals of the claim's chain at or after the claim cover it (a seal signs the whole chain up to it).
    const covering = report.bitcoin.filter(b => b.chain === claim.chain && claim.sealedBy !== null && b.seal >= claim.sealedBy);
    const height = covering.length ? Math.min(...covering.map(b => b.height)) : null;
    const check = height === null ? undefined : blocks.find(b => b.height === height);
    if (check && check.ok === false) throw new Error(`Bitcoin block ${height} doesn't match the proof (block sources disagree)`);
    return {
        title: claim.title, credit: claim.name,
        first: report.totals.first, last: report.totals.last,
        decisions: report.totals.decisions, generations: report.totals.generations, models,
        imported: report.totals.imported, seals: report.totals.seals, witnessed: report.totals.sealsWitnessed,
        bitcoin: height === null ? null : { height, time: check?.ok ? check.time ?? null : null },
        link,
    };
}

export const README = (f: CertificateFacts) => `Proof of authorship — ${f.title}
Credit: ${f.credit} (claimed and signed by the creator)

What this is
  authorship/        the creator's record: every decision as a fingerprint (no script, prompts or pictures),
                     sealed with the creator's own key on their own device, witnessed by Story Town and
                     timestamped in Bitcoin (OpenTimestamps). revealed.jsonl shows the creator's signed credit.
  certificate.pdf    the same facts, readable.
  credit-card.png    for social media.   end-card.png   for a video's end card.

Check it yourself (you don't need Story Town)
  1. In a browser: ${VERIFY_URL} — drop this file in. It runs in your browser; nothing is uploaded.
  2. Or with the open checker (MIT licence), on your own computer: ${CHECKER_URL}
     git clone ${CHECKER_URL} && cd authorship-verify && npm install
     npm run check -- "<this file>" --headers https://mempool.space/api --headers https://blockstream.info/api
     It checks the Bitcoin block against the block sources YOU pick, never against Story Town.

What it shows: when these decisions were recorded and that nothing changed since. It is evidence supporting the
creator's claim, not a guarantee of who sat at the keyboard.
`;

/** Plain file name for the package. */
export function packageName(title: string): string {
    const base = title.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Project';
    return `${base} - proof of authorship.zip`;
}

export interface ProofParts { pdf: Blob; card: Blob; endCard: Blob }

/** Assembles the zip. `art` draws the certificate/cards (browser canvas; injected so this file stays testable). */
export async function buildPackage(files: RecordFiles, facts: CertificateFacts, art: (f: CertificateFacts) => Promise<ProofParts>): Promise<Blob> {
    if ('salts.jsonl' in files) throw new Error('A proof package must never contain the private salts');
    if (!(REVEALED_FILE in files)) throw new Error('A proof package needs the signed credit (revealed.jsonl)');
    const again = verifyRecord(files);
    if (!again.ok) throw new Error(`The record doesn't check out: ${again.errors[0]?.message}`);
    const [{ default: JSZip }, parts] = await Promise.all([import('jszip'), art(facts)]);
    const zip = new JSZip();
    for (const [path, text] of Object.entries(files)) {
        zip.file(`authorship/${path}`, text, path.endsWith('.ots') ? { binary: true } : undefined);
    }
    // ArrayBuffers, not Blobs: JSZip reads those in every runtime.
    const [pdf, card, endCard] = await Promise.all([parts.pdf.arrayBuffer(), parts.card.arrayBuffer(), parts.endCard.arrayBuffer()]);
    zip.file('certificate.pdf', pdf);
    zip.file('credit-card.png', card);
    zip.file('end-card.png', endCard);
    zip.file('README.txt', README(facts));
    return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

/** One proof package, start to finish — the ONE action behind the Settings button and the AD tool. Deps injected
 *  (keeper, Bitcoin pass, block check, drawing) so it runs the same in tests. Throws the real reason. */
export async function makeProofPackage(p: {
    keeper: Pick<import('./keeper.ts').RecordKeeper, 'claim' | 'files'>;
    projectId: string;
    title: string;
    credit: string;
    nameOf: (provider: { name: string; model: string }) => string;
    art: (f: CertificateFacts) => Promise<ProofParts>;
    /** Witness + Bitcoin stamp for the new seal (capped by the caller). */
    afterSeal?: () => Promise<unknown>;
    /** Confirms the Bitcoin block with public sources (never Story Town). Failure = no date, not fatal. */
    blocks?: (claims: { height: number; merkleRoot: string }[]) => Promise<BlockCheck[]>;
}): Promise<{ blob: Blob; name: string; facts: CertificateFacts }> {
    const title = p.title.trim() || 'Untitled';
    const { revealed } = await p.keeper.claim(p.projectId, p.credit, title);
    if (p.afterSeal) await Promise.race([p.afterSeal().catch(() => undefined), new Promise(r => setTimeout(r, 20_000))]);
    const files: RecordFiles = { ...(await p.keeper.files(p.projectId, 'share')), [REVEALED_FILE]: revealed };
    const report = verifyRecord(files);
    let blocks: BlockCheck[] = [];
    if (p.blocks && report.bitcoin.length) {
        try { blocks = await p.blocks(report.bitcoin.map(b => ({ height: b.height, merkleRoot: b.merkleRoot }))); } catch { blocks = []; }
    }
    const facts = certificateFacts(report, files, p.nameOf, blocks);
    return { blob: await buildPackage(files, facts, p.art), name: packageName(title), facts };
}
