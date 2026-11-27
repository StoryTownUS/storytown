/* ═══════════════════════════════════════════════════════════════
   Story Town — Screenplay Store (v1.8: ONE SOURCE)
   docs/design/screenplay-one-source.md

   The screenplay is ONE record saved in the project:
     narrative → concept.screenplayDoc   (printout: concept.screenplay)
     freeform  → concept.visualScriptDoc (printout: concept.visualScript)
   This store is a VIEW of that record for the editor. It reads the record and
   writes the record — nothing else. The browser keeps no copy of its own.

   It NEVER re-guesses formatting of a project's screenplay. The guesser
   (formatOutsideText) runs only for text entering from outside (an AI cut, a
   regeneration) and — once — for pre-v1.8 projects that have no formatted copy
   anywhere, in which case the writer is told and asked to check.

   Every failure is LOUD: toast + bell (screenplay-alarm). Never silent.
   ═══════════════════════════════════════════════════════════════ */

import { create } from 'zustand';
import { sameMark, cleanStoryDay, type BreakdownCategory } from '@/lib/script-breakdown';
import type { ScriptSpan } from '@/lib/shot-script-link';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import {
    nextLineId,
    computeWordCount,
    computeLineCount,
    computePageCount,
} from '@/lib/screenplay-model';
import {
    type ScreenplayRecord,
    type ScreenplayRecordSource,
    type ScreenplayCut,
    makeRecord,
    cloneLines,
    sameLines,
    sameWords,
    hasContent,
    screenplayPrintout,
    formatOutsideText,
} from '@/lib/screenplay-record';
import { screenplayAlarm, screenplayNotice } from '@/lib/screenplay-alarm';
import { useProjectStore } from '@/stores/project-store';
import type { GeneratedConcept } from '@/lib/types';
import { ensureStoryConcept } from '@/lib/ensure-story-concept';

/* ─── Schema Version (of the old browser copies — read for migration only) ─── */
const SCHEMA_VERSION = 1;

/* ─── Tab type ─── */
export interface ScreenplayTab {
    id: string;      // 'original' or generated id like 'cut-1710000000'
    label: string;   // 'Original', '60s Cut', etc.
    conceptId: number;
}

/* ─── Document shape the editor works with (a view of the record) ─── */
export interface ScreenplayDocument {
    version: number;
    conceptId: number;
    title: string;
    lines: ScreenplayLine[];
    lastModifiedAt: number;
    hasUserEdits: boolean;
    source: 'wizard' | 'manual' | 'imported';
}

/** A pre-v1.8 project whose browser copy and project text disagree. The writer picks. */
export interface MigrationConflict {
    conceptId: number;
    /** The formatted copy found in this browser */
    browserLines: ScreenplayLine[];
    /** The project's saved text (words only) */
    projectText: string;
}

/* ─── Store State ─── */
export interface ScreenplayStoreState {
    document: ScreenplayDocument | null;
    tabs: ScreenplayTab[];
    activeTabId: string;
    isHydrated: boolean;
    isDirty: boolean;
    wordCount: number;
    lineCount: number;
    pageCount: number;

    /** The formatting was rebuilt from plain text and the writer hasn't checked it yet. */
    needsReview: boolean;
    /** Waiting for the writer to choose between two versions. Nothing is saved until they do. */
    migrationConflict: MigrationConflict | null;

    loadForProject: (projectId: string, conceptTitle?: string, wizardScreenplay?: string) => void;
    /** @deprecated Use loadForProject */
    loadForConcept: (conceptId: number, conceptTitle: string, wizardScreenplay?: string) => void;

    updateLines: (lines: ScreenplayLine[], source?: ScreenplayRecordSource) => void;
    updateLine: (lineId: string, text: string, type?: ScreenplayLine['type']) => void;
    insertLineAfter: (afterIndex: number, type: ScreenplayLine['type']) => void;
    deleteLine: (index: number) => void;
    setLineType: (index: number, type: ScreenplayLine['type']) => void;
    setTitle: (title: string) => void;
    save: () => void;
    handleWizardRegeneration: (newScreenplayText: string) => 'replaced' | 'conflict';
    replaceWithRegenerated: () => void;
    keepCurrentDraft: () => void;
    reset: () => void;

