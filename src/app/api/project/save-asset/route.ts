/**
 * POST /api/project/save-asset
 *
 * Lightweight endpoint to save a single asset (image, video, script, audio)
 * to a project's disk folder. Designed for auto-save on generation events.
 */

import { NextResponse } from 'next/server';
import { saveAssetToDisk, type SaveAssetInput, projectDirsFor } from '@/lib/projectDisk';
import { diskStoreOffResponse } from '@/lib/projectDisk';

export async function POST(request: Request) {
    { const off = diskStoreOffResponse(); if (off) return off; }
    try {
        const body = await request.json() as SaveAssetInput;

        if (!body.projectName || !body.assetType || !body.filename || !body.data) {
            return NextResponse.json(
                { error: 'Missing required fields: projectName, assetType, filename, data' },
                { status: 400 },
            );
        }

        const validTypes = ['image', 'video', 'script', 'audio'];
        if (!validTypes.includes(body.assetType)) {
            return NextResponse.json(
                { error: `Invalid assetType. Must be one of: ${validTypes.join(', ')}` },
                { status: 400 },
            );
        }

        const dirs = projectDirsFor(request);
        if (dirs instanceof Response) return dirs;
        const result = await saveAssetToDisk(body, dirs[0]);

        return NextResponse.json({
            success: result.success,
            relativePath: result.relativePath,
        });
    } catch (error) {
        console.error('Save asset error:', error);
        return NextResponse.json(
            { error: `Failed to save asset: ${error instanceof Error ? error.message : 'Unknown error'}` },
            { status: 500 },
        );
    }
}
