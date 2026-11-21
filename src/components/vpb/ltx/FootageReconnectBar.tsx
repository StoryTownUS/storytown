'use client';
/* Story Town — "Reconnect your footage" (edit-first, 2026-10-16).
   After a reload Chrome asks the user's OK again before the app may read linked files.
   This bar says so plainly, with ONE button (a user click is required by the browser).
   Files that were moved or deleted are named, never silently dropped. */
import { useEffect, useState, useCallback } from 'react';
import { getUnresolvedFootage, onUnresolvedFootageChange, rememberAssetLocal, reportOfflineFootage, type UnresolvedFootage } from './ltx-persist';
import { requestAccess, urlForLocal, linkState, folderLinksSupported, linkFilesFromFolder, pickLocalFiles } from '@/lib/local-footage';
import { bell } from '@/stores/error-log-store';
import { useEditorGetState } from '@ltx-editor/views/editor/editor-store';
import { useEditorActions } from '@ltx-editor/views/editor/editor-store';

export default function FootageReconnectBar() {
    const [items, setItems] = useState<UnresolvedFootage[]>(getUnresolvedFootage());
    const [, setBusy] = useState(false);
    const actions = useEditorActions();
    const getState = useEditorGetState();

    const reconnect = useCallback(async () => {
        setBusy(true);
        try {
            const askable = items.filter((i) => i.state === 'needs-permission');
            await requestAccess(askable.map((i) => i.localId));
            const still: UnresolvedFootage[] = [];
            for (const it of items) {
                if (it.state === 'lost') { still.push(it); continue; }   // nothing to reconnect: remake (H-RUN-109)
                const url = await urlForLocal(it.localId);
                if (url) actions.updateAsset(it.assetId, { path: url });
                else still.push({ ...it, state: await linkState(it.localId) });
            }
            setItems(still);
            if (still.length < items.length) bell(`Reconnected ${items.length - still.length} file${items.length - still.length === 1 ? '' : 's'}.`, 'success', undefined, 'Timeline');
        } finally { setBusy(false); }
    }, [items, actions]);

    /* RELINK OFFLINE MEDIA (2026-10-21, owner: "if the audio is offline it should tell the user … relink").
       Pick the folder once; every offline/missing file is found by NAME (sub-folders too) and linked —
       nothing uploaded. Without folder picking, pick the files themselves. */
    const relink = useCallback(async () => {
        const askable = items.filter((i) => i.state === 'needs-permission');
        const gone = items.filter((i) => i.state === 'offline' || i.state === 'missing');
        if (!askable.length && !gone.length) { bell('Every file is linked — nothing to relink.', 'info', undefined, 'Timeline'); return; }
        if (askable.length) await reconnect();          // the browser only needs your OK for these
        if (!gone.length) return;
        setBusy(true);
        try {
            const byName = new Map<string, { id: string; file: File }>();
            if (folderLinksSupported()) {
                for (const [k, v] of await linkFilesFromFolder(gone.map((g) => g.name))) byName.set(k, v);
            } else {
                for (const f of await pickLocalFiles()) byName.set(f.file.name.toLowerCase(), { id: f.id, file: f.file });
            }
            let n = 0;
            for (const g of gone) {
                const hit = byName.get(g.name.toLowerCase());
                if (!hit) continue;
                rememberAssetLocal(g.assetId, hit.id);                 // the saver stores the link, never the session URL
                actions.updateAsset(g.assetId, { path: URL.createObjectURL(hit.file) });
                n++;
            }
            const left = reportOfflineFootage(getState().editorModel.assets, items.filter((i) => i.state === 'needs-permission' || i.state === 'unsupported' || i.state === 'lost'));
            const still = left.filter((i) => i.state === 'offline' || i.state === 'missing');
            if (n) bell(`Relinked ${n} file${n === 1 ? '' : 's'}.`, 'success', undefined, 'Timeline');
            if (still.length) bell(`${still.length} file${still.length === 1 ? '' : 's'} still not found in that folder.`, 'warning', still.map((s) => s.name).join(', '), 'Timeline');
        } catch (e) {
            bell('Relink failed.', 'error', e instanceof Error ? e.message : String(e), 'Timeline');
        } finally { setBusy(false); }
    }, [items, actions, getState, reconnect]);
    useEffect(() => onUnresolvedFootageChange(() => setItems(getUnresolvedFootage())), []);
    // The "Offline — relink" tag on a clip in the timeline asks for the same Relink.
    useEffect(() => {
        const go = () => { void relink(); };
        window.addEventListener('st:relink-offline', go);
        return () => window.removeEventListener('st:relink-offline', go);
    }, [relink]);


    // Owner 2026-10-21: no banner. Offline clips are marked red on the timeline; Relink lives in
    // File → Relink Offline Media… and the clip's right-click menu (both fire 'st:relink-offline').
    return null;
}
