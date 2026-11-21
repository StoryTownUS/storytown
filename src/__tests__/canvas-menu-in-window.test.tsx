// @vitest-environment jsdom
/* Canvas right-click menu + group frame polish (owner 2026-11-09, live screenshots):
   - the menu is always fully inside the window (opens upward / leftward, capped + scrolls when taller);
   - "Group Region" is gone from the menu (Group Selected stays);
   - the group frame says "3 cards" and "Name this group". */
import { describe, it, expect } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import GraphContextMenu, { fitMenuInWindow } from '@/components/vpb/GraphContextMenu';
import MuybridgeGroupNode from '@/components/vpb/MuybridgeGroupNode';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('fitMenuInWindow', () => {
    it('fits → opens at the click', () => {
        expect(fitMenuInWindow(100, 100, 200, 300, 1200, 800)).toEqual({ left: 100, top: 100 });
    });
    it('too low → opens upward from the click; too far right → opens to the left', () => {
        expect(fitMenuInWindow(1100, 700, 200, 300, 1200, 800)).toEqual({ left: 900, top: 400 });
    });
    it('no room either way → pinned inside the edge', () => {
        expect(fitMenuInWindow(100, 200, 200, 500, 1200, 600)).toEqual({ left: 100, top: 8 });
    });
    it('taller than the window → capped and scrolls, top at the edge', () => {
        expect(fitMenuInWindow(100, 500, 200, 2000, 1200, 800)).toEqual({ left: 100, top: 8, maxHeight: 784 });
    });
});

describe('the canvas Add menu', () => {
    it('has no "Group Region", keeps "Group Selected", and stays inside the window', async () => {
        const host = document.createElement('div'); document.body.appendChild(host);
        const noop = () => {};
        await act(async () => {
            createRoot(host).render(<GraphContextMenu menu={{ x: 5000, y: 5000, flowX: 0, flowY: 0 }} selectedCount={3} onGroupSelected={noop}
                onAddOutput={noop} onAddPrompt={noop} onAddSticky={noop} onAddEmotion={noop} onAddFx={noop} onAddTransition={noop} onClose={noop} />);
        });
        const labels = [...document.querySelectorAll('button')].map(b => b.textContent?.trim());
        expect(labels).not.toContain('Group Region');
        expect(labels).toContain('Group Selected (3)');
        const box = document.querySelector('.muybridge-context-menu') as HTMLElement;
        expect(parseFloat(box.style.left)).toBeLessThanOrEqual(window.innerWidth);
        expect(parseFloat(box.style.top)).toBeLessThanOrEqual(window.innerHeight);
    });
});

describe('the group frame words', () => {
    it('"3 cards" (even on an old save that stored "3 nodes") and "Name this group"', async () => {
        const host = document.createElement('div'); document.body.appendChild(host);
        const data = { label: '', width: 300, height: 200, childNodeIds: ['a', 'b', 'c'], badgeText: '3 nodes' };
        const Node = MuybridgeGroupNode as unknown as React.FC<Record<string, unknown>>;
        await act(async () => { createRoot(host).render(<ReactFlowProvider><Node id="g1" data={data} /></ReactFlowProvider>); });
        expect(host.querySelector('.muybridge-group-badge')?.textContent).toBe('3 cards');
        expect((host.querySelector('input') as HTMLInputElement).placeholder).toBe('Name this group');
        await act(async () => { createRoot(host).render(<ReactFlowProvider><Node id="g1" data={{ ...data, collapsed: true }} /></ReactFlowProvider>); });
        expect(host.querySelector('.muybridge-group-chip__badge')?.textContent?.trim()).toBe('3 cards');
    });
});
