/**
 * Project Disk Storage — Server-side project persistence
 *
 * Manages project folders on disk with .storytown manifest files
 * and extracted media assets (images, videos).
 *
 * Default projects directory: ~/StoryTown/projects/
 */

import fs from 'fs';
import path from 'path';
import os from 'os';
import { decodeJwt } from 'jose';
import { guardedFetch } from '@/lib/net-guard';
import { isPersonalMode, PROJECT_ACCOUNT_HEADER, PROJECT_OLD_HEADER, PROJECT_NO_ACCOUNT_LINE } from '@/lib/personal-mode';

// ─── Configuration ───

// On Vercel, os.homedir() is read-only; use /tmp instead
const isVercel = !!process.env.VERCEL;
const DEFAULT_PROJECTS_DIR = isVercel
    ? path.join('/tmp', 'storytown-projects')
    : path.join(os.homedir(), 'StoryTown', 'projects');

export function getProjectsDir(): string {
    const dir = process.env.STORYTOWN_PROJECTS_DIR || DEFAULT_PROJECTS_DIR;
    // Ensure directory exists
    try {
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
    } catch (err) {
        // Fallback to /tmp if home dir is not writable
        const tmpDir = path.join('/tmp', 'storytown-projects');
        if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
        }
        return tmpDir;
    }
    return dir;
}

/**
 * Safely join paths to prevent path traversal vulnerabilities.
 * Ensures the resolved path stays entirely within the base directory.
 */
export function safeJoin(baseDir: string, ...paths: string[]): string {
    const resolvedBase = path.resolve(baseDir);
    const resolvedPath = path.resolve(baseDir, ...paths);
    if (resolvedPath !== resolvedBase && !resolvedPath.startsWith(resolvedBase + path.sep)) {
        throw new Error('Path traversal detected');
    }
    return resolvedPath;
}

/** Which project folders this request may use. [0] = where it saves; the rest are only read (list/load/export/
 *  delete). Not personal → [the projects folder] (unchanged). Personal copy (one person, one account, 2026-11-27) →
 *  [projects/<account sub>] (+ the old top-level folder for the account that claimed the old shared scope).
 *  No account → a 401 Response (never the shared folder). Local scoping on the user's own computer, not security:
 *  the token's `sub` is decoded, not verified. */
export function projectDirsFor(req: Request): string[] | Response {
    const root = getProjectsDir();
    if (!isPersonalMode()) return [root];
    let sub: unknown = null;
    try { sub = decodeJwt(req.headers.get(PROJECT_ACCOUNT_HEADER) ?? '').sub; } catch { sub = null; }
    if (typeof sub !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(sub)) {
        return Response.json({ error: PROJECT_NO_ACCOUNT_LINE, projects: [] }, { status: 401 });
    }
    const own = safeJoin(root, sub);
    fs.mkdirSync(own, { recursive: true });
    return req.headers.get(PROJECT_OLD_HEADER) === '1' ? [own, root] : [own];
}

/** The /api/project/media/ URL of a file inside a project folder (folders may sit under projects/<sub>/). */
function mediaUrl(projectDir: string, file: string): string {
    return `/api/project/media/${path.relative(getProjectsDir(), projectDir).split(path.sep).join('/')}/${file}`;
}

/** The first of `dirs` holding project `folderName` (a project.storytown inside), else null. */
export function findProjectDir(dirs: string[], folderName: string): string | null {
    for (const d of dirs) {
        const dir = safeJoin(d, folderName);
        if (dir !== path.resolve(d) && fs.existsSync(path.join(dir, 'project.storytown'))) return d;
    }
    return null;
}

/** "Save to a folder" writes to the server's own disk. On the live site that disk is shared by every
 *  visitor and wiped between requests, so it stays off there (projects save to the user's account). */
export function diskStoreOffResponse(): Response | null {
    if (!process.env.VERCEL) return null;
    return Response.json(
        { error: 'Saving to a folder works in the desktop app. On the website your projects save to your account.' },
        { status: 501 },
    );
}

// ─── Types ───

