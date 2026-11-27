// @vitest-environment jsdom
/* BIBLE CARD VERSIONS (owner 2026-11-26): the image tool's versions strip was lifted out of ImageEditLightbox into ONE
   shared component (image-editor/VersionsStrip). `Before` below is the lightbox's inline JSX as it was at 44a14480,
   copied verbatim (only its free variables became arguments; a recipe = { line }, recipeLine(r) = r.line).
   Every state renders byte-identical, and the clicks do what they did. */
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, it, expect, vi } from 'vitest';
import { VersionsStrip } from '@/components/image-editor/VersionsStrip';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type S = { variants: string[]; currentUrl: string | null; versionTool: Record<string, string>; recipeLines: Record<string, string>;
    recordedTakes?: number; local: boolean; takePick: boolean; panelTab: string; recipeOpenFor: string | null };

function Before({ variants, currentUrl, versionTool, recipeLines, recordedTakes, local, takePick, panelTab, recipeOpenFor }: S) {
    const isLocalMode = (_m: unknown) => local; const mode = null; const layers = { takePick, pickTake: (_v: string) => {} };
    const versionRecipe: Record<string, { line: string }> = Object.fromEntries(Object.entries(recipeLines).map(([u, line]) => [u, { line }]));
    const recipeLine = (r: { line: string }) => r.line; const selectVariant = (_v: string) => {}; const setRecipeOpenFor = (_v: string | null) => {}; const setPanelTab = (_t: string) => {};
    return (
        <>
        {(
          <div className="iel-bottom" onClick={(e) => e.stopPropagation()}>
            <span className="iel-vcount">{variants.length > 1 ? `${variants.length} versions` : 'Versions'}</span>
            {(recordedTakes ?? 0) > variants.length && (
              <span className="iel-vstrip-missing" role="alert">
                {recordedTakes} takes recorded for this shot — {recordedTakes! - variants.length} didn&apos;t load (picture missing in this browser and the cloud)
              </span>
            )}
            <div className="iel-vstrip">
              {variants.length > 1 || (variants.length === 1 && versionRecipe[variants[0]]) ? variants.map((v, i) => (
                <div key={v} className="iel-vt-wrap">
                  <button
                    className={`iel-vt${v === currentUrl ? ' is-active' : ''}`}
                    onClick={() => {
                      if (isLocalMode(mode) && layers.takePick) { layers.pickTake(v); return; }
                      selectVariant(v); setRecipeOpenFor(null);
                    }}
                    title={`${versionTool[v] || 'Version'} — v${i + 1}${versionRecipe[v] ? ` · ${recipeLine(versionRecipe[v])}` : ''}${isLocalMode(mode) && layers.takePick ? ' · click to add as a layer' : v === currentUrl ? ' · selected' : ' · click to select'}`}
                  >
                    <img src={v} alt={`Version ${i + 1}`} />
                    {v === currentUrl
                      ? <span className="iel-vt-tag is-selected">Selected</span>
                      : versionTool[v] ? <span className="iel-vt-tag">{versionTool[v]}</span> : null}
                    {v === currentUrl && <span className="iel-vt-check">✓</span>}
                  </button>
                  {versionRecipe[v] && (
                    <button
                      className={`iel-vt-recipe${panelTab === 'recipe' && recipeOpenFor === v ? ' is-open' : ''}`}
                      onClick={() => { setRecipeOpenFor(v); setPanelTab('recipe'); }}
                      title="Recipe — how this version was made"
                      aria-label="Show recipe"
                    >
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h5" /></svg>
                    </button>
                  )}
                </div>
              )) : (
                <span className="iel-vstrip-empty">Every image you generate is kept here as a version — tagged by the tool that made it.</span>
              )}
            </div>
          </div>
        )}
        </>
    );
}

const after = (s: S, on: { pick?: (v: string) => void; recipe?: (v: string) => void } = {}) => (
    <VersionsStrip variants={s.variants} currentUrl={s.currentUrl} versionTool={s.versionTool} recipeLines={s.recipeLines}
        recordedTakes={s.recordedTakes} takePick={s.local && s.takePick} recipeOpenFor={s.panelTab === 'recipe' ? s.recipeOpenFor : null}
        onPick={on.pick ?? (() => {})} onShowRecipe={on.recipe ?? (() => {})} />
);

const base: S = { variants: [], currentUrl: null, versionTool: {}, recipeLines: {}, local: false, takePick: false, panelTab: 'tool', recipeOpenFor: null };
const STATES: Record<string, S> = {
    empty: base,
    oneNoRecipe: { ...base, variants: ['u1'], currentUrl: 'u1' },
    oneWithRecipe: { ...base, variants: ['u1'], currentUrl: 'u1', recipeLines: { u1: 'Recreate · Nano Banana' } },
    many: { ...base, variants: ['u1', 'u2', 'u3'], currentUrl: 'u2', versionTool: { u1: 'Describe', u3: 'Inpaint' }, recipeLines: { u3: 'Inpaint · fal' } },
    recipeOpen: { ...base, variants: ['u1', 'u2'], currentUrl: 'u1', recipeLines: { u1: '', u2: 'x' }, panelTab: 'recipe', recipeOpenFor: 'u2' },
    recipeTabClosed: { ...base, variants: ['u1', 'u2'], currentUrl: 'u1', recipeLines: { u2: 'x' }, panelTab: 'tool', recipeOpenFor: 'u2' },
    layersTakePick: { ...base, variants: ['u1', 'u2'], currentUrl: 'u1', local: true, takePick: true },
    takePickNotLocal: { ...base, variants: ['u1', 'u2'], currentUrl: 'u1', local: false, takePick: true },
    missingTakes: { ...base, variants: ['u1', 'u2'], currentUrl: 'u2', recordedTakes: 5 },
};

describe('the versions strip — lifted, unchanged', () => {
    for (const [name, s] of Object.entries(STATES)) {
        it(`${name}: same DOM (text + classes) before and after`, () => {
            const before = renderToStaticMarkup(<Before {...s} />);
            expect(renderToStaticMarkup(after(s))).toBe(before);
        });
    }

    it('clicks: a version = pick it; the recipe button = show its recipe (pick is NOT called)', async () => {
        const pick = vi.fn(), recipe = vi.fn();
        const el = document.createElement('div'); document.body.appendChild(el);
        const root = createRoot(el);
        await act(async () => root.render(after(STATES.many, { pick, recipe })));
        (el.querySelectorAll('.iel-vt')[2] as HTMLButtonElement).click();
        expect(pick).toHaveBeenCalledWith('u3');
        (el.querySelector('.iel-vt-recipe') as HTMLButtonElement).click();
        expect(recipe).toHaveBeenCalledWith('u3');
        expect(pick).toHaveBeenCalledTimes(1);
        await act(async () => root.unmount());
    });

    it('ONE strip: the lightbox renders VersionsStrip and holds no copy of its markup', () => {
        const iel = readFileSync(join(process.cwd(), 'src/components/ImageEditLightbox.tsx'), 'utf8');
        expect(iel).toMatch(/<VersionsStrip\b/);
        expect(iel).not.toMatch(/className="iel-vstrip"/);
        expect(iel).toMatch(/if \(isLocalMode\(mode\) && layers\.takePick\) \{ layers\.pickTake\(v\); return; \}/);
        const bible = readFileSync(join(process.cwd(), 'src/components/bible/BiblePictureVersions.tsx'), 'utf8');
        expect(bible).toMatch(/<VersionsStrip\b/);
        expect(bible).not.toMatch(/iel-vstrip"/);
    });
});
