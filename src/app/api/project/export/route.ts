/**
 * POST /api/project/export
 *
 * Bundles a saved project folder into a portable self-contained .storytown ZIP.
 * The ZIP contains:
 *   - project.json   (full manifest, settings, shot metadata)
 *   - images/        (all generated images as actual image files)
 *   - videos/        (all generated videos, if any)
 *
 * This ZIP can be moved to any machine and re-imported via /api/project/import.
 */

import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import JSZip from 'jszip';
import { safeJoin, projectDirsFor, findProjectDir } from '@/lib/projectDisk';
import { diskStoreOffResponse } from '@/lib/projectDisk';

async function buildZip(name: string, dirs: string[]): Promise<{ zip: Buffer; slug: string } | null> {
    const sanitized = name.replace(/[^a-zA-Z0-9\s-_]/g, '').replace(/\s+/g, '-').toLowerCase().slice(0, 80) || 'untitled';
    const folder = findProjectDir(dirs, sanitized) !== null ? sanitized : name;
    const base = findProjectDir(dirs, folder);
    if (base === null) return null;
    const projectDir = safeJoin(base, folder);

    const manifestPath = safeJoin(projectDir, 'project.storytown');
    if (!fs.existsSync(manifestPath)) return null;

    const zip = new JSZip();
    zip.file('project.json', fs.readFileSync(manifestPath, 'utf-8'));

    const imagesDir = safeJoin(projectDir, 'images');
    if (fs.existsSync(imagesDir)) {
        for (const file of fs.readdirSync(imagesDir)) {
            zip.file(`images/${file}`, fs.readFileSync(safeJoin(imagesDir, file)));
        }
    }

    const videosDir = safeJoin(projectDir, 'videos');
    if (fs.existsSync(videosDir)) {
        for (const file of fs.readdirSync(videosDir)) {
            zip.file(`videos/${file}`, fs.readFileSync(safeJoin(videosDir, file)));
        }
    }

    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    return { zip: buffer, slug: sanitized };
}

/** GET /api/project/export?name=<project-name>
 *  Browser navigates here directly — triggers native file download dialog. */
export async function GET(request: NextRequest) {
    { const off = diskStoreOffResponse(); if (off) return off; }
    const name = request.nextUrl.searchParams.get('name');
    if (!name) return NextResponse.json({ error: 'Missing name' }, { status: 400 });
    const dirs = projectDirsFor(request);
    if (dirs instanceof Response) return dirs;

    try {
        const result = await buildZip(name, dirs);
        if (!result) {
            return NextResponse.json({ error: `Project "${name}" not found. Save first.` }, { status: 404 });
        }
        return new NextResponse(new Uint8Array(result.zip), {
            status: 200,
            headers: {
                'Content-Type': 'application/zip',
                'Content-Disposition': `attachment; filename="${result.slug}.storytown"`,
                'Content-Length': String(result.zip.length),
            },
        });
    } catch (error) {
        return NextResponse.json({ error: `Export failed: ${error instanceof Error ? error.message : 'Unknown'}` }, { status: 500 });
    }
}

/** POST /api/project/export — kept for programmatic use */
export async function POST(request: NextRequest) {
    { const off = diskStoreOffResponse(); if (off) return off; }
    try {
        const { name } = await request.json() as { name: string };

        if (!name) {
            return NextResponse.json({ error: 'Project name is required' }, { status: 400 });
        }

        const dirs = projectDirsFor(request);
        if (dirs instanceof Response) return dirs;
        const result = await buildZip(name, dirs);
        if (!result) {
            return NextResponse.json(
                { error: `Project "${name}" not found on this machine. Save the project first.` },
                { status: 404 },
            );
        }
        return new NextResponse(new Uint8Array(result.zip), {
            status: 200,
            headers: {
                'Content-Type': 'application/zip',
                'Content-Disposition': `attachment; filename="${result.slug}.storytown"`,
                'Content-Length': String(result.zip.length),
            },
        });
    } catch (error) {
        console.error('Export error:', error);
        return NextResponse.json(
            { error: `Export failed: ${error instanceof Error ? error.message : 'Unknown error'}` },
            { status: 500 },
        );
    }
}
