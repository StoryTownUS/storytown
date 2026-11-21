/**
 * AD-T5 — a file pasted, dropped or attached in the AD chat is a real IMPORT door.
 *
 * The kind comes from the file's first bytes + MIME (`sniffFileKind`), never from reading it as text
 * (the live bug: storyi-logo.png went to the text reader as "a long document" and the Bin stayed empty).
 *   picture / clip / sound → `importFileToBin` (@/lib/bin-import) — the SAME function as the Bin's Import
 *                            button — then the app line "Added to the Bin: <name>" + a short note for the AD
 *                            (Bin id + name + kind, never the bytes).
 *   pdf / text (fountain, fdx, txt, md) → today's document reader (the caller's `readDocument`).
 *   timeline (xml, fcpxml, aaf) → the editor's Import Timeline (the caller's `importTimeline`).
 *   anything else → loud: "I can't read <TYPE> files yet."
 * React-free; the panel wires the io (AssistantDirectorOverlay `handleFile`).
 */

import { sniffFileKind, readFileHead, cantReadLine, type FileKind } from '@/lib/file-kind';
import type { BinImportResult, BinImportRole } from '@/lib/bin-import';
import { studioNote } from './ad-loop';
import type { ADTurn } from '@/stores/ad-conversation-store';
import { DIRECT_RUN_MARK } from './ad-honesty';
import type { ADToolResult } from './ad-types';

/** The name on the AD's receipt for a chat import (not a registry tool: the APP ran it, not the AD). */
export const IMPORT_NOTE_TOOL = 'importToBin';

export type FileDoorRoad = 'bin' | 'document' | 'timeline' | 'cant-read' | 'failed';

/** What the AD's "+" file picker offers: documents, edits, AND pictures/clips/sounds (AD-T5). */
export const AD_FILE_ACCEPT = '.pdf,.txt,.md,.fountain,.fdx,.xml,.fcpxml,text/*,image/*,video/*,audio/*';

export interface FileDoorIO {
    /** Defaults to `importFileToBin` — the Bin button's own function. Injected only by tests. */
    importToBin?: (file: File, role: BinImportRole) => Promise<BinImportResult>;
    /** The app line + the AD's note after a media import. */
    addedToBin: (r: BinImportResult) => void;
    readDocument: (file: File, kind: 'pdf' | 'text') => Promise<void>;
    importTimeline: (file: File) => Promise<void>;
    /** A loud line in the chat (the app's words, red): a type we can't read, or an import that failed. */
    problem: (file: File, line: string) => void;
}

export interface FileDoorOutcome {
    road: FileDoorRoad;
    kind: FileKind;
    result?: BinImportResult;
    line?: string;
}

/** The Bin word for a role, as the director sees it. */
export function binKindWord(role: BinImportRole): 'still' | 'clip' | 'sound' {
    return role === 'video' ? 'clip' : role === 'audio' ? 'sound' : 'still';
}

/** The app-printed line after a media import. */
export function addedToBinLine(r: BinImportResult): string {
    return `Added to the Bin: ${r.label}`;
}

/** What the AD is told (the hidden note's data): id + name + kind, so it can use the file next. */
export function binImportNoteData(r: BinImportResult): Record<string, string> {
    return {
        binAssetId: r.binAssetId,
        mediaKey: r.mediaKey,
        name: r.label,
        kind: binKindWord(r.role),
        note: `The director put this ${binKindWord(r.role)} in the Bin from the chat. Use it by its Bin id (listBin shows it).`,
    };
}

/** The thread turns after a media import: the director's 📎 line, the APP's result line, the AD's
 *  receipt (a direct run, so its next words are checked against it — ad-honesty). */
export function addedToBinTurns(r: BinImportResult): ADTurn[] {
    const res: ADToolResult = { ok: true, message: addedToBinLine(r), data: binImportNoteData(r) };
    return [
        { role: 'user', content: `📎 ${r.label}` },
        { role: 'assistant', content: '', action: { message: res.message, ok: true } },
        { role: 'user', hidden: true, content: studioNote(IMPORT_NOTE_TOOL, res) + DIRECT_RUN_MARK },
    ];
}

/** The thread turns for a file the app could not take: the 📎 line + a red app line (no AI words). */
export function fileProblemTurns(name: string, line: string): ADTurn[] {
    return [
        { role: 'user', content: `📎 ${name}` },
        { role: 'assistant', content: '', action: { message: line, ok: false } },
    ];
}

export async function takeFileDoor(file: File, io: FileDoorIO): Promise<FileDoorOutcome> {
    const head = await readFileHead(file);
    const kind = sniffFileKind(head, file.type || '', file.name || '');
    if (kind === 'image' || kind === 'video' || kind === 'audio') {
        const importToBin = io.importToBin ?? (async (f: File, role: BinImportRole) => {
            const { importFileToBin } = await import('@/lib/bin-import');
            return importFileToBin(f, { role });
        });
        try {
            const result = await importToBin(file, kind);
            io.addedToBin(result);
            return { road: 'bin', kind, result };
        } catch (err) {
            const line = `Couldn't add “${file.name}” to the Bin: ${err instanceof Error ? err.message : String(err)}`;
            io.problem(file, line);
            return { road: 'failed', kind, line };
        }
    }
    if (kind === 'timeline') { await io.importTimeline(file); return { road: 'timeline', kind }; }
    if (kind === 'pdf' || kind === 'text') { await io.readDocument(file, kind); return { road: 'document', kind }; }
    const line = cantReadLine(file.name || '', file.type || '');
    io.problem(file, line);
    return { road: 'cant-read', kind, line };
}
