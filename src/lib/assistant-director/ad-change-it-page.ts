/* ═══════════════════════════════════════════════════════════════
   ad-change-it-page — the GENERATED half of the `change-it` skill page (owner 2026-12-09: "the AD might not know how to
   use these tools as we have not updated the skills"). The prose is the owner's SKILL.md (ad-skills.ts, verbatim); THIS
   part is read off the code every time the page opens, so it can't drift: each Change it card (tool-manifest), the menu
   rows that land it (clip-tools), its models (change-card-facts changeEngineRows — the card's own Model list), what each
   needs before Make it (required pictures, the extra picture slot), each model's own settings with the maker's default
   (ModelSpec.cardSettings), its size words and its Guide Frames (ModelSpec.guideFrames). No prices, ever.
   Lock: change-it-page-lock.test.ts.
   ═══════════════════════════════════════════════════════════════ */
import { TOOLS } from '@/components/vpb/tool-manifest';
import { changeEngineRows, engineSettings, extraPictureSlot, engineHasDraft } from '@/components/vpb/change-card-facts';
import { CLIP_MENU_TOOLS } from '@/lib/clip-tools';
import { guideFramesOf } from '@/lib/studio-bridge/grid';
import { stripSettingKeys } from '@/lib/studio-bridge/guide-frames';
import type { CardSetting } from '@/lib/studio-bridge/types';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';

/** The seven Change it cards — the SAME test the AD's setToolCard uses (ad-change-card changeToolOf). */
export const changeCards = () => TOOLS.filter(t => t.inputMedia === 'video' && t.gridJob === 'video-to-video' && t.runState === 'byok');

/** No keys: every engine is still LISTED (greyed rows stay on the card's list) — the page names them all; the card says
 *  which your keys reach. */
const NO_KEYS: TruthContext = { keyBag: new Set(), gpuReachable: false, today: new Date().toISOString().slice(0, 10) };

/** Every model id on any Change it card (cloud + your GPU), in card order, no repeats. */
export function changeModelIds(): string[] {
    return [...new Set(changeCards().flatMap(t => changeEngineRows(t, NO_KEYS, '').map(r => r.id)))];
}

const val = (v: unknown) => (typeof v === 'boolean' ? (v ? 'on' : 'off') : typeof v === 'string' ? v : JSON.stringify(v));
/** The card's own words for an engine, without the greyed row's "— add a … key" tail (the card says that part). */
const nameOf = (label: string) => label.replace(/ — .*$/, '');
function settingWords(f: CardSetting): string {
    const d = (x: unknown) => (x === undefined ? '' : `, default ${val(x)}`);
    const what = f.kind === 'slider' ? `${f.min}–${f.max}${d(f.def)}`
        : f.kind === 'switch' ? `on/off${d(f.def)}`
        : f.kind === 'choice' ? `${f.choices.map(c => val(c.value)).join('/')}${d(f.def)}`
        : f.kind === 'number' ? `number${d(f.def)}`
        : f.kind === 'text' ? 'words'
        : `≤${f.max} Bin ${f.media === 'image' ? 'pictures' : f.media === 'video' ? 'clips' : 'sounds'}${f.required ? ', REQUIRED' : ''}`;
    // LTX-LATEST (2026-12-10): "*" (not ", more") marks More settings — keeps the page under SKILL_PAGE_LIMIT with LTX-2.3 22B's 31 maker fields.
    return `${f.key} (${f.label})${f.advanced ? '*' : ''}: ${what}`;
}

/** Part 1 (page `change-it`): each card, the menu row(s) that land it, its models. */
export function changeItCards(): string {
    const lines = ['## The cards today (read off the app every time — card, menu row, models)'];
    for (const t of changeCards()) {
        const rows = CLIP_MENU_TOOLS.filter(r => r.modifier === t.key);
        const engines = changeEngineRows(t, NO_KEYS, '');
        const cloud = engines.filter(e => e.group !== 'Your GPU'), gpu = engines.filter(e => e.group === 'Your GPU');
        lines.push(`- **${t.label}** — row ${rows.map(r => `"${r.name}"${r.preset ? ' (opens with its own words)' : ''}`).join(', ') || `"${t.label}"`}. Models: ${cloud.map(e => `${nameOf(e.label)} [${e.group}]`).join('; ') || 'none'}${gpu.length ? `. Your GPU: ${gpu.map(e => nameOf(e.label).replace(/ \(your GPU\)$/, '')).join(', ')} (no settings of their own; words only)` : ''}.`);
    }
    return lines.join('\n');
}

/** Part 2 (page `change-it-models`): each cloud model — what it needs before Make it, its size words, its guide frames,
 *  its own settings by the maker's key. */
export function changeItModels(): string {
    const cards = changeCards();
    const onCards = new Map<string, string[]>();
    const labelOf = new Map<string, string>();
    for (const t of cards) for (const e of changeEngineRows(t, NO_KEYS, '')) {
        labelOf.set(e.id, nameOf(e.label));
        onCards.set(e.id, [...(onCards.get(e.id) ?? []), t.key]);
    }
    const lines = ['## Each model (setToolCard settings {key: value}; null = back to the maker default; * = under More settings. Size = real pixels for THIS clip on the card\'s Size row — say them as the card does — unless the maker\'s own size words are named)'];
    const seen = new Map<string, string>();
    for (const id of changeModelIds().filter(x => !x.startsWith('comfyui|'))) {
        const own = engineSettings(id);
        const slots = [...new Set((onCards.get(id) ?? []).map(k => {
            const sl = extraPictureSlot(k, id);
            return sl ? `${sl.label} slot on ${cards.find(c => c.key === k)!.label}` : '';
        }).filter(Boolean))];
        const need = own.filter(f => f.kind === 'media' && f.required).map(f => `${f.key} — ${(f as { required: string }).required}`);
        const size = own.find(f => f.kind === 'choice' && f.size);
        const g = guideFramesOf(id);
        const guide = !g ? '' : g.kind === 'pinned' ? ` · guide frames: pinned, ${g.min ? `at least ${g.min}, ` : ''}≤${g.max}${g.excludes ? ` (not with ${g.excludes})` : ''}` : ` · guide frames: Start + End (${g.start} / ${g.end})`;
        lines.push(`- **${labelOf.get(id)}** (${id})${need.length ? ` · NEEDS ${need.join('; ')}` : ''}${slots.length ? ` · optional picture: ${slots.join(', ')}` : ''}${size && size.kind === 'choice' ? ` · size = ${size.key} ${size.choices.map(c => val(c.value)).join('/')} (the maker's words; no pixels published)` : ''}${engineHasDraft(id) ? ' · Draft/Final' : ''}${guide}`);
        // the strip owns the Start / End pictures (set with guideFrames, never as a setting) — ad-change-card refuses them there
        const strip = stripSettingKeys(g).filter(k => !/strength/.test(k));
        const words = own.filter(f => f !== size && !strip.includes(f.key)).map(settingWords).join(' · ');
        const same = seen.get(words);
        lines.push(!words ? '  settings: none of its own' : same ? `  settings: same as ${same}` : `  settings: ${words}`);
        if (words && !same) seen.set(words, labelOf.get(id)!);
    }
    return lines.join('\n');
}
