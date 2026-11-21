'use client';

/* ═══════════════════════════════════════════════════════════════
   STEP 2b — THE script right-click actions, shared by Write (ScreenplayEditor, Slate selection) and Coverage
   (read-only script, DOM selection). Each page turns its own selection into a WordSelection over the ONE
   screenplay's lines, then calls the SAME function here — never a copy:
     · markBreakdownWords  = "Mark as ▸ <category>" (Cast also makes the character) → the screenplay record's breakdown
     · createShotFromWords = "Create Shot ▸ <size>" → a new row in the ONE shot list (insertShotRowAt)
   Loud: every refusal rings the screenplay alarm; nothing fails in silence.
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { Framing, ShotRow } from '@/lib/schema';
import { spansFromSelection, sentenceRangeOf, overlapsSelection } from '@/lib/shot-script-link';
import { BREAKDOWN_LABEL, type BreakdownCategory } from '@/lib/script-breakdown';
import { screenplayAlarm } from '@/lib/screenplay-alarm';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useProjectStore } from '@/stores/project-store';
import { useShotLinkStore } from '@/stores/shot-link-store';

/** A selection over the screenplay: line INDEXES into the full document's lines + character offsets. */
export interface WordSelection {
    startIdx: number;
    startOffset: number;
    endIdx: number;
    endOffset: number;
}

export const isCollapsedWords = (s: WordSelection | null): boolean =>
    !s || (s.startIdx === s.endIdx && s.startOffset === s.endOffset);

/** The selected words exactly as Slate's Editor.string gives them (line texts joined, no separator). */
export function selectedWords(lines: ScreenplayLine[], s: WordSelection): string {
    let out = '';
    for (let i = s.startIdx; i <= s.endIdx && i < lines.length; i++) {
        const t = lines[i]?.text ?? '';
        out += t.slice(i === s.startIdx ? s.startOffset : 0, i === s.endIdx ? s.endOffset : t.length);
    }
    return out;
}

