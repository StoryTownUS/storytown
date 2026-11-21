/* The Content Credentials manifest storyi writes into an exported file (Phase 4 step 4). ONE definition, used by
   the browser (c2pa-web) and by the tests (c2pa-node) — same c2pa-rs underneath — so what the tests prove is what
   users get. Written to the C2PA Conformance Program v0.2 rules (docs: c2pa-org/conformance-public, read Nov 5 2026):
   - claim_generator_info carries `specVersion` (the spec version we will state on the intake form);
   - the actions assertion always sets `allActionsIncluded` (false: an export doesn't list every edit made in the app);
   - every action carries `digitalSourceType`, except `c2pa.opened` (forbidden there) and the excepted actions
     (`c2pa.edited.metadata` — our notice — is one of them, so it carries none);
   - a file that arrived with its maker's credential keeps it as the `parentOf` ingredient (`c2pa.opened`);
   - a file whose making we DON'T know (an import with no credential) is also `c2pa.opened` on its own original:
     we never claim camera or AI without knowing (`digitalSourceFor*` in app/source-type.ts decides). */
import { APP_NAME, type DigitalSource, type NoticeFacts, type NoticeFormat } from '../app/notice.ts';

/** The C2PA spec version storyi asserts (Conformance intake form + every manifest). Change both together. */
export const C2PA_SPEC_VERSION = '2.2';
export const AUTHORSHIP_ASSERTION = 'us.storytown.authorship';
/** The parent ingredient's label; the `c2pa.opened` action points at it. */
export const PARENT_ID = 'parent';

/** The ingredient definition for a file that came with its maker's credential (added with its original bytes). */
export const parentIngredient = (title: string) => ({ title, relationship: 'parentOf' as const, label: PARENT_ID });
const DST = 'http://cv.iptc.org/newscodes/digitalsourcetype/';

export const MIME: Record<NoticeFormat, string> = {
    png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', mp4: 'video/mp4', mov: 'video/quicktime',
};

export interface ManifestInput {
    facts: NoticeFacts;
    format: NoticeFormat;
    /** The app version (e.g. 'v2.7'). */
    appVersion: string;
    /** The file came with its maker's Content Credentials → it is added as the parent ingredient. */
    hasParent: boolean;
    parentTitle?: string;
}

export interface ManifestDef {
    claim_generator_info: { name: string; version: string; specVersion: string }[];
    title: string;
    format: string;
    assertions: { label: string; data: unknown }[];
}

/** True when the original file goes in as the parent ingredient: it has its maker's credential, or we don't know
 *  what made it (then we only say we opened it — never guess camera or AI). */
export const opensOriginal = (hasMakerCredential: boolean, src: DigitalSource | undefined) => hasMakerCredential || !src;

export function manifestDefinition(m: ManifestInput): ManifestDef {
    const src: DigitalSource | undefined = m.facts.digitalSource;
    const agent = { name: APP_NAME, version: m.appVersion.replace(/^v/, '') };
    const actions: Record<string, unknown>[] = opensOriginal(m.hasParent, src)
        ? [{ action: 'c2pa.opened', softwareAgent: agent, parameters: { ingredientIds: [PARENT_ID] } }]
        : [{ action: 'c2pa.created', digitalSourceType: DST + src!, softwareAgent: agent }];
    // Our copyright notice was written into the file's info: say so (an excepted action: no source type).
    actions.push({ action: 'c2pa.edited.metadata', softwareAgent: agent, description: 'Copyright notice added' });
    const notice = `© ${m.facts.year} ${m.facts.credit} · All rights reserved`;
    return {
        claim_generator_info: [{ name: APP_NAME, version: agent.version, specVersion: C2PA_SPEC_VERSION }],
        title: m.facts.title?.trim() || m.parentTitle || 'Untitled',
        format: MIME[m.format],
        assertions: [
            { label: 'c2pa.actions.v2', data: { actions, allActionsIncluded: false } },
            {
                label: 'stds.schema-org.CreativeWork',
                data: {
                    '@context': 'https://schema.org', '@type': 'CreativeWork',
                    author: [{ '@type': 'Person', name: m.facts.credit }],
                    copyrightNotice: notice, copyrightYear: m.facts.year,
                },
            },
            {
                label: AUTHORSHIP_ASSERTION,
                data: { v: 1, ...(m.facts.sealHead ? { sealHead: m.facts.sealHead } : {}), verify: m.facts.proofUrl ?? 'https://storytown.us/verify' },
            },
        ],
    };
}
