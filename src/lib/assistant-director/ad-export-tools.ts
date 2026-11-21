/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the EXPORT door (AD-E1, 2026-11-04)

   ONE action, TWO doors: these call the SAME plain functions the File menu calls —
     exportProject    → lib/storytown-project `exportProjectFile()` (File → Export .storytown)
     exportScreenplay → lib/screenplay-export `exportScreenplay(format)` (File → Export PDF / FDX / Fountain)
   Both are free and change nothing in the project → `reversible`, no ask card: the director's
   request is the go. A failure comes back with its REAL reason. Lazy imports keep this module
   importable headless (the export code reaches the browser).
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';

const ok = (message: string, data?: unknown): ADToolResult => ({ ok: true, message, data });
const fail = (message: string): ADToolResult => ({ ok: false, message });
const reasonOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** 2_621_440 → "2.5 MB", 1200 → "1.2 KB". */
export function fileSizeWords(bytes: number | null | undefined): string | null {
    if (bytes == null || !Number.isFinite(bytes)) return null;
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${bytes} bytes`;
}

/* Live 2026-11-10: the export opened Chromium's "where to save" window and the AD spun forever, saying nothing.
   Now the APP says (always-visible app line) what to do while the window is open, nudges once, and stops waiting
   after PICK_GIVE_UP_MS (the export keeps going; its real end — saved / cancelled / failed — is posted when it comes). */
export const PICK_LINE = 'Pick where to save it in the window that opened.';
export const PICK_NUDGE_LINE = 'Still waiting for you to pick a place to save it.';
export const CANCEL_LINE = 'Export cancelled — nothing saved.';
export const PICK_NUDGE_MS = 30_000;
export const PICK_GIVE_UP_MS = 120_000;

/** The app's own line in the AD chat (shown even with work steps hidden; never sent to the model). */
async function appLine(text: string): Promise<void> {
    try {
        const { useADConversationStore } = await import('@/stores/ad-conversation-store');
        useADConversationStore.getState().addTurn({ role: 'assistant', content: '', step: text, appLine: true });
    } catch (err) {
        console.error('[AD exportProject] could not post the app line:', text, err);
    }
}

type ExportResult = Awaited<ReturnType<typeof import('@/lib/storytown-project').exportProjectFile>>;
function exportOutcome(r: ExportResult): ADToolResult {
    if (r.via === 'cancelled') {
        return { ok: false, message: `${CANCEL_LINE} The director closed the save window, so nothing was saved (${r.fileName}). Do not say it was exported.`, say: CANCEL_LINE };
    }
    const size = fileSizeWords(r.sizeBytes);
    const where = r.via === 'save-window' ? 'saved where the director chose' : "downloaded to the director's computer";
    return ok(
        `Exported ${r.fileName}${size ? ` (${size})` : ''}, ${where}, with the authorship record sealed in.`,
        { fileName: r.fileName, sizeBytes: r.sizeBytes, via: r.via },
    );
}

export const exportProject: ADTool = {
    key: 'exportProject',
    area: 'project',
    label: 'Export the project file',
    description:
        'Export the open project as a .storytown file (script, Bible, storyboard, media), the same as File → Export .storytown. ' +
        "It downloads the file to the director's computer and seals the authorship record into it. " +
        'It does NOT upload or share anything, and it changes nothing in the project. Returns the file name and size.',
    classification: 'reversible',
    params: [],
    run: async () => {
        let nudge: ReturnType<typeof setTimeout> | undefined;
        let giveUp: ReturnType<typeof setTimeout> | undefined;
        let stopWaiting: (r: ADToolResult) => void = () => {};
        const waitedTooLong = new Promise<ADToolResult>((resolve) => { stopWaiting = resolve; });
        const clear = () => { clearTimeout(nudge); clearTimeout(giveUp); };
        let gaveUp = false;
        const job = (async (): Promise<ADToolResult> => {
            try {
                const { exportProjectFile } = await import('@/lib/storytown-project');
                const r = await exportProjectFile({
                    onPicker: (state) => {
                        if (state === 'closed') return clear();
                        void appLine(PICK_LINE);
                        nudge = setTimeout(() => void appLine(PICK_NUDGE_LINE), PICK_NUDGE_MS);
                        giveUp = setTimeout(() => {
                            gaveUp = true;
                            stopWaiting({
                                ok: false,
                                message: `${PICK_NUDGE_LINE} The save window is still open; nothing is saved yet. Tell the director plainly; the app will say when it is saved or cancelled. Do not say it was exported.`,
                                say: `${PICK_NUDGE_LINE} The save window is still open — nothing is saved yet.`,
                            });
                        }, PICK_GIVE_UP_MS);
                    },
                });
                return exportOutcome(r);
            } catch (err) {
                return fail(`Couldn't export the project file: ${reasonOf(err)}`);
            } finally {
                clear();
            }
        })();
        // After the AD stopped waiting, the real end still reaches the director (loud, never a silent success).
        void job.then((res) => {
            if (gaveUp) void appLine(res.ok ? res.message.replace('the director chose', 'you chose') : (res.say ?? res.message));
        });
        const res = await Promise.race([job, waitedTooLong]);
        if (!res.ok && res.say === CANCEL_LINE) await appLine(CANCEL_LINE);
        return res;
    },
};

const FORMAT_WORDS = { pdf: 'PDF', fdx: 'Final Draft (.fdx)', fountain: 'Fountain (.fountain)' } as const;

export const exportScreenplay: ADTool = {
    key: 'exportScreenplay',
    area: 'project',
    label: 'Export the screenplay',
    description:
        'Export the screenplay as PDF, Final Draft or Fountain, the same as the File menu. fdx and fountain download a file ' +
        "to the director's computer; pdf opens the print window, where the director picks Save as PDF. " +
        'It does NOT upload or share anything, and it changes nothing in the project.',
    classification: 'reversible',
    params: [{ id: 'format', type: 'enum', options: ['pdf', 'fdx', 'fountain'], required: true, description: 'pdf, fdx (Final Draft) or fountain.' }],
    run: async (args) => {
        const format = String(args.format ?? '') as keyof typeof FORMAT_WORDS;
        try {
            const { exportScreenplay: runExport } = await import('@/lib/screenplay-export');
            const r = runExport(format);
            if (r.via === 'print-window') {
                return ok('Opened the print window for the screenplay. The director picks "Save as PDF" there to keep the file.', { ...r });
            }
            const size = fileSizeWords(r.sizeBytes);
            return ok(`Exported the screenplay as ${FORMAT_WORDS[r.format]}: ${r.fileName}${size ? ` (${size})` : ''}, downloaded to the director's computer.`, { ...r });
        } catch (err) {
            return fail(`Couldn't export the screenplay: ${reasonOf(err)}`);
        }
    },
};

export const AD_EXPORT_TOOLS: ADTool[] = [exportProject, exportScreenplay];
