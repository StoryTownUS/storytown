/* ─────────────────────────────────────────────────────────────────────────────
   REAL PIXELS — the one honest table of width×height every live model makes.

   Owner rule 2026-11-06 ("yes real pixel", boards/cards/real-pixels.md): every size the user sees
   is the REAL width×height the picked model makes for the picked shape. A number comes ONLY from
   (a) the maker's own docs or (b) a real run we measured (ffprobe). NEVER computed from a label
   ("720p 16:9 = 1280×720" is not allowed: Flux 3 '720p' really makes 1280×704, Grok '480p' makes
   848×480, MiniMax '768P' makes 1344×768). No number → the shape + "exact size shown after the first take" and it shows up in
   UNKNOWN_SIZES() + docs/pixels/needs-a-run.md so Axon can measure it with one cheap run.
   A door running the SAME model as a door already here reuses its numbers (guard: pixel-sizes.test.ts).

   Keys:  `${manifestId}` (one-model manifest) or `${manifestId}:${modelId}`
          → setting (our internal value sent on the wire: '720p' | '1080p' | '1440p' | '4k' for
            video; '1K' | '2K' | '4K' for Google pictures; 'fixed' when the model has no size
            setting and the shape alone decides) → aspect ('16:9', '9:16', …) → size.
   The setting word stays internal; only pixels are shown to the user.

   Pictures/clips that FOLLOW THE SOURCE (upscale, cut-out, edit, extend, 'auto' shape) have no
   fixed size and are not in the table — see FOLLOWS_SOURCE_CAPS / PIXEL_OBSERVATIONS.
   This file has NO imports so manifests can use sizeText() in their error messages without an
   import cycle; the registry-reading helpers live in pixel-sizes.ts (which re-exports this).
   ───────────────────────────────────────────────────────────────────────────── */


/** 'ours' = our own workflow sends this exact width×height (local GPU graphs); ref = the file that sends it. */
export type PixelSource = 'maker' | 'measured' | 'ours';

export interface PixelSize {
    w: number;
    h: number;
    source: PixelSource;
    /** Doc URL (source 'maker'), 'real run YYYY-MM-DD' (source 'measured') or the repo file (source 'ours'). */
    ref: string;
    /** Anything odd about this number (e.g. "asked 360p, got this"). */
    note?: string;
}

type AspectSizes = Record<string, PixelSize>;
type SettingSizes = Record<string, AspectSizes>;

const RUN = 'real run 2026-11-06';
const measured = (w: number, h: number, note?: string): PixelSize =>
    note ? { w, h, source: 'measured', ref: RUN, note } : { w, h, source: 'measured', ref: RUN };
const maker = (ref: string) => (w: number, h: number, note?: string): PixelSize =>
    note ? { w, h, source: 'maker', ref, note } : { w, h, source: 'maker', ref };

// ─── Maker doc pages ───
const LTX_DOC = maker('https://docs.ltx.io/models/ltx-2-5');
const GOOGLE_IMG = 'https://ai.google.dev/gemini-api/docs/image-generation#aspect-ratios-and-image-size';
const NB21_DOC = maker(`${GOOGLE_IMG} (Nano Banana 2.1 table)`);
const NB2_DOC = maker(`${GOOGLE_IMG} (3.1 Flash Image table)`);
const NBPRO_DOC = maker(`${GOOGLE_IMG} (3 Pro Image table)`);
const OPENAI_DOC = maker('https://platform.openai.com/docs/guides/image-generation');
const RUNWAY_DOC = maker('https://docs.dev.runwayml.com/api/');
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- Marey is OFF (sizes kept commented below)
const MAREY_DOC = maker('https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=moonvalley/marey/i2v');
const FLUX3MAX_DOC = maker('https://fal.ai/models/blackforestlabs/flux-3-max/text-to-video/llms.txt');
// GRID-OUT review fix (2026-11-07): finishing-engine pricing EXAMPLES that happen to publish a
// real pixel number for one wire setting — the maker's OWN worked example in its $/MP pricing
// prose, not a computed label→pixel guess. Only the setting the example names gets an entry;
// every other setting on the same door stays "exact size shown after the first take" (never extrapolated).
const LTX_DECOMPRESSION_DOC = maker('https://fal.ai/models/fal-ai/ltx-2.3-quality/decompression/llms.txt');
const SEEDVR_DOC = maker('https://fal.ai/models/fal-ai/seedvr/upscale/video/llms.txt');

