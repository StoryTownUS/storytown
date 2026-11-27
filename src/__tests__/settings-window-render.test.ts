/**
 * Settings window (Job 48) — render smoke test without a browser (react-dom/server).
 * Proves the new pieces render the approved-mockup text: Fold switch beside the name and
 * folded when off, key lines added-first with "Show all", honest statuses.
 */
import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Fold from '@/components/settings/Fold';
import KeyLines from '@/components/settings/KeyLines';
import { groupManifestsByOrg, type OrgGroup } from '@/components/settings/OrgCard';
import { PROVIDERS } from '@/lib/studio-bridge/registry';

const h = React.createElement;

describe('Fold', () => {
    it('switch sits next to the name; OFF = folded away (no body)', () => {
        const html = renderToStaticMarkup(h(Fold, { name: 'Run your own server', meta: 'ComfyUI · Off', on: false, onToggle: () => {}, defaultOpen: true }, h('p', null, 'BODY')));
        expect(html).toContain('Run your own server');
        expect(html).toMatch(/stw-nm">Run your own server<\/span><button[^>]*role="switch"[^>]*aria-checked="false"/);
        expect(html).not.toContain('BODY');
        expect(html).toContain('aria-expanded="false"');
    });
    it('ON + defaultOpen shows the body; plain fold is closed by default', () => {
        expect(renderToStaticMarkup(h(Fold, { name: 'X', on: true, onToggle: () => {}, defaultOpen: true }, h('p', null, 'BODY')))).toContain('BODY');
        expect(renderToStaticMarkup(h(Fold, { name: 'By provider' }, h('p', null, 'BODY')))).not.toContain('BODY');
    });
});

describe('KeyLines', () => {
    const groups = groupManifestsByOrg(PROVIDERS);
    const live = groups.filter(g => !g.comingSoon);
    const KEY = 'sk-test-abcdefgh1234WXYZ';
    // the 3rd live provider has a key → it must come FIRST
    const keyed = live[2];
    const keyFor = (g: OrgGroup) => (g.organization === keyed.organization ? KEY : undefined);
    const html = renderToStaticMarkup(h(KeyLines, { groups, keyFor, fieldFor: (g: OrgGroup) => g.envVar, onSaveKey: () => true }));

    it('added key first, says Added (never-checked), with Change', () => {
        const first = html.match(/data-testid="key-line-([^"]+)"/);
        expect(first?.[1]).toBe(keyed.organization);
        expect(html).toContain('Added · ••••WXYZ');
        expect(html).toContain('>Change<');
        expect(html).not.toContain(KEY);
    });
    it('the rest say Not added with Get key, and most hide behind Show all', () => {
        expect(html).toContain('Not added');
        expect(html).toContain('Get key ↗');
        expect(html).toContain('Show all');
        const shown = (html.match(/data-testid="key-line-/g) || []).length;
        expect(shown).toBeLessThan(live.length);
        expect(html).toMatch(new RegExp(`\\+ ${groups.length - shown} more`));
    });
    it('shows plain capability words, not ids', () => {
        expect(html).toMatch(/<small>(Pictures|Video|Writing|Voice)/);
        expect(html).not.toContain('text-to-image');
    });
});
