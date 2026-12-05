'use client';
import { renameOpenProject } from '@/lib/project-actions';

/* ═══════════════════════════════════════════════════════════════
   APP HEADER — State-Aware Global Control Surface
   ═══════════════════════════════════════════════════════════════
   Shared across all pages. Reflects:
   - Current mode (wizard / lab / minimal)
   - Project state (saving, error, synced)
   - Global actions (settings, projects, zoom, theme, error log)
   - Identity + tier (entry point to Control Center)
   ═══════════════════════════════════════════════════════════════ */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { APP_VERSION } from '@/lib/version';
import { UpdateBrand } from '@/components/personal-account/UpdateNotice';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n';
import { getRepository } from '@/lib/repository';
import type { PipelinePhase } from '@/components/pipeline/PhaseBar';
import { useHeaderSlot } from '@/lib/header-slot';
import { resetAllProjectScoped } from '@/lib/project-lifecycle';
import { listProjectsForMenu, openProjectFromMenu, startNewProject } from '@/lib/project-open';
import { useToastStore } from '@/stores/toast-store';
import { useHasImageEngine } from '@/lib/image-engine';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { activePersonaDirectingStyle } from '@/lib/assistant-director/ad-persona-presets';
import { AssistantDirectorBar } from '@/components/assistant-director/AssistantDirectorBar';
import { JobsIndicator } from '@/components/JobsIndicator';
import { SaveProblemIndicator } from '@/components/SaveProblemIndicator';
import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon';
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';
import './app-header-no-engine.css';
import { GpuAccelerationNotice } from '@/components/GpuAccelerationNotice';



import ZoomControl from '@/components/ZoomControl';
import { ErrorLogTrigger } from '@/components/ErrorLogPanel';
import CloudGpuClock from '@/components/CloudGpuClock';
import TrainingClock from '@/components/TrainingClock';
import { useAuth } from '@/lib/auth';
import { VisualDnaIndicator } from '@/components/VisualDnaIndicator';
import { useProjectStore } from '@/stores/project-store';
import ProjectGallery from '@/components/ProjectGallery';
import { useFountainIO } from '@/hooks/use-fountain-io';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { usePathname } from 'next/navigation';
import FilmTopMenu from '@/components/vpb/FilmTopMenu';
import { useMuybridgeArrival } from '@/stores/muybridge-view-store';
import { beginPageSwitch, goToPage, runWithLoader } from '@/components/ui/page-loader';
import BitcoinFlash from '@/components/authorship/BitcoinFlash';
import ReportBugDialog, { startScreenCapture } from '@/components/ReportBugDialog';
import { LoadingLine } from '@/components/ui/loading-line';

/* ─── Global File Menu — project name IS the trigger ─── */