/** Doors whose wire sends an exact {width,height} the maker's field calls the output size: 720p/1080p × 16:9 / 9:16
 *  (fal-ltx.ts ltx19bSend — keep these numbers equal to what it sends). */
function sentSizes(ref: string, note: string): SettingSizes {
    const doc = maker(ref);
    return {
        '720p': { '16:9': doc(1280, 720, note), '9:16': doc(720, 1280, note) },
        '1080p': { '16:9': doc(1920, 1080, note), '9:16': doc(1080, 1920, note) },
    };
}

/** "1280x720" → [1280, 720] — parses a maker's OWN size string, never a label. */
function wh(s: string): [number, number] {
    const [w, h] = s.split('x').map(Number);
    return [w, h];
}

/** LTX 2.5 doc table (both Fast and Pro, same table). Our ltx-direct wire sends these exact strings. */
const LTX_TABLE: Record<string, Record<string, string>> = {
    '720p': { '16:9': '1280x720', '9:16': '720x1280', '1:1': '720x720', '3:2': '1080x720', '2:3': '720x1080' },
    '1080p': { '16:9': '1920x1080', '9:16': '1080x1920', '1:1': '1080x1080', '3:2': '1620x1080', '2:3': '1080x1620' },
    '1440p': { '16:9': '2560x1440', '9:16': '1440x2560', '1:1': '1440x1440', '3:2': '2160x1440', '2:3': '1440x2160' },
    '4k': { '16:9': '3840x2160', '9:16': '2160x3840', '1:1': '2160x2160', '3:2': '3240x2160', '2:3': '2160x3240' },
};
function ltxSizes(settings: string[] = Object.keys(LTX_TABLE), note?: string): SettingSizes {
    const out: SettingSizes = {};
    for (const setting of settings) {
        out[setting] = {};
        for (const [aspect, s] of Object.entries(LTX_TABLE[setting])) out[setting][aspect] = LTX_DOC(...wh(s), note);
    }
    return out;
}
/** H-RUN-90: fal runs Lightricks' SAME LTX-2.5 model; fal's page gives size names only, so the size is the model
 *  maker's own table (docs.ltx.io). 720p 16:9 also measured through fal (H-RUN-88: 1280×720). */
const LTX_ON_FAL = "Lightricks' own LTX-2.5 table (the model's maker); fal's page names the size only";

// ─── H-RUN-90 (2026-11-11): video makers' own pixel tables, copied verbatim (read 2026-11-11) ───
const BYTEPLUS_SEEDANCE20 = 'https://docs.byteplus.com/docs/en/modelark/create-video-generation-task-api.md';
const BYTEPLUS_SEEDANCE25 = 'https://docs.byteplus.com/docs/en/modelark/seedance-2-5.md';
const BFL_FLUX3 = 'https://docs.bfl.ml/flux_3/flux3_video';
/** ByteDance's Seedance table (2.0 series column = 2.5 table for 720p/1080p; 4k = 2.0 only). */
const SEEDANCE_TABLE: Record<string, Record<string, string>> = {
    '480p': { '16:9': '854x480', '4:3': '752x560', '1:1': '640x640', '3:4': '560x752', '9:16': '480x854', '21:9': '992x432' },
    '720p': { '16:9': '1280x720', '4:3': '1112x834', '1:1': '960x960', '3:4': '834x1112', '9:16': '720x1280', '21:9': '1470x630' },
    '1080p': { '16:9': '1920x1080', '4:3': '1664x1248', '1:1': '1440x1440', '3:4': '1248x1664', '9:16': '1080x1920', '21:9': '2206x946' },
    '4k': { '16:9': '3840x2160', '4:3': '3326x2494', '1:1': '2880x2880', '3:4': '2494x3326', '9:16': '2160x3840', '21:9': '4398x1886' },
};
/** BFL's FLUX 3 video table: classes hd / fhd / qhd / uhd = fal's 720p / 1080p / 1440p / 2160p (fal's own 720p sample
 *  and our 720p run both came back 1280×704 = BFL's hd 16:9). Multiples of 32 — uhd 16:9 is 3840×2176, not 3840×2160. */
