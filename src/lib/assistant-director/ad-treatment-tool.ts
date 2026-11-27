/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the "land a treatment" door (Hole 16, 2026-10-23)
   ───────────────────────────────────────────────────────────────
   ONE ACTION, TWO DOORS. The retired old centre chat (StoryChat.tsx,
   no longer rendered) had a "land a treatment" path: paste prose → the
   LLM proposes a story vision + which names are new → the director
   approves on a card → `aiChat.commit()` writes it. That is the last
   tool of that chat the AD did not have.

   This is the AD's door. It is a WRITE, so it is `costly` — the SAME
   ask-first gate every other AD write uses (costly is the class for
   money/GPU OR any write the director must approve). The gate shows the
   approval card BEFORE `run` is ever called, so the treatment lands ONLY
   after the director says yes.

     landTreatment({text, fileName?}) →
        proposeTreatmentFromText()  (@/lib/story-treatment)
        → applyTreatmentExtraction() (the SAME commit door StoryChat used)

   House laws:
     - Loud errors: a non-prose document, an empty land, or a failed
       commit all return `{ ok: false, message }` — never a silent success.
     - Reversible-by-hand: the toast names what landed so the director can
       undo it in the story document; the write itself appends a treatment
       section (the app's own treatment commit semantics).
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool } from './ad-types';
import { useProjectStore } from '@/stores/project-store';
import { proposeTreatmentFromText, applyTreatmentExtraction } from '@/lib/story-treatment';

/** The open project's id, or a plain refusal when none is open (identity by id). */
function requireProject(): string | null {
    return useProjectStore.getState().project?.id ?? null;
}

/** The plain-language approval question — what lands, in film-crew words. */
function ask(args: Record<string, unknown>): string {
    const text = String(args.text ?? '').trim();
    const fileName = args.fileName ? String(args.fileName) : 'your document';
    const words = text ? text.split(/\s+/).length : 0;
    return (
        `Land "${fileName}" as this film's treatment — ${words} words of your own text, word-for-word, ` +
        `plus the story vision and any new characters/locations the read proposed? ` +
        `This appends a treatment section to your story document. Go ahead?`
    );
}

export const landTreatment: ADTool = {
    key: 'landTreatment',
    area: 'story',
    label: 'Land a treatment',
    description:
        'Turn a pasted prose TREATMENT into this film\'s story spine: the document\'s own words land as a ' +
        'treatment section (never rewritten), the read\'s story vision is appended to the story vision, and ' +
        'any characters/locations not already in the Bible are created. This is the SAME "land the treatment" ' +
        'the old chat had. It is a WRITE, so it is ask-first gated — it lands ONLY after the director approves ' +
        'on the card. Refuses loudly if the text is not prose (a screenplay or beat sheet has its own door). ' +
        'Requires an open project. Put the full document text in `text`.',
    classification: 'costly',
    menu: { group: 'Bring in', label: 'Land a treatment', icon: 'file', order: 4 },
    params: [
        { id: 'text', type: 'string', required: true, description: 'The full treatment prose to land, word-for-word.' },
        { id: 'fileName', type: 'string', required: false, description: 'A name for the document (shown on the card and in the read-back). Default "pasted text".' },
    ],
    ask,
    run: async (args) => {
        const text = String(args.text ?? '').trim();
        if (text.length < 20) {
            return { ok: false, message: 'Give me the treatment text — the prose you want to land as this film\'s spine.' };
        }
        const fileName = args.fileName ? String(args.fileName).trim() : 'pasted text';

        const projectId = requireProject();
        if (!projectId) return { ok: false, message: 'No active project — open or create a project first.' };

        // Prose lane only — a screenplay/beat sheet is a different document shape.
        let proposed;
        try {
            proposed = await proposeTreatmentFromText(text, fileName);
        } catch (err) {
            return {
                ok: false,
                message: err instanceof Error ? err.message : 'I could not read that document.',
            };
        }

        if (proposed.kind === 'not-prose') {
            return {
                ok: false,
                message:
                    `"${fileName}" reads as a ${proposed.shape}, not prose — that has its own door. ` +
                    `Use importScreenplay for a screenplay or ingestDocument for a structured document.`,
            };
        }

        const { proposal } = proposed;
        const landed = await applyTreatmentExtraction(proposal);
        if (!landed.ok) {
            // Loud: the real reason, never a green success that wrote nothing.
            return { ok: false, message: landed.reason || 'The treatment did not land.' };
        }

        const parts = [
            `Landed "${fileName}" as a treatment`,
            proposal.vision ? 'story vision updated' : '',
            proposal.newCharacters.length + proposal.newLocations.length
                ? `${proposal.newCharacters.length + proposal.newLocations.length} new Bible ${
                      proposal.newCharacters.length + proposal.newLocations.length === 1 ? 'entity' : 'entities'
                  }`
                : '',
        ].filter(Boolean);

        return {
            ok: true,
            message: `${parts.join(' — ')}. It is in your story document; you can edit or delete it there.`,
            data: {
                fileName,
                scenario: 'treatment',
                matched: proposal.matched,
                newCharacters: proposal.newCharacters,
                newLocations: proposal.newLocations,
                visionSet: !!proposal.vision,
            },
        };
    },
};
