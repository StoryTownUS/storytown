/* ─── Project Store (localStorage) ─── */

import { ConsoleFormState, GeneratedOutput } from './types';

export interface SavedProject {
    id: string;
    name: string;
    timestamp: number;
    form: ConsoleFormState;
    output?: GeneratedOutput;
    isDraft?: boolean;
}

const STORAGE_KEY = 'storytellingTown_projects';

function generateId(): string {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function getProjects(): SavedProject[] {
    if (typeof window === 'undefined') return [];
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const projects = JSON.parse(raw) as SavedProject[];
        return projects.sort((a, b) => b.timestamp - a.timestamp);
    } catch {
        return [];
    }
}

/**
 * Strip base64 image/video data from a GeneratedOutput before persisting to
 * localStorage. Images are saved to disk by the auto-save system — we only
 * need text/metadata in localStorage to stay well under the 5 MB quota.
 */
function stripImagesFromOutput(output: GeneratedOutput): GeneratedOutput {
    return {
        ...output,
        concepts: output.concepts.map((concept) => ({
            ...concept,
            // Remove any embedded image URLs from shot list data
            shotList: concept.shotList?.map((shot) => {
                const { imageUrl, imageDataUrl, ...rest } = shot as unknown as Record<string, unknown>;
                void imageUrl; void imageDataUrl; // suppress unused var warnings
                return rest;
            }) ?? concept.shotList,
        })),
    } as GeneratedOutput;
}

/** Try localStorage.setItem, clearing oldest projects if quota is exceeded */
function safeSetItem(key: string, value: string): void {
    try {
        localStorage.setItem(key, value);
    } catch {
        // Quota exceeded: remove half the stored projects and retry once
        try {
            const existing = JSON.parse(localStorage.getItem(key) || '[]') as unknown[];
            const trimmed = existing.slice(0, Math.max(1, Math.floor(existing.length / 2)));
            localStorage.setItem(key, JSON.stringify(trimmed));
            localStorage.setItem(key, value);
        } catch {
            // Last resort: wipe and store only this project
            try { localStorage.removeItem(key); } catch { /* ignore */ }
        }
    }
}

export function saveProject(form: ConsoleFormState, output: GeneratedOutput): SavedProject {
    const project: SavedProject = {
        id: generateId(),
        name: form.anchor.projectName || 'Untitled Project',
        timestamp: Date.now(),
        form,
        output: stripImagesFromOutput(output),
    };

    const projects = getProjects();
    projects.unshift(project);

    // Keep max 20 projects
    const trimmed = projects.slice(0, 20);
    safeSetItem(STORAGE_KEY, JSON.stringify(trimmed));

    return project;
}

/** Save a draft (form only, no generated output) */
export function saveDraft(form: ConsoleFormState): SavedProject {
    const draft: SavedProject = {
        id: generateId(),
        name: form.anchor.projectName || 'Untitled Draft',
        timestamp: Date.now(),
        form,
        isDraft: true,
    };

    const projects = getProjects();
    const filtered = projects.filter(
        (p) => !(p.isDraft && p.name === draft.name)
    );
    filtered.unshift(draft);

    const trimmed = filtered.slice(0, 20);
    safeSetItem(STORAGE_KEY, JSON.stringify(trimmed));

    return draft;
}

export function deleteProject(id: string): void {
    const projects = getProjects().filter((p) => p.id !== id);
    safeSetItem(STORAGE_KEY, JSON.stringify(projects));
    
    // Clean up all media blobs for this project (IDB + cloud, all types).
    // Was deleteByPrefix(id) — keys start with "{type}:", not the project id,
    // so it matched nothing and cleaned up zero bytes.
    import('@/lib/media-store').then(({ purgeProjectMedia }) => {
        purgeProjectMedia(id);
    }).catch(() => { /* non-fatal */ });
}

/**
 * One-time migration: strip any base64 image data already sitting in localStorage
 * from previous saves. Call once on app startup.
 */
export function purgeLargeLocalStorage(): void {
    if (typeof window === 'undefined') return;
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const projects = JSON.parse(raw) as SavedProject[];
        const cleaned = projects.map((p) => ({
            ...p,
            output: p.output ? stripImagesFromOutput(p.output) : p.output,
        }));
        safeSetItem(STORAGE_KEY, JSON.stringify(cleaned));
    } catch {
        // If parsing fails, wipe the key to start fresh
        try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    }
}
