// @vitest-environment jsdom
/* Job 26: storyboard shot card clean-up.
   - the shot name shows in the heading and an edit saves (ShotCardName → the card's commitName = old box save)
   - Blocking / Sent / Ingredients / Prompt Composer / Prompt sent are folded (closed) by default, remembered per card,
     and a loud warning stays visible on the folded row
   - no "Ask the AD" button on the card
   - Size · Angle · Lens on the card = the Coverage camera: same rows, same setShotCamera action */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const setShotCamera = vi.fn();
vi.mock('@/components/coverage/camera-actions', () => ({ setShotCamera: (...a: unknown[]) => setShotCamera(...a) }));
const toastError = vi.fn();
vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: (...a: unknown[]) => toastError(...a), info: vi.fn(), warning: vi.fn(), success: vi.fn() } }));

import CardFold, { isFoldOpen, resetFolds } from '@/components/vpb/CardFold';
import ShotCardName from '@/components/vpb/ShotCardName';
import { cardCameraRows, pickCardCamera } from '@/components/vpb/shot-card-camera';
import { cameraRows } from '@/lib/coverage/camera-card';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CARD_SRC = readFileSync(join(__dirname, '../components/vpb/VpbShotCard.tsx'), 'utf8');

function mount(el: React.ReactElement): { host: HTMLDivElement; root: Root } {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(el));
    return { host, root };
}

describe('shot name in the heading', () => {
    it('shows the name, cut with … by CSS, full name on hover', () => {
        const { host, root } = mount(<ShotCardName value="Close-Up on Maya" onChange={() => {}} onCommit={() => {}} />);
        const btn = host.querySelector('.vpb-shot-name') as HTMLButtonElement;
        expect(btn.textContent).toBe('Close-Up on Maya');
        expect(btn.title).toContain('Close-Up on Maya');
        act(() => root.unmount());
    });

    it('click → inline input; Enter saves through onCommit', () => {
        const onCommit = vi.fn();
        function Host() {
            const [v, setV] = React.useState('Close-Up on Maya');
            return <ShotCardName value={v} onChange={(e) => setV(e.target.value)} onCommit={() => onCommit(v)} />;
        }
        const { host, root } = mount(<Host />);
        act(() => (host.querySelector('.vpb-shot-name') as HTMLButtonElement).click());
        const input = host.querySelector('input.vpb-shot-name-input') as HTMLInputElement;
        expect(input).toBeTruthy();
        expect(input.value).toBe('Close-Up on Maya');
        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
            setter.call(input, 'Maya looks up');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        act(() => { input.focus(); });
        act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
        act(() => { input.blur(); });
        expect(onCommit).toHaveBeenCalledWith('Maya looks up');
        expect(host.querySelector('.vpb-shot-name')?.textContent).toBe('Maya looks up');
        act(() => root.unmount());
    });

    it('the card puts the name in the heading and saves it the old box way (subjectDescription + stampDesc)', () => {
        const header = CARD_SRC.slice(CARD_SRC.indexOf('className="vpb-shot-header"'), CARD_SRC.indexOf('className="vpb-shot-header-right"'));
        expect(header).toContain('<ShotCardName');
        expect(header).toContain('onCommit={commitName}');
        const commit = CARD_SRC.slice(CARD_SRC.indexOf('const commitName'), CARD_SRC.indexOf('const handleUpdateFromScript'));
        expect(commit).toContain('onUpdateShot?.(i, { subjectDescription: localDesc })');
        expect(commit).toContain('stampDesc()');
        // the "In frame" box under the picture is gone
        expect(CARD_SRC).not.toContain('placeholder="Describe this shot');
        expect(CARD_SRC).not.toMatch(/>\s*In frame\{/);
    });
});

describe('folded sections', () => {
    beforeEach(() => resetFolds());

    it('closed by default: one line with ▸, body hidden; click opens (▾) and is remembered per card', () => {
        const { host, root } = mount(<CardFold foldKey="shot-a:ingredients" title="Ingredients"><div className="inside">body</div></CardFold>);
        const row = host.querySelector('.vpb-fold__row') as HTMLButtonElement;
        expect(row.textContent).toContain('▸');
        expect(row.getAttribute('aria-expanded')).toBe('false');
        expect(host.querySelector('.inside')).toBeNull();
        act(() => row.click());
        expect(host.querySelector('.inside')).toBeTruthy();
        expect(row.textContent).toContain('▾');
        expect(isFoldOpen('shot-a:ingredients')).toBe(true);
        expect(isFoldOpen('shot-b:ingredients')).toBe(false);
        act(() => root.unmount());
        // re-mounted (card scrolled away and back) → still open
        const again = mount(<CardFold foldKey="shot-a:ingredients" title="Ingredients"><div className="inside">body</div></CardFold>);
        expect(again.host.querySelector('.inside')).toBeTruthy();
        act(() => again.root.unmount());
    });

    it('a loud warning stays visible, orange, on the folded row', () => {
        const { host, root } = mount(
            <CardFold foldKey="shot-a:sent" title="Sent / Not sent" warning="Not sent: background out of date — press Make background view">
                <div className="inside">body</div>
            </CardFold>,
        );
        expect(host.querySelector('.inside')).toBeNull();
        expect(host.querySelector('[data-fold-warning]')?.textContent).toContain('press Make background view');
        act(() => root.unmount());
    });

    it('the card folds Blocking, Sent/Not sent, Ingredients, Prompt Composer and Prompt sent', () => {
        for (const key of ['blocking', 'sent', 'ingredients', 'composer', 'prompt-sent']) {
            expect(CARD_SRC).toContain(`foldKey={\`\${shotId}:${key}\`}`);
        }
        expect(CARD_SRC).toContain('Prompt Composer (sent to the image model)');
        expect(CARD_SRC).toContain("warning={descIsStale ? 'out of date — run it again' : null}");
        expect(CARD_SRC).not.toMatch(/to the picture\)/);
    });
});

