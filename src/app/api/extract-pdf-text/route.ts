/* ─── API Route: /api/extract-pdf-text ─── */
/* Smart PDF screenplay extractor. Uses text positioning (x-coordinates)
   from the PDF to classify lines as scene headings, character names,
   dialogue, parentheticals, transitions, and action — preserving the
   screenplay structure that a naive text dump would lose.
   Uses `unpdf` which bundles a serverless-compatible PDF.js build. */

import { NextRequest, NextResponse } from 'next/server';
import { rateLimit, requestUserKey } from '@/lib/rate-limit';
import { getDocumentProxy } from 'unpdf';
import { normalizeCharacterName } from '@/lib/screenplay-utils';
import { isPageMark } from '@/lib/screenplay-model';

export const runtime = 'nodejs';

/* ═══════════════════════════════════════════════════════════════
   SCREENPLAY LAYOUT CONSTANTS (in PDF points, 72pt = 1 inch)
   Standard US Letter = 612pt wide, 792pt tall
   These ranges are based on Final Draft / Highland / WriterSolo output.
   ═══════════════════════════════════════════════════════════════ */

// Scene headings and action sit at the left margin
const LEFT_MARGIN_MAX = 120;      // 0–120pt from left edge
// Dialogue is indented ~2–2.5"
const DIALOGUE_X_MIN = 130;
// Parenthetical is slightly more indented than dialogue
const PAREN_X_MIN = 200;
const PAREN_X_MAX = 260;
// Character names are centered ~3.5" from left
const CHARACTER_X_MIN = 230;
const CHARACTER_X_MAX = 320;
// Transitions are right-aligned ~5.5"+
const TRANSITION_X_MIN = 370;

// Line grouping tolerance (PDF y-coords, in points)
const Y_LINE_TOLERANCE = 3;

/* ═══════════════════════════════════════════════════════════════ */

interface PositionedLine {
    x: number;
    y: number;
    text: string;
    pageNum: number;
}

type ElementType = 'scene-heading' | 'action' | 'character' | 'dialogue' | 'parenthetical' | 'transition';

interface ClassifiedLine {
    type: ElementType;
    text: string;
    /** Authored break before this line (large vertical gap / page turn) —
     *  the reflow pass never joins across it. */
    brk?: boolean;
}

const SCENE_HEADING_RE = /^(int\.|ext\.|int\.\/ext\.|i\/e\.|int |ext )/i;
const TRANSITION_RE = /to:$|^fade in:|^fade out\.|^fade to black\./i;
const COMMON_TRANSITIONS = new Set([
    'CUT TO:', 'SMASH CUT TO:', 'MATCH CUT TO:', 'JUMP CUT TO:',
    'DISSOLVE TO:', 'FADE IN:', 'FADE OUT.', 'FADE TO BLACK.',
    'WIPE TO:', 'TIME CUT:',
]);

function isAllCaps(text: string): boolean {
    const letters = text.replace(/[^a-zA-Z]/g, '');
    return letters.length > 1 && letters === letters.toUpperCase();
}

/**
 * Classify a line based on its x-position + text content.
 * Position gives us the primary signal; text patterns confirm.
 */