    /** Writer checked the rebuilt formatting — clear the banner. */
    markReviewed: () => void;
    /** Writer's choice for a pre-v1.8 conflict. */
    resolveMigration: (choice: 'browser' | 'project') => void;
    /** Writer chose the open cut AS the screenplay: its lines become the main record. */
    promoteActiveCut: () => boolean;
    /** Writer marks a name as a character (e.g. one who never speaks). Saved in the record. */
    markCharacter: (name: string) => boolean;
    /** v1.10 breakdown: attach a category to exact words. Never edits the text. */
    addBreakdownMark: (category: BreakdownCategory, spans: ScriptSpan[]) => boolean;
    removeBreakdownMark: (id: string) => boolean;
    /** v1.10: the story day for a scene ('' clears it). */
    setStoryDay: (sceneLineId: string, day: string) => boolean;

    addTab: (label: string, screenplayText: string) => void;
    switchTab: (tabId: string) => void;
    removeTab: (tabId: string) => void;
}

/* ═══════════════════════════════════════════════════════════════
   Record access
   ═══════════════════════════════════════════════════════════════ */

type DocField = 'screenplayDoc' | 'visualScriptDoc';

/** Which record the script page edits. ALWAYS the screenplay (screenplayDoc / screenplay):
 *  Freeform's page is the A/V editor, which owns concept.visualScript (its own JSON rows).
 *  Before, flipping the project to Freeform reloaded this store from visualScript and could
 *  "rebuild" (= overwrite) the A/V script as screenplay lines, and switched the hidden shot list
 *  off the real screenplay. Script ⇄ Freeform is now one switch (src/lib/write-format.ts); this
 *  store never follows it. */
function activeMode(): 'narrative' | 'freeform' {
    return 'narrative';
}
function docField(): DocField {
    return activeMode() === 'freeform' ? 'visualScriptDoc' : 'screenplayDoc';
}
function textField(): 'screenplay' | 'visualScript' {
    return activeMode() === 'freeform' ? 'visualScript' : 'screenplay';
}

function activeConcept(): GeneratedConcept | null {
    const p = useProjectStore.getState().project;
    if (!p?.concepts?.length) return null;
    if (p.selectedConceptId != null) {
        return p.concepts.find((c) => c.id === p.selectedConceptId) ?? null;
    }
    return null;
}

function recordOf(c: GeneratedConcept | null): ScreenplayRecord | undefined {
    if (!c) return undefined;
    return (c as any)[docField()] as ScreenplayRecord | undefined;
}

/** Make sure there is a concept to hold the screenplay. A blank project (no stories
 *  yet) gets one. If there are several stories and none is selected, we do NOT guess
 *  which one to write into — the caller raises the alarm. */
function ensureConcept(): GeneratedConcept | null {
    return ensureStoryConcept();
}

/** Stamp of the last record THIS store wrote/loaded — lets the subscription tell
 *  our own writes from outside edits (rename, import elsewhere, another tab). */
let _lastStamp = 0;
let _writing = false;

/**
 * Write the record. The ONLY way this store saves. Returns false (loudly) on failure.
 * `mutate` receives a fresh copy of the current record (or null) and returns the new one.
 */
function commit(
    build: (prev: ScreenplayRecord | null) => ScreenplayRecord,
): boolean {
    _writing = true; // our own writes (incl. creating/selecting a concept) must not re-trigger a reload
    try {
        return commitInner(build);
    } finally {
        _writing = false;
    }
}

function commitInner(
    build: (prev: ScreenplayRecord | null) => ScreenplayRecord,
): boolean {
    const concept = ensureConcept();
    if (!concept) {
        screenplayAlarm(
            'Your screenplay could not be saved: no story is selected in this project.',
            'Open or create a project (or pick a story), then keep writing. Your text is still on screen.',
        );
        return false;
    }
    const prev = recordOf(concept) ?? null;
    const next = build(prev);
    const field = docField();
    if (field === 'screenplayDoc') {
        useProjectStore.getState().updateConcept(concept.id, { screenplayDoc: next });
    } else {
        // Freeform record: write the record and its printout together.
        useProjectStore.getState().updateConcept(concept.id, {
            visualScriptDoc: next,
            visualScript: screenplayPrintout(next.lines),
        } as Partial<GeneratedConcept>);
    }
    const saved = recordOf(activeConcept());
    if (!saved || saved.updatedAt !== next.updatedAt) {
        screenplayAlarm(
            'Your last change to the screenplay was NOT saved.',
            'The project refused the write (see the bell for the reason). Your text is still on screen — try again or reload.',
        );
        return false;
    }
    _lastStamp = saved.updatedAt;
    return true;
}