const FLUX3_TABLE: Record<string, Record<string, string>> = {
    '720p': { '21:9': '1440x608', '2:1': '1344x672', '16:9': '1280x704', '4:3': '1088x800', '1:1': '960x960', '3:4': '800x1088', '9:16': '704x1280' },
    '1080p': { '21:9': '2176x928', '2:1': '2016x1024', '16:9': '1920x1088', '4:3': '1632x1216', '1:1': '1440x1440', '3:4': '1216x1632', '9:16': '1088x1920' },
    '1440p': { '21:9': '2912x1248', '2:1': '2720x1376', '16:9': '2560x1440', '4:3': '2176x1632', '1:1': '1920x1920', '3:4': '1632x2176', '9:16': '1440x2560' },
    '4k': { '21:9': '4352x1856', '2:1': '4032x2048', '16:9': '3840x2176', '4:3': '3264x2432', '1:1': '2880x2880', '3:4': '2432x3264', '9:16': '2176x3840' },
};
/** One maker table → SettingSizes, for the settings + shapes a door offers (others stay unmeasured). */
function fromTable(table: Record<string, Record<string, string>>, ref: string, settings: string[], aspects?: string[], note?: string): SettingSizes {
    const doc = maker(ref);
    const out: SettingSizes = {};
    for (const setting of settings) {
        out[setting] = {};
        for (const [aspect, sz] of Object.entries(table[setting] ?? {})) if (!aspects || aspects.includes(aspect)) out[setting][aspect] = doc(...wh(sz), note);
    }
    return out;
}

/** Google's Gemini image tables (1K / 2K / 4K columns), copied verbatim from the doc page. */
const GEMINI_IMG_TABLE: Record<string, [string, string, string]> = {
    '1:1': ['1024x1024', '2048x2048', '4096x4096'],
    '1:4': ['512x2048', '1024x4096', '2048x8192'],
    '1:8': ['384x3072', '768x6144', '1536x12288'],
    '2:3': ['848x1264', '1696x2528', '3392x5056'],
    '3:2': ['1264x848', '2528x1696', '5056x3392'],
    '3:4': ['896x1200', '1792x2400', '3584x4800'],
    '4:1': ['2048x512', '4096x1024', '8192x2048'],
    '4:3': ['1200x896', '2400x1792', '4800x3584'],
    '4:5': ['928x1152', '1856x2304', '3712x4608'],
    '5:4': ['1152x928', '2304x1856', '4608x3712'],
    '8:1': ['3072x384', '6144x768', '12288x1536'],
    '9:16': ['768x1376', '1536x2752', '3072x5504'],
    '16:9': ['1376x768', '2752x1536', '5504x3072'],
    '21:9': ['1584x672', '3168x1344', '6336x2688'],
};
// 3 Pro Image has no 1:4 / 4:1 / 1:8 / 8:1 rows.
const PRO_IMG_ASPECTS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
function geminiSizes(doc: (w: number, h: number) => PixelSize, aspects: string[]): SettingSizes {
    const out: SettingSizes = { '1K': {}, '2K': {}, '4K': {} };
    for (const a of aspects) {
        const row = GEMINI_IMG_TABLE[a];
        if (!row) continue;
        (['1K', '2K', '4K'] as const).forEach((tier, i) => { out[tier][a] = doc(...wh(row[i])); });
    }
    return out;
}

/** OpenAI GPT Image: the wire sends a literal size string chosen by shape (manifests/openai.ts mapSize). */
function openAiSizes(): SettingSizes {
    return {
        fixed: {
            '1:1': OPENAI_DOC(1024, 1024),
            '16:9': measured(1536, 1024, 'OpenAI has no 16:9 size — the wire asks for its 1536x1024 landscape size'),
            '9:16': OPENAI_DOC(1024, 1536, 'OpenAI has no 9:16 size — the wire asks for its 1024x1536 portrait size'),
        },
    };
}

/** Runway: the wire sends a ratio string that IS the pixel size (manifests/runway.ts mapRatio). The
 *  same string is sent for our '720p' and '1080p' settings, so both make the same size. */
