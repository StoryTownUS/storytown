/* ═══════════════════════════════════════════════════════════════
   Job 17b — the ONE function that turns a Blocking layer on / off.
   The "Show:" row's words (BlockingDiagram) and the AD's showInBlocking both call setBlockingLayer.
   View only: saved per user (editor-prefs-store, localStorage), never in the project — no shot,
   room or picture prompt changes, so it is not a Ctrl+Z step (clicking the word again turns it back).
   ═══════════════════════════════════════════════════════════════ */

import { useEditorPrefsStore } from '@/stores/editor-prefs-store';
import { BLOCKING_LAYERS, BLOCKING_LAYER_WORDS, isBlockingLayer, withLayer, type BlockingLayer } from '@/lib/coverage/blocking-layers';

/** The layers hidden right now (per user). */
export function blockingHiddenLayers(): BlockingLayer[] {
    return (useEditorPrefsStore.getState().blockingHidden ?? []).filter(isBlockingLayer);
}

/** Turn one Blocking layer on (shown) or off (hidden). Returns the hidden list after the change, read back from the store. */
export function setBlockingLayer(layer: BlockingLayer, on: boolean): BlockingLayer[] {
    if (!isBlockingLayer(layer)) {
        throw new Error(`"${String(layer)}" is not something Blocking can show or hide — say one of ${BLOCKING_LAYERS.map((l) => BLOCKING_LAYER_WORDS[l]).join(', ')}.`);
    }
    const st = useEditorPrefsStore.getState();
    st.setBlockingHidden(withLayer(st.blockingHidden, layer, on));
    const after = blockingHiddenLayers();
    if (after.includes(layer) === on) throw new Error(`Blocking could not ${on ? 'show' : 'hide'} the ${BLOCKING_LAYER_WORDS[layer].toLowerCase()}.`);
    return after;
}
