/**
 * GET /api/project/load?name=<folder-name>
 *
 * Loads a project from disk with media re-attached as base64.
 */

import { NextResponse } from 'next/server';
import { loadProjectFromDisk } from '@/lib/projectDisk';
import { diskStoreOffResponse } from '@/lib/projectDisk';

export async function GET(request: Request) {
    { const off = diskStoreOffResponse(); if (off) return off; }
    try {
        const { searchParams } = new URL(request.url);
        const name = searchParams.get('name');

        if (!name) {
            return NextResponse.json(
                { error: 'Project name is required' },
                { status: 400 },
            );
        }

        const project = loadProjectFromDisk(name);

        if (!project) {
            return NextResponse.json(
                { error: `Project "${name}" not found` },
                { status: 404 },
            );
        }

        return NextResponse.json(project);
    } catch (error) {
        console.error('Load project error:', error);
        return NextResponse.json(
            { error: `Failed to load project: ${error instanceof Error ? error.message : 'Unknown error'}` },
            { status: 500 },
        );
    }
}
