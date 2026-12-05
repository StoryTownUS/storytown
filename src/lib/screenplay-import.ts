/* ═══════════════════════════════════════════════════════════════
   Screenplay Import — ONE function, every door (docs/ad/script-import.md).

   Doors: the top-menu Import (AppHeader), the Write tab's own Import (ScreenplayEditor),
   the AD's importScreenplay (a dropped file AND a long paste held as "Pasted text"), and
   the AD's ingestDocument for a screenplay. All call importScreenplayFile.
   1. Read the script FIRST (PDF → the server's position-aware reader; FDX / Fountain / plain
      text → the text parsers; FDX is known by its content, not only its extension)
   2. Where it goes — explicit `mode`:
        'replace' = the open project's script is replaced (its id stays; one AD Ctrl+Z
                    brings the old one back: the script lives in project data)
        'new'     = a new project, named after the script
      No project open → always a new one.
   3. Name = the script's title (title page — a Fountain "Title:/Credit:/Author:/Draft date:" block is read off as
      the title page, never action lines — else the first scene heading's place) — never
      a paste name like "Pasted text" (H-RUN-9, H-RUN-53).
   4. Scenes + shots from the lines (materialize-scenes, the shot list's own action) and ONE
      shot count read from the result — the import line and the AD say that number.
   5. Stage note into the AD thread (mechanical, no AI spend). Navigation is the CALLER's choice.
   6. Step 2 (owner 2026-11-16): the ONE AI read (lib/technical-script) starts in the BACKGROUND — Story Bible
      descriptions + the technical script; the Bell says "Reading the script…" → done / failed. Nobody waits for it.
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayLine } from '@/lib/screenplay-model';

export type ScreenplayImportMode = 'replace' | 'new';

export interface ScreenplayImportOptions {
    /** Default: 'replace' into the open project (a fresh project when none is open). */
    mode?: ScreenplayImportMode;
}

export interface ScreenplayImportResult {
    ok: boolean;
    lineCount?: number;
    /** Scenes / shots of the script's scenes after the import — the ONE count every door reports. */
    sceneCount?: number;
    shotCount?: number;
    projectName?: string | null;
    projectId?: string | null;
    /** What really happened: the open project's script was replaced, or a new project was made. */
    mode?: ScreenplayImportMode;
    /** The script's own title (title page, else first heading's place, else the file name). */
    title?: string;
    /** Replace into a project the director already named, and the script's title page names it differently:
     *  the name was NOT changed — ask the director (keep the name, or take the script's title). */
    renameOffer?: string;
    /** Step 2: the AI script read was started in the background ('running'), or could not start (the reason). */
    techRead?: 'running' | string;
    error?: string;
}

/** A name nobody chose: placeholders, and the names a paste is held under ("Pasted text 2"). */
export function isUnchosenName(name: string | null | undefined): boolean {
    const n = (name ?? '').trim().toLowerCase();
    return !n || /^(script title|title|untitled( project| script)?|new project|screenplay|my script|pasted text( \d+)?)$/.test(n);
}

const HEADING_RE = /^\s*(?:INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.|EXT\.|EST\.)\s*/i;

