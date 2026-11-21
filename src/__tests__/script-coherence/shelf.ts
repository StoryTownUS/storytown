/* THE SCRIPT SHELF runner (owner 2026-11-16, "the script → shot list must be COHERENT").
   Drives the REAL import door (`importScreenplayFile` — the Write tab, the top menu and the AD's importScreenplay all
   call it) into a fresh in-memory project, then the editor's Story Bible merge (`mergeScriptIntoBible`, what
   useEntityExtraction runs one second after the lines land), then WAITS for the Step 2 AI script read the import
   started in the background (lib/technical-script/run). Returns what the app now holds. No paid AI, no network:
   the read's answer is a RECORDED fixture (`<script>.techscript.json`) handed to the REAL /api/technical-script route
   (its lock + label mapping run) with only the Studio Bridge's route() mocked by the caller's test file; a script with
   no fixture gets "no AI key" (the loud failure path → the rules' shots stay).
   The caller's test file mocks `@/lib/repository` (no disk) and `@/lib/studio-bridge` route() (→ `shelfRoute`). */

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { importScreenplayFile, type ScreenplayImportMode } from '@/lib/screenplay-import';
import { mergeScriptIntoBible } from '@/hooks/use-entity-extraction';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { _setTechPostForTests, techReadInFlight, type TechReadOutcome } from '@/lib/technical-script/run';

export const fixture = (name: string) => readFileSync(join(__dirname, name), 'utf8');

/** The real user's script — NEVER committed. Runs only with SCRIPT_SHELF_PRIVATE=1 on a machine that has it. */
export const PRIVATE_SCRIPT = `${process.env.HOME}/StoryTown/handoffs/silvana-run1-files/A-QUARTER-TO-DEATH.txt`;
export const privateScript = (): string | null =>
    process.env.SCRIPT_SHELF_PRIVATE === '1' && existsSync(PRIVATE_SCRIPT) ? readFileSync(PRIVATE_SCRIPT, 'utf8') : null;

export interface ShelfRead {
    lines: ScreenplayLine[];
    scenes: ReturnType<typeof snap>['scenes'];
    shotRows: ReturnType<typeof snap>['shotRows'];
    bibleEntities: ReturnType<typeof snap>['bibleEntities'];
}

function snap() {
    const p = useProjectStore.getState().project!;
    return {
        lines: useScreenplayStore.getState().document?.lines ?? [],
        scenes: p.scenes.filter((s) => !s.loose),
        shotRows: p.shotRows,
        bibleEntities: p.bibleEntities,
    };
}

/** What the app holds right now (after any further door the test drives). */
export const shelfNow = (): ShelfRead => snap();

/** The recorded AI answer for a shelf script (`standin-quarter.fountain` → `standin-quarter.techscript.json`), or null. */
export const techFixtureOf = (fileName: string): string | null => {
    const f = join(__dirname, fileName.replace(/\.[^.]+$/, '.techscript.json'));
    return existsSync(f) ? readFileSync(f, 'utf8') : null;
};

/** What the mocked route() answers for the next read (set by importOnShelf from the fixture). */
export const shelfRoute: { answer: string | null; calls: number } = { answer: null, calls: 0 };
/** The last background read's outcome (importOnShelf waits for it). */
export let lastTechRead: TechReadOutcome | null = null;

/** The read's transport for the shelf: the REAL route handler, keys = a stand-in fal key (fal-only must work). */
_setTechPostForTests(async (body) => {
    await new Promise((r) => setTimeout(r, 0)); // like the app: the Bible merge (1 s after import) lands before the AI answers
    const { POST } = await import('@/app/api/technical-script/route');
    const { NextRequest } = await import('next/server');
    const llmKeys = shelfRoute.answer === null ? {} : { falKey: 'fal-shelf-stand-in' };
    const res = await POST(new NextRequest('http://localhost/api/technical-script', { method: 'POST', body: JSON.stringify({ ...body, llmKeys }), headers: { 'content-type': 'application/json' } }));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    return data;
});

/** Import `text` through the one import door. `fresh` = a brand-new empty project first (default). */
export async function importOnShelf(text: string, fileName = 'shelf.fountain', opts: { fresh?: boolean; mode?: ScreenplayImportMode; techAnswer?: string | null } = {}): Promise<ShelfRead> {
    // the same script imported again into the same project gets the same recorded answer
    shelfRoute.answer = opts.techAnswer !== undefined ? opts.techAnswer : opts.fresh === false ? shelfRoute.answer : techFixtureOf(fileName);
    if (opts.fresh !== false) {
        useProjectStore.getState().newProject('Script shelf');
        useScreenplayStore.getState().reset?.();
    }
    const res = await importScreenplayFile(new File([text], fileName, { type: 'text/plain' }), { mode: opts.mode ?? 'replace' });
    if (!res.ok) throw new Error(`import failed: ${res.error}`);
    mergeScriptIntoBible(useScreenplayStore.getState().document?.lines ?? []);
    lastTechRead = await (techReadInFlight() ?? Promise.resolve(null));
    return snap();
}

/** Plain words of a shot's linked lines (sourceLineIds), for reading a failure. */
export function shotWords(row: { sourceLineIds?: string[] }, lines: readonly ScreenplayLine[]): string {
    return (row.sourceLineIds ?? []).map((id) => lines.find((l) => l.id === id)?.text.trim() ?? `?${id}`).join(' / ');
}
