'use client';

/**
 * use-auto-save — VPB state coordination helpers.
 *
 * DISK AUTO-SAVE IS DISABLED.
 * Disk is export-only (via .storytown ZIP). Projects persist in
 * IDB (local cache) and Supabase (source of truth).
 *
 * What remains:
 *  - syncVpbStates / getVpbStates — in-memory VPB state coordination
 *  - useAutoSave hook — project-store persistence (no wizard-store dependency)
 *
 * Slice 5: Removed wizard-store form subscription.
 * Project-store scheduleSave() handles all persistence.
 */

import { useEffect, useRef } from 'react';
import { useProjectStore } from '@/stores/project-store';

// ─── Module-level VPB state cache ───
// The VPB generation hook pushes its state here so that
// autoSaveManifest() can include shotStates / videoStates
// without being coupled to React component lifecycle.
let _lastShotStates: unknown[] = [];
let _lastVideoStates: unknown[] = [];

/** Called by use-vpb-generation whenever shotStates or videoStates change */
export function syncVpbStates(shotStates: unknown[], videoStates: unknown[]) {
    _lastShotStates = shotStates;
    _lastVideoStates = videoStates;
}

/** Read the cached VPB states — used by saveProjectToServer for unified saves */
export function getVpbStates() {
    return { shotStates: _lastShotStates, videoStates: _lastVideoStates };
}

/** The storyboard card's OWN picture switch (the card draws `imageHistory[activeVersion]`, hydrated once —
 *  a write to the shot row alone never reaches it). Registered by use-vpb-generation while the storyboard
 *  is mounted (null = not open); the AD's setShotTake calls it after setShotCurrentTake, exactly like the
 *  card's take buttons set activeVersion. Returns false when that row's card has no such take loaded. */
export type VpbTakeShower = (shotRowId: string, takeRef: string) => boolean;
let _takeShower: VpbTakeShower | null = null;
export function registerVpbTakeShower(fn: VpbTakeShower | null) { _takeShower = fn; }
export function getVpbTakeShower(): VpbTakeShower | null { return _takeShower; }

// ─── Disk Auto-Save: DISABLED ───
// Disk is export-only. These functions are kept as no-ops
// so existing callers don't break.

type AssetType = 'image' | 'video' | 'script' | 'audio';

/** @deprecated Disk auto-save disabled. No-op. */
export function autoSaveAsset(
    _projectName: string,
    _assetType: AssetType,
    _filename: string,
    _data: string,
) { /* no-op — disk is export only */ }

/** @deprecated Disk auto-save disabled. No-op. */
export function autoSaveShotImage(_projectName: string, _shotIndex: number, _imageDataUrl: string) { /* no-op */ }

/** @deprecated Disk auto-save disabled. No-op. */
export function autoSaveShotVideo(_projectName: string, _shotIndex: number, _videoDataUrl: string) { /* no-op */ }

/** @deprecated Disk auto-save disabled. No-op. */
export function autoSaveScreenplay(_projectName: string, _screenplayText: string) { /* no-op */ }

/** @deprecated Disk auto-save disabled. No-op. */
export function autoSaveManifest(_debounceMs = 2000) { /* no-op */ }

// ─── React Hook (optional mount for store subscription) ───

/**
 * Mount this hook at the app level to enable automatic saves.
 * 
 * Slice 5: Wizard-store form subscription removed.
 * Project-store scheduleSave() handles all persistence automatically
 * via its mutation methods (updateProjectMeta, addScene, etc.).
 * 
 * This hook now only triggers a project-store saveNow() when the
 * project name changes (for initial project manifest on new projects).
 */
export function useAutoSave() {
    const projectName = useProjectStore((s) => s.project?.name ?? '');
    const lastSavedRef = useRef<string | null>(null);

    // Trigger save when project identity changes (new project created)
    useEffect(() => {
        if (!projectName) return;
        if (lastSavedRef.current === projectName) return;
        lastSavedRef.current = projectName;

        // Project-store persistence handles the actual save
        useProjectStore.getState().saveNow();
    }, [projectName]);
}
