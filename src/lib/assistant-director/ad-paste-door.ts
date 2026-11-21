/* ═══════════════════════════════════════════════════════════════
   AD-F7 · The paste door for a document (React-free).
   A dropped file and a pasted script become the SAME three chat turns: "📄 <name>" (the director's
   visible line), the "Read …" step, and the hidden note with the text (ad-loop documentNote). The text
   is also held in the reader AND as a File (holdDocument, AD-F12) so the AD opens it scene by scene and
   importScreenplay can bring a PASTED script in too (AD-F6 carry). Used by use-assistant-director readDocument.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTurn } from '@/stores/ad-conversation-store';
import { documentNote } from './ad-loop';
import { holdDocument, holdPastedDocument } from './ad-script-tools';

/** Hold the document (reader words, line breaks kept, AND a File for importScreenplay — AD-F12) and return the
 *  turns that hand it to the AD. `file` = the real dropped file, kept as the original; a paste has none. */
export function documentTurns(name: string, text: string, pages?: number, file?: File): ADTurn[] {
    // A paste (no file) gets its own name ("Pasted text", "Pasted text 2"…) so two pastes never overwrite (AD-F12).
    let fileName = name;
    if (file) holdDocument(name, text, file);
    else fileName = holdPastedDocument(text, name);
    return [
        { role: 'user', content: `📄 ${fileName}` },
        { role: 'assistant', content: '', step: `Read “${fileName}”${pages ? ` · ${pages} page${pages === 1 ? '' : 's'}` : ''}` },
        { role: 'user', hidden: true, content: documentNote(fileName, text) },
    ];
}
