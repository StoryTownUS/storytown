/* G-31 (Axon 2026-11-24): the brain's NAME comes from the same lookup the call uses. Live: the AD panel said
   "Gemini 3.6 Flash" for a whole Inkling 2 Small run — the picker kept the brain it read at mount, the call
   re-read the saved pick on every send. Now both read `getSelectedBrain()` and find the manifest with
   `brainManifest` (llmClient.resolveManifestLLM uses it too). PURE + client-safe. */

import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { currentBrain } from '@/lib/studio-bridge/retired-models';
import type { ProviderManifest } from '@/lib/studio-bridge/types';

/** The manifest a brain's provider part names ("openrouter", "openrouter-llm", "google"). */
export function brainManifest<M extends Pick<ProviderManifest, 'id'>>(manifests: readonly M[], provider: string): M | undefined {
    return manifests.find((m) => m.id === provider || m.id === `${provider}-llm` || m.id.replace(/-llm$/, '') === provider);
}

/** The name to show for a saved brain "provider:model": the manifest model's own name, else the real id in plain
 *  words — never another model's name. No brain = "Auto". */
export function brainName(saved: string | undefined): string {
    const brain = currentBrain(saved).brain; // the resolvers run the same retired-model replacement
    if (!brain) return 'Auto';
    const i = brain.indexOf(':');
    const provider = i < 0 ? brain : brain.slice(0, i);
    const model = i < 0 ? undefined : brain.slice(i + 1);
    const m = brainManifest(PROVIDERS.filter((p) => p.capabilities.includes('llm-chat')), provider);
    if (!model) return m?.organization ?? brain;
    return m?.models.find((x) => x.id === model)?.name ?? model;
}
