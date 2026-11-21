/**
 * Pure grammar-based sentence split.
 * Splits on sentence-ending punctuation followed by a capital letter.
 * No merging, no thresholds — the signal system handles grouping.
 *
 * SHARED UTILITY: Both the beat extractor (robot) and the UI (ScreenplayEditor)
 * must use the same splitter so sentence indices stay in sync.
 * Never re-implement this split elsewhere.
 */
export function splitActionIntoSentences(text: string): string[] {
    const raw = text
        .split(/(?<=[.!?])\s+(?=[A-Z])/)
        .map(s => s.trim())
        .filter(s => s.length > 0);

    return raw.length > 0 ? raw : [text];
}
