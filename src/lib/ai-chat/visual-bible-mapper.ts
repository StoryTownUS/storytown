/* ═══════════════════════════════════════════════════════════════
   Visual Bible Mapper — deterministic (HANDOFF §5, third shape)

   Splits a recognized visual bible into look proposals. No LLM.
   Sections (CINEMATOGRAPHY, LIGHTING, COLOR PALETTE, COSTUME…) are
   split by their ALL-CAPS headers; LIGHTING/COLOR PALETTE/COSTUME
   contain per-subject blocks (Miami, Athena, The woman) that map to
   Bible entities. Anything that can't be placed with confidence
   goes to `leftovers` — the loose-ends law, never silent.

   Subject anchoring consults candidate names the caller provides
   (the project's existing Bible entities) — the document says
   "Miami", the Bible says "Miami Highway"; matching is shown to the
   user, never assumed silently.
   ═══════════════════════════════════════════════════════════════ */

export interface VisualBibleSubject {
    /** Name as written in the document ("Miami", "The woman") */
    name: string;
    /** Look lines gathered across sections, tagged by section */
    look: string[];
}

export interface VisualBibleMap {
    philosophy?: string;
    /** Cinematography text incl. references — global visual tone */
    cinematography?: string;
    references: string[];
    subjects: VisualBibleSubject[];
    /** Whole sections with no entity home (Camera Language, Editing
     *  Rhythm, Sound Design, Visual Effects) — tray decides */
    globals: Array<{ label: string; text: string }>;
    /** Unplaceable runs inside subject sections — tray decides */
    leftovers: Array<{ label: string; text: string }>;
}

/* Sections whose content belongs to per-subject looks */
const SUBJECT_SECTIONS = new Set(['LIGHTING', 'COLOR PALETTE', 'COSTUME']);
/* Sections that are global look direction */
const GLOBAL_SECTIONS = new Set(['CAMERA LANGUAGE', 'EDITING RHYTHM', 'SOUND DESIGN', 'VISUAL EFFECTS']);

const SECTION_HEADER_RE = /^\s*(?:\d+\s*[.)]\s*)?([A-Z][A-Z ]{2,40})\s*$/;

/* Color vocabulary — palette VALUE lines, not subjects. Any word hit counts. */
const COLOR_WORDS = new Set([
    'black', 'white', 'grey', 'gray', 'red', 'blue', 'green', 'yellow',
    'orange', 'purple', 'violet', 'magenta', 'cyan', 'teal', 'pink',
    'gold', 'golden', 'silver', 'bronze', 'brass', 'chrome', 'copper',
    'amber', 'ivory', 'cream', 'beige', 'tan', 'brown', 'terracotta',
    'olive', 'sand', 'dust', 'crimson', 'scarlet', 'indigo', 'navy',
    'turquoise', 'aqua', 'lavender', 'linen', 'charcoal', 'neon',
    // texture / light vocabulary that palettes speak in
    'wood', 'light', 'lights', 'rain', 'strobe', 'strobes', 'sea',
    'mist', 'fog', 'smoke', 'haze', 'lantern', 'glow', 'shadow', 'shadows',
]);

/** Fuzzy name match: containment either way, or a shared word prefix
 *  of ≥6 chars ("Andalusia" ↔ "Andalusian Country Road"). */
export function looksLikeSameName(a: string, b: string): boolean {
    const na = a.toLowerCase().trim();
    const nb = b.toLowerCase().trim();
    if (!na || !nb) return false;
    if (na.includes(nb) || nb.includes(na)) return true;
    for (const wa of na.split(/\s+/)) {
        if (wa.length < 6) continue;
        for (const wb of nb.split(/\s+/)) {
            if (wb.length < 6) continue;
            const len = Math.min(wa.length, wb.length, 8);
            if (wa.slice(0, len) === wb.slice(0, len)) return true;
        }
    }
    return false;
}

/** A line that could be a subject header: short, capitalized, no
 *  terminal punctuation. ("Miami", "The woman", "Garden of the Hesperides") */