function classifyByPosition(line: PositionedLine, pageWidth: number): ElementType {
    const trimmed = line.text.trim();
    if (!trimmed) return 'action';

    // ── Text-based overrides (highest priority) ──
    if (SCENE_HEADING_RE.test(trimmed)) return 'scene-heading';

    const upper = trimmed.toUpperCase();
    if (COMMON_TRANSITIONS.has(upper) || TRANSITION_RE.test(trimmed)) return 'transition';

    if (trimmed.startsWith('(') && trimmed.endsWith(')')) return 'parenthetical';

    // ── Position-based classification ──
    // Normalize x to a 612pt-wide page for consistent ranges
    const scale = 612 / Math.max(pageWidth, 1);
    const nx = line.x * scale;

    // Right-aligned = transition
    if (nx >= TRANSITION_X_MIN && isAllCaps(trimmed)) return 'transition';

    // Far-centered + ALL CAPS = character name
    if (nx >= CHARACTER_X_MIN && nx <= CHARACTER_X_MAX && isAllCaps(trimmed)) return 'character';

    // Character range but mixed case → could be centered dialogue-like
    // Check slightly wider range for character names (some PDFs vary)
    if (nx >= CHARACTER_X_MIN - 20 && isAllCaps(trimmed) && trimmed.length < 40) return 'character';

    // Parenthetical range + starts with paren
    if (nx >= PAREN_X_MIN && nx <= PAREN_X_MAX && trimmed.startsWith('(')) return 'parenthetical';

    // Dialogue range (between left margin and character position)
    if (nx >= DIALOGUE_X_MIN && nx < CHARACTER_X_MIN) return 'dialogue';

    // Left margin = action or scene heading (scene heading already caught above)
    if (nx < LEFT_MARGIN_MAX) return 'action';

    // Fallback: if indented and not caps, likely dialogue
    if (nx >= DIALOGUE_X_MIN && !isAllCaps(trimmed)) return 'dialogue';

    return 'action';
}

/* ═══════════════════════════════════════════════════════════════
   POST-EXTRACTION CLEANUP
   Fixes common PDF artifacts before classification.
   ═══════════════════════════════════════════════════════════════ */

/**
 * Fix 1: Strip page numbers, CONTINUED markers, and repeating headers/footers.
 * PDFs repeat page numbers, script titles, and draft dates on every page.
 */
const PAGE_ARTIFACT_RE = /^\d{1,4}\.?$/;      // standalone page number: "14." or "14"
const CONTINUED_RE = /^\(?CONTINUED\)?:?$/i;   // (CONTINUED) or CONTINUED:
const MORE_RE = /^\(MORE\)$/i;                 // (MORE) at bottom of page

function stripPageArtifacts(lines: PositionedLine[]): PositionedLine[] {
    // Compute page y-ranges to identify top/bottom zones
    const pageYRanges = new Map<number, { min: number; max: number }>();
    for (const line of lines) {
        if (!line.text.trim()) continue;
        const range = pageYRanges.get(line.pageNum) || { min: Infinity, max: -Infinity };
        range.min = Math.min(range.min, line.y);
        range.max = Math.max(range.max, line.y);
        pageYRanges.set(line.pageNum, range);
    }

    // Only consider text in the TOP 10% or BOTTOM 10% of a page as potential headers/footers
    function isPageEdge(line: PositionedLine): boolean {
        const range = pageYRanges.get(line.pageNum);
        if (!range) return false;
        const pageHeight = range.max - range.min;
        if (pageHeight < 50) return false; // too small to determine
        const edgeZone = pageHeight * 0.10;
        return (line.y >= range.max - edgeZone) || (line.y <= range.min + edgeZone);
    }

    // First pass: detect repeating lines at page edges (headers/footers)
    const edgeLineFreq = new Map<string, Set<number>>();
    for (const line of lines) {
        const key = line.text.trim().toLowerCase();
        if (!key || key.length > 60) continue;
        if (!isPageEdge(line)) continue; // ONLY consider edge text
        if (isAllCaps(line.text.trim())) continue; // NEVER strip ALL CAPS (character names)
        if (SCENE_HEADING_RE.test(line.text.trim())) continue; // NEVER strip scene headings
        if (!edgeLineFreq.has(key)) edgeLineFreq.set(key, new Set());
        edgeLineFreq.get(key)!.add(line.pageNum);
    }
    const totalPages = new Set(lines.map(l => l.pageNum)).size;
    const headerFooterTexts = new Set<string>();
    for (const [key, pageSet] of edgeLineFreq) {
        if (pageSet.size >= Math.max(2, totalPages * 0.5) && key.length < 50) {
            headerFooterTexts.add(key);
        }
    }

    return lines.filter(line => {
        const t = line.text.trim();
        if (!t) return true; // keep blanks
        if (isPageMark(t)) return false;   // "14.", "2.2." (a page number drawn twice), (CONTINUED), (MORE)…
        if (headerFooterTexts.has(t.toLowerCase()) && isPageEdge(line)) return false;
        return true;
    });
}

