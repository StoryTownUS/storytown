/* ═══════════════════════════════════════════════════════════════
   AI Chat — Ingest Mode Router
   
   Routes document/file input through /api/extract-document and
   classifies the result into structured | partial | raw confidence
   tiers for the surface UI to handle.
   ═══════════════════════════════════════════════════════════════ */

import { offerFromBody, saySwitched } from '@/lib/llm/brain-offer';
import type { IngestInput, IngestResult } from './types';
import { classifyDocumentShape } from './shape-classifier';
import { getProviderConfig } from '@/lib/providerStore';
import { getLLMKeyBag, getSelectedBrain } from '@/lib/llm/llm-keys-client';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { recordUsageFromResponse } from '@/lib/fetchAI';

/* ─── Extract-Document API Response ─── */

export interface ExtractDocumentResponse {
    confidence: 'structured' | 'partial' | 'raw';
    projectName?: string;
    storyVision?: string;
    topic?: string;
    keywords?: string[];
    characters?: Array<{ name: string; role?: string; description?: string } | string>;
    locations?: Array<{ name: string; type?: string; description?: string } | string>;
    scenes?: Array<{
        heading: string;
        order: number;
        timeStartSec?: number;
        timeEndSec?: number;
        description?: string;
        shots?: Array<{
            action?: string;
            dialogue?: string;
            voiceover?: string;
            framing?: string;
            entity_refs?: string[];
        }>;
    }>;
    /** Raw text content — present when confidence is 'raw' */
    text?: string;
}

/**
 * Send input to the extract-document API and classify the result.
 *
 * @param input — file, text, or image to ingest
 * @returns IngestResult with confidence tier and extracted preview data
 */
/* ─── PDF → plain text (server-side, reuses extract-pdf-text's
       line machinery — no screenplay classification) ─── */
export async function extractPdfPlainText(file: File): Promise<string | null> {
    return (await extractPdfPlainTextWithPages(file))?.text ?? null;
}

/** Same as extractPdfPlainText, plus the page count (the AD says "Read … · 3 pages"). */
export async function extractPdfPlainTextWithPages(file: File): Promise<{ text: string; pages?: number } | null> {
    try {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('mode', 'plain');
        const res = await fetch('/api/extract-pdf-text', { method: 'POST', body: fd });
        if (!res.ok) return null;
        const data = await res.json();
        return typeof data.text === 'string' && data.text.length > 0
            ? { text: data.text, pages: typeof data.pages === 'number' ? data.pages : undefined }
            : null;
    } catch {
        return null;
    }
}

export async function ingestDocument<T = ExtractDocumentResponse>(
    input: IngestInput,
): Promise<IngestResult<T>> {
    try {
        /* ─── Traffic cop (HANDOFF §10b #1): get text, classify shape
           deterministically. Structured shapes never reach an LLM;
           only prose flows down to /api/extract-document. ─── */
        let docText: string | null = null;
        if (input.kind === 'text' && input.text) {
            docText = input.text;
        } else if (input.kind === 'file' && input.file) {
            const name = input.file.name.toLowerCase();
            if (name.endsWith('.pdf')) {
                docText = await extractPdfPlainText(input.file);
            } else if (name.endsWith('.txt') || name.endsWith('.md')) {
                docText = await input.file.text();
            }
        }

        if (docText) {
            const shape = classifyDocumentShape(docText);
            if (shape.shape !== 'prose') {
                // Deterministic lane — zero LLM spend. The surface UI
                // decides what to do with the recognized shape.
                return { confidence: 'structured', shape, rawText: docText };
            }
            // Prose PDF → continue down the treatment lane as text
            // (extract-document has no PDF support; text closes that gap).
            if (input.kind === 'file' && input.file?.name.toLowerCase().endsWith('.pdf')) {
                input = { kind: 'text', text: docText };
            }
        }

        const formData = new FormData();

        if (input.kind === 'file' && input.file) {
            formData.append('file', input.file);
        } else if (input.kind === 'text' && input.text) {
            // Wrap text in a Blob as a plain-text file
            const blob = new Blob([input.text], { type: 'text/plain' });
            formData.append('file', blob, 'pasted-text.txt');
        } else if (input.kind === 'image' && input.file) {
            formData.append('file', input.file);
        } else {
            return { confidence: 'raw', rawText: input.text || '' };
        }

        // Pass API key if available
        const openaiKey = getProviderConfig().openaiKey;
        if (openaiKey) formData.append('openaiKey', openaiKey);
        // Append multi-provider LLM key bag
        const keyBag = getLLMKeyBag();
        formData.append('llmKeys', JSON.stringify(keyBag));
        const brain = getSelectedBrain();
        if (brain) formData.append('brain', brain);

        const auth = await getAuthHeaders();
        const res = await fetch('/api/extract-document', {
            method: 'POST',
            headers: auth.Authorization ? { Authorization: auth.Authorization } : {},
            body: formData,
        });

        if (!res.ok) {
            console.warn('[ai-chat/ingest] Extract API error:', res.status);
            // ai-switch-offer: no brain can read it → the pop-up ([Use X] switches the brain; send the document again).
            // ponytail: no auto re-run — the result goes back to the caller that is already showing the raw text.
            offerFromBody(await res.json().catch(() => ({})), 'The document could not be read');
            return {
                confidence: 'raw',
                rawText: input.text || `[Upload failed: ${res.status}]`,
            };
        }

        const data: ExtractDocumentResponse = await res.json();
        recordUsageFromResponse(data as unknown as Record<string, unknown>);
        saySwitched(data); // MONEY-GRID: this paid read was recorded nowhere

        // Route based on confidence tier
        if (data.confidence === 'structured' && data.scenes && data.scenes.length > 0) {
            return {
                confidence: 'structured',
                preview: data as unknown as T,
            };
        }

        if (data.confidence === 'partial' || data.projectName || data.storyVision || data.topic) {
            return {
                confidence: 'partial',
                preview: data as unknown as T,
                // The document's own words — the treatment door lands these
                // verbatim (never rewritten by the LLM)
                rawText: docText || data.text || undefined,
            };
        }

        // Fallback: raw
        return {
            confidence: 'raw',
            rawText: data.text || data.storyVision || data.topic || '',
            preview: data as unknown as T,
        };
    } catch (err) {
        console.error('[ai-chat/ingest] Error:', err);
        return {
            confidence: 'raw',
            rawText: input.text || '[Ingest failed]',
        };
    }
}