export interface ProjectManifest {
    version: number;
    name: string;
    savedAt: string;
    currentStep: number;
    selectedConceptId: number | null;
    storySection: string;
    form: Record<string, unknown>;
    output: Record<string, unknown> | null;
    shotStates: ShotStateManifest[];
    videoStates: VideoStateManifest[];
    productionBibles?: {
        characters: Array<{ id: string; name: string; description: string; imageFile?: string | null; [k: string]: unknown }>;
        locations:  Array<{ id: string; name: string; description: string; imageFile?: string | null; angles?: Array<{ label: string; imageFile?: string | null; [k: string]: unknown }>; [k: string]: unknown }>;
        objects:    Array<{ id: string; name: string; description: string; imageFile?: string | null; [k: string]: unknown }>;
    };
    /** Visual DNA — persistent aesthetic memory across the pipeline */
    visualDna?: {
        loraUrl: string;           // URL to trained .safetensors
        triggerWord: string;       // e.g. "mystory_style"
        loraStrength: number;      // 0.0–1.0, default 0.8
        trainedAt: string;         // ISO timestamp
        referenceCount: number;    // how many images were used
        previewImages: string[];   // 3-4 generated previews so user remembers the look
    };
}

interface ShotStateManifest {
    shotIndex: number;
    status: string;
    imageFile: string | null;  // relative path to image file
    framing: string;
    angle: string;
    editedPrompt?: string;
    patternId?: string;
    patternLocked?: boolean;
}

interface VideoStateManifest {
    shotIndex: number;
    status: string;
    videoFile: string | null;  // relative path to video file
    durationSeconds: number;
}

export interface ProjectSummary {
    name: string;
    folderName: string;           // sanitized folder name for load API
    savedAt: string;
    currentStep: number;
    shotCount: number;
    imagesGenerated: number;
    videosGenerated: number;
    thumbnailUrl: string | null;  // base64 of first shot image
}

// ─── Utilities ───

function sanitizeName(name: string): string {
    return name
        .replace(/[^a-zA-Z0-9\s-_]/g, '')
        .replace(/\s+/g, '-')
        .toLowerCase()
        .slice(0, 80) || 'untitled';
}

/**
 * Extract a base64 data URI to a file on disk.
 * Returns the relative file path if successful, null otherwise.
 */
function extractBase64ToFile(
    dataUri: string,
    projectDir: string,
    subDir: string,
    filename: string,
): string | null {
    try {
        if (!dataUri || !dataUri.startsWith('data:')) return null;

        const match = dataUri.match(/^data:([^;]+);base64,(.+)$/);
        if (!match) return null;

        const mimeType = match[1];
        const base64Data = match[2];
        const buffer = Buffer.from(base64Data, 'base64');

        // Determine extension from mime type
        const extMap: Record<string, string> = {
            'image/png': '.png',
            'image/jpeg': '.jpg',
            'image/webp': '.webp',
            'video/mp4': '.mp4',
            'video/webm': '.webm',
        };
        const ext = extMap[mimeType] || '.bin';
        const fullFilename = filename + ext;

        const dir = safeJoin(projectDir, subDir);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

        const filePath = safeJoin(dir, fullFilename);
        fs.writeFileSync(filePath, buffer);

        return `${subDir}/${fullFilename}`;
    } catch (err) {
        console.warn(`Failed to extract media to file:`, err);
        return null;
    }
}

/**
 * Download a remote URL (http/https) to a file on disk.
 * Returns the relative file path if successful, null otherwise.
 */