/**
 * Fix 2: Join wrapped lines that have the same x-position and are
 * separated by exactly one normal line-height. PDF.js splits long
 * action/dialogue into multiple positioned lines when text wraps.
 * 
 * CRITICAL: Never join lines that look like character names (ALL CAPS,
 * short, centered) — those are screenplay element boundaries, not wraps.
 */
function joinWrappedLines(lines: PositionedLine[]): PositionedLine[] {
    if (lines.length < 2) return lines;

    // Compute median line spacing within each page to detect wraps
    const spacings: number[] = [];
    for (let i = 1; i < lines.length; i++) {
        if (lines[i].pageNum !== lines[i-1].pageNum) continue;
        const gap = Math.abs(lines[i-1].y - lines[i].y); // PDF y descends on page
        if (gap > 0 && gap < 30) spacings.push(gap);
    }
    spacings.sort((a, b) => a - b);
    const medianSpacing = spacings[Math.floor(spacings.length / 2)] || 12;
    const wrapThreshold = medianSpacing * 1.3; // lines closer than 1.3x median = wrapped

    const result: PositionedLine[] = [lines[0]];
    for (let i = 1; i < lines.length; i++) {
        const prev = result[result.length - 1];
        const curr = lines[i];

        const prevTrimmed = prev.text.trim();
        const currTrimmed = curr.text.trim();

        // ── Guards: NEVER join these ──

        // Guard 1: Never join ALL CAPS short text — it's almost certainly a character name
        const currIsAllCaps = isAllCaps(currTrimmed) && currTrimmed.length < 40;
        const prevIsAllCaps = isAllCaps(prevTrimmed) && prevTrimmed.length < 40;
        if (currIsAllCaps || prevIsAllCaps) {
            result.push(curr);
            continue;
        }

        // Guard 2: Never join if one line looks like a scene heading
        if (SCENE_HEADING_RE.test(currTrimmed) || SCENE_HEADING_RE.test(prevTrimmed)) {
            result.push(curr);
            continue;
        }

        // Guard 3: Never join lines with significantly different x-positions
        // (Action at x~80, character at x~250 — these are different elements)
        const sameXRange = Math.abs(prev.x - curr.x) < 15;

        // ── Wrap detection ──
        const samePage = prev.pageNum === curr.pageNum;
        const yGap = Math.abs(prev.y - curr.y);
        const isWrap = samePage && sameXRange && yGap > 0 && yGap <= wrapThreshold;

        if (isWrap && prevTrimmed && currTrimmed) {
            // Join: append with a space
            result[result.length - 1] = {
                ...prev,
                text: prev.text.trimEnd() + ' ' + curr.text.trimStart(),
            };
        } else {
            result.push(curr);
        }
    }
    return result;
}

/**
 * Post-process: fix character→dialogue sequences.
 * A character line should always be followed by dialogue or parenthetical.
 */
/* ═══════════════════════════════════════════════════════════════
   NONSTANDARD SCREENPLAY REPAIR
   LLM-authored screenplays put shot headings ("BLACK.", "WIDER")
   at the character-name x-position and let dialogue continuations
   fall back to the action margin. Position alone can't tell a shot
   heading from a cue — content can, deterministically:
   1. Learn real character names from suffixed cues ("WOMAN (V.O.)").
   2. Demote caps lines that aren't known names → action.
   3. Re-anchor dialogue: it must follow a cue. Beat-lines ("A beat.")
      keep a speech open; "..." / lowercase continuations rejoin it.
   Docs with no suffixed cues are left untouched (standard studio
   PDFs keep their position verdicts).
   ═══════════════════════════════════════════════════════════════ */

