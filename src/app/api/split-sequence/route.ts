/* ─── Story Town — API Route: /api/split-sequence ─── */
/* Splits a single storyboard shot into a Mamet-style montage sequence */

import { NextRequest, NextResponse } from 'next/server';
// storyboard-narrative-agent removed in v0.2 — stub
async function splitIntoSequence(_opts: any): Promise<{ shots: any[] }> { return { shots: [] }; }

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();

        if (!body.parentShot) {
            return NextResponse.json(
                { error: 'Missing parentShot data' },
                { status: 400 },
            );
        }

        const result = await splitIntoSequence({
            parentShot: body.parentShot,
            direction: body.direction || undefined,
            count: body.count || undefined,
        });

        return NextResponse.json(result);
    } catch (error) {
        console.error('Split sequence error:', error);
        const message = error instanceof Error ? error.message : 'An unexpected error occurred';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