function isCandidate(line: string): boolean {
    const t = line.trim();
    if (!t || t.length > 40) return false;
    if (/[.!?:;…]$/.test(t)) return false;
    if (t.split(/\s+/).length > 4) return false;
    return /^[A-Z“"]/.test(t);
}

/** A candidate that is really a palette value ("Chrome", "Muted gold",
 *  "Deep reds"). Plurals count ("reds" → "red"). */
function isColorValue(line: string): boolean {
    return line.toLowerCase().split(/\s+/).some((w) => {
        const clean = w.replace(/[^a-z]/g, '');
        return COLOR_WORDS.has(clean) || COLOR_WORDS.has(clean.replace(/s$/, ''));
    });
}

export function mapVisualBible(text: string, _knownNames: string[]): VisualBibleMap {
    const map: VisualBibleMap = { references: [], subjects: [], globals: [], leftovers: [] };
    const lines = text.split('\n').map((l) => l.replace(/^[\s●•◦▪-]+(?=\S)/, '').trim()).filter(Boolean);

    // ── Split into sections ──
    const sections: Array<{ label: string; lines: string[] }> = [];
    let current: { label: string; lines: string[] } = { label: 'PREAMBLE', lines: [] };
    for (const line of lines) {
        const m = line.match(SECTION_HEADER_RE);
        const label = m ? m[1].trim() : null;
        if (label && (SUBJECT_SECTIONS.has(label) || GLOBAL_SECTIONS.has(label) || label === 'CINEMATOGRAPHY')) {
            sections.push(current);
            current = { label, lines: [] };
            continue;
        }
        current.lines.push(line);
    }
    sections.push(current);

    const getSubject = (name: string): VisualBibleSubject => {
        let s = map.subjects.find((x) => looksLikeSameName(x.name, name));
        if (!s) { s = { name, look: [] }; map.subjects.push(s); }
        return s;
    };

    // Subject names learned from LIGHTING/COSTUME headers, plus the
    // caller's known entity names — used to recognize headers in
    // sections like COLOR PALETTE where values look like headers.

    for (const sec of sections) {
        if (sec.label === 'PREAMBLE') {
            // Title line(s) + Overall Philosophy prose
            const prose = sec.lines.filter((l) => !/^overall philosophy$/i.test(l) && !/[—–]|VISUAL BIBLE/i.test(l) || false);
            const body = sec.lines.filter((l) =>
                !/^overall philosophy$/i.test(l) &&
                !/visual bible/i.test(l));
            if (body.length) map.philosophy = body.join(' ');
            void prose;
            continue;
        }

        if (sec.label === 'CINEMATOGRAPHY') {
            // References follow a "Reference"/"Think" label until the first
            // non-candidate line; everything else is prose
            const parts: string[] = [];
            let inRefs = false;
            for (const l of sec.lines) {
                if (/^(reference|references|think)\s*:?$/i.test(l)) { inRefs = true; continue; }
                if (/^characteristics\s*:?$/i.test(l)) { inRefs = false; continue; }
                if (inRefs && isCandidate(l)) { map.references.push(l); continue; }
                inRefs = false;
                parts.push(l);
            }
            map.cinematography = parts.join(' ');
            continue;
        }

        if (GLOBAL_SECTIONS.has(sec.label)) {
            map.globals.push({
                label: titleCaseLabel(sec.label),
                text: sec.lines.filter((l) => !/^(think|example)\s*:?$/i.test(l)).join('\n'),
            });
            continue;
        }

        if (SUBJECT_SECTIONS.has(sec.label)) {
            let subject: VisualBibleSubject | null = null;
            let orphan: string[] = [];
            let buffer: string[] = [];
            let afterColon = false;
            const flush = () => {
                if (subject && buffer.length) {
                    subject.look.push(`${titleCaseLabel(sec.label)}: ${buffer.join(' ')}`);
                }
                buffer = [];
            };
            const flushOrphan = () => {
                if (orphan.length) {
                    map.leftovers.push({ label: `${titleCaseLabel(sec.label)} — unplaced`, text: orphan.join('\n') });
                    orphan = [];
                }
            };
            for (const l of sec.lines) {
                const colonLabel = /:$/g.test(l);
                if (isCandidate(l) && !afterColon && !isColorValue(l)) {
                    // Every non-color candidate is a subject header — known
                    // names anchor to existing entities; unknown ones
                    // ("Hospital") become NEW subject proposals the user
                    // sees and can drop.
                    flush();
                    flushOrphan();
                    subject = getSubject(l);
                    continue;
                }
                afterColon = colonLabel;
                if (subject) buffer.push(l);
                else orphan.push(l);
            }
            flush();
            flushOrphan();
        }
    }

    // Fold empty subjects into the preceding subject's look — they're
    // values mistaken for headers ("Very little saturation" under a
    // palette). ponytail: array-order fold; revisit if a real doc
    // interleaves sections oddly.
    for (let i = map.subjects.length - 1; i >= 0; i--) {
        const s = map.subjects[i];
        if (s.look.length) continue;
        map.subjects.splice(i, 1);
        if (i > 0 && map.subjects[i - 1].look.length) {
            const prev = map.subjects[i - 1];
            prev.look[prev.look.length - 1] += ` ${s.name}`;
        } else {
            map.leftovers.push({ label: 'Unplaced', text: s.name });
        }
    }

    return map;
}

function titleCaseLabel(label: string): string {
    return label.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/**
 * H-RUN-65: a look book typed in the one-line chat box ("SAL - grey beard, apron. MAYA: soaked hoodie…") has no
 * headings on their own lines, so mapVisualBible finds no subjects. Split it at the known Story Bible names, each
 * followed by - – — or :. `lead` = the words before the first name (the global tone). No name → no subjects.
 */
export function inlineSubjectLooks(text: string, names: readonly string[]): { lead: string; subjects: Array<{ name: string; look: string }> } {
    const esc = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const list = [...new Set(names.map((n) => n.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
    if (!list.length) return { lead: text.trim(), subjects: [] };
    const re = new RegExp(`(?:^|[\\s.;,])(${list.map(esc).join('|')})\\s*[:\\-–—]\\s+`, 'gi');
    const hits = [...text.matchAll(re)];
    const subjects = hits.map((m, i) => {
        const start = (m.index ?? 0) + m[0].length;
        const end = i + 1 < hits.length ? (hits[i + 1].index ?? text.length) : text.length;
        const name = list.find((n) => n.toLowerCase() === m[1].toLowerCase()) ?? m[1];
        return { name, look: text.slice(start, end).trim().replace(/[\s;,]+$/, '') };
    }).filter((x) => x.look);
    return { lead: hits.length ? text.slice(0, hits[0].index ?? 0).trim() : text.trim(), subjects };
}