async function downloadUrlToFile(
    url: string,
    projectDir: string,
    subDir: string,
    filename: string,
): Promise<string | null> {
    try {
        if (!url || (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('/'))) {
            return null;
        }

        // For local API paths (e.g. /api/generated-images/...) build full URL — own machine only.
        if (url.startsWith('/') && process.env.VERCEL) return null;
        const fetchUrl = url.startsWith('/') ? `http://localhost:3000${url}` : url;

        // Saved-project URLs are user data: never let them point the server at its private network.
        const response = url.startsWith('/')
            ? await fetch(fetchUrl, { signal: AbortSignal.timeout(30000) })
            : await guardedFetch(fetchUrl, { signal: AbortSignal.timeout(30000) });
        if (!response.ok) {
            console.warn(`Failed to download ${fetchUrl}: ${response.status}`);
            return null;
        }

        const contentType = response.headers.get('content-type') || 'application/octet-stream';
        const buffer = Buffer.from(await response.arrayBuffer());

        const extMap: Record<string, string> = {
            'image/png': '.png',
            'image/jpeg': '.jpg',
            'image/webp': '.webp',
            'video/mp4': '.mp4',
            'video/webm': '.webm',
        };
        // Try to get ext from content-type, then from URL, then fallback
        let ext = extMap[contentType] || '';
        if (!ext) {
            const urlExt = url.match(/\.(png|jpg|jpeg|webp|mp4|webm)(\?|$)/i);
            ext = urlExt ? `.${urlExt[1].toLowerCase()}` : '.bin';
        }
        const fullFilename = filename + ext;

        const dir = safeJoin(projectDir, subDir);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

        const filePath = safeJoin(dir, fullFilename);
        fs.writeFileSync(filePath, buffer);

        return `${subDir}/${fullFilename}`;
    } catch (err) {
        console.warn(`Failed to download URL to file:`, err);
        return null;
    }
}

/**
 * Save media (base64 or URL) to a file on disk.
 * Handles both data URIs and remote URLs.
 */
async function saveMediaToFile(
    urlOrData: string,
    projectDir: string,
    subDir: string,
    filename: string,
): Promise<string | null> {
    if (!urlOrData) return null;

    // Try base64 first
    if (urlOrData.startsWith('data:')) {
        return extractBase64ToFile(urlOrData, projectDir, subDir, filename);
    }

    // Try URL download
    if (urlOrData.startsWith('http') || urlOrData.startsWith('/')) {
        return downloadUrlToFile(urlOrData, projectDir, subDir, filename);
    }

    return null;
}

/**
 * Read a file from disk and return it as a base64 data URI.
 */
function fileToBase64(projectDir: string, relativePath: string): string | null {
    try {
        const filePath = safeJoin(projectDir, relativePath);
        if (!fs.existsSync(filePath)) return null;

        const buffer = fs.readFileSync(filePath);
        const ext = path.extname(filePath).toLowerCase();

        const mimeMap: Record<string, string> = {
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.webp': 'image/webp',
            '.mp4': 'video/mp4',
            '.webm': 'video/webm',
        };
        const mime = mimeMap[ext] || 'application/octet-stream';

        return `data:${mime};base64,${buffer.toString('base64')}`;
    } catch (err) {
        console.warn(`Failed to read media file:`, err);
        return null;
    }
}

// ─── Save ───

export interface SaveProjectInput {
    name: string;
    currentStep: number;
    selectedConceptId: number | null;
    storySection: string;
    form: Record<string, unknown>;
    output: Record<string, unknown> | null;
    shotStates: Array<{
        shotIndex: number;
        status: string;
        image?: { url: string } | null;
        framing: string;
        angle: string;
        editedPrompt?: string;
        patternId?: string;
        patternLocked?: boolean;
    }>;
    videoStates: Array<{
        shotIndex: number;
        status: string;
        videoUrl?: string | null;
        durationSeconds: number;
    }>;
    productionBibles?: {
        characters: Array<{ id: string; name: string; description: string; imageUrl?: string; [k: string]: unknown }>;
        locations:  Array<{ id: string; name: string; description: string; imageUrl?: string; angles?: Array<{ label: string; imageUrl?: string; [k: string]: unknown }>; [k: string]: unknown }>;
        objects:    Array<{ id: string; name: string; description: string; imageUrl?: string; [k: string]: unknown }>;
    };
}

