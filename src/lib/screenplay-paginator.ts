/* ═══════════════════════════════════════════════════════════════
   Story Town — Screenplay Paginator (Line-Count Engine)
   
   Pure function — NO DOM access, NO React, NO side effects.
   Modeled after BetterFountain's liner.ts + default_breaker.
   Source: https://github.com/piersdeseilligny/betterfountain
   
   Takes an array of screenplay elements (type + text) and returns
   an array of page break positions. Completely zoom-independent.
   ═══════════════════════════════════════════════════════════════ */

/* ─── Constants: BetterFountain US Letter Print Profile ─── */

export const LINES_PER_PAGE = 55;      // US Letter standard
export const LINE_HEIGHT_PX = 16;      // 12pt Courier at 96dpi (0.1667in × 96)
export const TOP_MARGIN_PX = 96;       // 1 inch
export const PAGE_HEIGHT_PX = 1056;    // US Letter at 96dpi (11in × 96)
export const BOTTOM_MARGIN_PX = PAGE_HEIGHT_PX - TOP_MARGIN_PX - (LINES_PER_PAGE * LINE_HEIGHT_PX); // 1056 - 96 - 880 = 80px
export const CHAR_WIDTH_PX = 9.6;      // Courier 12pt: 0.1in × 96dpi

/* ─── Max characters per line by element type ───
   Calculated from our CSS layout:
   Page width: 816px (8.5in × 96dpi)
   Left margin: 144px (1.5in)
   Right margin: 96px (1in)
   Content width: 816 - 144 - 96 = 576px
   
   Additional indents per type come from CSS padding. */

const MAX_CHARS: Record<string, number> = {
    'scene-heading':      60,   // 576px / 9.6 = 60
    'action':             60,
    'character':          41,   // (576 - 72 - 108) / 9.6 ≈ 41
    'dialogue':           41,   // same indent as character
    'parenthetical':      33,   // (576 - 108 - 144) / 9.6 ≈ 33
    'transition':         60,
    'sfx':                60,
    'narration':          60,
    'visual-description': 60,
};

/* ─── Separator lines before each element type ───
   These are the blank lines that screenplay format requires
   between different element types. Each counts as 1 line. */

const SEPARATOR_LINES: Record<string, number> = {
    'scene-heading':      2,    // 2 blank lines before scene heading
    'action':             1,    // 1 blank line before action
    'character':          1,    // 1 blank line before character cue
    'dialogue':           0,    // no gap — follows character/parenthetical
    'parenthetical':      0,    // no gap — follows character/dialogue
    'transition':         1,    // 1 blank line before transition
    'sfx':                1,
    'narration':          1,
    'visual-description': 1,
};

/* ─── Types ─── */

export interface PaginationBreak {
    /** Break occurs AFTER this element index in the Slate value array */
    afterElementIndex: number;
    /** Total lines that were on this page (for diagnostics) */
    linesOnPage: number;
    /** Whether this break splits a dialogue block (needs MORE/CONT'D) */
    isDialogueSplit: boolean;
    /** Character name for CONT'D marker (empty if not a dialogue split) */
    characterName: string;
}

export interface PaginationResult {
    breaks: PaginationBreak[];
    totalLines: number;
    totalPages: number;
}

/* ─── Core: Split text into lines (BetterFountain's split_text) ─── */

/**
 * Split text into lines based on max characters per line.
 * Uses word-wrap: finds the last space within `max` characters,
 * exactly like BetterFountain's split_text function.
 */
function splitTextToLines(text: string, max: number): string[] {
    if (!text || text.length === 0) return [''];
    if (text.length <= max) return [text];

    const lines: string[] = [];
    let remaining = text;

    while (remaining.length > max) {
        // Find the last space within the max boundary
        let pointer = remaining.substring(0, max + 1).lastIndexOf(' ');
        if (pointer === -1 || pointer === 0) {
            pointer = max; // no space found — hard break
        }
        lines.push(remaining.substring(0, pointer));
        remaining = remaining.substring(pointer + 1);
    }

    if (remaining.length > 0) {
        lines.push(remaining);
    }

    return lines;
}

/* ─── Break Rules (BetterFountain's default_breaker) ─── */

interface LineInfo {
    elementIndex: number;   // index in the original elements array
    type: string;           // element type
    lineInElement: number;  // which line within this element (0-based)
    totalLinesInElement: number; // total lines this element wraps to
    text: string;           // the text of this specific line
}

