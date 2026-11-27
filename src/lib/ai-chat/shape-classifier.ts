/* ═══════════════════════════════════════════════════════════════
   Document Shape Classifier — the traffic cop (HANDOFF §10b #1)

   Deterministic. No LLM. Runs BEFORE any extraction spend:
   - beatsheet     → `BEAT N —` headers        → deterministic lane
   - screenplay    → INT./EXT. scene headings  → screenplay importer lane
   - visual-bible  → ALL-CAPS look sections    → deterministic lane
   - prose         → everything else           → /api/extract-document
                                                  (the treatment lane, LLM proposes);
                     `kind` says what prose it is: treatment / outline / prose
   Beats are found anywhere (H-RUN-12: "BEAT 1 — … BEAT 2 — …" pasted on ONE line read as prose):
   `beatSheetLines` puts each "BEAT N —" / "Beat N:" / numbered beat on its own line, and the
   beat-sheet mapper reads the same normalized text.
   A given input maps the same way twice.
   ═══════════════════════════════════════════════════════════════ */

export type DocShape =
    | { shape: 'beatsheet'; beatCount: number; beatTitles: string[] }
    | { shape: 'screenplay'; sceneCount: number }
    | { shape: 'visual-bible'; sections: string[] }
    | { shape: 'prose'; kind?: 'treatment' | 'outline' | 'prose' };

/* "BEAT 1 — The Noise" (em dash, en dash, or hyphen) — on its own line after beatSheetLines */
const BEAT_RE = /^\s*BEAT\s+\d+\s*[—–-]\s*(.+)$/gim;
/* A beat marker anywhere: "BEAT 2 —", "Beat 2:", "Beat 2." */
const BEAT_ANYWHERE = /(^|[\s.!?;])BEAT\s+(\d+)\s*[—–:.-]\s*/gi;
/* A numbered line: "1. …", "2) …" */
const NUMBERED = /^\s*(\d+)\s*[.)]\s+(\S.*)$/;

/**
 * The text with every beat on its own "BEAT N — title" line: inline markers are split, "Beat N:" becomes
 * "BEAT N —", and a numbered list under a "beats" / "beat sheet" title becomes BEAT lines. Words are kept.
 */
export function beatSheetLines(text: string): string {
    let out = text.replace(BEAT_ANYWHERE, (_m, pre: string, n: string) => `${pre.trim() ? pre.trim() : ''}\nBEAT ${n} — `)
        .replace(/^\n/, '');
    const lines = out.split('\n');
    const titled = lines.slice(0, 3).some((l) => /\bbeats?\b|\bbeat sheet\b/i.test(l) && !NUMBERED.test(l));
    const numbered = lines.filter((l) => NUMBERED.test(l)).length;
    if (titled && numbered >= 2) out = lines.map((l) => l.replace(NUMBERED, 'BEAT $1 — $2')).join('\n');
    return out;
}

/* "INT. KITCHEN", "EXT. STREET - NIGHT", "INT./EXT. CAR" */
const SCENE_HEADING_RE = /^\s*(?:INT\.|EXT\.|INT\.\/EXT\.|I\/E\.)\s/gim;

/* Visual-bible section headers — matched as exact ALL-CAPS lines
   (after stripping a "3. " numbering prefix), so prose mentioning
   "lighting" never false-positives. */
const BIBLE_SECTIONS = [
    'CINEMATOGRAPHY',
    'LIGHTING',
    'CAMERA LANGUAGE',
    'COLOR PALETTE',
    'COSTUME',
    'EDITING RHYTHM',
    'SOUND DESIGN',
    'VISUAL EFFECTS',
];

export function classifyDocumentShape(text: string): DocShape {
    /* Most-specific first: beatsheet beats screenplay beats bible. */
    const beats = [...beatSheetLines(text).matchAll(BEAT_RE)];
    if (beats.length >= 2) {
        return {
            shape: 'beatsheet',
            beatCount: beats.length,
            beatTitles: beats.map((m) => m[1].trim()),
        };
    }

    // ONE heading is enough: a one-scene screenplay (Klotho First) read as prose went to the AI scene builder,
    // which invented scenes + shots tied to no script line → the film twice once the script came in.
    const scenes = [...text.matchAll(SCENE_HEADING_RE)];
    if (scenes.length >= 1) {
        return { shape: 'screenplay', sceneCount: scenes.length };
    }

    const lines = text
        .split('\n')
        .map((l) => l.replace(/^\s*\d+\s*[.)]\s*/, '').trim());
    const sections = BIBLE_SECTIONS.filter((s) => lines.includes(s));
    if (sections.length >= 2) {
        return { shape: 'visual-bible', sections };
    }

    return { shape: 'prose', kind: proseKind(text) };
}

/** Prose is still told apart for the director: an outline (numbered / bulleted / ACT points) or a treatment
 *  (story told in paragraphs, or titled "Treatment"). Anything else stays plain prose. */
function proseKind(text: string): 'treatment' | 'outline' | 'prose' {
    const raw = text.split('\n').map((l) => l.trim()).filter(Boolean);
    if (/^\s*(treatment|film treatment)\b/im.test(raw.slice(0, 3).join('\n'))) return 'treatment';
    const points = text.split('\n').filter((l) => /^\s*(\d+\s*[.)]|[-*•●]|act\s+(\d+|[ivx]+)\b)/i.test(l)).length;
    if (/^\s*outline\b/im.test(raw.slice(0, 3).join('\n')) || (points >= 3 && points >= raw.length / 2)) return 'outline';
    const paragraphs = text.split(/\n\s*\n/).filter((p) => p.trim().split(/\s+/).length >= 25).length;
    return paragraphs >= 2 ? 'treatment' : 'prose';
}
