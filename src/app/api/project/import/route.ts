/**
 * POST /api/project/import
 *
 * Receives a .storytown ZIP file (multipart/form-data), extracts it
 * into ~/StoryTown/projects/, and returns the full loaded project state
 * ready for the frontend to restore into the wizard store.
 */

import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import { getProjectsDir, safeJoin, projectDirsFor } from '@/lib/projectDisk';
import { diskStoreOffResponse } from '@/lib/projectDisk';

export async function POST(request: NextRequest) {
    { const off = diskStoreOffResponse(); if (off) return off; }
    const dirs = projectDirsFor(request);
    if (dirs instanceof Response) return dirs;
    try {
        const formData = await request.formData();
        const file = formData.get('file') as File | null;

        if (!file) {
            return NextResponse.json({ error: 'No file provided' }, { status: 400 });
        }

        const arrayBuffer = await file.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);

        // ─── Unzip ───
        const zip = await JSZip.loadAsync(buffer);

        // ─── Read manifest ───
        const manifestFile = zip.file('project.json');
        if (!manifestFile) {
            return NextResponse.json(
                { error: 'Invalid .storytown file: missing project.json' },
                { status: 400 },
            );
        }
        const manifestText = await manifestFile.async('text');
        const manifest = JSON.parse(manifestText);

        // ── Sanitize stale 'generating' status (can't survive import/reload) ──
        if (Array.isArray(manifest.shotStates)) {
            manifest.shotStates = manifest.shotStates.map((s: Record<string, unknown>) =>
                s.status === 'generating' ? { ...s, status: 'idle', error: null } : s
            );
        }
        if (Array.isArray(manifest.videoStates)) {
            manifest.videoStates = manifest.videoStates.map((s: Record<string, unknown>) =>
                s.status === 'generating' ? { ...s, status: 'idle', error: null } : s
            );
        }

        const projectName: string = manifest.name || 'imported-project';

        // ─── Create project dir ───
        const projectsDir = dirs[0];
        const folderName = projectName
            .replace(/[^a-zA-Z0-9\s-_]/g, '')
            .replace(/\s+/g, '-')
            .toLowerCase()
            .slice(0, 80) || 'imported-project';
        const projectDir = safeJoin(projectsDir, folderName);
        fs.mkdirSync(projectDir, { recursive: true });
        fs.mkdirSync(safeJoin(projectDir, 'images'), { recursive: true });
        fs.mkdirSync(safeJoin(projectDir, 'videos'), { recursive: true });

        // ─── Write manifest ───
        // Write sanitized manifest (not the original text — it may have stale states)
        fs.writeFileSync(safeJoin(projectDir, 'project.storytown'), JSON.stringify(manifest, null, 2));

        // ─── Extract images ───
        const imagePromises: Promise<void>[] = [];
        zip.folder('images')?.forEach((relativePath, zipEntry) => {
            if (zipEntry.dir) return;
            const dest = safeJoin(projectDir, 'images', path.basename(relativePath));
            imagePromises.push(
                zipEntry.async('nodebuffer').then((data) => {
                    fs.writeFileSync(dest, data);
                })
            );
        });
        await Promise.all(imagePromises);

        // ─── Extract videos ───
        const videoPromises: Promise<void>[] = [];
        zip.folder('videos')?.forEach((relativePath, zipEntry) => {
            if (zipEntry.dir) return;
            const dest = safeJoin(projectDir, 'videos', path.basename(relativePath));
            videoPromises.push(
                zipEntry.async('nodebuffer').then((data) => {
                    fs.writeFileSync(dest, data);
                })
            );
        });
        await Promise.all(videoPromises);

        // ─── Return URL references (served by /api/project/media/, relative to the projects root) ───
        const mediaBase = path.relative(getProjectsDir(), projectDir).split(path.sep).join('/');
        const shotImages = (manifest.shotStates || []).map((shot: { shotIndex: number; imageFile: string | null }) => {
            if (!shot.imageFile) return { shotIndex: shot.shotIndex, url: null };
            const filePath = safeJoin(projectDir, shot.imageFile);
            if (!fs.existsSync(filePath)) return { shotIndex: shot.shotIndex, url: null };
            return {
                shotIndex: shot.shotIndex,
                url: `/api/project/media/${mediaBase}/${shot.imageFile}`,
            };
        });

        const videoUrls = (manifest.videoStates || []).map((vid: { shotIndex: number; videoFile: string | null }) => {
            if (!vid.videoFile) return { shotIndex: vid.shotIndex, url: null };
            const filePath = safeJoin(projectDir, vid.videoFile);
            if (!fs.existsSync(filePath)) return { shotIndex: vid.shotIndex, url: null };
            return {
                shotIndex: vid.shotIndex,
                url: `/api/project/media/${mediaBase}/${vid.videoFile}`,
            };
        });

        return NextResponse.json({
            success: true,
            folderName,
            manifest,
            shotImages,
            videoUrls,
        });
    } catch (error) {
        console.error('Import error:', error);
        return NextResponse.json(
            { error: `Import failed: ${error instanceof Error ? error.message : 'Unknown error'}` },
            { status: 500 },
        );
    }
}