describe('no "Ask the AD" on the card', () => {
    it('the button and its handler are gone', () => {
        expect(CARD_SRC).not.toMatch(/Ask the AD<\/button>/);
        expect(CARD_SRC).not.toContain('handleAskTheAD');
        expect(CARD_SRC).not.toContain('focusShot(');
    });
});

describe('Size · Angle · Lens = the Coverage camera', () => {
    beforeEach(() => { setShotCamera.mockReset(); toastError.mockReset(); });

    it('card rows are Coverage camera rows (same choices), in Size · Angle · Lens order', () => {
        const rows = cardCameraRows({ shotFraming: 'CU', cameraAngle: 'low', focalLength: '85mm' });
        expect(rows.map((r) => r.id)).toEqual(['size', 'angle', 'lens']);
        const cov = cameraRows('advanced');
        for (const r of rows) expect(r.choices).toEqual(cov.find((c) => c.id === r.id)!.choices);
        expect(rows[0].valueLabel).toBe('Close-Up');
        expect(rows[1].valueLabel).toBe('Low');
        expect(rows[2].valueLabel).toBe('85mm portrait');
    });

    it('option lists carry the industry terms; lens = full-frame set; no brand words', () => {
        const [size, angle, lens] = cardCameraRows(undefined);
        const sizes = size.choices.map((c) => c.label);
        for (const w of ['Extreme Close-Up', 'Close-Up', 'Medium', 'Full', 'Wide', 'Extreme Wide', 'Master', 'Macro', 'Insert']) expect(sizes).toContain(w);
        const angles = angle.choices.map((c) => c.label.toLowerCase());
        for (const w of ['eye level', 'high', 'low', 'overhead', 'dutch', "worm's-eye"]) expect(angles).toContain(w);
        expect(lens.choices.map((c) => c.value)).toEqual(['18mm', '24mm', '28mm', '35mm', '50mm', '85mm', '135mm', '200mm']);
        const all = [size, angle, lens].flatMap((r) => r.choices.map((c) => c.label)).join(' ');
        expect(all).not.toMatch(/alexa/i);
        // empty shot = Coverage defaults
        expect(size.valueLabel).toBe('Medium');
        expect(angle.valueLabel).toBe('Eye level');
        expect(lens.valueLabel).toBe('50mm normal (default)');
    });

    it('a card size change calls the SAME Coverage action (setShotCamera)', () => {
        expect(pickCardCamera('shot-a', 'size', 'CU')).toBe(true);
        expect(setShotCamera).toHaveBeenCalledWith('shot-a', { size: 'CU' });
        pickCardCamera('shot-a', 'lens', '35mm');
        expect(setShotCamera).toHaveBeenLastCalledWith('shot-a', { lens: '35mm' });
    });

    it('a failed change is loud', () => {
        setShotCamera.mockImplementation(() => { throw new Error('That shot is not in this project any more.'); });
        expect(pickCardCamera('gone', 'angle', 'high')).toBe(false);
        expect(toastError).toHaveBeenCalled();
        expect(pickCardCamera(undefined, 'angle', 'high')).toBe(false);
    });

    it('the card writes through pickCardCamera, never updateShotRow on camera fields', () => {
        expect(CARD_SRC).toContain('pickCardCamera(shotRow?.id, row.id, opt.value)');
        expect(CARD_SRC).not.toMatch(/updateShotRow\([^)]*shotFraming/);
        expect(CARD_SRC).not.toMatch(/updateShotRow\([^)]*cameraAngle/);
        expect(CARD_SRC).not.toMatch(/updateShotRow\([^)]*focalLength/);
    });
});