/**
 * Find the next non-separator line after `lineIdx`.
 * BetterFountain's breaker skips empty/separator lines to find real content.
 */
function findNextContentLine(lineIdx: number, lines: LineInfo[]): LineInfo | null {
    for (let i = lineIdx + 1; i < lines.length; i++) {
        if (lines[i].type !== '_separator') return lines[i];
    }
    return null;
}

/**
 * Find the previous non-separator line before `lineIdx`.
 */
function findPrevContentLine(lineIdx: number, lines: LineInfo[]): LineInfo | null {
    for (let i = lineIdx - 1; i >= 0; i--) {
        if (lines[i].type !== '_separator') return lines[i];
    }
    return null;
}

/**
 * Check if it's OK to place a page break AFTER the line at `lineIdx`.
 * Returns true if breaking here is allowed.
 * Modeled after BetterFountain's default_breaker.
 * 
 * Key: Like BetterFountain, we look THROUGH separators to find the
 * real content tokens before and after the break point.
 */
function canBreakAfterLine(lineIdx: number, lines: LineInfo[]): boolean {
    if (lineIdx < 0 || lineIdx >= lines.length - 1) return true;

    const thisLine = lines[lineIdx];
    const thisType = thisLine.type;

    // For separators: look at the content context around them
    if (thisType === '_separator') {
        const prevContent = findPrevContentLine(lineIdx, lines);
        const nextContent = findNextContentLine(lineIdx, lines);
        if (!prevContent || !nextContent) return true;

        // Don't break in separator if next content is scene-heading's first line
        // and there's nothing after it on this page (orphan protection)
        // Actually, breaking before a scene heading IS fine — it starts on new page
        
        // Don't break in separator if it's between character and dialogue
        if (prevContent.type === 'character') return false;
        if (prevContent.type === 'parenthetical' &&
            (nextContent.type === 'dialogue' || nextContent.type === 'parenthetical')) return false;

        // Separators between independent blocks are fine to break at
        return true;
    }

    // Look through separators to find the real next content
    const nextContent = findNextContentLine(lineIdx, lines);
    const nextType = nextContent?.type || '';

    // Rule 1: NEVER break after a scene heading (orphan protection)
    if (thisType === 'scene-heading') return false;

    // Rule 2: NEVER break right before a transition
    if (nextType === 'transition') return false;

    // Rule 3: NEVER break after a character name
    if (thisType === 'character') return false;

    // Rule 4: NEVER break after a parenthetical if dialogue/parenthetical follows
    if (thisType === 'parenthetical' && (nextType === 'dialogue' || nextType === 'parenthetical')) {
        return false;
    }

    // Rule 5: Dialogue splitting
    if (thisType === 'dialogue' && (nextType === 'dialogue' || nextType === 'parenthetical')) {
        // Check if we're within the same dialogue block
        if (nextContent && thisLine.elementIndex === nextContent.elementIndex) {
            // Same element, multi-line dialogue — check if enough lines on each side
            const linesBeforeBreak = thisLine.lineInElement + 1;
            const linesAfterBreak = thisLine.totalLinesInElement - thisLine.lineInElement - 1;
            return linesBeforeBreak >= 2 && linesAfterBreak >= 2;
        }
        // Different dialogue elements but consecutive — allow break between them
        return true;
    }

    // Rule 6: Action block keeping (BetterFountain's action rules)
    if (thisType === 'action' && nextContent && nextContent.type === 'action' &&
        thisLine.elementIndex === nextContent.elementIndex) {
        // Same action element, multi-line
        const totalLines = thisLine.totalLinesInElement;
        const posInElement = thisLine.lineInElement;

        if (totalLines <= 3) {
            // Short action: only break after the last line
            return posInElement === totalLines - 1;
        }
        // Long action (4+): don't break after first or before last
        if (posInElement === 0) return false;                      // first line
        if (posInElement === totalLines - 2) return false;         // penultimate
        return true;
    }

    // Default: allow break
    return true;
}

/* ─── Main Pagination Function ─── */

/**
 * Paginate a screenplay using line-count math.
 * 
 * Takes an array of elements (type + text) from the Slate editor value.
 * Returns page break positions as element indices.
 * 
 * This is a PURE FUNCTION — no DOM access, completely zoom-independent.
 */
