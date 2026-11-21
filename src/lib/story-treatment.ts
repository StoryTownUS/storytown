/* ═══════════════════════════════════════════════════════════════
   story-treatment — build + land a treatment (Hole 16, 2026-10-23)

   The retired old centre chat (src/components/StoryChat.tsx, no longer
   rendered) was the only place that turned pasted prose into a treatment
   spine. Its last two tools move to the AD, and the WORK moves here so
   both call ONE implementation, never a copy:

     buildTreatmentProposal(text?) → what the card/AD shows BEFORE landing
                                     (the LLM's vision + matched vs new entities)
     landTreatment(proposal)       → the write itself, the SAME door
                                     StoryChat's handleLandTreatment used

   The write is deliberately split in two:
     1. `applyTreatmentExtraction(extraction)` — set the 'develop'
        extraction, run the app's own `developCommitHandler`, clear the
        extraction. React-free: it reads/writes the stores directly, so
        the AD tool (headless) and any future UI call ONE function.
     2. the old chat's `aiChat.commit()` is only that same handler wired
        to React state — the AD does not need React to land a treatment.

   House laws:
     - Loud errors: a failed commit returns ok:false with the real
       reason; the extraction is ALWAYS cleared in a finally, so a
       failure never leaves a half-set extraction behind.
     - Identity by id: matched entities are resolved to a real Bible id
       (`matchId`), never by array position.
     - ONE ACTION, TWO DOORS: the fields set here are the SAME fields
       StoryChat's handleLandTreatment set (kind:'treatment',
       storyVision, treatmentText, newCharacters, newLocations).
   ═══════════════════════════════════════════════════════════════ */

import { useAIChatStore } from '@/stores/ai-chat-store';
import { useProjectStore } from '@/stores/project-store';
import { useWritingStore } from '@/stores/story-store';
import { looksLikeSameName } from '@/lib/ai-chat/visual-bible-mapper';
import { ingestDocument, type ExtractDocumentResponse } from '@/lib/ai-chat/ingest';
import {
    developCommitHandler,
    type TreatmentCommitExtraction,
} from '@/lib/ai-chat/handlers/develop-commit';

/** An existing Bible entity the document's name resolved to. */
export interface TreatmentMatch {
    /** The name AS WRITTEN in the document. */
    doc: string;
    /** The name of the Bible entity it matched. */
    match: string;
    type: string;
}

/** What the director rules on before anything lands (the treatment card's data). */
export interface TreatmentProposal {
    /** File name (or 'pasted text') the document came from — for the toast/read-back. */
    fileName: string;
    /** The LLM-proposed story vision / logline (the document's prose is NOT rewritten). */
    vision: string;
    /** The document's own words — what actually lands as the treatment section. */
    text: string;
    /** Document names that matched an existing Bible entity (shown, never re-created). */
    matched: TreatmentMatch[];
    /** Names with no Bible match → become new characters when approved. */
    newCharacters: string[];
    /** Names with no Bible match → become new locations when approved. */
    newLocations: string[];
    /** How many beats the project already has (merge awareness). */
    existingBeats: number;
}

/** Pull a plain name out of either a legacy string or an enriched entity object. */
function nameOf(raw: string | { name: string }): string {
    return typeof raw === 'string' ? raw : raw.name;
}

/**
 * Split document names into "already in the Bible" (matched) vs "new".
 * Case-fuzzy via the SAME `looksLikeSameName` the visual-bible mapper uses,
 * so a document's "KESTREL" matches the Bible's existing "Kestrel".
 */
function splitByMatch(
    docNames: string[],
    type: 'character' | 'location',
    entities: Array<{ id: string; name: string; type: string }>,
    matched: TreatmentMatch[],
): string[] {
    const fresh: string[] = [];
    for (const n of docNames) {
        const m = entities.find((e) => e.type === type && looksLikeSameName(e.name, n));
        if (m) matched.push({ doc: n, match: m.name, type });
        else fresh.push(n);
    }
    return fresh;
}

/**
 * Build the treatment proposal from a preview + the document's own text.
 *
 * Pure with respect to the document: the prose in `text` is carried
 * through UNCHANGED (the treatment section lands word-for-word). The
 * `preview` is the LLM's read — its vision and entity names — which the
 * director approves or discards.
 *
 * This is the same computation StoryChat.buildTreatmentFromPreview did
 * inline; it lives here so the AD proposes from the SAME rule.
 */
