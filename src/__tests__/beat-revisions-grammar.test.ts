/* Beat-revisions grammar — the assistant proposes rewrites in a fenced
   block; the app parses it, shows before/after, and applies only on the
   user's approval. These tests lock the parse + display-strip behavior. */

import { describe, it, expect } from 'vitest';
import { parseActionBlocks } from '@/lib/ai-chat/parse-action-blocks';

const strip = (content: string) => content
    .replace(/```beat-revisions[\s\S]*?```/g, '')
    .replace(/```beat-revisions[\s\S]*$/, '')
    .trim();

const REPLY = `Beat 7 is where the meaning has to click.

\`\`\`beat-revisions
[{ "order": 7, "after": "The symbols arrange themselves into her actual question." }]
\`\`\``;

describe('beat-revisions grammar', () => {
    it('parses a revision block out of a prose reply', () => {
        const blocks = parseActionBlocks<{ order: number; after: string }>(REPLY, 'beat-revisions');
        expect(blocks).toHaveLength(1);
        expect(blocks[0].order).toBe(7);
        expect(blocks[0].after).toContain('her actual question');
    });

    it('strips the block from displayed prose, keeps the prose', () => {
        const s = strip(REPLY);
        expect(s).not.toContain('beat-revisions');
        expect(s).toContain('Beat 7 is where the meaning has to click.');
    });

    it('strips an unclosed mid-stream block', () => {
        expect(strip('Thinking...\n```beat-revisions\n[{ "order": 7')).toBe('Thinking...');
    });

    it('parses multiple revisions in one block', () => {
        const multi = '```beat-revisions\n[{"order": 3, "after": "A"}, {"order": 4, "after": "B"}]\n```';
        expect(parseActionBlocks(multi, 'beat-revisions')).toHaveLength(2);
    });

    it('returns nothing for replies without a block (no false positives)', () => {
        expect(parseActionBlocks('Just talking about beats 3 and 4.', 'beat-revisions')).toHaveLength(0);
    });
});
