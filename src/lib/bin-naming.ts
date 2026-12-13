/* ═══════════════════════════════════════════════════════════════
   Bin Naming — self-describing "slate" filenames.

   The label (beat) is NOT unique — 14 shots can all read "BUILD — assess".
   The UNIQUE identity is the mediaKey (id-keyed, container invariant).
   This builds a name that is BOTH: readable AND unique, telling you the
   project, scene, shot, beat, kind, and take without opening the file.

     SunbloodClown_S1_01_ESTABLISHING_T1            (still)
     SunbloodClown_S1_01_BUILD_CLIP_T2              (video take 2)
     SunbloodClown_BIBLE_Raul_T2                    (bible entity)
   ═══════════════════════════════════════════════════════════════ */

import type { BinAsset, Project } from '@/lib/schema';
import { mediaRole } from '@/lib/bin-grouping';

const clean = (s: string) => (s || '').replace(/[\/\\:*?"<>|\n\r]+/g, '_').replace(/\s+/g, ' ').trim();
/** Collapse to a token (no spaces) for use inside a filename segment. */
const tok = (s: string) => clean(s).replace(/\s+/g, '');

/**
 * Short STABLE token from the id-keyed mediaKey (which is minted once, never
 * re-minted). This is what makes the slate a true unique ID: the readable
 * scene/shot part is order-based and can shift on reorder, but this suffix
 * never changes — so the filename stays unique and relink-safe in an NLE.
 */
function stableToken(mediaKey: string): string {
    let h = 0;
    for (let i = 0; i < mediaKey.length; i++) h = (Math.imul(h, 31) + mediaKey.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36).padStart(5, '0').slice(0, 5);
}

/**
 * The canonical, self-describing, UNIQUE media name (no extension).
 * THE single source of truth for every user-facing media name — Bin, download,
 * export, and any future NLE conform. Readable + unique + relink-stable.
 */
export function binSlateName(asset: BinAsset, project: Project | null): string {
    return `${slateBase(asset, project)}_${stableToken(asset.mediaKey)}`;
}

function slateBase(asset: BinAsset, project: Project | null): string {
    const proj = tok(project?.name || 'Project') || 'Project';
    const role = asset.fileKind === 'still' ? 'image' : asset.fileKind ?? mediaRole(asset.mediaKey);   // bin-labels: the file's own kind first
    const kind = role === 'video' ? 'CLIP' : role === 'audio' ? 'AUD' : null;

    // ── Shot-derived assets: Project_S{scene}_{shot}_{Beat}[_KIND]_T{take} ──
    if (asset.shotRowId && project) {
        const shot = project.shotRows.find(s => s.id === asset.shotRowId);
        if (shot) {
            const scene = (project.scenes || []).find(sc => sc.id === shot.sceneId);
            const sceneNo = ((scene?.order ?? 0) + 1);
            const shotNo = String((shot.order ?? 0) + 1).padStart(2, '0');
            const beat = tok(shot.beatLabel || asset.label || 'Shot') || 'Shot';
            const vers = role === 'video' ? (shot.media?.videoVersions || []) : (shot.media?.imageVersions || []);
            const ti = vers.indexOf(asset.mediaKey);
            const take = ti >= 0 ? ti + 1 : 1;
            const parts = [proj, `S${sceneNo}`, shotNo, beat];
            if (kind) parts.push(kind);
            parts.push(`T${take}`);
            return parts.join('_');
        }
    }

    // ── Bible entity: Project_BIBLE_{Name}_T{take} ──
    if (asset.entityId && project) {
        const ent = (project.bibleEntities || []).find(e => e.id === asset.entityId);
        const name = tok(ent?.name || asset.label || 'Entity') || 'Entity';
        const vers = ent?.media?.imageVersions || [];
        const ti = vers.indexOf(asset.mediaKey);
        const take = ti >= 0 ? ti + 1 : 1;
        return [proj, 'BIBLE', name, `T${take}`].join('_');
    }

    // ── Transition clip: Project_TRANS_{label} ──
    if (asset.transitionClipId) {
        return [proj, 'TRANS', tok(asset.label || asset.transitionClipId)].join('_');
    }

    // ── Fallback (imports / one-offs) ──
    return [proj, kind, tok(asset.label || 'asset')].filter(Boolean).join('_');
}

/** A saved recipe that is a CROP: the old Crop card's (`tool: 'crop'`) or an Image-editor / cropOnCanvas crop
 *  (`mode: 'crop'`, ImageRecipe `tool: 'Crop'`). Recook sends these to the Image editor's Crop, never a card. */
export function isCropRecipe(r: { tool?: unknown; params?: Record<string, unknown> } | null | undefined): boolean {
    return [r?.tool, r?.params?.mode, r?.params?.tool].some(v => String(v ?? '').toLowerCase() === 'crop');
}

/** The name an Image-editor result gets, on its canvas card AND in the Bin: "Crop of <source>" for a crop,
 *  "Edit of <source>" for any other edit (owner 2026-11-10 — never a bare "Project_asset_xxxxx"). */
export function editResultName(source: string | null | undefined, how?: { tool?: unknown; mode?: unknown } | null): string {
    const crop = [how?.tool, how?.mode].some(v => String(v ?? '').toLowerCase() === 'crop');
    const name = (source ?? '').trim().replace(/\.(png|jpe?g|webp)$/i, '') || 'picture';
    return `${crop ? 'Crop' : 'Edit'} of ${name}`;
}
