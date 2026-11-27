/* t_ab28eeb4 — the shot card's ONE header line, IDENTICAL on both faces (owner v1.97 FINAL).

   What the owner asked for, in his words:
     1. ONE header line, IDENTICAL on the FRONT and the BACK:
        [badge] SHOT · [Take N ▾] · [Job ▾] · [Model ▾] — no "Job"/"Model" captions.
     2. No "View front" button (flip = double-click).
     3. FRONT: the bottom strip ("Image to Video · MiniMax…") is gone — its space goes to the picture.
     4. BACK: the separate model row is gone — its space goes to the prompt.
     5. Rename "Project shape" → "Aspect ratio".

   A jsdom test can't see pixels, but it CAN pin every one of those contracts against the real
   markup: ONE `Head` rendered on both faces, the job picker + model menu living in it, no
   `.segment-back__head` / `.segment-back__pickers` left, no `segment-front__foot` left, no
   JOB/Model captions, and the settings caption reading "Aspect ratio". (The line-never-wraps
   pixel rule is Axon's on-screen check.) */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolutionChoices } from '../components/vpb/SegmentSettings';
import type { JobSpec } from '@/lib/capability-map';

/** A spec of the shape a real model declares (mirrors shot-card-back.test.ts). */
const mkSpec = (over: Partial<JobSpec>): JobSpec => ({ job: 'text-to-video', inputs: ['text'], output: 'video', ...over });

const CARD = readFileSync(resolve(__dirname, '../components/vpb/SegmentCard.tsx'), 'utf8');
const CSS = readFileSync(resolve(__dirname, '../components/vpb/segment-card.css'), 'utf8');
const PANEL = readFileSync(resolve(__dirname, '../components/vpb/SegmentSettings.tsx'), 'utf8');
/* The panel's own CSS — where the "Aspect ratio" row's column width lives now that the folds
   are gone (t_fee640cf): a row's key column is the `.dv-row__k` width in segment-card.css. */
const CARD_CSS = readFileSync(resolve(__dirname, '../components/vpb/segment-card.css'), 'utf8');

/** The shared header markup — from the live JSX `const Head = (` through the closing of its div.
 *  It is rendered on BOTH faces, so it is the ONE place the job + model pickers may live. */
const head = (() => {
    const start = CARD.indexOf('const Head = (');
    const end = CARD.indexOf('return (', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    return CARD.slice(start, end);
})();

describe('card header — ONE line, identical on front and back (t_ab28eeb4)', () => {
    it('the SAME `Head` is rendered on both faces', () => {
        // Exactly one definition, handed to StCard ONCE as its `head`; StCard draws it on the front AND the back.
        expect(CARD.match(/const Head = \(/g)).toHaveLength(1);
        expect(CARD.match(/head=\{Head\}/g)).toHaveLength(1);
        const st = readFileSync(resolve(__dirname, '../components/vpb/card/StCard.tsx'), 'utf8');
        expect(st).toMatch(/st-card__front[^>]*>\{head\}\{media\}/);
        expect(st).toMatch(/st-card__back[^>]*>\{head\}\{back\}/);
    });

    it('the old per-face strips are gone: no `.segment-back__head`, no `.segment-back__pickers`, no front foot', () => {
        // The names may survive in a comment explaining the removal; the live className must not.
        expect(CARD).not.toMatch(/className="[^"]*segment-back__head/);
        expect(CARD).not.toMatch(/className="[^"]*segment-back__pickers/);
        expect(CARD).not.toMatch(/className="[^"]*segment-front__foot/);
    });

    it('no "View front" button survives anywhere on the card', () => {
        // The words may still appear in a comment explaining the removal; the BUTTON must not.
        expect(CARD).not.toMatch(/<button[^>]*>[\s\S]{0,80}?View front/);
    });

    it('the JOB picker and the MODEL menu both render INSIDE the shared header', () => {
        expect(head).toContain('jobRows');
        expect(head).toContain('jobPicked: true');
        expect(head).toContain('ModelMenu');
        expect(head.match(/<ModelMenu/g)).toHaveLength(1);
    });

    it('the header carries the word separators and no "Job"/"Model" captions', () => {
        expect(head.match(/segment-card__sep/g)?.length).toBeGreaterThanOrEqual(3);
        expect(head).not.toMatch(/<span>Job<\/span>/);
        expect(head).not.toMatch(/<span>Model<\/span>/);
    });

    it('the take button shows a greyed "Take 1" when the shot has no takes', () => {
        // The `takes ? … : <button disabled>Take 1` branch keeps the line from jumping.
        expect(head).toMatch(/disabled[^>]*>Take 1/);
    });
});

