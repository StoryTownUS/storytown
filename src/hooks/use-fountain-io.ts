/* ═══════════════════════════════════════════════════════════════
   Story Town — Screenplay File I/O Hook
   
   Import/export .fountain, .fdx, and .pdf files from the toolbar.
   The exports themselves live in lib/screenplay-export.ts (one action,
   two doors: this hook and the AD's exportScreenplay tool).
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useCallback } from 'react';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useToastStore } from '@/stores/toast-store';
import { parseScreenplayTextToLines } from '@/lib/screenplay-model';
import { exportScreenplay, downloadFile, type ScreenplayExportFormat } from '@/lib/screenplay-export';

/**
 * Import a .fountain file and load into the screenplay store
 */
async function parseFountainFile(fileContents: string) {
    return parseScreenplayTextToLines(fileContents);
}

export function useFountainIO() {
    const updateLines = useScreenplayStore((s) => s.updateLines);
    const document = useScreenplayStore((s) => s.document);

    /**
     * Import a .fountain file via file picker
     */
    const importFountain = useCallback(() => {
        const input = window.document.createElement('input');
        input.type = 'file';
        input.accept = '.fountain,.txt,.fdx';

        input.onchange = async (e) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (!file) return;

            const text = await file.text();
            const lines = await parseFountainFile(text);
            updateLines(lines);
        };

        input.click();
    }, [updateLines]);

    /** Export .fountain / Final Draft .fdx / PDF (print dialog) — the SAME
     *  `exportScreenplay(format)` the AD's exportScreenplay tool calls. A failure shows its real reason. */
    const exportFountain = useCallback(() => exportFromMenu('fountain'), []);
    const exportFdx = useCallback(() => exportFromMenu('fdx'), []);
    const exportPdf = useCallback(() => exportFromMenu('pdf'), []);

    /**
     * Export current screenplay as plain text
     */
    const exportText = useCallback(() => {
        if (!document?.lines) return;

        const text = document.lines.map((l) => l.text).join('\n');
        const title = document.title || 'Untitled';
        const filename = `${title.replace(/[^a-z0-9]+/gi, '_')}.txt`;

        downloadFile(text, filename, 'text/plain;charset=utf-8');
    }, [document]);

    return { importFountain, exportFountain, exportFdx, exportPdf, exportText };
}

/** The menu door: run the one export, and on failure show the REAL reason (loud errors). */
function exportFromMenu(format: ScreenplayExportFormat): void {
    try {
        exportScreenplay(format);
    } catch (err) {
        console.error('[use-fountain-io] export failed:', err);
        useToastStore.getState().showToast(`Couldn't export the screenplay: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
}
