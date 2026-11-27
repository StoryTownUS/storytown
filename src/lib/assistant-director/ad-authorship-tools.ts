/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the AUTHORSHIP door (AD-A7, 2026-11-05)

   ONE action, TWO doors: `authorshipStatus` calls the SAME functions Settings → Authorship calls —
     currentAuthorshipStatus(projectId) → the status (lib/authorship/app/status)
     statusWords(status, projectName)   → the same plain sentences, the same numbers
   It reads only and changes nothing → `reversible`, no ask card. No IndexedDB / keeper / seal reads
   here and no copied logic: everything comes through that one door. A failure comes back with its
   REAL reason. Lazy imports keep this module importable headless.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';

const ok = (message: string, data?: unknown): ADToolResult => ({ ok: true, message, data });
const fail = (message: string): ADToolResult => ({ ok: false, message });
const reasonOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export const authorshipStatus: ADTool = {
    key: 'authorshipStatus',
    area: 'project',
    label: 'Check the authorship record',
    description:
        "Check the open project's authorship record, the same as Settings → Authorship: decisions recorded, seals, witness and Bitcoin. " +
        'It reads only and changes nothing. Say it in the words it returns: "sealed with your own key on this device", ' +
        '"witnessed by Story Town", and "Sealed in Bitcoin" = a fingerprint of the record (never the work itself) is in Bitcoin\'s public record, ' +
        'which shows the record existed by that date. Never say "saved in Bitcoin" or "backed by Bitcoin"; it is not money. ' +
        'In the personal copy it also says whether the Story Town account is connected, and why not (read only: you never sign anyone in or out — ' +
        'that is Settings → Authorship).',
    classification: 'reversible',
    params: [],
    run: async () => {
        const { useProjectStore } = await import('@/stores/project-store');
        const project = useProjectStore.getState().project;
        // Personal copy: the Story Town account line — the SAME accountStatus() Settings → Authorship shows.
        const { isPersonalMode } = await import('@/lib/personal-mode');
        const account = isPersonalMode()
            ? await import('@/lib/personal-account/account').then(async m => { const a = await m.accountStatus(); return { a, line: m.accountLine(a) }; })
            : null;
        if (!project?.id) return account ? ok(`${account.line} Open a project to see its record.`, { account: account.a }) : fail('Open a project first.');
        try {
            const { currentAuthorshipStatus, statusWords } = await import('@/lib/authorship/app/status');
            const status = await currentAuthorshipStatus(project.id);
            const words = [...statusWords(status, project.name || 'This project'), ...(account ? [account.line] : [])];
            return ok(words.join(' '), account ? { ...status, account: account.a } : status);
        } catch (err) {
            return fail(`Couldn't read the authorship record: ${reasonOf(err)}`);
        }
    },
};

export const AD_AUTHORSHIP_TOOLS: ADTool[] = [authorshipStatus];
