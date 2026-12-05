// STORY BIBLE POLISH (owner 2026-11-20): LoRAs is a dock button (not a floating box over the zoom controls), its list opens
// in the app's Popover; the Cast summary is a one-line chip (full breakdown on hover) opening the same Popover look.
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: null, tier: 'free', proStorageGb: null, planKnown: true, tierError: null }) })); // plan read (planKnown) — else the list waits

import BibleDock from '@/components/bible/BibleDock';
import ProjectLorasDockButton from '@/components/bible/ProjectLorasPanel';
import { BackgroundCastView } from '@/components/bible/BackgroundCastPanel';

const noop = () => {};
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('LoRAs lives in the Bible dock', () => {
    it('the dock has a LoRAs button with the dock-button look', () => {
        const html = renderToStaticMarkup(<BibleDock onAddCharacter={noop} onAddLocation={noop} onAddProp={noop} onScreenplay={noop} screenplayOpen={false}
            onMoodBoard={noop} onDeepExtract={noop} deepExtractOpen={false} onGenerateAll={noop} generatingAll={false} totalCards={0} moodBoardHasRefs={false} />);
        expect(html).toMatch(/<button[^>]*class="bible-dock-mood-btn"[^>]*data-bible-loras=""/);
        expect(html).toContain('LoRAs');
        expect(html).not.toContain('data-bible-loras-panel'); // closed by default
    });
    it('open = the app popover with the list and the empty line', () => {
        const html = renderToStaticMarkup(<ProjectLorasDockButton defaultOpen />);
        expect(html).toContain('data-bible-loras-panel');
        expect(html).toContain('data-side="top"'); // above the dock
        expect(html).toContain('data-project-loras');
        expect(html).toContain('No LoRAs yet.');
        expect(html).toContain('data-lora-empty'); // owner 2026-11-20: one compact line, not the big empty picture
    });
    it('the floating box is gone from the canvas', () => {
        expect(read('src/components/bible/BibleStudio.tsx')).not.toMatch(/ProjectLorasPanel/);
    });
});

describe('Cast chip: one line, breakdown on hover, same popover', () => {
    const folders = { principal: [{ id: 'a', name: 'CONDUCTOR' }, { id: 'b', name: 'ORCHESTRA' }], supporting: [], background: [],
        voices: [{ id: 'v', name: 'Voice Over', kind: 'voice' }] } as never;
    it('folded: a short chip label, the full counts only in its title', () => {
        const html = renderToStaticMarkup(<BackgroundCastView groups={[]} folders={folders} onCreateGroup={noop} onAddSeats={noop} onFeature={noop} onUnfeature={noop} />);
        expect(html).toMatch(/class="bible-dock-mood-btn bible-cast-chip" title="Cast · 2 principal · 0 supporting · 0 background · 1 off screen"[^>]*>Cast · 2 · 1 off screen<\/button>/);
        expect(html).not.toContain('Principal · 2');
    });
    it('open: the groups as sections inside the popover', () => {
        const html = renderToStaticMarkup(<BackgroundCastView groups={[]} folders={folders} defaultOpen onCreateGroup={noop} onAddSeats={noop} onFeature={noop} onUnfeature={noop} />);
        expect(html).toContain('role="dialog"');
        for (const s of ['Principal · 2', 'Supporting · 0', 'Background · 0', 'Off screen · 1']) expect(html).toContain(s);
    });
    it('never wraps: the chip uses the dock-button class (white-space: nowrap) and a fixed height', () => {
        const css = read('src/styles/bible-studio.css');
        expect(css).toMatch(/\.bible-dock-mood-btn \{[^}]*white-space: nowrap/);
        expect(css).toMatch(/\.bible-cast-chip \{ height: 30px/);
    });
});
