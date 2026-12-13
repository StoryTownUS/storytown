/* ═══════════════════════════════════════════════════════════════
   LOCK · every model name is the maker's documented name, with its link (owner 2026-11-24:
   "the names must be hones real names as their documented papers" … "use the names by their docs").
   The table is docs/model-names.md; the manifests carry ModelSpec.sourceUrl/checkedAt. A rename = the
   manifest + its table row together, with the maker's page. Ids never change (identity by id).
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PROVIDERS, getProviderById } from '@/lib/studio-bridge/registry';
import { GRID } from '@/lib/studio-bridge/grid';
import { MENU_MODELS } from '@/lib/menu-models';
import { KNOWN_MODEL_MISMATCH } from '@/lib/assistant-director/ad-unpaged-tools';
import { soundCell, DEPRECATED_PICKS, type SoundCell } from '@/lib/studio-bridge/sound-cell';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import { RETIRED_MODELS } from '@/lib/studio-bridge/retired-models';

interface Row { manifest: string; model: string; now: string; url: string; status: string }
const md = readFileSync(join(__dirname, '..', '..', 'docs', 'model-names.md'), 'utf8');
const rows: Row[] = md.split('\n').filter((l) => l.startsWith('| `')).map((l) => {
    const c = l.split('|').slice(1, -1).map((x) => x.trim());
    return { manifest: c[0].replace(/`/g, ''), model: c[1].replace(/`/g, ''), now: c[3], url: c[5], status: c[6] };
});
const key = (m: string, id: string) => `${m}|${id}`;
const byKey = new Map(rows.map((r) => [key(r.manifest, r.model), r]));
const models = PROVIDERS.flatMap((p) => (p.models ?? []).map((m) => ({ p, m })));

describe('model names = the makers\' documented names (docs/model-names.md)', () => {
    it('reads the table (sanity)', () => {
        expect(rows.length).toBeGreaterThan(140);
        expect(byKey.get('fal-flux-fill|flux-pro-v1-fill')?.now).toBe('FLUX.1 Fill [pro]');
        expect(new Set(rows.map((r) => key(r.manifest, r.model))).size).toBe(rows.length);
    });
    it('every registered model has its row, the same name, a maker link and a check date', () => {
        const bad: string[] = [];
        for (const { p, m } of models) {
            const r = byKey.get(key(p.id, m.id));
            if (!r) { bad.push(`${p.id}|${m.id}: no row in docs/model-names.md`); continue; }
            if (m.name !== r.now) bad.push(`${p.id}|${m.id}: app "${m.name}" ≠ table "${r.now}"`);
            if (!/^https:\/\/\S+$/.test(m.sourceUrl ?? '')) bad.push(`${p.id}|${m.id}: no sourceUrl`);
            else if (m.sourceUrl !== r.url) bad.push(`${p.id}|${m.id}: sourceUrl ${m.sourceUrl} ≠ table ${r.url}`);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(m.checkedAt ?? '')) bad.push(`${p.id}|${m.id}: no checkedAt`);
        }
        expect(bad).toEqual([]);
    });
    it('a table row with no model in the app says REMOVED (no stale rows)', () => {
        const live = new Set(models.map(({ p, m }) => key(p.id, m.id)));
        expect(rows.filter((r) => !live.has(key(r.manifest, r.model)) && !/REMOVED/.test(r.status)).map((r) => r.model)).toEqual([]);
    });
    it('a retired or removed model is in no menu', () => {
        const gone = rows.filter((r) => /^retired/i.test(r.status) || /REMOVED/.test(r.status)).map((r) => key(r.manifest, r.model));
        expect(gone).toContain('openai-tts|tts-1-hd');
        const menu = new Set([...GRID.flatMap((g) => g.cells.map((c) => c.menuId)), ...MENU_MODELS.map((m) => key(m.manifestId, m.modelId))]);
        // A maker-closed door (manifest retiringAt passed — fal's Video Upscaler, 410 on 2026-12-08) stays a GRID cell so
        // the Models page shows it closed, but cellTruth 'closed' keeps it out of every menu (toolEngines / rankModels).
        const today = new Date().toISOString().slice(0, 10);
        // LTX-LATEST (2026-12-10): one model of a live door can be closed too (ModelSpec.retiringAt — fal's LTX-2 19B).
        const closed = (k: string) => { const p = getProviderById(k.split('|')[0]); const at = p?.models.find((m) => m.id === k.split('|')[1])?.retiringAt ?? p?.retiringAt; return !!at && at.slice(0, 10) <= today; };
        expect(gone.filter((k) => menu.has(k) && !closed(k))).toEqual([]);
    });
    it('retired-models-swap: every retired model with a table row says REMOVED + its replacement; the replacement row is live', () => {
        const withRow = RETIRED_MODELS.flatMap((r) => r.from.filter((f) => byKey.has(f)).map((f) => ({ f, r })));
        expect(withRow.map((x) => x.f).sort()).toEqual(['elevenlabs|eleven_turbo_v2_5', 'fal-elevenlabs-sfx|sound-effects-v2',
            'fal-flashvsr|flashvsr', 'fal-llm|google/gemini-3.5-flash', 'google-llm|gemini-3.5-flash', 'openai|gpt-image-2']);
        for (const { f, r } of withRow) {
            const row = byKey.get(f)!;
            expect(row.now, f).toBe('(removed — deprecated)');
            const newName = r.note.split('now using ')[1];
            expect(row.status, f).toContain(`REMOVED from the app (retired-models-swap 2026-11-24: now ${newName}`);
            const live = models.find(({ p, m }) => m.name.startsWith(newName) && (key(p.id, m.id) === r.to || r.to.startsWith(`${p.id}|`)));
            expect(live, `${f}: no live model named ${newName}`).toBeTruthy();
            expect(byKey.get(key(live!.p.id, live!.m.id))?.status ?? '', `${f}: replacement row`).not.toMatch(/REMOVED|^retired/i);
        }
    });
    it('the AD model-list page has no name the app lacks (KNOWN_MODEL_MISMATCH ends empty)', () => {
        expect(KNOWN_MODEL_MISMATCH).toEqual([]);
    });
});

describe('OpenAI voice: TTS-1 / TTS-1 HD (deprecated) → GPT-4o mini TTS, never silently', () => {
    const ctx = { ...browserTruthContext(), keyBag: new Set(['openaiKey']) };
    it.each(['openai|tts-1-hd', 'openai-tts|tts-1-hd', 'openai|tts-1', 'openai-tts|tts-1', 'TTS-1 · OpenAI'])('a saved / spoken %s runs GPT-4o mini TTS and the card says so first', (pick) => {
        const c = soundCell('voice', pick, { characters: 200 }, ctx) as SoundCell;
        expect('error' in c, JSON.stringify(c)).toBe(false);
        expect(c.cellId).toBe('openai-tts|gpt-4o-mini-tts');
        expect(c.notes[0]).toBe(DEPRECATED_PICKS[pick]);
        expect(c.notes[0]).toMatch(/^TTS-1( HD)? was deprecated by OpenAI on Oct 1, 2026 \(shuts down Jan 6, 2027\); now using GPT-4o mini TTS$/);
        expect(c.quote).toContain(c.notes[0]);
        expect(c.usd).toBeNull(); // token-billed, no per-character rate published → never a guessed $
    });
    it('the manifest offers only GPT-4o mini TTS and sends it (an old id runs the current model)', () => {
        const tts = PROVIDERS.find((p) => p.id === 'openai-tts')!;
        expect(tts.models.map((m) => m.id)).toEqual(['gpt-4o-mini-tts']);
        const body = tts.requestTransformer({ type: 'audio', capability: 'text-to-speech', prompt: 'hi', text: 'hi', providerOptions: { model: 'tts-1-hd' } } as never).body as { model: string };
        expect(body.model).toBe('gpt-4o-mini-tts');
    });
});