function runwaySizes(measured720?: PixelSize): SettingSizes {
    const one = (): AspectSizes => ({
        '16:9': RUNWAY_DOC(1280, 720, "ratio '1280:720'"),
        '9:16': RUNWAY_DOC(720, 1280, "ratio '720:1280'"),
        '1:1': RUNWAY_DOC(960, 960, "ratio '960:960'"),
    });
    const s720 = one();
    if (measured720) s720['16:9'] = measured720;
    return { '720p': s720, '1080p': one() };
}

// ─── THE TABLE ───
export const PIXEL_SIZES: Record<string, SettingSizes> = {
    // ── Video: measured runs ──
    'fal-veo31': { '720p': { '16:9': measured(1280, 720) } },
    'openrouter-video:google/veo-3.1-lite': { '720p': { '16:9': measured(1280, 720) } },
    'openrouter-video:alibaba/wan-3.0': { '480p': { '16:9': measured(854, 480) } },
    'fal-wan3': { '480p': { '16:9': measured(854, 480, 'measured through the OpenRouter door (same Wan 3.0 model)') } },
    'openrouter-video:minimax/hailuo-3': { '1440p': { '16:9': measured(2560, 1440, "OpenRouter's \"2K\" setting") } },
    'openrouter-video:minimax/hailuo-3-max': { '480p': { '16:9': measured(832, 480) } },
    'openrouter-video:x-ai/grok-imagine-video-1.5': {
        '480p': { '16:9': measured(848, 480) },
        '720p': { '16:9': measured(1280, 720, 'measured through the fal door (same Grok Imagine 1.5 model); fal\'s own 720p 16:9 example is 1280×720 too') },
    },
    'fal-grok-video': { '720p': { '16:9': measured(1280, 720) } },
    'google-omni': {
        '720p': { '16:9': measured(1280, 720) },
        '480p': { '16:9': measured(1280, 720, "asked Google for 360p (our 480p wire) and still got 1280×720") },
    },
    'fal-kling-v4': { '720p': { '16:9': measured(1280, 720) } },
    'fal-kling-v4-flash': { '720p': { '16:9': measured(1280, 720) } },
    // OFF 2026-11-29 (Marey sunset on fal Nov 30, 2026; code in off-models/fal-marey.ts). Its sizes, to restore:
    // 'fal-marey': { '1080p': {
    // '16:9': MAREY_DOC(1920, 1080, "dimensions '1920x1080'"), '9:16': MAREY_DOC(1080, 1920, "dimensions '1080x1920' (image-to-video only)"),
    // '1:1': MAREY_DOC(1152, 1152, "dimensions '1152x1152'"), '4:3': MAREY_DOC(1536, 1152, "dimensions '1536x1152'"), '3:4': MAREY_DOC(1152, 1536, "dimensions '1152x1536'"),
    // } },
    'luma-ray-video': { '720p': { '16:9': measured(1280, 720) } },
    'fal-kling-v3': { '1080p': { '16:9': measured(1920, 1080, 'fal sends no size field; a 720p ask also came back 1920×1080') } },
    'fal-minimax-h3': {
        '720p': { '16:9': measured(1344, 768, "MiniMax's \"768P\" setting") },
        // Same Hailuo 3 model as the OpenRouter door (same-model-doors.ts), same "2K" setting.
        '1440p': { '16:9': { w: 2560, h: 1440, source: 'measured', ref: RUN, note: 'measured through the OpenRouter door (same Hailuo 3 model, "2K")' } },
    },
    'fal-minimax-h3-max': { '480p': { '16:9': measured(832, 480, 'measured through the OpenRouter door (same Hailuo 3 Max model, 480P)') } },
    // ── Video: maker docs ──
    // GRID-OUT review fix (2026-11-07): LTX Decompression's `resolution` is "short side,
    // preserving the source aspect ratio" — only 720p's own pricing-example output (121 frames
    // @ 1280×720, 16:9) is a maker-published pixel number; 480p has none published, stays
    // unmeasured.
    'fal-ltx-decompression': { '720p': { '16:9': LTX_DECOMPRESSION_DOC(1280, 720, "maker's own pricing example: 121 frames @ 1280×720 ≈ 112 MP ≈ $0.270") } },
    // SeedVR2's pricing example names 1080p's real output (1920×1080 @ 121 frames, 16:9);
    // 720p/1440p/2160p have no maker-published pixel example, stay unmeasured.
    'fal-seedvr': { '1080p': { '16:9': SEEDVR_DOC(1920, 1080, "maker's own pricing example: 1920×1080 @ 121 frames ≈ $0.25") } },
    // H-RUN-88 (2026-11-11): LTX 2.5 Fast through fal, 720p 16:9, 5 s asked → the bill: 1280×720, 6.1 s.
    'fal-ltx:ltx-2-5-fast': (() => {
        const t = ltxSizes(['720p', '1080p', '1440p', '4k'], LTX_ON_FAL);
        t['720p']['16:9'] = { w: 1280, h: 720, source: 'measured', ref: 'real run 2026-11-11', note: 'fal, 720p 16:9 (H-RUN-88)' };
        return t;
    })(),
    // fal's LTX 2.5 Pro offers 720p / 1080p only (pro caps at 1080p).
    'fal-ltx:ltx-2-5-pro': ltxSizes(['720p', '1080p'], LTX_ON_FAL),
    // LTX-2 19B: our wire sends `video_size` {width,height} itself — fal's field is "The size of the generated video"
    // (https://fal.ai/models/fal-ai/ltx-2-19b/video-to-video/llms.txt). 720p/1080p only (ltx19bResolution, fal-ltx.ts);
    // the shot's own shape (ltx19bSend: 9:16 tall, owner 2026-11-13). Distilled runs the SAME wire.
    'fal-ltx:ltx-2-19b': sentSizes('https://fal.ai/models/fal-ai/ltx-2-19b/video-to-video/llms.txt', 'the video_size our wire sends'),
    'fal-ltx:ltx-2-19b-distilled': sentSizes('https://fal.ai/models/fal-ai/ltx-2-19b/distilled/video-to-video/llms.txt', 'the video_size our wire sends'),
    // LTX 2.3 Quality a2v: our wire sends `resolution` {width,height} (fal: "Final output size", ltxA2vSize).
    // SHIP R-14: what fal MAKES from the size our wire sends — each side rounded up to 64 (measured 1280×720 → 1280×768),
    // = ltxA2vMade (fal-ltx-a2v.ts), the size the bill is computed on.
    'fal-ltx-a2v': ((d) => ({ '720p': { '16:9': d(1280, 768), '9:16': d(768, 1280) }, '1080p': { '16:9': d(1920, 1088), '9:16': d(1088, 1920) } }))(
        (w: number, h: number) => measured(w, h, 'fal rounds the sent size up to multiples of 64')),
    'ltx-direct:ltx-2-5-pro': ltxSizes(),
    'ltx-direct:ltx-2-5-fast': ltxSizes(),
    'runway:gen4.5': runwaySizes(measured(1280, 720)),
    'runway:gen4_turbo': runwaySizes(),
    'runway:act-two': runwaySizes(),
    // ── Video: makers' own tables (H-RUN-90) ──
    'fal-seedance:seedance-2.0': fromTable(SEEDANCE_TABLE, BYTEPLUS_SEEDANCE20, ['720p', '1080p', '4k'], undefined, "ByteDance's table (Seedance 2.0 series); fal's own page shows the same 720p row"),
    // fal's 2.5 pages print 864×496 for 480p 16:9 (the 2.0 table's number); ByteDance's own 2.5 table says 854×480 — the maker wins.
    'fal-seedance-2.5:seedance-2.5': fromTable(SEEDANCE_TABLE, BYTEPLUS_SEEDANCE25, ['480p', '720p', '1080p'], undefined, "ByteDance's Seedance 2.5 table"),
    // a2v wire sends 480p / 720p / 1080p as picked (fal's reference-to-video enum) — 1080p added with the wire fix.
    'fal-seedance-a2v:seedance-2.5-a2v': fromTable(SEEDANCE_TABLE, BYTEPLUS_SEEDANCE25, ['720p', '1080p'], ['16:9'], "ByteDance's Seedance 2.5 table"),
    // OpenRouter lists these exact pixels in `supported_sizes` (https://openrouter.ai/api/v1/videos/models) for 16:9/9:16.
    // 1:1: OpenRouter's lists disagree (2.0: 720x720 / 1080x1080; 2.5: 960x960). Our wire sends only `resolution` +
    // `aspect_ratio` (ByteDance's `ratio`; no pixel field), so ByteDance's own ratio table decides: 720p 1:1 = 960×960,
    // 1080p 1:1 = 1440×1440 (BYTEPLUS_SEEDANCE20, re-read 2026-11-11) — the maker wins.
    'openrouter-video:bytedance/seedance-2.0': fromTable(SEEDANCE_TABLE, BYTEPLUS_SEEDANCE20, ['720p', '1080p'], ['16:9', '9:16', '1:1'], "ByteDance's table; 16:9/9:16 also in OpenRouter's supported_sizes"),
    // 2.0 Fast on OpenRouter makes 480p/720p only (openrouter-video.ts model resolutions, owner 2026-11-13).
    'openrouter-video:bytedance/seedance-2.0-fast': fromTable(SEEDANCE_TABLE, BYTEPLUS_SEEDANCE20, ['480p', '720p'], ['16:9', '9:16', '1:1'], "ByteDance's table; 16:9/9:16 also in OpenRouter's supported_sizes"),
    'fal-flux3': (() => {
        const t = fromTable(FLUX3_TABLE, BFL_FLUX3, ['720p', '1080p', '1440p', '4k'], undefined, "BFL's FLUX 3 video table (hd/fhd/qhd/uhd)");
        t['720p']['16:9'] = measured(1280, 704, 'picture-to-video from a 1280×853 picture');
        return t;
    })(),
    'fal-flux-3-max': (() => {
        const t = fromTable(FLUX3_TABLE, BFL_FLUX3, ['720p', '1080p'], undefined, "BFL's FLUX 3 video table (hd/fhd)");
        t['720p']['16:9'] = FLUX3MAX_DOC(1280, 704, 'fal doc example output (720p, text prompt → 16:9)');
        return t;
    })(),
    'openrouter-video:black-forest-labs/flux-3-video': (() => {
        const t = fromTable(FLUX3_TABLE, BFL_FLUX3, ['720p', '1080p', '1440p', '4k'], ['16:9', '9:16', '1:1'], "BFL's FLUX 3 video table; OpenRouter's 2K/4K = qhd/uhd");
        t['720p']['16:9'] = measured(1280, 704);
        return t;
    })(),
    // Wan-Video's own README: "--size 1280*720" for the 720P model (https://github.com/Wan-Video/Wan2.1).
    'wan-replicate:wan-2.1': { '720p': { '16:9': maker('https://github.com/Wan-Video/Wan2.1')(1280, 720, "the maker's 720P size (--size 1280*720)") } },
    // H-RUN-105 (live 2026-11-11: a 1280×720 clip came back 1920×1080 · 6.1 s; the card said otherwise). Runway's own
    // docs give NO output pixels for Aleph 2.0 — https://docs.dev.runwayml.com/assets/inputs/ (read 2026-11-11) says
    // "Aleph 2.0 preserves the input video's resolution (up to 1080p)", and two real runs disagree (854×480 → 1920×1080,
    // 1280×720 → 1920×1080). Our size setting is never sent on /v1/video_to_video (only the deprecated `ratio`), so the
    // measured size holds for every setting at 16:9; other shapes stay unmeasured. Length: "A video edit uses the source
    // video's length as the output duration" (https://docs.dev.runwayml.com/guides/pricing/) — the card prices the
    // source FILE's probed length (ad-budget clipFactsFor / use-clip-ai changeClip), not the timeline cut.
    'runway:aleph2': (() => {
        const run = (note: string): PixelSize => ({ w: 1920, h: 1080, source: 'measured', ref: 'real run 2026-11-11', note });
        const note = 'video edit: 854×480 and 1280×720 sources both came back 1920×1080 (Runway picks the size, not our setting; its docs say "preserves the input resolution")';
        return Object.fromEntries(['fixed', '480p', '720p', '1080p', '1440p', '4k'].map((s) => [s, { '16:9': run(note) }]));
    })(),

    // ── Pictures ──
    // Your GPU's built-in graph: injectPromptIntoWorkflow sets the EmptyLatentImage to PLATFORM_SIZES[shape] for every
    // size setting (its 4x upscale stage only fires on the picture words '2K'/'4K', never on these video-style words).
    'comfyui:civic-standard-v1': (() => {
        const ours = (w: number, h: number): PixelSize => ({ w, h, source: 'ours', ref: 'src/lib/comfyWorkflows.ts PLATFORM_SIZES' });
        const one = (): AspectSizes => ({ '16:9': ours(1344, 768), '9:16': ours(768, 1344), '1:1': ours(1024, 1024), '4:3': ours(1152, 896), '2.39:1': ours(1536, 640) });
        return { '720p': one(), '1080p': one(), '1440p': one(), '4k': one() };
    })(),
    'openai:gpt-image-2.5-flare': openAiSizes(),
    'openai:gpt-image-2.5-sunburst': openAiSizes(),
    'openai:gpt-image-2.6-flare': openAiSizes(),
    'openai:gpt-image-2.6-sunburst': openAiSizes(),
    'google-nano-banana-21': (() => {
        const t = geminiSizes(NB21_DOC, Object.keys(GEMINI_IMG_TABLE));
        t['1K']['16:9'] = measured(1376, 768);
        return t;
    })(),
    'nano-banana:gemini-3.1-flash-image': geminiSizes(NB2_DOC, Object.keys(GEMINI_IMG_TABLE)),
    'nano-banana:gemini-3-pro-image': geminiSizes(NBPRO_DOC, PRO_IMG_ASPECTS),
    // The SAME Google models through fal (fal's own page: fal-ai/nano-banana-2 "Gemini 3.1 Flash Image";
    // fal-ai/nano-banana-pro = Gemini 3 Pro Image) — the wire sends Google's own 1K/2K/4K word → Google's table.
    // Step 4d (2026-11-16): all 14 shapes ON (fal's schema). Only 2K 16:9 is measured through fal (live 2752×1536); the
    // rest are Google's table — no fal key was on the build machine. Measure: scripts/measure-fal-nb2-shapes.mjs.
    'fal-nano-banana:nano-banana-2': geminiSizes(NB2_DOC, Object.keys(GEMINI_IMG_TABLE)),
    'fal-nano-banana:nano-banana-pro': geminiSizes(NBPRO_DOC, PRO_IMG_ASPECTS),
    // The SAME Gemini 3.1 Flash Image model through OpenRouter's `resolution` tier -> Google's table.
    // H-RUN-77 (2026-11-11): 2K 16:9 through OpenRouter came back 2752x1536 = the table's number.
    'openrouter-image': (() => {
        const t = geminiSizes(NB2_DOC, PRO_IMG_ASPECTS);
        t['2K']['16:9'] = { w: 2752, h: 1536, source: 'measured', ref: 'real run 2026-11-11', note: 'OpenRouter, Nano Banana 2, 2K 16:9' };
        return t;
    })(),
};

