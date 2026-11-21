/**
 * GET /api/project/list
 *
 * Returns all saved projects from disk with summaries and thumbnails.
 */

import { NextResponse } from 'next/server';
import { listProjectsFromDisk, deleteProjectFromDisk } from '@/lib/projectDisk';
import { diskStoreOffResponse } from '@/lib/projectDisk';

export async function GET() {
    if (process.env.VERCEL) return Response.json({ projects: [] });
    try {
        const projects = listProjectsFromDisk();
        return NextResponse.json({ projects });
    } catch (error) {
        console.error('List projects error:', error);
        return NextResponse.json(
            { error: 'Failed to list projects', projects: [] },
            { status: 500 },
        );
    }
}

/**
 * DELETE /api/project/list?name=<folder-name>
 *
 * Deletes a project folder from disk.
 */
export async function DELETE(request: Request) {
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

        const success = deleteProjectFromDisk(name);

        if (!success) {
            return NextResponse.json(
                { error: `Project "${name}" not found` },
                { status: 404 },
            );
        }

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Delete project error:', error);
        return NextResponse.json(
            { error: `Failed to delete project: ${error instanceof Error ? error.message : 'Unknown error'}` },
            { status: 500 },
        );
    }
}
