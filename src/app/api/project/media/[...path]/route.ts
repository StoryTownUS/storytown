/**
 * GET /api/project/media/[...path]
 *
 * Serves project media files (images, videos) directly from disk.
 * URL pattern: /api/project/media/<folder-name>/images/shot-0.webp
 *
 * This replaces the old approach of embedding base64 data URLs in JSON,
 * which caused memory bloat and broken CSS layouts.
 */

import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { getProjectsDir } from '@/lib/projectDisk';
import { diskStoreOffResponse } from '@/lib/projectDisk';

const MIME_TYPES: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.gif': 'image/gif',
};

export async function GET(
    _request: NextRequest,
    { params }: { params: Promise<{ path: string[] }> },
) {
    { const off = diskStoreOffResponse(); if (off) return off; }
    try {
        const segments = (await params).path;
        if (!segments || segments.length < 2) {
            return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
        }

        // Security: prevent path traversal
        for (const seg of segments) {
            if (seg.includes('..') || seg.includes('~')) {
                return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
            }
        }

        const projectsDir = getProjectsDir();
        const filePath = path.join(projectsDir, ...segments);

        // Ensure path stays within projects dir
        const resolved = path.resolve(filePath);
        if (!resolved.startsWith(path.resolve(projectsDir) + path.sep)) {
            return NextResponse.json({ error: 'Access denied' }, { status: 403 });
        }

        if (!fs.existsSync(resolved)) {
            return NextResponse.json({ error: 'File not found' }, { status: 404 });
        }

        const ext = path.extname(resolved).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        const buffer = fs.readFileSync(resolved);

        return new NextResponse(buffer, {
            status: 200,
            headers: {
                'Content-Type': contentType,
                'Content-Length': String(buffer.length),
                'Cache-Control': 'public, max-age=3600, immutable',
            },
        });
    } catch (error) {
        console.error('Media serve error:', error);
        return NextResponse.json(
            { error: 'Failed to serve media' },
            { status: 500 },
        );
    }
}