function GlobalFileMenu() {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [isRenaming, setIsRenaming] = useState(false);
    const [showLoadSub, setShowLoadSub] = useState(false);
    const [showGallery, setShowGallery] = useState(false);
    // Report a bug (REPORTS-B2): the screen picture starts ON the click, before the dialog renders.
    const [bugCapture, setBugCapture] = useState<Promise<string> | null>(null);
    const [bugOpen, setBugOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const renameRef = useRef<HTMLInputElement>(null);

    const project = useProjectStore(s => s.project);
    const saveNow = useProjectStore(s => s.saveNow);
    useProjectStore(s => s.isDirty); // kept subscribed: re-renders on change (value itself unused)
    const updateShotRow = useProjectStore(s => s.updateShotRow);
    const stampShotGeneration = useProjectStore(s => s.stampShotGeneration);
    const { exportPdf, exportFdx, exportFountain } = useFountainIO();
    const [saveFlash, setSaveFlash] = useState(false);

    // ── Project loading state ──
    const [diskProjects, setDiskProjects] = useState<{ name: string; folderName: string; modifiedAt: string; source?: 'disk' | 'idb'; shotCount?: number; imageCount?: number }[]>([]);
    const [projectSearch, setProjectSearch] = useState('');
    const [projectSearchOpen, setProjectSearchOpen] = useState(false);
    const loadSubCloseTimer = useRef<number | null>(null);
    const [loadingProjects, setLoadingProjects] = useState(false);
    // ── Restore points submenu state ──
    const [hoveredProject, setHoveredProject] = useState<{ id: string; name: string; top: number } | null>(null);
    const [restorePoints, setRestorePoints] = useState<{ id: string; createdAt: number }[]>([]);
    const [loadingRestorePoints, setLoadingRestorePoints] = useState(false);
    const restorePointHoverTimer = useRef<number | null>(null);
    const restorePointSubCloseTimer = useRef<number | null>(null);
    const [showRestorePointSub, setShowRestorePointSub] = useState(false);


    // Derive display name — wizard anchor > project store > fallback
    const projectStoreName = useProjectStore(s => s.project?.name);
    const displayName = projectStoreName || 'Untitled';
    const [renameValue, setRenameValue] = useState(displayName);

    // Keep rename value in sync
    useEffect(() => { setRenameValue(displayName); }, [displayName]);

    // Auto-focus + select-all rename input
    useEffect(() => {
        if (isRenaming && renameRef.current) {
            renameRef.current.focus();
            renameRef.current.select();
        }
    }, [isRenaming]);

    // Close on outside click
    useEffect(() => {
        if (!open && !isRenaming) return;
        const handler = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) {
                setOpen(false);
                setShowLoadSub(false);
                if (isRenaming) commitRename();
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [open, isRenaming]); // eslint-disable-line react-hooks/exhaustive-deps

    // Close sub-menu when main menu closes
    useEffect(() => {
        if (!open) setShowLoadSub(false);
    }, [open]);

    // Cmd+S global save
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 's' && project) {
                e.preventDefault();
                saveNow();
                setSaveFlash(true);
                setTimeout(() => setSaveFlash(false), 1500);
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [saveNow, project]);

    const commitRename = () => {
        const trimmed = renameValue.trim();
        if (trimmed && trimmed !== displayName) {
            const r = renameOpenProject(trimmed);
            if (r.ok) useToastStore.getState().showToast(`Renamed to \"${r.name}\"`, 'success');
            else useToastStore.getState().showToast(r.error, 'error');
        }
        setIsRenaming(false);
    };

    const handleNew = async () => {
        setOpen(false);
        await startNewProject('Untitled');
        // Navigate to Develop (chat) — the modern entry point.
        // Legacy wizard (step 0) is deprecated.
        window.location.href = '/?mode=chat';
    };

    // ── Fetch projects for the sub-menu ── (ONE list for this menu and the AD's listProjects: lib/project-open)
    const fetchProjects = useCallback(async () => {
        setLoadingProjects(true);
        try {
            const { projects } = await listProjectsForMenu();
            setDiskProjects(projects);
        } catch {
            useToastStore.getState().showToast('Failed to load projects', 'error');
        }
        setLoadingProjects(false);
    }, []);

    const handleOpenLoadSub = useCallback(() => {
        setShowLoadSub(true);
        fetchProjects();
    }, [fetchProjects]);
    // ── Fetch restore points for a project ──
    const fetchRestorePoints = useCallback(async (projectId: string) => {
        setLoadingRestorePoints(true);
        try {
            const repo = getRepository();
            const points = await repo.listRestorePoints(projectId);
            setRestorePoints(points.map(p => ({ id: p.id, createdAt: p.createdAt })));
        } catch (e) {
            console.error('[AppHeader] Failed to fetch restore points:', e);
            useToastStore.getState().showToast('Failed to load restore points', 'error');
            setRestorePoints([]);
        }
        setLoadingRestorePoints(false);
    }, []);



    // ── Load a project ── (the SAME function the AD's openProject calls: lib/project-open; it throws, never makes an empty project)
    const loadProject = useCallback(async (p: { name: string; folderName: string; modifiedAt: string; source?: 'disk' | 'idb' }) => {
        try {
            const { name } = await openProjectFromMenu(p);
            useToastStore.getState().showToast(`Loaded \"${name}\"`, 'success');
        } catch (err) {
            console.error('Load project error:', err);
            useToastStore.getState().showToast('Failed to load project', 'error');
        }
        setOpen(false); setShowLoadSub(false);
    }, []);

    // ── Load a restore point ──
    const loadRestorePoint = useCallback(async (projectId: string, pointId: string, projectName: string, createdAt: number) => {
        try {
            // Slow internet (owner 2026-11-29): the horse while the restore point loads; a failure still toasts below.
            const success = await runWithLoader(`Restoring ${projectName}…`, async () => {
                const { useProjectStore } = await import('@/stores/project-store');
                await resetAllProjectScoped(projectName);
                return useProjectStore.getState().loadRestorePoint(projectId, pointId);
            });
            if (!success) {
                throw new Error('Restore point not found or failed to load');
            }
            const dateStr = new Date(createdAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
            useToastStore.getState().showToast(`Restored ${projectName} from ${dateStr}`, 'success');
        } catch (err) {
            console.error('Load restore point error:', err);
            useToastStore.getState().showToast('Failed to load restore point', 'error');
        }
        setOpen(false); setShowLoadSub(false); setShowRestorePointSub(false);
    }, []);



    // ── Delete a project ──
    const deleteProject = useCallback(async (p: { name: string; folderName: string; source?: 'disk' | 'idb' }) => {
        const { confirmModal } = await import('@/components/ConfirmModal');
        const confirmed = await confirmModal({
            title: `Delete "${p.name}"?`,
            message:
                `This removes everything: the project, its screenplay and shots, ` +
                `and all of its media files in cloud storage.\n\n` +
                `This cannot be undone.`,
            confirmLabel: 'Delete project',
            danger: true,
        });
        if (!confirmed) return;
        try {
            const folderName = p.folderName || p.name;

            // 0. If deleting the currently active project, reset ALL project-scoped stores
            //    to prevent auto-save from re-writing and stale data from leaking (P31)
            try {
                const { useProjectStore } = await import('@/stores/project-store');
                const ps = useProjectStore.getState();
                if (ps.project && (ps.project.id === folderName || ps.project.name === p.name)) {
                    await resetAllProjectScoped('Untitled');
                }
            } catch { /* non-fatal */ }

            // 1. Delete from the repository — including NAME-TWINS.
            //    The Load menu de-dupes by name, so a same-named project
            //    under a different id would instantly "resurrect" the row
            //    (owner-reported: "I'm deleting projects and they still
            //    appear"). Kill every copy the user just condemned.
            let cloudFailed = false;
            try {
                const repo = getRepository();
                const all = await repo.listProjects().catch(() => []);
                const targets = new Set<string>([folderName]);
                for (const twin of all) {
                    if (twin.name === p.name) targets.add(twin.id);
                }
                for (const id of targets) {
                    try { await repo.deleteProject(id); } catch { cloudFailed = true; }
                }
            } catch { cloudFailed = true; }
            // 2. Delete from disk API
            try { await fetch(`/api/project/list?name=${encodeURIComponent(folderName)}`, { method: 'DELETE' }); } catch { /* non-fatal */ }
            // 3. Delete from legacy localStorage projectStore
            try {
                const { deleteProject: deleteLegacy } = await import('@/lib/projectStore');
                deleteLegacy(folderName);
                // Also try by name match (legacy projects use generated IDs, not UUIDs)
                const { getProjects } = await import('@/lib/projectStore');
                const legacy = getProjects().find(lp => lp.name === p.name);
                if (legacy) deleteLegacy(legacy.id);
            } catch { /* non-fatal */ }
            // 4. Clear active project ID if we just deleted the current one
            try {
                const activeId = localStorage.getItem('storytown-active-project-id');
                if (activeId === folderName) {
                    localStorage.removeItem('storytown-active-project-id');
                }
            } catch { /* non-fatal */ }
            // 5. Update local UI state, then REFRESH from truth so the
            //    list can never show a ghost
            setDiskProjects(prev => prev.filter(dp => dp.name !== p.name && dp.folderName !== folderName));
            if (cloudFailed) {
                useToastStore.getState().showToast(`"${p.name}" may not be fully deleted from the cloud — check again`, 'error');
            } else {
                useToastStore.getState().showToast(`Deleted \"${p.name}\"`, 'success');
            }
            void fetchProjects();
        } catch {
            useToastStore.getState().showToast('Failed to delete project', 'error');
        }
    }, [fetchProjects]);

    const handleSave = async () => {
        if (!project) { useToastStore.getState().showToast('No project to save', 'error'); setOpen(false); return; }
        saveNow();
        setSaveFlash(true);
        setTimeout(() => setSaveFlash(false), 1500);
        setOpen(false);
    };

    const handleRename = () => {
        setOpen(false);
        setRenameValue(displayName);
        setIsRenaming(true);
    };

    const handleExportStorytownFile = async () => {
        try {
            // ONE action, TWO doors (AD-E1): the AD's exportProject calls the same exportProjectFile.
            const { exportProjectFile } = await import('@/lib/storytown-project');
            const r = await exportProjectFile();
            if (r.via !== 'cancelled') useToastStore.getState().showToast(`Exported ${r.fileName}`, 'success');
        } catch (err) {
            // Loud errors: the real reason, never a bare "Export failed".
            console.error('[AppHeader] .storytown export failed:', err);
            useToastStore.getState().showToast(`Couldn't export the project: ${err instanceof Error ? err.message : String(err)}`, 'error');
        }
        setOpen(false);
    };

    const [importProgress, setImportProgress] = useState<string | null>(null);

    const handleImport = () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.storytown,.json';
        input.onchange = async (e) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (!file) return;
            try {
                setImportProgress('Reading project file…');
                const { loadStorytownProject } = await import('@/lib/storytown-project');

                setImportProgress(`Unpacking "${file.name}" — restoring media…`);
                const loaded = await loadStorytownProject(file);

                // ── Hydrate stores in strict order (mirrors ScreenplayEditor logic) ──

                setImportProgress('Resetting project state…');
                // 0. Reset project-scoped stores to prevent stale data leaking
                await resetAllProjectScoped(
                    loaded.titleCard?.title || loaded.wizardState?.form?.anchor?.projectName || 'Imported Project'
                );

                // 1. Wizard state → project-store (SSoT)
                setImportProgress('Restoring project settings…');
                if (loaded.wizardState) {
                    const ws = loaded.wizardState;
                    const { useProjectStore: ps } = await import('@/stores/project-store');
                    const projState = ps.getState();
                    if (ws.form) {
                        const form = ws.form as any;
                        const metaUpdates: Record<string, unknown> = {};
                        if (form.anchor?.projectName) metaUpdates.name = form.anchor.projectName;
                        if (form.anchor?.storyVision) metaUpdates.storyVision = form.anchor.storyVision;
                        if (form.anchor?.storyWorld) metaUpdates.storyWorld = form.anchor.storyWorld;
                        if (form.anchor?.visualTone) metaUpdates.visualTone = form.anchor.visualTone;
                        if (form.anchor?.emotionalArc) metaUpdates.emotionalArc = form.anchor.emotionalArc;
                        if (form.production?.platform) metaUpdates.platform = form.production.platform;
                        if (form.creative?.sliders) metaUpdates.sliders = form.creative.sliders;
                        if (form.creative?.pacing) metaUpdates.pacing = form.creative.pacing;
                        if (Object.keys(metaUpdates).length > 0) projState.updateProjectMeta(metaUpdates as any);
                    }
                    if (ws.output) {
                        const output = ws.output as any;
                        if (output.concepts?.length) projState.setConcepts(output.concepts, output.validationResults ?? []);
                    }
                    if (ws.selectedConceptId != null) projState.setSelectedConceptId(ws.selectedConceptId as number);
                    if (ws.editorialSettings) usePipelineUIStore.getState().setEditorialSettings(ws.editorialSettings);
                    // TRAP t_0d499d29: the AD picked in Settings wins over the project's saved style (always 'classical').
                    { const st = activePersonaDirectingStyle() || ws.preferredDirectingStyle; if (st) usePipelineUIStore.getState().setPreferredDirectingStyle(st); }
                    if ((ws as any).storySection) usePipelineUIStore.getState().setStorySection((ws as any).storySection);
                    console.log('[storytown] Restored wizard state → project-store — conceptId:', ws.selectedConceptId);
                }

                // 2. Title card + production settings → project-store only
                if (loaded.titleCard) {
                    const { useProjectStore: ps } = await import('@/stores/project-store');
                    ps.getState().updateProjectMeta({
                        name: loaded.titleCard.title || undefined,
                        writtenBy: loaded.titleCard.writtenBy || undefined,
                    });
                }
                if (loaded.prodSettings) {
                    const { useProjectStore: ps } = await import('@/stores/project-store');
                    const metaUpdates: Record<string, unknown> = {};
                    if (loaded.prodSettings.format) metaUpdates.platform = loaded.prodSettings.format;
                    if (loaded.prodSettings.genre) metaUpdates.emotionalArc = loaded.prodSettings.genre;
                    if (loaded.prodSettings.pacing) metaUpdates.pacing = loaded.prodSettings.pacing;
                    if (Object.keys(metaUpdates).length > 0) ps.getState().updateProjectMeta(metaUpdates as any);
                    usePipelineUIStore.getState().setEditorialSettings({
                        targetDuration: Number(loaded.prodSettings.targetLength) || usePipelineUIStore.getState().editorialSettings.targetDuration,
                        pacing: (loaded.prodSettings.pacing || usePipelineUIStore.getState().editorialSettings.pacing) as any,
                    });
                    usePipelineUIStore.getState().setPreferredDirectingStyle(activePersonaDirectingStyle() || loaded.prodSettings.directingStyle || usePipelineUIStore.getState().preferredDirectingStyle);
                }

                // 3. Bibles (already restored with object URLs by the loader)
                setImportProgress('Restoring bibles…');
                if (loaded.bibles) {
                    const { useBibleStore } = await import('@/stores/bible-store');
                    useBibleStore.getState().setProductionBibles(loaded.bibles);
                }
                if (loaded.visualStyle) {
                    const { useBibleStore } = await import('@/stores/bible-store');
                    useBibleStore.getState().setVisualStyle(loaded.visualStyle as any);
                }

                // 4. PROJECT STORE — the critical hydration step!
                //    This restores scenes, shotRows, bibleEntities, name, phase, etc.
                setImportProgress('Restoring scenes and shots…');
                {
                    const { useProjectStore } = await import('@/stores/project-store');
                    const ps = useProjectStore.getState();

                    if (loaded.projectData) {
                        // Full round-trip: set the complete Project directly
                        const proj = loaded.projectData;
                        // Ensure updatedAt reflects import time
                        proj.updatedAt = Date.now();
                        // Push into store (bypasses IDB load — data comes from ZIP)
                        useProjectStore.setState({
                            project: proj,
                            isDirty: true,
                            isHydrated: true,
                        });
                        // Register active project ID so auto-save picks it up
                        try { localStorage.setItem('storytown-active-project-id', proj.id); } catch { /* quota */ }
                        // Persist immediately so the project survives a reload
                        ps.saveNow();
                        console.log(`[storytown] Hydrated project-store: ${proj.name} (${proj.scenes.length} scenes, ${proj.shotRows.length} shots)`);
                    } else {
                        // Backwards compat: older .storytown files don't have projectData.
                        // Create a minimal project shell so the UI at least shows the name.
                        const projectName = loaded.titleCard?.title
                            || loaded.wizardState?.form?.anchor?.projectName
                            || 'Imported Project';
                        ps.newProject(projectName);
                        console.log(`[storytown] Created new project shell for legacy import: "${projectName}"`);
                    }
                }

                // 5. Screenplay lines
                if (loaded.screenplay?.lines?.length) {
                    setImportProgress('Restoring screenplay…');
                    const { useScreenplayStore } = await import('@/stores/screenplay-store');
                    useScreenplayStore.getState().updateLines(loaded.screenplay.lines as any);
                }

                // Derive display name for toast
                const projectName = loaded.wizardState?.form?.anchor?.projectName
                    || loaded.titleCard?.title
                    || 'Imported Project';

                console.log(`[storytown] Import complete — "${projectName}"`);
                setImportProgress(null);
                useToastStore.getState().showToast(`Imported "${projectName}"`, 'success');
                (await import('@/hooks/use-authorship-capture')).joinAuthorshipRecord(loaded);
            } catch (err) {
                console.error('[storytown] Import failed:', err);
                setImportProgress(null);
                useToastStore.getState().showToast('Import failed', 'error');
            }
        };
        input.click();
        setOpen(false);
    };

    const handleImportScreenplay = () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.fdx,.fountain,.txt,.pdf';
        input.onchange = async (e) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (!file) return;
            // One engine, every door — shared with the Table Read queue
            const { importScreenplayFile } = await import('@/lib/screenplay-import');
            const result = await importScreenplayFile(file);
            if (result.ok) {
                useToastStore.getState().showToast(`Imported: ${file.name}`, 'success');
                goToPage(router, '/develop?tab=write');
            } else {
                console.error('Screenplay import error:', result.error);
                useToastStore.getState().showToast(result.error || 'Screenplay import failed', 'error');
            }
        };
        input.click();
        setOpen(false);
    };

    // ── Bin Re-cook — fires generation for a shot by index ──
    const handleRecook = useCallback(async (shotIndex: number) => {
        if (!project) return;
        const shot = project.shotRows[shotIndex];
        if (!shot) return;

        try {
            const promptText = shot.prompt || shot.action || shot.subjectDescription || '';
            const res = await fetch('/api/generate-storyboard', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    prompt: promptText,
                    shotId: shot.id,
                    projectId: project.id,
                }),
            });

            if (!res.ok) return;
            const data = await res.json();

            if (data.imageUrl) {
                const { putMediaToBin } = await import('@/lib/bin-media');
                const imageRes = await fetch(data.imageUrl);
                const blob = await imageRes.blob();
                const { MediaKey } = await import('@/lib/schema');
                // A4: unique per-take key — never overwrite a prior take's blob.
                const takeId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
                const mediaKey = MediaKey.shotImageVersion(project.id, shot.id, takeId);
                await putMediaToBin(blob, {
                    mediaKey,
                    type: 'shot',
                    label: `${shot.beatLabel || shot.action?.slice(0, 30) || 'Shot'} — Take ${String.fromCharCode(65 + (shot.media?.imageVersions?.length ?? 0))}`,
                    shotRowId: shot.id,
                });

                // Phase 3C: write to canonical media.imageVersions
                const existingVersions = shot.media?.imageVersions ?? [];
                const existingMeta = shot.media?.imageVersionMeta ?? [];

                updateShotRow(shot.id, {
                    media: {
                        ...shot.media,
                        imageRef: mediaKey,
                        imageVersions: [...existingVersions, mediaKey],
                        imageVersionMeta: [...existingMeta, {
                            ref: mediaKey,
                            generatedAt: Date.now(),
                            provider: data.provider || 'unknown',
                            label: `Take ${String.fromCharCode(65 + existingVersions.length)}`,
                        }],
                    },
                    activeImageVersion: existingVersions.length, // point to new take
                    status: 'done' as const,
                });

                stampShotGeneration(shot.id);
            }
        } catch (e) {
            console.warn('[Bin] Re-cook failed:', e);
        }
    }, [project, updateShotRow, stampShotGeneration]);

    return (
        <>
        <div ref={ref} style={{ position: 'relative', display: 'flex', alignItems: 'center', height: '100%' }}>
            {/* ── Trigger: project name ── */}
            {isRenaming ? (
                <input
                    ref={renameRef}
                    className="app-header-rename-input"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename();
                        if (e.key === 'Escape') { setRenameValue(displayName); setIsRenaming(false); }
                    }}
                    spellCheck={false}
                />
            ) : (
                <button
                    className={`app-header-nav-tab app-header-file-trigger ${open ? 'active' : ''}`}
                    onClick={() => setOpen(!open)}
                    title="Project menu"
                >
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.45, marginRight: 2 }}>
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                    </svg>
                    {displayName}
                    <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ opacity: 0.35, marginLeft: 2 }}>
                        <polyline points="6 9 12 15 18 9" />
                    </svg>
                </button>
            )}
            {/* ₿ moment: only shows when a seal heads to / lands in Bitcoin, then fades (Authorship). */}
            <BitcoinFlash />

            {open && (
                <div className="app-header-file-menu">
                    {/* Rename */}
                    <button className="app-header-file-item" onClick={handleRename}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
                        </svg>
                        <span>Rename</span>
                    </button>

                    <div className="app-header-file-divider" />

                    {/* New */}
                    <button className="app-header-file-item" onClick={handleNew}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                            <line x1="12" y1="18" x2="12" y2="12" />
                            <line x1="9" y1="15" x2="15" y2="15" />
                        </svg>
                        <span>New Project</span>
                    </button>

                    {/* Load Project — cascading sub-menu */}
                    <div
                        className="app-header-file-item-wrap"
                        onMouseEnter={() => {
                            if (loadSubCloseTimer.current) { window.clearTimeout(loadSubCloseTimer.current); loadSubCloseTimer.current = null; }
                            handleOpenLoadSub();
                        }}
                        onMouseLeave={() => {
                            // Grace period: a wobbly diagonal path to the flyout
                            // must not slam the door (owner-reported)
                            loadSubCloseTimer.current = window.setTimeout(() => {
                                setShowLoadSub(false);
                                setProjectSearchOpen(false);
                                setProjectSearch('');
                            }, 300);
                        }}
                    >
                        <button className={`app-header-file-item app-header-file-item--sub ${showLoadSub ? 'app-header-file-item--sub-open' : ''}`} onClick={handleOpenLoadSub}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                            </svg>
                            <span>Load Project</span>
                            <svg className="app-header-file-chevron" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                <polyline points="9 6 15 12 9 18" />
                            </svg>
                        </button>

                        {/* ── Flyout sub-panel ── */}
                        {showLoadSub && (
                            <div className="app-header-file-submenu">
                                <div className="app-header-file-submenu-header">
                                    <span>Projects</span>
                                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                        {diskProjects.length > 3 && !projectSearchOpen && (
                                            <button
                                                className="app-header-file-submenu-search-toggle"
                                                onClick={(e) => { e.stopPropagation(); setProjectSearchOpen(true); }}
                                                aria-label="Search projects"
                                                title="Search projects"
                                            >
                                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><line x1="16.5" y1="16.5" x2="21" y2="21" /></svg>
                                            </button>
                                        )}
                                        <span className="app-header-file-submenu-count">{diskProjects.length}</span>
                                    </span>
                                </div>
                                {projectSearchOpen && (
                                    <div className="app-header-file-submenu-search">
                                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><line x1="16.5" y1="16.5" x2="21" y2="21" /></svg>
                                        <input
                                            type="text"
                                            placeholder="Search..."
                                            value={projectSearch}
                                            onChange={(e) => setProjectSearch(e.target.value)}
                                            autoFocus
                                            onClick={(e) => e.stopPropagation()}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Escape') {
                                                    setProjectSearchOpen(false);
                                                    setProjectSearch('');
                                                }
                                            }}
                                        />
                                    </div>
                                )}
                                <div className="app-header-file-submenu-list">
                                    {loadingProjects ? (
                                        <div className="app-header-file-submenu-empty"><LoadingLine /></div>
                                    ) : diskProjects.length === 0 ? (
                                        <div className="app-header-file-submenu-empty">No saved projects</div>
                                    ) : (
                                        diskProjects
                                            .filter(p => !projectSearch || p.name.toLowerCase().includes(projectSearch.toLowerCase()))
                                            .map(p => (
                                                <div
                                                    key={p.name}
                                                    className="app-header-file-submenu-item"
                                                    onMouseEnter={(e) => {
                                                        // Flyout is position:absolute INSIDE the Load Project panel, so its top must be
                                                        // measured from the panel, not the screen (and in CSS px, so page zoom can't skew it).
                                                        const row = e.currentTarget;
                                                        const panel = row.closest('.app-header-file-submenu') as HTMLElement | null;
                                                        const top = panel ? row.getBoundingClientRect().top - panel.getBoundingClientRect().top : row.offsetTop;
                                                        const zoom = parseFloat(getComputedStyle(row).getPropertyValue('--app-zoom')) || 1;
                                                        if (restorePointHoverTimer.current) { window.clearTimeout(restorePointHoverTimer.current); }
                                                        restorePointHoverTimer.current = window.setTimeout(() => {
                                                            setHoveredProject({ id: p.folderName, name: p.name, top: top / zoom });
                                                            fetchRestorePoints(p.folderName);
                                                            setShowRestorePointSub(true);
                                                        }, 500);
                                                    }}
                                                    onMouseLeave={() => {
                                                        if (restorePointHoverTimer.current) { window.clearTimeout(restorePointHoverTimer.current); restorePointHoverTimer.current = null; }
                                                        restorePointSubCloseTimer.current = window.setTimeout(() => {
                                                            setShowRestorePointSub(false);
                                                            setHoveredProject(null);
                                                        }, 300);
                                                    }}
                                                >
                                                    <button className="app-header-file-submenu-item-btn" onClick={() => loadProject(p)}>
                                                        <span className="app-header-file-submenu-name">{p.name}</span>
                                                        <span className="app-header-file-submenu-meta">{formatTimeAgo(p.modifiedAt)}</span>
                                                    </button>
                                                    <button className="app-header-file-submenu-delete" onClick={(e) => { e.stopPropagation(); deleteProject(p); }} title="Delete">
                                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                                                    </button>
                                                </div>
                                            ))
                                    )}
                                </div>
                                {/* ── Restore points flyout (cascading submenu) ── */}
                                {showRestorePointSub && hoveredProject && (
                                    <div
                                        className="app-header-restore-points-submenu"
                                        style={{ top: hoveredProject.top }}
                                    >
                                        <div className="app-header-file-submenu-header">
                                            <span>Restore Points</span>
                                        </div>
                                        <div className="app-header-restore-point-notice">
                                            Restores script & storyboard; Muybridge edits not included.
                                        </div>
                                        <div className="app-header-file-submenu-list">
                                            {loadingRestorePoints ? (
                                                <div className="app-header-file-submenu-empty"><LoadingLine /></div>
                                            ) : restorePoints.length === 0 ? (
                                                <div className="app-header-file-submenu-empty">No restore points</div>
                                            ) : (
                                                restorePoints.map(point => (
                                                    <button
                                                        key={point.id}
                                                        className="app-header-restore-point-item"
                                                        onClick={() => loadRestorePoint(hoveredProject.id, point.id, hoveredProject.name, point.createdAt)}
                                                    >
                                                        {formatTimeAgo(new Date(point.createdAt).toISOString())}
                                                    </button>
                                                ))
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Save */}
                    <button className="app-header-file-item" onClick={handleSave} disabled={!project}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                            <polyline points="17 21 17 13 7 13 7 21" />
                            <polyline points="7 3 7 8 15 8" />
                        </svg>
                        <span>{saveFlash ? 'Saved!' : 'Save Project'}</span>
                        <span className="app-header-file-kbd">{String.fromCharCode(8984)}S</span>
                    </button>


                    <div className="app-header-file-divider" />

                    {/* Export .storytown */}
                    <button className="app-header-file-item" onClick={handleExportStorytownFile} disabled={!project}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="17 8 12 3 7 8" />
                            <line x1="12" y1="3" x2="12" y2="15" />
                        </svg>
                        <span>Export .storytown</span>
                    </button>

                    {/* Import .storytown */}
                    <button className="app-header-file-item" onClick={handleImport}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="7 10 12 15 17 10" />
                            <line x1="12" y1="15" x2="12" y2="3" />
                        </svg>
                        <span>Import .storytown</span>
                    </button>

                    <div className="app-header-file-divider" />

                    {/* Import Screenplay (PDF / Final Draft / Fountain) */}
                    <button className="app-header-file-item" onClick={handleImportScreenplay}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                            <line x1="16" y1="13" x2="8" y2="13" />
                            <line x1="16" y1="17" x2="8" y2="17" />
                        </svg>
                        <span>Import Screenplay</span>
                    </button>

                    {/* Export Screenplay as PDF */}
                    <button className="app-header-file-item" onClick={() => { exportPdf(); setOpen(false); }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                            <line x1="9" y1="15" x2="15" y2="15" />
                        </svg>
                        <span>Export PDF</span>
                    </button>

                    {/* Export Screenplay as Final Draft .fdx */}
                    <button className="app-header-file-item" onClick={() => { exportFdx(); setOpen(false); }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                            <path d="M10 12h4M10 16h2" />
                        </svg>
                        <span>Export Final Draft (.fdx)</span>
                    </button>

                    {/* Export Screenplay as Fountain .fountain */}
                    <button className="app-header-file-item" onClick={() => { exportFountain(); setOpen(false); }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                            <line x1="12" y1="11" x2="12" y2="17" />
                        </svg>
                        <span>Export Fountain (.fountain)</span>
                    </button>

                    <div className="app-header-file-divider" />

                    {/* Report a bug — the screen picture starts on THIS click, before the dialog renders. */}
                    <button
                        className="app-header-file-item"
                        data-testid="menu-report-bug"
                        onClick={() => { setBugCapture(startScreenCapture()); setOpen(false); setBugOpen(true); }}
                    >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M9 7.1V6a3 3 0 0 1 6 0v1.1" />
                            <path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6z" />
                            <path d="M12 20v-9M6 13H2M22 13h-4M6 17l-3 2M18 17l3 2" />
                        </svg>
                        <span>Report a bug…</span>
                    </button>
                </div>
            )}
        </div>
        {/* Bin modal — portal to body */}
        <ProjectGallery isOpen={showGallery} onClose={() => setShowGallery(false)} onRecook={handleRecook} />
        <ReportBugDialog open={bugOpen} capture={bugCapture} onClose={() => { setBugOpen(false); setBugCapture(null); }} />
        {/* Import progress overlay */}
        {importProgress && (
            <div style={{
                position: 'fixed', inset: 0, zIndex: 99999,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(8px)',
            }}>
                <div style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16,
                    background: 'rgba(22,24,30,0.95)', padding: '32px 48px',
                    borderRadius: 12, border: '1px solid rgba(255,255,255,0.08)',
                    boxShadow: '0 8px 40px rgba(0,0,0,0.5)',
                }}>
                    {/* Spinner */}
                    <div style={{
                        width: 36, height: 36, border: '3px solid rgba(255,255,255,0.1)',
                        borderTop: '3px solid rgba(100,160,255,0.8)', borderRadius: '50%',
                        animation: 'spin 0.8s linear infinite',
                    }} />
                    <div style={{ color: 'rgba(255,255,255,0.85)', fontSize: 14, fontWeight: 600 }}>
                        Importing Project
                    </div>
                    <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 11, maxWidth: 280, textAlign: 'center' }}>
                        {importProgress}
                    </div>
                </div>
            </div>
        )}
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </>
    );
}