export async function saveProjectToDisk(input: SaveProjectInput, projectsDir: string = getProjectsDir()): Promise<{ success: boolean; path: string }> {
    const folderName = sanitizeName(input.name);
    const projectDir = safeJoin(projectsDir, folderName);

    // Create project directory
    if (!fs.existsSync(projectDir)) {
        fs.mkdirSync(projectDir, { recursive: true });
    }

    // Extract images to files (supports both base64 and URLs)
    const shotManifests: ShotStateManifest[] = await Promise.all(
        (input.shotStates || []).map(async (shot) => {
            let imageFile: string | null = null;

            if (shot.image?.url) {
                imageFile = await saveMediaToFile(
                    shot.image.url,
                    projectDir,
                    'images',
                    `shot-${shot.shotIndex}`,
                );
            }

            return {
                shotIndex: shot.shotIndex,
                status: shot.status,
                imageFile,
                framing: shot.framing,
                angle: shot.angle,
                editedPrompt: shot.editedPrompt,
                patternId: shot.patternId,
                patternLocked: shot.patternLocked,
            };
        })
    );

    // Extract videos to files (supports both base64 and URLs)
    const videoManifests: VideoStateManifest[] = await Promise.all(
        (input.videoStates || []).map(async (vid) => {
            let videoFile: string | null = null;

            if (vid.videoUrl) {
                videoFile = await saveMediaToFile(
                    vid.videoUrl,
                    projectDir,
                    'videos',
                    `shot-${vid.shotIndex}`,
                );
            }

            return {
                shotIndex: vid.shotIndex,
                status: vid.status,
                videoFile,
                durationSeconds: vid.durationSeconds,
            };
        })
    );

    // Extract bible images to files
    let bibleManifest: ProjectManifest['productionBibles'] = undefined;
    if (input.productionBibles) {
        const chars = await Promise.all((input.productionBibles.characters || []).map(async (c, ci) => {
            let imageFile: string | null = null;
            if (c.imageUrl) imageFile = await saveMediaToFile(c.imageUrl, projectDir, 'bible', `char-${ci}-${sanitizeName(c.name)}`);
            const { imageUrl: _iu, ...rest } = c;
            return { ...rest, imageFile };
        }));
        const locs = await Promise.all((input.productionBibles.locations || []).map(async (l, li) => {
            let imageFile: string | null = null;
            if (l.imageUrl) imageFile = await saveMediaToFile(l.imageUrl, projectDir, 'bible', `loc-${li}-${sanitizeName(l.name)}`);
            const angles = l.angles ? await Promise.all(l.angles.map(async (a, ai) => {
                let angleFile: string | null = null;
                if (a.imageUrl) angleFile = await saveMediaToFile(a.imageUrl, projectDir, 'bible', `loc-${li}-angle-${ai}`);
                const { imageUrl: _au, ...aRest } = a;
                return { ...aRest, imageFile: angleFile };
            })) : undefined;
            const { imageUrl: _lu, angles: _la, ...rest } = l;
            return { ...rest, imageFile, ...(angles ? { angles } : {}) };
        }));
        const objs = await Promise.all((input.productionBibles.objects || []).map(async (o, oi) => {
            let imageFile: string | null = null;
            if (o.imageUrl) imageFile = await saveMediaToFile(o.imageUrl, projectDir, 'bible', `obj-${oi}-${sanitizeName(o.name)}`);
            const { imageUrl: _ou, ...rest } = o;
            return { ...rest, imageFile };
        }));
        bibleManifest = { characters: chars as any, locations: locs as any, objects: objs as any };
    }

    // Write manifest
    const manifest: ProjectManifest = {
        version: 1,
        name: input.name,
        savedAt: new Date().toISOString(),
        currentStep: input.currentStep,
        selectedConceptId: input.selectedConceptId,
        storySection: input.storySection,
        form: input.form,
        output: input.output,
        shotStates: shotManifests,
        videoStates: videoManifests,
        ...(bibleManifest ? { productionBibles: bibleManifest } : {}),
    };

    const manifestPath = path.join(projectDir, 'project.storytown');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

    return { success: true, path: projectDir };
}

// ─── Load ───

