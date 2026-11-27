/* ═══════════════════════════════════════════════════════════════
   extract-shot-characters — "Extract characters into the Visual Bible"
   from a storyboard shot's picture.

   Job 27 (owner, 2026-11-01): moved out of VpbShotCard (it was a 👤 icon on
   the card picture) so the image editor's top bar can call the SAME code
   when opened from a shot:
   fetch → data URL → lib/storyboard-doors extractCharactersFromPicture (ONE run,
   storyboard-doors-3) → one Bible character per person found. Loud errors: a toast with the real reason.
   ═══════════════════════════════════════════════════════════════ */

import { appToast } from '@/hooks/use-app-toast';
import { extractCharactersFromPicture } from '@/lib/storyboard-doors';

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
        // storyboard-doors-3: the SAME run as the editor's Extras and the AD (lib/storyboard-doors) — portraits saved
        // durably (persistBibleImage), names by the one name rule. Was a second copy that kept a data: URL as the portrait.
        const people = await extractCharactersFromPicture({ dataUrl: await toDataUrl(imageUrl), groupName: `Shot ${shotNumber}`, worldContext });
        const lost = people.filter((p) => !p.portraitSaved).length;
        if (lost) appToast.error(`Made ${people.length} characters, but ${lost} portrait(s) couldn't be saved`, undefined, 'vpb-shot-card');
        else appToast.success(`Extracted ${people.length} character${people.length === 1 ? '' : 's'} from S${shotNumber}`);
        return people.length;
    } catch (err) {
        appToast.error('Could not extract characters', err instanceof Error ? err.message : String(err), 'vpb-shot-card');
        return 0;
    }
}
