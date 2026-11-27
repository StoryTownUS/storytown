/* ═══════════════════════════════════════════════════════════════
   Assistant Director — which picture model the storyboard uses
   ───────────────────────────────────────────────────────────────
   the owner, 2026-10-15: "if ComfyUI isn't reachable, the AD should
   offer the other providers available — boom, the list — the user picks
   and it keeps going."

   Reads/writes the SAME choice as the storyboard's Model menu
   (image-engine-store via resolveImageEngine) — one place for the fact.
   The list comes live from the Studio Bridge + the user's keys, so only
   models the user can actually run are offered.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool } from './ad-types';

const CAP = 'text-to-image' as const;

async function options() {
    const { getEditorProviderOptions } = await import('@/components/image-editor-providers');
    return getEditorProviderOptions(CAP);
}

/** The storyboard Model menu's OWN stored-pick encoder ("providerId|modelId") — no copy here. */
async function encoder() {
    return (await import('@/components/image-editor-providers')).encodeEnginePick;
}


export const listPictureModels: ADTool = {
    key: 'listPictureModels',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'storyboard',
    label: 'See the picture models',
    description:
        "List the picture models the director's keys can run for storyboard shots, and which one is chosen now. " +
        "Use it when a shot picture fails because the chosen model isn't reachable (e.g. their own computer/ComfyUI " +
        "is off): tell them plainly, then offer the others by name and let them pick (setPictureModel). Free.",
    classification: 'reversible',
    params: [],
    run: async () => {
        const opts = await options();
        const encodeEnginePick = await encoder();
        const { resolveImageEngine } = await import('@/components/vpb/ImageEngineSelect');
        const now = resolveImageEngine(CAP);
        if (!opts.length) return { ok: false, message: 'No picture model is available — add a key in Settings → API keys.' };
        return {
            ok: true,
            message: `Using ${now?.modelName ?? 'none'}${now?.local ? ' (your computer)' : ''}. Available: ${opts.map((o) => `${o.modelName} (${o.local ? 'your computer, free' : o.route}${o.untested ? ', not yet test-run on StoryTown' : ''})`).join('; ')}.`,
            // Hole (Maya test, 2026-10-30): Nano Banana 2 and Pro (Direct · Google) share providerId 'nano-banana',
            // so ids are the menu's own "providerId|modelId" pick (encodeEnginePick) — one id per model.
            data: { current: now ? encodeEnginePick(now) : null, models: opts.map((o) => ({ id: encodeEnginePick(o), name: o.modelName, how: o.local ? 'your computer' : o.route, local: o.local, ...(o.untested ? { untested: true } : {}) })), showModels: true },
        };
    },
};

export const setPictureModel: ADTool = {
    key: 'setPictureModel',
    area: 'storyboard',
    label: 'Switch the picture model',
    description:
        'Switch the storyboard to another picture model (id from listPictureModels). It is the same setting as the ' +
        "storyboard's Model menu. Only after the director picked one. Free by itself; the next picture uses it.",
    classification: 'reversible',
    params: [{ id: 'modelId', type: 'string', required: true, description: 'The model id from listPictureModels (e.g. "nano-banana|gemini-3-pro-image").' }],
    run: async (args) => {
        const opts = await options();
        const encodeEnginePick = await encoder();
        const want = String(args.modelId ?? '').trim();
        // Exact "providerId|modelId" first; a bare providerId only when it names ONE model (never a silent first-of-two).
        const exact = opts.find((o) => encodeEnginePick(o) === want);
        const byProvider = opts.filter((o) => o.providerId === want);
        if (!exact && byProvider.length > 1) {
            return { ok: false, message: `"${want}" is ${byProvider.length} models: ${byProvider.map((o) => `${o.modelName} (id ${encodeEnginePick(o)})`).join(', ')}. Pick one by its id.` };
        }
        const pick = exact ?? byProvider[0];
        if (!pick) return { ok: false, message: `That model isn't available with your keys. Options: ${opts.map((o) => o.modelName).join(', ')}.` };
        const { useImageEngine } = await import('@/stores/image-engine-store');
        useImageEngine.getState().setEngine(CAP, encodeEnginePick(pick));
        return { ok: true, message: `Storyboard pictures now use ${pick.modelName}${pick.local ? ' (your computer)' : ` (${pick.route})`}.`, data: { current: encodeEnginePick(pick) } };
    },
};

/* Owner rule (2026-10-22): every setting that changes what a picture model is fed, or how strongly it
   follows the prompt, is VISIBLE and settable — the AD reads/sets the SAME values the image tool shows
   (image-engine-store promptByModel; fields from lib/picture-settings/). One fact, two doors.
   This is the SAME shape+store the image tool uses — no AD-only copy. */