const CUE_SUFFIX_RE = /^(.+?)\s*\((?:V\.O\.|O\.S\.|CONT'D|VO|OS)\.?\)\s*$/i;
const SPEECH_BEAT_RE = /^(?:a |another )?beat\.?$/i;

function repairNonstandardCues(lines: ClassifiedLine[]): ClassifiedLine[] {
    // Pass 1: learn character names from suffixed cues
    const knownNames = new Set<string>();
    for (const l of lines) {
        if (l.type !== 'character') continue;
        const m = l.text.trim().match(CUE_SUFFIX_RE);
        if (m) knownNames.add(m[1].trim().toUpperCase());
    }
    // No evidence → don't touch the document (ponytail: this repair
    // only handles suffix-cue docs; extend when a real doc without
    // V.O./O.S. cues arrives and misparses)
    if (knownNames.size === 0) return lines;

    const isCue = (text: string) => {
        const t = text.trim();
        return CUE_SUFFIX_RE.test(t) || knownNames.has(t.toUpperCase());
    };

    // Pass 2: demote fake cues (shot headings) to action
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].type === 'character' && !isCue(lines[i].text)) {
            lines[i] = { ...lines[i], type: 'action' };
        }
    }

    // Pass 2b: rejoin wrapped scene headings ("EXT. COUNTRY ROAD —" /
    // "SUNSET" on the next line) — the time-of-day belongs to the heading.
    for (let i = 0; i < lines.length - 1; i++) {
        if (lines[i].type !== 'scene-heading') continue;
        const t = lines[i].text.trim();
        const next = lines[i + 1].text.trim();
        if (/[—–-]\s*$/.test(t) && next && next.length < 20 && next === next.toUpperCase()) {
            lines[i] = { ...lines[i], text: `${t} ${next}` };
            lines.splice(i + 1, 1);
        }
    }

    // Pass 3: dialogue must belong to a speech block
    let inSpeech = false;
    for (let i = 0; i < lines.length; i++) {
        const t = lines[i].text.trim();
        if (!t) continue;
        switch (lines[i].type) {
            case 'character':
                inSpeech = true;
                break;
            case 'parenthetical':
                break; // stays inside the speech
            case 'dialogue':
                if (!inSpeech) lines[i] = { ...lines[i], type: 'action' };
                break;
            case 'action':
                if (inSpeech && SPEECH_BEAT_RE.test(t)) break; // beat keeps speech open
                if (inSpeech && (t.startsWith('...') || /^[a-z]/.test(t))) {
                    // Continuation written at the wrong margin
                    lines[i] = { ...lines[i], type: 'dialogue' };
                    break;
                }
                inSpeech = false;
                break;
            default:
                inSpeech = false;
        }
    }

    // Pass 4: reflow one-sentence-per-line action into paragraphs
    // (owner, 07-12: "it should read like paragraphs"). ALL-CAPS
    // action lines (shot subheadings — "WIDER", "BLACK.") keep their
    // own line; runs of regular action lines join into one paragraph.
    // Breaks: at authored gaps (line.brk) and at MAX_PARA_LINES —
    // a scene written as one unbroken sentence stream must not become
    // a wall of text (owner: the finale was "really hard to read").
    // ponytail: 4-line cap is a readability heuristic, tune by eye.
    const MAX_PARA_LINES = 4;
    const merged: ClassifiedLine[] = [];
    let joinedCount = 0;
    for (const line of lines) {
        const t = line.text.trim();
        const prev = merged[merged.length - 1];
        const joinable =
            line.type === 'action' && t && !isAllCaps(t) && !line.brk &&
            joinedCount < MAX_PARA_LINES &&
            prev && prev.type === 'action' && prev.text.trim() && !isAllCaps(prev.text.trim());
        if (joinable) {
            prev.text = `${prev.text.trim()} ${t}`;
            joinedCount++;
        } else {
            merged.push({ ...line });
            joinedCount = 1;
        }
    }
    return merged;
}