export interface LoadedProject {
    manifest: ProjectManifest;
    shotImages: Array<{ shotIndex: number; url: string | null }>;
    videoUrls: Array<{ shotIndex: number; url: string | null }>;
    productionBibles?: {
        characters: Array<{ id: string; name: string; description: string; imageUrl?: string; [k: string]: unknown }>;
        locations:  Array<{ id: string; name: string; description: string; imageUrl?: string; angles?: Array<{ label: string; imageUrl?: string; [k: string]: unknown }>; [k: string]: unknown }>;
        objects:    Array<{ id: string; name: string; description: string; imageUrl?: string; [k: string]: unknown }>;
    };
}

export function loadProjectFromDisk(folderName: string, projectsDir: string = getProjectsDir()): LoadedProject | null {
    const projectDir = safeJoin(projectsDir, folderName);
    const manifestPath = safeJoin(projectDir, 'project.storytown');

    if (!fs.existsSync(manifestPath)) return null;

    try {
        const raw = fs.readFileSync(manifestPath, 'utf-8');
        const manifest = JSON.parse(raw) as ProjectManifest;

        // Return URL references instead of base64 — served by /api/project/media/
        const shotImages = manifest.shotStates.map((shot) => {
            if (!shot.imageFile) return { shotIndex: shot.shotIndex, url: null };
            // Verify file exists
            const fullPath = safeJoin(projectDir, shot.imageFile);
            if (!fs.existsSync(fullPath)) return { shotIndex: shot.shotIndex, url: null };
            return {
                shotIndex: shot.shotIndex,
                url: mediaUrl(projectDir, shot.imageFile),
            };
        });

        // Return URL references for videos
        const videoUrls = manifest.videoStates.map((vid) => {
            if (!vid.videoFile) return { shotIndex: vid.shotIndex, url: null };
            const fullPath = safeJoin(projectDir, vid.videoFile);
            if (!fs.existsSync(fullPath)) return { shotIndex: vid.shotIndex, url: null };
            return {
                shotIndex: vid.shotIndex,
                url: mediaUrl(projectDir, vid.videoFile),
            };
        });

        // Restore bible images as URL references
        let productionBibles: LoadedProject['productionBibles'] = undefined;
        if (manifest.productionBibles) {
            const toUrl = (imageFile?: string | null) => {
                if (!imageFile) return undefined;
                const fullPath = safeJoin(projectDir, imageFile);
                if (!fs.existsSync(fullPath)) return undefined;
                return mediaUrl(projectDir, imageFile);
            };
            productionBibles = {
                characters: (manifest.productionBibles.characters || []).map(c => {
                    const { imageFile, ...rest } = c;
                    return { ...rest, imageUrl: toUrl(imageFile) };
                }),
                locations: (manifest.productionBibles.locations || []).map(l => {
                    const { imageFile, angles, ...rest } = l;
                    return {
                        ...rest,
                        imageUrl: toUrl(imageFile),
                        ...(angles ? {
                            angles: angles.map(a => {
                                const { imageFile: af, ...aRest } = a;
                                return { ...aRest, imageUrl: toUrl(af) };
                            }),
                        } : {}),
                    };
                }),
                objects: (manifest.productionBibles.objects || []).map(o => {
                    const { imageFile, ...rest } = o;
                    return { ...rest, imageUrl: toUrl(imageFile) };
                }),
            };
        }

        return { manifest, shotImages, videoUrls, ...(productionBibles ? { productionBibles } : {}) };
    } catch (err) {
        console.error(`Failed to load project ${folderName}:`, err);
        return null;
    }
}

// ─── List ───

export function listProjectsFromDisk(projectsDir: string = getProjectsDir()): ProjectSummary[] {
    if (!fs.existsSync(projectsDir)) return [];

    const entries = fs.readdirSync(projectsDir, { withFileTypes: true });
    const projects: ProjectSummary[] = [];

    for (const entry of entries) {
        if (!entry.isDirectory()) continue;

        const manifestPath = safeJoin(projectsDir, entry.name, 'project.storytown');
        if (!fs.existsSync(manifestPath)) continue;

        try {
            const raw = fs.readFileSync(manifestPath, 'utf-8');
            const manifest = JSON.parse(raw) as ProjectManifest;

            // Get thumbnail from first shot image
            let thumbnailUrl: string | null = null;
            const firstShot = manifest.shotStates.find((s) => s.imageFile);
            if (firstShot?.imageFile) {
                thumbnailUrl = fileToBase64(
                    path.join(projectsDir, entry.name),
                    firstShot.imageFile,
                );
            }

            projects.push({
                name: manifest.name,
                folderName: entry.name,
                savedAt: manifest.savedAt,
                currentStep: manifest.currentStep,
                shotCount: manifest.shotStates.length,
                imagesGenerated: manifest.shotStates.filter((s) => s.imageFile).length,
                videosGenerated: manifest.videoStates.filter((v) => v.videoFile).length,
                thumbnailUrl,
            });
        } catch {
            // Skip corrupted manifests
        }
    }

    return projects.sort((a, b) =>
        new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime()
    );
}

