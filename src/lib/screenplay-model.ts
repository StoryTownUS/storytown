/* ═══════════════════════════════════════════════════════════════
   Story Town — Screenplay Model
   Canonical types, heuristic parser, and serializers.
   The ScreenplayLine[] array is the single source of truth.
   ═══════════════════════════════════════════════════════════════ */

/* ─── Types ─── */

export type ScreenplayElement =
    | 'scene-heading'
    | 'action'
    | 'character'
    | 'dialogue'
    | 'parenthetical'
    | 'transition'
    | 'sfx'
    | 'narration'
    | 'visual-description';

export interface ScreenplayLine {
    id: string;
    type: ScreenplayElement;
    text: string;
}

/* ─── ID Generator ─── */

let _lineIdCounter = 0;

export function nextLineId(): string {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return `spl-${crypto.randomUUID().slice(0, 12)}`;
    }
    return `spl-${Date.now()}-${++_lineIdCounter}-${Math.random().toString(36).slice(2, 6)}`;
}

/* ─── Element Labels ─── */

export const ELEMENT_LABELS: Record<ScreenplayElement, string> = {
    'scene-heading': 'Scene Heading',
    'action': 'Action',
    'character': 'Character',
    'dialogue': 'Dialogue',
    'parenthetical': 'Parenthetical',
    'transition': 'Transition',
    'sfx': 'SFX',
    'narration': 'Narration',
    'visual-description': 'Visual',
};

/* ─── Element Cycling (Tab) ─── */

export const ELEMENT_CYCLE: readonly ScreenplayElement[] = [
    'scene-heading', 'action', 'character', 'dialogue', 'parenthetical', 'transition', 'sfx',
];

/* ─── Contextual next element (Enter) ─── */

export const NEXT_ELEMENT: Record<ScreenplayElement, ScreenplayElement> = {
    'scene-heading': 'action',
    'action': 'action',
    'character': 'dialogue',
    'dialogue': 'character',
    'parenthetical': 'dialogue',
    'transition': 'scene-heading',
    'sfx': 'action',
    'narration': 'visual-description',
    'visual-description': 'narration',
};

/* ─── Smart Backspace revert ─── */

export const PREV_ELEMENT: Record<ScreenplayElement, ScreenplayElement> = {
    'scene-heading': 'action',
    'action': 'scene-heading',
    'character': 'action',
    'dialogue': 'character',
    'parenthetical': 'dialogue',
    'transition': 'action',
    'sfx': 'action',
    'narration': 'narration',
    'visual-description': 'narration',
};

/* ─── Auto-uppercase elements ─── */

export const UPPERCASE_ELEMENTS = new Set<ScreenplayElement>([
    'scene-heading', 'character', 'transition', 'sfx',
]);

/* ═══════════════════════════════════════════════════════════════
   DETECTION PATTERNS
   ═══════════════════════════════════════════════════════════════ */

const SCENE_HEADING_RE = /^(int\.|ext\.|int\.\/ext\.|i\/e\.|int |ext |interior\.|exterior\.|interior\/exterior\.|interior |exterior )/i;
const TRANSITION_RE = /to:$|^fade in:|^fade out\.|^fade to black\./i;
const COMMON_TRANSITIONS = new Set([
    'CUT TO:', 'SMASH CUT TO:', 'MATCH CUT TO:', 'JUMP CUT TO:',
    'DISSOLVE TO:', 'FADE IN:', 'FADE OUT.', 'FADE TO BLACK.',
    'WIPE TO:', 'TIME CUT:',
    // Mid-scene transitions and black screen directions
    'OVER BLACK:', 'OVER BLACK', 'OVER BLACK -', 'OVER BLACK –',
    'BLACK.', 'BLACK', 'TITLE OVER BLACK:', 'TITLE OVER BLACK',
    'FADE UP FROM BLACK:', 'FADE UP FROM BLACK.',
    'FADE IN FROM BLACK:', 'FADE IN FROM BLACK.',
]);

/* ═══════════════════════════════════════════════════════════════
   EDITING-TIME DETECTION
   Called on every keystroke. Lightweight, no surprises.
   ═══════════════════════════════════════════════════════════════ */

/** Detect element type from text during live editing — returns new type or null */
export function inferLineTypeDuringEdit(
    text: string,
    currentType: ScreenplayElement,
): ScreenplayElement | null {
    const trimmed = text.trim();
    if (!trimmed) return null;

    // Scene heading: INT. / EXT.
    if (SCENE_HEADING_RE.test(trimmed) && currentType !== 'scene-heading') {
        return 'scene-heading';
    }

    // Transition
    if (currentType !== 'transition') {
        const upper = trimmed.toUpperCase();
        if (TRANSITION_RE.test(trimmed) || COMMON_TRANSITIONS.has(upper)) {
            return 'transition';
        }
    }

    // SFX: starts with SFX:
    if (/^SFX:/i.test(trimmed) && currentType !== 'sfx') {
        return 'sfx';
    }

    // Parenthetical: starts with ( while in dialogue
    if (trimmed.startsWith('(') && currentType === 'dialogue') {
        return 'parenthetical';
    }

    // If user cleared a scene-heading prefix, revert to action
    if (currentType === 'scene-heading' && !SCENE_HEADING_RE.test(trimmed) && trimmed.length > 0 && trimmed.length <= 3) {
        return 'action';
    }

    return null;
}

/* ═══════════════════════════════════════════════════════════════
   IMPORT PARSER — parseScreenplayTextToLines(text)
   One-time deterministic parse. After this, the line model is
   authoritative. THIS FUNCTION IS NEVER CALLED AGAIN ON THE
   SAME DOCUMENT ONCE THE USER STARTS EDITING.
   ═══════════════════════════════════════════════════════════════ */

/**
 * Parse raw screenplay text into typed ScreenplayLine[].
 *
 * Heuristic strategy:
 * 1. Scene headings: INT./EXT. prefix
 * 2. Transitions: CUT TO:, FADE IN:, etc.
 * 3. Character names: ALL CAPS line (no period) followed by non-caps
 * 4. Dialogue: non-caps line immediately after a character line
 * 5. Parentheticals: (text) after character/dialogue
 * 6. Default fallback: action
 *
 * Preserves original text faithfully — no beautification.
 */
