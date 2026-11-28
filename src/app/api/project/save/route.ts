/**
 * POST /api/project/save
 *
 * Saves the full project state to disk including media assets.
 */

import { NextResponse } from 'next/server';
import { saveProjectToDisk, SaveProjectInput, projectDirsFor } from '@/lib/projectDisk';
import { diskStoreOffResponse } from '@/lib/projectDisk';

export async function POST(request: Request) {
    { const off = diskStoreOffResponse(); if (off) return off; }
    try {
        const body = await request.json() as SaveProjectInput;

        if (!body.name) {
            return NextResponse.json(
                { error: 'Project name is required' },
                { status: 400 },
            );
        }

        const dirs = projectDirsFor(request);
        if (dirs instanceof Response) return dirs;
        const result = await saveProjectToDisk(body, dirs[0]);

        return NextResponse.json({
            success: result.success,
            path: result.path,
            savedAt: new Date().toISOString(),
        });
    } catch (error) {
        console.error('Save project error:', error);
        return NextResponse.json(
            { error: `Failed to save project: ${error instanceof Error ? error.message : 'Unknown error'}` },
            { status: 500 },
        );
    }
}
