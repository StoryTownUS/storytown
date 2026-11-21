/* ═══════════════════════════════════════════════════════════════
   Story Town — Slate ↔ ScreenplayLine Bridge
   
   Converts between ScreenplayLine[] (app data model) and
   Slate Descendant[] (editor internal model).
   
   This is the ONLY file that knows about both representations.
   The rest of the app only sees ScreenplayLine[].
   ═══════════════════════════════════════════════════════════════ */

import { BaseEditor, Descendant, Element, Node } from 'slate';
import { ReactEditor } from 'slate-react';
import { HistoryEditor } from 'slate-history';
import { ScreenplayElement, ScreenplayLine, nextLineId } from './screenplay-model';

/* ─── Custom Slate Types ─── */

export type CustomText = {
    text: string;
};

export type ScreenplayElementNode = {
    type: ScreenplayElement;
    id: string;
    children: CustomText[];
};

export type CustomEditor = BaseEditor & ReactEditor & HistoryEditor;

/* ─── Augment Slate's TypeScript declarations ─── */

declare module 'slate' {
    interface CustomTypes {
        Editor: CustomEditor;
        Element: ScreenplayElementNode;
        Text: CustomText;
    }
}

/* ─── Conversion: ScreenplayLine[] → Slate Descendant[] ─── */

export function linesToSlateNodes(lines: ScreenplayLine[]): Descendant[] {
    if (!lines || lines.length === 0) {
        return [{
            type: 'action' as ScreenplayElement,
            id: nextLineId(),
            children: [{ text: '' }],
        }];
    }

    return lines.map((line) => ({
        type: line.type,
        id: line.id,
        children: [{ text: line.text || '' }],
    }));
}

/* ─── Conversion: Slate Descendant[] → ScreenplayLine[] ─── */

export function slateNodesToLines(nodes: Descendant[]): ScreenplayLine[] {
    return nodes
        .filter((node): node is ScreenplayElementNode => Element.isElement(node))
        .map((node) => ({
            id: (node as ScreenplayElementNode).id || nextLineId(),
            type: (node as ScreenplayElementNode).type || 'action',
            text: Node.string(node),
        }));
}

/* ─── Element type cycling (Tab key) ─── */

const SCENE_ELEMENT_CYCLE: ScreenplayElement[] = [
    'scene-heading', 'action', 'character', 'dialogue', 'parenthetical', 'transition', 'sfx',
];

const MONTAGE_ELEMENT_CYCLE: ScreenplayElement[] = [
    'narration', 'visual-description',
];

export function nextElementType(current: ScreenplayElement): ScreenplayElement {
    // Check which cycle this element belongs to
    const monIdx = MONTAGE_ELEMENT_CYCLE.indexOf(current);
    if (monIdx !== -1) {
        return MONTAGE_ELEMENT_CYCLE[(monIdx + 1) % MONTAGE_ELEMENT_CYCLE.length];
    }
    const idx = SCENE_ELEMENT_CYCLE.indexOf(current);
    return SCENE_ELEMENT_CYCLE[(idx + 1) % SCENE_ELEMENT_CYCLE.length];
}

/* ─── Contextual next element (Enter key) ─── */

const NEXT_ELEMENT: Record<ScreenplayElement, ScreenplayElement> = {
    'scene-heading': 'action',
    'action': 'action',
    'character': 'dialogue',
    'dialogue': 'action',
    'parenthetical': 'dialogue',
    'transition': 'action',
    'sfx': 'action',
    'narration': 'visual-description',
    'visual-description': 'narration',
};

export function getNextElementType(current: ScreenplayElement): ScreenplayElement {
    return NEXT_ELEMENT[current] || 'action';
}

/* ─── Auto-detect element type from text ─── */

const SCENE_HEADING_RE = /^(int\.|ext\.|int\.\/ext\.|i\/e\.|int |ext )/i;
const TRANSITION_RE = /to:$|^fade in:|^fade out\.|^fade to black\./i;
const COMMON_TRANSITIONS = new Set([
    'CUT TO:', 'SMASH CUT TO:', 'MATCH CUT TO:', 'JUMP CUT TO:',
    'DISSOLVE TO:', 'FADE IN:', 'FADE OUT.', 'FADE TO BLACK.',
    'WIPE TO:', 'TIME CUT:',
]);

export function detectElementType(text: string): ScreenplayElement | null {
    const trimmed = text.trim();
    if (!trimmed) return null;
    const upper = trimmed.toUpperCase();

    if (SCENE_HEADING_RE.test(trimmed)) return 'scene-heading';
    if (TRANSITION_RE.test(trimmed) || COMMON_TRANSITIONS.has(upper)) return 'transition';
    if (/^SFX:/i.test(trimmed)) return 'sfx';

    return null;
}
