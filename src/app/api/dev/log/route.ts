/* ─── Story Town — Dev Dashboard: Prompt Quality Testing ─── */

import { NextRequest, NextResponse } from 'next/server';
import { readFile, writeFile, mkdir } from 'fs/promises';
import { join } from 'path';

// ── Production guard: dev tooling must not be public ──
const IS_PROD = process.env.NODE_ENV === 'production';
const PROD_404 = () => NextResponse.json({ error: 'Not found' }, { status: 404 });

const DATA_DIR = join(process.cwd(), '.dev-data');
const LOG_FILE = join(DATA_DIR, 'generation-log.json');

export interface GenerationLogEntry {
    id: string;
    timestamp: string;
    input: {
        projectName: string;
        topic: string;
        keywords: string[];
        audience?: string;
        tone: number;
        energy: number;
        pacing: string;
        platform: string;
        duration: number;
        language: string;
    };
    output: {
        conceptCount: number;
        concepts: {
            title: string;
            synopsis: string;
            shotCount: number;
        }[];
        wordCount: number;
        generationTimeMs: number;
    };
    rating?: {
        overall: number;       // 1-5
        toneAccuracy: number;  // 1-5
        factInclusion: number; // 1-5
        engagement: number;    // 1-5
        pacing: number;        // 1-5
        notes: string;
    };
}

async function ensureDir() {
    try { await mkdir(DATA_DIR, { recursive: true }); } catch { }
}

async function readLog(): Promise<GenerationLogEntry[]> {
    await ensureDir();
    try {
        const data = await readFile(LOG_FILE, 'utf-8');
        return JSON.parse(data);
    } catch {
        return [];
    }
}

async function writeLog(entries: GenerationLogEntry[]) {
    await ensureDir();
    await writeFile(LOG_FILE, JSON.stringify(entries, null, 2));
}

// GET — fetch all log entries
export async function GET() {
    if (IS_PROD) return PROD_404();
    const entries = await readLog();
    return NextResponse.json({ entries });
}

// POST — add a new log entry or update rating
export async function POST(request: NextRequest) {
    if (IS_PROD) return PROD_404();
    const body = await request.json();
    const entries = await readLog();

    if (body.action === 'rate') {
        // Update rating for existing entry
        const idx = entries.findIndex(e => e.id === body.id);
        if (idx === -1) return NextResponse.json({ error: 'Entry not found' }, { status: 404 });
        entries[idx].rating = body.rating;
        await writeLog(entries);
        return NextResponse.json({ ok: true, entry: entries[idx] });
    }

    if (body.action === 'log') {
        // Add new generation log
        const entry: GenerationLogEntry = {
            id: `gen_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            timestamp: new Date().toISOString(),
            input: body.input,
            output: body.output,
        };
        entries.unshift(entry); // newest first
        await writeLog(entries);
        return NextResponse.json({ ok: true, entry });
    }

    if (body.action === 'delete') {
        const filtered = entries.filter(e => e.id !== body.id);
        await writeLog(filtered);
        return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
