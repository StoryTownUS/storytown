'use client';
import Link from 'next/link';
import { beginPageSwitch } from '@/components/ui/page-loader-store';

/* ═══════════════════════════════════════════════════════════════
   Coverage page (C3 → C13) — Visualize: Story Bible → Coverage → Storyboard.

   C13: it looks and feels like the Writer's Room.
     · the script page floats on Write's halo (.spe-page-container + .spe-page — the SAME
       classes, no copied values); the lined margin on the page's left is unchanged: one
       coloured vertical line per setup take (colour = size; every line is solid — every shot is a shot, owner 2026-12-04)
     · ONE tabbed side panel on the right, Write's shell (.spe-nav-drag-handle + .spe-navigator
       + .spe-navigator-tabs): SHOTS · FLOOR PLAN · RULES (badge = open notes) · FILM RULES.
       Folded away from the header icon (Write's side-panel button); resized from its edge.
     · the top strip holds only: scene · Cover this scene · ↶ ↷.
       The side panel starts at the top: its tabs share their row with Simple / Advanced (C14).
     · hover both ways through the shared shot-link store: the script line under the pointer
       lights its shot row (and the list follows); a shot row lights its script words; a click
       selects the row and scrolls the script to its words.

   C14: the margin is a drawing lane (the pen, lib/coverage/margin-pen.ts): press on a script line,
   drag down, release → the size menu opens AT the line's end. Click a line → the same menu
   (+ Remove). Drag a line's end tick → longer / shorter. Esc / click away = nothing made.
   Ctrl+Z / Ctrl+Shift+Z and ↶ ↷ undo every Coverage change (lib/undo/coverage-undo.ts).

   Every change goes through coverage-actions.ts — the SAME functions the AD tools call.
   ═══════════════════════════════════════════════════════════════ */

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useShotLinkStore } from '@/stores/shot-link-store';
import { Button } from '@/components/ui/button';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { appToast } from '@/hooks/use-app-toast';
import { askBeforeReplace, pickRoomAsking, readRoomAsking, reblockAsking } from './replace-asks';
import { repairScenesIfEmpty } from '@/lib/materialize-scenes';
import { HeaderRight } from '@/lib/header-slot';
import {
    COVERAGE_PANEL_TABS, PANEL_DEFAULT_W, PANEL_DRAG_MAX_W, PANEL_DRAG_MIN_W,
    coveragePanelLayout, highlightedLineIds, layoutMarginColumns, linesWithScriptState,
    scriptSegments, revealScrollTop, sceneScripts, sizeColor, framingColor, framingLabel, sizeMenu,
    PEN_IDLE, penStep, penSpan, penMenuRow, penHeld, lineAtY,
    type CoverageLineState, type CoveragePanelTab, type Point, type PlanSetting,
    type LineSize, type PenEvent, type PenState,
    timeOrder, shotStartState, type ShotStartState, type CameraMove, type ActorSpot, type RoomLight, type RoomPiece, type RoomOpening,
    shotRowNote, sizeFillOf,
    placeableCharacters, sceneCharactersOf, roomBounds,
    blockingSplitLayout, BLOCKING_SPLIT_W, BLOCKING_DIAGRAM_MIN_W, BLOCKING_SCRIPT_MIN_SCALE,
    placeMarginRows, marginLineWords, linkedNextOf, nextShotOf, shotListNames, withShotList, withScript, scriptFacts, coverageNeedsOpen,
    blockTogetherState, continuityNotes, type TogetherState, whyThisShot,
    sceneLocationId, shotCameraOf, withLineLinks,
} from '@/lib/coverage';
import type { Framing, Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { ResolvedSpan } from '@/lib/shot-script-link';
import {
    aimCamera, blockScene, coverScene, drawLine, giveShotACamera, moveActor, moveCamera, openSceneCoverage, removeLine, turnActor,
    setPlanSetting, rotateCompass, describeSide,
    clearOnPurpose, coverageCheckOf, markOnPurpose, addToSceneCast, setSceneTurn, coverSceneWords,
    setRoomSize,
    resizeLine, setLineSize, comingsToStage, stageComings,
    placeCharacter, setSetupSubjects, subjectChoicesOf, shotSizeIn, type SubjectChoice,
    seesNamesIn, sceneSetRoom, openSceneSetRoom, sceneSharpZone,
    rebuildShotList, setShotActorInRoom, attachShotToLines, isLooseShot,
} from './coverage-actions';
import { coverageStep, coverageUndoVersion, subscribeCoverageUndo } from '@/lib/undo/coverage-undo';
import { blockingOwnsEscape, escapeCoverage, isEscapeKey } from './coverage-escape';
import RuleNotesDrawer, { type DrawerView } from './RuleNotesDrawer';
import { addGroupWalkPath, clearGroupArea, placeGroupArea, removeGroupWalkPath } from './background-actions';
import { backgroundGroups } from '@/lib/background-cast';
import { withFocus, withSubjects } from '@/lib/coverage/prompt-bridge';
import { readShot } from '@/lib/shot-read';
import { HOVER_SETTLE_MS } from './CoverageShotList';
import ShotListPanel, { type ShotRowMark, type MarginShotRow } from '@/components/ShotListPanel';
import { extractEntities } from '@/lib/entity-extractor';
import FloorPlanPanel from './FloorPlanPanel';
import SidePanelButton from './SidePanelButton';
import BlockingDiagram from './BlockingDiagram';
import {
    subscribeBlockTogether, blockTogetherVersion, blockTogetherNow, toggleBlockTogether, blockTogetherFromMenu, endBlockTogether,
    moveCameraAcrossShots, setShotActorStart,
} from './sequence-actions';
import {
    chainShotCameraMove, clearShotCameraMove, flipShotCameraMove, modelGetsFor, setShotActorMove, setShotCameraMove,
    placeLight, removeLight, placeLightThroughWindow, addLibraryLight, addMissingPiece, missingPieces, placePiece, removePiece, placeOpening, placeFloorPlanThings, linkShotToNext, unlinkShotFromNext, unchainShotCameraMove,
} from './dance-actions';
import { swapLight } from './blocking-actions';
import { backgroundCropFor, makeShotBackgroundCrop } from './background-crop-actions';
import { disposeSetViews } from '@/lib/set3d/render-set-view';
import type { BackgroundCropViews } from './BackgroundCropStrip';
import type { CropFrame } from '@/lib/coverage/background-crop';
import { hoverScriptLine, hoverTechLine } from './coverage-hover';
import TechScriptColumn from './TechScriptColumn';
import { rereadScene } from './tech-line-actions';
import { restoreReadCards } from '@/lib/technical-script/apply';
import { voiceOnlyIds } from '@/lib/character-kind';
import { parkVoiceOnlyMarks } from '@/lib/bible-actions';
import { changedTechLines, linesOfShot } from '@/lib/technical-script/tech-lines';
import ScriptBottomBar from '@/components/screenplay/ScriptBottomBar';
import ScriptContextMenu from '@/components/screenplay/ScriptContextMenu';
import FilmCheckPanel from '@/components/screenplay/FilmCheckPanel';
import { createShotFromWords, markBreakdownWords, selectedWords, type WordSelection } from '@/components/screenplay/script-menu-actions';
import { wordSelectionFromDom, linePointOf } from './script-selection';
import { useEditorPrefsStore } from '@/stores/editor-prefs-store';
import { useFilmSpellCheck } from '@/hooks/screenplay/use-film-spell-check';
import { filmCheckProjectKey } from '@/lib/film-check-run';
import { resolveMarks, marksByLine } from '@/lib/script-breakdown';
import { screenplayAlarm } from '@/lib/screenplay-alarm';
import { screenplayPrintout } from '@/lib/screenplay-record';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { LoadingLine } from '@/components/ui/loading-line';

/** C16b: the Blocking split's panel width lives in lib/coverage/panel.ts (BLOCKING_SPLIT_W). */
const NO_LINES: ScreenplayLine[] = []; // stable empty (a fresh [] in a selector loops React)

/* Margin geometry. The page itself is Write's .spe-page (816 wide, 144px left padding — from
   screenplay.css); these numbers only place the coverage lines inside that left padding. */
const LEFT = 144;
const MARGIN_GAP = 18;   // space between the script and the nearest line
const MARGIN_ROOM = LEFT - MARGIN_GAP - 14;

interface Props {
    /** Scene to open first (else ?scene= in the URL, else the first scene in the script). */
    initialSceneId?: string;
    /** Side panel tab to open first (tests; the page opens on Shots). */
    initialTab?: CoveragePanelTab;
    /** Old doors (tests): open on the Floor plan tab. */
    initialPlanOpen?: boolean;
    /** Old doors (tests): open on the Rules / Film Rules tab. */
    initialDrawer?: DrawerView;
    /** C16 (tests): open with the Blocking split on / full screen / the camera menu showing. */
    initialBlocking?: boolean;
    initialBlockingFull?: boolean;
    initialBlockingMenu?: boolean;
}

/** The page: reads the stores and hands everything to the workspace. */
export default function CoveragePage({ initialSceneId }: Props) {
    const project = useProjectStore((s) => s.project);
    const lines = useScreenplayStore((s) => s.document?.lines ?? NO_LINES);
    const isHydrated = useScreenplayStore((s) => s.isHydrated);
    const hoveredShotId = useShotLinkStore((s) => s.hoveredShotId);
    const shotSpans = useShotLinkStore((s) => s.spans);
    // A screenplay with lines but no scene yet (imported before the importer made them): make its scenes + shots
    // now — the SAME action the importer and the shot list use. Failure is said out loud.
    const noScenes = !!project && project.scenes.length === 0;
    useEffect(() => {
        if (!isHydrated || !noScenes) return;
        try { repairScenesIfEmpty(lines); }
        catch (err) { appToast.error('Could not make the scenes from the screenplay.', err instanceof Error ? err.message : String(err), 'Coverage'); }
    }, [isHydrated, noScenes, lines]);
    // Step 3b: a project whose technical script names Story Bible cards an old prune removed gets them back (Bell line)
    const openId = project?.id;
    useEffect(() => {
        if (!isHydrated || !openId) return;
        try { restoreReadCards(); }
        catch (err) { appToast.error('Could not bring back the missing Story Bible cards.', err instanceof Error ? err.message : String(err), 'Coverage'); }
        // KLOTHO-A: a voice-only person's old floor-plan mark goes off the plan (kept, said once in the Bell, Undo)
        try { parkVoiceOnlyMarks(); }
        catch (err) { appToast.error('Could not take the voice-only people off the floor plan.', err instanceof Error ? err.message : String(err), 'Coverage'); }
    }, [isHydrated, openId]);
    // t_c78696a0: the 3D sets loaded to render shot backgrounds are freed when the Coverage page goes away
    useEffect(() => () => disposeSetViews(), []);
    return (
        <CoverageWorkspace
            initialSceneId={initialSceneId}
            project={project}
            lines={lines}
            isHydrated={isHydrated}
            hoveredShotId={hoveredShotId}
            shotSpans={shotSpans}
        />
    );
}

interface WorkspaceProps extends Props {
    project: Project | null;
    /** The ONE screenplay's lines (screenplay store), never a copy. */
    lines: ScreenplayLine[];
    isHydrated: boolean;
    /** v1.9 shot ↔ script link (shot-link store). */
    hoveredShotId: string | null;
    shotSpans: Map<string, ResolvedSpan[] | null>;
}

const firstTab = (p: Props): CoveragePanelTab => {
    const t = p.initialTab === 'film-rules' ? 'rules' : p.initialTab;   // C16c: one Film rules tab
    return t ?? (p.initialPlanOpen ? 'plan' : p.initialDrawer ? 'rules' : 'shots');
};

/** The workspace itself (store values come in as props so it renders anywhere, tests included). */
export function CoverageWorkspace(props: WorkspaceProps) {
    const { initialSceneId, initialDrawer, project, lines, isHydrated, hoveredShotId, shotSpans } = props;
    const scripts = useMemo(() => {
        const scenes = [...(project?.scenes ?? [])].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
        return sceneScripts(scenes, lines);
    }, [project?.scenes, lines]);

    const [pickedId, setPickedId] = useState<string | null>(() => {
        if (initialSceneId) return initialSceneId;
        if (typeof window === 'undefined') return null;
        return new URLSearchParams(window.location.search).get('scene');
    });
    const sceneId = pickedId && project?.scenes.some((s) => s.id === pickedId) ? pickedId : scripts[0]?.sceneId ?? null;
    const script = scripts.find((s) => s.sceneId === sceneId) ?? null;
    const scene = project?.scenes.find((s) => s.id === sceneId) ?? null;
    // Step 3: a READ scene shows its technical script (numbered lines) instead of the screenplay; an unread one shows
    // the screenplay + "This scene hasn't been read yet."
    const techLines = scene?.techLines?.length ? scene.techLines : null;
    const techChanged = useMemo(() => (techLines ? changedTechLines(techLines, lines) : []), [techLines, lines]);
    // STEP 1: the shot list is the boss — names (as the shot list rows show them), sizes, lens and order come from
    // the shot rows (withShotList); the saved coverage only adds who/where/moves/links.
    const shotNames = useMemo(() => (project ? shotListNames(project.scenes, project.shotRows, lines) : new Map<string, string>()),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [project?.scenes, project?.shotRows, lines]);
    const savedCoverage = sceneId ? project?.coverage?.[sceneId] ?? null : null;
    const coverage = useMemo(() => (savedCoverage && project ? withShotList(withScript(savedCoverage, scriptFacts(project, savedCoverage.sceneId, script?.lines.map((l) => l.id))), project.shotRows, shotNames) : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [savedCoverage, project?.shotRows, shotNames, scene?.techLines, project?.bibleEntities, script]);
    const bgEntities = project?.bibleEntities;
    // t_49edd6c1: the scene's location's room MEASURED from its 3D set (null = none) → first Ready room choice
    const setRoom = useMemo(() => (sceneId ? sceneSetRoom(sceneId) : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [sceneId, scene, project?.bibleEntities, project?.shotRows]);
    // t_6b49b1b5: the 3D set's sharp area on this scene's plan (faint shade on Blocking + Floor plan; null = none)
    const sharpZone = useMemo(() => (sceneId && coverage ? sceneSharpZone(sceneId, coverage.floorPlan) : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [sceneId, scene, coverage?.floorPlan, project?.bibleEntities, project?.shotRows]);
    const bgGroups = useMemo(() => backgroundGroups(bgEntities ?? []).map((g) => ({ id: g.id, name: g.name })), [bgEntities]);

    const [error, setError] = useState<string | null>(null);
    const [hoverLineId, setHoverLineId] = useState<string | null>(null);
    const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
    // shot-agrees-words "Show me": ?shot= picks that shot once, when its scene is open
    const askedShot = useRef<string | null>(typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('shot'));
    useEffect(() => {
        const l = askedShot.current ? coverage?.lines.find((x) => x.shotId === askedShot.current) : undefined;
        if (!l) return;
        askedShot.current = null;
        setSelectedLineId(l.id);
    }, [coverage]);
    const [pen, setPen] = useState<PenState>(PEN_IDLE);
    const penRef = useRef(pen);
    /** Owner 2026-12-04: a row's "Attach to lines" waits for the next line drawn in the margin (that span = the shot's lines). */
    const [attachShot, setAttachShot] = useState<string | null>(null);
    penRef.current = pen;
    // t_0f8c7b74: no Simple/Advanced switch any more (owner: "it's already advanced") — every size shows as itself.
    const sizes = sizeMenu('advanced');
    const colorOf = (f: Framing | undefined) => framingColor(f);
    const nameOf = (f: Framing | undefined) => framingLabel(f);
    useSyncExternalStore(subscribeCoverageUndo, coverageUndoVersion, coverageUndoVersion);
    // STEP 6: several shots blocked together on one diagram (view state; Esc / one shot alone ends it)
    useSyncExternalStore(subscribeBlockTogether, blockTogetherVersion, blockTogetherVersion);
    const togetherNow = blockTogetherNow();
    const togetherIds = togetherNow && togetherNow.sceneId === sceneId ? togetherNow.lineIds : null;

    // ── STEP 2b: Write's bottom bar + Write's script right-click (the SAME components and actions) ──
    const showBreakdown = useEditorPrefsStore((s) => s.showBreakdown);
    const setShowBreakdown = useEditorPrefsStore((s) => s.setShowBreakdown);
    // "Script | Shot lines" (owner 2026-12-03): a READ scene's left column = its shot lines, or the screenplay as written
    // (the same page an unread scene shows, with no pen, margin lines or menus). An unread scene is already the script.
    const scriptView = useEditorPrefsStore((s) => s.coverageScriptView);
    const setScriptView = useEditorPrefsStore((s) => s.setCoverageScriptView);
    const readOnly = !!techLines && scriptView;
    const shownTechLines = scriptView ? null : techLines;
    const conceptRec = project?.concepts?.find((c) => c.id === project.selectedConceptId);
    const breakdownMarks = conceptRec?.screenplayDoc?.breakdownMarks;
    const storyDays = conceptRec?.screenplayDoc?.storyDays;
    const resolvedMarks = useMemo(() => resolveMarks(breakdownMarks, lines), [breakdownMarks, lines]);
    const marksPerLine = useMemo(() => marksByLine(resolvedMarks), [resolvedMarks]);
    const lostMarks = useMemo(() => (lines.length ? resolvedMarks.filter((r) => !r.at).map((r) => r.mark) : []), [resolvedMarks, lines]);
    // Film Check: the SAME check (and saved findings) as Write's — keyed by project + version.
    const filmCheck = useFilmSpellCheck(filmCheckProjectKey(project?.id, conceptRec?.id));
    const [filmCheckPanelOpen, setFilmCheckPanelOpen] = useState(false);
    const runFilmCheck = () => filmCheck.run(screenplayPrintout(lines), { force: true });
    // What the right-click landed on (captured when the menu opens): the selected words + the line under it.
    const ctxWordsRef = useRef<WordSelection | null>(null);
    const ctxPointRef = useRef<{ lineId: string; offset: number } | null>(null);
    const [ctxHasWords, setCtxHasWords] = useState(false);
    const [ctxLine, setCtxLine] = useState<{ id: string; type: string; offset: number } | null>(null);
    const [storyDayEdit, setStoryDayEdit] = useState<{ lineId: string; heading: string; value: string } | null>(null);
    const onScriptMenuOpen = (open: boolean) => {
        if (!open) return;
        const words = typeof window === 'undefined' ? null : wordSelectionFromDom(window.getSelection(), lines);
        ctxWordsRef.current = words;
        setCtxHasWords(!!words);
        const pt = ctxPointRef.current;
        const l = pt ? lines.find((x) => x.id === pt.lineId) : undefined;
        setCtxLine(pt && l ? { id: l.id, type: l.type, offset: pt.offset } : null);
    };
    const marksUnderCursor = ctxLine
        ? resolvedMarks.filter((r) => r.at?.some((sp) => sp.lineId === ctxLine.id && ctxLine.offset >= sp.start && ctxLine.offset <= sp.end)).map((r) => r.mark)
        : [];
    const openStoryDay = (lineId: string) => {
        const l = lines.find((x) => x.id === lineId);
        if (!l || l.type !== 'scene-heading') {
            screenplayAlarm('Story day is set on a scene heading.', 'Right-click the scene heading line.');
            return;
        }
        setStoryDayEdit({ lineId, heading: (l.text ?? '').trim(), value: storyDays?.[lineId] ?? '' });
    };
    const copyWords = () => {
        const words = ctxWordsRef.current ? selectedWords(lines, ctxWordsRef.current) : '';
        if (!words) { screenplayAlarm('Select the words to copy first.', 'Coverage'); return; }
        void navigator.clipboard?.writeText(words).catch((e: unknown) => screenplayAlarm('Could not copy.', e instanceof Error ? e.message : String(e)));
    };

    // ── the side panel (Write's shell): open/closed, width, tab ──
    const [panelOpen, setPanelOpen] = useState(true);
    const [panelW, setPanelW] = useState(PANEL_DEFAULT_W);
    const [tab, setTab] = useState<CoveragePanelTab>(() => firstTab(props));
    const [ruleFocus, setRuleFocus] = useState<string | undefined>(initialDrawer?.kind === 'rules' ? initialDrawer.focus : undefined);

    // 15-inch rule: measure the room; the script page draws smaller before the panel gives way.
    const [rowEl, setRowEl] = useState<HTMLDivElement | null>(null);
    const [rowW, setRowW] = useState<number | null>(null);
    useEffect(() => {
        const el = rowEl;
        if (!el || typeof ResizeObserver === 'undefined') return;
        const ro = new ResizeObserver(([e]) => setRowW(e.contentRect.width));
        ro.observe(el);
        return () => ro.disconnect();
    }, [rowEl]);
    // C16: the Blocking split — shot list | diagram (Full screen = the diagram large beside the script).
    const [blocking, setBlocking] = useState(!!props.initialBlocking);
    const [blockFull, setBlockFull] = useState(!!props.initialBlockingFull);
    const blockingShown = tab === 'shots' && blocking;
    const wantPanelW = blockingShown ? (blockFull ? PANEL_DRAG_MAX_W : Math.max(panelW, BLOCKING_SPLIT_W)) : panelW;
    // C16b: with Blocking on the panel never drops below the diagram's 360 px — the script page gives way first
    // (drawn smaller, down to BLOCKING_SCRIPT_MIN_SCALE), so opening the AD never pushes the diagram off screen.
    const lay = coveragePanelLayout(rowW ?? Infinity, wantPanelW, panelOpen && !!coverage,
        blockingShown ? { minPanelW: BLOCKING_DIAGRAM_MIN_W, minScriptScale: BLOCKING_SCRIPT_MIN_SCALE } : {});
    const split = blockingSplitLayout(lay.panelW);

    /** One wrapper for every action: errors are shown on the page AND in the bell, never swallowed. */
    const run = (what: string, fn: () => void) => {
        try { fn(); setError(null); }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            setError(`${what}: ${msg}`);
            appToast.error(`${what}.`, msg, 'Coverage');
        }
    };

    // The script comes from the one screenplay record (same load the Write editor does).
    useEffect(() => {
        if (!isHydrated && project?.id) useScreenplayStore.getState().loadForProject(project.id);
    }, [isHydrated, project?.id]);

    // First open of a scene with no coverage: build it from the old shots. STEP 1: also when a margin
    // line has no shot row yet or an old save still carries a copied name/size — openSceneCoverage gives every line
    // its shot row (no extra box under the shot list) and drops the copy. No-op (no write) when already clean.
    // TRAP (t_d1b7e586, Maya 1F): ask `coverageNeedsOpen` WITH the script lines — a clean save whose line sat on
    // the heading (or whose row's link disagreed with its line) was skipped here, so the migration never ran.
    const needsSettle = !!savedCoverage && !!project && coverageNeedsOpen(savedCoverage, project.shotRows, script?.lines ?? null);
    useEffect(() => {
        if (!sceneId || !script || (coverage && !needsSettle)) return;
        run('Could not open the coverage for this scene', () => { openSceneCoverage(sceneId); });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sceneId, !!script, !!coverage, needsSettle]);

    // Floor plan tab open: give the scene its room, actor spots and camera spots where missing (one change).
    const planShown = lay.open && (tab === 'plan' || blockingShown);
    useEffect(() => {
        if (!planShown || !sceneId || !coverage) return;
        run('Could not set up the floor plan', () => { blockScene(sceneId); });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [planShown, sceneId, coverage]);

    // t_49edd6c1: the scene's location has a ready 3D set and this plan has no room yet → lay the room measured
    // from the set (ONE change, said in a toast). A set made before measuring existed is measured first (loud on
    // failure). Never over the director's room — openSceneSetRoom only lays on a plan that waits for one.
    const setRoomTried = useRef<string | null>(null);
    const locSet = useMemo(() => {
        if (!scene || !project) return undefined;
        const locId = sceneLocationId(scene, project.shotRows, project.bibleEntities);
        return locId ? project.bibleEntities.find((e) => e.id === locId)?.set3d : undefined;
    }, [scene, project]);
    const setKey = locSet?.status === 'ready' ? `${sceneId}|${locSet.room ? `${locSet.room.w}x${locSet.room.d}` : locSet.roomError ? 'err' : 'new'}` : null;
    useEffect(() => {
        if (!sceneId || !coverage || !setKey || setRoomTried.current === setKey) return;
        setRoomTried.current = setKey;
        openSceneSetRoom(sceneId).then(
            (got) => { if (got) appToast.success(got.words, undefined, 'Coverage'); },
            (e) => { appToast.error('Could not lay the floor plan from the 3D set', e instanceof Error ? e.message : String(e), 'Coverage'); },
        );
    }, [sceneId, !!coverage, setKey]);

    // v1.9 shot ↔ script link (the same shared answer the Write editor and shot list use).
    useEffect(() => {
        if (!project || lines === NO_LINES) return;
        useShotLinkStore.getState().recompute(project.scenes, project.shotRows, lines);
    }, [project?.scenes, project?.shotRows, lines, project]);

    // ── the pen (C14): one step function; every pointer / key event goes through it ──
    const scriptLineIds = useMemo(() => (script?.lines ?? []).map((l) => l.id), [script]);
    const penEvent = (e: PenEvent) => {
        const { state, resize } = penStep(penRef.current, e);
        if (attachShot && state.kind === 'menu') { attachDrawn(attachShot, state.from, state.to); return; }   // no size menu: the shot has its size
        if (e.type === 'escape' || e.type === 'away') setAttachShot(null);
        penRef.current = state;
        setPen(state);
        if (resize && sceneId) {
            const edge = resize.edge ?? 'end';
            const from = edgeLineOf(resize.lineId, edge);
            if (from !== resize.toLineId) run('Could not make the line longer or shorter', () => { resizeLine(sceneId, resize.lineId, resize.toLineId, edge); });
        }
    };
    /** The line an edge of a line sits on now (so a tick released where it started saves nothing). */
    const edgeLineOf = (lineId: string, edge: 'start' | 'end') => {
        const l = coverage?.lines.find((x) => x.id === lineId);
        return (edge === 'start' ? l?.start.lineId : l?.end.lineId) ?? null;
    };

    /** Esc / click on the empty page: get out of everything; nothing is ever removed. */
    const getOut = () => escapeCoverage({
        endPen: () => { penRef.current = PEN_IDLE; setPen(PEN_IDLE); },
        clearSelection: () => { setSelectedLineId(null); endBlockTogether(); },
        textSelection: typeof window !== 'undefined' ? window.getSelection() : null,
    });
    const getOutRef = useRef(getOut);
    getOutRef.current = getOut;
    // ONE Esc handler for the whole Coverage page.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (isEscapeKey(e) && !blockingOwnsEscape(e.target, document)) getOutRef.current(); };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, []);
    // A press anywhere outside the open menu (and not on the lane / a line) closes it: no line made.
    const menuOpen = pen.kind === 'menu' || pen.kind === 'line-menu';
    useEffect(() => {
        if (!menuOpen) return;
        const onDown = (e: PointerEvent) => {
            const t = e.target as HTMLElement | null;
            if (t?.closest?.('[data-coverage-pen-menu],[data-coverage-pen-lane],[data-coverage-line]')) return;
            const { state } = penStep(penRef.current, { type: 'away' });
            penRef.current = state;
            setPen(state);
        };
        window.addEventListener('pointerdown', onDown);
        return () => window.removeEventListener('pointerdown', onDown);
    }, [menuOpen]);

    // room library / Read the room / Re-block: the ask-before-replace steps live in ./replace-asks (shared with Muybridge)

    const ids = scriptLineIds;
    // who each shot is ON, for showing: the director's pick, else who its camera sees now (shot plan Step 3)
    const onCoverage = useMemo(() => (coverage ? withSubjects(coverage, ids, bgEntities ?? []) : null), [coverage, ids, bgEntities]);
    const focusCoverage = useMemo(() => (coverage ? withFocus(coverage, ids, bgEntities ?? []) : null), [coverage, ids, bgEntities]);
    const states: CoverageLineState[] = useMemo(() => (coverage ? linesWithScriptState(coverage, ids) : []), [coverage, ids]);
    const sceneRows = (project?.shotRows ?? []).filter((r) => r.sceneId === sceneId);
    // Script view (owner 2026-12-04): EVERY shot on script lines gets a bar — a shot with no margin line yet (made from the
    // script read) is drawn from its own sourceLineIds via shotCameraOf (the anchors the first open seeds), edges snapped by
    // withLineLinks (Film Rule −1, what saving it would do). Shown only, never saved; a loose shot (no script lines) lands off
    // the script and gets no bar. Click = lineIdForPick (as the shot list).
    const placedShots = new Set(states.filter((l) => l.shotId && !l.unplaced).map((l) => l.shotId));
    const bars: CoverageLineState[] = readOnly && coverage && sceneId && script && project
        ? linesWithScriptState(withLineLinks({ ...coverage, lines: [...coverage.lines, ...sceneRows.filter((r) => !placedShots.has(r.id)).map((r) => shotCameraOf(sceneId, r, 0, 'approved').line)] }, project.shotRows, script.lines).coverage, ids)
        : states;
    const layout = useMemo(() => layoutMarginColumns(bars, ids), [bars, ids]);
    /** A line's name = its shot's shot-list name (never a separate setup name). */
    const labelOfLine = (lineId: string) => {
        const shotId = coverage?.lines.find((l) => l.id === lineId)?.shotId;
        return (shotId && shotNames.get(shotId)) || '?';
    };

    // The line hovered (on the page, in the list, or its shot in the shared store); then the selected one.
    const fromShot = hoveredShotId ? bars.find((l) => l.shotId === hoveredShotId) : undefined;
    const hoverLit = bars.find((l) => l.id === hoverLineId) ?? fromShot ?? null;
    const active = hoverLit ?? states.find((l) => l.id === selectedLineId) ?? null;
    const selected = states.find((l) => l.id === selectedLineId) ?? null;
    // Blocking: clicking a dimmed camera picks its shot (the floor plan has no cameras — §1d).
    const pickLine = (lineId: string | null) => { setSelectedLineId(lineId); };
    /** Script view: a bar drawn only for showing has no saved line yet → its shot's own line (made once, as a shot-list click). */
    const pickBar = (l: CoverageLineState) => {
        const id = states.some((x) => x.id === l.id) ? l.id : l.shotId ? lineIdForPick(l.shotId) : null;
        if (id) pickLine(id);
    };
    // a hovered shot with no margin line still lights its own words
    const wordsShotId = hoverLit?.shotId ?? hoveredShotId ?? active?.shotId;
    const words = wordsShotId ? shotSpans.get(wordsShotId) ?? null : null;
    const litLines = new Set(active && !words ? highlightedLineIds(active, ids) : []);
    const wordsByLine = new Map<string, { start: number; end: number }[]>();
    for (const w of words ?? []) wordsByLine.set(w.lineId, [...(wordsByLine.get(w.lineId) ?? []), w]);

    const paint = penSpan(pen, ids);
    const menuRow = penMenuRow(pen, ids, (lineId) => {
        const l = states.find((x) => x.id === lineId);
        if (!l || l.unplaced) return null;
        const a = ids.indexOf(l.start.lineId), b = ids.indexOf(l.end.lineId);
        return a < 0 || b < 0 ? null : { from: Math.min(a, b), to: Math.max(a, b) };
    });
    const menuLine = pen.kind === 'line-menu' ? states.find((l) => l.id === pen.lineId) ?? null : null;
    const resizing = pen.kind === 'resizing' ? states.find((l) => l.id === pen.lineId) ?? null : null;
    const colW = Math.max(5, Math.min(12, Math.floor(MARGIN_ROOM / Math.max(1, layout.columnCount + 1))));
    // The new line being painted sits in the next free column; a resized line keeps its own.
    const paintCol = resizing ? layout.column[resizing.id] ?? layout.columnCount : layout.columnCount;
    const paintColor = resizing ? colorOf(resizing.size) : '#e5e7eb';

    /** Pointer on a coverage line (margin or shot row). */
    const hoverLine = (l: { id: string; shotId?: string } | null) => {
        setHoverLineId(l?.id ?? null);
        useShotLinkStore.getState().setHovered(l?.shotId ?? null);
    };
    /** Pointer on a script line → the shot it belongs to lights in the list (shared store). */
    const hoverScript = (scriptLineId: string | null) => {
        if (penHeld(pen)) return;
        hoverFromListRef.current = false;
        const picked = hoverScriptLine(bars, ids, scriptLineId, shotSpans);
        setHoverLineId(picked?.id ?? null);
    };

    // ── SHOTS tab = Write's ShotListPanel (moved, same component) + Coverage's marks on its rows ──
    const characterMarks = project?.concepts?.find((c) => c.id === project.selectedConceptId)?.screenplayDoc?.characterMarks;
    const sceneGraph = useMemo(() => (lines.length ? extractEntities(lines, characterMarks ?? []).sceneGraph : []), [lines, characterMarks]);
    const lineOfShot = (shotId: string) =>
        states.filter((l) => l.shotId === shotId).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
    /** t_0f8c7b74: EVERY shot row can be picked — a shot with no camera yet gets one first (giveShotACamera, the
     *  same setup + line the first open seeds). Its line id, or null after a loud error (never silence). */
    /** "Attach to lines": show the shot lines page and wait for the drawn span (Esc stops). */
    const startAttach = (shotId: string) => {
        if (readOnly) setScriptView(false);
        setAttachShot(shotId);
        appToast.info(`Shot ${shotNames.get(shotId) ?? ''}: press its first script line in the margin and drag to its last. Esc stops.`);
    };
    const attachDrawn = (shotId: string, from: string, to: string) => {
        setAttachShot(null);
        penRef.current = PEN_IDLE; setPen(PEN_IDLE);
        run('Could not attach the shot to the script lines', () => {
            if (!sceneId) throw new Error('Pick a scene first.');
            attachShotToLines(sceneId, shotId, from, to);
        });
    };
    const lineIdForPick = (shotId: string): string | null => {
        const had = lineOfShot(shotId);
        if (had) return had.id;
        let made: string | null = null;
        run('Could not give that shot a camera', () => {
            if (!sceneId) throw new Error('Pick a scene first.');
            made = giveShotACamera(sceneId, shotId).id;
        });
        return made;
    };
    const sceneShotIds = new Set(sceneRows.map((r) => r.id));
    const rowMarks: Record<string, ShotRowMark> = {};
    // C16c item 9: who a shot can be on — the scene's Story Bible characters and background groups
    let subjectList: SubjectChoice[] = [];
    let subjectListError: string | null = null;
    if (project && sceneId) {
        try { subjectList = subjectChoicesOf(project, sceneId); }
        catch (err) { subjectListError = err instanceof Error ? err.message : String(err); }
    }
    // t_4dcfdfab: the camera card's "Sees:" = who the cone sees now (coneSubjects);
    // nobody placed / camera not placed = the saved subjects (old shots keep theirs). Names from the Story Bible.
    const subjectKinds = new Map(subjectList.map((c) => [c.id, c]));
    const seesNamesOf = (setupId: string): string[] => (coverage ? seesNamesIn(coverage, setupId, ids, subjectKinds) : []);
    for (const l of [...states].sort((a, b) => (a.id < b.id ? 1 : -1))) { // first by id wins
        if (!l.shotId || !sceneShotIds.has(l.shotId)) continue;
        const row = sceneRows.find((r) => r.id === l.shotId);
        // C18: an Insert/Macro with no object says "no subject yet" (Write's note badge) — never a silent fallback.
        const fill = sizeFillOf(row ?? {}, project?.bibleEntities ?? [], focusCoverage?.setups.find((s) => s.id === l.setupId)?.subjectIds ?? []);
        const sizeNow = coverage && sceneId ? shotSizeIn(coverage, l.id, ids, row, subjectKinds) : null;
        rowMarks[l.shotId] = {
            // C16c ONE source: the tag's colour is the shot's own size (what its pull-down and "Reads as" say).
            // t_bf38c5aa: the size = lens + distance (display only; the moves save it) — nobody placed = the saved size
            color: sizeColor(sizeNow?.now.framing ?? row?.shotFraming), label: labelOfLine(l.id),
            // STEP 2 item 9: a line not on the script = the shot has no lines (dim, inside its row)
            // owner 2026-12-04: a shot that never had script lines never says "script changed" / "no lines"
            ...(row && isLooseShot(row) ? { note: shotRowNote({}, row.shotFraming, fill) } : l.unplaced ? { noLines: true } : { note: shotRowNote(l, row?.shotFraming, fill) }),
            moveTerm: coverage?.cameraMoves?.[l.id]?.term ?? null,
            linkedToNext: !!coverage && !!linkedNextOf(coverage, l.id),
            ...(sceneId ? { cameraSees: seesNamesOf(l.setupId), cameraSize: sizeNow?.words ?? null } : {}),
            // t_8ca711a6: the dim why line ("Close on the turn.") — the SAME whyThisShot the AD's readCoverage reports
            ...(focusCoverage && script && !l.unplaced ? { why: whyThisShot(focusCoverage, l.id, script.lines, (id) => (project?.bibleEntities ?? []).find((e) => e.id === id)?.name, row?.shotFraming ?? null, row && project ? readShot(project, row.id, lines) : null) } : {}),
        };
    }
    // STEP 2 item 10: EVERY shot row in Coverage wears a mark (side = name only, never "WIDE · SINGLE");
    // a shot with no margin line says a dim "no lines" inside its own row (item 9).
    for (const r of sceneRows) {
        if (rowMarks[r.id]) continue;
        rowMarks[r.id] = { color: sizeColor(r.shotFraming), label: shotNames.get(r.id), ...(isLooseShot(r) ? {} : { noLines: true }) };
    }
    // Step 3: a shot on technical lines HAS lines (never "no lines"); moved by a re-read = check it
    if (techLines) for (const r of sceneRows) {
        const m = rowMarks[r.id];
        if (!m || !linesOfShot(r).length) continue;
        delete m.noLines;
        if (r.screenplaySyncStatus === 'needs_review' && !isLooseShot(r)) m.note = r.reviewNote || 'check this shot'; // shot-box-tie: the reason, when the read gave one
    }
    // owner 2026-12-04: no script lines + a scene WITH a screenplay = the optional "Attach to lines" (never a warning)
    if (script && !scene?.loose) for (const r of sceneRows) if (rowMarks[r.id] && isLooseShot(r)) rowMarks[r.id].attach = () => startAttach(r.id);
    // STEP 6: continuity never silent ("conductor jumps from 1B") + the shots blocked together (their numbers)
    let jumpNotes: ReturnType<typeof continuityNotes> = {};
    let continuityError: string | null = null;
    if (coverage) {
        try { jumpNotes = continuityNotes(coverage, ids); }
        catch (err) { continuityError = `Could not check where everyone starts: ${err instanceof Error ? err.message : String(err)}`; }
    }
    let together: TogetherState | null = null;
    let togetherError: string | null = null;
    if (coverage && togetherIds) {
        try { together = blockTogetherState(coverage, togetherIds, ids); }
        catch (err) { togetherError = `Could not block those shots together: ${err instanceof Error ? err.message : String(err)}`; }
    }
    for (const l of states) {
        const m = l.shotId ? rowMarks[l.shotId] : undefined;
        if (!m) continue;
        const jumps = jumpNotes[l.id];
        if (jumps?.length) m.jumpNote = jumps.map((j) => `${j.name} jumps from ${labelOfLine(j.fromLineId)}`).join(' · ');
        const n = together?.cameras.find((c) => c.lineId === l.id)?.n;
        if (n) m.together = n;
    }
    // C16c item 3: ONE list — a margin line with no shot row yet sits IN the list at its script place.
    const extraLines = states.filter((l) => !l.shotId || !sceneShotIds.has(l.shotId));
    const scriptAt = (lineId: string | undefined, sentence = 0) => {
        const i = lineId ? ids.indexOf(lineId) : -1;
        return i < 0 ? null : { line: i, sentence: Math.max(0, sentence) };
    };
    const rowAt = [...sceneRows].sort((a, b) => a.order - b.order).map((r) => {
        const l = lineOfShot(r.id);
        return {
            id: r.id,
            at: l ? scriptAt(l.start.lineId, l.start.sentenceIndex)
                : scriptAt(r.sourceLineIds?.[0] ?? r.scriptSpans?.[0]?.lineId, r.sourceSentenceIndex ?? 0),
        };
    });
    const marginAfter = placeMarginRows(rowAt, extraLines.map((l) => ({ id: l.id, at: scriptAt(l.start.lineId, l.start.sentenceIndex) })));
    const marginRows: MarginShotRow[] = sceneId ? extraLines.map((l) => ({
        id: l.id, sceneId, afterShotId: marginAfter[l.id] ?? null, label: labelOfLine(l.id),
        color: sizeColor(l.size),
        words: marginLineWords(l, lines) || 'not on the script yet',
        selected: selectedLineId === l.id, hovered: hoverLit?.id === l.id,
        onPick: () => { pickLine(l.id); revealOnScript(l); },
        onHover: (on: boolean) => { hoverFromListRef.current = on; hoverLine(on ? l : null); },
    })) : [];

    // ── C16: the blocking diagram follows the picked shot (else the first in time) — from the props ──
    const dance = useMemo(() => {
        if (!coverage || !blockingShown || !project) return null;
        const order = timeOrder(coverage, ids);
        const lineId = (selectedLineId && coverage.lines.some((l) => l.id === selectedLineId) ? selectedLineId : null) ?? order[0] ?? null;
        if (!lineId) return null;
        let start: ShotStartState | null = null, error: string | null = null, gets: string | null = null;
        try { start = shotStartState(coverage, lineId, ids); gets = modelGetsFor(project, coverage, lineId, ids); }
        catch (err) { error = `Could not work out where everyone is: ${err instanceof Error ? err.message : String(err)}`; }
        const line = coverage.lines.find((l) => l.id === lineId)!;
        const shot = line.shotId ? project.shotRows.find((r) => r.id === line.shotId) ?? null : null;
        const before = order.slice(0, Math.max(0, order.indexOf(lineId)));
        const chainChoices = before.filter((id) => !!coverage.cameraMoves?.[id])
            .map((id) => ({ lineId: id, label: labelOfLine(id) }));
        const nextId = nextShotOf(coverage, lineId, ids);
        const link = nextId ? { label: labelOfLine(nextId), linked: linkedNextOf(coverage, lineId) === nextId } : null;
        // t_fecded87 / t_673ac818: the background from the 3D set behind the subject — first frame, and last when the camera moves
        let bg: BackgroundCropViews | null = null, bgError: string | null = null;
        try {
            bg = {
                start: backgroundCropFor(project, coverage, lineId, 'start'),
                end: coverage.cameraMoves?.[lineId] ? backgroundCropFor(project, coverage, lineId, 'end') : null,
            };
        } catch (err) { bgError = err instanceof Error ? err.message : String(err); }
        return { lineId, start, error, gets, shot, chainChoices, link, bg, bgError };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [coverage, blockingShown, project, selectedLineId, ids]);
    const groupNamesById = useMemo(() => Object.fromEntries(bgGroups.map((g) => [g.id, g.name])), [bgGroups]);
    // C16b: Story Bible characters that can still go on this scene's floor plan (from the props, pure)
    const placeable = useMemo(() => {
        if (!project || !coverage || !project.scenes.some((s) => s.id === coverage.sceneId)) return [];
        return placeableCharacters(project.bibleEntities ?? [], sceneCharactersOf(project, coverage.sceneId).map((c) => c.id), Object.keys(coverage.actorPositions), voiceOnlyIds(project.bibleEntities, project.scenes));
    }, [project, coverage]);

    // Script → shot: after Write's 0.4 s settle, the list scrolls the lit row into view (smooth,
    // only if off-screen). A hover that started in the list never moves the list.
    const shotsBoxRef = useRef<HTMLDivElement>(null);
    const hoverFromListRef = useRef(false);
    const litShotId = hoverLit?.shotId ?? null;
    useEffect(() => {
        if (!litShotId || hoverFromListRef.current) return;
        const t = setTimeout(() => {
            const box = shotsBoxRef.current;
            const row = box?.querySelector(`[data-shot-id="${CSS.escape(litShotId)}"]`) as HTMLElement | null;
            const body = row?.closest('.shot-list-body') as HTMLElement | null;
            if (!row || !body) return;
            const v = body.getBoundingClientRect(), r = row.getBoundingClientRect();
            const top = revealScrollTop(r, { top: v.top, bottom: v.bottom, scrollTop: body.scrollTop }, 24);
            if (top !== null) body.scrollTo({ top, behavior: 'smooth' });
        }, HOVER_SETTLE_MS);
        return () => clearTimeout(t);
    }, [litShotId]);

    // Click a row → the script scrolls to its words (only if off-screen), as in Write.
    const scriptRef = useRef<HTMLDivElement>(null);
    const revealOnScript = (l: CoverageLineState) => {
        const box = scriptRef.current;
        if (!box || l.unplaced) return;
        const spans = l.shotId ? shotSpans.get(l.shotId) : null;
        const techRow = shownTechLines && l.shotId ? sceneRows.find((r) => r.id === l.shotId) : undefined;
        const lineId = (techRow && linesOfShot(techRow)[0]) || (spans?.[0]?.lineId ?? l.start.lineId);
        const el = box.querySelector(`[data-line-id="${CSS.escape(lineId)}"]`) as HTMLElement | null;
        if (!el) return;
        const v = box.getBoundingClientRect(), r = el.getBoundingClientRect();
        const top = revealScrollTop(r, { top: v.top, bottom: v.bottom, scrollTop: box.scrollTop });
        if (top !== null) box.scrollTo({ top, behavior: 'smooth' });
    };

    // Switching Script | Shot lines keeps the place: the lit / picked shot's first line, else the line that was on top.
    const keepPlace = useRef<{ lineId: string | null } | null>(null);
    const switchView = () => {
        const box = scriptRef.current;
        const top = box?.getBoundingClientRect().top ?? 0;
        let lineId: string | null = null;
        for (const el of box?.querySelectorAll<HTMLElement>('[data-line-id]') ?? []) {
            if (el.getBoundingClientRect().bottom <= top) continue;
            const id = el.dataset.lineId!;
            const t = techLines?.find((x) => (readOnly ? x.sourceLineIds.includes(id) : x.id === id));
            lineId = (readOnly ? t?.id : t?.sourceLineIds[0]) ?? null;
            if (lineId) break;
        }
        keepPlace.current = { lineId };
        setScriptView(!scriptView);
    };
    useEffect(() => {
        const keep = keepPlace.current, box = scriptRef.current;
        keepPlace.current = null;
        if (!keep || !box) return;
        if (active && !active.unplaced) { revealOnScript(active); return; }
        const el = keep.lineId ? box.querySelector(`[data-line-id="${CSS.escape(keep.lineId)}"]`) : null;
        if (el) box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scriptView]);

    /** A size picked in the menu at the line: a NEW line (the same drawLine the AD calls), or a size change. */
    const chooseSize = (size: LineSize) => {
        if (!sceneId) return;
        const p = penRef.current;
        if (p.kind === 'menu') {
            run('Could not add the line', () => {
                const { line } = drawLine({ sceneId, fromLineId: p.from, toLineId: p.to, size });
                setSelectedLineId(line.id);
            });
        } else if (p.kind === 'line-menu') {
            const label = labelOfLine(p.lineId);
            run(`Could not change the size of ${label}`, () => { setLineSize(sceneId, p.lineId, size); });
        }
        penEvent({ type: 'done' });
    };

    // Lane geometry: which script line is under the pointer (whole lines only).
    const pageRef = useRef<HTMLDivElement>(null);
    const lineUnder = (clientY: number): string | null => {
        const rows = [...(pageRef.current?.querySelectorAll<HTMLElement>('[data-line-id]') ?? [])].map((el) => {
            const r = el.getBoundingClientRect();
            return { id: el.dataset.lineId!, top: r.top, bottom: r.bottom };
        });
        return lineAtY(rows, clientY);
    };
    const laneRef = useRef<HTMLDivElement>(null);
    const capture = (pointerId: number) => {
        try { laneRef.current?.setPointerCapture(pointerId); }
        catch (err) { console.error('[coverage] pointer capture failed — the drag still works while the pointer stays on the page', err); }
    };

    // "Cover this scene": the same function the AD tools call; the answer is said plainly.
    const coverThisScene = () => {
        if (!sceneId) return;
        run('Could not cover this scene', () => {
            const out = coverScene(sceneId);
            const words = coverSceneWords(out);
            if (out.added > 0 && out.notes.length === 0) appToast.success(words, undefined, 'Coverage');
            else appToast.info(words);
        });
    };
    // Job 14: "Rebuild shot list" — the same function the AD tool calls; a shot with a picture → ask first.
    const rebuildList = async () => {
        if (!sceneId) return;
        const sid = sceneId;
        const say = (out: { removed: string[]; added: number; message: string }) => {
            setSelectedLineId(null);
            if (out.removed.length || out.added) appToast.success(out.message, undefined, 'Coverage');
            else appToast.info(out.message);
        };
        const fail = (e: unknown) => {
            const msg = e instanceof Error ? e.message : String(e);
            setError(`Could not rebuild the shot list: ${msg}`);
            appToast.error('Could not rebuild the shot list.', msg, 'Coverage');
        };
        await askBeforeReplace((replace) => rebuildShotList(sid, replace ? { replace } : undefined),
            { title: 'Rebuild the shot list?', okLabel: 'Rebuild' },
            (out) => { say(out); setError(null); }, fail);
    };

    // Rule notes (C7): the same check the AD's checkCoverageRules runs (coverage-actions), from the props.
    const ruleCheck = useMemo(() => {
        if (!project || !sceneId || !coverage || !script) return { check: null, error: null };
        try { return { check: coverageCheckOf(project, sceneId, coverage, script), error: null }; }
        catch (err) { return { check: null, error: err instanceof Error ? err.message : String(err) }; }
    }, [project, sceneId, coverage, script]);
    const openNotes = ruleCheck.check?.findings.filter((f) => !f.onPurpose).length ?? 0;
    const markRule = (ruleId: string, setupIds: string[], reason?: string) => {
        if (!sceneId) return;
        run('Could not mark it on purpose', () => { markOnPurpose(sceneId, ruleId, setupIds, reason, 'director'); });
    };
    const undoRule = (breakId: string) => {
        if (!sceneId) return;
        run('Could not undo "on purpose"', () => { clearOnPurpose(sceneId, breakId); });
    };
    // t_15ae9f00: "Add Maya to the cast" — the SAME addToSceneCast the AD calls.
    const fixCast = (characterId: string) => {
        if (!sceneId) return;
        run('Could not add them to the cast', () => { addToSceneCast(sceneId, characterId); });
    };
    // shot-agrees-words: the night scene's sun → moonlight — the SAME swapLight as Blocking's Swap and the AD.
    const fixLight = (lightId: string) => {
        if (!sceneId) return;
        run('Could not change the light', () => { swapLight(sceneId, lightId, 'moonlight'); });
    };
    const showRuleView = (v: DrawerView) => {
        if (v.kind === 'rules') { setRuleFocus(v.focus); setTab('rules'); }
        else setTab('rules');
        setPanelOpen(true);
    };

    // C16: the C6a Placement folds and the C11 "On:" pickers are no longer under the shot list (owner, 2026-10-27);
    // their actions stay (AD describeShotPlacement / setShotSubjects, CoverageShotList props).

    // Drag edge: Write's rule — resize the panel element directly, save the width once on release.
    const panelElRef = useRef<HTMLDivElement>(null);
    const startPanelDrag = (e: React.MouseEvent) => {
        e.preventDefault();
        const startX = e.clientX, startW = lay.panelW;
        let lastW = startW;
        const onMove = (ev: MouseEvent) => {
            lastW = Math.min(Math.max(startW + (startX - ev.clientX), PANEL_DRAG_MIN_W), PANEL_DRAG_MAX_W);
            if (panelElRef.current) panelElRef.current.style.width = `${lastW}px`;
        };
        const onUp = () => {
            if (lastW !== startW) setPanelW(lastW);
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';
    };

    const headerButton = useMemo(() => <SidePanelButton open={panelOpen} onToggle={() => setPanelOpen((v) => !v)} />, [panelOpen]);

    if (!project) return <div className="p-6 text-sm text-muted-foreground">No project open.</div>;

    return (
        <div className="spe-environment relative min-w-0" data-coverage-page="">
            <HeaderRight>{headerButton}</HeaderRight>
            <div ref={setRowEl} className="spe-main-area min-w-0">
                <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-coverage-left="">
                    {/* STEP 2b: no top strip — its tools (scene · Cover this scene · Rebuild shot list) live in
                        the bottom bar, so the script page starts right under the app header. */}

                    {/* STEP 1b: Coverage never makes shots — no shots in this scene → say so and point at Write's own Create Shot */}
                    {isHydrated && script && project && sceneRows.length === 0 && (
                        <div className="shrink-0 border-b border-border/40 px-4 py-2 text-sm text-muted-foreground" data-coverage-no-shots="">
                            No shots in this scene yet. In Write, select the script lines, right-click and pick Create Shot.{' '}
                            <Link href="/develop?tab=write" className="underline hover:text-foreground" onClick={() => beginPageSwitch('/develop?tab=write')}>Open Write</Link>
                        </div>
                    )}
                    {/* ── the script: Write's page on Write's halo (a click on the empty page = get out) ──
                        STEP 2b: right-click = Write's script menu (same component, same actions). */}
                    <ScriptContextMenu
                        disabled={!!techLines}
                        onOpenChange={onScriptMenuOpen}
                        hasTextSelected={ctxHasWords}
                        onCopy={copyWords}
                        onPaste={() => {}}
                        pasteDisabledReason="The script is written in the Write tab"
                        onMark={(c) => { markBreakdownWords(lines, ctxWordsRef.current, c); }}
                        storyDayEnabled={ctxLine?.type === 'scene-heading'}
                        onStoryDay={() => ctxLine && openStoryDay(ctxLine.id)}
                        marksUnderCursor={marksUnderCursor}
                        onRemoveMark={(id) => useScreenplayStore.getState().removeBreakdownMark(id)}
                        lostCount={lostMarks.length}
                        onClearLost={() => { const st = useScreenplayStore.getState(); for (const m of lostMarks) st.removeBreakdownMark(m.id); }}
                        sizes={sizes}
                        onCreateShot={(f) => { createShotFromWords(lines, ctxWordsRef.current, f); }}
                        turn={ctxLine && sceneId ? {
                            isTurn: coverage?.turnLineId === ctxLine.id,
                            disabledReason: ctxLine.type === 'action' || ctxLine.type === 'dialogue'
                                ? undefined : 'The turn is something we see or hear: an action or dialogue line',
                            onSet: () => run('Could not set the turn', () => { setSceneTurn(sceneId, ctxLine.id); }),
                            onClear: () => run('Could not clear the turn', () => { setSceneTurn(sceneId, null); }),
                        } : undefined}
                    >
                    <div ref={scriptRef} className="spe-page-container min-h-0 min-w-0" style={{ paddingTop: 16 }}
                        onMouseLeave={() => hoverScript(null)} data-coverage-script=""
                        onContextMenuCapture={(e) => {
                            let at: { lineId: string; offset: number } | null = null;
                            const doc = e.currentTarget.ownerDocument as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
                            const cp = doc.caretPositionFromPoint?.(e.clientX, e.clientY);
                            if (cp) at = linePointOf(cp.offsetNode, cp.offset);
                            if (!at) {
                                const id = (e.target as HTMLElement).closest?.('[data-line-id]')?.getAttribute('data-line-id');
                                at = id ? { lineId: id, offset: 0 } : null;
                            }
                            ctxPointRef.current = at;
                        }}
                        onPointerDown={(e) => {
                            const t = e.target as HTMLElement;
                            if (t === e.currentTarget || t.classList.contains('spe-pages-wrapper')) getOut();
                        }}>
                        {!isHydrated && <div className="p-6 text-sm text-muted-foreground"><LoadingLine text="Loading the screenplay…" /></div>}
                        {isHydrated && !script && (
                            <div className="p-6 text-sm text-muted-foreground">
                                {scene ? `“${scene.heading}” is not in the screenplay right now.` : 'This screenplay has no scenes yet.'} Write it in the Write tab first.
                            </div>
                        )}
                        {script && shownTechLines && sceneId && (
                            <TechScriptColumn
                                sceneId={sceneId}
                                techLines={shownTechLines}
                                rows={sceneRows}
                                bible={project.bibleEntities}
                                techNames={scene?.techNames}
                                shotNames={shotNames}
                                marks={rowMarks}
                                litShotId={hoveredShotId ?? active?.shotId ?? null}
                                selectedShotId={selected?.shotId ?? null}
                                changed={techChanged}
                                zoom={lay.scriptScale}
                                onHoverLine={(id) => {
                                    hoverFromListRef.current = false;
                                    const shot = hoverTechLine(sceneRows, id);
                                    setHoverLineId(shot ? lineOfShot(shot.id)?.id ?? null : null);
                                }}
                                onHoverShot={(id) => { hoverFromListRef.current = false; useShotLinkStore.getState().setHovered(id); setHoverLineId(id ? lineOfShot(id)?.id ?? null : null); }}
                                onPickShot={(id) => { const l = lineIdForPick(id); if (l) setSelectedLineId(l); }}
                                run={run}
                                onReread={() => { if (sceneId) rereadScene(sceneId).catch((e: unknown) => appToast.error('Could not re-read the scene.', e instanceof Error ? e.message : String(e), 'Coverage')); }}
                            />
                        )}
                        {script && !shownTechLines && (
                            <>
                                {/* Step 3: an unread scene keeps the real script, with one plain line + the SAME read as the AD's readScriptAgain */}
                                {!techLines && <div className="spe-tech-banner mx-auto max-w-[816px]" data-tech-unread="">
                                    <span>This scene hasn&apos;t been read yet.</span>
                                    <Button variant="outline" size="sm" onClick={() => { import('@/lib/technical-script/run').then((m) => m.readTechnicalScript()).catch((e: unknown) => appToast.error('Could not start the script read.', e instanceof Error ? e.message : String(e), 'Coverage')); }}>Read the script</Button>
                                </div>}
                                {/* STEP 2 item 9: no "not on the script yet" line above the page — a shot with no margin
                                    line says a dim "no lines" inside its own row in the shot list. */}
                                {/* One tall page: .spe-page's look and padding; only its fixed height is let go. */}
                                <div className="spe-pages-wrapper" style={lay.scriptScale !== 1 ? { zoom: lay.scriptScale } : undefined}>
                                <div ref={pageRef} className="spe-page" data-coverage-read-only={readOnly ? '' : undefined} style={{ position: 'relative', height: 'auto', overflow: 'visible', userSelect: penHeld(pen) ? 'none' : undefined }}>
                                    {/* the drawing lane: the page's left margin. Press on a line, drag down, release → sizes. */}
                                    {!readOnly && <div ref={laneRef} data-coverage-pen-lane="" aria-label="Margin: press and drag down to add a line"
                                        title="Press and drag down over the script to add a line"
                                        style={{ position: 'absolute', left: 8, width: LEFT - 12, top: 0, bottom: 0, cursor: 'crosshair', userSelect: 'none', touchAction: 'none', zIndex: 0 }}
                                        onPointerDown={(e) => {
                                            if (e.button !== 0) return;
                                            e.preventDefault();
                                            window.getSelection()?.removeAllRanges();
                                            setSelectedLineId(null);
                                            const id = lineUnder(e.clientY);
                                            if (!id) return;
                                            capture(e.pointerId);
                                            penEvent({ type: 'down', lineId: id });
                                        }}
                                        onPointerMove={(e) => { if (penHeld(penRef.current)) penEvent({ type: 'move', lineId: lineUnder(e.clientY) }); }}
                                        onPointerUp={() => { if (penHeld(penRef.current)) penEvent({ type: 'up' }); }}
                                        onPointerCancel={() => penEvent({ type: 'escape' })} />}
                                    {script.lines.map((line, row) => {
                                        const painted = !readOnly && !!paint && row >= paint.from && row <= paint.to;
                                        const lit = litLines.has(line.id) || painted;
                                        const ranges = wordsByLine.get(line.id);
                                        return (
                                            <div key={line.id} data-line-id={line.id} className={`spe-line spe-line--${line.type}`}
                                                onMouseEnter={() => hoverScript(line.id)}
                                                onClick={readOnly ? () => {
                                                    if (!window.getSelection()?.isCollapsed) return; // selecting words to copy
                                                    const l = hoverScriptLine(bars, ids, line.id, shotSpans);
                                                    if (l) pickBar(l);
                                                } : undefined}>
                                                {/* the lined-script bars; the Script view draws the SAME bars, read only (owner 2026-12-04):
                                                    shot-list colour, label, hover / click = the shot — no ticks, no size menu */}
                                                {bars.map((l) => {
                                                    const col = layout.column[l.id];
                                                    if (col === undefined || resizing?.id === l.id) return null;
                                                    const span = { from: ids.indexOf(l.start.lineId), to: ids.indexOf(l.end.lineId) };
                                                    const from = Math.min(span.from, span.to), to = Math.max(span.from, span.to);
                                                    if (row < from || row > to) return null;
                                                    const x = -MARGIN_GAP - (col + 1) * colW;
                                                    const on = active?.id === l.id || selectedLineId === l.id || menuLine?.id === l.id;
                                                    const color = (readOnly && l.shotId && rowMarks[l.shotId]?.color) || colorOf(l.size);
                                                    const name = (l.shotId && shotNames.get(l.shotId)) || '?';
                                                    // Script view: thicker bars + a readable label (owner 2026-12-04), the editable page keeps its look
                                                    const w = readOnly ? (on ? 4 : 3) : (on ? 3 : 2);
                                                    return (
                                                        <div key={l.id} data-coverage-line={l.id} data-coverage-bar-shot={l.shotId} data-column={col}
                                                            title={readOnly ? name : `${name} · ${nameOf(l.size)} — click for sizes`}
                                                            onMouseEnter={(e) => { e.stopPropagation(); hoverLine(l); }}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                if (readOnly) { pickBar(l); return; }
                                                                pickLine(l.id); penEvent({ type: 'pick-line', lineId: l.id });
                                                            }}
                                                            style={{ position: 'absolute', left: x, width: colW, top: row === from ? 4 : 0, bottom: row === to ? 2 : 0, cursor: 'pointer', zIndex: 1, userSelect: 'none' }}>
                                                            <div style={{ position: 'absolute', left: Math.floor(colW / 2) - 1, top: 0, bottom: 0, borderLeft: `${w}px solid ${color}` }} />
                                                            {row === from && (
                                                                <span style={{ position: 'absolute', top: readOnly ? -13 : -12, left: 0, fontSize: readOnly ? 10 : 9, fontWeight: readOnly ? 600 : undefined, lineHeight: 1, color, fontFamily: 'var(--font-sans)', whiteSpace: 'nowrap' }}>{name}</span>
                                                            )}
                                                            {/* the start tick: drag it up / down to make the shot start earlier / later */}
                                                            {!readOnly && row === from && (
                                                                <div data-coverage-line-start={l.id} title="Drag to make the shot start earlier or later"
                                                                    style={{ position: 'absolute', left: Math.floor(colW / 2) - 5, top: -4, width: 11, height: 8, cursor: 'ns-resize', touchAction: 'none' }}
                                                                    onClick={(e) => e.stopPropagation()}
                                                                    onPointerDown={(e) => {
                                                                        if (e.button !== 0) return;
                                                                        e.preventDefault(); e.stopPropagation();
                                                                        window.getSelection()?.removeAllRanges();
                                                                        capture(e.pointerId);
                                                                        penEvent({ type: 'tick', lineId: l.id, start: l.start.lineId, end: l.end.lineId, edge: 'start' });
                                                                    }}>
                                                                    <div style={{ position: 'absolute', left: 2, top: 3, width: 7, borderTop: `2px solid ${colorOf(l.size)}` }} />
                                                                </div>
                                                            )}
                                                            {/* the end tick: drag it up / down to make the line shorter / longer */}
                                                            {!readOnly && row === to && (
                                                                <div data-coverage-line-end={l.id} title="Drag to make the line longer or shorter"
                                                                    style={{ position: 'absolute', left: Math.floor(colW / 2) - 5, bottom: -4, width: 11, height: 8, cursor: 'ns-resize', touchAction: 'none' }}
                                                                    onClick={(e) => e.stopPropagation()}
                                                                    onPointerDown={(e) => {
                                                                        if (e.button !== 0) return;
                                                                        e.preventDefault(); e.stopPropagation();
                                                                        window.getSelection()?.removeAllRanges();
                                                                        capture(e.pointerId);
                                                                        penEvent({ type: 'tick', lineId: l.id, start: l.start.lineId, end: l.end.lineId });
                                                                    }}>
                                                                    <div style={{ position: 'absolute', left: 2, bottom: 4, width: 7, borderTop: `2px solid ${colorOf(l.size)}` }} />
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                                {/* the line being painted (or made longer / shorter), under the pointer */}
                                                {painted && paint && (
                                                    <div aria-hidden data-coverage-pen-line="" style={{ position: 'absolute', left: -MARGIN_GAP - (paintCol + 1) * colW, width: colW, top: row === paint.from ? 4 : 0, bottom: row === paint.to ? 2 : 0, pointerEvents: 'none', zIndex: 2 }}>
                                                        <div style={{ position: 'absolute', left: Math.floor(colW / 2) - 1, top: 0, bottom: 0, borderLeft: `3px solid ${paintColor}` }} />
                                                        {row === paint.to && <div style={{ position: 'absolute', left: Math.floor(colW / 2) - 3, bottom: 0, width: 7, borderTop: `2px solid ${paintColor}` }} />}
                                                    </div>
                                                )}
                                                {/* the size menu, AT the line's end */}
                                                {!readOnly && menuRow === row && (
                                                    <div data-coverage-pen-menu="" role="menu" aria-label="Shot size"
                                                        className="st-ctx flex items-center gap-1 px-2 py-1"
                                                        style={{ position: 'absolute', left: -LEFT + 8, top: '100%', marginTop: 4, zIndex: 5, whiteSpace: 'nowrap', userSelect: 'none' }}>
                                                        {menuLine && (
                                                            <span className="mr-1 text-muted-foreground">
                                                                <span style={{ color: colorOf(menuLine.size) }}>{labelOfLine(menuLine.id)}</span>
                                                            </span>
                                                        )}
                                                        {sizes.map((s) => (
                                                            <Button key={s.id} variant="text" size="sm" role="menuitem" style={{ color: s.color }}
                                                                aria-pressed={menuLine ? menuLine.size === s.framing : undefined}
                                                                className={menuLine && menuLine.size === s.framing ? 'underline underline-offset-4' : undefined}
                                                                onClick={() => chooseSize(s.id)}>{s.label}</Button>
                                                        ))}
                                                        {menuLine && (
                                                            <Button variant="text" size="sm" role="menuitem" className="text-destructive"
                                                                onClick={() => { run(`Could not remove ${labelOfLine(menuLine.id)}`, () => { removeLine(menuLine.sceneId, menuLine.id); setSelectedLineId(null); }); penEvent({ type: 'done' }); }}>Remove</Button>
                                                        )}
                                                    </div>
                                                )}
                                                <span className={`spe-line-text${lit ? ' spe-shot-words' : ''}`}>
                                                    {(() => {
                                                        // STEP 2b: the shot's lit words + (Breakdown on) Write's breakdown colours.
                                                        const bd = showBreakdown ? marksPerLine.get(line.id) ?? [] : [];
                                                        if (!ranges && !bd.length) return line.text || '\u00A0';
                                                        return scriptSegments(line.text ?? '', ranges ?? [], bd).map((seg, i) => {
                                                            const cls = [seg.lit ? 'spe-shot-words' : '', ...seg.cats.map((c) => `spe-bd spe-bd--${c}`)].filter(Boolean).join(' ');
                                                            return cls ? <span key={i} className={cls}>{seg.text}</span> : <React.Fragment key={i}>{seg.text}</React.Fragment>;
                                                        });
                                                    })()}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                                </div>
                            </>
                        )}
                    </div>
                    </ScriptContextMenu>
                </div>

                {/* ── the side panel: Write's shell (drag edge + navigator + tab strip) ── */}
                {coverage && lay.open && (
                    <>
                        <div className="spe-nav-drag-handle" onMouseDown={startPanelDrag} title="Drag to resize the side panel" />
                        <div ref={panelElRef} className="spe-navigator min-h-0" style={{ width: lay.panelW }} data-coverage-panel={tab}>
                            {/* C14: the panel starts at the top — its tabs and Simple / Advanced share one row. */}
                            <div className="spe-navigator-tabs" data-coverage-tabs-row="">
                                <div className="flex min-w-0 flex-1 items-stretch gap-[2px]" role="tablist" aria-label="Side panel">
                                    {COVERAGE_PANEL_TABS.map((t) => (
                                        <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} title={t.title}
                                            className={`spe-navigator-tab${tab === t.id ? ' spe-navigator-tab--active' : ''}`}
                                            style={{ paddingLeft: 6, paddingRight: 6 }}
                                            data-coverage-tab={t.id} onClick={() => setTab(t.id)}>
                                            {t.label}
                                            {t.id === 'rules' && ruleCheck.error && <span className="ml-1 text-destructive" data-rule-badge="error" title="The rules could not be checked">!</span>}
                                            {t.id === 'rules' && !ruleCheck.error && openNotes > 0 && (
                                                <span className="ml-1 rounded-full bg-amber-400/15 px-1.5 tabular-nums text-amber-400" data-rule-badge="" title={ruleCheck.check?.notes}>{openNotes}</span>
                                            )}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            {tab === 'shots' && (
                                <div className={blocking ? `flex min-h-0 min-w-0 flex-1${split.mode === 'stacked' && !blockFull ? ' flex-col-reverse' : ''}` : 'contents'}
                                    data-coverage-blocking={blocking ? (blockFull ? 'full' : 'on') : 'off'}
                                    data-blocking-layout={blocking ? (blockFull ? 'full' : split.mode) : undefined}>
                                {!(blocking && blockFull) && (
                                <div className="spe-navigator-shotlist-embed" ref={shotsBoxRef} data-coverage-shots-tab=""
                                    style={blocking ? (split.mode === 'side' ? { flex: `0 0 ${split.listW}px`, minWidth: 0 } : { flex: '1 1 0', minHeight: 0, minWidth: 0 }) : undefined}
                                    onClickCapture={(e) => {
                                        // STEP 6: Ctrl/Shift+click blocks shots together (the row's own onPick) — it never picks one shot
                                        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
                                        // t_0f8c7b74: data-shot-row is on EVERY row (data-shot-id only on rows that had a line —
                                        // why 1B/1G/1H/1K could not be picked)
                                        const row = (e.target as HTMLElement).closest?.('[data-shot-row]') as HTMLElement | null;
                                        const shotId = row?.dataset.shotRow;
                                        if (!shotId) return;
                                        const l = lineOfShot(shotId);
                                        if (l) { pickLine(l.id); revealOnScript(l); return; }
                                        const made = lineIdForPick(shotId);
                                        if (made) pickLine(made);
                                    }}
                                    onMouseLeave={() => { hoverFromListRef.current = false; hoverLine(null); }}>
                                    {/* Write's own shot list, moved here (same component, same look). */}
                                    <ShotListPanel
                                        sceneGraph={sceneGraph}
                                        screenplayLines={lines}
                                        isOpen
                                        onToggle={() => setPanelOpen(false)}
                                        width={lay.panelW}
                                        embedded
                                        onlySceneId={sceneId ?? undefined}
                                        rowMarks={rowMarks}
                                        marginRows={marginRows}
                                        selectedShotId={selected?.shotId ?? null}
                                        directingRight={
                                            <>
                                            <button type="button" className="font-sans text-[11px]" data-coverage-blocking-switch="" aria-pressed={blocking}
                                                title="Blocking — the diagram beside the shot list: where everyone is when each shot starts"
                                                style={{ cursor: 'pointer', padding: '1px 8px', borderRadius: 4, border: '1px solid #f08a3c', fontWeight: 600,
                                                    background: blocking ? '#f08a3c' : 'transparent', color: blocking ? '#1a1206' : '#f08a3c' }}
                                                onClick={() => { setBlocking(!blocking); setBlockFull(false); }}>
                                                Blocking
                                            </button>
                                            </>
                                        }
                                        onShotHover={(shotId) => {
                                            hoverFromListRef.current = !!shotId;
                                            const l = shotId ? lineOfShot(shotId) : undefined;
                                            if (l) hoverLine(l);
                                            else { setHoverLineId(null); useShotLinkStore.getState().setHovered(shotId); }
                                        }}
                                        onShotClick={(shotId) => {
                                            useShotLinkStore.getState().setHovered(shotId);
                                            const l = lineOfShot(shotId);
                                            if (l) revealOnScript(l);
                                        }}
                                        onShotPick={(shotId, mods) => {
                                            // STEP 6: Ctrl/Shift+click = block several shots together; one shot alone = back to one shot
                                            if (!mods.ctrl && !mods.shift) { endBlockTogether(); return; }
                                            if (!sceneId) return;
                                            const lid = lineIdForPick(shotId);
                                            if (!lid) return;
                                            run('Could not block those shots together', () => {
                                                const left = toggleBlockTogether(sceneId, selectedLineId ?? dance?.lineId ?? null, lid, mods.shift);
                                                if (left.length === 1) pickLine(left[0]);
                                            });
                                        }}
                                        onBlockTogether={(shotId) => {
                                            if (!sceneId) return;
                                            const lid = lineIdForPick(shotId);
                                            if (!lid) return;
                                            run('Could not block those shots together', () => {
                                                blockTogetherFromMenu(sceneId, selectedLineId ?? dance?.lineId ?? null, lid);
                                                if (!blocking) setBlocking(true);
                                            });
                                        }}
                                    />
                                </div>
                                )}
                                {/* STEP 2 item 2: the edge beside the diagram = the soft panel-line colour (border-border/40), never white */}
                                {blocking && coverage && (
                                    <div className={`relative min-h-0 min-w-0 border-border/40 ${blockFull || split.mode === 'side' ? 'flex-1 border-l py-1 pl-1' : 'border-b px-1 py-1'}`}
                                        style={{ ...(!blockFull && split.mode === 'stacked' ? { flex: '0 0 52%' } : {}) }}
                                        data-coverage-blocking-diagram="">
                                        <BlockingDiagram
                                            key={`${dance?.lineId ?? 'none'}:${props.initialBlockingMenu ? 'm' : ''}`}
                                            coverage={onCoverage ?? coverage}
                                            start={dance?.start ?? null}
                                            startError={togetherError ?? continuityError ?? (subjectListError ? `Could not read who can be in a shot: ${subjectListError}` : null) ?? dance?.error ?? null}
                                            shot={dance?.shot ?? null}
                                            modelGets={dance?.gets ?? null}
                                            backgroundCrop={dance?.bg ?? null}
                                            backgroundCropError={dance?.bgError ?? null}
                                            sharpZone={sharpZone}
                                            onMakeBackgroundCrop={(lineId: string, frame: CropFrame) => makeShotBackgroundCrop(coverage.sceneId, lineId, frame)}
                                            chainChoices={dance?.chainChoices ?? []}
                                            groupNames={groupNamesById}
                                            fullScreen={blockFull}
                                            onFullScreen={setBlockFull}
                                            initialMenu={props.initialBlockingMenu}
                                            onAimCamera={(id: string, at: Point) => run('Could not aim the camera', () => { aimCamera(coverage.sceneId, id, at); })}
                                            onMoveCamera={(id: string, to: Point) => run('Could not move the camera', () => { moveCamera(coverage.sceneId, id, to); })}
                                            onSetMove={(lineId: string, m: CameraMove) => run('Could not save the camera move', () => { setShotCameraMove(coverage.sceneId, lineId, m); })}
                                            onClearMove={(lineId: string) => run('Could not remove the camera move', () => { clearShotCameraMove(coverage.sceneId, lineId); })}
                                            onFlipMove={(lineId: string) => run('Could not flip the camera move', () => { flipShotCameraMove(coverage.sceneId, lineId); })}
                                            onChain={(from: string, to: string) => run('Could not link the camera moves', () => { chainShotCameraMove(coverage.sceneId, from, to); })}
                                            onSetActorMove={(lineId: string, actorId: string, to: ActorSpot | null) => run('Could not save where the character walks', () => { setShotActorMove(coverage.sceneId, lineId, actorId, to); })}
                                            link={dance?.link ?? null}
                                            onLinkNext={(lineId: string) => run('Could not link to the next shot', () => { linkShotToNext(coverage.sceneId, lineId); })}
                                            onUnlinkNext={(lineId: string) => run('Could not unlink the next shot', () => { unlinkShotFromNext(coverage.sceneId, lineId); })}
                                            onUnchain={(lineId: string) => run('Could not unlink the camera move', () => { unchainShotCameraMove(coverage.sceneId, lineId); })}
                                            together={together}
                                            shotName={labelOfLine}
                                            onEndTogether={endBlockTogether}
                                            onMoveAcross={(lineIds, m) => run('Could not save the move across the shots', () => { moveCameraAcrossShots(coverage.sceneId, lineIds, m); })}
                                            onSetActorStart={(lineId, actorId, at) => run('Could not save where the character starts', () => { setShotActorStart(coverage.sceneId, lineId, actorId, at); })}
                                            onSetActorInRoom={(lineId, actorId, inRoom) => run('Could not change who is in the room', () => { setShotActorInRoom(coverage.sceneId, lineId, actorId, inRoom); })}
                                            unplaced={placeable.filter((c) => c.inScene).map((c) => c.name)}
                                            placeable={placeable}
                                            onPlaceCharacter={(id: string, at?: Point) => run('Could not put the character in the scene', () => {
                                                const r = roomBounds(coverage.floorPlan);
                                                placeCharacter(coverage.sceneId, id, at ?? { x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 });
                                            })}
                                            onMoveActor={(id: string, to: Point) => run('Could not move the character', () => { moveActor(coverage.sceneId, id, to); })}
                                            onTurnActor={(id: string, deg: number) => run('Could not turn the character', () => { turnActor(coverage.sceneId, id, deg); })}
                                            onPickShot={(lineId: string) => pickLine(lineId)}
                                            onPlaceLight={(l: RoomLight) => run('Could not place the light', () => { placeLight(coverage.sceneId, l); })}
                                            onRemoveLight={(id: string) => run('Could not remove the light', () => { removeLight(coverage.sceneId, id); })}
                                            onLightWindow={(l: RoomLight, windowId: string | null) => run('Could not set the window the light comes through', () => { placeLightThroughWindow(coverage.sceneId, l, windowId); })}
                                            onAddLibraryLight={(presetId: string, at?: Point) => run('Could not add the light', () => { addLibraryLight(coverage.sceneId, presetId, at ? { point: at } : {}); })}
                                            onSetSubjects={(setupId: string, ids: string[]) => run('Could not change who the shot is on', () => { setSetupSubjects(coverage.sceneId, setupId, ids); })}
                                            onGroupStep={(label: string, fn: () => void) => run(`Could not ${label.toLowerCase()}`, () => { coverageStep(label, fn); })}
                                            cameraSees={(() => {
                                                const setupId = coverage.lines.find((l) => l.id === dance?.lineId)?.setupId;
                                                return setupId ? seesNamesOf(setupId) : null;
                                            })()}
                                            cameraSize={(() => {
                                                const l = coverage.lines.find((x) => x.id === dance?.lineId);
                                                return l?.shotId ? rowMarks[l.shotId]?.cameraSize ?? null : null;
                                            })()}
                                        />
                                    </div>
                                )}
                                </div>
                            )}
                            {tab === 'plan' && (
                                <div className="spe-navigator-content" data-coverage-plan="">
                                    <FloorPlanPanel
                                        coverage={coverage}
                                        onSetSetting={(s: PlanSetting) => run('Could not switch Interior / Exterior', () => { setPlanSetting(coverage.sceneId, s); })}
                                        onRotateCompass={(deg: number) => run('Could not turn the compass', () => { rotateCompass(coverage.sceneId, deg); })}
                                        onDescribeSide={(id: string, text: string) => run('Could not save the words for that side', () => { describeSide(coverage.sceneId, id, text); })}
                                        groups={bgGroups}
                                        onPlaceGroupArea={(gid: string) => run('Could not place the group on the floor plan', () => { placeGroupArea(coverage.sceneId, gid); })}
                                        onClearGroupArea={(gid: string) => run('Could not remove the group\'s area', () => { clearGroupArea(coverage.sceneId, gid); })}
                                        onAddWalkPath={(gid: string) => run('Could not add the walk-through', () => { addGroupWalkPath(coverage.sceneId, { groupId: gid }); })}
                                        onRemoveWalkPath={(pid: string) => run('Could not remove the walk-through', () => { removeGroupWalkPath(coverage.sceneId, pid); })}
                                        onResizeRoom={(w: number, d: number) => run('Could not change the room size', () => { setRoomSize(coverage.sceneId, w, d); })}
                                        onPlacePiece={(pc: RoomPiece) => run('Could not place the piece', () => { placePiece(coverage.sceneId, pc); })}
                                        onRemovePiece={(id: string) => run('Could not remove the piece', () => { removePiece(coverage.sceneId, id); })}
                                        onPlaceOpening={(o: RoomOpening) => run(`Could not move the ${o.name}`, () => { placeOpening(coverage.sceneId, o); })}
                                        onPlaceFloorPlanThings={(t: { pieces?: RoomPiece[]; openings?: RoomOpening[] }) => run('Could not move what you picked', () => { placeFloorPlanThings(coverage.sceneId, t); })}
                                        onPickRoom={(roomId: string) => { void pickRoomAsking(coverage.sceneId, roomId, 'Coverage'); }}
                                        setRoom={setRoom}
                                        sharpZone={sharpZone}
                                        onReadRoom={() => { void readRoomAsking(coverage.sceneId, 'Coverage'); }}
                                        onReblock={() => { void reblockAsking(coverage.sceneId, 'Coverage'); }}
                                        missingPieces={missingPieces(coverage.sceneId)}
                                        onAddMissingPiece={(noun: string) => run('Could not add the piece', () => { appToast.success(`The ${addMissingPiece(coverage.sceneId, noun).name} is in the room.`, undefined, 'Coverage'); })}
                                        comings={comingsToStage(coverage.sceneId)}
                                        onStageComings={() => run('Could not stage the comings and goings', () => { appToast.success(stageComings(coverage.sceneId).words, undefined, 'Coverage'); })}
                                    />
                                </div>
                            )}
                            {(tab === 'rules' || tab === 'film-rules') && (
                                <div className="spe-navigator-content" data-coverage-film-rules-tab="">
                                    {/* C16c: ONE "Film rules" tab — this scene's notes on top, every rule below (each once). */}
                                    <RuleNotesDrawer embedded view={{ kind: 'notes' }}
                                        check={ruleCheck.check} checkError={ruleCheck.error}
                                        onView={showRuleView} onClose={() => setTab('shots')} onMark={markRule} onUndo={undoRule} onFixCast={fixCast} onFixLight={fixLight} />
                                    <div className="mx-[14px] mt-2 border-t border-border/40 pt-2 font-sans text-[11px] text-muted-foreground">All film rules</div>
                                    <RuleNotesDrawer embedded view={{ kind: 'rules', focus: ruleFocus }}
                                        check={ruleCheck.check} checkError={ruleCheck.error}
                                        onView={showRuleView} onClose={() => setTab('shots')} onMark={markRule} onUndo={undoRule} onFixCast={fixCast} onFixLight={fixLight} />
                                </div>
                            )}
                        </div>
                    </>
                )}
            </div>

            {/* ── STEP 2b: Write's bottom bar (the SAME component), with Coverage's scene picker and tools in it ── */}
            <ScriptBottomBar
                breakdown={{
                    on: showBreakdown,
                    count: breakdownMarks?.length ?? 0,
                    lost: lostMarks.length,
                    onToggle: () => setShowBreakdown(!showBreakdown),
                }}
                scriptView={{
                    on: readOnly || !techLines,
                    only: techLines ? undefined : 'This scene has no shot lines yet, so it already shows the script',
                    onToggle: switchView,
                }}
                filmCheck={{
                    status: filmCheck.status,
                    hasRun: filmCheck.hasRun,
                    findings: filmCheck.findings,
                    onClick: () => {
                        if (filmCheck.status === 'running') return;
                        if (!filmCheck.hasRun || filmCheck.status === 'error') { runFilmCheck(); setFilmCheckPanelOpen(true); return; }
                        setFilmCheckPanelOpen((o) => !o);
                    },
                }}
                status={{
                    pageCount: scripts.length,
                    currentScene: scene?.heading ?? '',
                    counter: `${Math.max(1, scripts.findIndex((s) => s.sceneId === sceneId) + 1)} of ${Math.max(scripts.length, 1)}`,
                    sceneSlot: (
                        <Select value={sceneId ?? ''} onValueChange={(v) => { setPickedId(v); setSelectedLineId(null); penEvent({ type: 'escape' }); }}>
                            <SelectTrigger data-coverage-scene-pick="" title={scene ? `${scripts.find((s) => s.sceneId === sceneId)?.number ?? ''}. ${scene.heading}` : undefined}
                                className="h-6 w-[260px] min-w-[100px] shrink overflow-hidden border-none bg-transparent px-1 text-xs [&>span]:block [&>span]:min-w-0 [&>span]:truncate">
                                <SelectValue placeholder="Pick a scene" />
                            </SelectTrigger>
                            <SelectContent>
                                {scripts.map((s) => (
                                    <SelectItem key={s.sceneId} value={s.sceneId}>{s.number}. {s.heading}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    ),
                    center: (
                        <span className="flex min-w-0 items-center gap-2 font-sans text-xs" data-coverage-bar-tools="">
                            <Button variant="text" size="sm" className="shrink-0" data-coverage-cover="" onClick={coverThisScene} disabled={!script}>Cover this scene</Button>
                            <Button variant="text" size="sm" className="shrink-0" data-coverage-rebuild="" onClick={() => { void rebuildList(); }} disabled={!script}
                                title="Remove shots that are only the scene heading or a name, then fill the list back from the script">Rebuild shot list</Button>
                            {error && <span className="min-w-0 truncate text-destructive" role="alert" title={error}>{error}</span>}
                        </span>
                    ),
                    // owner 2026-12-04: no Saved label (saving is automatic), no zoom (the app header's), no ↶ ↷ (Ctrl+Z / Ctrl+Shift+Z)
                    isDirty: false,
                    lastSavedLabel: null,
                    isLight: false,
                }}
            />

            {/* Film Check findings: the same panel as Write's (Write fixes the words). */}
            <FilmCheckPanel
                open={filmCheckPanelOpen}
                status={filmCheck.status}
                findings={filmCheck.findings}
                error={filmCheck.error}
                hasRun={filmCheck.hasRun}
                truncated={filmCheck.truncated}
                onClose={() => setFilmCheckPanelOpen(false)}
                onRerun={runFilmCheck}
                onLeave={filmCheck.leave}
            />

            {/* Story day: the same words and the same save as Write's. */}
            <Dialog open={!!storyDayEdit} onOpenChange={(o) => { if (!o) setStoryDayEdit(null); }}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>Story day</DialogTitle>
                        <DialogDescription>
                            {storyDayEdit?.heading}<br />
                            The day in the story this scene happens on, not its place in the movie. Scenes on the same story day share wardrobe and makeup.
                        </DialogDescription>
                    </DialogHeader>
                    <form className="spe-story-day-form" onSubmit={(e) => {
                        e.preventDefault();
                        if (storyDayEdit && useScreenplayStore.getState().setStoryDay(storyDayEdit.lineId, storyDayEdit.value)) setStoryDayEdit(null);
                    }}>
                        <input autoFocus className="spe-story-day-input" value={storyDayEdit?.value ?? ''} maxLength={40}
                            placeholder="Day 1 · Day -15 · Flashback 1987"
                            onChange={(e) => setStoryDayEdit((d) => (d ? { ...d, value: e.target.value } : d))} />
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
        </div>
    );
}
