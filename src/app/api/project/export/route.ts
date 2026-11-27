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
import { getProjectsDir, safeJoin } from '@/lib/projectDisk';
import { diskStoreOffResponse } from '@/lib/projectDisk';

async function buildZip(name: string): Promise<{ zip: Buffer; slug: string } | null> {
    const projectsDir = getProjectsDir();
    const sanitized = name.replace(/[^a-zA-Z0-9\s-_]/g, '').replace(/\s+/g, '-').toLowerCase().slice(0, 80) || 'untitled';
    const projectDir = fs.existsSync(safeJoin(projectsDir, sanitized))
        ? safeJoin(projectsDir, sanitized)
        : safeJoin(projectsDir, name);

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

    try {
        const result = await buildZip(name);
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

        const projectsDir = getProjectsDir();
        // Try both sanitized and raw folder names
        const sanitized = name.replace(/[^a-zA-Z0-9\s-_]/g, '').replace(/\s+/g, '-').toLowerCase().slice(0, 80) || 'untitled';
        const projectDir = fs.existsSync(safeJoin(projectsDir, sanitized))
            ? safeJoin(projectsDir, sanitized)
            : safeJoin(projectsDir, name);

        const manifestPath = safeJoin(projectDir, 'project.storytown');

        if (!fs.existsSync(manifestPath)) {
            return NextResponse.json(
                { error: `Project "${name}" not found on this machine. Save the project first.` },
                { status: 404 },
            );
        }

        const zip = new JSZip();

        // ─── Add manifest as project.json ───
        const manifest = fs.readFileSync(manifestPath, 'utf-8');
        zip.file('project.json', manifest);

        // ─── Add images ───
        const imagesDir = safeJoin(projectDir, 'images');
        if (fs.existsSync(imagesDir)) {
            const imageFiles = fs.readdirSync(imagesDir);
            for (const file of imageFiles) {
                const filePath = safeJoin(imagesDir, file);
                const data = fs.readFileSync(filePath);
                zip.file(`images/${file}`, data);
            }
        }

        // ─── Add videos ───
        const videosDir = safeJoin(projectDir, 'videos');
        if (fs.existsSync(videosDir)) {
            const videoFiles = fs.readdirSync(videosDir);
            for (const file of videoFiles) {
                const filePath = safeJoin(videosDir, file);
                const data = fs.readFileSync(filePath);
                zip.file(`videos/${file}`, data);
            }
        }

        // ─── Generate ZIP ───
        const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });

        const slug = sanitized;
        return new NextResponse(new Uint8Array(zipBuffer), {
            status: 200,
            headers: {
                'Content-Type': 'application/zip',
                'Content-Disposition': `attachment; filename="${slug}.storytown"`,
                'Content-Length': String(zipBuffer.length),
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