export function buildTreatmentProposal(
    preview: ExtractDocumentResponse,
    text: string,
    fileName = 'pasted text',
): TreatmentProposal {
    const project = useProjectStore.getState().project;
    const entities = (project?.bibleEntities ?? []).map((e) => ({
        id: e.id,
        name: e.name,
        type: String(e.type),
    }));

    const matched: TreatmentMatch[] = [];
    const docChars = (preview.characters ?? []).map(nameOf).filter(Boolean);
    const docLocs = (preview.locations ?? []).map(nameOf).filter(Boolean);
    const newCharacters = splitByMatch(docChars, 'character', entities, matched);
    const newLocations = splitByMatch(docLocs, 'location', entities, matched);

    if (project?.id) useWritingStore.getState().loadForProject(project.id);
    const existingBeats = useWritingStore.getState().document?.beats?.length ?? 0;

    return {
        fileName,
        vision: preview.storyVision || preview.topic || '',
        text,
        matched,
        newCharacters,
        newLocations,
        existingBeats,
    };
}

/**
 * Land an approved treatment through the app's OWN commit door.
 *
 * React-free: sets the 'develop' extraction, runs `developCommitHandler`,
 * and clears the extraction even when the commit fails (never leaves a
 * stale extraction). The caller (the AD tool, or the old chat's
 * handleLandTreatment) passes a proposal that already carries the
 * document's words.
 *
 * Returns `{ ok, toast?/reason }` — the caller surfaces a failure loudly.
 */
export async function applyTreatmentExtraction(
    proposal: Pick<TreatmentProposal, 'vision' | 'text' | 'newCharacters' | 'newLocations'>,
): Promise<{ ok: boolean; toast?: string; reason?: string }> {
    const extraction: TreatmentCommitExtraction = {
        kind: 'treatment',
        storyVision: proposal.vision || undefined,
        treatmentText: proposal.text,
        newCharacters: proposal.newCharacters,
        newLocations: proposal.newLocations,
    };
    useAIChatStore.getState().setExtraction('develop', extraction);
    try {
        const result = await developCommitHandler({ extraction, surface: 'develop' });
        if (!result.ok) {
            return { ok: false, reason: result.reason || 'The treatment did not land.' };
        }
        return { ok: true, toast: result.toast };
    } catch (err) {
        return {
            ok: false,
            reason: err instanceof Error ? err.message : 'The treatment did not land.',
        };
    } finally {
        // Always clear — a failed commit must not leave the extraction set.
        useAIChatStore.getState().setExtraction('develop', null);
    }
}

/**
 * The whole prose → treatment door in one call: ingest the text through
 * the app's existing router (deterministic shape first, prose to the LLM),
 * then build the proposal.
 *
 * Use this when you have the document as text (the AD tool's path). A
 * caller holding a File should ingest it itself (the file may be a PDF),
 * then call `buildTreatmentProposal` with the raw text.
 *
 * Returns the proposal plus what the router saw — `structured` means the
 * document is NOT prose (a screenplay / beat sheet) and should be handled
 * by its own door instead of the treatment lane.
 */
export async function proposeTreatmentFromText(
    text: string,
    fileName = 'pasted text',
): Promise<
    | { kind: 'treatment'; proposal: TreatmentProposal }
    | { kind: 'not-prose'; shape: string; preview?: ExtractDocumentResponse }
> {
    const result = await ingestDocument<ExtractDocumentResponse>({ kind: 'text', text });
    const preview = result.preview as ExtractDocumentResponse | undefined;

    // Structured (real scenes) or a recognized shape → NOT the treatment lane.
    if (result.confidence === 'structured' && preview?.scenes?.length) {
        return { kind: 'not-prose', shape: 'screenplay', preview };
    }
    if (result.shape && result.shape.shape !== 'prose') {
        return { kind: 'not-prose', shape: result.shape.shape };
    }

    const docText = text || result.rawText || '';
    const safePreview: ExtractDocumentResponse = preview ?? { confidence: 'raw' };
    return { kind: 'treatment', proposal: buildTreatmentProposal(safePreview, docText, fileName) };
}
