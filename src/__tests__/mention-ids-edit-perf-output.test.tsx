/* @mentions by id in the Edit card, Perf Reimagine and the Output node (job 3) + New picture shows no price (job 4)
   + RoomDrawing gives every list child a key (job 5).
   (a) a saved link { id, text } still resolves after the entry is renamed — the Output node's run (mentionWords with
       the node's own data.mentions) and the cards' run (runModifier → mentionReferenceImages with params.mentions)
   (b) runModifier hands the card's saved links to the ONE resolver (Edit / Perf Reimagine save them as params.mentions)
   (c) the New picture window (NewPictureTool → ImageEditor → ImageEditLightbox) carries no price
   (d) RoomDrawing's scale bar renders with no React "unique key" warning */

import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { BibleEntity } from '@/lib/schema';

const spy = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock('@/lib/bible-mentions', async (orig) => {
    const real = await orig<typeof import('@/lib/bible-mentions')>();
    return {
        ...real,
        mentionReferenceImages: async (...args: unknown[]) => {
            spy.calls.push(args);
            const [text, links] = args as [string, import('@/lib/bible-mentions').MentionLink[] | undefined];
            return { words: real.mentionWords(text, links, [sal('Salvatore')]), refs: [], warnings: [] };
        },
    };
});
vi.mock('@/hooks/use-app-toast', () => ({ appToast: { warning: () => {}, error: () => {}, success: () => {} } }));

import { mentionWords, mentionsIn, type MentionLink } from '@/lib/bible-mentions';

function sal(name: string): BibleEntity {
    return { id: 'be-sal', type: 'character', name, physicalDescription: '', createdAt: 0, updatedAt: 0 } as unknown as BibleEntity;
}

describe('rename follows a saved @ pick (by id, not name)', () => {
    const links: MentionLink[] = [{ id: 'be-sal', text: 'Sal' }];

    it('Output node: the words resolve to the NEW name through the node\'s saved links', () => {
        const out = mentionWords('@Sal walks in', links, [sal('Salvatore')]);
        expect(out).toContain('Salvatore');
        expect(out).not.toContain('@');
        // without the saved link the old name names nothing — the bug this fixes
        expect(mentionsIn('@Sal walks in', undefined, [sal('Salvatore')]).missing).toEqual(['sal']);
    });

    it('Edit / Perf Reimagine: runModifier passes the card\'s saved links to the resolver', async () => {
        const { runModifier } = await import('@/components/vpb/run-modifier');
        const tool = { key: 'no-such-tool', runState: 'client' } as unknown as Parameters<typeof runModifier>[0];
        await runModifier(tool, { imageUrl: 'x' } as never, { prompt: '@Sal smiles', mentions: links }).catch(() => {});
        expect(spy.calls.at(-1)).toEqual(['@Sal smiles', links]);
    });
});

describe('New picture window: no price (cost lives in Settings → Usage)', () => {
    it('NewPictureTool and the editor it opens show no price', () => {
        for (const f of ['src/components/vpb/NewPictureTool.tsx', 'src/components/ImageEditor.tsx', 'src/components/ImageEditLightbox.tsx']) {
            const src = fs.readFileSync(path.join(process.cwd(), f), 'utf8');
            expect(src, f).not.toMatch(/costMin|costUsd|estimatedCost|costEstimator|videoCostUsd|formatUsd/);
        }
    });
});

describe('RoomDrawing: every list child has a key', () => {
    it('renders the scale bar with no "unique key" warning', async () => {
        const { default: RoomDrawing } = await import('@/components/coverage/RoomDrawing');
        const { defaultFloorPlan } = await import('@/lib/coverage');
        const plan = { ...defaultFloorPlan({ id: 's', heading: 'INT. ROOM - DAY' }, { widthM: 5, depthM: 10 }), openings: [], pieces: [] };
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        renderToStaticMarkup(<svg><RoomDrawing plan={plan} coverage={{}} turn={0} k={1} /></svg>);
        const keyWarnings = err.mock.calls.filter(c => String(c[0]).includes('unique "key"'));
        err.mockRestore();
        expect(keyWarnings).toEqual([]);
    });
});