export const setPictureSettings: ADTool = {
    key: 'setPictureSettings',
    area: 'storyboard',
    label: "Set a picture model's settings",
    description:
        "Read or set a picture model's settings — the same rows the image tool shows under the prompt (Prompt strength, " +
        "Prompt rewrite, and everything else that model offers). Call with only modelName to list every setting with its " +
        "range/options, the maker's default and what is set now; pass settings { key: value } to change them, using the key " +
        "names from the listing (the old promptStrength / promptRewrite params still work too). Models: those in " +
        "lib/picture-settings — new specs appear here by themselves. Free by itself; the next picture uses it.",
    classification: 'reversible',
    params: [
        { id: 'modelName', type: 'string', required: true, description: "The model's name or id, e.g. 'FLUX.1 Kontext' or 'fal-flux-kontext'." },
        { id: 'settings', type: 'object', description: '{ key: value } pairs from the listing, e.g. { promptStrength: 6 } or { promptRewrite: false }.' },
        { id: 'promptStrength', type: 'number', description: "Shortcut for settings.promptStrength — new Prompt strength, inside the model's range." },
        { id: 'promptRewrite', type: 'boolean', description: 'Shortcut for settings.promptRewrite: true = On (the model rewrites the words), false = Off.' },
    ],
    run: async (args) => {
        const { PICTURE_SPECS, pictureRefusal, pictureValuesToSend } = await import('@/lib/picture-settings');
        type PicSpec = (typeof PICTURE_SPECS)[string];
        const { getProviderById: getProvider } = await import('@/lib/studio-bridge/registry');
        const want = String(args.modelName ?? '').trim().toLowerCase();
        const ids = Object.keys(PICTURE_SPECS);
        const nameOf = (id: string) => getProvider(id)?.name ?? id;
        let id = ids.find((i) => i.toLowerCase() === want || nameOf(i).toLowerCase().includes(want) || (want.length > 2 && i.toLowerCase().includes(want.replace(/\s+/g, '-'))));
        // model-names-1: a door is named for the door ("Nano Banana (fal)"), so a MODEL name ("Nano Banana Pro") finds the
        // door(s) that sell it — the Storyboard pick's door first; two doors and neither picked → say which, never a guess.
        if (!id) {
            const byModel = ids.filter((i) => (getProvider(i)?.models ?? []).some((m) => m.name.toLowerCase() === want));
            const { resolveImageEngine } = await import('@/components/vpb/ImageEngineSelect');
            const onPick = byModel.find((i) => i === resolveImageEngine('text-to-image')?.providerId);
            if (!onPick && byModel.length > 1) return { ok: false, message: `${String(args.modelName)} is sold by ${byModel.map(nameOf).join(' and ')} — each has its own settings. Say which.` };
            id = onPick ?? byModel[0];
        }
        if (!id) {
            return { ok: false, message: `No picture model called "${args.modelName}" has settings on record. Models with them: ${ids.map(nameOf).join(', ')}.` };
        }
        const name = nameOf(id);
        const spec: PicSpec = PICTURE_SPECS[id];

        // What to set: the new `settings` object, plus the legacy promptStrength/promptRewrite shortcuts.
        const patch: Record<string, number | boolean | string> = {};
        const s = args.settings;
        if (s && typeof s === 'object' && !Array.isArray(s)) {
            for (const [k, v] of Object.entries(s as Record<string, unknown>)) if (v != null) patch[k] = v as number | boolean | string;
        }
        if (args.promptStrength != null) patch.promptStrength = Number(args.promptStrength);
        if (args.promptRewrite != null) patch.promptRewrite = args.promptRewrite === true || args.promptRewrite === 'true';

        const refusal = pictureRefusal(name, id, patch);
        if (refusal) return { ok: false, message: refusal };

        const { useImageEngine } = await import('@/stores/image-engine-store');
        if (Object.keys(patch).length) useImageEngine.getState().setPromptSetting(id, patch);

        // Current value per key: the person's choice if set, else the maker's default.
        const now = pictureValuesToSend(id, useImageEngine.getState().promptByModel[id]) ?? {};
        const ofLabel = (_key: string, v: number | boolean | string | undefined, f: PicSpec['fields'][number]): string => {
            switch (f.kind) {
                case 'slider': return `${v} (slider ${f.min}–${f.max} step ${f.step}; maker's default ${f.def})`;
                case 'onoff': return `${v ? 'On' : 'Off'} (On/Off; maker's default ${f.def ? 'On' : 'Off'})`;
                case 'choice': return `${f.options.find((o) => o.value === v)?.label ?? String(v)} (one of: ${f.options.map((o) => o.label).join(', ')}; maker's default ${f.options.find((o) => o.value === f.def)?.label ?? f.def})`;
                case 'text': return `${String(v)} (text; maker's default ${JSON.stringify(f.def)})`;
                case 'info': return f.text;
            }
        };
        const lines = spec.fields.map((f) => `- ${f.label} (${f.key}): ${ofLabel(f.key, now[f.key], f)}${f.kind === 'info' ? " — can't be changed" : ''}`);
        const setMsg = Object.keys(patch).length
            ? `${name}: set ${Object.keys(patch).map((k) => spec.fields.find((f) => f.key === k)?.label ?? k).join(', ')} — the next picture uses it.`
            : `${name}'s settings (pass settings: { key: value } to change one):`;
        return {
            ok: true,
            message: `${setMsg}\n${lines.join('\n')}`,
            data: {
                modelId: id,
                name,
                values: now,
                fields: spec.fields.map((f) => ({ key: f.key, label: f.label, kind: f.kind, current: now[f.key] })),
                source: spec.source,
            },
        };
    },
};