/** Format a date string as relative time (e.g., "2h ago", "Yesterday", "Mar 15") */
function formatTimeAgo(dateStr: string): string {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDays = Math.floor(diffHr / 24);
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return `${diffDays}d ago`;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// ── Global nav sections ──
export type AppSection = 'write' | 'visualize' | 'muybridge';

interface StageRoom {
    id: string;
    label: string;
    href: string;
}

interface StageNav {
    id: AppSection;
    label: string;
    rooms: StageRoom[];
    /** Direct link if no dropdown (Muybridge) */
    directHref?: string;
}

const STAGE_NAV: StageNav[] = [
    {
        // AD-U1: Develop menu collapsed — Write goes DIRECTLY to Writer's Room.
        // No sub-tabs, no dropdown chevron (empty rooms + directHref, same as Muybridge).
        // Old ?tab=chat|concepts|story|console URLs still resolve via /develop/page.tsx.
        id: 'write', label: 'Write',
        rooms: [],
        directHref: '/develop?tab=write',
    },
    {
        id: 'visualize', label: 'Visualize',
        rooms: [
            { id: 'bible', label: 'Story Bible', href: '/bible' },
            { id: 'coverage', label: 'Coverage', href: '/coverage' },
            { id: 'storyboard', label: 'Storyboard', href: '/storyboard' },
            // Training Studio moved to Settings → Training (owner 2026-11-19: training is not a stage of the film). /training stays the page.
        ],
    },
    {
        id: 'muybridge', label: 'Muybridge',
        rooms: [],
        directHref: '/muybridge',
    },
    // Studio (/studio) deleted 2026-11-08 (owner OK); in git history.
];

/** C13: a menu tab with rooms reads the room you are in (/coverage → "Coverage",
 *  /bible → "Story Bible", /storyboard → "Storyboard"); elsewhere its own name ("Visualize"). */
export function stageTabLabel(stageId: string, pathname: string | null | undefined): string {
    const stage = STAGE_NAV.find((s) => s.id === stageId);
    if (!stage) return '';
    const path = pathname ?? '';
    const room = stage.rooms.find((r) => {
        const base = r.href.split('?')[0];
        return path === base || path.startsWith(`${base}/`);
    });
    return room?.label ?? stage.label;
}

/** AD-W1: the header tab's own way to a page-tab (Write → Writer's room, Muybridge). ONE function, two
 *  doors: the tab click below AND the AD welcome's Start writing / Start generating call it. False = no page. */
export function goToStage(router: { push: (href: string) => void }, stageId: AppSection): boolean {
    const href = STAGE_NAV.find((s) => s.id === stageId)?.directHref;
    if (!href) return false;
    goToPage(router, href);
    return true;
}


interface AppHeaderProps {
    mode: 'wizard' | 'lab' | 'minimal' | 'chat';
    /** Which global section is active (Develop / Write / Visualize / Finish) */
    activeSection?: AppSection;
    /** Called when user clicks a global nav tab */
    onSectionChange?: (section: AppSection) => void;
    // Wizard-specific (legacy — kept for backward compat)
    currentPhase?: PipelinePhase;
    completedPhases?: PipelinePhase[];
    unlockedPhases?: PipelinePhase[];
    onPhaseClick?: (phase: PipelinePhase) => void;
    // Sub-tabs injected by current phase (legacy children slot)
    children?: React.ReactNode;
    // Zoom (wizard + lab)
    zoomLevel?: number;
    onZoomChange?: (level: number) => void;
    showZoom?: boolean;
    // Lab-specific
    statusMsg?: string;
}

// ── Tier label map ──


export default function AppHeader({
    mode,
    activeSection,
    onSectionChange,
    children,
    zoomLevel,
    onZoomChange,
    showZoom,
    statusMsg,
}: AppHeaderProps) {
    const { content: centerContent, right: rightSlot } = useHeaderSlot();
    // 5c: wizard-store hook removed from main AppHeader — setShowSettings via pipeline-ui-store only
    useI18n();
    useAuth();
    const project = useProjectStore(s => s.project);
    const showBin = usePipelineUIStore(s => s.showBin);
    const pathname = usePathname();
    // Make box phase 1: arriving on Muybridge from the script / storyboard opens the canvas, else Preview + timeline.
    useMuybridgeArrival();
    const hasEngine = useHasImageEngine(); // Job 36: top-bar "No image engine" dash light


    // Theme
    const [, setTheme] = useState<'light' | 'dark'>('dark');
    useEffect(() => {
        const saved = localStorage.getItem('storytellingTown_theme');
        if (saved === 'dark' || saved === 'light') {
            setTheme(saved);
            document.documentElement.setAttribute('data-theme', saved);
        } else {
            // No saved preference → sync to the pre-paint default (dark)
            const current = document.documentElement.getAttribute('data-theme');
            setTheme(current === 'light' ? 'light' : 'dark');
        }
        // Watch for external theme changes (e.g. from Writer's Room toolbar)
        const obs = new MutationObserver(() => {
            const current = document.documentElement.getAttribute('data-theme') as 'light' | 'dark' | null;
            if (current) setTheme(current);
        });
        obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        return () => obs.disconnect();
    }, []);

    // Projects logic moved to GlobalFileMenu — no state needed here

    // Stage dropdown state
    const [openStage, setOpenStage] = useState<AppSection | null>(null);
    const stageNavRef = useRef<HTMLDivElement>(null);
    const stageRouter = useRouter();

    // Close dropdown on click outside
    useEffect(() => {
        if (!openStage) return;
        const handler = (e: MouseEvent) => {
            if (stageNavRef.current && !stageNavRef.current.contains(e.target as Node)) {
                setOpenStage(null);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [openStage]);

    return (
        <>
            {/* GPU Acceleration Warning Notice — sits above the header bar */}
            <GpuAccelerationNotice />
            
            <div className="app-header-bar">
            {/* ── Left: Logo + Project Menu + Stage Nav ── */}
            <div className="app-header-left">
                {/* Project menu — name IS the trigger (the small logo moved right as the brand + version) */}
                <GlobalFileMenu />
                <div className="app-header-stage-divider" />
                <nav className="app-header-nav" aria-label="Main navigation" ref={stageNavRef}>
                    {STAGE_NAV.map(stage => {
                        const isActive = activeSection === stage.id;
                        const hasDropdown = stage.rooms.length > 0;
                        const isOpen = openStage === stage.id;
                        return (
                            <div key={stage.id} className="app-header-stage-wrap">
                                <button
                                    className={`app-header-nav-tab ${isActive ? 'active' : ''} ${isOpen ? 'app-header-nav-tab--open' : ''}`}
                                    onClick={() => {
                                        if (hasDropdown) {
                                            // Toggle dropdown — v1.19.1: ONLY that. the owner: clicking Visualize must let
                                            // the user choose Story Bible or Storyboard, not jump to the Storyboard.
                                            // The old #63 landing rule (getFirstIncompleteHref) no longer runs on this click.
                                            setOpenStage(isOpen ? null : stage.id);
                                        } else if (stage.directHref) {
                                            goToStage(stageRouter, stage.id);
                                            onSectionChange?.(stage.id);
                                        }
                                    }}
                                    aria-current={isActive ? 'page' : undefined}
                                    aria-expanded={isOpen}
                                >
                                    {stageTabLabel(stage.id, pathname)}
                                    {hasDropdown && (
                                        <svg className="app-header-stage-chevron" width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                            <polyline points="6 9 12 15 18 9" />
                                        </svg>
                                    )}
                                </button>
                                {isOpen && hasDropdown && (
                                    <div className="app-header-stage-menu">
                                        {stage.rooms.map(room => (
                                            <button
                                                key={room.id}
                                                className="app-header-stage-room"
                                                onClick={() => {
                                                    beginPageSwitch(room.href);
                                                    stageRouter.push(room.href);
                                                    // NOTE: Do NOT call onSectionChange here — the room's href
                                                    // IS the navigation. onSectionChange pushes the stage default
                                                    // route (/storyboard, /develop) which stomps the room href.
                                                    // Active-stage highlight derives from pathname (deriveActiveSection).
                                                    setOpenStage(null);
                                                }}
                                            >
                                                {room.label}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </nav>
            </div>

            {/* ── Center: Context-injected controls (HeaderCenter slot) ── */}
            <div className="app-header-center">
                {/* Job 36: app-wide "No image engine" dash light — plain text + triangle, opens Settings
                    (which opens on Access). Hidden the moment a key / ComfyUI exists. */}
                {!hasEngine && (
                    <button
                        type="button"
                        className="app-header-no-engine"
                        data-testid="no-image-engine-warning"
                        onClick={() => usePipelineUIStore.getState().setShowSettings(true)}
                        aria-label="No image engine — add a key in Settings"
                    >
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                            strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                            <line x1="12" y1="9" x2="12" y2="13" />
                            <line x1="12" y1="17" x2="12.01" y2="17" />
                        </svg>
                        {/* Owner 2026-11-02: just the dash light in the bar; the words appear on hover. */}
                        <span className="app-header-no-engine-tip" role="tooltip">
                            <strong>No image engine</strong>
                            <span>Add a key in Settings to make pictures. Click to open Settings.</span>
                        </span>
                    </button>
                )}
                {centerContent || children || (
                    mode === 'lab' ? (
                        <span className="app-header-status">{statusMsg || 'Ready'}</span>
                    ) : null
                )}
            </div>

            {/* ── Legacy lab status (fallback, now handled in center) ── */}
            {mode === 'lab' && !centerContent && !children && (
                <div style={{
                    flex: 1, display: 'flex', alignItems: 'center', gap: '8px',
                    padding: '0 16px',
                }}>
                    <span style={{
                        fontSize: '11px', color: '#94a3b8',
                        fontFamily: "'JetBrains Mono', monospace",
                        maxWidth: '400px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}>
                        {statusMsg || 'Ready'}
                    </span>
                </div>
            )}

            {/* ── Right: Controls (Writer's Room style) ── */}
            <div className="app-header-right" style={{ display: 'flex', alignItems: 'center', gap: 2, padding: '0 12px', marginLeft: 'auto', flexShrink: 0 }}>
                {/* Zoom — LEFT of the AD so the fixed icon row (AD · Bin · Bell · Settings) never shifts
                    between pages that have zoom and pages that don't (the owner 2026-10-17). */}
                {showZoom && zoomLevel !== undefined && onZoomChange && (
                    <ZoomControl
                        level={zoomLevel}
                        onChange={onZoomChange}
                        className="global-zoom-control"
                    />
                )}

                {/* The whole film (Resolution · Aspect · Look) — Muybridge only; page-specific, so it sits
                    LEFT of the fixed row too. */}
                {/* Cloud GPU clock ▾ — LEFT with the page items, out of the fixed icon row (owner 2026-11-14); shows only
                    while a GPU is rented (lib/cloud-gpu). */}
                {mode !== 'minimal' && <CloudGpuClock />}
                {mode !== 'minimal' && <CloudGpuClock role="training" />}
                {/* Training line ▾ — next to the GPU clock, same quiet look; only while a training runs (owner 2026-11-19). */}
                {mode !== 'minimal' && <TrainingClock />}
                {project && pathname?.startsWith('/muybridge') && <FilmTopMenu />}

                <SaveProblemIndicator />{/* "Not saved" — only while the film's last save to this computer failed */}
                <JobsIndicator />{/* honest job progress: "2 making · 1 waiting", hidden when nothing runs */}
                {/* Assistant Director — one quiet icon; the panel drops down under it */}
                <AssistantDirectorBar />

                {/* Visual DNA style indicator */}
                <VisualDnaIndicator />

                {/* Bin toggle — global, always visible when project is loaded */}
                {project && (
                    <button
                        className={`app-header-icon-btn${showBin ? ' app-header-icon-btn--active' : ''}`}
                        onClick={() => usePipelineUIStore.getState().toggleBin()}
                        title="Toggle Bin (Media Library)"
                        id="bin-toggle-btn"
                    >
                        <IconlyHoverIcon gif={ICONLY_PICKS.bin.gif} png={ICONLY_PICKS.bin.png} size={15} alt="Bin" />
                    </button>
                )}

                {/* Theme toggle relocated to Settings > Appearance (removed from top bar to
                    avoid duplicating the in-panel control). Theme state/sync effects stay. */}

                {/* Error Log Bell */}
                {mode !== 'minimal' && <ErrorLogTrigger />}

                {/* Settings Gear */}
                <button
                    className="app-header-icon-btn"
                    onClick={() => {
                        usePipelineUIStore.getState().setShowSettings(true);
                    }}
                    title="Settings"
                >
                    <IconlyHoverIcon gif={ICONLY_PICKS.settings.gif} png={ICONLY_PICKS.settings.png} size={15} alt="Settings" />
                </button>

                {/* The page's own icon at the end of the row (Write: side-panel toggle) */}
                {rightSlot}

                {/* Brand + version — the same shimmer as storytown.us; always shows which version is running */}
                {/* Personal copy: a newer version puts an amber dot on it (click → how to update) */}
                <UpdateBrand>
                    <span className="app-header-brand" title={`Story Town ${APP_VERSION}`}>
                        <span className="app-header-brand__name">Story Town</span>
                        <span className="app-header-brand__version">{APP_VERSION}</span>
                    </span>
                </UpdateBrand>

                {/* Back button — Lab only */}
                {mode === 'lab' && (
                    <a href="/" style={{
                        padding: '5px 12px', background: '#1e293b', color: '#94a3b8',
                        border: '1px solid #334155', borderRadius: '6px', fontSize: '11px',
                        fontWeight: 600, textDecoration: 'none',
                    }}>Back</a>
                )}
            </div>
        </div>
        </>
    );
}