/** "INT. ROSIE'S DINER - NIGHT" → "Rosie's Diner". */
export function placeOfHeading(heading: string): string {
    const place = heading.replace(HEADING_RE, '').split(/\s+[-–—]\s+/)[0].replace(/[.\s]+$/, '').trim();
    return place.toLowerCase().replace(/(^|[\s(/-])(\S)/g, (_, a: string, b: string) => a + b.toUpperCase());
}

/** The script's title from its own words: a Fountain `Title:` key or a plain title page
 *  ("THE LONG NIGHT" … "Written by …" before the first scene). '' when it has none. */
export function titleFromText(text: string): string {
    const head = text.replace(/\r/g, '').split('\n');
    const firstScene = head.findIndex((l) => HEADING_RE.test(l));
    const before = (firstScene < 0 ? head.slice(0, 15) : head.slice(0, firstScene)).map((l) => l.trim());
    const key = before.map((l) => l.match(/^title\s*:\s*(.*)$/i)).find(Boolean);
    if (key) {
        const at = before.findIndex((l) => /^title\s*:/i.test(l));
        const value = key[1].trim() || (before[at + 1] ?? '').trim();
        return value.replace(/^[_*]+|[_*]+$/g, '').trim();
    }
    if (before.some((l) => /^(written\s+)?by\b/i.test(l))) {
        return before.find((l) => l && !/^(written\s+)?by\b/i.test(l) && !/^fade in/i.test(l)) ?? '';
    }
    return '';
}

const TITLE_KEY = /^(title|credit|author|authors|written by|source|draft date|draft|date|contact|notes|copyright|revision)\s*:\s*(.*)$/i;

/** script-read-locks lock 6 (owner 2026-11-30, live "Title: Maya Test Author: StoryTown test" became shot 1A): a
 *  title-page line = BEFORE the first scene heading and starting with a title-page key (the SAME `TITLE_KEY` the
 *  importer cuts the title page with) or "Written by". Never sent to the script read, never a shot. */
export function titlePageLineIds(lines: readonly Pick<ScreenplayLine, 'id' | 'type' | 'text'>[]): Set<string> {
    const out = new Set<string>();
    for (const l of lines) {
        if (l.type === 'scene-heading' && l.text.trim()) break;
        if (TITLE_KEY.test(l.text.trim()) || /^written\s+by\b/i.test(l.text.trim())) out.add(l.id);
    }
    return out;
}
/** The screenplay without its title-page lines (what the script read is sent). */
export function withoutTitlePage<T extends Pick<ScreenplayLine, 'id' | 'type' | 'text'>>(lines: readonly T[]): T[] {
    const page = titlePageLineIds(lines);
    return page.size ? lines.filter((l) => !page.has(l.id)) : lines.slice();
}

/**
 * A Fountain title page ("Title: The Last Booth", "Credit:", "Author:", "Draft date:" … before the first blank line)
 * is the TITLE PAGE, never action lines. Returns its keys and the script text without it; no title page → `rest` is
 * the text unchanged. A key's value may continue on indented lines (Fountain spec).
 */
export function splitTitlePage(text: string): { keys: Record<string, string>; rest: string } {
    const lines = text.replace(/\r/g, '').split('\n');
    let i = 0;
    while (i < lines.length && !lines[i].trim()) i++;
    if (!TITLE_KEY.test(lines[i]?.trim() ?? '')) return { keys: {}, rest: text };
    const keys: Record<string, string> = {};
    let last = '';
    for (; i < lines.length && lines[i].trim(); i++) {
        const m = lines[i].trim().match(TITLE_KEY);
        if (m) { last = m[1].toLowerCase(); keys[last] = m[2].trim(); }
        else if (/^\s/.test(lines[i]) && last) keys[last] = [keys[last], lines[i].trim()].filter(Boolean).join(' ');
        else break; // a plain line right after the keys is the script, not the title page
    }
    for (const k of Object.keys(keys)) keys[k] = keys[k].replace(/^[_*]+|[_*]+$/g, '').trim();
    return { keys, rest: lines.slice(i).join('\n') };
}

/** Title page → else first scene heading's place → else the file name (never a paste name). */
export function scriptTitle(lines: readonly ScreenplayLine[], titlePageTitle: string | undefined, fileName: string): string {
    const page = (titlePageTitle ?? '').trim();
    if (page && !isUnchosenName(page)) return page;
    const heading = lines.find((l) => l.type === 'scene-heading' && l.text.trim());
    const place = heading ? placeOfHeading(heading.text) : '';
    if (place) return place;
    const base = fileName.replace(/\.[^.]+$/, '').trim();
    return isUnchosenName(base) ? 'Untitled script' : base;
}

/** The ONE place an imported file becomes screenplay lines — then cleaned once (PDF wraps rejoined, EPISODE/ACT
 *  titles = dividers): `cleanImportedLines`, every format. */
async function readLines(file: File): Promise<{ lines: ScreenplayLine[]; title: string; writtenBy?: string; titlePage?: boolean }> {
    const read = await readRawLines(file);
    const { cleanImportedLines, isPageMark } = await import('@/lib/screenplay-model');
    // KLOTHO-B: page marks ("2.", "2.2.", "(CONTINUED)") are never lines — left out, and said plainly
    const marks = (read.pageMarks ?? 0) + read.lines.filter((l) => isPageMark(l.text)).length;
    if (marks) {
        const { bell } = await import('@/stores/error-log-store');
        bell(`Left out ${marks} page number${marks === 1 ? '' : 's'} from the ${file.name.toLowerCase().endsWith('.pdf') ? 'PDF' : 'script'} (page marks are never script lines)`, 'info', undefined, 'Script import');
    }
    return { lines: cleanImportedLines(read.lines), title: read.title, ...(read.writtenBy ? { writtenBy: read.writtenBy } : {}), ...(read.titlePage !== undefined ? { titlePage: read.titlePage } : {}) };
}

async function readRawLines(file: File): Promise<{ lines: ScreenplayLine[]; title: string; writtenBy?: string; titlePage?: boolean; pageMarks?: number }> {
    const ext = file.name.split('.').pop()?.toLowerCase();
    const { nextLineId, parseFdxToLines, parseScreenplayTextToLines, detectScreenplayFormat, isPageMark } = await import('@/lib/screenplay-model');
    if (ext === 'pdf') {
        const formData = new FormData();
        formData.append('file', file);
        const res = await fetch('/api/extract-pdf-text', { method: 'POST', body: formData });
        if (!res.ok) {
            const errBody = await res.json().catch(() => ({ error: 'PDF extraction failed' }));
            throw new Error(errBody.error || 'PDF extraction failed');
        }
        const { lines: classified, titlePage, pageMarks } = await res.json();
        if (!classified?.length) throw new Error('No screenplay content found in PDF.');
        const lines = (classified as Array<{ type: string; text: string }>).map((cl) => ({
            id: nextLineId(), type: cl.type as ScreenplayLine['type'], text: cl.text,
        }));
        return { lines, title: titlePage?.title ?? '', writtenBy: titlePage?.writtenBy, titlePage: !!titlePage?.title, pageMarks: Number(pageMarks) || 0 };
    }
    const text = await file.text();
    if (ext === 'fdx' || detectScreenplayFormat(text) === 'fdx') return { lines: parseFdxToLines(text), title: '' };
    // The title page is read off FIRST, so "Title: The Last Booth" never lands as an action line.
    const page = splitTitlePage(text);
    const writtenBy = page.keys.author || page.keys.authors || undefined;
    // KLOTHO-B: page marks out BEFORE parsing (else "2." glues onto the action paragraph around it)
    const raw = page.rest.split('\n');
    const body = raw.filter((l) => !isPageMark(l));
    return { lines: parseScreenplayTextToLines(body.join('\n')), title: page.keys.title || titleFromText(page.rest), titlePage: !!page.keys.title, pageMarks: raw.length - body.length, ...(writtenBy ? { writtenBy } : {}) };
}

export async function importScreenplayFile(file: File, opts: ScreenplayImportOptions = {}): Promise<ScreenplayImportResult> {
    try {
        // 1. Read first: a file that isn't a script never makes an empty project.
        const read = await readLines(file);
        if (!read.lines.some((l) => l.text.trim())) throw new Error(`No screenplay text found in "${file.name}".`);
        const title = scriptTitle(read.lines, read.title, file.name);
        // AD-FIX F4 (KR-16): a title page whose title is a placeholder ("SCRIPT TITLE") is no title — the name then
        // comes from the first heading, and "the title page says …" would be the app's invention, never the writer's.
        const titlePage = !!read.titlePage && !isUnchosenName(read.title);

        const { useProjectStore } = await import('@/stores/project-store');
        const { useScreenplayStore } = await import('@/stores/screenplay-store');

        // 2. Where it goes — the caller's explicit choice.
        let renameOffer: string | undefined;
        const mode: ScreenplayImportMode = !useProjectStore.getState().project?.id || opts.mode === 'new' ? 'new' : 'replace';
        if (mode === 'new') {
            useProjectStore.getState().newProject(title);
        } else if (isUnchosenName(useProjectStore.getState().project?.name)) {
            // The script's own title names a project nobody named yet (the project id stays).
            useProjectStore.getState().updateProjectMeta({ name: title });
        } else if (titlePage && useProjectStore.getState().project?.name !== title) {
            // Owner 2026-11-11: a project the director already NAMED is never renamed on its own —
            // the AD ASKS whether to keep the name or take the script's title.
            renameOffer = title;
        }
        if (read.writtenBy) useProjectStore.getState().updateProjectMeta({ writtenBy: read.writtenBy });
        const projectId = useProjectStore.getState().project?.id ?? null;

        // Concept — the Writer's Room's key; its title is what an export file is named after.
        {
            const ps = useProjectStore.getState();
            const concept = ps.selectedConcept();
            if (!concept) {
                ps.addConcept({
                    id: 0, title, structureUsed: 'imported-screenplay', script: '', storySummary: '', shots: [],
                    captions: '', cta: '', disclaimer: '', screenplay: '',
                } as import('@/lib/types').GeneratedConcept);
                ps.setSelectedConceptId(0);
            } else if (titlePage || isUnchosenName(concept.title)) {
                ps.updateConcept(concept.id, { title });
            }
        }

        // 3. Land the lines, then READ THEM BACK: a replace that didn't replace is a loud failure.
        useScreenplayStore.getState().updateLines(read.lines, 'import');
        if (titlePage || isUnchosenName(useScreenplayStore.getState().document?.title)) useScreenplayStore.getState().setTitle(title);
        const landed = useScreenplayStore.getState().document?.lines ?? [];
        const words = (ls: readonly ScreenplayLine[]) => ls.map((l) => l.text.trim()).filter(Boolean).join('\n');
        if (words(landed) !== words(read.lines)) {
            return { ok: false, mode, projectId, title, projectName: useProjectStore.getState().project?.name ?? null,
                error: mode === 'replace'
                    ? 'The script in this project was NOT replaced — the Writer\'s Room still holds different words.'
                    : 'The script did not reach the new project\'s Writer\'s Room.' };
        }
        const lineCount = landed.length;

        // 4. Scenes + shots from the lines — the SAME action the shot list runs, with the SAME style
        //    (materialize-scenes defaults to the shot list's directing style), so the shot list never
        //    rebuilds them into a different number later. ONE count, read from the project.
        let sceneCount = 0;
        let shotCount = 0;
        try {
            const { materializeScenesFromScreenplay } = await import('@/lib/materialize-scenes');
            materializeScenesFromScreenplay(landed);
            ({ sceneCount, shotCount } = scriptCounts(useProjectStore.getState().project));
            if (sceneCount === 0) throw new Error('no scene was made');
        } catch (err) {
            const why = err instanceof Error ? err.message : String(err);
            return {
                ok: false, lineCount, mode, projectId, title,
                projectName: useProjectStore.getState().project?.name ?? null,
                error: `The screenplay was imported (${lineCount} lines) but its scenes and shots could not be made: ${why}`,
            };
        }

        const projectName = useProjectStore.getState().project?.name ?? title;
        // 5. Stage note into the AD thread — the app's own line, with the SAME counts the AD gets.
        const { useADConversationStore } = await import('@/stores/ad-conversation-store');
        useADConversationStore.getState().addTurn({ role: 'assistant', content: importLine({ mode, projectName, lineCount, sceneCount, shotCount }) });

        // 6. The AI read, in the background (its own Bell lines; a failure is red with "Try again").
        let techRead: string = 'running';
        try {
            (await import('@/lib/technical-script/run')).startTechScriptRead();
        } catch (err) {
            techRead = `the script read could not start: ${err instanceof Error ? err.message : String(err)}`;
            const { bell } = await import('@/stores/error-log-store');
            bell(`The script read could not start: ${err instanceof Error ? err.message : String(err)}. The shots from the script rules stay.`, 'error', undefined, 'Script read');
        }

        return { ok: true, lineCount, sceneCount, shotCount, projectName, projectId, mode, title, techRead, ...(renameOffer ? { renameOffer } : {}) };
    } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Screenplay import failed' };
    }
}

