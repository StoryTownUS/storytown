/* ═══════════════════════════════════════════════════════════════
   extract-shot-characters — "Extract characters into the Visual Bible"
   from a storyboard shot's picture.

   Job 27 (owner, 2026-11-01): moved out of VpbShotCard (it was a 👤 icon on
   the card picture) so the image editor's top bar can call the SAME code
   when opened from a shot. Body is the card's old handleExtractCharacters,
   unchanged: fetch → data URL → /api/bible/extract-individuals → one Bible
   character per person found. Loud errors: a toast with the real reason.
   ═══════════════════════════════════════════════════════════════ */

import { getLLMKeyBag } from '@/lib/llm/llm-keys-client';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { appToast } from '@/hooks/use-app-toast';

export interface ExtractShotCharactersInput {
    /** The picture to read (data:, blob:, or http URL). */
    imageUrl: string;
    /** Shot number shown to the user ("Shot 3", "from S3"). */
    shotNumber: string | number;
    /** The project/concept title, sent as world context. */
    worldContext: string;
}

async function toDataUrl(url: string): Promise<string> {
    if (url.startsWith('data:')) return url;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Could not fetch image');
    const blob = await res.blob();
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

/** Find the people in a shot's picture and add each one to the Visual Bible as a character.
 *  Reports success / failure itself (toast) and resolves to the number added (0 on failure). */
export async function extractShotCharacters({ imageUrl, shotNumber, worldContext }: ExtractShotCharactersInput): Promise<number> {
    try {
        const dataUrl = await toDataUrl(imageUrl);
        const res = await fetch('/api/bible/extract-individuals', {
            method: 'POST',
            headers: await getAuthHeaders(),
            body: JSON.stringify({
                imageUrl: dataUrl,
                groupName: `Shot ${shotNumber}`,
                worldContext,
                // BRIDGE-S5d: the whole LLM key bag — the route reads it with llmKeysFromBody.
                llmKeys: getLLMKeyBag(),
            }),
        });
        if (!res.ok) {
            const err = await res.json().catch(() => ({})) as { error?: string };
            throw new Error(err.error || `HTTP ${res.status}`);
        }
        const data = await res.json() as { individuals?: { name: string; description: string; imageUrl: string }[] };
        if (!data.individuals?.length) throw new Error('No characters found in image');
        const { addCharacter } = await import('@/lib/bible-actions');
        data.individuals.forEach(ind => {
            addCharacter({
                id: `char-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                name: ind.name,
                imageUrl: ind.imageUrl,
                description: ind.description,
                shotIds: [],
                appearance: { raceOrSpecies: '', gender: 'Unspecified', age: '', hair: '', clothing: '', distinguishing: '' },
                personality: '',
                firstAppearanceShotId: '',
            } as any);
        });
        appToast.success(`Extracted ${data.individuals.length} character${data.individuals.length === 1 ? '' : 's'} from S${shotNumber}`);
        return data.individuals.length;
    } catch (err) {
        appToast.error('Could not extract characters', err instanceof Error ? err.message : String(err), 'vpb-shot-card');
        return 0;
    }
}
