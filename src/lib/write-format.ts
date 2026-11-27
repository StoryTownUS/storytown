/* ═══════════════════════════════════════════════════════════════
   Write format — Script or Freeform. ONE state, ONE handler.

   Owner 2026-10-29: "Dialogue in Story = Script, Image = Freeform … clicking either opens the same
   thing as the Script/Freeform menu in Write." Both controls (Write's mode menu and the Story tab's
   two buttons) call `setWriteFormat`. The state is the project's own `sequenceMode`
   ('narrative' = Script, 'freeform' = Freeform) — the one the pipeline already reads.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';

export type WriteFormat = 'script' | 'freeform';

/** The project's sequenceMode → what Write shows. Missing/unknown → Script. */
export function writeFormatOf(sequenceMode: string | null | undefined): WriteFormat {
    return sequenceMode === 'freeform' ? 'freeform' : 'script';
}

/** The current format, read from the project store (no React). */
export function getWriteFormat(): WriteFormat {
    return writeFormatOf(useProjectStore.getState().project?.sequenceMode);
}

/**
 * THE handler for both doors (Write's mode menu + Story tab buttons).
 * Only 'script' / 'freeform' move the switch. Old page modes ('beats' / 'treatment') now live in the
 * Story tab, so they are ignored here (they must not flip a Freeform project back to Script).
 * Returns false (and changes nothing) when there is no project or the value is not a format.
 */
export function setWriteFormat(mode: string): boolean {
    if (mode !== 'script' && mode !== 'freeform') return false;
    const st = useProjectStore.getState();
    if (!st.project) return false;
    const next = mode === 'freeform' ? 'freeform' : 'narrative';
    if ((st.project.sequenceMode ?? 'narrative') === next) return true;
    st.setSequenceMode(next);
    return true;
}

/** React: the current format; re-renders when the project's sequenceMode changes. */
export function useWriteFormat(): WriteFormat {
    return useProjectStore((s) => writeFormatOf(s.project?.sequenceMode));
}