/* ═══════════════════════════════════════════════════════════════
   Pre-v1.8 browser copies (migration ONLY — never written again)
   ═══════════════════════════════════════════════════════════════ */

/** Find the newest formatted browser copy for this project under ANY user scope
 *  (the login can briefly read as 'anon' — the copy may sit under either key). */
function findBrowserCopy(projectId: string): ScreenplayLine[] | null {
    let best: { lines: ScreenplayLine[]; at: number } | null = null;
    try {
        const suffix = `screenplay:project-${projectId}`;
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k || !k.endsWith(suffix)) continue;
            const raw = localStorage.getItem(k);
            if (!raw) continue;
            const doc = JSON.parse(raw) as ScreenplayDocument;
            if (doc?.version !== SCHEMA_VERSION || !Array.isArray(doc.lines)) continue;
            if (!hasContent(doc.lines)) continue;
            const at = doc.lastModifiedAt || 0;
            if (!best || at > best.at) best = { lines: doc.lines, at };
        }
    } catch (e) {
        screenplayAlarm(
            'Could not read this browser\u2019s saved screenplay formatting.',
            e instanceof Error ? e.message : String(e),
        );
    }
    return best ? cloneLines(best.lines) : null;
}

/* ═══════════════════════════════════════════════════════════════ */

function recompute(lines: ScreenplayLine[]) {
    return {
        wordCount: computeWordCount(lines),
        lineCount: computeLineCount(lines),
        pageCount: computePageCount(lines),
    };
}

function viewDoc(conceptId: number, title: string, lines: ScreenplayLine[], hasUserEdits: boolean): ScreenplayDocument {
    return {
        version: SCHEMA_VERSION,
        conceptId,
        title,
        lines: cloneLines(lines),
        lastModifiedAt: Date.now(),
        hasUserEdits,
        source: 'manual',
    };
}

function blankLines(): ScreenplayLine[] {
    const type = activeMode() === 'freeform' ? 'narration' : 'action';
    return [{ id: nextLineId(), type, text: '' }];
}

function tabsFor(conceptId: number, rec: ScreenplayRecord | null | undefined): ScreenplayTab[] {
    return [
        { id: 'original', label: 'Original', conceptId },
        ...((rec?.cuts ?? []).map((c) => ({ id: c.id, label: c.label, conceptId }))),
    ];
}

/** Lines shown for a tab, read straight from the record. */
function linesForTab(rec: ScreenplayRecord, tabId: string): ScreenplayLine[] | null {
    if (tabId === 'original') return rec.lines;
    return rec.cuts?.find((c) => c.id === tabId)?.lines ?? null;
}

let _pendingRegeneratedText: string | null = null;

/* ═══════════════════════════════════════════════════════════════ */

