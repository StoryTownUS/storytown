'use client';
import { readScriptNow } from '@/hooks/use-auto-script-read';
import { toast } from 'sonner';
import { askConfirm } from '@/components/ui/confirm-host';

/* ═══════════════════════════════════════════════════════════════
   Story Town — Immersive Screenplay Editor (Slate.js Engine)
   Industry-standard formatting: Courier Prime 12pt, US Letter
   margins, per-element indentation, contextual Enter key.

   Powered by Slate.js for native text editing, selection,
   undo/redo, and clipboard handling.
   ═══════════════════════════════════════════════════════════════ */

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { getProviderConfig } from '@/lib/providerStore';
import { getLLMKeyBag, getSelectedBrain } from '@/lib/llm/llm-keys-client';
import { aiBodyError, offerFromError, saySwitched } from '@/lib/llm/brain-offer';
import { createEditor, Descendant, Editor, Element, Transforms, Node, Range, Path, Point, Text } from 'slate';
import { Slate, Editable, withReact, RenderElementProps, RenderLeafProps, ReactEditor } from 'slate-react';
import { withHistory } from 'slate-history';
import type { GeneratedConcept, StoryScene } from '@/lib/types';
import type { SequenceMode } from '@/lib/schema';
import AVScriptEditor from './screenplay/AVScriptEditor';
import { saveStorytownProject, openStorytownFilePicker } from '@/lib/storytown-project';
import type { AgentReport } from '@/lib/agents/types';
import { useBibleStore } from '@/stores/bible-store';
import * as bibleActions from '@/lib/bible-actions';
import {
    ScreenplayElement,
    nextLineId,
} from '@/lib/screenplay-model';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useShotLinkStore } from '@/stores/shot-link-store';
// wizard-store fully removed — project-store is the sole SSoT
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { activePersonaDirectingStyle } from '@/lib/assistant-director/ad-persona-presets';
import { useEditorPrefsStore } from '@/stores/editor-prefs-store';
import {
    linesToSlateNodes,
    slateNodesToLines,
    nextElementType,
    getNextElementType,
    ScreenplayElementNode,
} from '@/lib/slate-screenplay-bridge';
// BrainstormingChat removed — replaced by Open Thought orb
import { useEntityExtraction } from '@/hooks/use-entity-extraction';
import { useFountainIO } from '@/hooks/use-fountain-io';
import { useProjectStore, listSavedProjectIds } from '@/stores/project-store';
import { getRepository } from '@/lib/repository';
import { usePagination } from '@/hooks/screenplay/use-pagination';
import { useCondense } from '@/hooks/screenplay/use-condense';
import { useStoryIdentity } from '@/hooks/screenplay/use-story-identity';
import SidecarPanel from '@/components/sidecar/SidecarPanel';
import NavigatorPanel from '@/components/screenplay/NavigatorPanel';
import TabBar from '@/components/screenplay/TabBar';
import type { TabBarAction } from '@/components/screenplay/TabBar';
import ScriptBottomBar from '@/components/screenplay/ScriptBottomBar';
import ScriptContextMenu from '@/components/screenplay/ScriptContextMenu';
import { createShotFromWords, markBreakdownWords, type WordSelection } from '@/components/screenplay/script-menu-actions';
import { useZoom } from '@/hooks/screenplay/use-zoom';
import { useStoryProjection } from '@/hooks/screenplay/use-story-projection';
import ScreenplayToolbar from '@/components/screenplay/toolbar/ScreenplayToolbar';
// AD-UNIFY Option A: ScreenplayEditor no longer renders its own AppHeader — the
// shared pipeline header is the only one. (Import removed.)
import { HeaderCenter, HeaderRight } from '@/lib/header-slot';
import '@/styles/writing-modes.css';
import '@/styles/brain-picker.css';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { screenplayPrintout, sameLines } from '@/lib/screenplay-record';
import { screenplayAlarm } from '@/lib/screenplay-alarm';
import { BREAKDOWN_CATEGORIES, BREAKDOWN_LABEL, resolveMarks, marksByLine, markText, type BreakdownCategory, type BreakdownMark } from '@/lib/script-breakdown';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import ScreenplayRecordBanner from '@/components/screenplay/ScreenplayRecordBanner';
import { validateHeadingTimeOfDay, replaceHeadingTimeOfDay } from '@/lib/film-spell-check';
import { locateFindings, type FindingMark } from '@/lib/film-check-marks';
import { FilmCheckMarkCard } from '@/components/screenplay/FilmCheckMarkCard';
import { FilmSpellCheckFlag } from '@/components/bible/FilmSpellCheckFlag';
import { MontageBreakdownDialog, type MontageRequest } from '@/components/screenplay/MontageBreakdownDialog';
import { isSequenceHeading, montageTitle, montageMomentIds, montageLines, applyMontage, remapSceneKeys, remapBoard, type MontageProposal } from '@/lib/montage';
import { toast as sonnerToast } from 'sonner';
import { appToast } from '@/hooks/use-app-toast';
import { useFilmSpellCheck } from '@/hooks/screenplay/use-film-spell-check';
import { filmCheckProjectKey } from '@/lib/film-check-run';
import FilmCheckPanel from '@/components/screenplay/FilmCheckPanel';
import type { Framing } from '@/lib/schema';
import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon';
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';
import { sizeMenu } from '@/lib/coverage/lining';
import { goToPage } from '@/components/ui/page-loader';



/* ─── Montage element sets ─── */
const MONTAGE_ELEMENTS: ScreenplayElement[] = ['narration', 'visual-description'];
const SCENE_ELEMENTS: ScreenplayElement[] = ['scene-heading', 'action', 'character', 'dialogue', 'parenthetical', 'transition', 'sfx'];

/* ─── Props ─── */

/** Default empty concept for route-page rendering (zero-write model) */
const EMPTY_CONCEPT: GeneratedConcept = {
    id: 0,
    title: 'Untitled',
    structureUsed: '',
    script: '',
    shots: [],
    captions: '',
    cta: '',
    disclaimer: '',
    screenplay: '',
    visualScript: '',
    scenes: [],
};

export interface ScreenplayEditorProps {
    concept?: GeneratedConcept;
    onConceptUpdate?: (concept: GeneratedConcept) => void;
    onClose?: () => void;
    onSectionChange?: (section: string) => void;
    sequenceMode?: SequenceMode;
    onSequenceModeChange?: (mode: SequenceMode) => void;
    genreFlavor?: string;
    onGenreFlavorChange?: (flavor: string) => void;
}

/* ─── Constants ─── */

/* ─── Slate Plugin: withScreenplay ─── */
const withScreenplay = (editor: Editor) => {
    const { normalizeNode, deleteBackward } = editor;

    /**
     * Override deleteBackward to prevent type corruption.
     * When deleting backward at the start of a node, Slate merges it
     * with the previous node. The surviving type should be the previous
     * node's type (unless it's an empty action line), NOT the deleted
     * node's type.
     */
    editor.deleteBackward = (unit) => {
        const { selection } = editor;
        if (selection && Range.isCollapsed(selection)) {
            const [match] = Editor.nodes(editor, {
                match: (n) => Element.isElement(n),
            });
            if (match) {
                const [node, path] = match;
                const point = Editor.start(editor, path);
                // At start of element? Merge will happen
                if (Point.equals(selection.anchor, point) && path[0] > 0) {
                    const prevPath = Path.previous(path);
                    const prevNode = Node.get(editor, prevPath) as ScreenplayElementNode;
                    const currNode = node as ScreenplayElementNode;
                    const currText = Node.string(currNode).trim();

                    // If current line is empty, just remove it (don't merge text)
                    if (!currText) {
                        Transforms.removeNodes(editor, { at: path });
                        // Move cursor to end of previous node
                        const endOfPrev = Editor.end(editor, prevPath);
                        Transforms.select(editor, endOfPrev);
                        return;
                    }

                    // If previous line is empty, remove it (shift current up)
                    const prevText = Node.string(prevNode).trim();
                    if (!prevText) {
                        Transforms.removeNodes(editor, { at: prevPath });
                        return;
                    }

                    // Both have content — merge, but preserve the previous node's type
                    // (standard behavior: cursor moves into the previous line)
                    const prevType = prevNode.type || 'action';
                    deleteBackward(unit);
                    // After merge, ensure the surviving node has the correct type
                    const [merged] = Editor.nodes(editor, {
                        match: (n) => Element.isElement(n),
                    });
                    if (merged) {
                        const [, mergedPath] = merged;
                        Transforms.setNodes(
                            editor,
                            { type: prevType } as Partial<ScreenplayElementNode>,
                            { at: mergedPath }
                        );
                    }
                    return;
                }
            }
        }
        deleteBackward(unit);
    };

    editor.normalizeNode = (entry) => {
        const [node, path] = entry;
        if (Element.isElement(node)) {
            // Ensure every element has at least one text child
            if (!node.children || node.children.length === 0) {
                Transforms.insertNodes(editor, { text: '' }, { at: path.concat(0) });
                return;
            }
        }
        normalizeNode(entry);
    };

    return editor;
};

/* ═══════════════════════════════════════════════════════════════ */

/** Stable empty-array fallback — prevents Zustand infinite-loop when project is null */
const EMPTY_SCENES: never[] = [];

