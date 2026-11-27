'use client';
/* VersionsStrip — THE versions strip (BIBLE CARD VERSIONS, owner 2026-11-26). Lifted verbatim out of ImageEditLightbox's
   bottom row; the image tool and the Story Bible card both render THIS — never a second copy.
   Plain props: urls in order, which is selected, each one's tool tag and recipe line. The caller decides what a click
   does (the lightbox: select / Layers take-pick; the Bible card: setActiveVersion). Classes live in ImageEditLightbox.css.
   Lock: __tests__/versions-strip-unchanged.test.tsx (same DOM as the old inline JSX in every state). */
import React from 'react';

export interface VersionsStripProps {
    variants: string[];
    currentUrl: string | null | undefined;
    /** url → the tool that made it (the tag under the thumbnail). */
    versionTool: Record<string, string | undefined>;
    /** url → its recipe line. A url present here HAS a recipe (its recipe button shows). */
    recipeLines: Record<string, string>;
    /** Takes the record says exist (the shot's own count) — more than loaded = an amber line. */
    recordedTakes?: number;
    /** Layers "+ Add layer · Take": a click adds that version as a layer (the tooltip says so). */
    takePick?: boolean;
    /** The version whose recipe is open (null = none). */
    recipeOpenFor?: string | null;
    onPick: (url: string) => void;
    onShowRecipe?: (url: string) => void;
}

export function VersionsStrip({ variants, currentUrl, versionTool, recipeLines, recordedTakes, takePick, recipeOpenFor, onPick, onShowRecipe }: VersionsStripProps) {
    const has = (v: string) => Object.prototype.hasOwnProperty.call(recipeLines, v);
    return (
          <div className="iel-bottom" onClick={(e) => e.stopPropagation()}>
            <span className="iel-vcount">{variants.length > 1 ? `${variants.length} versions` : 'Versions'}</span>
            {(recordedTakes ?? 0) > variants.length && (
              <span className="iel-vstrip-missing" role="alert">
                {recordedTakes} takes recorded for this shot — {recordedTakes! - variants.length} didn&apos;t load (picture missing in this browser and the cloud)
              </span>
            )}
            <div className="iel-vstrip">
              {variants.length > 1 || (variants.length === 1 && has(variants[0])) ? variants.map((v, i) => (
                <div key={v} className="iel-vt-wrap">
                  <button
                    className={`iel-vt${v === currentUrl ? ' is-active' : ''}`}
                    onClick={() => onPick(v)}
                    title={`${versionTool[v] || 'Version'} — v${i + 1}${has(v) ? ` · ${recipeLines[v]}` : ''}${takePick ? ' · click to add as a layer' : v === currentUrl ? ' · selected' : ' · click to select'}`}
                  >
                    <img src={v} alt={`Version ${i + 1}`} />
                    {v === currentUrl
                      ? <span className="iel-vt-tag is-selected">Selected</span>
                      : versionTool[v] ? <span className="iel-vt-tag">{versionTool[v]}</span> : null}
                    {v === currentUrl && <span className="iel-vt-check">✓</span>}
                  </button>
                  {has(v) && onShowRecipe && (
                    <button
                      className={`iel-vt-recipe${recipeOpenFor === v ? ' is-open' : ''}`}
                      onClick={() => onShowRecipe(v)}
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
    );
}