/** Scenes of the script (not loose canvas scenes) and the shots in them — read from the project. */
export function scriptCounts(p: Pick<import('@/lib/schema').Project, 'scenes' | 'shotRows'> | null | undefined): { sceneCount: number; shotCount: number } {
    const scenes = (p?.scenes ?? []).filter((s) => !s.loose);
    const ids = new Set(scenes.map((s) => s.id));
    return { sceneCount: scenes.length, shotCount: (p?.shotRows ?? []).filter((r) => ids.has(r.sceneId)).length };
}

/** The one line every door says about an import (the AD's result repeats it word for word). */
export function importLine(r: { mode: ScreenplayImportMode; projectName: string; lineCount: number; sceneCount: number; shotCount: number }): string {
    // KR-14: these are screenplay lines and the script rules' first shots — named so they never read as the technical
    // script's count (the AI read's "N technical lines + M titles → K shots" comes after and remakes the shots).
    const counts = `${r.lineCount} screenplay lines, ${r.sceneCount} scene${r.sceneCount === 1 ? '' : 's'}, ${r.shotCount} first-pass shot${r.shotCount === 1 ? '' : 's'} from the script rules`;
    return r.mode === 'replace'
        ? `Script replaced in project "${r.projectName}" (${counts}). It's in the Writer's Room.`
        : `Script imported as a new project "${r.projectName}" (${counts}). It's in the Writer's Room.`;
}