function postProcess(lines: ClassifiedLine[]): ClassifiedLine[] {
    for (let i = 0; i < lines.length; i++) {
        const curr = lines[i];
        if (!curr.text.trim()) continue;

        // After character, next non-blank line should be dialogue or parenthetical
        if (curr.type === 'character' && i + 1 < lines.length) {
            const next = lines[i + 1];
            if (next.text.trim() && next.type === 'action' && !isAllCaps(next.text.trim())) {
                lines[i + 1] = { ...next, type: 'dialogue' };
            }
        }

        // Parenthetical not preceded by character/dialogue → probably action
        if (curr.type === 'parenthetical') {
            const prevContent = findPrevContent(lines, i);
            if (prevContent && prevContent.type !== 'character' && prevContent.type !== 'dialogue') {
                lines[i] = { ...curr, type: 'action' };
            }
        }

        // Fix 5: Character lines must have dialogue nearby — but be generous
        // Only reclassify if no dialogue found within 5 lines (to account for blanks, parentheticals)
        if (curr.type === 'character') {
            let foundDialogue = false;
            for (let j = i + 1; j < Math.min(i + 5, lines.length); j++) {
                if (!lines[j].text.trim()) continue;
                if (lines[j].type === 'dialogue' || lines[j].type === 'parenthetical') {
                    foundDialogue = true;
                    break;
                }
                // If we hit another character name or scene heading, stop searching
                if (lines[j].type === 'character' || lines[j].type === 'scene-heading' || lines[j].type === 'transition') {
                    break;
                }
                // Don't break on action lines — dialogue might be just past them
            }
            if (!foundDialogue) {
                lines[i] = { ...curr, type: 'action' };
            }
        }
    }

    // Fix 3: Normalize character names — strip (CONT'D), (V.O.), (O.S.) etc.
    for (const line of lines) {
        if (line.type === 'character') {
            line.text = normalizeCharacterName(line.text);
        }
    }

    // Fix 4: Collapse consecutive blank lines to a single blank
    const collapsed: ClassifiedLine[] = [];
    let prevWasBlank = false;
    for (const line of lines) {
        const isBlank = !line.text.trim();
        if (isBlank && prevWasBlank) continue; // skip consecutive blanks
        collapsed.push(line);
        prevWasBlank = isBlank;
    }
    // Remove leading/trailing blanks
    while (collapsed.length > 0 && !collapsed[0].text.trim()) collapsed.shift();
    while (collapsed.length > 0 && !collapsed[collapsed.length - 1].text.trim()) collapsed.pop();

    return collapsed;
}

function findPrevContent(lines: ClassifiedLine[], from: number): ClassifiedLine | null {
    for (let i = from - 1; i >= 0; i--) {
        if (lines[i].text.trim()) return lines[i];
    }
    return null;
}

/**
 * POST /api/extract-pdf-text
 * Accepts: FormData with a 'file' field (PDF)
 * Returns: { text: string, pages: number, lines: ClassifiedLine[] }
 */
