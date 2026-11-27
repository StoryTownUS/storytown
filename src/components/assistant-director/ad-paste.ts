/* ═══════════════════════════════════════════════════════════════
   AD-F7 · What a paste in the AD box does — on EVERY screen (owner: paste = import, everywhere).
   The box is a one-line <input>: a pasted script left to the browser loses every line break. So:
     - pasted FILES → the file door (same road as "+" and a drop);
     - pasted text that looks like a document → the paste door (routeDocumentText, the welcome's own),
       with the text exactly as pasted, and whatever the director already typed in the box goes along
       as his message (like a drop + a message);
     - anything shorter → 'box': the browser pastes it into the box as today.
   ═══════════════════════════════════════════════════════════════ */

import { looksLikePastedDocument } from './ad-welcome';

export type PasteDoors = {
    files: (files: File[]) => void;
    /** `said` = what the director typed in the box before pasting (trimmed; '' when nothing). */
    document: (text: string, said: string) => void;
};

/** Decide and run. 'box' = do nothing (let the paste land in the box); anything else = prevent the default. */
export function takePaste(clip: { files: File[]; text: string }, box: string, doors: PasteDoors): 'files' | 'document' | 'box' {
    if (clip.files.length) { doors.files(clip.files); return 'files'; }
    if (!looksLikePastedDocument(clip.text)) return 'box';
    doors.document(clip.text, box.trim());
    return 'document';
}
