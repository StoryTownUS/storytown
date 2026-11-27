/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the BIN doors (AD-F9 · Hole #41, 2026-11-06)

   Live: the director asked the AD to show a Bin picture big and to rename a Bin item; the AD had
   no door for either (and wrote the item's internal id at him — Hole #45, see ad-plain-names).

   ONE action, TWO doors (vpbdev t_421893dc built the Bin side):
   - `renameBinItem` → bin-store `renameBinAsset(id, name)` — the SAME function behind the Bin's
     context menu "Rename" and double-click on the card name. Trims, refuses an empty name or an
     unknown id loudly, reads the name back, Ctrl+Z (inside an AD move the AD's step undo keeps it).
   - `showBinItem` → `openBinQuickLook(id)` (components/vpb/bin-quicklook-handle) — the SAME
     Quick Look viewer a double-click on the card opens; opens the Bin first when it is closed.
     No Bin mounted / unknown id → it throws → the real reason goes back (never "showing it").
   Identity by id (listBin's `[id …]`), never by position. Every result speaks the item's NAME,
   never its id. Lazy imports keep this module importable headless (the MCP child).
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import { binItemName } from './ad-plain-names';
import { useProjectStore } from '@/stores/project-store'; // ad-delete-tools already loads it with the registry

const fail = (message: string): ADToolResult => ({ ok: false, message });
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
const idOf = (args: Record<string, unknown>) => (typeof args.id === 'string' ? args.id.trim() : '');

/** The Bin item's name as the Bin card shows it, read live by id. */
async function nameOf(id: string): Promise<string | null> {
    const { readBinAssets } = await import('@/lib/bin-store');
    const a = readBinAssets().find((x) => x.id === id);
    return a ? binItemName(a) : null;
}

/** The Bin's Quick Look on screen, read back by id: 'shown' | 'empty' (no picture) | 'other' item | 'none'. */
export async function readQuickLook(id: string, waitMs = 2000): Promise<'shown' | 'empty' | 'other' | 'none'> {
    if (typeof document === 'undefined') return 'none';
    let last: 'shown' | 'empty' | 'other' | 'none' = 'none';
    for (let t = 0; t <= waitMs; t += 50) {
        const el = document.querySelector<HTMLElement>('.bin-ql-overlay');
        if (el) {
            const mine = (el.dataset.assetIds ?? '').split(' ').includes(id);
            last = !mine ? 'other' : el.dataset.hasMedia === 'yes' ? 'shown' : 'empty';
            if (last === 'shown') return last;
        }
        await new Promise((r) => setTimeout(r, 50));
    }
    return last;
}

export const showBinItem: ADTool = {
    key: 'showBinItem',
    area: 'project',
    label: 'Show a Bin item full size',
    description:
        "Show one Bin item (a picture, clip or sound) full size in the Bin's own viewer — the SAME view a double-click " +
        'on its card opens. Opens the viewer on top; the Bin itself is not opened. Pass the item id from listBin. Changes nothing. ' +
        'Tell the director the item by its name, never its id.',
    classification: 'reversible',
    params: [
        { id: 'id', type: 'string', required: true, description: 'The Bin item id (from listBin, the [id …] on its row).' },
    ],
    run: async (args) => {
        const id = idOf(args);
        if (!id) return fail('Which Bin item? Pass its id from listBin.');
        const name = await nameOf(id);
        try {
            const { openBinQuickLook } = await import('@/components/vpb/bin-quicklook-handle');
            openBinQuickLook(id);
        } catch (e) {
            return fail(reason(e));
        }
        const said = name ? `"${name}"` : 'that Bin item';
        // H-RUN-8 (live 2026-11-10): the AD said it was showing the picture while the viewer never opened. Read the
        // viewer back from the screen, by id: done only when Quick Look is up on THIS item with its picture.
        const seen = await readQuickLook(id);
        if (seen === 'none') return fail(`The Bin's viewer did not open on ${said}. Nothing is on screen.`);
        if (seen === 'other') return fail(`The Bin's viewer opened, but not on ${said}.`);
        if (seen === 'empty') return fail(`The Bin's viewer opened on ${said}, but its picture could not be loaded.`);
        return { ok: true, message: `Showing ${said} full size in the Bin (the same view as a double-click).`, data: { id, name } };
    },
};

export const renameBinItem: ADTool = {
    key: 'renameBinItem',
    area: 'project',
    label: 'Rename a Bin item',
    description:
        "Rename one Bin item — the SAME rename as the Bin's own Rename (right-click, or double-click the name). " +
        'Pass the item id from listBin and the new name. Ctrl+Z puts the old name back. ' +
        'Tell the director the item by its name, never its id.',
    classification: 'reversible',
    params: [
        { id: 'id', type: 'string', required: true, description: 'The Bin item id (from listBin, the [id …] on its row).' },
        { id: 'name', type: 'string', required: true, description: 'The new name, as the Bin card should show it.' },
    ],
    run: async (args) => {
        const id = idOf(args);
        if (!id) return fail('Which Bin item? Pass its id from listBin.');
        const name = typeof args.name === 'string' ? args.name : '';
        let r;
        try {
            const { renameBinAsset } = await import('@/lib/bin-store');
            r = renameBinAsset(id, name);
        } catch (e) {
            return fail(reason(e));
        }
        const from = binItemName({ label: r.from });
        if (!r.changed) return { ok: true, message: `"${r.to}" already has that name in the Bin — nothing changed.`, data: { id, name: r.to, from: r.from ?? null, changed: false } };
        return { ok: true, message: `Renamed "${from}" to "${r.to}" in the Bin. Ctrl+Z puts the old name back.`, data: { id, name: r.to, from: r.from ?? null, changed: true } };
    },
};

/* H-RUN-43 (live 2026-11-10): the AD could not delete a Bin item (a test picture was left behind — hand delete
   needed). The Bin's OWN delete (BinDrawer handleCtxDelete / bulk delete = project-store removeBinAsset), behind
   the usual approval card (destroys). Inside the AD's step the whole move is one Ctrl+Z (ad-step-undo). */
export const deleteBinItem: ADTool = {
    key: 'deleteBinItem',
    area: 'project',
    label: 'Delete a Bin item',
    description:
        "Delete one Bin item — the SAME delete as the Bin's own (right-click → Delete). Pass the item id from listBin. " +
        'The app asks the director first with a red Delete button; never ask in words as well. Ctrl+Z brings it back. ' +
        'Tell the director the item by its name, never its id.',
    classification: 'reversible',
    params: [
        { id: 'id', type: 'string', required: true, description: 'The Bin item id (from listBin, the [id …] on its row).' },
    ],
    destroys: (args) => {
        const a = useProjectStore.getState().project?.binAssets?.find((x) => x.id === idOf(args));
        return a ? `Delete "${binItemName(a)}" from the Bin? Ctrl+Z brings it back.` : null; // unknown → run() refuses loudly
    },
    run: async (args) => {
        const id = idOf(args);
        if (!id) return fail('Which Bin item? Pass its id from listBin.');
        const st = useProjectStore.getState();
        const a = st.project?.binAssets?.find((x) => x.id === id);
        if (!a) return fail(`There is no Bin item with id "${id}". Nothing was deleted. Use listBin for the real ids.`);
        const name = binItemName(a);
        st.removeBinAsset(id);
        if (useProjectStore.getState().project?.binAssets?.some((x) => x.id === id)) return fail(`Tried to delete "${name}" but it is still in the Bin.`);
        return { ok: true, message: `Deleted "${name}" from the Bin. Ctrl+Z brings it back.`, data: { id, name } };
    },
};

/* ad-takes-drawer (owner DECIDED 2026-11-14): the AD chat's media drawer = the Bin docked to the AD panel. The AD opens /
   tucks it and points at one item through `showDrawer` (stores/ad-drawer-store) — the SAME function the chat line's
   click calls. Read-back: the drawer's view state, and the drawer ON SCREEN (data-view / the item by id) when a page is up. */
async function readDrawer(open: boolean, id: string, waitMs = 1000): Promise<string | null> {
    const { useADDrawer } = await import('@/stores/ad-drawer-store');
    const s = useADDrawer.getState();
    if (s.view !== (open ? 'open' : 'tab')) return 'The drawer did not change.';
    if (id && s.focusId !== id) return 'The drawer did not point at that item.';
    if (typeof document === 'undefined') return null;
    for (let t = 0; t <= waitMs; t += 50) {
        const el = document.querySelector<HTMLElement>('[data-testid="ad-drawer"]');
        if (el && el.dataset.view === s.view && (!id || el.querySelector(`[data-bin-id="${CSS.escape(id)}"]`))) return null;
        await new Promise((r) => setTimeout(r, 50));
    }
    return 'The drawer is not on screen (the AD window is closed or showing the welcome).';
}

export const showTakesDrawer: ADTool = {
    key: 'showTakesDrawer',
    area: 'project',
    label: "Open or tuck the AD chat's media drawer",
    description:
        "Open (open=true) or tuck (open=false) the media drawer at the right edge of this chat — the Bin, showing what this chat " +
        'made or used — optionally pointed at one item (id from listBin). The SAME as clicking a "→ drawer" line. Changes nothing.',
    classification: 'reversible',
    params: [
        { id: 'open', type: 'boolean', required: true, description: 'true = slide it open over the chat, false = tuck it back into the thin tab at the window\'s right edge.' },
        { id: 'id', type: 'string', required: false, description: 'A Bin item id (from listBin) to point at.' },
    ],
    run: async (args) => {
        const open = args.open !== false;
        const id = idOf(args);
        try {
            const { showDrawer } = await import('@/stores/ad-drawer-store');
            showDrawer(open, id || null);
        } catch (e) {
            return fail(reason(e));
        }
        const wrong = await readDrawer(open, id);
        if (wrong) return fail(wrong);
        const name = id ? await nameOf(id) : null;
        const what = open ? `Opened the media drawer${name ? ` on "${name}"` : ''}.` : 'Tucked the media drawer back into its tab at the right edge.';
        return { ok: true, message: what, data: { open, id: id || null, name } };
    },
};

/** Registry order (newest tools go last — the cache order stays). */
export const AD_BIN_TOOLS: readonly ADTool[] = [showBinItem, renameBinItem];