export async function POST(request: NextRequest) {
    // Per-user speed limit (security hardening 2026-11-27; generous — rate-limit.ts ROUTE_LIMITS)
    if ((await rateLimit(request, 'extract', requestUserKey(request))).limited) {
        return NextResponse.json({ error: 'Too many requests at once — wait a minute and try again.' }, { status: 429 });
    }
    try {
        const formData = await request.formData();
        const file = formData.get('file') as File | null;

        if (!file) {
            return NextResponse.json({ error: 'No file uploaded.' }, { status: 400 });
        }
        if (!file.name.toLowerCase().endsWith('.pdf')) {
            return NextResponse.json({ error: 'File must be a PDF.' }, { status: 400 });
        }
        const MAX_SIZE = 50 * 1024 * 1024;
        if (file.size > MAX_SIZE) {
            return NextResponse.json({ error: 'PDF too large (max 50MB).' }, { status: 400 });
        }

        const bytes = await file.arrayBuffer();
        const data = new Uint8Array(bytes);

        console.log(`[extract-pdf] Parsing ${file.name} (${(data.length / 1024).toFixed(0)}KB)`);
        const start = Date.now();

        // ── Step 1: Open the PDF and extract positioned text items ──
        const pdf = await getDocumentProxy(data);
        const allLines: PositionedLine[] = [];

        for (let p = 1; p <= pdf.numPages; p++) {
            const page = await pdf.getPage(p);
            const content = await page.getTextContent();

            // Group text items into lines by y-position
            const lineGroups = new Map<number, { x: number; texts: string[] }>();

            for (const item of content.items) {
                if (!('str' in item) || !item.str) continue;
                const textItem = item as { str: string; transform: number[]; hasEOL: boolean };
                const x = textItem.transform[4]; // horizontal position
                const y = textItem.transform[5]; // vertical position

                // Find or create a line group for this y-position
                let foundKey: number | null = null;
                for (const [key] of lineGroups) {
                    if (Math.abs(key - y) < Y_LINE_TOLERANCE) {
                        foundKey = key;
                        break;
                    }
                }

                if (foundKey !== null) {
                    const group = lineGroups.get(foundKey)!;
                    group.texts.push(textItem.str);
                    // Track leftmost x position
                    if (x < group.x) group.x = x;
                } else {
                    lineGroups.set(y, { x, texts: [textItem.str] });
                }
            }

            // Sort by y-position (top to bottom; PDF y increases upward, so sort descending)
            const sorted = [...lineGroups.entries()].sort((a, b) => b[0] - a[0]);

            for (const [y, group] of sorted) {
                const text = group.texts.join('');
                allLines.push({ x: group.x, y, text, pageNum: p });
            }
        }

        // ── Step 1.5: Clean up PDF artifacts ──
        const cleanedLines = joinWrappedLines(stripPageArtifacts(allLines));
        /** KLOTHO-B: page marks left out (the import's Bell says how many). */
        const pageMarks = allLines.filter((l) => isPageMark(l.text)).length;

        // ── Plain mode: return the document's true lines, skip screenplay
        //    classification AND wrap-joining (joinWrappedLines is a
        //    screenplay heuristic — on non-screenplay docs it glues
        //    headings to the line below, e.g. "BEAT 1 — The Noise" +
        //    "Purpose"). Used by the chat ingestion door. ──
        if (formData.get('mode') === 'plain') {
            // Only strip true page artifacts (page numbers, CONTINUED, MORE).
            // The repeating-edge-line header/footer heuristic in
            // stripPageArtifacts eats section labels that legitimately
            // repeat every page in non-screenplay docs ("Purpose", "Visual").
            const plainLines = allLines.filter((l) => {
                const t = l.text.trim();
                return !(PAGE_ARTIFACT_RE.test(t) || CONTINUED_RE.test(t) || MORE_RE.test(t));
            });
            console.log(`[extract-pdf] Plain mode: ${plainLines.length} lines in ${Date.now() - start}ms`);
            return NextResponse.json({
                text: plainLines.map((l) => l.text).join('\n'),
                pages: pdf.numPages,
            });
        }

        // ── Step 1.7: Title page (owner, 07-12) — if page 1 has no scene
        //    heading / FADE IN and few lines, it's a title page. Return it
        //    as data (title / writtenBy), keep it out of the script body.
        let titlePage: { title?: string; writtenBy?: string } | null = null;
        let bodyLines = cleanedLines;
        {
            const page1 = cleanedLines.filter(l => l.pageNum === 1 && l.text.trim());
            const isBody = (t: string) => SCENE_HEADING_RE.test(t) || /^fade in:/i.test(t);
            if (pdf.numPages > 1 && page1.length > 0 && page1.length <= 8
                && !page1.some(l => isBody(l.text.trim()))) {
                const texts = page1.map(l => l.text.trim());
                const wbIdx = texts.findIndex(t => /^written by\b/i.test(t));
                titlePage = {
                    title: texts.slice(0, wbIdx === -1 ? Math.min(2, texts.length) : wbIdx).join(' — '),
                    writtenBy: wbIdx !== -1
                        ? (texts[wbIdx].replace(/^written by:?\s*/i, '').trim() || texts[wbIdx + 1] || undefined)
                        : undefined,
                };
                bodyLines = cleanedLines.filter(l => l.pageNum !== 1);
            }
        }

        // ── Step 2: Classify each line using position + content ──
        const pageWidth = pdf.numPages > 0
            ? (await pdf.getPage(1)).getViewport({ scale: 1 }).width
            : 612;

        const classified: ClassifiedLine[] = bodyLines.map(line => ({
            type: classifyByPosition(line, pageWidth),
            text: line.text,
        }));

        // Annotate authored breaks for the reflow pass: a vertical gap
        // clearly larger than the page's normal line spacing (or a page
        // turn) means the writer left air there.
        {
            const gapsByPage = new Map<number, number[]>();
            for (let i = 1; i < bodyLines.length; i++) {
                if (bodyLines[i].pageNum !== bodyLines[i - 1].pageNum) continue;
                const gap = Math.abs(bodyLines[i - 1].y - bodyLines[i].y);
                if (gap > 0 && gap < 100) {
                    if (!gapsByPage.has(bodyLines[i].pageNum)) gapsByPage.set(bodyLines[i].pageNum, []);
                    gapsByPage.get(bodyLines[i].pageNum)!.push(gap);
                }
            }
            const medianByPage = new Map<number, number>();
            for (const [p, gaps] of gapsByPage) {
                gaps.sort((a, b) => a - b);
                medianByPage.set(p, gaps[Math.floor(gaps.length / 2)] || 12);
            }
            for (let i = 1; i < bodyLines.length; i++) {
                if (bodyLines[i].pageNum !== bodyLines[i - 1].pageNum) {
                    classified[i].brk = true;
                    continue;
                }
                const med = medianByPage.get(bodyLines[i].pageNum) ?? 12;
                if (Math.abs(bodyLines[i - 1].y - bodyLines[i].y) > med * 1.4) {
                    classified[i].brk = true;
                }
            }
        }

        // ── Step 2.5: Repair nonstandard (LLM-authored) screenplay layouts ──
        const repaired = repairNonstandardCues(classified);

        // ── Step 3: Post-process for cleanup (character/dialogue validation, name normalization, blank collapse) ──
        const finalLines = postProcess(repaired);

        // ── Step 4: Build formatted text output (with proper indentation) ──
        const formattedLines: string[] = [];
        for (const line of finalLines) {
            const t = line.text.trim();
            if (!t) {
                formattedLines.push('');
                continue;
            }
            // Preserve screenplay text layout for the parser
            switch (line.type) {
                case 'scene-heading':
                    formattedLines.push(t.toUpperCase());
                    break;
                case 'character':
                    formattedLines.push('                         ' + t.toUpperCase());
                    break;
                case 'dialogue':
                    formattedLines.push('          ' + t);
                    break;
                case 'parenthetical':
                    formattedLines.push('               ' + t);
                    break;
                case 'transition':
                    formattedLines.push('                                           ' + t.toUpperCase());
                    break;
                default:
                    formattedLines.push(t);
            }
        }

        const elapsed = ((Date.now() - start) / 1000).toFixed(1);
        console.log(`[extract-pdf] Extracted ${pdf.numPages} pages, ${allLines.length} raw → ${cleanedLines.length} cleaned → ${finalLines.length} final lines in ${elapsed}s`);
        console.log(`[extract-pdf] Breakdown: ${finalLines.filter(l => l.type === 'scene-heading').length} headings, ${finalLines.filter(l => l.type === 'character').length} characters, ${finalLines.filter(l => l.type === 'dialogue').length} dialogue`);

        await pdf.destroy();

        return NextResponse.json({
            text: formattedLines.join('\n'),
            pages: pdf.numPages,
            lines: finalLines,
            titlePage,
            pageMarks,
        });
    } catch (error) {
        console.error('[extract-pdf] Error:', error);
        return NextResponse.json(
            { error: 'Failed to extract text from PDF. The file may be corrupted or image-only.' },
            { status: 500 },
        );
    }
}