export const useScreenplayStore = create<ScreenplayStoreState>((set, get) => {

    /** Show the record (or a blank page) in the editor. Never writes. */
    function showRecord(rec: ScreenplayRecord | null | undefined, concept: GeneratedConcept | null, tabId = 'original') {
        const cid = concept?.id ?? 0;
        const title = concept?.title || useProjectStore.getState().project?.name || 'Untitled';
        let lines = rec ? linesForTab(rec, tabId) : null;
        let activeTabId = tabId;
        if (!lines) { lines = rec?.lines ?? blankLines(); activeTabId = 'original'; }
        if (rec) _lastStamp = rec.updatedAt;
        set({
            document: viewDoc(cid, title, lines, !!rec),
            tabs: tabsFor(cid, rec),
            activeTabId,
            isHydrated: true,
            isDirty: false,
            needsReview: !!rec?.needsReview,
            migrationConflict: null,
            ...recompute(lines),
        });
    }

    /** Save the editor's lines into the record for the active tab. */
    function saveLines(lines: ScreenplayLine[], source: ScreenplayRecordSource = 'editor'): boolean {
        if (get().migrationConflict) {
            screenplayAlarm(
                'Choose which version of the screenplay to keep first.',
                'Two different versions were found. Nothing is saved until you pick one.',
            );
            return false;
        }
        const tabId = get().activeTabId;
        return commit((prev) => {
            if (tabId === 'original' || !prev) {
                const rec = makeRecord(lines, prev ? (prev.source === 'editor' ? 'editor' : source) : source, prev);
                if (prev?.cuts) rec.cuts = prev.cuts;
                if (prev?.characterMarks) rec.characterMarks = prev.characterMarks;
                if (prev?.needsReview) rec.needsReview = true; // only the writer clears it
                return rec;
            }
            const rec = makeRecord(prev.lines, prev.source, prev);
            rec.cuts = (prev.cuts ?? []).map((c) => (c.id === tabId ? { ...c, lines: cloneLines(lines) } : c));
            if (prev.characterMarks) rec.characterMarks = prev.characterMarks;
            if (prev.needsReview) rec.needsReview = true;
            return rec;
        });
    }

    /** Apply an edit: update the view, then save the record (loud on failure). */
    function applyLines(lines: ScreenplayLine[], source?: ScreenplayRecordSource) {
        let { document } = get();
        if (!document) {
            // Not shown yet (e.g. a file imported into a project just created) — load the
            // project's record first, then apply the change on top of it.
            const pid = useProjectStore.getState().project?.id;
            if (pid) get().loadForProject(pid);
            document = get().document;
        }
        if (!document) {
            screenplayAlarm('The screenplay isn\u2019t loaded yet — that change was not saved.', 'Wait a moment and try again.');
            return;
        }
        if (sameLines(document.lines, lines)) return;
        // Rule 7 (Sacred Input): never let an empty editor erase a written screenplay.
        if (hasContent(document.lines) && !hasContent(lines)) {
            const rec = recordOf(activeConcept());
            if (rec && hasContent(rec.lines)) {
                screenplayAlarm(
                    'The screenplay was about to be erased. That was stopped — nothing changed.',
                    'If you really want an empty script, delete the text in smaller parts.',
                );
                return;
            }
        }
        const updated: ScreenplayDocument = { ...document, lines: cloneLines(lines), lastModifiedAt: Date.now(), hasUserEdits: true };
        set({ document: updated, isDirty: true, ...recompute(lines) });
        if (saveLines(lines, source)) set({ isDirty: false });
    }

    return {
        document: null,
        tabs: [],
        activeTabId: 'original',
        isHydrated: false,
        isDirty: false,
        wordCount: 0,
        lineCount: 0,
        pageCount: 1,
        needsReview: false,
        migrationConflict: null,

        /* ─── Load: show the project's record. Never guesses an existing screenplay. ─── */
        loadForProject(projectId) {
            const project = useProjectStore.getState().project;
            if (!project || project.id !== projectId) {
                // Project not in memory yet — the project subscription will call us again.
                return;
            }
            const concept = activeConcept() ?? (project.concepts?.length === 1 ? project.concepts[0] : null);
            const rec = recordOf(concept);
            if (rec) {
                // Same record already on screen → nothing to do (keeps the cursor still).
                const cur = get().document;
                if (cur && get().isHydrated && _lastStamp === rec.updatedAt && cur.conceptId === concept!.id) return;
                showRecord(rec, concept, get().activeTabId);
                return;
            }

            // ── No record yet: a pre-v1.8 project (or a brand-new one) ──
            const text = ((concept as any)?.[textField()] as string | undefined) ?? '';
            const browser = findBrowserCopy(projectId);

            if (browser) {
                if (!text.trim() || sameWords(browser, text)) {
                    // The formatted copy matches the project's words → adopt it. Nothing changes on screen.
                    showRecord(null, concept);
                    set({ document: viewDoc(concept?.id ?? 0, concept?.title || project.name, browser, true), ...recompute(browser) });
                    if (commit((prev) => makeRecord(browser, 'migrated-browser', prev))) {
                        showRecord(recordOf(activeConcept()), activeConcept());
                    }
                    return;
                }
                // Words differ → the writer decides. Show their formatted copy; save nothing yet.
                set({
                    document: viewDoc(concept?.id ?? 0, concept?.title || project.name, browser, true),
                    tabs: tabsFor(concept?.id ?? 0, null),
                    activeTabId: 'original',
                    isHydrated: true,
                    isDirty: false,
                    needsReview: false,
                    migrationConflict: { conceptId: concept?.id ?? 0, browserLines: browser, projectText: text },
                    ...recompute(browser),
                });
                screenplayNotice(
                    'Two different versions of this screenplay were found. Choose which one to keep.',
                    'Nothing is saved until you choose.',
                );
                return;
            }

            if (text.trim()) {
                // No formatted copy anywhere. Format ONCE from the words, and say so.
                const lines = formatOutsideText(text);
                if (commit((prev) => makeRecord(lines, 'rebuilt-from-text', prev, true))) {
                    showRecord(recordOf(activeConcept()), activeConcept());
                    screenplayNotice(
                        'This screenplay\u2019s formatting was rebuilt from its text — please check it.',
                        'No formatted copy was found (for example, a new computer). Fix anything that looks wrong, then press \u201cLooks right\u201d.',
                    );
                }
                return;
            }

            // Brand-new / empty: show a blank page. The record is created on the first keystroke.
            showRecord(null, concept);
        },

        loadForConcept(_conceptId, conceptTitle, wizardScreenplay) {
            const projectId = useProjectStore.getState().project?.id;
            if (projectId) {
                get().loadForProject(projectId, conceptTitle, wizardScreenplay);
            } else {
                screenplayAlarm('The screenplay can\u2019t open: no project is loaded.', 'Open a project first.');
            }
        },

        /* ─── Edits: every one goes straight into the record ─── */
        updateLines(lines, source) {
            applyLines(lines, source);
        },

        updateLine(lineId, text, type) {
            const doc = get().document;
            if (!doc) return;
            applyLines(doc.lines.map((l) => (l.id === lineId ? { ...l, text, ...(type ? { type } : {}) } : l)));
        },

        insertLineAfter(afterIndex, type) {
            const doc = get().document;
            if (!doc) return;
            const lines = cloneLines(doc.lines);
            lines.splice(afterIndex + 1, 0, { id: nextLineId(), type, text: '' });
            applyLines(lines);
        },

        deleteLine(index) {
            const doc = get().document;
            if (!doc || doc.lines.length <= 1) return;
            applyLines(doc.lines.filter((_, i) => i !== index));
        },

        setLineType(index, type) {
            const doc = get().document;
            if (!doc) return;
            applyLines(doc.lines.map((l, i) => (i === index ? { ...l, type } : l)));
        },

        setTitle(title) {
            const doc = get().document;
            if (!doc) return;
            set({ document: { ...doc, title } });
        },

        /* ─── Ctrl+S: write the project to disk/cloud now ─── */
        save() {
            const doc = get().document;
            if (!doc) return;
            if (get().isDirty && !saveLines(doc.lines)) return;
            useProjectStore.getState().saveNow();
            set({ isDirty: false });
        },

        /* ─── A fresh AI draft (outside text entering the project) ─── */
        handleWizardRegeneration(newScreenplayText) {
            const rec = recordOf(activeConcept());
            if (!rec || !hasContent(rec.lines)) {
                const lines = formatOutsideText(newScreenplayText);
                if (commit((prev) => makeRecord(lines, 'generated', prev))) {
                    showRecord(recordOf(activeConcept()), activeConcept());
                }
                return 'replaced';
            }
            // The writer has a screenplay → never replace it without asking.
            _pendingRegeneratedText = newScreenplayText;
            return 'conflict';
        },

        replaceWithRegenerated() {
            if (!_pendingRegeneratedText) return;
            const lines = formatOutsideText(_pendingRegeneratedText);
            _pendingRegeneratedText = null;
            if (commit((prev) => makeRecord(lines, 'generated', prev))) {
                showRecord(recordOf(activeConcept()), activeConcept());
            }
        },

        keepCurrentDraft() {
            _pendingRegeneratedText = null;
        },

        /* ─── Reset the VIEW (e.g. sign-out). Never touches the project's record. ─── */
        reset() {
            _pendingRegeneratedText = null;
            _lastStamp = 0;
            set({
                document: null,
                tabs: [],
                activeTabId: 'original',
                isHydrated: false,
                isDirty: false,
                wordCount: 0,
                lineCount: 0,
                pageCount: 1,
                needsReview: false,
                migrationConflict: null,
            });
        },

        markReviewed() {
            const doc = get().document;
            if (!doc) return;
            if (commit((prev) => {
                const rec = makeRecord(prev?.lines ?? doc.lines, prev?.source ?? 'editor', prev);
                if (prev?.cuts) rec.cuts = prev.cuts;
                return rec; // needsReview dropped
            })) {
                set({ needsReview: false });
            }
        },

        resolveMigration(choice) {
            const conflict = get().migrationConflict;
            if (!conflict) return;
            set({ migrationConflict: null });
            if (choice === 'browser') {
                if (commit((prev) => makeRecord(conflict.browserLines, 'migrated-browser', prev))) {
                    showRecord(recordOf(activeConcept()), activeConcept());
                }
            } else {
                const lines = formatOutsideText(conflict.projectText);
                if (commit((prev) => makeRecord(lines, 'rebuilt-from-text', prev, true))) {
                    showRecord(recordOf(activeConcept()), activeConcept());
                    screenplayNotice(
                        'The project\u2019s version was kept. Its formatting was rebuilt from text — please check it.',
                    );
                }
            }
        },

        markCharacter(name) {
            const clean = name.replace(/\s+/g, ' ').trim();
            if (!clean) return false;
            const rec = recordOf(activeConcept());
            if ((rec?.characterMarks ?? []).some((m) => m.toUpperCase() === clean.toUpperCase())) return true;
            return commit((prev) => {
                const base = prev ?? makeRecord(get().document?.lines ?? blankLines(), 'editor', null);
                const next = makeRecord(base.lines, base.source, prev);
                if (base.cuts) next.cuts = base.cuts;
                if (base.needsReview) next.needsReview = true;
                next.characterMarks = [...(base.characterMarks ?? []), clean];
                return next;
            });
        },

        addBreakdownMark(category, spans) {
            if (!spans.length || spans.some((sp) => sp.end <= sp.start || !sp.quote.trim())) {
                screenplayAlarm('Select the words to mark first.', `Category: ${category}`);
                return false;
            }
            const rec = recordOf(activeConcept());
            if ((rec?.breakdownMarks ?? []).some((m) => sameMark(m, { category, spans }))) return true;
            return commit((prev) => {
                const base = prev ?? makeRecord(get().document?.lines ?? blankLines(), 'editor', null);
                const next = makeRecord(base.lines, base.source, base);
                if (base.cuts) next.cuts = base.cuts;
                if (base.needsReview) next.needsReview = true;
                next.breakdownMarks = [
                    ...(next.breakdownMarks ?? []),
                    { id: `bd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, category, spans: spans.map((sp) => ({ ...sp })), createdAt: Date.now() },
                ];
                return next;
            });
        },

        removeBreakdownMark(id) {
            const rec = recordOf(activeConcept());
            if (!rec?.breakdownMarks?.some((m) => m.id === id)) {
                screenplayAlarm('That breakdown mark could not be found.', `Mark: ${id}`);
                return false;
            }
            return commit((prev) => {
                const base = prev ?? rec;
                const next = makeRecord(base.lines, base.source, base);
                if (base.cuts) next.cuts = base.cuts;
                if (base.needsReview) next.needsReview = true;
                const left = (next.breakdownMarks ?? []).filter((m) => m.id !== id);
                if (left.length) next.breakdownMarks = left; else delete next.breakdownMarks;
                return next;
            });
        },

        setStoryDay(sceneLineId, day) {
            const clean = cleanStoryDay(day);
            const rec = recordOf(activeConcept());
            const lines = rec?.lines ?? get().document?.lines ?? [];
            if (!lines.some((l) => l.id === sceneLineId && l.type === 'scene-heading')) {
                screenplayAlarm('Story day can only be set on a scene heading.', `Line: ${sceneLineId}`);
                return false;
            }
            if ((rec?.storyDays?.[sceneLineId] ?? '') === clean) return true;
            return commit((prev) => {
                const base = prev ?? makeRecord(lines, 'editor', null);
                const next = makeRecord(base.lines, base.source, base);
                if (base.cuts) next.cuts = base.cuts;
                if (base.needsReview) next.needsReview = true;
                const days = { ...(next.storyDays ?? {}) };
                if (clean) days[sceneLineId] = clean; else delete days[sceneLineId];
                if (Object.keys(days).length) next.storyDays = days; else delete next.storyDays;
                return next;
            });
        },

        promoteActiveCut() {
            const tabId = get().activeTabId;
            if (tabId === 'original') return true;
            const rec = recordOf(activeConcept());
            const cut = rec?.cuts?.find((c) => c.id === tabId);
            if (!rec || !cut) {
                screenplayAlarm('That version of the screenplay could not be found.', `Tab: ${tabId}`);
                return false;
            }
            const ok = commit((prev) => {
                const next = makeRecord(cut.lines, 'editor', prev);
                // Never discard the writer's original: it stays as its own tab.
                const keptOriginal = { id: `cut-${Date.now()}`, label: `Before ${cut.label}`, lines: cloneLines(rec.lines) };
                next.cuts = [keptOriginal, ...(prev?.cuts ?? []).filter((c) => c.id !== tabId)];
                return next;
            });
            if (ok) showRecord(recordOf(activeConcept()), activeConcept(), 'original');
            return ok;
        },

        /* ─── Cuts (condensed versions) live inside the record too ─── */
        addTab(label, screenplayText) {
            const lines = formatOutsideText(screenplayText); // AI cut text entering the project
            const cutId = `cut-${Date.now()}`;
            const cut: ScreenplayCut = { id: cutId, label, lines };
            const ok = commit((prev) => {
                const base = prev ?? makeRecord(get().document?.lines ?? blankLines(), 'editor', null);
                const rec = makeRecord(base.lines, base.source, prev);
                rec.cuts = [...(base.cuts ?? []), cut];
                if (base.needsReview) rec.needsReview = true;
                return rec;
            });
            if (ok) showRecord(recordOf(activeConcept()), activeConcept(), cutId);
        },

        switchTab(tabId) {
            if (tabId === get().activeTabId) return;
            const rec = recordOf(activeConcept());
            if (!rec || !linesForTab(rec, tabId)) {
                screenplayAlarm('That version of the screenplay could not be found.', `Tab: ${tabId}`);
                return;
            }
            showRecord(rec, activeConcept(), tabId);
        },

        removeTab(tabId) {
            if (tabId === 'original') return;
            const ok = commit((prev) => {
                const base = prev ?? makeRecord(get().document?.lines ?? blankLines(), 'editor', null);
                const rec = makeRecord(base.lines, base.source, prev);
                rec.cuts = (base.cuts ?? []).filter((c) => c.id !== tabId);
                if (base.needsReview) rec.needsReview = true;
                return rec;
            });
            if (ok) {
                const nextTab = get().activeTabId === tabId ? 'original' : get().activeTabId;
                showRecord(recordOf(activeConcept()), activeConcept(), nextTab);
            }
        },
    };
});

/* ═══════════════════════════════════════════════════════════════
   Follow the project: switch project / concept / mode, and pick up
   OUTSIDE edits to the record (rename, import, another window) —
   exactly as written, never re-guessed.
   ═══════════════════════════════════════════════════════════════ */

let _spProjectUnsub: (() => void) | null = null;

function initScreenplayProjectSubscription() {
    if (_spProjectUnsub) return;
    _spProjectUnsub = useProjectStore.subscribe((state, prevState) => {
        if (_writing) return; // our own write (incl. creating/selecting the concept it lives in)
        const p = state.project;
        if (!p?.id) return;
        const changedProject = p.id !== prevState.project?.id;
        const changedConcept = p.selectedConceptId !== prevState.project?.selectedConceptId;
        const changedMode = p.sequenceMode !== prevState.project?.sequenceMode;
        if (changedProject || changedConcept || changedMode) {
            _lastStamp = 0;
            useScreenplayStore.setState({ isHydrated: false });
            useScreenplayStore.getState().loadForProject(p.id, p.name);
            return;
        }
        const rec = recordOf(activeConcept());
        if (rec && rec.updatedAt !== _lastStamp) {
            const st = useScreenplayStore.getState();
            if (st.migrationConflict) return;
            const lines = linesForTab(rec, st.activeTabId) ?? rec.lines;
            _lastStamp = rec.updatedAt;
            if (st.document && sameLines(st.document.lines, lines)) return;
            const c = activeConcept();
            useScreenplayStore.setState({
                document: viewDoc(c?.id ?? 0, c?.title || p.name, lines, true),
                tabs: tabsFor(c?.id ?? 0, rec),
                needsReview: !!rec.needsReview,
                ...recompute(lines),
            });
        }
    });
    const currentId = useProjectStore.getState().project?.id;
    if (currentId) {
        useScreenplayStore.getState().loadForProject(currentId, useProjectStore.getState().project?.name);
    }
}

initScreenplayProjectSubscription();
