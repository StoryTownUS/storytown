/* ═══════════════════════════════════════════════════════════════
   Screenplay import note lands in the AD thread (t_24e818c7, 2026-10-24)

   StoryChat was deleted, so the old `useAIChatStore.addMessage('develop', …)`
   written by the importer went nowhere (nothing renders that channel).
   `importScreenplayFile` now writes a VISIBLE assistant turn via the AD's
   own `useADConversationStore.addTurn`.

   Proves:
     - the note lands on the AD thread (ad-conversation-store), not ai-chat-store,
     - it is VISIBLE: role 'assistant', no `hidden`, no `step` — only such turns
       render in AssistantDirectorOverlay (hidden turns draw null),
     - the content carries the file name and the parsed line count,
     - nothing is written into the dead 'develop' chat channel.
   ═══════════════════════════════════════════════════════════════ */
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';

/* The non-PDF path only needs the text parsers + stores — no network. */
vi.mock('@/lib/screenplay-model', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/screenplay-model')>();
    return {
        ...actual,
        parseScreenplayTextToLines: () => [
            { id: 'l1', type: 'action', text: 'INT. ROOM - DAY' },
            { id: 'l2', type: 'dialogue', text: 'Hello.' },
        ],
    };
});

import { importScreenplayFile } from '@/lib/screenplay-import';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { useAIChatStore } from '@/stores/ai-chat-store';
import { useProjectStore } from '@/stores/project-store';

/* A `.txt` File — jsdom/Node 22 both provide File + Blob.text(). */
function txtFile(name: string, body = 'INT. ROOM - DAY\n\nHello.') {
    return new File([body], name, { type: 'text/plain' });
}

describe('importScreenplayFile → AD thread', () => {
    beforeEach(() => {
        useADConversationStore.setState({ turns: [] });
        // Prove the dead channel stays untouched.
        useAIChatStore.setState({ channels: {} } as never);
        useProjectStore.setState({ project: null, concepts: [], selectedConceptId: null } as never);
    });

    it('writes a visible assistant turn onto the AD thread', async () => {
        const res = await importScreenplayFile(txtFile('CoolScript.txt'));
        expect(res.ok).toBe(true);
        expect(res.lineCount).toBe(2);

        const turns = useADConversationStore.getState().turns;
        const note = turns.find((t) => typeof t.content === 'string' && t.content.includes('Script imported'));
        expect(note, 'import note must exist on the AD thread').toBeTruthy();
        expect(note!.role).toBe('assistant');
        // Visible: the overlay renders null for hidden turns and step lines for step turns.
        expect(note!.hidden ?? false).toBe(false);
        expect(note!.step ?? false).toBe(false);
        expect(note!.content).toContain('new project "CoolScript"'); // named after the script (file name: no title page, no heading)
        expect(note!.content).toContain('2 screenplay lines');
    });

    it('never writes into the dead develop chat channel', async () => {
        await importScreenplayFile(txtFile('CoolScript.txt'));
        const channels = (useAIChatStore.getState() as { channels?: Record<string, unknown> }).channels ?? {};
        expect(channels.develop).toBeUndefined();
    });
});