export function paginateScreenplay(
    elements: Array<{ type: string; text: string }>,
): PaginationResult {
    if (elements.length === 0) {
        return { breaks: [], totalLines: 0, totalPages: 1 };
    }

    // ── Step 1: Convert elements to individual lines ──
    const allLines: LineInfo[] = [];

    for (let i = 0; i < elements.length; i++) {
        const elem = elements[i];
        const type = elem.type;
        const maxChars = MAX_CHARS[type] || MAX_CHARS['action'];
        const text = elem.text || '';

        // Add separator lines (blank lines before this element)
        // IMPORTANT: Separators use the PREVIOUS element's index (i-1).
        // This way, breaking "after" a separator correctly means:
        // afterElementIndex = previous element → next element pushed to new page.
        if (i > 0) {
            const sepCount = SEPARATOR_LINES[type] ?? 1;
            for (let s = 0; s < sepCount; s++) {
                allLines.push({
                    elementIndex: i - 1,  // belongs to previous element's "tail"
                    type: '_separator',
                    lineInElement: -1,
                    totalLinesInElement: 0,
                    text: '',
                });
            }
        }

        // Split element text into wrapped lines
        const textLines = splitTextToLines(text, maxChars);

        for (let j = 0; j < textLines.length; j++) {
            allLines.push({
                elementIndex: i,
                type,
                lineInElement: j,
                totalLinesInElement: textLines.length,
                text: textLines[j],
            });
        }
    }

    // ── Step 2: Paginate using BetterFountain's break_lines algorithm ──
    const breaks: PaginationBreak[] = [];
    let lineCount = 0;
    let pageLineStart = 0;

    for (let i = 0; i < allLines.length; i++) {
        lineCount++;

        // Check if we've exceeded the page capacity
        if (lineCount > LINES_PER_PAGE && i < allLines.length - 1) {
            // Walk backward to find a valid break point
            let breakAt = i;
            const minBreak = Math.max(pageLineStart, i - 20); // don't search too far back

            while (breakAt > minBreak && !canBreakAfterLine(breakAt, allLines)) {
                breakAt--;
            }

            // If no valid break found, force break at current position
            if (breakAt <= minBreak && !canBreakAfterLine(breakAt, allLines)) {
                breakAt = i;
            }

            // Determine if this is a dialogue split
            const breakLine = allLines[breakAt];
            const nextLine = allLines[breakAt + 1];
            let isDialogueSplit = false;
            let characterName = '';

            if (breakLine && nextLine &&
                breakLine.type === 'dialogue' &&
                (nextLine.type === 'dialogue' || nextLine.type === 'parenthetical')) {
                isDialogueSplit = true;
                // Find the character name by walking backward
                for (let k = breakAt; k >= 0; k--) {
                    if (allLines[k].type === 'character') {
                        characterName = allLines[k].text.trim();
                        break;
                    }
                    // Don't search past a different element block
                    if (allLines[k].type !== 'dialogue' &&
                        allLines[k].type !== 'parenthetical' &&
                        allLines[k].type !== '_separator') {
                        break;
                    }
                }
            }

            // Record the break using the ELEMENT index (not line index)
            const afterElemIdx = allLines[breakAt].elementIndex;

            breaks.push({
                afterElementIndex: afterElemIdx,
                linesOnPage: breakAt - pageLineStart + 1,
                isDialogueSplit,
                characterName,
            });

            // Reset for next page — account for lines we "moved" to next page
            // Lines after breakAt go to the next page
            pageLineStart = breakAt + 1;
            lineCount = i - breakAt; // lines already consumed on new page
        }
    }

    return {
        breaks,
        totalLines: allLines.length,
        totalPages: breaks.length + 1,
    };
}

/* ─── Utility: Calculate Y position for a page break ───
   Given a break's afterElementIndex and the element line counts,
   calculate where the gap should be positioned in pixels. */

export function calculateBreakYPosition(
    _breakInfo: PaginationBreak,
    pageIndex: number, // 0-based page number
    gapHeight: number,  // visual gap between pages
): number {
    // Each page is TOP_MARGIN + content + BOTTOM_MARGIN + gap
    // First page content starts at TOP_MARGIN
    // Break position = end of page's content area + bottom margin
    const fullPageSlot = PAGE_HEIGHT_PX + gapHeight;
    return TOP_MARGIN_PX + (LINES_PER_PAGE * LINE_HEIGHT_PX) + (pageIndex * fullPageSlot);
}