export function parseScreenplayTextToLines(text: string): ScreenplayLine[] {
    if (!text || !text.trim()) {
        return [{ id: nextLineId(), type: 'action', text: '' }];
    }

    // Defensive normalization: strip markdown bold (**...**) wrapping that LLM
    // outputs include around scene headings, titles, and character cues.
    // Without this, "**EXT. BAKERY — MORNING**" fails the SCENE_HEADING_RE regex
    // and collapses all downstream scene/shot detection.
    text = text.replace(/\*\*(.+?)\*\*/g, '$1');

    const rawLines = text.split('\n');
    const result: ScreenplayLine[] = [];
    const rawIndices: number[] = []; // track original line index for blank-line detection

    for (let i = 0; i < rawLines.length; i++) {
        const raw = rawLines[i];
        const trimmed = raw.trim();

        // Blank line — skip entirely. CSS padding between element types
        // already provides the correct inter-element spacing.
        if (!trimmed) {
            continue;
        }

        const type = classifyLine(trimmed, rawLines, i);
        result.push({ id: nextLineId(), type, text: raw });
        rawIndices.push(i);
    }

    // Helper: check if there was a blank line in the original text between
    // two consecutive result entries. Since blank lines are stripped during
    // parse, we must use rawIndices to check the original gap.
    const hadBlankBefore = (resultIdx: number): boolean => {
        if (resultIdx <= 0 || resultIdx >= rawIndices.length) return false;
        return rawIndices[resultIdx] - rawIndices[resultIdx - 1] > 1;
    };

    // Action verb pattern — lines that describe physical action (Name/Pronoun + action verb)
    // Used by BOTH post-passes to prevent reclassifying action as dialogue.
    const ACTION_VERB_PATTERN = /^[A-Z][a-z]+(?:'s)?\s+(?:leans|turns|walks|stands|sits|steps|looks|moves|reaches|picks|puts|takes|gives|holds|grabs|opens|closes|runs|pauses|stops|nods|shakes|smiles|laughs|sighs|frowns|gestures|points|waves|crouches|rises|crosses|enters|exits|approaches|retreats|stumbles|glances|stares|watches|gazes|peers|pulls|pushes|lifts|drops|sets|places|adjusts|straightens|brushes|wipes|stretches|kneels|bends|scratches|rubs|taps|drums|snaps|clenches|unclenches|squeezes|releases|catches|throws|tosses|flips|rolls|slides|shifts|spins|swings|rocks|sways|bounces|jumps|springs|ducks|dodges|lunges|charges|slams|kicks|punches|strikes|blocks|deflects|grips|clutches|cradles|hugs|embraces|kisses|yanks|flies|spots|hops|speeds|clings|freezes|screams|shouts|yells|whispers|mutters|gasps|chuckles|cries|whimpers|sobs|trembles|shivers|flinches|winces|recoils|bolts|darts|dashes|races|rushes|hurries|scrambles|crawls|creeps|sneaks|tiptoes|marches|strides|limps|staggers|stumbles|collapses|falls|lands|faces|ignores|glares|paces|buries|digs|confronts|accuses|denies|hurls|climbs|descends|toss|grabs|shoots|storms|snaps|rips)/;

    // Post-pass 1: fix dialogue/character sequences
    // A character line should be followed by dialogue or parenthetical.
    // BUG 5 FIX: Continue scanning for multi-line dialogue (not just first line).
    for (let i = 0; i < result.length; i++) {
        if (result[i].type === 'character') {
            let foundDialogue = false;
            for (let j = i + 1; j < result.length; j++) {
                const next = result[j];
                const nextTrimmed = next.text.trim();
                // Blank line gap in original text = end of dialogue block
                if (hadBlankBefore(j) && foundDialogue) break;
                if (!nextTrimmed) {
                    if (foundDialogue) break;
                    continue;
                }
                // Skip parentheticals (already correctly typed)
                if (next.type === 'parenthetical') continue;
                // If it's a parenthetical that wasn't caught
                if (nextTrimmed.startsWith('(') && nextTrimmed.endsWith(')')) {
                    result[j] = { ...next, type: 'parenthetical' };
                    continue;
                }
                // ALL CAPS = next character name or heading — stop
                if (isAllCaps(nextTrimmed) || SCENE_HEADING_RE.test(nextTrimmed)) break;
                // Action description = stop dialogue block
                if (ACTION_VERB_PATTERN.test(nextTrimmed)) break;
                // Scene description heuristic = stop dialogue block
                if (looksLikeActionDescription(nextTrimmed)) break;
                // Non-caps line = dialogue
                if (next.type === 'action') {
                    result[j] = { ...next, type: 'dialogue' };
                    foundDialogue = true;
                    continue;
                }
                // Already dialogue — keep going
                if (next.type === 'dialogue') {
                    foundDialogue = true;
                    continue;
                }
                break;
            }
        }
    }

    // Post-pass 2: dialogue continuation — if the IMMEDIATELY previous line
    // is dialogue or parenthetical (no blank line gap), and this line is not
    // ALL CAPS / heading / transition, it's the same character continuing to speak.
    //
    // FIX: Previous implementation checked result[] for blank-text entries,
    // but blank lines are stripped during initial parse so the check was dead code.
    // Now we use rawIndices to check the ORIGINAL text for blank-line gaps.

    for (let i = 0; i < result.length; i++) {
        if (result[i].type === 'action' && result[i].text.trim()) {
            const trimmed = result[i].text.trim();
            if (isAllCaps(trimmed) || SCENE_HEADING_RE.test(trimmed) || COMMON_TRANSITIONS.has(trimmed.toUpperCase())) continue;
            // Don't reclassify if this looks like an action description
            if (ACTION_VERB_PATTERN.test(trimmed)) continue;

            // FIX: Use rawIndices to detect blank-line gaps in the original text.
            // If there was a blank line between this entry and the previous one,
            // the dialogue block is OVER — keep as action.
            if (hadBlankBefore(i)) continue;

            // Simple heuristic guard: lines that look like scene description
            // (articles, pronouns, environmental) → stay as action
            if (looksLikeActionDescription(trimmed)) continue;

            // Length guard: dialogue continuation lines are short.
            // Long lines (120+ chars) are almost always action paragraphs.
            if (trimmed.length >= 120) continue;

            // Only reclassify if immediately following dialogue/parenthetical
            if (i > 0 && (result[i - 1].type === 'dialogue' || result[i - 1].type === 'parenthetical')) {
                result[i] = { ...result[i], type: 'dialogue' };
            }
        }
    }

    // Post-pass 3: Action paragraph merge
    // Consecutive action lines with NO blank line between them in the original
    // text belong to the same paragraph. Merge them into a single action line
    // to prevent choppy single-sentence display.
    const merged: ScreenplayLine[] = [];
    for (let i = 0; i < result.length; i++) {
        const line = result[i];
        const prevMerged = merged.length > 0 ? merged[merged.length - 1] : null;

        if (
            prevMerged &&
            prevMerged.type === 'action' &&
            line.type === 'action' &&
            prevMerged.text.trim() &&
            line.text.trim() &&
            !hadBlankBefore(i)
        ) {
            // Merge: append to previous action line as a paragraph
            merged[merged.length - 1] = {
                ...prevMerged,
                text: prevMerged.text.trimEnd() + ' ' + line.text.trim(),
            };
        } else {
            merged.push({ ...line });
        }
    }

    // ── Spacing normalization ──
    // Strip ALL blank lines — CSS handles inter-element spacing via padding-top.
    // Also strip redundant CUT TO: before scene headings.
    const normalized = merged.filter(line => {
        if (!line.text.trim()) return false; // strip all blanks
        // Strip CUT TO: before scene headings
        if (line.type === 'transition' && line.text.trim().toUpperCase() === 'CUT TO:') return false;
        return true;
    });

    // Strip FADE IN: from the beginning
    while (normalized.length > 0) {
        const text = normalized[0].text.trim().toUpperCase();
        if (text === 'FADE IN:' || text === 'FADE IN') {
            normalized.shift();
        } else {
            break;
        }
    }

    // Strip FADE OUT. / FADE TO BLACK. from the end
    while (normalized.length > 0) {
        const text = normalized[normalized.length - 1].text.trim().toUpperCase();
        if (text === 'FADE OUT.' || text === 'FADE OUT' || text === 'FADE TO BLACK.' || text === 'FADE TO BLACK') {
            normalized.pop();
        } else {
            break;
        }
    }

    return normalized;
}

/* ═══════════════════════════════════════════════════════════════
   CLEAN TEXT IN (owner 2026-11-16, script shelf R1/R2) — run ONCE where an imported file becomes lines
   (screenplay-import readLines, every format).
   ═══════════════════════════════════════════════════════════════ */

/** "EPISODE 1:", "ACT TWO", "PART III" … a title line that divides the script — never filmed. */
export const DIVIDER_LINE_RE = /^\s*(EPISODE|ACT|PART|CHAPTER|BOOK)\s+([0-9]+|[IVXLC]+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN)\b[^a-z]*$/;   // CAPS only: "Act two begins" is action
const SENTENCE_END_RE = /(?:[.!?…:]|--|—|-)["”'’)\]]*$/;
/** KLOTHO-B (owner 2026-11-17): a line that is ONLY a page mark — "2.", "2.2." (a PDF draws its page number twice),
 *  "14A.", "Page 3", "Page 3 of 9", "(CONTINUED)", "CONTINUED:", "(MORE)", a bare "(CONT'D)". Never a line, never read. */
export const PAGE_MARK_RE = /^\s*(?:(\d{1,4}[A-Z]?\.?)(?:\s*\1)*|page\s+\d{1,4}(?:\s+of\s+\d{1,4})?\.?|\(?\s*(?:continued|more|cont(?:'|’)?d\.?)\s*\)?:?)\s*$/i;
export const isPageMark = (text: string): boolean => !!text.trim() && PAGE_MARK_RE.test(text);
/** KLOTHO-B: an on-screen text cue (CAPS, ends with ":"): what follows is a TITLE — words on the screen, never a speaker,
 *  never a person, never read aloud (Film Rule −1: a title is never a shot). Group 1 = the cue, group 2 = words after it. */
export const TITLE_CUE_RE = /^\s*(ON[ -]?SCREEN|SUPER(?:IMPOSE)?|TITLE(?: CARD)?|MAIN TITLE|CHYRON|INSERT TEXT|TEXT ON SCREEN)\s*:\s*(.*)$/;
/** AD-FIX F4 (KR-17): the words after a title cue that pair it with a voice ("and VOICE OVER.", "+ V.O.", "with NARRATOR"). */
export const PAIRED_VOICE_RE = /^\s*(?:and|&|\+|with|plus)\s+(?:the\s+)?(?:VOICE[ -]?OVER|V\.\s?O\.?|NARRAT(?:OR|ION))\s*\.?\s*$/i;
/** A cleaned screenplay title line (`cleanImportedLines` makes it a 'transition'). */
export const isTitleLine = (l: Pick<ScreenplayLine, 'type' | 'text'>): boolean => l.type === 'transition' && TITLE_CUE_RE.test(l.text);

/** More "(" than ")" — the line stops inside a bracket. */
const unclosedBracket = (s: string) => (s.match(/\(/g)?.length ?? 0) > (s.match(/\)/g)?.length ?? 0);

/**
 * Imported lines, cleaned: a divider title ("EPISODE 2:") becomes a 'transition' (non-filmable — beat-extractor's
 * NON_FILMABLE_LINE_TYPES); a PDF line wrap is rejoined — an action / dialogue line that ends without
 * sentence-ending punctuation + the next action line (or the same speech's next dialogue line) that starts in lower
 * case = ONE line ("…while staring at" / "her wedding photo."); a line that stops INSIDE a bracket (more "(" than
 * ")") + the next action / dialogue line, whatever its first letter ("…for Bill.(she notices" / "Amanda) Mandy, …").
 * Never joins across a heading, a cue, a parenthetical or a divider; otherwise never a capitalised start. The joined line keeps the first line's id and type.
 * KLOTHO-B (owner 2026-11-17): a page mark (`isPageMark`) is dropped; an on-screen cue line ("ON SCREEN:", "SUPER:",
 * "TITLE CARD:"…) becomes ONE 'transition' title line with the words after it — a bare cue takes the next line, and
 * a fake cue the PDF parser made of it ("KLOTHEA BIO" + "Klotho First") joins whole: never a speaker, never a person.
 */
export function cleanImportedLines(lines: readonly ScreenplayLine[]): ScreenplayLine[] {
    const out: ScreenplayLine[] = [];
    /** KLOTHO-B: inside an on-screen title: 'cue' = the next line joins; 'speech' = after a fake cue ("KLOTHEA BIO"), its "dialogue" joins too. */
    let title: 'cue' | 'speech' | null = null;
    let titleLine: ScreenplayLine | null = null;
    /** AD-FIX F4 (KR-17): "ON SCREEN: and VOICE OVER." — the narrator's next words are shown AND spoken: the title line
     *  takes them as its on-screen words, the voice line stays as it is. Nothing dropped. */
    let paired: { line: ScreenplayLine; cue: string; words: string[] } | null = null;
    for (const raw of lines) {
        if (isPageMark(raw.text)) continue;   // KLOTHO-B: a page mark is never a line
        if (paired && raw.text.trim()) {
            if (raw.type === 'dialogue') {
                paired.words.push(raw.text.trim());
                paired.line.text = `${paired.cue}: ${paired.words.join(' ')}`;
            } else if (raw.type !== 'parenthetical' && !(raw.type === 'character' && !paired.words.length)) paired = null;
        }
        if (title && !raw.text.trim()) continue;
        if (title && titleLine && (title === 'cue' ? raw.type !== 'scene-heading' && raw.type !== 'transition' : raw.type === 'dialogue' || raw.type === 'parenthetical')) {
            titleLine.text = `${titleLine.text.trimEnd()} ${raw.text.trim()}`;
            title = raw.type === 'character' || title === 'speech' ? 'speech' : null;
            const joined = TITLE_CUE_RE.exec(titleLine.text);
            if (joined && PAIRED_VOICE_RE.test(joined[2])) { paired = { line: titleLine, cue: joined[1], words: [] }; title = null; }
            continue;
        }
        const cue = TITLE_CUE_RE.exec(raw.text);
        if (cue && raw.type !== 'scene-heading') {
            titleLine = { ...raw, type: 'transition' };
            out.push(titleLine);
            title = cue[2].trim() ? null : 'cue';   // a bare "ON SCREEN:" takes the next line
            if (PAIRED_VOICE_RE.test(cue[2])) paired = { line: titleLine, cue: cue[1], words: [] };
            continue;
        }
        title = null;
        const line = DIVIDER_LINE_RE.test(raw.text) && (raw.type === 'action' || raw.type === 'character')
            ? { ...raw, type: 'transition' as const } : { ...raw };
        const prev = out[out.length - 1];
        const t = line.text.trim();
        const flowing = !!prev && (prev.type === 'action' || prev.type === 'dialogue') && !!prev.text.trim();
        const wraps = flowing && (
            ((line.type === 'action' || (line.type === 'dialogue' && prev.type === 'dialogue')) && /^[a-z]/.test(t) && !SENTENCE_END_RE.test(prev.text.trim()))
            // a wrap INSIDE a bracket ("…for Bill.(she notices" / "Amanda) Mandy, …"): any first letter (live 2026-11-16)
            || ((line.type === 'action' || line.type === 'dialogue') && !!t && unclosedBracket(prev.text)));
        if (wraps) prev.text = `${prev.text.trimEnd()} ${t}`;
        else out.push(line);
    }
    return out;
}

/* ═══════════════════════════════════════════════════════════════
   FDX PARSER — parseFdxToLines(xmlString)
   Parses Final Draft .fdx files (XML) into ScreenplayLine[].
   FDX paragraph types map directly to our types — no guessing.
   Also works for Movie Magic files exported as .fdx.
   ═══════════════════════════════════════════════════════════════ */

/** Map FDX Paragraph Type → our ScreenplayElement type */
const FDX_TYPE_MAP: Record<string, ScreenplayElement> = {
    'Scene Heading': 'scene-heading',
    'Action': 'action',
    'Character': 'character',
    'Dialogue': 'dialogue',
    'Parenthetical': 'parenthetical',
    'Transition': 'transition',
    // Additional FDX types mapped to closest equivalent
    'General': 'action',
    'Shot': 'action',
    'Singing': 'dialogue',
    'Cast List': 'action',
    'Sound': 'sfx',
};

/**
 * Parse a Final Draft .fdx XML string into ScreenplayLine[].
 *
 * FDX structure:
 *   <FinalDraft ...>
 *     <Content>
 *       <Paragraph Type="Scene Heading">
 *         <Text>INT. KITCHEN – NIGHT</Text>
 *       </Paragraph>
 *       ...
 *     </Content>
 *   </FinalDraft>
 *
 * Each <Paragraph> becomes one ScreenplayLine.
 * Multiple <Text> children within one <Paragraph> are joined.
 * Empty paragraphs become blank action lines (preserving spacing).
 */
export function parseFdxToLines(xmlString: string): ScreenplayLine[] {
    const result: ScreenplayLine[] = [];

    // Extract all <Paragraph ...>...</Paragraph> blocks
    const paragraphRegex = /<Paragraph\b([^>]*)>([\s\S]*?)<\/Paragraph>/gi;
    let paragraphMatch: RegExpExecArray | null;

    while ((paragraphMatch = paragraphRegex.exec(xmlString)) !== null) {
        const attrs = paragraphMatch[1];
        const innerContent = paragraphMatch[2];

        // Extract Type attribute
        const typeMatch = attrs.match(/Type\s*=\s*"([^"]+)"/i);
        const fdxType = typeMatch ? typeMatch[1] : 'Action';

        // Map to our type
        const type: ScreenplayElement = FDX_TYPE_MAP[fdxType] || 'action';

        // Extract all <Text> content within this paragraph
        const textParts: string[] = [];
        const textRegex = /<Text[^>]*>([\s\S]*?)<\/Text>/gi;
        let textMatch: RegExpExecArray | null;

        while ((textMatch = textRegex.exec(innerContent)) !== null) {
            // Strip any inline XML tags (bold, italic markers)
            const clean = textMatch[1]
                .replace(/<[^>]+>/g, '')
                .replace(/&amp;/g, '&')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&quot;/g, '"')
                .replace(/&apos;/g, "'");
            textParts.push(clean);
        }

        const text = textParts.join('');

        // Empty paragraph = blank line — skip entirely.
        // CSS padding handles inter-element spacing.
        if (!text.trim() && textParts.length === 0) {
            continue;
        } else {
            result.push({ id: nextLineId(), type, text });
        }
    }

    // If no paragraphs found, the XML might be malformed
    if (result.length === 0) {
        return [{ id: nextLineId(), type: 'action', text: '' }];
    }

    // Post-process: fix mistyped transitions/scene-headings based on text content
    for (const line of result) {
        const trimmed = line.text.trim();
        if (!trimmed) continue;
        const upper = trimmed.toUpperCase();
        // Fix transitions that FDX tagged as General/Action
        if (line.type === 'action' && (TRANSITION_RE.test(trimmed) || COMMON_TRANSITIONS.has(upper))) {
            line.type = 'transition';
        }
        // Fix scene headings that FDX tagged as General/Action
        if (line.type === 'action' && SCENE_HEADING_RE.test(trimmed)) {
            line.type = 'scene-heading';
        }
    }

    return result;
}

/**
 * Detect the format of incoming screenplay content.
 * Returns 'fdx' for Final Draft XML, 'text' for plain text.
 */
export function detectScreenplayFormat(content: string): 'fdx' | 'text' {
    const trimmed = content.trim();
    // FDX files start with XML declaration or <FinalDraft tag
    if (
        trimmed.startsWith('<?xml') ||
        trimmed.startsWith('<FinalDraft') ||
        /<FinalDraft\b/i.test(trimmed.slice(0, 500))
    ) {
        return 'fdx';
    }
    return 'text';
}

/* ═══════════════════════════════════════════════════════════════
   PRE-IMPORT VALIDATION
   Checks screenplay content for issues BEFORE running the full
   pipeline. Returns warnings (non-blocking) and errors (blocking).
   ═══════════════════════════════════════════════════════════════ */

export type ValidationSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
    severity: ValidationSeverity;
    code: string;
    message: string;
}

export interface ValidationResult {
    valid: boolean;           // false if any errors
    issues: ValidationIssue[];
    stats: {
        lineCount: number;
        sceneHeadingCount: number;
        characterCount: number;
        dialogueLineCount: number;
        actionLineCount: number;
        estimatedPages: number;
    };
}

/**
 * Validate parsed screenplay lines before import.
 * Catches formatting problems, missing structure, and garbled input.
 * Returns warnings (import can proceed) and errors (import should stop).
 */
export function validateScreenplay(lines: ScreenplayLine[]): ValidationResult {
    const issues: ValidationIssue[] = [];

    // Count element types
    const sceneHeadings = lines.filter(l => l.type === 'scene-heading');
    const characters = new Set(
        lines.filter(l => l.type === 'character')
            .map(l => l.text.trim().toUpperCase().replace(/\s*\(CONT'?D?\)$/i, ''))
    );
    const dialogueLines = lines.filter(l => l.type === 'dialogue');
    const actionLines = lines.filter(l => l.type === 'action' && l.text.trim());
    const contentLines = lines.filter(l => l.text.trim());

    // Estimate pages (~56 lines per page in screenplay format)
    const estimatedPages = Math.max(1, Math.round(contentLines.length / 56 * 10) / 10);

    const stats = {
        lineCount: lines.length,
        sceneHeadingCount: sceneHeadings.length,
        characterCount: characters.size,
        dialogueLineCount: dialogueLines.length,
        actionLineCount: actionLines.length,
        estimatedPages,
    };

    // ── Check 1: Minimum content ──
    if (contentLines.length < 3) {
        issues.push({
            severity: 'error',
            code: 'TOO_SHORT',
            message: 'Screenplay has fewer than 3 content lines. This may not be a valid screenplay.',
        });
    }

    // ── Check 2: Scene headings ──
    if (sceneHeadings.length === 0) {
        issues.push({
            severity: 'warning',
            code: 'NO_SCENE_HEADINGS',
            message: 'No scene headings found (INT./EXT.). The import will treat the entire text as one scene. If this is a screenplay, check the formatting.',
        });
    }

    // ── Check 3: Characters ──
    if (characters.size === 0) {
        issues.push({
            severity: 'warning',
            code: 'NO_CHARACTERS',
            message: 'No character names detected. The import won\'t find any dialogue or character beats.',
        });
    }

    // ── Check 4: Dialogue ──
    if (dialogueLines.length === 0 && characters.size > 0) {
        issues.push({
            severity: 'warning',
            code: 'NO_DIALOGUE',
            message: 'Characters found but no dialogue lines. Check if the formatting separates character names from their dialogue.',
        });
    }

    // ── Check 5: All-action (missing screenplay structure) ──
    if (actionLines.length > 10 && characters.size === 0 && sceneHeadings.length === 0) {
        issues.push({
            severity: 'warning',
            code: 'PLAIN_TEXT_ONLY',
            message: 'This looks like plain prose, not a formatted screenplay. The import will work, but beat detection and coverage will be less accurate.',
        });
    }

    // ── Check 6: Garbled / binary content (PDF extraction failure) ──
    const sampleText = lines.slice(0, 20).map(l => l.text).join('');
    const nonPrintable = (sampleText.match(/[^\x20-\x7E\n\r\t\u00A0-\u00FF\u0100-\u024F]/g) || []).length;
    if (sampleText.length > 0 && nonPrintable / sampleText.length > 0.15) {
        issues.push({
            severity: 'error',
            code: 'GARBLED_INPUT',
            message: 'The input appears to contain binary or garbled text (possible PDF extraction failure). Try uploading a .fdx file or pasting clean text instead.',
        });
    }

    // ── Check 7: Very long script warning ──
    if (estimatedPages > 30) {
        issues.push({
            severity: 'info',
            code: 'LONG_SCRIPT',
            message: `This appears to be a ${Math.round(estimatedPages)}-page script. Import may take longer and produce a large number of shots.`,
        });
    }

    const hasErrors = issues.some(i => i.severity === 'error');

    return { valid: !hasErrors, issues, stats };
}

/** Classify a single line based on content + surrounding context */
function classifyLine(
    trimmed: string,
    allRawLines: string[],
    index: number,
): ScreenplayElement {
    // 1. Scene heading
    if (SCENE_HEADING_RE.test(trimmed)) {
        return 'scene-heading';
    }

    // 1b. SEQUENCE headers (freeform/visual script mode) → treated as scene boundaries
    // "SEQUENCE 1 — THE DISCOVERY", "SEQUENCE: DREAM FRAGMENTS", etc.
    if (/^SEQUENCE\s+(\d+\s*[—–\-]\s*.+|:.+)/i.test(trimmed)) {
        return 'scene-heading';
    }

    // 2. Transitions (exact match or pattern)
    const upper = trimmed.toUpperCase();
    if (COMMON_TRANSITIONS.has(upper) || TRANSITION_RE.test(trimmed)) {
        return 'transition';
    }

    // 2b. SFX: sound effect cues
    if (/^SFX:/i.test(trimmed)) {
        return 'sfx';
    }

    // 3. Parenthetical: (text) — often after character or dialogue
    if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
        // Check if preceded by a character or dialogue line
        const prevNonBlank = findPrevNonBlank(allRawLines, index);
        if (prevNonBlank !== null) {
            const prevTrimmed = allRawLines[prevNonBlank].trim();
            if (isAllCaps(prevTrimmed) || isDialogueLikeLine(prevTrimmed, allRawLines, prevNonBlank)) {
                return 'parenthetical';
            }
        }
        return 'parenthetical';
    }

    // 4. Character name: ALL CAPS, no period at end (not a sentence),
    //    not a scene heading, and followed by non-caps (dialogue)
    if (isCharacterName(trimmed, allRawLines, index)) {
        return 'character';
    }

    // 5. Dialogue: non-caps line after a character name line
    //    (handled in post-pass, but also catch indented dialogue)
    if (isDialogueLikeLine(trimmed, allRawLines, index)) {
        return 'dialogue';
    }

    // 6. Default fallback
    return 'action';
}

/**
 * Simple heuristic: does this line look like a scene/action description
 * rather than dialogue? Used to prevent misclassification in post-passes.
 * No deep language understanding — just structural signals.
 */
function looksLikeActionDescription(text: string): boolean {
    // Lines starting with articles, pronouns, or environmental words
    // are overwhelmingly action descriptions, not dialogue continuation
    if (/^(The|A|An|They|She|He|It|We|His|Her|Their|Its|This|That|These|Those|Outside|Inside|Above|Below|Nearby|Silence|Darkness|Light|Behind|Beyond|Across|Around|Suddenly|Slowly|Quietly|Meanwhile)\s/i.test(text)) {
        return true;
    }
    return false;
}

/** Check if text is ALL CAPS (ignoring parenthetical extensions like (V.O.)) */
function isAllCaps(text: string): boolean {
    // Strip parenthetical extensions: (V.O.), (O.S.), (CONT'D)
    const cleaned = text.replace(/\s*\([^)]+\)\s*/g, '').trim();
    if (!cleaned || cleaned.length < 2) return false;
    // Must be letters and spaces, mostly uppercase
    const letters = cleaned.replace(/[^a-zA-Z]/g, '');
    return letters.length > 0 && letters === letters.toUpperCase();
}

/** BUG 4 FIX: Common screenplay direction phrases that are ALL CAPS but NOT character names */
const DIRECTION_PHRASES = new Set([
    'MOMENTS LATER', 'CONTINUOUS', 'LATER', 'THE END', 'END',
    'SAME TIME', 'BACK TO SCENE', 'SERIES OF SHOTS', 'MONTAGE',
    'BEGIN MONTAGE', 'END MONTAGE', 'FLASHBACK', 'END FLASHBACK',
    'DREAM SEQUENCE', 'END DREAM SEQUENCE', 'INTERCUT',
    'INTERCUT WITH', 'BACK TO', 'RESUME', 'TITLE CARD',
    'SUPER', 'SUPERIMPOSE', 'CHYRON', 'SILENCE', 'BLACKOUT',
    'TIME PASSES', 'ANGLE ON', 'CLOSE ON', 'WIDE ON',
    'INSERT', 'POV', 'REVERSE ANGLE', 'SAME', 'PRE-LAP',
    'OVER BLACK', 'BLACK', 'TITLE OVER BLACK',
    'FADE UP FROM BLACK', 'FADE IN FROM BLACK',
    // Spanish
    'MOMENTOS DESPUÉS', 'CONTINUO', 'DESPUÉS', 'FIN', 'EL FIN',
    'AL MISMO TIEMPO', 'REGRESO A ESCENA', 'SERIE DE TOMAS',
    'MONTAJE', 'INICIO MONTAJE', 'FIN MONTAJE',
    'FLASHBACK', 'FIN FLASHBACK', 'SILENCIO',
    'SECUENCIA DE SUEÑO', 'FIN SECUENCIA DE SUEÑO',
    'INTERCORTE', 'INTERCORTE CON',
    'ÁNGULO EN', 'CERCA DE', 'PLANO GENERAL',
    'INSERTO', 'PUNTO DE VISTA', 'ÁNGULO INVERSO',
    'SOBRE NEGRO', 'NEGRO', 'TÍTULO SOBRE NEGRO',
]);

/** Check if line looks like a character name */
function isCharacterName(trimmed: string, allRawLines: string[], index: number): boolean {
    if (!isAllCaps(trimmed)) return false;
    // Should not end with period (that's likely a sentence or scene heading)
    if (trimmed.endsWith('.') && !trimmed.endsWith('JR.') && !trimmed.endsWith('SR.')) return false;
    // Scene headings are already caught above
    if (SCENE_HEADING_RE.test(trimmed)) return false;
    // Transitions already caught
    if (COMMON_TRANSITIONS.has(trimmed.toUpperCase())) return false;
    // BUG 4 FIX: Reject known direction phrases
    const stripped = trimmed.replace(/\s*\([^)]+\)\s*$/, '').trim(); // strip (V.O.) etc
    if (DIRECTION_PHRASES.has(stripped.toUpperCase())) return false;
    // Direction cues with colons (SUPER:, SFX:, MUSIC:, CHYRON:, etc.) are NOT character names
    if (stripped.includes(':')) return false;
    // BUG 4 FIX: Character names are short — reject long phrases (> 40 chars or > 4 words)
    const words = stripped.split(/\s+/);
    if (stripped.length > 40 || words.length > 4) return false;
    // Should have a non-blank non-caps line following (dialogue)
    const nextNonBlank = findNextNonBlank(allRawLines, index);
    if (nextNonBlank !== null) {
        const nextTrimmed = allRawLines[nextNonBlank].trim();
        if (nextTrimmed && !isAllCaps(nextTrimmed)) return true;
    }
    return false;
}

/** Check if line is likely dialogue (indented or after character name) */
function isDialogueLikeLine(trimmed: string, allRawLines: string[], index: number): boolean {
    // BUG 2 FIX: Require >= 15 spaces (not 10) AND proximity to a character name.
    // 10 spaces catches paragraph-indented prose; 15+ is genuinely dialogue-column.
    const raw = allRawLines[index];
    const leadingSpaces = raw.length - raw.trimStart().length;
    if (leadingSpaces >= 15 && !isAllCaps(trimmed) && !SCENE_HEADING_RE.test(trimmed)) {
        // Also verify there's a character name within 3 lines above
        let hasNearbyCharacter = false;
        for (let k = index - 1; k >= Math.max(0, index - 3); k--) {
            const kTrimmed = allRawLines[k].trim();
            if (kTrimmed && isAllCaps(kTrimmed) && !SCENE_HEADING_RE.test(kTrimmed) && !COMMON_TRANSITIONS.has(kTrimmed.toUpperCase()) && !kTrimmed.includes(':')) {
                hasNearbyCharacter = true;
                break;
            }
        }
        if (hasNearbyCharacter) return true;
    }
    // Check if preceded by a character name (possibly with parenthetical between)
    const prevNonBlank = findPrevNonBlank(allRawLines, index);
    if (prevNonBlank !== null) {
        const prevTrimmed = allRawLines[prevNonBlank].trim();
        // Direct: preceded by character name
        if (isAllCaps(prevTrimmed) && !SCENE_HEADING_RE.test(prevTrimmed) && !COMMON_TRANSITIONS.has(prevTrimmed.toUpperCase()) && !prevTrimmed.includes(':')) {
            if (!isAllCaps(trimmed)) return true;
        }
        // Indirect: preceded by parenthetical → look one more back for character name
        if (prevTrimmed.startsWith('(') && prevTrimmed.endsWith(')')) {
            const prevPrevNonBlank = findPrevNonBlank(allRawLines, prevNonBlank);
            if (prevPrevNonBlank !== null) {
                const ppTrimmed = allRawLines[prevPrevNonBlank].trim();
                if (isAllCaps(ppTrimmed) && !SCENE_HEADING_RE.test(ppTrimmed) && !COMMON_TRANSITIONS.has(ppTrimmed.toUpperCase())) {
                    if (!isAllCaps(trimmed)) return true;
                }
            }
        }
    }
    return false;
}

/** Find previous non-blank line index */
function findPrevNonBlank(lines: string[], from: number): number | null {
    for (let i = from - 1; i >= 0; i--) {
        if (lines[i].trim()) return i;
    }
    return null;
}

/** Find next non-blank line index */
function findNextNonBlank(lines: string[], from: number): number | null {
    for (let i = from + 1; i < lines.length; i++) {
        if (lines[i].trim()) return i;
    }
    return null;
}

/* ═══════════════════════════════════════════════════════════════
   SERIALIZER — serializeLinesToText(lines)
   Derives plain text from the canonical line model.
   ═══════════════════════════════════════════════════════════════ */

/** Serialize ScreenplayLine[] to plain text */
export function serializeLinesToText(lines: ScreenplayLine[]): string {
    return lines.map(l => l.text).join('\n');
}

/* ═══════════════════════════════════════════════════════════════
   SERIALIZER — serializeLinesToFountain(lines)
   Fountain is a plain-text screenplay format recognized by
   Highland, Fade In, WriterSolo, and other editors.
   Spec: https://fountain.io/syntax
   ═══════════════════════════════════════════════════════════════ */

/**
 * Serialize ScreenplayLine[] to Fountain format.
 *
 * Key Fountain conventions:
 * - Scene headings: start with INT./EXT. (auto-detected, or force with .)
 * - Action: plain text
 * - Character: ALL CAPS on own line (before dialogue)
 * - Dialogue: text immediately after character
 * - Parenthetical: (text) between character and dialogue
 * - Transition: ends with TO: and is right-aligned (or force with >)
 * - Blank lines separate elements
 */
export function serializeLinesToFountain(lines: ScreenplayLine[]): string {
    const output: string[] = [];
    let prevType: ScreenplayElement | null = null;

    for (const line of lines) {
        const text = line.text.trim();

        // Blank line passthrough
        if (!text) {
            output.push('');
            prevType = null;
            continue;
        }

        // Add spacing between element groups
        if (prevType && needsBlankBefore(prevType, line.type)) {
            output.push('');
        }

        switch (line.type) {
            case 'scene-heading':
                // Fountain auto-detects INT./EXT. — if not present, force with .
                if (SCENE_HEADING_RE.test(text)) {
                    output.push(text.toUpperCase());
                } else {
                    output.push(`.${text.toUpperCase()}`);
                }
                break;

            case 'character':
                // Fountain: character names in ALL CAPS on own line
                output.push(text.toUpperCase());
                break;

            case 'dialogue':
                // Fountain: dialogue immediately follows character (no blank line between)
                output.push(text);
                break;

            case 'parenthetical':
                // Fountain: (text) between character/dialogue
                output.push(text.startsWith('(') ? text : `(${text})`);
                break;

            case 'transition':
                // Fountain: force transition with >
                if (COMMON_TRANSITIONS.has(text.toUpperCase()) || TRANSITION_RE.test(text)) {
                    output.push(text.toUpperCase());
                } else {
                    output.push(`> ${text.toUpperCase()}`);
                }
                break;

            case 'sfx':
                // SFX: centered, uppercase (like a sound cue)
                output.push(text.toUpperCase());
                break;

            case 'action':
            default:
                output.push(text);
                break;
        }

        prevType = line.type;
    }

    return output.join('\n');
}

/** Determine if a blank line is needed between two element types */
function needsBlankBefore(prevType: ScreenplayElement, currType: ScreenplayElement): boolean {
    // No blank between character → dialogue/parenthetical
    if (prevType === 'character' && (currType === 'dialogue' || currType === 'parenthetical')) return false;
    // No blank between parenthetical → dialogue
    if (prevType === 'parenthetical' && currType === 'dialogue') return false;
    // No blank between dialogue → parenthetical
    if (prevType === 'dialogue' && currType === 'parenthetical') return false;
    // Blank between everything else
    return true;
}

/* ═══════════════════════════════════════════════════════════════
   SERIALIZER — serializeLinesToFdx(lines, title?)
   Generates valid Final Draft .fdx XML (version 3).
   Compatible with Final Draft 8+, Highland, Fade In, WriterSolo.
   ═══════════════════════════════════════════════════════════════ */

/** Reverse map: our type → FDX Paragraph Type */
const FDX_REVERSE_MAP: Record<ScreenplayElement, string> = {
    'scene-heading': 'Scene Heading',
    'action': 'Action',
    'character': 'Character',
    'dialogue': 'Dialogue',
    'parenthetical': 'Parenthetical',
    'transition': 'Transition',
    'sfx': 'Action',
    'narration': 'Action',
    'visual-description': 'Action',
};

/** XML-escape text content */
function xmlEscape(s: string): string {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

/**
 * Serialize ScreenplayLine[] to Final Draft .fdx XML format.
 *
 * Output structure:
 *   <?xml version="1.0" encoding="UTF-8"?>
 *   <FinalDraft DocumentType="Script" Template="No" Version="3">
 *     <Content>
 *       <Paragraph Type="Scene Heading">
 *         <Text>INT. KITCHEN – NIGHT</Text>
 *       </Paragraph>
 *       ...
 *     </Content>
 *   </FinalDraft>
 */
export function serializeLinesToFdx(lines: ScreenplayLine[], title?: string): string {
    const paragraphs: string[] = [];

    for (const line of lines) {
        const fdxType = FDX_REVERSE_MAP[line.type] || 'Action';
        const text = xmlEscape(line.text);

        if (!text.trim()) {
            // Empty paragraph — preserve spacing
            paragraphs.push(`    <Paragraph Type="${fdxType}">\n      <Text></Text>\n    </Paragraph>`);
        } else {
            paragraphs.push(`    <Paragraph Type="${fdxType}">\n      <Text>${text}</Text>\n    </Paragraph>`);
        }
    }

    const titlePage = title
        ? `  <TitlePage>\n    <Content>\n      <Paragraph Type="Title">\n        <Text>${xmlEscape(title)}</Text>\n      </Paragraph>\n    </Content>\n  </TitlePage>\n`
        : '';

    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<FinalDraft DocumentType="Script" Template="No" Version="3">',
        titlePage,
        '  <Content>',
        ...paragraphs,
        '  </Content>',
        '</FinalDraft>',
    ].join('\n');
}

/* ═══════════════════════════════════════════════════════════════
   DERIVED METADATA
   Computed from canonical lines — never stored independently.
   ═══════════════════════════════════════════════════════════════ */

const LINES_PER_PAGE = 55;

export function computeWordCount(lines: ScreenplayLine[]): number {
    return lines.reduce((sum, l) => sum + l.text.split(/\s+/).filter(Boolean).length, 0);
}

export function computeLineCount(lines: ScreenplayLine[]): number {
    return lines.length;
}

export function computePageCount(lines: ScreenplayLine[]): number {
    return Math.max(1, Math.ceil(lines.length / LINES_PER_PAGE));
}

/* ═══════════════════════════════════════════════════════════════
   SCENE SEGMENTATION
   Split parsed lines into scenes at scene-heading boundaries.
   Used by the import pipeline + Shot Grammar Engine.
   ═══════════════════════════════════════════════════════════════ */

export interface ScreenplayScene {
    sceneIndex: number;
    heading: string;
    // id is carried through when real ScreenplayLines are segmented (so shots can
    // bind to the editor's actual line ids). Absent when segmenting freshly-parsed text.
    lines: { id?: string; type: string; text: string }[];
}

/**
 * Segment ScreenplayLine[] into scenes, splitting on type === 'scene-heading'.
 * Lines before the first scene heading are grouped into scene 0.
 */
export function segmentIntoScenes(lines: ScreenplayLine[]): ScreenplayScene[] {
    const scenes: ScreenplayScene[] = [];
    let currentScene: ScreenplayScene | null = null;

    for (const line of lines) {
        if (line.type === 'scene-heading') {
            // Start new scene
            currentScene = {
                sceneIndex: scenes.length,
                heading: line.text.trim(),
                lines: [{ id: line.id, type: line.type, text: line.text }],
            };
            scenes.push(currentScene);
        } else if (currentScene) {
            currentScene.lines.push({ id: line.id, type: line.type, text: line.text });
        } else {
            // Lines before first scene heading — create scene 0
            currentScene = {
                sceneIndex: 0,
                heading: 'OPENING',
                lines: [{ id: line.id, type: line.type, text: line.text }],
            };
            scenes.push(currentScene);
        }
    }

    // ── Post-process: merge non-real scenes into the nearest real scene ──
    // A "real" scene has an INT./EXT. heading. Scenes without one (like 'OPENING',
    // transition text, etc.) get their lines folded into the first real scene that
    // follows them. This prevents garbage shots from "OVER BLACK" or "FADE IN".
    const REAL_HEADING_RE = /^(int\.|ext\.|int\.\/ext\.|i\/e\.|int |ext )/i;
    const realScenes: ScreenplayScene[] = [];
    let pendingLines: { id?: string; type: string; text: string }[] = [];

    for (const scene of scenes) {
        if (REAL_HEADING_RE.test(scene.heading)) {
            // Real scene — prepend any pending lines from non-real predecessors
            if (pendingLines.length > 0) {
                scene.lines = [...pendingLines, ...scene.lines];
                pendingLines = [];
            }
            scene.sceneIndex = realScenes.length;
            realScenes.push(scene);
        } else {
            // Non-real scene — collect its lines to merge into the next real scene
            pendingLines.push(...scene.lines.filter(l => l.type !== 'scene-heading'));
        }
    }

    // If there are pending lines but no real scenes, create a single scene
    if (realScenes.length === 0 && pendingLines.length > 0) {
        realScenes.push({
            sceneIndex: 0,
            heading: scenes[0]?.heading || 'OPENING',
            lines: pendingLines,
        });
    }
    // If pending lines remain after all real scenes, append to last real scene
    if (pendingLines.length > 0 && realScenes.length > 0) {
        const last = realScenes[realScenes.length - 1];
        last.lines.push(...pendingLines);
    }

    return realScenes;
}