/** Measured facts that are NOT a fixed per-shape size (the output followed the input picture). */
export const PIXEL_OBSERVATIONS: Array<{ key: string; setting: string; aspect: string; got: string; note: string; ref: string }> = [
    { key: 'fal-seedance-2.5', setting: '480p', aspect: 'auto', got: '794×530', ref: RUN,
      note: "picture-to-video from a 1280×853 picture: Seedance followed the picture's shape, so 'auto' has no fixed size" },
];

// ─── Lookups ───

function keysFor(manifestId: string, modelId?: string): string[] {
    return modelId ? [`${manifestId}:${modelId}`, manifestId] : [manifestId];
}

/** The real size for this pick, or null when neither the maker's docs nor a real run says. */
export function pixelSize(manifestId: string, modelId: string | undefined, setting: string | undefined, aspect: string | undefined): PixelSize | null {
    const s = setting ?? 'fixed';
    const a = aspect ?? '16:9';
    for (const k of keysFor(manifestId, modelId)) {
        const hit = PIXEL_SIZES[k]?.[s]?.[a];
        if (hit) return hit;
    }
    return null;
}

export const SIZE_NOT_MEASURED = 'exact size shown after the first take';

/** '1280×704' or 'exact size shown after the first take' — never a '720p' / '2K' / '4K' label. */
export function sizeText(manifestId: string, modelId: string | undefined, setting: string | undefined, aspect: string | undefined): string {
    const p = pixelSize(manifestId, modelId, setting, aspect);
    return p ? `${p.w}×${p.h}` : SIZE_NOT_MEASURED;
}

