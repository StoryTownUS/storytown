import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

// Job 47: wider image tool, ONE-row top bar, backdrop dims the whole screen (incl. the app header).
const css = readFileSync(join(__dirname, '../components/ImageEditLightbox.css'), 'utf8');
const tsx = readFileSync(join(__dirname, '../components/ImageEditLightbox.tsx'), 'utf8');

describe('image tool layout (Job 47)', () => {
  it('backdrop starts at top:0 (covers the app header strip)', () => {
    const rule = css.match(/\n\.iel-backdrop \{[^}]*\}/)![0];
    expect(rule).toMatch(/top: 0;/);
    expect(rule).not.toMatch(/top: 44px/);
  });

  it('editor window uses the screen width (96vw)', () => {
    const rule = css.match(/\n\.iel-app \{[^}]*\}/)![0];
    expect(rule).toMatch(/width: min\(2200px, 96vw\)/);
    expect(rule).toMatch(/container: iel-app \/ inline-size/);
  });

  it('top bar never wraps; labels collapse to icons instead', () => {
    expect(css).toMatch(/\.iel-top \{ flex-wrap: nowrap;/);
    expect(css).not.toMatch(/\n\.iel-top \{ flex-wrap: wrap/); // (the side-drawer layout may still wrap)
    expect(css).toMatch(/@container iel-app \(max-width: 1500px\)/);
    expect(css).toMatch(/@container iel-app \(max-width: 1200px\)/);
    // every collapsible button keeps its words for the tooltip / screen reader
    for (const w of ['View full resolution', 'Extract characters', 'Pin as reference', 'Download', 'Delete']) {
      expect(tsx).toContain(w);
    }
    expect((tsx.match(/iel-collapse-btn/g) || []).length).toBeGreaterThanOrEqual(6);
  });

  it('full-screen mode unchanged', () => {
    expect(css).toMatch(/\.iel-backdrop\.is-fullscreen \{\s*top: 0; padding: 0; background: (#000|var\(--tc-bg-000000\));/);
    expect(css).toMatch(/\.iel-app\.is-fullscreen \{\s*width: 100%; height: 100%;/);
  });
});