describe('card back — the settings caption reads "Aspect ratio" (t_25a377ac)', () => {
    it('the card back shows no shape setting (owner GO 2026-11-14: settings live in Properties), never "Project shape"', () => {
        expect(CARD).not.toContain('<span>Aspect ratio</span>');
        expect(CARD).not.toContain('<span>Project shape</span>');
    });

    it('the panel\'s Aspect ratio row is the CARD\'s own picker — one component, two doors (owner GO 2026-11-13)', () => {
        // 2026-11-13 supersedes t_91af2849: the panel shows the aspect again, through the SAME `AspectPicker` the card draws.
        expect(PANEL).toContain('k="Aspect ratio"><AspectPicker');
        expect(CARD).not.toContain('<AspectPicker');   // owner GO 2026-11-14: one door — the panel
        expect(PANEL).not.toContain('k="Shape"');
    });

    it('the shape door still writes the PROJECT store; the shot then FOLLOWS it (its override is only ever cleared)', () => {
        // ONE ACTION, TWO DOORS: `pickShotShape` → `useOutputAspect.setAspect`; `seg.aspect` is cleared, never set to a pick.
        const door = PANEL.slice(PANEL.indexOf('export function pickShotShape'), PANEL.indexOf('export function ModelMenu'));
        expect(door).toContain('useOutputAspect.getState().setAspect(v)');
        expect(door).toMatch(/update\(seg\.id,\s*\{\s*aspect:\s*undefined/);
        expect(door).not.toMatch(/aspect:\s*v\b/);
    });
});

describe('resolution + aspect menus read as PLAIN values (v1.97 FINAL, t_ab28eeb4)', () => {
    it('no "Film" word survives in the card or the panel aspect/resolution labels', () => {
        // The picker builders, the card's `label` fallbacks, and the panel's <Seg> options.
        for (const src of [CARD, PANEL]) {
            expect(src).not.toMatch(/label:\s*`Film/);
            expect(src).not.toMatch(/label=\{[^}]*`Film/);
            expect(src).not.toMatch(/label:\s*'Film/);
        }
    });

    it('the resolution list shows the film’s own size exactly once (plain label)', () => {
        const rows = resolutionChoices(mkSpec({ resolutions: ['720p', '1080p'] }), 'fal-x', '1080p', false);
        const labels = rows.map(r => r.label);
        expect(labels.filter(l => l.startsWith('1080p'))).toHaveLength(1);   // '1080p · exact size shown after the first take' (owner 2026-11-13: real pixels or said unmeasured)
        expect(labels.every(l => !/Film/.test(l))).toBe(true);
    });
});

describe('card header — the CSS keeps it ONE line (t_ab28eeb4)', () => {
    it('the header never wraps and the model name ellipsises', () => {
        expect(CSS).toMatch(/\.segment-card__head\s*\{[^}]*flex-wrap:\s*nowrap/);
        // The model picker (last `.segment-card__takes` in the head) takes the rest and clips its label.
        expect(CSS).toMatch(/\.segment-card__head > \.segment-card__takes:last-of-type\s*\{[^}]*min-width:\s*0/);
        expect(CSS).toMatch(/\.segment-card__head > \.segment-card__takes:last-of-type .segment-card__take-btn\s*\{[^}]*text-overflow:\s*ellipsis/);
    });

    it('the header items are PLAIN TEXT, not buttons (the owner style note, 2026-10-24)', () => {
        // No boxes: the header's take-btn chrome is stripped (no border, no background, no pill).
        expect(CSS).toMatch(/\.segment-card__head .segment-card__take-btn\s*\{[^}]*border:\s*0/);
        expect(CSS).toMatch(/\.segment-card__head .segment-card__take-btn\s*\{[^}]*background:\s*none/);
        // Link-style hover: brightens + underlines.
        expect(CSS).toMatch(/\.segment-card__head .segment-card__take-btn:hover[^{]*\{[^}]*text-decoration-color:\s*currentColor/);
        // The middle-dot separators are their own muted spans.
        expect(CSS).toMatch(/\.segment-card__head .segment-card__sep\s*\{/);
    });

    it('the deleted per-face rows carry no CSS RULES any more', () => {
        // A selector rule (`.foo {`) must be gone; a mention in a comment is fine.
        expect(CSS).not.toMatch(/\.segment-back__pickers\s*[,{]/);
        expect(CSS).not.toMatch(/\.segment-back__head\s*[,{]/);
        expect(CSS).not.toMatch(/\.segment-front__foot\s*[,{]/);
    });

    it('the one-row-of-three settings rule survives untouched (t_5d349b63)', () => {
        // The three settings must still never stack — no `grid-template-columns: 1fr` on them at
        // narrow aspect ratios (that would wrap them into a column).
        expect(CSS).not.toMatch(/data-aspect="9:16"[^{]*\.segment-back__settings\s*\{[^}]*grid-template-columns/);
    });
});
