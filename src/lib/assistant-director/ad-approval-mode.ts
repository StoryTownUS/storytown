/**
 * Approval mode (owner 2026-10-30, "add an approval mode, that way the user selects it"). ONE setting, per project,
 * read by the executor — the ask/run decision is code, never a prompt line.
 *   manual — asks before every spend and every overwrite, even after "go ahead"; a project cap never pre-approves.
 *   smart  — (default) deletes ask; every paid run asks on its card (H-RUN-80) unless a cap you set pre-approves it
 *            and you did not ask to see it first.
 *   off    — runs without asking.
 * In EVERY mode: a project spending cap still stops it (over-cap always asks), and Ctrl+Z undoes every AD step.
 */
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { currentProjectId } from '@/stores/ad-budget-store';

export type ADApprovalMode = 'manual' | 'smart' | 'off';
export const DEFAULT_APPROVAL_MODE: ADApprovalMode = 'smart';

export const APPROVAL_MODES: { id: ADApprovalMode; label: string; hint: string }[] = [
    { id: 'manual', label: 'Manual', hint: 'Ask before every change that spends or overwrites' },
    { id: 'smart', label: 'Smart', hint: 'Ask before deletes and before every spend — only a project cap you set may pre-approve (never when you said "show me first")' },
    { id: 'off', label: 'Off', hint: 'Run without asking. Your spending cap still stops it' },
];

/** The mode for the open project (smart when none chosen, or outside a project). */
export function approvalModeNow(): ADApprovalMode {
    try {
        const pid = currentProjectId();
        return (pid && useADSettingsStore.getState().approvalByProject?.[pid]) || DEFAULT_APPROVAL_MODE;
    } catch {
        return DEFAULT_APPROVAL_MODE;
    }
}

/* ── AD-FIX F2 H1 (Klotho 2026-11-17): the AD's door to the Approval chip — the chip's OWN setter (setApprovalMode).
   Stricter (toward Manual) runs free with no card; looser (toward Off) asks first (the plain no-spend card, via
   `paidWhen` + NO_SPEND_ASK_FIRST). Read-back: ad-change-check CONFIRMS.setApproval reads the store. ── */
import type { ADTool } from './ad-types';

const STRICTNESS: Record<ADApprovalMode, number> = { off: 0, smart: 1, manual: 2 };
const modeOf = (v: unknown): ADApprovalMode | null => {
    const m = String(v ?? '').trim().toLowerCase();
    return m === 'manual' || m === 'smart' || m === 'off' ? m : null;
};
const labelOf = (m: ADApprovalMode) => APPROVAL_MODES.find((x) => x.id === m)!.label;
/** True when `mode` asks LESS than the mode now (the chip moves toward Off). */
export const loosensApproval = (mode: unknown): boolean => {
    const m = modeOf(mode);
    return !m || STRICTNESS[m] < STRICTNESS[approvalModeNow()]; // unknown → ask
};

export const setApproval: ADTool = {
    key: 'setApproval',
    area: 'project',
    label: 'Set the Approval mode',
    description:
        'Set the Approval chip under this chat (Smart / Manual / Off) for this project — the same switch the director clicks. ' +
        'Manual = ask before every spend and every change to existing work; Smart = ask before every spend unless a cap pre-approves; Off = run without asking. ' +
        'Stricter runs at once; looser (toward Off) shows the director a card first. Only when the director asked to change it.',
    classification: 'reversible',
    // ponytail: paidWhen = "run as costly" → with NO_SPEND_ASK_FIRST that is the plain no-spend ask card, never a price.
    paidWhen: (args) => loosensApproval(args.mode),
    ask: (a) => `Set Approval to ${modeOf(a.mode) ? labelOf(modeOf(a.mode)!) : String(a.mode)} (asks less before spending)? Nothing is spent. Go ahead?`,
    params: [{ id: 'mode', type: 'enum', options: ['Smart', 'Manual', 'Off'], required: true, description: 'The Approval mode the director named.' }],
    run: (args) => {
        const mode = modeOf(args.mode);
        if (!mode) return { ok: false, message: `"${String(args.mode ?? '')}" is not an Approval mode — Smart, Manual or Off.` };
        const pid = currentProjectId();
        if (!pid) return { ok: false, message: 'No project is open — Approval is set per project.' };
        const before = approvalModeNow();
        useADSettingsStore.getState().setApprovalMode(pid, mode);
        return { ok: true, message: before === mode ? `Approval was already ${labelOf(mode)}.` : `Approval is now ${labelOf(mode)} (was ${labelOf(before)}).`, data: { mode, before } };
    },
};