export default function ScreenplayEditor({
    concept = EMPTY_CONCEPT,
    onConceptUpdate,
    onClose,
    sequenceMode: sequenceModeProp = 'narrative',
    onSequenceModeChange,
    genreFlavor: genreFlavorProp = 'narrative',
    onGenreFlavorChange,
}: ScreenplayEditorProps) {
    const router = useRouter();

    /* ─── Script / Freeform: ONE state = the project's sequenceMode (src/lib/write-format.ts) ───
       No internal copy: the mode menu and the Story tab's buttons both call setWriteFormat, and the
       editor follows the store. (The props are kept for callers; the store wins once a project is open.) */
    const sequenceMode: SequenceMode = useProjectStore((s) => s.project?.sequenceMode) ?? sequenceModeProp;
    void onSequenceModeChange; void genreFlavorProp; void onGenreFlavorChange;

    /* ─── Slate editor instance (stable across renders) ─── */
    const editor = useMemo(() => withScreenplay(withHistory(withReact(createEditor()))), []);

    /* ─── Connect to store ─── */
    const {
        document: spDoc,
        isDirty,
        wordCount,
        save: saveToStore,
    } = useScreenplayStore();
    const storeUpdateLines = useScreenplayStore(s => s.updateLines);
    // v1.8: while the writer chooses between two versions, the page is read-only.
    const awaitingVersionChoice = useScreenplayStore(s => !!s.migrationConflict);
    const tabs = useScreenplayStore(s => s.tabs);
    const activeTabId = useScreenplayStore(s => s.activeTabId);
    const switchTab = useScreenplayStore(s => s.switchTab);
    const removeTab = useScreenplayStore(s => s.removeTab);
    const pageAlignment = usePipelineUIStore(s => s.pageAlignment);

    /* ─── Condense + Redigest (hook) ─── */
    const {
        isCondensing, showCondensePopover, setShowCondensePopover,
        condenseDuration, setCondenseDuration, handleCondense,
        isRedigesting, handleUseThisVersion,
    } = useCondense({ concept, onConceptUpdate });

    /* ─── Hydrate: the screenplay store follows the PROJECT RECORD by itself (v1.8) ─── */
    // The store subscribes to project-store and loads concept.screenplayDoc — the one
    // record. The editor no longer feeds plain text into it (that path re-guessed the
    // formatting on every load and was the root of the "shape-shifting" screenplay).
    useEffect(() => {
        const st = useScreenplayStore.getState();
        if (!st.isHydrated) {
            const pid = useProjectStore.getState().project?.id;
            if (pid) st.loadForProject(pid);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [concept.id, sequenceMode]);

    /* ─── Initialize project-store (single source of truth) ─── */
    const projectStoreProject = useProjectStore((s) => s.project);
    const loadProjectByIdAsync = useProjectStore((s) => s.loadProjectByIdAsync);
    useEffect(() => {
        if (projectStoreProject) {
            // Already have a project loaded — persist its ID for future mounts
            localStorage.setItem('storytown-active-project-id', projectStoreProject.id);
            return;
        }

        // No project in memory — try to restore from IDB before creating a new one
        (async () => {
            // 1. Check if we have a remembered active project ID
            const rememberedId = localStorage.getItem('storytown-active-project-id');
            if (rememberedId) {
                const loaded = await loadProjectByIdAsync(rememberedId);
                if (loaded) {
                    console.log('[ScreenplayEditor] Restored project from IDB:', rememberedId);
                    return;
                }
            }

            // 2. Search IDB for a project matching this concept's title
            const targetName = (concept.title || 'Untitled').toLowerCase().trim();
            try {
                const ids = await listSavedProjectIds();
                const repo = getRepository();
                let bestMatch: { id: string; updatedAt: number } | null = null;

                for (const id of ids) {
                    try {
                        const p = await repo.loadProject(id);
                        if (p && p.name.toLowerCase().trim() === targetName) {
                            if (!bestMatch || p.updatedAt > bestMatch.updatedAt) {
                                bestMatch = { id: p.id, updatedAt: p.updatedAt };
                            }
                        }
                    } catch { /* skip corrupt */ }
                }

                if (bestMatch) {
                    const loaded = await loadProjectByIdAsync(bestMatch.id);
                    if (loaded) {
                        localStorage.setItem('storytown-active-project-id', bestMatch.id);
                        console.log('[ScreenplayEditor] Found existing project by name:', bestMatch.id);
                        return;
                    }
                }
            } catch (e) {
                console.warn('[ScreenplayEditor] IDB search failed:', e);
            }

            // 2b. Look at the store NOW, not the mount-time snapshot: this effect runs before the
            // parent route wrapper's (develop/page.tsx), which seeds 'Untitled' on a first launch.
            if (useProjectStore.getState().project?.id) return;

            // 3. Nothing found — do NOT create an orphan project.
            // The Writer's Room should never be reachable without a project context.
            // If we get here, it's a routing/lifecycle bug upstream.
            console.error(
                '[ScreenplayEditor] No project found in memory or IDB. ' +
                'This indicates a routing or lifecycle bug — the Writer\'s Room ' +
                'should not be reachable without an active project. ' +
                'NOT creating an orphan project.'
            );
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /* ─── Initialize Slate with store data ─── */
    const lines = spDoc?.lines ?? [{ id: nextLineId(), type: 'action' as ScreenplayElement, text: '' }];
    const initialValue = useRef<Descendant[]>(linesToSlateNodes(lines));
    const [slateValue, setSlateValue] = useState<Descendant[]>(initialValue.current);

    // When store changes externally (e.g. import from file picker, tab switch), reset Slate content.
    // Skip if the change originated from the editor itself (user typing).
    const lastStoreVersion = useRef(spDoc?.lastModifiedAt);
    const lastTabRef = useRef(activeTabId);
    const localEditRef = useRef(false);
    // Tracks whether the user has actually typed since mount.
    // Set via handleKeyDown (DOM keyboard event), NOT handleChange (Slate onChange),
    // because Slate onChange fires on both user AND programmatic transforms (hydration).
    const hasUserEditedRef = useRef(false);
    useEffect(() => {
        // Tab switch — always force sync regardless of localEditRef
        const tabChanged = lastTabRef.current !== activeTabId;
        if (tabChanged) {
            lastTabRef.current = activeTabId;
            localEditRef.current = false; // clear so the sync below runs
        }

        if (spDoc && (spDoc.lastModifiedAt !== lastStoreVersion.current || tabChanged)) {
            lastStoreVersion.current = spDoc.lastModifiedAt;
            // If this change came from the editor's own onChange, skip syncing back
            if (localEditRef.current) {
                localEditRef.current = false;
                return;
            }
            // Already showing exactly these lines → leave the cursor alone.
            if (sameLines(slateNodesToLines(editor.children), spDoc.lines)) return;
            const newNodes = linesToSlateNodes(spDoc.lines);
            // Deselect before modifying tree to avoid DOM resolution errors
            Transforms.deselect(editor);
            Editor.withoutNormalizing(editor, () => {
                const total = editor.children.length;
                for (let i = total - 1; i >= 0; i--) {
                    Transforms.removeNodes(editor, { at: [i] });
                }
                Transforms.insertNodes(editor, newNodes, { at: [0] });
            });
            setSlateValue([...editor.children] as Descendant[]);
            // Reset history so undo doesn't go past import/tab switch
            (editor as any).history = { undos: [], redos: [] };
        }
    }, [spDoc?.lastModifiedAt, spDoc?.lines, editor, activeTabId]);

    /* ─── State ─── */
    const { zoom, zoomIn, zoomOut, zoomReset } = useZoom();
    // Personal caret-style preference (persisted; applied via data-caret on the root).
    const caretStyle = useEditorPrefsStore((s) => s.caretStyle);
    // Sync with global app theme (data-theme attribute + localStorage)
    const [pageTheme, setPageTheme] = useState<'dark' | 'light'>(() => {
        if (typeof window === 'undefined') return 'dark';
        const saved = localStorage.getItem('storytellingTown_theme');
        if (saved === 'light' || saved === 'dark') return saved;
        return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    });
    const [showElementDropdown, setShowElementDropdown] = useState(false);
    const [showNavigator, setShowNavigator] = useState(true); // open by default so the shot list is visible on landing

    // Keep pageTheme in sync with external data-theme changes (e.g. AppHeader toggle)
    useEffect(() => {
        const obs = new MutationObserver(() => {
            const current = document.documentElement.getAttribute('data-theme') as 'light' | 'dark' | null;
            if (current) setPageTheme(current);
        });
        obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        return () => obs.disconnect();
    }, []);
    const [showSidecar, setShowSidecar] = useState(false);
    const [navigatorTab, setNavigatorTab] = useState<'shots' | 'director' | 'titlecard' | 'story' | 'craft' | 'characters' | 'crew'>('titlecard');

    /* ─── Writing System: mode state (story projections) ─── */
    const {
        writingMode, setWritingMode,
    } = useStoryProjection();
    const isFreeform = writingMode === 'freeform';
    const activeElements = isFreeform ? MONTAGE_ELEMENTS : SCENE_ELEMENTS;
    const defaultElement: ScreenplayElement = isFreeform ? 'narration' : 'action';
    const conceptId = concept.id ?? 0;
    const [openMenu, setOpenMenu] = useState<'style' | 'content' | 'file' | 'mode' | null>(null);
    const [openCraftSelect, setOpenCraftSelect] = useState<'directingStyle' | 'format' | 'pacing' | 'genre' | null>(null);
    const craftSelectRef = useRef<HTMLDivElement>(null);
    const styleMenuRef = useRef<HTMLDivElement>(null);
    const contentMenuRef = useRef<HTMLDivElement>(null);
    const fileMenuRef = useRef<HTMLDivElement>(null);

    /* ─── Close menus on outside click ─── */
    useEffect(() => {
        if (!openMenu) return;
        const handler = (e: MouseEvent) => {
            const target = e.target as unknown as HTMLElement;
            if (openMenu === 'style' && styleMenuRef.current && !styleMenuRef.current.contains(target)) {
                setOpenMenu(null);
            }
            if (openMenu === 'content' && contentMenuRef.current && !contentMenuRef.current.contains(target)) {
                setOpenMenu(null);
            }
            if (openMenu === 'file' && fileMenuRef.current && !fileMenuRef.current.contains(target)) {
                setOpenMenu(null);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [openMenu]);

    /* ─── Close craft selects on outside click ─── */
    useEffect(() => {
        if (!openCraftSelect) return;
        const handler = (e: MouseEvent) => {
            if (craftSelectRef.current && !craftSelectRef.current.contains(e.target as HTMLElement)) {
                setOpenCraftSelect(null);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [openCraftSelect]);

    /* ─── Entity extraction + Fountain I/O ─── */
    const { sceneGraph } = useEntityExtraction();
    const { exportFountain, exportFdx, exportPdf } = useFountainIO();
    const [navWidth, setNavWidth] = useState(520);

    /* ═══════════ Pagination Engine (extracted to usePagination hook) ═══════════ */
    const { pageRef, pageBreaks, dialogueMarkers, GAP_HEIGHT } = usePagination(slateValue, zoom);

    /* ─── Shot click → highlight in editor ─── */
    const [highlightedPath, setHighlightedPath] = useState<Set<number> | null>(null);
    const highlightTimerRef = useRef<NodeJS.Timeout | null>(null);

    /* ─── Film Spell-Check: silent AI shootability pass (runs on save) ─── */
    // v1.21: findings belong to THIS project's script (they were keyed by version id alone — "0" for most
    // scripts — so every project shared one list).
    const fscProjectId = useProjectStore((st) => st.project?.id);
    // C15: Create Shot's size list reads THE size table — all 12 (t_0f8c7b74: no Simple/Advanced switch any more).
    const createShotSizes = sizeMenu('advanced');
    const filmCheck = useFilmSpellCheck(filmCheckProjectKey(fscProjectId, conceptId));
    const [filmCheckPanelOpen, setFilmCheckPanelOpen] = useState(false);
    // The AD runs the SAME Film Check as the toolbar button (`@/lib/film-check-run`, one checker,
    // two doors) from any page and gets the findings back itself; this hook hears that run and
    // shows its marks here. (AD-F1: the old 'storytown:run-film-check' window event is gone.)
    // Normalize text for robust matching: lowercase, unify smart quotes/dashes,
    // collapse all whitespace. So the AI's quote matches even if punctuation or
    // spacing differs slightly from the script (critical on long scripts).
    const fscNormalize = useCallback((s: string) =>
        s.toLowerCase()
            .replace(/[\u2018\u2019\u201b`]/g, "'")
            .replace(/[\u201c\u201d]/g, '"')
            .replace(/[\u2013\u2014\u2012]/g, '-')
            .replace(/\s+/g, ' ')
            .trim()
    , []);

    // Find the top-level line (element index) whose text contains the quote.
    // Element-level + normalized = resilient to intra-line node splits and
    // punctuation drift; returns the first matching top-level index or -1.
    const findFscLineIndex = useCallback((quote: string): number => {
        const needle = fscNormalize(quote);
        if (!needle) return -1;
        // Try the whole quote first, then progressively shorter prefixes so a
        // long multi-clause quote still lands even if the tail differs.
        const words = needle.split(' ');
        const candidates = [needle];
        if (words.length > 6) candidates.push(words.slice(0, 6).join(' '));
        if (words.length > 4) candidates.push(words.slice(0, 4).join(' '));
        const kids = editor.children as { }[];
        for (const cand of candidates) {
            for (let i = 0; i < kids.length; i++) {
                const lineText = fscNormalize(Node.string(kids[i] as any));
                if (lineText.includes(cand)) return i;
            }
        }
        return -1;
    }, [editor, fscNormalize]);

    // v1.19.5: the EXACT words of a finding inside its line (line-level char offsets), so the jump
    // marks just those words like the shot list does — not the whole paragraph (the owner).
    const [fscFocus, setFscFocus] = useState<{ lineIdx: number; start: number; end: number } | null>(null);
    const fscFocusTimerRef = useRef<NodeJS.Timeout | null>(null);
    /** Where the quote sits in the line's text: normalized match, mapped back to original offsets. */
    const findQuoteInLine = useCallback((lineText: string, quote: string): { start: number; end: number } | null => {
        // normalize char by char, remembering where each normalized char came from
        const map: number[] = [];
        let norm = '';
        const src = lineText.toLowerCase();
        for (let i = 0; i < src.length; i++) {
            let ch = src[i];
            if (/[\u2018\u2019\u201b`]/.test(ch)) ch = "'";
            else if (/[\u201c\u201d]/.test(ch)) ch = '"';
            else if (/[\u2013\u2014\u2012]/.test(ch)) ch = '-';
            if (/\s/.test(ch)) { if (norm.endsWith(' ') || norm === '') continue; ch = ' '; }
            norm += ch; map.push(i);
        }
        const needle = fscNormalize(quote).replace(/^["']+|["'.,;:!?]+$/g, '');
        if (!needle) return null;
        const words = needle.split(' ');
        const tries = [needle];
        if (words.length > 6) tries.push(words.slice(0, 6).join(' '));
        if (words.length > 4) tries.push(words.slice(0, 4).join(' '));
        for (const t of tries) {
            const at = norm.indexOf(t);
            if (at < 0) continue;
            // a shortened try still marks the whole quote's length when the rest is close enough
            const want = t === needle ? t.length : Math.min(needle.length, norm.length - at);
            return { start: map[at], end: map[at + want - 1] + 1 };
        }
        return null;
    }, [fscNormalize]);

    // Jump to a finding: scroll to its line and mark ONLY the flagged words (amber, ~6s).
    // If the exact words can't be pinned down, fall back to marking the whole line.
    const handleFilmCheckJump = useCallback((quote: string) => {
        const lineIdx = findFscLineIndex(quote);
        if (lineIdx < 0) return;
        try {
            const node = (editor.children as any[])[lineIdx];
            const at = findQuoteInLine(Node.string(node), quote);
            const dom = ReactEditor.toDOMNode(editor, node);
            if (fscFocusTimerRef.current) clearTimeout(fscFocusTimerRef.current);
            if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
            if (at) {
                setHighlightedPath(null);
                setFscFocus({ lineIdx, ...at });
                fscFocusTimerRef.current = setTimeout(() => setFscFocus(null), 6000);
                // scroll to the words themselves (a long paragraph can be taller than the screen)
                requestAnimationFrame(() => {
                    const mark = dom.querySelector('.spe-fsc-focus') as HTMLElement | null;
                    (mark ?? dom).scrollIntoView({ block: 'center', behavior: 'smooth' });
                });
            } else {
                dom.scrollIntoView({ block: 'center', behavior: 'smooth' });
                setHighlightedPath(new Set([lineIdx]));
                highlightTimerRef.current = setTimeout(() => setHighlightedPath(null), 4000);
            }
        } catch { /* node not mounted — ignore */ }
    }, [editor, findFscLineIndex, findQuoteInLine]);

    // Accept a finding: replace the flagged phrase in the script with the AI's
    // suggested shootable line, then remove the card (it's no longer needed).
    // LINTER RULE: this only ever fires on an explicit user click — never silently.
    const handleFilmCheckAccept = useCallback((quote: string, suggestion: string, index: number) => {
        const replacement = suggestion.trim();
        if (!quote.trim() || !replacement) return;
        // v1.21: the exact words (same matcher as the marks), even when the line is split in several text runs
        const kids = editor.children as ScreenplayElementNode[];
        const { marks } = locateFindings(kids.map((k) => ({ id: k.id, text: Node.string(k as any) })), [{ quote }]);
        const m = marks[0];
        const lineIdx = m ? kids.findIndex((k) => k.id === m.lineId) : -1;
        if (m && lineIdx >= 0) {
            const pointAt = (offset: number) => {
                let acc = 0;
                const texts = (kids[lineIdx] as any).children as { text: string }[];
                for (let k = 0; k < texts.length; k++) {
                    const len = texts[k].text.length;
                    if (offset <= acc + len) return { path: [lineIdx, k], offset: offset - acc };
                    acc += len;
                }
                return { path: [lineIdx, texts.length - 1], offset: texts[texts.length - 1].text.length };
            };
            try {
                Transforms.select(editor, { anchor: pointAt(m.start), focus: pointAt(m.end) });
                Transforms.insertText(editor, replacement);
                ReactEditor.focus(editor);
                const dom = ReactEditor.toDOMNode(editor, kids[lineIdx] as any);
                dom.scrollIntoView({ block: 'center', behavior: 'smooth' });
                setHighlightedPath(new Set([lineIdx]));
                if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
                highlightTimerRef.current = setTimeout(() => setHighlightedPath(null), 4000);
                filmCheck.dismiss(index);
                return;
            } catch (e) {
                appToast.error('Could not write the change in the script', e instanceof Error ? e.message : String(e), 'Film Spell-Check');
            }
        }
        // Quote not found as a single run (e.g. spans nodes, or already edited).
        // Do NOT silently dismiss — that would look like it "applied" nothing.
        // Jump to the approximate spot so the user can apply it by hand, and
        // leave the card so it's clear the auto-apply didn't happen.
        handleFilmCheckJump(quote);
    }, [editor, filmCheck, handleFilmCheckJump]);

    /* ─── v1.21 Film Spell-Check marks: the AI's findings, on their exact words ───
       Only findings are marked (the word list no longer squiggles on its own — it can't read
       context). Click a mark → a card: why, the shootable version, Accept / Leave it. */
    const fscPlaced = useMemo(
        () => locateFindings(slateNodesToLines(slateValue), filmCheck.findings),
        [slateValue, filmCheck.findings],
    );
    const fscMarksByLine = useMemo(() => {
        const m = new Map<string, FindingMark[]>();
        for (const mk of fscPlaced.marks) { const a = m.get(mk.lineId) ?? []; a.push(mk); m.set(mk.lineId, a); }
        return m;
    }, [fscPlaced]);
    const [fscCard, setFscCard] = useState<{ index: number; rect: { top: number; left: number; width: number; height: number } } | null>(null);
    useEffect(() => { if (fscCard && !filmCheck.findings[fscCard.index]) setFscCard(null); }, [fscCard, filmCheck.findings]);
    const handleEditableClick = useCallback((e: React.MouseEvent) => {
        const el = (e.target as HTMLElement).closest('[data-fsc-index]') as HTMLElement | null;
        if (!el) return;
        const r = el.getBoundingClientRect();
        setFscCard({ index: Number(el.dataset.fscIndex), rect: { top: r.top, left: r.left, width: r.width, height: r.height } });
    }, []);

    /* ─── Shot ↔ script (v1.9): hover a shot → light up ONLY its words ───
       The shot list sets the hovered shot in the shared link store; the editor draws
       exactly that shot's words (Slate decorations) and scrolls to them. A shot whose
       words aren't in the script lights nothing (it is reported in the bell) — never
       the scene heading or a whole paragraph. */
    const hoveredShotId = useShotLinkStore((s) => s.hoveredShotId);
    const hoveredSpans = useShotLinkStore((s) => (s.hoveredShotId ? s.spans.get(s.hoveredShotId) ?? null : null));
    const hoveredSpansByLine = useMemo(() => {
        const m = new Map<string, Array<{ start: number; end: number }>>();
        for (const sp of hoveredSpans ?? []) {
            if (!m.has(sp.lineId)) m.set(sp.lineId, []);
            m.get(sp.lineId)!.push({ start: sp.start, end: sp.end });
        }
        return m;
    }, [hoveredSpans]);

    useEffect(() => {
        if (!hoveredShotId || !hoveredSpans || hoveredSpans.length === 0) return;
        const first = hoveredSpans[0];
        const idx = (editor.children as ScreenplayElementNode[]).findIndex((n) => n.id === first.lineId);
        if (idx < 0) return;
        const scrollContainer = pageRef.current?.closest('.spe-page-container') as HTMLElement | null;
        if (!scrollContainer) return;
        // Scroll the first highlighted WORDS (not the whole paragraph) into the middle of the view.
        requestAnimationFrame(() => {
            const mark = pageRef.current?.querySelector('.spe-shot-words') as HTMLElement | null;
            const el = mark ?? (pageRef.current?.querySelector('.spe-slate-editable')?.children[idx] as HTMLElement | undefined);
            if (!el) return;
            const containerRect = scrollContainer.getBoundingClientRect();
            const elRect = el.getBoundingClientRect();
            // Already comfortably visible → don't move the page under the reader.
            if (elRect.top > containerRect.top + 60 && elRect.bottom < containerRect.bottom - 60) return;
            const offset = elRect.top - containerRect.top + scrollContainer.scrollTop;
            scrollContainer.scrollTo({ top: Math.max(0, offset - containerRect.height / 2 + elRect.height / 2), behavior: 'smooth' });
        });
    }, [hoveredShotId, hoveredSpans, editor]);

    // Kept for the shot list's click (same as hover, immediately).
    const handleShotClick = useCallback((shotId: string) => {
        useShotLinkStore.getState().setHovered(shotId);
    }, []);

    /* ─── Create Shot from Selection (Piece D) ─── */
    useProjectStore((s) => s.project); // kept subscribed: re-renders on change (value itself unused)

    // Snapshot the Slate selection when the context menu OPENS —
    // by the time the user clicks a framing value, Radix has stolen focus
    // and editor.selection is stale/null.
    const selectionSnapshotRef = useRef<Range | null>(null);

    const handleContextMenuOpenChange = useCallback((open: boolean) => {
        if (open) {
            selectionSnapshotRef.current = editor.selection ? { ...editor.selection } : null;
            const sel = editor.selection;
            const node = sel ? (editor.children[Range.start(sel).path[0]] as ScreenplayElementNode | undefined) : undefined;
            setCtxLine(node?.id ? { id: node.id, type: node.type || 'action', offset: Range.start(sel!).offset } : null);
        }
    }, [editor]);

    // Track whether the Slate editor has a non-collapsed selection (for enabling Create Shot)
    const hasTextSelected = useMemo(() => {
        return editor.selection != null && !Range.isCollapsed(editor.selection);
    }, [slateValue, editor.selection]);

    /* ─── v1.10 Script breakdown: marks on exact words + story day per scene ─── */
    const showBreakdown = useEditorPrefsStore((s) => s.showBreakdown);
    const setShowBreakdown = useEditorPrefsStore((s) => s.setShowBreakdown);
    const breakdownMarks = useProjectStore((st) => {
        const p = st.project;
        return p?.concepts?.find((c) => c.id === p.selectedConceptId)?.screenplayDoc?.breakdownMarks;
    });
    const storyDays = useProjectStore((st) => {
        const p = st.project;
        return p?.concepts?.find((c) => c.id === p.selectedConceptId)?.screenplayDoc?.storyDays;
    });
    // Resolve against slateValue (the lines being shown), NOT editor.children: on the first
    // render Slate hasn't mounted its children yet, so editor.children is empty and every
    // mark would read as "lost" (and ring the bell) until the writer typed.
    const resolvedMarks = useMemo(
        () => resolveMarks(breakdownMarks, slateNodesToLines(slateValue)),
        [breakdownMarks, slateValue],
    );
    const marksPerLine = useMemo(() => marksByLine(resolvedMarks), [resolvedMarks]);
    const lostMarks = useMemo(() => {
        // Nothing to check against until the real script is showing (a lone blank line
        // = still loading) — otherwise every mark would falsely read as lost.
        const shown = slateNodesToLines(slateValue);
        if (shown.length <= 1 && !(shown[0]?.text ?? '').trim()) return [] as BreakdownMark[];
        return resolvedMarks.filter((r) => !r.at).map((r) => r.mark);
    }, [resolvedMarks, slateValue]);
    // A mark whose words were edited away is never dropped in silence: bell, once per mark.
    const rungLostRef = useRef<Set<string>>(new Set());
    useEffect(() => {
        for (const m of lostMarks) {
            if (rungLostRef.current.has(m.id)) continue;
            rungLostRef.current.add(m.id);
            screenplayAlarm(
                `Breakdown mark lost its words: ${BREAKDOWN_LABEL[m.category]} \u201c${markText(m).slice(0, 40)}\u201d`,
                'The script was edited where this mark was. Mark the new words again, or clear it (right-click \u2192 Breakdown).',
            );
        }
    }, [lostMarks]);
    // What the right-click landed on (captured when the menu opens).
    const [ctxLine, setCtxLine] = useState<{ id: string; type: string; offset: number } | null>(null);
    const [storyDayEdit, setStoryDayEdit] = useState<{ lineId: string; heading: string; value: string } | null>(null);

    /* ─── v1.20 Film Spell-Check: a montage isn't a place → "Break into scenes" ─── */
    const [montageReq, setMontageReq] = useState<MontageRequest | null>(null);
    const montageMoments = useMemo(() => montageMomentIds(slateNodesToLines(slateValue)), [slateValue]);
    const openMontageBreakdown = useCallback((lineId: string) => {
        const lines = slateNodesToLines(editor.children as Descendant[]);
        const i = lines.findIndex((l) => l.id === lineId);
        if (i < 0) return;
        const heading = lines[i].text.trim();
        const body: string[] = [];
        let k = i + 1;
        for (; k < lines.length && lines[k].type !== 'scene-heading'; k++) if (lines[k].text.trim()) body.push(lines[k].text.trim());
        if (!body.length) {
            appToast.error('There is nothing under this montage to break down yet.', 'Write what happens in the montage first.', 'Film Spell-Check');
            return;
        }
        const prevHeading = [...lines.slice(0, i)].reverse().find((l) => l.type === 'scene-heading')?.text.trim();
        const nextHeading = lines.slice(k).find((l) => l.type === 'scene-heading')?.text.trim();
        const ctx = lines.slice(Math.max(0, i - 25), Math.min(lines.length, k + 10)).map((l) => l.text).join('\n');
        setMontageReq({ lineId, heading, title: montageTitle(heading), paragraph: body.join('\n\n'), before: prevHeading, after: nextHeading, context: ctx });
    }, [editor]);
    const acceptMontage = useCallback((req: MontageRequest, p: MontageProposal): boolean => {
        try {
            const before = slateNodesToLines(editor.children as Descendant[]);
            const newLines = montageLines(p, nextLineId);
            const after = applyMontage(before, req.lineId, newLines);
            // Departments key looks by scene number: keep every look on the same scene, and hand a
            // montage split (a, b, c…) to the new moments.
            const remap = remapSceneKeys(before, after, newLines.filter((l) => l.type === 'scene-heading').map((l) => l.id),
                before.slice(before.findIndex((l) => l.id === req.lineId) + 1).filter((_l, idx, arr) => arr.slice(0, idx + 1).every((x) => x.type !== 'scene-heading')).map((l) => l.id));
            const ps = useProjectStore.getState();
            const prevDepts = new Map<string, unknown>();
            for (const e of ps.project?.bibleEntities ?? []) {
                if (!e.departments) continue;
                prevDepts.set(e.id, e.departments);
                const next = Object.fromEntries(Object.entries(e.departments).map(([k, b]) => [k, b ? remapBoard(b, remap) : b]));
                ps.updateBibleEntity(e.id, { departments: next as typeof e.departments });
            }
            useScreenplayStore.getState().updateLines(after, 'editor');
            const n = p.moments.length;
            sonnerToast.success(`Montage broken into ${n} scene${n === 1 ? '' : 's'}`, {
                description: 'Each moment now has its own heading. Bible looks stayed on their scenes.',
                duration: 10000,
                action: {
                    label: 'Undo',
                    onClick: () => {
                        useScreenplayStore.getState().updateLines(before, 'editor');
                        const st = useProjectStore.getState();
                        for (const [id, d] of prevDepts) st.updateBibleEntity(id, { departments: d as never });
                        appToast.success('Montage put back as it was');
                    },
                },
            });
            return true;
        } catch (err) {
            appToast.error('Could not write the montage into the script', err instanceof Error ? err.message : String(err), 'Film Spell-Check');
            return false;
        }
    }, [editor]);

    // Script selection → shot list (v1.9): publish the EXACT selected words per line, so the
    // shot list lights up only the shots whose words overlap them. A bare cursor lights nothing.
    useEffect(() => {
        const sel = editor.selection;
        const setSel = useShotLinkStore.getState().setSelection;
        if (!sel || Range.isCollapsed(sel)) { setSel(null); return; }
        try {
            const [startPt, endPt] = Range.edges(sel);
            const lo = startPt.path[0];
            const hi = endPt.path[0];
            const nodes = editor.children as ScreenplayElementNode[];
            const perLine = new Map<string, { start: number; end: number }>();
            for (let i = lo; i <= hi && i < nodes.length; i++) {
                const id = nodes[i]?.id;
                if (!id) continue;
                const len = Node.string(nodes[i]).length;
                perLine.set(id, { start: i === lo ? startPt.offset : 0, end: i === hi ? endPt.offset : len });
            }
            setSel({ perLine });
        } catch { setSel(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [slateValue, editor.selection]);

    /* STEP 2b: the right-click actions are the SHARED ones (script-menu-actions.ts) — Coverage's script calls the
       same functions. Here the Slate selection (snapshot captured on menu open) becomes a WordSelection. */
    const snapshotWords = useCallback((): WordSelection | null => {
        const selection = selectionSnapshotRef.current;
        if (!selection || Range.isCollapsed(selection)) return null;
        const [start, end] = Range.edges(selection);
        return { startIdx: start.path[0], startOffset: start.offset, endIdx: end.path[0], endOffset: end.offset };
    }, []);

    const handleCreateShot = useCallback((framing: Framing) => {
        createShotFromWords(slateNodesToLines(editor.children), snapshotWords(), framing);
    }, [editor, snapshotWords]);

    /* ─── v1.10: mark the selected words for the breakdown (Cast also makes a character) ─── */
    const handleMarkBreakdown = useCallback((category: BreakdownCategory) => {
        markBreakdownWords(slateNodesToLines(editor.children), snapshotWords(), category);
    }, [editor, snapshotWords]);

    /** Marks under the right-click (so they can be removed). */
    const marksUnderCursor = useMemo(() => {
        if (!ctxLine) return [] as BreakdownMark[];
        return resolvedMarks
            .filter((r) => r.at?.some((sp) => sp.lineId === ctxLine.id && ctxLine.offset >= sp.start && ctxLine.offset <= sp.end))
            .map((r) => r.mark);
    }, [ctxLine, resolvedMarks]);

    const handleClearLostMarks = useCallback(() => {
        const store = useScreenplayStore.getState();
        for (const m of lostMarks) store.removeBreakdownMark(m.id);
    }, [lostMarks]);

    const openStoryDay = useCallback((lineId: string) => {
        const node = (editor.children as ScreenplayElementNode[]).find((n) => n.id === lineId);
        if (!node || node.type !== 'scene-heading') {
            screenplayAlarm('Story day is set on a scene heading.', 'Right-click the scene heading line.');
            return;
        }
        setStoryDayEdit({ lineId, heading: Node.string(node).trim(), value: storyDays?.[lineId] ?? '' });
    }, [editor, storyDays]);

    /* v1.11: the side-panel button at the end of the header icon row. Memoised so the
       header slot only updates when the panel opens/closes — not on every editor render. */
    const sidePanelButton = useMemo(() => (
        <button
            className={`app-header-icon-btn${showNavigator ? ' app-header-icon-btn--on' : ''}`}
            onClick={() => setShowNavigator((v) => !v)}
            title={showNavigator ? 'Hide the side panel' : 'Show the side panel (Title, Story, Characters & Places…)'}
            aria-pressed={showNavigator}
        >
            {/* Same sidebar icon as Muybridge's Properties button, mirrored because this panel
                opens on the RIGHT; shows what the click will do (the owner 2026-10-17). */}
            <span style={{ display: 'inline-flex', transform: 'scaleX(-1)' }}>
                <IconlyHoverIcon
                    gif={showNavigator ? ICONLY_PICKS.propertiesClose.gif : ICONLY_PICKS.propertiesOpen.gif}
                    png={showNavigator ? ICONLY_PICKS.propertiesClose.png : ICONLY_PICKS.propertiesOpen.png}
                    size={15}
                />
            </span>
        </button>
    ), [showNavigator]);

    /* ─── Story Identity (hook) ─── */
    const {
        titleCard, setTitleCard,
        prodSettings, setProdSettings,
        directingStyleId, setDirectingStyleId,
        storyLogline, storyNarrative, storyWorld,
        setStoryLogline, setStoryNarrative, setStoryWorld,
        isGeneratingIdentity, generateStoryIdentity,
    } = useStoryIdentity({ concept, editor });

    // ── Location reference images (local state, synced to bible store on upload) ──
    const [locationRefImages, setLocationRefImages] = useState<Record<string, string>>({});

    const [analysisState, setAnalysisState] = useState<'idle' | 'checking' | 'questions' | 'enriching' | 'done'>('idle');
    const [enrichedScenes, setEnrichedScenes] = useState<StoryScene[] | null>(null);
    // Inline vision check state (no popup)
    const [visionReport, setVisionReport] = useState<AgentReport | null>(null);
    const [visionAnswers, setVisionAnswers] = useState<Record<string, string>>({});
    const [, setEnrichedBeatSheet] = useState<any[] | null>(null);

    const containerRef = useRef<HTMLDivElement>(null);

    // AD-UNIFY Option A: mount gate. The room now renders IN-FLOW (not portaled to
    // body), so server + first client paint must match. We render null on both the
    // server AND the first client render, then flip `mounted` true in an effect so
    // the real editor only appears client-side — no hydration mismatch.
    const [mounted, setMounted] = useState(false);
    useEffect(() => { setMounted(true); }, []);

    const dropdownRef = useRef<HTMLDivElement>(null);

    /* ─── Autocomplete state (SmartType) ─── */
    const [acSuggestions, setAcSuggestions] = useState<string[]>([]);
    const [acIndex, setAcIndex] = useState(0);
    const [acAnchor, setAcAnchor] = useState<{ top: number; left: number } | null>(null);
    const acRef = useRef<HTMLDivElement>(null);
    // SmartType memory: track all character names and locations used in the script
    const knownCharacters = useRef<Set<string>>(new Set());
    const knownLocations = useRef<Set<string>>(new Set());

    /* ─── Current element type (from selection) ─── */
    const getCurrentElement = useCallback((): ScreenplayElement => {
        const entry = Editor.above(editor, {
            match: n => Element.isElement(n),
        });
        if (entry) {
            const [node] = entry;
            return (node as ScreenplayElementNode).type || 'action';
        }
        return 'action';
    }, [editor]);

    const [currentElement, setCurrentElement] = useState<ScreenplayElement>('action');

    /* ─── Saving (v1.8): every edit is saved INTO THE PROJECT RECORD by the store ─── */
    // useScreenplayStore.updateLines → concept.screenplayDoc (lines + types + ids) and its
    // printout in the same step. There is no second text copy to keep in sync any more.
    // Here we only tell the parent and flag the shot list when the words changed.
    const lastSyncedText = useRef<string>(
        concept.screenplay || '' // the script page always edits the screenplay (Freeform = the A/V page)
    );
    useEffect(() => {
        if (!spDoc || !hasUserEditedRef.current) return;
        const timer = setTimeout(() => {
            const projStore = useProjectStore.getState();
            const cId = projStore.project?.selectedConceptId ?? concept.id;
            const saved = projStore.project?.concepts?.find(c => c.id === cId);
            if (!saved) return;
            const field = 'screenplay';
            const text = (saved[field] as string | undefined) ?? '';
            if (text === lastSyncedText.current) return;
            lastSyncedText.current = text;
            onConceptUpdate?.(saved);
            if (saved.shots?.length) usePipelineUIStore.getState().setShotsNeedRebuild(true);
        }, 500);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [spDoc?.lines]);

    /* ─── Lock body scroll + load Courier Prime font ─── */
    useEffect(() => {
        document.body.style.overflow = 'hidden';
        if (!document.querySelector('link[href*="Courier+Prime"]')) {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = 'https://fonts.googleapis.com/css2?family=Courier+Prime:ital,wght@0,400;0,700;1,400;1,700&display=swap';
            document.head.appendChild(link);
        }
        return () => { document.body.style.overflow = ''; };
    }, []);

    /* ─── Close dropdown on outside click ─── */
    useEffect(() => {
        if (!showElementDropdown) return;
        const handleClick = (e: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target as globalThis.Node)) {
                setShowElementDropdown(false);
            }
        };
        document.addEventListener('mousedown', handleClick);
        return () => document.removeEventListener('mousedown', handleClick);
    }, [showElementDropdown]);

    /* ─── Zoom (from useZoom hook) ─── */

    /* ─── Debounced store sync ─── */
    const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const bumpSceneRevision = useProjectStore((s) => s.bumpSceneRevision);
    const projectScenes = useProjectStore((s) => s.project?.scenes) ?? EMPTY_SCENES;
    /** Track scene content hashes to detect real changes (not just cursor moves) */
    const sceneContentHashes = useRef<Map<string, string>>(new Map());

    const syncToStore = useCallback((nodes: Descendant[]) => {
        if (syncTimer.current) clearTimeout(syncTimer.current);
        syncTimer.current = setTimeout(() => {
            const newLines = slateNodesToLines(nodes);
            // Mark as local edit so the sync useEffect skips this change — but only when
            // the store will actually change (an unchanged write leaves no echo to consume,
            // and a stale flag would swallow the next OUTSIDE change, e.g. a rename).
            const storeLines = useScreenplayStore.getState().document?.lines;
            localEditRef.current = !(storeLines && sameLines(storeLines, newLines));
            storeUpdateLines(newLines);

            // ── Detect which scenes changed and bump their revisions ──
            // Walk nodes to group content by scene heading
            let currentHeading = '';
            const sceneContentMap = new Map<string, string>();
            for (const child of nodes) {
                if (!Element.isElement(child)) continue;
                const el = child as ScreenplayElementNode;
                const text = Node.string(child).trim();
                if (el.type === 'scene-heading' && text) {
                    currentHeading = text.toUpperCase();
                    if (!sceneContentMap.has(currentHeading)) {
                        sceneContentMap.set(currentHeading, '');
                    }
                } else if (currentHeading) {
                    const prev = sceneContentMap.get(currentHeading) || '';
                    sceneContentMap.set(currentHeading, prev + text + '\n');
                }
            }

            // Compare with previous hashes to find changed scenes
            for (const [heading, content] of sceneContentMap) {
                const prevHash = sceneContentHashes.current.get(heading);
                const newHash = content; // simple string comparison (good enough)
                if (prevHash !== undefined && prevHash !== newHash) {
                    // Scene content changed — find matching scene in project-store
                    const matchedScene = projectScenes.find(
                        (s) => !s.loose && s.heading.toUpperCase() === heading,   // Job 3: a loose canvas scene is never Write's
                    );
                    if (matchedScene) {
                        bumpSceneRevision(matchedScene.id);
                    }
                }
                sceneContentHashes.current.set(heading, newHash);
            }
        }, 150);
    }, [storeUpdateLines, bumpSceneRevision, projectScenes]);

    /* ─── onChange handler ─── */
    const handleChange = useCallback((value: Descendant[]) => {
        setSlateValue(value);
        setCurrentElement(getCurrentElement());
        syncToStore(value);

        // ─── SmartType: scan script to build character/location memory ───
        const chars = new Set<string>();
        const locs = new Set<string>();
        for (const child of editor.children) {
            if (!Element.isElement(child)) continue;
            const el = child as ScreenplayElementNode;
            const t = Node.string(child).trim();
            if (el.type === 'character' && t) {
                // Strip extensions like (V.O.), (O.S.), (CONT'D)
                const name = t.replace(/\s*\(.*?\)\s*$/, '').trim();
                if (name) chars.add(name.toUpperCase());
            }
            if (el.type === 'scene-heading' && t) {
                // Extract location: between INT./EXT./INTERIOR./EXTERIOR. and the dash
                const locMatch = t.match(/^(?:INT\.|EXT\.|INT\.\/EXT\.|INTERIOR\.|EXTERIOR\.|INTERIOR\/EXTERIOR\.)\s*(.+?)(?:\s*[-–—]|$)/i);
                if (locMatch?.[1]) locs.add(locMatch[1].trim().toUpperCase());
            }
        }
        knownCharacters.current = chars;
        knownLocations.current = locs;

        // ─── Autocomplete detection ───
        try {
            const { selection } = editor;
            if (!selection || !Range.isCollapsed(selection)) {
                setAcSuggestions([]);
                return;
            }

            const entry = Editor.above(editor, { match: n => Element.isElement(n) });
            if (!entry) { setAcSuggestions([]); return; }

            const [node] = entry;
            const elType = (node as ScreenplayElementNode).type;
            const text = Node.string(node);
            const upper = text.toUpperCase().trim();

            let suggestions: string[] = [];

            // Scene heading prefix completions (when on action or any generic line)
            if (elType !== 'scene-heading' && (upper === 'I' || upper === 'IN')) {
                suggestions = ['INT. ', 'INT./EXT. '];
            } else if (elType !== 'scene-heading' && (upper === 'E' || upper === 'EX')) {
                suggestions = ['EXT. '];
            } else if (elType !== 'scene-heading' && (upper === 'I/' || upper === 'I/E')) {
                suggestions = ['INT./EXT. '];
            }

            // Location suggestions after INT./EXT./INTERIOR./EXTERIOR. in scene heading
            else if (elType === 'scene-heading' && /^(?:INT\.|EXT\.|INT\.\/EXT\.|INTERIOR\.|EXTERIOR\.|INTERIOR\/EXTERIOR\.)\s+\S/i.test(text)) {
                const afterPrefix = text.match(/^(?:INT\.|EXT\.|INT\.\/EXT\.|INTERIOR\.|EXTERIOR\.|INTERIOR\/EXTERIOR\.)\s+(.*)/i)?.[1]?.trim().toUpperCase() || '';
                // Only suggest if user is still typing location (no dash yet)
                if (afterPrefix && !afterPrefix.includes('-') && !afterPrefix.includes('–') && !afterPrefix.includes('—')) {
                    const matchedLocs = Array.from(knownLocations.current).filter(
                        l => l.startsWith(afterPrefix) && l !== afterPrefix
                    );
                    if (matchedLocs.length > 0) suggestions = matchedLocs;
                }
            }

            // Time-of-day after dash in scene heading (EN + ES)
            else if (elType === 'scene-heading' && /\s[-–—]\s*$/i.test(text)) {
                suggestions = ['DAY', 'NIGHT', 'DAWN', 'DUSK', 'CONTINUOUS', 'LATER', 'MORNING', 'EVENING', 'DÍA', 'NOCHE', 'MAÑANA', 'TARDE', 'AMANECER', 'ATARDECER', 'CONTINUO'];
            }
            else if (elType === 'scene-heading' && /\s[-–—]\s*[A-ZÀ-Ú]{1,6}$/i.test(text)) {
                const partial = text.match(/\s[-–—]\s*([A-ZÀ-Ú]+)$/i)?.[1]?.toUpperCase() || '';
                const times = ['DAY', 'NIGHT', 'DAWN', 'DUSK', 'CONTINUOUS', 'LATER', 'MORNING', 'EVENING', 'DÍA', 'NOCHE', 'MAÑANA', 'TARDE', 'AMANECER', 'ATARDECER', 'CONTINUO'];
                suggestions = times.filter(t => t.startsWith(partial) && t !== partial);
            }

            // Character name suggestions (SmartType memory)
            else if (elType === 'character' && upper.length >= 1) {
                const matched = Array.from(knownCharacters.current).filter(
                    c => c.startsWith(upper) && c !== upper
                );
                if (matched.length > 0) suggestions = matched;
            }

            // Transition completions (on action lines)
            else if (elType === 'action' || elType === 'transition') {
                if (/^CU/i.test(upper) && upper.length <= 6) {
                    suggestions = ['CUT TO:'];
                } else if (/^SM/i.test(upper) && upper.length <= 12) {
                    suggestions = ['SMASH CUT TO:'];
                } else if (/^DI/i.test(upper) && upper.length <= 11) {
                    suggestions = ['DISSOLVE TO:'];
                } else if (/^FA/i.test(upper) && upper.length <= 14) {
                    suggestions = ['FADE IN:', 'FADE OUT.', 'FADE TO BLACK.'];
                } else if (/^MA/i.test(upper) && upper.length <= 12) {
                    suggestions = ['MATCH CUT TO:'];
                } else if (/^JU/i.test(upper) && upper.length <= 12) {
                    suggestions = ['JUMP CUT TO:'];
                } else if (/^WI/i.test(upper) && upper.length <= 7) {
                    suggestions = ['WIPE TO:'];
                } else if (/^TI/i.test(upper) && upper.length <= 9) {
                    suggestions = ['TIME CUT:'];
                } else if (/^IR/i.test(upper) && upper.length <= 10) {
                    suggestions = ['IRIS OUT.'];
                }
            }

            // Character extension suggestions: when on character line and text contains the name + space + "("
            if (suggestions.length === 0 && elType === 'character' && /\(\s*[A-Z]*$/i.test(text)) {
                const partial = text.match(/\(\s*([A-Z]*)$/i)?.[1]?.toUpperCase() || '';
                const extensions = ['V.O.)', 'O.S.)', 'O.C.)', 'CONT\'D)', 'FILTER)'];
                suggestions = extensions.filter(ext => {
                    const inner = ext.replace(')', '');
                    return inner.startsWith(partial) && inner !== partial;
                }).map(ext => ext);
            }

            if (suggestions.length > 0) {
                setAcSuggestions(suggestions.slice(0, 8)); // max 8 suggestions
                setAcIndex(0);
                // Get cursor position for popup placement
                try {
                    const domSel = window.getSelection();
                    if (domSel && domSel.rangeCount > 0) {
                        const rect = domSel.getRangeAt(0).getBoundingClientRect();
                        const containerRect = containerRef.current?.getBoundingClientRect();
                        if (containerRect) {
                            setAcAnchor({
                                top: rect.bottom - containerRect.top + 4,
                                left: rect.left - containerRect.left,
                            });
                        }
                    }
                } catch { /* ignore DOM errors */ }
            } else {
                setAcSuggestions([]);
            }
        } catch {
            setAcSuggestions([]);
        }
    }, [getCurrentElement, syncToStore, editor]);

    /* ─── Analyze Screenplay — deterministic scene + character extraction ─── */
    const analyzeScreenplay = useCallback(async () => {
        try {
            const currentLines = slateNodesToLines(editor.children);
            if (!currentLines.length) return;

            const plainText = screenplayPrintout(currentLines);

            // Run vision check API — story gap analysis only
            // (scene parsing is handled by handleCloseAndSync on editor close)
            setAnalysisState('checking');
            setVisionReport(null);
            setVisionAnswers({});

            const conceptId = concept.id ?? Date.now();
            const tempConcept: GeneratedConcept = {
                id: conceptId,
                title: titleCard.title || concept.title || 'Untitled',
                structureUsed: 'imported',
                script: storyLogline || plainText.slice(0, 2000),
                storySummary: storyNarrative || '',
                screenplay: plainText,
                shots: [],
                scenes: [],
                captions: '',
                cta: '',
                disclaimer: '',
            };

            try {
                const res = await fetch('/api/check-vision', {
                    method: 'POST',
                    headers: await getAuthHeaders(),
                    body: JSON.stringify({
                        concept: tempConcept,
                        shots: [],
                        bibles: { characters: [], locations: [], extractedAt: 0, sourceConceptId: conceptId },
                    }),
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'Vision check failed');
                setVisionReport(data);
                setAnalysisState(data.issues?.length > 0 ? 'questions' : 'done');
            } catch (apiErr) {
                console.error('[ScreenplayEditor] Vision check failed:', apiErr);
                setAnalysisState('done');
            }

            console.log(`[ScreenplayEditor] Story check complete`);
        } catch (err) {
            console.error('[ScreenplayEditor] Story check failed:', err);
            setAnalysisState('idle');
        }
    }, [editor, concept, titleCard, storyNarrative, storyLogline]);

    /* ─── Enrich story with vision check answers ─── */
    const handleEnrichWithAnswers = useCallback(async () => {
        if (!visionReport || !visionReport.issues.length) {
            setAnalysisState('done');
            return;
        }

        const gapAnswers = visionReport.issues
            .filter(issue => (visionAnswers[issue.id] || '').trim().length > 0)
            .map(issue => ({
                category: issue.category,
                question: issue.suggestedOps[0]?.description || issue.description,
                answer: visionAnswers[issue.id],
            }));

        if (gapAnswers.length === 0) {
            setAnalysisState('done');
            return;
        }

        setAnalysisState('enriching');
        const conceptId = concept.id ?? Date.now();
        const tempConcept: GeneratedConcept = {
            id: conceptId,
            title: titleCard.title || concept.title || 'Untitled',
            structureUsed: 'imported',
            script: storyLogline || '',
            storySummary: storyNarrative || '',
            screenplay: screenplayPrintout(slateNodesToLines(editor.children)),
            shots: [],
            scenes: enrichedScenes || [],
            captions: '',
            cta: '',
            disclaimer: '',
        };

        try {
            const res = await fetch('/api/enrich-story', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({ concept: tempConcept, gapAnswers, openaiKey: getProviderConfig().openaiKey, ...getLLMKeyBag(), brain: getSelectedBrain() }),
            });
            const data = await res.json();
            if (!res.ok) throw aiBodyError(data, 'Enrichment failed');
            saySwitched(data);
            // Record usage for the enrich-story call
            try { const { recordUsageFromResponse } = await import('@/lib/fetchAI'); recordUsageFromResponse(data); } catch { /* best-effort */ }

            // Populate fields from enrichment
            if (data.storySummary) {
                setStoryNarrative(data.storySummary);
                if (!storyLogline) setStoryLogline(data.storySummary.split('.')[0] + '.');
            }
            if (data.scenes) {
                setEnrichedScenes(data.scenes);
            }
            if (data.beatSheet) setEnrichedBeatSheet(data.beatSheet);

            console.log('[ScreenplayEditor] Story enriched with vision check answers');
        } catch (enrichErr) {
            console.warn('[ScreenplayEditor] Enrichment failed:', enrichErr);
            // ai-switch-offer: an AI that can't answer says why + [Use X] (re-runs this same enrich on the new brain).
            offerFromError(enrichErr, 'Reading your answers into the story failed', () => { void handleEnrichWithAnswers(); });
        }

        setAnalysisState('done');
    }, [visionReport, visionAnswers, concept, titleCard, storyLogline, storyNarrative, enrichedScenes, editor]);

    /* ─── Sync screenplay content to pipeline (wizardStore) on close ─── */
    // ═══════════════════════════════════════════════════════════════════════
    // syncToPipeline — DEPRECATED (Rule 7 architectural fix)
    //
    // This function previously fired on every editor close, writing screenplay,
    // scenes, bibles, and project meta to project-store. That mass-overwrite was
    // the root cause of repeated Rule 7 violations: empty editor → empty sync →
    // real screenplay destroyed.
    //
    // Persistence is now handled by the debounced autosave effect above (line ~619),
    // which writes ONLY the screenplay/visualScript field to project-store while
    // the editor is still mounted. Close = unmount, not save.
    //
    // Retained as a no-op shell for any remaining references during cleanup.
    // ═══════════════════════════════════════════════════════════════════════

    /* ─── Close handler: unmount only, no write ─── */
    // Rule 7 architectural fix: closing the editor must NOT write to canonical
    // state. Edits are persisted by the debounced autosave while the editor is
    // mounted. Close = unmount.
    const handleCloseAndSync = useCallback(() => {
        onClose?.();
    }, [onClose]);

    /* ─── Navigate to Story Bible: close + navigate ─── */
    // Rule 7 architectural fix: no pipeline sync on navigation.
    // Edits already persisted via debounced autosave.
    const handleGoToStoryBible = useCallback(() => {
        onClose?.();
        // 5c-7-fixup: client-side navigation (no full-page reload)
        goToPage(router, '/bible');
    }, [onClose, router]);

    /* ─── Save-only handler (Cmd+S): flush debounced autosave + cloud sync ─── */
    // Rule 7 architectural fix: Cmd+S flushes the screenplay-store buffer and
    // triggers an immediate project-store write (same narrow path as autosave).
    // No syncToPipeline — no scenes, bibles, or meta overwritten.
    const handleSaveOnly = useCallback(() => {
        // Flush the editor into the record, then write the project to disk/cloud now.
        const newLines = slateNodesToLines(editor.children);
        storeUpdateLines(newLines);
        saveToStore();
        const text = screenplayPrintout(newLines);

        // Film Spell-Check: fire the cheap AI shootability pass silently on save.
        // Non-blocking; results surface as a subtle indicator (never a popup).
        if (text.trim()) { filmCheck.run(text); }
        // script-read-on-need: a save is when the script read may run (only changed scenes, only if the words changed)
        readScriptNow('save');

        // (Removed 2026-10-15: a second "metadata" cloud save here sent no project id, so
        // every Ctrl+S INSERTED a new near-empty row in Supabase `projects`. The real project
        // already reaches the cloud through the project store → SupabaseRepository.)
    }, [editor, storeUpdateLines, saveToStore, titleCard, filmCheck]);

    /* ─── Window-level Cmd+S: prevent browser Save dialog anywhere in Writer's Room ─── */
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 's') {
                e.preventDefault();
                handleSaveOnly();
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [handleSaveOnly]);

    /* ─── Set element type for current line (toolbar dropdown) ─── */
    const setElementType = useCallback((type: ScreenplayElement) => {
        const entry = Editor.above(editor, {
            match: n => Element.isElement(n),
        });
        if (entry) {
            const [, path] = entry;
            Transforms.setNodes(editor, { type } as Partial<ScreenplayElementNode>, { at: path });
        }
        setShowElementDropdown(false);
        ReactEditor.focus(editor);
    }, [editor]);

    /* ─── Accept autocomplete suggestion ─── */
    const acceptSuggestion = useCallback((suggestion: string) => {
        const entry = Editor.above(editor, { match: n => Element.isElement(n) });
        if (!entry) return;

        const [node, path] = entry;
        const text = Node.string(node);
        const elType = (node as ScreenplayElementNode).type;

        // Time-of-day completion: append/replace after the dash
        if (elType === 'scene-heading' && /\s[-–—]\s*[A-Z]*$/i.test(text)) {
            const dashMatch = text.match(/(\s[-–—]\s*)[A-Z]*$/i);
            if (dashMatch) {
                const insertAt = text.length - (dashMatch[0].length - dashMatch[1].length);
                const start = { path: [...path, 0], offset: insertAt };
                const end = Editor.end(editor, path);
                Transforms.select(editor, { anchor: start, focus: end });
                Transforms.insertText(editor, suggestion);
            }
        }
        // Location completion: append to existing INT./EXT. prefix
        else if (elType === 'scene-heading' && /^(?:INT\.|EXT\.|INT\.\/EXT\.)\s+/i.test(text)) {
            const prefixMatch = text.match(/^((?:INT\.|EXT\.|INT\.\/EXT\.)\s+)/i);
            if (prefixMatch) {
                const prefixEnd = prefixMatch[1].length;
                const start = { path: [...path, 0], offset: prefixEnd };
                const end = Editor.end(editor, path);
                Transforms.select(editor, { anchor: start, focus: end });
                Transforms.insertText(editor, suggestion + ' - ');
            }
        }
        // Character extension completion: replace only the partial inside parens
        else if (elType === 'character' && /\(\s*[A-Z]*$/i.test(text)) {
            const parenMatch = text.match(/(\(\s*)[A-Z]*$/i);
            if (parenMatch) {
                const insertAt = text.length - (parenMatch[0].length - parenMatch[1].length);
                const start = { path: [...path, 0], offset: insertAt };
                const end = Editor.end(editor, path);
                Transforms.select(editor, { anchor: start, focus: end });
                Transforms.insertText(editor, suggestion);
            }
        }
        // Character name completion: replace the whole text
        else if (elType === 'character') {
            const start = Editor.start(editor, path);
            const end = Editor.end(editor, path);
            Transforms.select(editor, { anchor: start, focus: end });
            Transforms.insertText(editor, suggestion);
        }
        // Prefix/transition completion: replace entire line and set type
        else {
            const start = Editor.start(editor, path);
            const end = Editor.end(editor, path);
            Transforms.select(editor, { anchor: start, focus: end });
            Transforms.insertText(editor, suggestion);
            // Set element type to scene-heading for INT./EXT.
            if (/^(INT\.|EXT\.|INT\.\/EXT\.)/.test(suggestion)) {
                Transforms.setNodes(editor, { type: 'scene-heading' } as Partial<ScreenplayElementNode>, { at: path });
            }
            // Set element type to transition for CUT TO: etc.
            if (/TO:|FADE|OUT\.|BLACK\./.test(suggestion)) {
                Transforms.setNodes(editor, { type: 'transition' } as Partial<ScreenplayElementNode>, { at: path });
            }
        }

        setAcSuggestions([]);
        ReactEditor.focus(editor);
    }, [editor]);

    /* ─── Keyboard handler (screenplay-specific keys only) ─── */
    const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
        // Mark that the user has actually interacted with the editor.
        // This gates the autosave — prevents hydration-time writes.
        hasUserEditedRef.current = true;
        // ─── Handle autocomplete navigation ───
        if (acSuggestions.length > 0) {
            if (event.key === 'Tab' || event.key === 'Enter') {
                event.preventDefault();
                acceptSuggestion(acSuggestions[acIndex]);
                return;
            }
            if (event.key === 'ArrowDown') {
                event.preventDefault();
                setAcIndex(i => (i + 1) % acSuggestions.length);
                return;
            }
            if (event.key === 'ArrowUp') {
                event.preventDefault();
                setAcIndex(i => (i - 1 + acSuggestions.length) % acSuggestions.length);
                return;
            }
            if (event.key === 'Escape') {
                event.preventDefault();
                setAcSuggestions([]);
                return;
            }
        }

        // Tab → cycle element type (only when no autocomplete)
        if (event.key === 'Tab') {
            event.preventDefault();
            const entry = Editor.above(editor, {
                match: n => Element.isElement(n),
            });
            if (entry) {
                const [node, path] = entry;
                const next = nextElementType((node as ScreenplayElementNode).type);
                Transforms.setNodes(editor, { type: next } as Partial<ScreenplayElementNode>, { at: path });
            }
            return;
        }

        // AD-UNIFY: Escape no longer "closes" the room (that routed to the retired
        // ?tab=story carousel). The room is a first-class section now — nothing to
        // exit. Escape still dismisses the autocomplete popup (handled above).

        // Enter → new element with contextual type + auto-uppercase
        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();

            // Auto-uppercase current line before creating next line
            const curEntry = Editor.above(editor, { match: n => Element.isElement(n) });
            if (curEntry) {
                const [curNode, curPath] = curEntry;
                const curType = (curNode as ScreenplayElementNode).type;
                const curText = Node.string(curNode);
                // Uppercase scene headings, characters, and transitions
                if (['scene-heading', 'character', 'transition'].includes(curType) && curText !== curText.toUpperCase()) {
                    const start = Editor.start(editor, curPath);
                    const end = Editor.end(editor, curPath);
                    Transforms.select(editor, { anchor: start, focus: end });
                    Transforms.insertText(editor, curText.toUpperCase());
                }
            }

            const entry = Editor.above(editor, {
                match: n => Element.isElement(n),
            });
            if (entry) {
                const [node, path] = entry;
                const currentType = (node as ScreenplayElementNode).type;
                const nextType = getNextElementType(currentType);

                // If cursor is at end of text, insert new empty element below
                const { selection } = editor;
                if (selection && Range.isCollapsed(selection)) {
                    if (Editor.isEnd(editor, selection.anchor, path)) {
                        // Cursor at end → insert new element after
                        const newNode: ScreenplayElementNode = {
                            type: nextType,
                            id: nextLineId(),
                            children: [{ text: '' }],
                        };
                        Transforms.insertNodes(editor, newNode, { at: Path.next(path) });
                        Transforms.select(editor, Editor.start(editor, Path.next(path)));
                    } else {
                        // Cursor in middle → split and set new type for bottom half
                        Transforms.splitNodes(editor);
                        Transforms.setNodes(
                            editor,
                            { type: nextType, id: nextLineId() } as Partial<ScreenplayElementNode>
                        );
                    }
                }
            }
            return;
        }

        // Ctrl/Cmd + 1-6 → Quick element type (Final Draft-style)
        if (event.metaKey || event.ctrlKey) {
            const elementMap: Record<string, ScreenplayElement> = {
                '1': 'scene-heading',
                '2': 'action',
                '3': 'character',
                '4': 'parenthetical',
                '5': 'dialogue',
                '6': 'transition',
                '7': 'sfx',
            };
            if (elementMap[event.key]) {
                event.preventDefault();
                setElementType(elementMap[event.key]);
                return;
            }
        }

        // Ctrl/Cmd + S → save only (do NOT close)
        if ((event.ctrlKey || event.metaKey) && event.key === 's') {
            event.preventDefault();
            handleSaveOnly();
            return;
        }

        // Ctrl/Cmd + zoom
        if ((event.ctrlKey || event.metaKey) && (event.key === '=' || event.key === '+')) {
            event.preventDefault(); zoomIn(); return;
        }
        if ((event.ctrlKey || event.metaKey) && event.key === '-') {
            event.preventDefault(); zoomOut(); return;
        }
        if ((event.ctrlKey || event.metaKey) && event.key === '0') {
            event.preventDefault(); zoomReset(); return;
        }
    }, [editor, handleCloseAndSync, handleSaveOnly, setElementType, acSuggestions, acIndex, acceptSuggestion, zoomIn, zoomOut, zoomReset]);

    /* ─── Render elements (screenplay formatting) ─── */
    const renderElement = useCallback((props: RenderElementProps) => {
        const { attributes, children, element } = props;
        const el = element as ScreenplayElementNode;
        const elemType = el.type || 'action';

        // Compute element index for highlighting
        const path = ReactEditor.findPath(editor, element);
        const elemIdx = path[0]; // top-level index
        const isHighlighted = highlightedPath !== null && highlightedPath.has(elemIdx);

        // Compute scene number for scene headings
        let sceneNum: number | null = null;
        if (elemType === 'scene-heading') {
            const text = Node.string(element);
            if (text.trim()) {
                // Every heading is a scene number — montage moments too (7, 8, 9…), the SAME numbers the
                // shot list and storyboard use (their shots are 7A, 7B…; numbering moments "7A" would collide).
                const allNodes = editor.children as ScreenplayElementNode[];
                let count = 0;
                for (const n of allNodes) {
                    if (Element.isElement(n) && (n as ScreenplayElementNode).type === 'scene-heading' && Node.string(n).trim()) {
                        count++;
                    }
                    if (n === element) break;
                }
                sceneNum = count;
            }
        }
        // Detect blank lines (empty text action elements)
        const isBlank = elemType === 'action' && !Node.string(element).trim();

        // ── Film Spell-Check: flag an unshootable time-of-day on a scene heading ──
        // Linter only — nothing changes unless the user clicks a suggestion chip.
        let todFinding: import('@/lib/film-spell-check').LintFinding | null = null;
        if (elemType === 'scene-heading') {
            const headingText = Node.string(element);
            if (headingText.trim()) {
                const f = validateHeadingTimeOfDay(headingText);
                if (!f.ok) todFinding = f;
                // v1.20: a montage written as a heading isn't a place — offer to break it into scenes
                if (isSequenceHeading(headingText)) {
                    todFinding = {
                        ok: false, field: 'generic', offenders: [headingText.trim()], chips: [], suggestions: [],
                        message: 'A montage isn\u2019t a place. A scene heading tells the crew where to put the camera, so each moment of the montage needs its own location and time to be shot.',
                    };
                }
            }
        }
        const isMontageHeading = elemType === 'scene-heading' && isSequenceHeading(Node.string(element));
        const isMontageMoment = elemType === 'scene-heading' && montageMoments.has(el.id);
        const applyTod = (newTod: string) => {
            const headingText = Node.string(element);
            const rewritten = replaceHeadingTimeOfDay(headingText, newTod);
            const start = Editor.start(editor, path);
            const end = Editor.end(editor, path);
            Transforms.select(editor, { anchor: start, focus: end });
            Transforms.insertText(editor, rewritten);
        };

        return (
            <div {...attributes} className={`spe-line spe-line--${elemType}${isHighlighted ? ' spe-line--highlighted' : ''}${isBlank ? ' spe-line--blank' : ''}${todFinding ? ' spe-line--fsc-flagged' : ''}${isMontageMoment ? ' spe-line--montage-moment' : ''}`}>
                {sceneNum !== null && (
                    <>
                        <span className="spe-scene-number spe-scene-number--left" contentEditable={false}>{sceneNum}</span>
                        <span className="spe-scene-number spe-scene-number--right" contentEditable={false}>{sceneNum}</span>
                    </>
                )}
                {children}
                {sceneNum !== null && showBreakdown && storyDays?.[el.id] && (
                    <span
                        className="spe-story-day"
                        contentEditable={false}
                        title="Story day — click to change"
                        onMouseDown={(e) => { e.preventDefault(); openStoryDay(el.id); }}
                    >
                        {storyDays[el.id]}
                    </span>
                )}
                {todFinding && (
                    <span className="spe-fsc-flag-slot" contentEditable={false}>
                        <FilmSpellCheckFlag finding={todFinding} onApply={applyTod}
                            action={isMontageHeading ? { label: 'Break into scenes\u2026', onClick: () => openMontageBreakdown(el.id) } : undefined} />
                    </span>
                )}
            </div>
        );
    }, [editor, highlightedPath, showBreakdown, storyDays, openStoryDay, montageMoments, openMontageBreakdown]);

    /* ─── Film Spell-Check: live squiggle across the WHOLE document ───
       Slate decoration — runs on every text leaf as the user types and
       marks each can't-be-shot word (timeless, eternal, formless, void…)
       with an amber wavy underline, on ANY line type (action, description,
       dialogue). Linter only: it never edits the text. */
    const decorate = useCallback(([node, path]: [Node, Path]) => {
        const ranges: Array<Range & Record<string, unknown>> = [];
        if (!Text.isText(node)) return ranges;
        // v1.21: Film Spell-Check findings — the exact words the AI judged unshootable in context.
        if (fscMarksByLine.size > 0 && path.length === 2) {
            const el = editor.children[path[0]] as ScreenplayElementNode | undefined;
            const list = el ? fscMarksByLine.get(el.id) : undefined;
            if (list) {
                let offset = 0; // this text node's start inside the line
                for (let k = 0; k < path[1]; k++) offset += Node.string((el as any).children[k]).length;
                for (const mk of list) {
                    const start = Math.max(0, mk.start - offset);
                    const end = Math.min(node.text.length, mk.end - offset);
                    if (end > start) ranges.push({ anchor: { path, offset: start }, focus: { path, offset: end }, fscFind: mk.findingIndex });
                }
            }
        }
        // v1.10: breakdown marks (only while the Breakdown switch is on).
        if (showBreakdown && marksPerLine.size > 0 && path.length === 2) {
            const el = editor.children[path[0]] as ScreenplayElementNode | undefined;
            const list = el ? marksPerLine.get(el.id) : undefined;
            if (list) {
                for (const m of list) {
                    const start = Math.max(0, Math.min(m.start, node.text.length));
                    const end = Math.max(start, Math.min(m.end, node.text.length));
                    if (end > start) ranges.push({ anchor: { path, offset: start }, focus: { path, offset: end }, [`bd_${m.category}`]: true });
                }
            }
        }
        // v1.19.5: the Film Spell-Check finding you jumped to — just its words.
        if (fscFocus && path.length === 2 && path[0] === fscFocus.lineIdx) {
            const el = editor.children[path[0]] as ScreenplayElementNode | undefined;
            let offset = 0; // this text node's start inside the line
            for (let k = 0; k < path[1]; k++) offset += Node.string((el as any).children[k]).length;
            const start = Math.max(0, fscFocus.start - offset);
            const end = Math.min(node.text.length, fscFocus.end - offset);
            if (end > start) ranges.push({ anchor: { path, offset: start }, focus: { path, offset: end }, fscFocus: true });
        }
        // v1.9: the hovered shot's exact words.
        if (hoveredSpansByLine.size > 0 && path.length === 2) {
            const el = editor.children[path[0]] as ScreenplayElementNode | undefined;
            const spans = el ? hoveredSpansByLine.get(el.id) : undefined;
            if (spans) {
                for (const sp of spans) {
                    const start = Math.max(0, Math.min(sp.start, node.text.length));
                    const end = Math.max(start, Math.min(sp.end, node.text.length));
                    if (end > start) ranges.push({ anchor: { path, offset: start }, focus: { path, offset: end }, shotWords: true });
                }
            }
        }
        return ranges;
    }, [editor, hoveredSpansByLine, showBreakdown, marksPerLine, fscFocus, fscMarksByLine]);

    const renderLeaf = useCallback((props: RenderLeafProps) => {
        const leaf = props.leaf as { fscFind?: number; shotWords?: boolean; fscFocus?: boolean } & Record<string, unknown>;
        const bdCats = BREAKDOWN_CATEGORIES.filter((c) => leaf[`bd_${c.id}`]).map((c) => c.id);
        const hasFind = typeof leaf.fscFind === 'number';
        const cls = [
            hasFind ? 'spe-fsc-word' : '',
            leaf.shotWords ? 'spe-shot-words' : '',
            leaf.fscFocus ? 'spe-fsc-focus' : '',
            ...bdCats.map((c) => `spe-bd spe-bd--${c}`),
        ].filter(Boolean).join(' ');
        if (cls) {
            return (
                <span
                    {...props.attributes}
                    className={cls}
                    data-fsc-index={hasFind ? leaf.fscFind : undefined}
                    title={hasFind
                        ? 'Film Spell-Check — click to see why and what to shoot instead'
                        : bdCats.length ? bdCats.map((c) => BREAKDOWN_LABEL[c]).join(' · ') : undefined}
                >
                    {props.children}
                </span>
            );
        }
        return <span {...props.attributes}>{props.children}</span>;
    }, []);

    /* ─── New Project: clear the editor ─── */
    const handleNewProject = useCallback(async () => {
        if (!(await askConfirm({ message: 'Start a new project? Current unsaved changes will be lost.', okLabel: 'Start new', danger: true }))) return;
        // Reset Slate to a single empty action line
        const emptyNode: ScreenplayElementNode = {
            type: defaultElement,
            id: nextLineId(),
            children: [{ text: '' }],
        };
        // Deselect before modifying tree to avoid DOM resolution errors
        Transforms.deselect(editor);
        Editor.withoutNormalizing(editor, () => {
            const total = editor.children.length;
            for (let i = total - 1; i >= 0; i--) {
                Transforms.removeNodes(editor, { at: [i] });
            }
            Transforms.insertNodes(editor, [emptyNode], { at: [0] });
        });
        setSlateValue([...editor.children] as Descendant[]);
        // v1.8: a NEW project — never blank the current project's screenplay in place.
        // The screenplay store follows the project switch and shows the new blank page.
        useProjectStore.getState().newProject('Untitled Screenplay');
        setTimeout(() => ReactEditor.focus(editor), 0);
    }, [editor, defaultElement]);

    /* ─── Export Project (.storytown ZIP container) ─── */
    const handleSaveProject = useCallback(async () => {
        try {
            await saveStorytownProject(locationRefImages);
        } catch (err) {
            console.error('[ScreenplayEditor] Failed to save:', err);
            toast.error(`Couldn't save the project: ${err instanceof Error ? err.message : String(err)}`);
        }
    }, [locationRefImages]);

    /* ─── Import Project (.storytown ZIP container) ─── */
    const handleLoadProject = useCallback(async () => {
        const loaded = await openStorytownFilePicker();
        if (!loaded) return;

        // Hydrate stores in strict order: project-store → settings → bibles → screenplay → images

        // 0. Project-level state (wizard-store removed — all state lives on project-store now)
        if (loaded.wizardState) {
            const ws = loaded.wizardState;
            if (ws.editorialSettings) usePipelineUIStore.getState().setEditorialSettings(ws.editorialSettings);
            // TRAP t_0d499d29: the AD picked in Settings wins over the project's saved style (always 'classical').
            { const st = activePersonaDirectingStyle() || ws.preferredDirectingStyle; if (st) usePipelineUIStore.getState().setPreferredDirectingStyle(st); }
            if (ws.storySection) usePipelineUIStore.getState().setStorySection(ws.storySection as any);
            console.log('[storytown] Restored project state — conceptId:', ws.selectedConceptId);
        }

        // 1. Settings — migrate legacy .storytown top-level fields into project-store
        if (loaded.titleCard) {
            const projStore = useProjectStore.getState();
            if (loaded.titleCard.title) {
                projStore.updateProjectMeta({ name: loaded.titleCard.title });
            }
        }
        if (loaded.prodSettings) {
            const projStore = useProjectStore.getState();
            if (loaded.prodSettings.format) {
                projStore.updateProjectMeta({ platform: loaded.prodSettings.format as any });
            }
            usePipelineUIStore.getState().setEditorialSettings({
                targetDuration: Number(loaded.prodSettings.targetLength) || usePipelineUIStore.getState().editorialSettings.targetDuration,
                pacing: (loaded.prodSettings.pacing || usePipelineUIStore.getState().editorialSettings.pacing) as any,
            });
            usePipelineUIStore.getState().setPreferredDirectingStyle(activePersonaDirectingStyle() || loaded.prodSettings.directingStyle || usePipelineUIStore.getState().preferredDirectingStyle);
        }

        // 2. Bibles (already restored with object URLs by the utility)
        if (loaded.bibles) useBibleStore.getState().setProductionBibles(loaded.bibles);
        if (loaded.visualStyle) useBibleStore.getState().setVisualStyle(loaded.visualStyle as any);

        // 3. Screenplay → Slate editor
        if (loaded.screenplay?.lines?.length > 0) {
            const { updateLines } = useScreenplayStore.getState();
            updateLines(loaded.screenplay.lines as any, 'import');

            const newNodes = linesToSlateNodes(loaded.screenplay.lines as any);
            Transforms.deselect(editor);
            Editor.withoutNormalizing(editor, () => {
                const total = editor.children.length;
                for (let i = total - 1; i >= 0; i--) {
                    Transforms.removeNodes(editor, { at: [i] });
                }
                Transforms.insertNodes(editor, newNodes, { at: [0] });
            });
            setSlateValue([...editor.children] as Descendant[]);
            (editor as any).history = { undos: [], redos: [] };
        }

        // 4. Location ref images (already restored as object URLs)
        if (loaded.locationRefImages) setLocationRefImages(loaded.locationRefImages);

        // 5. Pipeline sync is NOT needed on load — wizard state (step 0) already
        //    restored the complete output with rich scenes, shots, and beatSheet.
        //    Calling syncToPipeline here would re-parse the raw screenplay text into
        //    bare-bones keyword-parsed scenes, destroying the wizard-generated data.
        console.log('[storytown] Project loaded — skipping syncToPipeline (wizard state already restored)');
        (await import('@/hooks/use-authorship-capture')).joinAuthorshipRecord(loaded);
    }, [editor]);

    /* ─── Derived ─── */
    const totalWords = wordCount;
    const isLight = pageTheme === 'light';
    const pageCount = useMemo(() => {
        const linesList = slateNodesToLines(slateValue);
        let count = 1;
        let height = 0;
        const PAGE_H = 888;
        const LINE_H = 16;
        const CHAR_W = 7.2;
        const WIDTHS: Record<string, number> = {
            'scene-heading': 576, 'action': 576, 'character': 408,
            'dialogue': 396, 'parenthetical': 324, 'transition': 576,
        };
        const PADS: Record<string, number> = {
            'scene-heading': 32, 'action': 16, 'character': 16,
            'dialogue': 0, 'parenthetical': 0, 'transition': 16,
        };
        for (let i = 0; i < linesList.length; i++) {
            const w = WIDTHS[linesList[i].type] || 576;
            const charsPerLine = Math.floor(w / CHAR_W);
            const vis = Math.max(1, Math.ceil((linesList[i].text.length || 1) / charsPerLine));
            const pad = i === 0 ? 0 : (PADS[linesList[i].type] ?? 16);
            const h = vis * LINE_H + pad;
            if (height + h > PAGE_H && i > 0) {
                count++;
                height = vis * LINE_H;
            } else {
                height += h;
            }
        }
        return count;
    }, [slateValue]);

    /* ─── Last saved display ─── */
    const lastSavedLabel = spDoc?.lastModifiedAt
        ? new Date(spDoc.lastModifiedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : '';

    /* ─── TabBar action dispatcher ─── */
    const handleTabAction = useCallback((action: TabBarAction) => {
        switch (action.type) {
            case 'switch': {
                const currentLines = slateNodesToLines(editor.children as ScreenplayElementNode[]);
                storeUpdateLines(currentLines);
                switchTab(action.tabId);
                break;
            }
            case 'close':
                removeTab(action.tabId);
                break;
            case 'use':
                handleUseThisVersion();
                break;
        }
    }, [editor, storeUpdateLines, switchTab, removeTab, handleUseThisVersion]);

    /* ─── Detect scene headings for Navigator ─── */
    const sceneHeadings = useMemo(() => {
        const result: { num: number; text: string; path: Path }[] = [];
        const allNodes = editor.children as ScreenplayElementNode[];
        let count = 0;
        allNodes.forEach((node, idx) => {
            if (Element.isElement(node) && (node as ScreenplayElementNode).type === 'scene-heading') {
                const text = Node.string(node).trim();
                if (text) {
                    count++;
                    result.push({ num: count, text, path: [idx] });
                }
            }
        });
        return result;
    }, [slateValue, editor.children]);

    /* ─── Current scene name for StatusBar ─── */
    const currentSceneName = useMemo(() => {
        const match = sceneHeadings.filter(s => {
            try {
                return editor.selection && s.path[0] <= editor.selection.anchor.path[0];
            } catch { return false; }
        }).pop();
        return match ? match.text : 'No Scene';
    }, [sceneHeadings, editor.selection]);

    // ── Unique locations extracted from scene headings for reference upload ──

    /* ─── Location pictures → Bible (owner 2026-10-29: "Location References go to the Bible") ───
     * Pictures that came in with a loaded .storytown file move into the matching Bible location's
     * Reference Photos (stored as MediaKeys). Moved ones leave locationRefImages (the Bible now saves
     * them); unmatched / full / failed ones stay so the export never loses a picture. One bell per set. */
    const bibleLocations = useBibleStore((s) => s.productionBibles?.locations);
    const locRefBelledRef = useRef<string>('');
    useEffect(() => {
        const names = Object.keys(locationRefImages);
        if (names.length === 0) return;
        const projectId = useProjectStore.getState().project?.id;
        if (!projectId) return;
        const pending: string[] = [];
        void (async () => {
            const { migrateLocationRefsToBible } = await import('@/components/screenplay/location-ref-migration');
            const { putMediaToBin } = await import('@/lib/bin-media');
            const plan = await migrateLocationRefsToBible(locationRefImages, {
                projectId,
                locations: bibleLocations ?? [],
                putMedia: (blob, meta) => putMediaToBin(blob, meta),
                updateLocation: (locId, updates) => bibleActions.updateLocation(locId, updates),
                bell: (msg, detail) => pending.push(detail ? `${msg}\n${detail}` : msg),
            });
            const moved = new Set([...plan.updates.flatMap((u) => u.added.map((a) => a.name)), ...plan.present]);
            if (moved.size > 0) {
                setLocationRefImages((prev) => {
                    const next = { ...prev };
                    for (const n of moved) delete next[n];
                    return next;
                });
            }
            const key = pending.join('|');
            if (key && key !== locRefBelledRef.current) {
                locRefBelledRef.current = key;
                for (const p of pending) { const [m, ...d] = p.split('\n'); toast.warning(m, d.length ? { description: d.join('\n') } : undefined); }
            }
        })().catch((err) => toast.error(`Couldn't move location pictures to the Bible: ${err instanceof Error ? err.message : String(err)}`));
    }, [locationRefImages, bibleLocations]);

    /* ─── Import handler for Navigator ─── */
    const [isImportingPdf, setIsImportingPdf] = useState(false);

    // ONE import door (docs/ad/script-import.md): the Write tab's Import replaces THIS project's script through the
    // same importScreenplayFile as the AD and the top menu — same scenes, characters, dialogue and shot count. The
    // editor follows the store (the sync effect above), so nothing is loaded into Slate by hand here.
    const handleImportFile = async (file: File) => {
        setIsImportingPdf(true);
        try {
            const { importScreenplayFile } = await import('@/lib/screenplay-import');
            const res = await importScreenplayFile(file, { mode: 'replace' });
            if (!res.ok) throw new Error(res.error || 'Screenplay import failed');
            setNavigatorTab('titlecard');
        } catch (err) {
            screenplayAlarm(`"${file.name}" could not be imported.`, err instanceof Error ? err.message : String(err));
        } finally {
            setIsImportingPdf(false);
        }
    };

    /* ─── Jump to scene ─── */

    /* ═══════════ RENDER ═══════════ */
    const editorUI = (
        <>
        <div
            className={`spe-environment spe-mode--writing ${isLight ? 'spe-theme--light' : ''}`}
            data-caret={caretStyle}
            ref={containerRef}
            style={{
                /* AD-UNIFY Option A: the Writer's Room is now an IN-FLOW surface inside
                   the pipeline shell (like Visualize/Muybridge/Finish) — NOT a fixed
                   fullscreen overlay with its own header. It fills the pipeline
                   zoom-wrapper and shares the ONE app header. */
                flex: 1,
                minHeight: 0,
                display: 'flex',
                flexDirection: 'column',
                background: isLight ? 'var(--bg-desk)' : '#08090e',
            }}
        >
            {/* AD-UNIFY Option A: the room no longer renders its OWN <AppHeader>. The
                shared pipeline header (src/app/(pipeline)/layout.tsx) is the only one.
                We still push the ScreenplayToolbar into that shared header's center
                slot via <HeaderCenter> below, so the format/Script controls stay. */}

            {/* Push ScreenplayToolbar controls into the shared AppHeader center slot */}
            <HeaderCenter>
                <ScreenplayToolbar
                    title={titleCard.title || spDoc?.title || concept.title}
                    isDirty={isDirty}
                    onClose={handleCloseAndSync}
                    onNewProject={handleNewProject}
                    onSaveProject={handleSaveProject}
                    onLoadProject={handleLoadProject}
                    onImportFile={handleImportFile}
                    onExportFountain={exportFountain}
                    onExportFdx={exportFdx}
                    onExportPdf={exportPdf}
                    isImportingPdf={isImportingPdf}
                    openMenu={openMenu}
                    onOpenMenuChange={setOpenMenu}
                    writingMode={writingMode}
                    onWritingModeChange={setWritingMode}
                    isFreeform={isFreeform}
                    currentElement={currentElement}
                    activeElements={activeElements}
                    showElementDropdown={showElementDropdown}
                    onToggleElementDropdown={() => setShowElementDropdown(!showElementDropdown)}
                    onChangeElement={setElementType}
                    elementDropdownRef={dropdownRef}
                    showCondensePopover={showCondensePopover}
                    onCondensePopoverChange={setShowCondensePopover}
                    isCondensing={isCondensing}
                    condenseDuration={condenseDuration}
                    onCondenseDurationChange={setCondenseDuration}
                    onCondense={handleCondense}
                    zoom={zoom}
                    onZoomIn={zoomIn}
                    onZoomOut={zoomOut}
                    onZoomReset={zoomReset}
                    showNavigator={showNavigator}
                    onNavigatorToggle={() => setShowNavigator(!showNavigator)}
                    isLight={isLight}
                    onThemeToggle={() => {
                        setPageTheme(p => {
                            const next = p === 'dark' ? 'light' : 'dark';
                            // Sync with global app theme
                            document.documentElement.setAttribute('data-theme', next);
                            localStorage.setItem('storytellingTown_theme', next);
                            // 5c: theme sync → pipeline-ui-store (canonical owner)
                            usePipelineUIStore.getState().setIsDark(next === 'dark');
                            return next;
                        });
                    }}
                />
            </HeaderCenter>
            <HeaderRight>{sidePanelButton}</HeaderRight>

            {/* ════════════ TAB BAR ════════════ */}
            <TabBar
                tabs={tabs}
                activeTabId={activeTabId}
                isRedigesting={isRedigesting}
                onAction={handleTabAction}
            />

            {/* Logline bar removed (owner 2026-10-29: "The logline is twice") — the LOGLINE lives in the Story tab. */}

            {/* ════════════ CONDENSING OVERLAY ════════════ */}
            {isCondensing && (
                <div className="spe-condensing-overlay">
                    <div className="spe-condensing-card">
                        <div className="spe-condensing-icon">✂</div>
                        <div className="spe-condensing-text">Condensing screenplay…</div>
                        <div className="spe-condensing-subtext">
                            Target: {condenseDuration >= 60
                                ? `${Math.floor(condenseDuration / 60)}:${String(condenseDuration % 60).padStart(2, '0')}`
                                : `${condenseDuration}s`}
                        </div>
                        <div className="spe-condensing-bar"><div className="spe-condensing-bar-fill" /></div>
                    </div>
                </div>
            )}


            {/* ════════════ MAIN CONTENT AREA ════════════ */}
            <div className="spe-main-area" style={{ position: 'relative' }}>
                {/* Beats + Treatment moved into the side panel's Story tab (owner 2026-10-29). */}
                {/* ════════════ A/V SCRIPT PAGE (freeform writing mode) ════════════ */}
                {writingMode === 'freeform' && (
                    <div style={{ flex: 1, display: 'flex', overflow: 'auto' }}>
                        <AVScriptEditor
                            concept={concept}
                            onConceptUpdate={onConceptUpdate}
                        />
                    </div>
                )}

                {/* ════════════ THE PAGES (Script mode — always mounted to preserve Slate state) ════════════ */}
                <div style={{ display: (writingMode === 'script') ? 'contents' : 'none' }}>
                <div className={`spe-page-container spe-page-container--align-${showNavigator ? pageAlignment : 'center'}`}>
                    <ScreenplayRecordBanner />
                    <div
                        ref={pageRef}
                        className={`spe-pages-wrapper ${isLight ? 'spe-theme--light' : ''}`}
                        style={{ zoom: zoom / 100 }}
                    >
                        <div className={`spe-page spe-page--slate ${isLight ? 'spe-page--light' : ''}`}>
                            <Slate editor={editor} initialValue={initialValue.current} onChange={handleChange}>
                                {/* STEP 2b: the ONE script right-click menu — Coverage shows the same component. */}
                                <ScriptContextMenu
                                    onOpenChange={handleContextMenuOpenChange}
                                    hasTextSelected={hasTextSelected}
                                    onCopy={() => { document.execCommand('copy'); }}
                                    onPaste={() => { document.execCommand('paste'); }}
                                    onMark={handleMarkBreakdown}
                                    storyDayEnabled={ctxLine?.type === 'scene-heading'}
                                    onStoryDay={() => ctxLine && openStoryDay(ctxLine.id)}
                                    marksUnderCursor={marksUnderCursor}
                                    onRemoveMark={(id) => useScreenplayStore.getState().removeBreakdownMark(id)}
                                    lostCount={lostMarks.length}
                                    onClearLost={handleClearLostMarks}
                                    sizes={createShotSizes}
                                    onCreateShot={handleCreateShot}
                                >
                                        {/* Wrapper is the real DOM node Radix attaches onContextMenu/ref to.
                                            Slate's <Editable> doesn't forward those, so triggering on it
                                            directly lets the native browser menu win. Must be a real box
                                            (not display:contents) or Radix has nothing to anchor the menu to.
                                            Static block: editable's offsetParent stays .spe-page--slate, so
                                            pagination + descendant CSS selectors are unaffected. */}
                                        <div className="spe-editable-ctx-wrap">
                                            <Editable
                                                className={`spe-slate-editable ${isLight ? 'spe-slate-editable--light' : ''}`}
                                                renderElement={renderElement}
                                                renderLeaf={renderLeaf}
                                                decorate={decorate}
                                                onClick={handleEditableClick}
                                                onKeyDown={handleKeyDown}
                                                spellCheck={false}
                                                autoFocus
                                                readOnly={awaitingVersionChoice}
                                                placeholder="Start writing..."
                                            />
                                        </div>
                                </ScriptContextMenu>
                            </Slate>
                        </div>

                        {/* Page gap overlays — covers bottom margin + desk strip + top margin */}
                        {pageBreaks.map((pos, i) => {
                            // The gap overlay must cover:
                            // 1. Bottom margin of page above (80px)
                            // 2. Desk strip (GAP_HEIGHT = 40px)
                            // 3. Top margin of page below (96px)
                            const BOTTOM_MARGIN = 80;
                            const TOP_MARGIN = 96;
                            const totalGapHeight = BOTTOM_MARGIN + GAP_HEIGHT + TOP_MARGIN;
                            // Position starts at the break point minus the bottom margin
                            // (the break pos already includes bottom margin offset from pagination)
                            return (
                                <div
                                    key={i}
                                    className="spe-page-gap"
                                    contentEditable={false}
                                    style={{
                                        position: 'absolute',
                                        left: 0,
                                        right: 0,
                                        top: pos - BOTTOM_MARGIN,
                                        height: totalGapHeight,
                                    }}
                                >
                                    <div className="spe-page-gap-bottom-edge" />
                                    <div className="spe-page-gap-space">
                                        <span className="spe-page-gap-number">{i + 2}</span>
                                    </div>
                                    <div className="spe-page-gap-top-edge" />
                                </div>
                            );
                        })}

                        {/* (MORE) / (CONT'D) dialogue split markers */}
                        {dialogueMarkers.map((marker, i) => (
                            <div
                                key={`marker-${i}`}
                                className={`spe-dialogue-marker spe-dialogue-marker--${marker.type}`}
                                contentEditable={false}
                                style={{
                                    position: 'absolute',
                                    top: marker.top,
                                    left: 0,
                                    right: 0,
                                    pointerEvents: 'none',
                                }}
                            >
                                {marker.type === 'more'
                                    ? '(MORE)'
                                    : marker.characterName
                                }
                            </div>
                        ))}
                    </div>
                </div>
                </div>


                {/* ════════════ NAVIGATOR PANEL (all modes) ════════════ */}
                {showNavigator && (
                    <NavigatorPanel
                        isLight={isLight}
                        navWidth={navWidth}
                        onNavWidthChange={setNavWidth}
                        zoom={zoom}
                        navigatorTab={navigatorTab}
                        onNavigatorTabChange={setNavigatorTab as any}
                        titleCard={titleCard}
                        onTitleCardChange={setTitleCard as any}
                        storyLogline={storyLogline}
                        onStoryLoglineChange={setStoryLogline}
                        storyNarrative={storyNarrative}
                        onStoryNarrativeChange={setStoryNarrative}
                        storyWorld={storyWorld}
                        onStoryWorldChange={setStoryWorld}
                        generateStoryIdentity={generateStoryIdentity}
                        isGeneratingIdentity={isGeneratingIdentity}
                        analyzeScreenplay={analyzeScreenplay}
                        analysisState={analysisState}
                        visionReport={visionReport}
                        visionAnswers={visionAnswers}
                        onVisionAnswersChange={setVisionAnswers}
                        handleEnrichWithAnswers={handleEnrichWithAnswers}
                        conceptId={conceptId}
                        onScreenplayCreated={() => setShowNavigator(true)}
                        prodSettings={prodSettings}
                        onProdSettingsChange={setProdSettings as any}
                        directingStyleId={directingStyleId}
                        onDirectingStyleIdChange={setDirectingStyleId}
                        openCraftSelect={openCraftSelect}
                        onOpenCraftSelectChange={setOpenCraftSelect as any}
                        craftSelectRef={craftSelectRef}
                        sceneGraph={sceneGraph}
                        spDoc={spDoc}
                        handleShotClick={handleShotClick}
                        onShotHoverClear={() => useShotLinkStore.getState().setHovered(null)}
                        onClose={() => setShowNavigator(false)}
                        handleCloseAndSync={handleCloseAndSync}
                        handleGoToStoryBible={handleGoToStoryBible}
                    />
                )}
            </div>

                {/* ════════════ MIROFISH SIDECAR ════════════ */}
                {showSidecar && (
                    <SidecarPanel
                        onClose={() => setShowSidecar(false)}
                    />
                )}

            {/* ════════════ AUTOCOMPLETE POPUP ════════════ */}
            {acSuggestions.length > 0 && acAnchor && (
                <div
                    ref={acRef}
                    className="spe-autocomplete-popup"
                    style={{ top: acAnchor.top, left: acAnchor.left }}
                >
                    {acSuggestions.map((s, i) => (
                        <div
                            key={s}
                            className={`spe-autocomplete-item ${i === acIndex ? 'spe-autocomplete-item--active' : ''}`}
                            onMouseDown={(e) => { e.preventDefault(); acceptSuggestion(s); }}
                            onMouseEnter={() => setAcIndex(i)}
                        >
                            {s}
                        </div>
                    ))}
                    <div className="spe-autocomplete-hint">Tab to accept · Esc to dismiss</div>
                </div>
            )}

            {/* v1.10 Story day */}
            <Dialog open={!!storyDayEdit} onOpenChange={(o) => { if (!o) setStoryDayEdit(null); }}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>Story day</DialogTitle>
                        <DialogDescription>
                            {storyDayEdit?.heading}<br />
                            The day in the story this scene happens on, not its place in the movie. Scenes on the same story day share wardrobe and makeup.
                        </DialogDescription>
                    </DialogHeader>
                    <form
                        className="spe-story-day-form"
                        onSubmit={(e) => {
                            e.preventDefault();
                            if (!storyDayEdit) return;
                            if (useScreenplayStore.getState().setStoryDay(storyDayEdit.lineId, storyDayEdit.value)) setStoryDayEdit(null);
                        }}
                    >
                        <input
                            autoFocus
                            className="spe-story-day-input"
                            value={storyDayEdit?.value ?? ''}
                            maxLength={40}
                            placeholder="Day 1 · Day -15 · Flashback 1987"
                            onChange={(e) => setStoryDayEdit((d) => (d ? { ...d, value: e.target.value } : d))}
                        />
                        <div className="spe-story-day-presets">
                            {['Day 1', 'Day 2', 'Day 3', 'Night 1', 'Flashback'].map((p) => (
                                <button type="button" key={p} onClick={() => setStoryDayEdit((d) => (d ? { ...d, value: p } : d))}>{p}</button>
                            ))}
                        </div>
                        <DialogFooter>
                            {storyDays?.[storyDayEdit?.lineId ?? ''] && (
                                <button type="button" className="spe-story-day-btn" onClick={() => {
                                    if (storyDayEdit && useScreenplayStore.getState().setStoryDay(storyDayEdit.lineId, '')) setStoryDayEdit(null);
                                }}>Clear</button>
                            )}
                            <button type="button" className="spe-story-day-btn" onClick={() => setStoryDayEdit(null)}>Cancel</button>
                            <button type="submit" className="spe-story-day-btn is-primary">Save</button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <MontageBreakdownDialog request={montageReq} onClose={() => setMontageReq(null)} onAccept={acceptMontage} />

            {/* ════════════ STATUS BAR ════════════ */}
            {/* STEP 2b: the ONE bottom bar — Coverage shows the same component. */}
            <ScriptBottomBar
                breakdown={{
                    on: showBreakdown,
                    count: breakdownMarks?.length ?? 0,
                    lost: lostMarks.length,
                    onToggle: () => setShowBreakdown(!showBreakdown),
                }}
                filmCheck={{
                    status: filmCheck.status,
                    hasRun: filmCheck.hasRun,
                    findings: filmCheck.findings,
                    onClick: () => {
                        if (filmCheck.status === 'running') return;
                        if (!filmCheck.hasRun || filmCheck.status === 'error') {
                            filmCheck.run(screenplayPrintout(slateNodesToLines(editor.children)), { force: true });
                            setFilmCheckPanelOpen(true);
                            return;
                        }
                        setFilmCheckPanelOpen(o => !o);
                    },
                }}
                status={{
                    pageCount,
                    currentScene: currentSceneName,
                    currentElement,
                    defaultElement,
                    isDirty,
                    lastSavedLabel,
                    totalWords,
                    zoom,
                    onZoomIn: zoomIn,
                    onZoomOut: zoomOut,
                    onZoomReset: zoomReset,
                    isLight,
                }}
            />

            {/* ════════════ FILM SPELL-CHECK PANEL ════════════ */}
            <FilmCheckPanel
                open={filmCheckPanelOpen}
                status={filmCheck.status}
                findings={filmCheck.findings}
                error={filmCheck.error}
                hasRun={filmCheck.hasRun}
                truncated={filmCheck.truncated}
                onClose={() => setFilmCheckPanelOpen(false)}
                onRerun={() => filmCheck.run(screenplayPrintout(slateNodesToLines(editor.children)), { force: true })}
                onJumpTo={handleFilmCheckJump}
                onAccept={handleFilmCheckAccept}
                onLeave={filmCheck.leave}
                unplaced={fscPlaced.unplaced}
            />
            {/* v1.21 the card a script mark opens */}
            <FilmCheckMarkCard
                open={!!fscCard && !!filmCheck.findings[fscCard.index]}
                rect={fscCard?.rect ?? null}
                finding={fscCard ? filmCheck.findings[fscCard.index] ?? null : null}
                onClose={() => setFscCard(null)}
                onAccept={() => { if (!fscCard) return; const f = filmCheck.findings[fscCard.index]; setFscCard(null); if (f) handleFilmCheckAccept(f.quote, f.suggestion, fscCard.index); }}
                onLeave={() => { if (!fscCard) return; filmCheck.leave(fscCard.index); setFscCard(null); }}
            />
        </div >
        </>
    );

    // AD-UNIFY Option A: render IN-FLOW inside the pipeline shell instead of
    // createPortal(document.body). The room used to portal itself to the body as a
    // fixed fullscreen overlay (its own second header, z-index 5000); now it is
    // normal content of the pipeline zoom-wrapper, sharing the ONE app header.
    // Mount gate prevents an SSR/client hydration mismatch (null on server + first
    // client paint, real UI after mount).
    if (!mounted) return null;
    return editorUI;
}