// ─── Ensure Project Directory ───

export type AssetType = 'image' | 'video' | 'script' | 'audio';

const ASSET_SUBDIRS: Record<AssetType, string> = {
    image: 'images',
    video: 'videos',
    script: 'scripts',
    audio: 'audio',
};

/**
 * Ensure a project folder exists with all standard subdirectories.
 * Returns the absolute path to the project directory.
 */
export function ensureProjectDir(projectName: string, projectsDir: string = getProjectsDir()): string {
    const folderName = sanitizeName(projectName);
    const projectDir = safeJoin(projectsDir, folderName);

    // Create project dir + all asset subdirs
    for (const subDir of Object.values(ASSET_SUBDIRS)) {
        const dir = safeJoin(projectDir, subDir);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
    }

    return projectDir;
}

// ─── Save Single Asset ───

export interface SaveAssetInput {
    projectName: string;
    assetType: AssetType;
    filename: string;      // e.g. "shot-0" (extension auto-detected from data)
    data: string;          // base64 data URI or plain text (for scripts)
}

export interface SaveAssetResult {
    success: boolean;
    relativePath: string | null;
    absolutePath: string | null;
}

/**
 * Save a single asset (image, video, script, audio) to the project folder.
 * Much lighter than a full project save — designed for auto-save on generation events.
 */
export async function saveAssetToDisk(input: SaveAssetInput, projectsDir: string = getProjectsDir()): Promise<SaveAssetResult> {
    try {
        const projectDir = ensureProjectDir(input.projectName, projectsDir);
        const subDir = ASSET_SUBDIRS[input.assetType];

        // For scripts/text content, write directly as text
        if (input.assetType === 'script' && !input.data.startsWith('data:')) {
            const fullDir = safeJoin(projectDir, subDir);
            const filename = input.filename.endsWith('.txt')
                ? input.filename
                : `${input.filename}.txt`;
            const filePath = safeJoin(fullDir, filename);
            fs.writeFileSync(filePath, input.data, 'utf-8');
            const relativePath = `${subDir}/${filename}`;
            return { success: true, relativePath, absolutePath: filePath };
        }

        // For binary assets (images, videos, audio) — handles both base64 and URLs
        const relativePath = await saveMediaToFile(
            input.data,
            projectDir,
            subDir,
            input.filename,
        );

        if (!relativePath) {
            return { success: false, relativePath: null, absolutePath: null };
        }

        return {
            success: true,
            relativePath,
            absolutePath: safeJoin(projectDir, relativePath),
        };
    } catch (err) {
        console.error(`Failed to save asset ${input.filename}:`, err);
        return { success: false, relativePath: null, absolutePath: null };
    }
}

// ─── Delete ───

export function deleteProjectFromDisk(folderName: string, projectsDir: string = getProjectsDir()): boolean {
    const projectDir = safeJoin(projectsDir, folderName);
    // Never the projects folder itself (`?name=.` used to wipe every project).
    if (!folderName || path.resolve(projectDir) === path.resolve(projectsDir)) {
        throw new Error('Refusing to delete: not a single project folder');
    }

    if (!fs.existsSync(projectDir)) return false;

    try {
        fs.rmSync(projectDir, { recursive: true, force: true });
        return true;
    } catch (err) {
        console.error(`Failed to delete project ${folderName}:`, err);
        return false;
    }
}
