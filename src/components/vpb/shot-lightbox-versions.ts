/* Shot → picture-editor versions (Job 31).
   The storyboard editor's Versions strip shows THAT shot's own takes, in the same order the shot
   card's version picker shows them (imageHistory A, B, C… then the live image), and nothing else.
   Each take's tag = the tool that made it, read from its saved imageVersionMeta (matched by URL
   identity, never array position). No tag when nothing is recorded — never "Original". Pure. */

import type { ShotImageState } from '@/lib/imageTypes';

type TakeMeta = {
    ref: string;
    label?: string;
    box?: unknown;
    compose?: unknown;
    local?: unknown;
};

export interface ShotLightboxVersions {
    /** Every take of the shot, oldest first (the card picker's order), deduped. */
    urls: string[];
    /** The take the shot uses (card's activeVersion, else its live image). */
    selectedUrl: string | null;
    /** url → tool that made it. Missing = blank tag. */
    tools: Record<string, string>;
}

/** The tool a saved take came from — only what its record says. */
export function takeToolTag(meta: TakeMeta | undefined): string | undefined {
    if (!meta) return undefined;
    if (meta.compose) return 'Compose';
    if (meta.box) return 'Inpaint';
    const label = meta.label?.trim() ?? '';
    const how = label.match(/\(([^)]+)\)\s*$/)?.[1]?.trim();
    if (how) return how.charAt(0).toUpperCase() + how.slice(1);
    // "Take B" with no "(how)" is only ever written by the generate paths.
    if (/^take\s+[a-z]$/i.test(label)) return 'Generate';
    return undefined;
}

export function shotLightboxVersions(
    state: Pick<ShotImageState, 'image' | 'imageHistory' | 'activeVersion'> | undefined,
    media: { imageVersions?: string[]; imageVersionMeta?: TakeMeta[] } | undefined,
    lookup: (ref: string) => string | undefined,
): ShotLightboxVersions {
    if (!state) return { urls: [], selectedUrl: null, tools: {} };
    const history = state.imageHistory || [];
    const urls: string[] = [];
    for (const img of [...history, state.image]) {
        if (img?.url && !urls.includes(img.url)) urls.push(img.url);
    }
    const selectedUrl = state.activeVersion >= 0 && history[state.activeVersion]?.url
        ? history[state.activeVersion].url
        : state.image?.url ?? null;
    const tools: Record<string, string> = {};
    const refs = media?.imageVersions ?? [];
    const metas = media?.imageVersionMeta ?? [];
    for (const url of urls) {
        const ref = refs.find(r => lookup(r) === url);
        const tag = takeToolTag(ref ? metas.find(m => m.ref === ref) : undefined);
        if (tag) tools[url] = tag;
    }
    return { urls, selectedUrl, tools };
}
