/* LOCK · storyboard-doors-3 (owner GO 2026-11-25): the Storyboard's KEPT hand actions get their AD door — ONE function,
   two doors (lib/storyboard-doors); the "+" inserts at the asked place; per-shot shape = ASPECTS; Extract characters is
   paid-gated and read back from the Story Bible; the hidden List view is retired (?tab=shots = the cards); the card
   buttons draw one icon; the scene header says "Picture size", never "FILM" / "will make". No paid calls. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/stores/ad-budget-store', async (orig) => ({ ...(await orig<object>()), currentProjectId: () => 'p1' }));
const persistSpy = vi.fn(async (_t: string, id: string) => {
    const { useProjectStore } = await import('@/stores/project-store');
    useProjectStore.getState().updateBibleEntity(id, { media: { imageRef: `bible-img:p1:${id}:t1` } } as never);
    return true;
});
vi.mock('@/lib/bible-media', async (orig) => ({ ...(await orig<object>()), persistBibleImage: (t: string, id: string) => persistSpy(t, id) }));

import { useProjectStore } from '@/stores/project-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { confirmChange, CONFIRMS, MEDIA_CHECKED, READ_ONLY, SELF_CHECKED } from '@/lib/assistant-director/ad-change-check';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { TARGET_PARAMS } from '@/lib/assistant-director/ad-target-check';
import { ASPECTS } from '@/lib/aspect-options';
import { SCENE_COLORS, insertStoryboardShot, extractCharactersFromPicture } from '@/lib/storyboard-doors';
import type { Project } from '@/lib/schema';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const NEW = ['setSceneColor', 'editSceneNotes', 'insertStoryboardShot', 'setShotShape', 'extractCharactersFromPicture'];
const P = () => useProjectStore.getState().project!;
const rowsOf = (sc: string) => P().shotRows.filter((r) => r.sceneId === sc).sort((a, b) => a.order - b.order).map((r) => r.id);

function fixture(): Project {
    return {
        id: 'p1', name: 'Doors 3', bibleEntities: [{ id: 'c1', type: 'character', name: 'Shot 1A 1', description: '' }],
        scenes: [{ id: 'sc1', order: 0, heading: 'INT. KITCHEN - DAY', notes: [{ id: 'n1', text: 'warm light' }] }, { id: 'sc2', order: 1, heading: 'EXT. YARD - NIGHT' }],
        shotRows: [
            { id: 'r1', sceneId: 'sc1', order: 0, action: 'Maya pours coffee.', media: { imageRef: 'shot-img:p1:r1:t1' } },
            { id: 'r2', sceneId: 'sc1', order: 1, action: 'Close on the cup.' },
            { id: 'r3', sceneId: 'sc2', order: 0, action: 'The yard.' },
        ],
        binAssets: [{ id: 'b1', mediaKey: 'shot-img:p1:r1:t1', type: 'shot', label: 'Take A', shotRowId: 'r1', createdAt: 1 }],
    } as unknown as Project;
}
const run = async (k: string, args: Record<string, unknown>) => {
    const r = await getADTool(k)!.run(args);
    expect(r.ok, r.message).toBe(true);
    return confirmChange(k, args, r);
};
beforeEach(() => { useProjectStore.setState({ project: fixture() }); });

describe('1 · one action, two doors: the button and the tool call the SAME lib/storyboard-doors function', () => {
    it('the buttons import it', () => {
        const vpb = src('src/components/VisualPromptBuilder.tsx');
        expect(vpb).toContain("import { setSceneColor, setSceneNotes, insertStoryboardShot } from '@/lib/storyboard-doors'");
        expect(vpb).toMatch(/setSceneColor\(sceneId, color\)/);
        expect(vpb).toMatch(/setSceneNotes\(sceneId, notes\)/);
        expect(vpb).toMatch(/insertStoryboardShot\(\s*after\?\.shotId \? \{ afterShotId: after\.shotId \}/);
        expect(vpb).not.toMatch(/storeAddShotRow/);
        expect(src('src/components/vpb/SceneHeader.tsx')).toContain("import { SCENE_COLORS } from '@/lib/storyboard-doors'");
        const card = src('src/components/vpb/VpbShotCard.tsx');
        expect(card).toMatch(/setShotShape\(shotRow\.id, a\.v\)/);
        expect(card).toMatch(/setShotShape\(shotRow\.id, undefined\)/);
        expect(card).not.toMatch(/aspectRatioOverride: a\.v/);
        const iel = src('src/components/ImageEditLightbox.tsx');
        const extras = iel.slice(iel.indexOf('const handleExtras'), iel.indexOf('const handleRemoveBg'));
        expect(extras).toContain("import('@/lib/storyboard-doors')");
        expect(extras).not.toMatch(/extract-individuals|addCharacterBible/);
        expect(src('src/lib/extract-shot-characters.ts')).toContain("import { extractCharactersFromPicture } from '@/lib/storyboard-doors'");
        expect(src('src/lib/extract-shot-characters.ts')).not.toMatch(/extract-individuals/);
    });
    it('the AD tools import the same functions', () => {
        const ad = src('src/lib/assistant-director/ad-storyboard-doors.ts');
        expect(ad).toMatch(/from '@\/lib\/storyboard-doors'/);
        for (const fn of ['setSceneColor(sceneId', 'setSceneNotes(sceneId', 'insertStoryboardShot(after', 'setShotShape(shotId', 'extractCharactersFromPicture({']) expect(ad, fn).toContain(fn);
    });
    it('setSceneColor: the popup list by name; None clears; the project record changes; read back', async () => {
        expect(getADTool('setSceneColor')!.params.find((p) => p.id === 'color')!.options).toEqual(SCENE_COLORS.map((c) => c.label));
        expect((await run('setSceneColor', { scene: 'sc1', color: 'red' })).message).toMatch(/Checked: the scene "INT. KITCHEN - DAY" is saved as Red/);
        expect(P().scenes[0].color).toBe('#ef4444');
        expect((await run('setSceneColor', { scene: 'sc1', color: 'None' })).ok).toBe(true);
        expect(P().scenes[0].color).toBeUndefined();
        expect((await getADTool('setSceneColor')!.run({ scene: 'sc1', color: 'mauve' })).ok).toBe(false);
    });
    it('editSceneNotes: add / change / remove by number or words; saved on the project scene; read back', async () => {
        expect((await run('editSceneNotes', { scene: 'sc1', action: 'add', text: 'handheld' })).message).toMatch(/Checked: note 2 reads "handheld"/);
        expect((await run('editSceneNotes', { scene: 'sc1', action: 'change', note: 'warm', text: 'cold light' })).ok).toBe(true);
        expect(P().scenes[0].notes!.map((n) => n.text)).toEqual(['cold light', 'handheld']);
        expect(getADTool('editSceneNotes')!.destroys!({ scene: 'sc1', action: 'remove', note: '2' })).toMatch(/Remove note 2 \("handheld"\)/);
        expect((await run('editSceneNotes', { scene: 'sc1', action: 'remove', note: '2' })).ok).toBe(true);
        expect(P().scenes[0].notes!.map((n) => n.text)).toEqual(['cold light']);
        expect((await getADTool('editSceneNotes')!.run({ scene: 'sc1', action: 'remove', note: '7' })).ok).toBe(false);
    });
});

describe('2 · the "+" inserts right after the named shot (both doors)', () => {
    it('lib: after r1 → between r1 and r2 (it used to append at the scene end)', () => {
        const row = insertStoryboardShot({ afterShotId: 'r1' }, 'New beat');
        expect(rowsOf('sc1')).toEqual(['r1', row.id, 'r2']);
    });
    // shot-box-tie Part 3 (owner 2026-11-30): names are STORED — the old 1B keeps its name, the new shot takes the next letter
    it('tool: insertStoryboardShot after "1A" (the lookup gives the id) → right after it, named 1C (1B keeps its name); read back', async () => {
        expect(TARGET_PARAMS.insertStoryboardShot).toEqual({ after: 'storyboard-shot', scene: 'scene' });
        const r = await run('insertStoryboardShot', { after: 'r1', words: 'She smiles.' });
        expect(r.message).toMatch(/Added Storyboard Shot 1C right after Storyboard Shot 1A/);
        expect(r.message).toMatch(/Checked: Storyboard Shot 1C is on the Storyboard, right after Storyboard Shot 1A/);
        expect(rowsOf('sc1')[1]).toBe((r.data as { shotId: string }).shotId);
        expect(rowsOf('sc1')[2]).toBe('r2');
    });
    it('a scene only → its end; the read-back refuses a shot that is not right after', async () => {
        const r = await run('insertStoryboardShot', { scene: 'sc2' });
        expect(rowsOf('sc2')).toEqual(['r3', (r.data as { shotId: string }).shotId]);
        const bad = await confirmChange('insertStoryboardShot', {}, { ok: true, message: 'x', data: { shotId: 'r2', afterShotId: 'r3' } });
        expect(bad.ok).toBe(false);
    });
});

describe('3 · per-shot shape = the card menu (ASPECTS); Auto clears', () => {
    it('options === ASPECTS; set and clear change the row; read back', async () => {
        expect(getADTool('setShotShape')!.params.find((p) => p.id === 'shape')!.options).toEqual(ASPECTS.map((a) => a.label));
        expect((await run('setShotShape', { shot: 'r2', shape: '2.39:1' })).message).toMatch(/Checked: the shot's own shape is 2\.39:1/);
        expect(P().shotRows.find((r) => r.id === 'r2')!.aspectRatioOverride).toBe('2.39:1');
        expect((await run('setShotShape', { shot: 'r2', shape: 'Auto' })).message).toMatch(/uses the film's shape/);
        expect(P().shotRows.find((r) => r.id === 'r2')!.aspectRatioOverride).toBeUndefined();
        expect((await getADTool('setShotShape')!.run({ shot: 'r2', shape: '5:4' })).ok).toBe(false);
    });
});

describe('4 · Extract characters: paid-gated, saved portraits, read back from the Story Bible', () => {
    it('is costly: the executor stops at the ask card (no price), nothing runs', async () => {
        useADSettingsStore.getState().setApprovalMode('p1', 'manual');
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        expect(getADTool('extractCharactersFromPicture')!.classification).toBe('costly');
        const out = await executeADTool({ tool: 'extractCharactersFromPicture', args: { shot: '1A' } });
        expect(out.status, JSON.stringify(out).slice(0, 300)).toBe('needs-approval');
        if (out.status === 'needs-approval') expect(out.prompt).not.toMatch(/\$\s?\d/);
        expect(fetchSpy).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
    });
    it('the lib run adds each person by the one name rule with a saved portrait; the read-back confirms', async () => {
        const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ individuals: [
            { name: 'Shot 1A 1', description: 'a man in a hat', imageUrl: 'data:image/png;base64,AAAA' },
            { name: 'Shot 1A 2', description: 'a woman', imageUrl: 'data:image/png;base64,BBBB' }] }), { status: 200 })) as unknown as typeof fetch;
        const people = await extractCharactersFromPicture({ dataUrl: 'data:image/png;base64,QQ==', groupName: 'Shot 1A', fetchImpl });
        expect(people.map((p) => p.name)).toEqual(['Shot 1A 1 2', 'Shot 1A 2']); // "Shot 1A 1" was already in the Bible
        expect(persistSpy).toHaveBeenCalledTimes(2);
        const ok = await confirmChange('extractCharactersFromPicture', {}, { ok: true, message: 'Added 2.', data: { people } });
        expect(ok.ok, ok.message).toBe(true);
        expect(ok.message).toMatch(/each with a saved portrait/);
    });
    it('no new entry → the read-back fails loudly; a failed call throws', async () => {
        const ghost = await confirmChange('extractCharactersFromPicture', {}, { ok: true, message: 'Added 1.', data: { people: [{ id: 'ghost', name: 'Ghost' }] } });
        expect(ghost.ok).toBe(false);
        expect(ghost.message).toMatch(/Do NOT tell the director it was done/);
        const err = vi.fn(async () => new Response(JSON.stringify({ error: 'Google key missing' }), { status: 400 })) as unknown as typeof fetch;
        await expect(extractCharactersFromPicture({ dataUrl: 'data:,', groupName: 'X', fetchImpl: err })).rejects.toThrow('Google key missing');
    });
});

describe('5 · every new tool: one honesty list, a lookup row, on the Storyboard', () => {
    for (const k of NEW) it(k, () => {
        const where = [MEDIA_CHECKED.has(k), k in CONFIRMS, READ_ONLY.has(k), k in SELF_CHECKED].filter(Boolean);
        expect(where).toHaveLength(1);
        expect(k in CONFIRMS).toBe(true);
        expect(TARGET_PARAMS[k]).toBeTruthy();
        expect(getADTool(k)!.area).toBe('storyboard');
    });
});

describe('6 · the Storyboard List view is retired; ?tab=shots opens the cards', () => {
    it('ReviewPage has no list mode; /storyboard (any tab) = slide 3 with VisualPromptBuilder', () => {
        const review = src('src/components/pipeline/ReviewPage.tsx');
        expect(review).not.toMatch(/storyboardViewMode|storyboardViewToggle|'cards' \| 'list'|setStoryboardViewMode/);
        expect(review).toContain("if (pathname === '/storyboard') return 3;");
        expect(review).toMatch(/reviewStep === 3 && \([\s\S]*<VisualPromptBuilder/);
    });
});

describe('7 · one icon per card button; 8 · "Picture size", never FILM / will make', () => {
    it('shot.edit / shot.tryAgain carry no glyph in any language (the button draws the svg)', () => {
        const i18n = src('src/lib/i18n.tsx');
        for (const m of i18n.matchAll(/'shot\.(edit|tryAgain)': '([^']*)'/g)) expect(m[2], m[0]).toMatch(/^[\p{L} ]+$/u);
        expect([...i18n.matchAll(/'shot\.(edit|tryAgain)':/g)]).toHaveLength(4);
    });
    it('the scene header button says Picture size + real pixels, no FILM / will make', async () => {
        const { FilmSettingsButton } = await import('@/components/vpb/RenderSettings');
        const html = renderToStaticMarkup(React.createElement(FilmSettingsButton, { pictureKeys: [null] }));
        expect(html).toContain('>Picture size<');
        expect(html).not.toMatch(/>Film<|FILM|will make/);
        const { madeSizeLabel } = await import('@/lib/image-tools/picture-cell');
        expect(madeSizeLabel([], '3168×1344 — a note', true)).toBe('3168×1344');
        expect(madeSizeLabel([[1584, 672]], '3168×1344', false)).toBe('1584×672');
    });
});

/* Live 2026-11-25 (autopilot): "insert a shot after 1B" renumbered 1C–1H and the unasked-change look called it
   "6 storyboard shots changed you didn't ask for" → the honesty check replaced the AD's reply with a false heads-up. */
describe('insert renumbering is the asked change (live false alarm)', () => {
    it('the named scene\'s shots are in scope; another scene\'s are not', async () => {
        const { wideScope } = await import('@/lib/assistant-director/ad-change-check');
        const allow = wideScope('insertStoryboardShot', new Set(['sc1', 'new-row']));
        const row = (sceneId: string, n: string) => ({ key: `project.shotRows[r-${n}]`, before: JSON.stringify({ sceneId, shotNumber: n }), after: JSON.stringify({ sceneId, shotNumber: n + '+' }) });
        const same = row('sc1', '1C');
        expect(allow(same.key, same as never)).toBe(true);
        const other = row('sc2', '2A');
        expect(allow(other.key, other as never)).toBe(false);
    });
});