/** "Mark as ▸ category": mark the selected words for the breakdown (Cast also makes a character). */
export function markBreakdownWords(docLines: ScreenplayLine[], sel: WordSelection | null, category: BreakdownCategory): boolean {
    if (!sel || isCollapsedWords(sel)) {
        screenplayAlarm('Select the words to mark first.', `Category: ${BREAKDOWN_LABEL[category]}`);
        return false;
    }
    // Trim spaces/punctuation at the ends so "the orb." marks "the orb".
    let s0 = sel.startOffset, e0 = sel.endOffset;
    const sl = docLines[sel.startIdx]?.text ?? '';
    const el = docLines[sel.endIdx]?.text ?? '';
    const oneLine = sel.startIdx === sel.endIdx;
    while (s0 < sl.length && /[\s"“”'‘’(]/.test(sl[s0]) && (!oneLine || s0 < e0)) s0++;
    while (e0 > 0 && /[\s.,;:!?"“”'‘’)]/.test(el[e0 - 1]) && (!oneLine || e0 > s0)) e0--;
    const spans = spansFromSelection(docLines, sel.startIdx, s0, sel.endIdx, e0);
    if (spans.length === 0) {
        screenplayAlarm('Those words could not be marked.', 'Select words inside the screenplay.');
        return false;
    }
    const words = spans.map((sp) => sp.quote).join(' ').replace(/\s+/g, ' ').trim();
    const store = useScreenplayStore.getState();
    if (category === 'cast') {
        const name = words.replace(/\s*\(.*?\)\s*$/, '').trim();
        if (!name || name.length > 40 || name.split(/\s+/).length > 4 || !/\p{L}/u.test(name)) {
            screenplayAlarm('Select just the character\u2019s name (one to four words) to mark it as cast.', `Selected: \u201c${words.slice(0, 60)}\u201d`);
            return false;
        }
        if (!store.markCharacter(name)) return false;
    }
    if (!store.addBreakdownMark(category, spans)) return false;
    void import('sonner').then(({ toast }) => toast.success(`${BREAKDOWN_LABEL[category]}: \u201c${words.slice(0, 40)}\u201d`, { duration: 2200 }));
    return true;
}

/** Normalize a heading for comparison — strips accents/diacritics (DÍA → DIA). */
const norm = (s: string) => s.trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** "Create Shot ▸ size": the writer's shot on the selected words — one new row in the ONE shot list, placed at its
 *  spot in the script; template shots covering any of these words step aside. Returns the new row (null = refused,
 *  said aloud when it is not obvious). */
export function createShotFromWords(docLines: ScreenplayLine[], sel: WordSelection | null, framing: Framing): ShotRow | null {
    if (!sel || isCollapsedWords(sel)) return null;
    const project = useProjectStore.getState().project;
    if (!project) return null;
    const { startIdx, endIdx } = sel;
    const selectedText = selectedWords(docLines, sel).trim();
    if (!selectedText) return null;

    // The EXACT words the writer selected (v1.9) — kept on the shot forever.
    const scriptSpans = spansFromSelection(docLines, startIdx, sel.startOffset, endIdx, sel.endOffset);
    if (scriptSpans.length === 0) return null;
    const sourceLineIds = [...new Set(scriptSpans.map((sp) => sp.lineId))];
    const firstRange = sentenceRangeOf(docLines[startIdx].text, scriptSpans[0].start, scriptSpans[0].end) ?? [0, 0];
    const lastSp = scriptSpans[scriptSpans.length - 1];
    const lastLine = docLines.find((l) => l.id === lastSp.lineId)!;
    const lastRange = sentenceRangeOf(lastLine.text, lastSp.start, lastSp.end) ?? firstRange;

    // The scene: nearest heading above the selection.
    let sceneHeading = '';
    for (let i = startIdx; i >= 0; i--) {
        if (docLines[i]?.type === 'scene-heading') { sceneHeading = (docLines[i].text ?? '').trim().toUpperCase(); break; }
    }
    const headingNorm = norm(sceneHeading);
    const scene = sceneHeading ? (project.scenes.find((s) => norm(s.heading) === headingNorm)
        ?? project.scenes.find((s) => norm(s.heading).includes(headingNorm) || headingNorm.includes(norm(s.heading)))) : undefined;
    if (!scene) {
        screenplayAlarm('The shot could not be made: this text isn\u2019t under a scene heading the shot list knows.',
            sceneHeading ? `Scene: ${sceneHeading}` : 'Add a scene heading (INT. / EXT.) above it first.');
        return null;
    }
    const sceneId = scene.id;

    // Template shots covering any of these words step aside — the writer's shot wins.
    const links = useShotLinkStore.getState().spans;
    const { deleteShotRow, insertShotRowAt } = useProjectStore.getState();
    const sceneShots = project.shotRows.filter((sr) => sr.sceneId === sceneId).sort((a, b) => a.order - b.order);
    const selRange = { perLine: new Map(scriptSpans.map((sp) => [sp.lineId, { start: sp.start, end: sp.end }])) };
    for (const sr of sceneShots) {
        if (sr.source === 'user') continue;
        if (overlapsSelection(links.get(sr.id) ?? null, selRange)) deleteShotRow(sr.id);
    }

    // Insert at its place in the script (after every shot whose words come before it).
    const remaining = useProjectStore.getState().project!.shotRows.filter((sr) => sr.sceneId === sceneId).sort((a, b) => a.order - b.order);
    const lineIdx = new Map(docLines.map((l, i) => [l.id, i]));
    const myKey = startIdx * 1e6 + scriptSpans[0].start;
    let insertOrder = remaining.length;
    for (const sr of remaining) {
        const r = links.get(sr.id);
        if (!r || !r.length) continue;
        const key = (lineIdx.get(r[0].lineId) ?? 0) * 1e6 + r[0].start;
        if (key > myKey) { insertOrder = sr.order; break; }
    }
    const row = insertShotRowAt(sceneId, insertOrder, selectedText, {
        source: 'user',
        status: 'draft',
        shotFraming: framing,
        screenplaySyncStatus: 'synced',
        sourceLineIds,
        sourceSentenceIndex: firstRange[0],
        sourceSentenceEndIndex: lastRange[1],
        scriptSpans,
    });
    // Let the template re-derive this scene around the writer's shot.
    useProjectStore.getState().updateScene(sceneId, { compiledContentHash: '' });
    console.log(`[CreateShot] Writer's shot: "${selectedText.slice(0, 40)}…", framing=${framing}, scene=${sceneHeading}`);
    return row;
}
