/* ═══════════════════════════════════════════════════════════════
   Story Town — Import Actions Hook (the new-project wizard's "Import Screenplay")
   ONE import door (owner lock 2026-11-11, script-import-one-door.test.ts): the wizard's paste box,
   its Upload File and the Storyboard's pending-text auto-import all run importScreenplayFile —
   the SAME reader, scenes, shots and title page as the top menu, the Write tab and the AD.
   No server AI step of its own. The review screen is a VIEW of the importer's result
   (its one scene/shot count, read back from the project), never a second parse.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useState, useCallback } from 'react';

export interface ImportStats {
    sceneCount: number;
    shotCount: number;
    charactersDetected: string[];
    locationsDetected: string[];
}

export type ImportPhase = 'idle' | 'parsing' | 'complete' | 'error';

/** The review screen's names: who speaks and where scenes happen — read from the lines that landed. */
async function namesOfScript(): Promise<Pick<ImportStats, 'charactersDetected' | 'locationsDetected'>> {
    const { useScreenplayStore } = await import('@/stores/screenplay-store');
    const { placeOfHeading } = await import('@/lib/screenplay-import');
    const lines = useScreenplayStore.getState().document?.lines ?? [];
    const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
    return {
        charactersDetected: uniq(lines.filter((l) => l.type === 'character').map((l) => l.text.replace(/\(.*?\)/g, '').trim())),
        locationsDetected: uniq(lines.filter((l) => l.type === 'scene-heading').map((l) => placeOfHeading(l.text))),
    };
}

export function useImportActions() {
    const [phase, setPhase] = useState<ImportPhase>('idle');
    const [stats, setStats] = useState<ImportStats | null>(null);
    const [error, setError] = useState<string | null>(null);

    /** Bring the pasted / uploaded script into the open project (replace) through the one importer. */
    const importScreenplay = useCallback(async (text: string) => {
        setPhase('parsing');
        setError(null);
        setStats(null);
        const { importScreenplayFile } = await import('@/lib/screenplay-import');
        const r = await importScreenplayFile(new File([text], 'Pasted text'), { mode: 'replace' });
        if (!r.ok) {
            setError(r.error ?? 'Import failed');
            setPhase('error');
            return null;
        }
        const s: ImportStats = { sceneCount: r.sceneCount ?? 0, shotCount: r.shotCount ?? 0, ...(await namesOfScript()) };
        setStats(s);
        setPhase('complete');
        return r;
    }, []);

    const reset = useCallback(() => {
        setPhase('idle');
        setStats(null);
        setError(null);
    }, []);

    return { phase, stats, error, importScreenplay, reset };
}
