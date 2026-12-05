/* ═══════════════════════════════════════════════════════════════
   THE AD'S REPLY IS CHECKED AGAINST THE SHOT (owner 2026-12-02, shot plan Step 8). PURE, no store, no AI call.
     shotFramesOf    AppFacts.shotFrames: who each shot really holds, by name. Only from readShot (lib/shot-read).
     shotFrameLine   the app's own line for one shot: what replaces a false sentence.
     frameClaims     the sentences of a reply that say who is in a shot (or that it agrees), each judged.
   ad-claim-proof's 'shot-frame' row calls frameClaims; ad-loop `holdShotFrames` replaces what it holds.
   ponytail: word rules, English. A wording they do not know is not judged (never held by mistake); a new one = a line
   here + a line in shot-agrees-words.test.ts.
   ═══════════════════════════════════════════════════════════════ */
import type { Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { readShot } from '@/lib/shot-read';
import { openFindingWords, peopleWords, type ShotOutside } from '@/lib/shot-agreement';
import { shotListNames } from '@/lib/coverage/shot-truth';
import { receiptText, sentencesOf, straightQuotes, type ADReceipt } from './ad-honesty';

/** One shot, by name. */
export interface ShotFrameFact {
    /** false = no camera yet: the people are the words' people. */
    byCamera: boolean;
    firstFrame: string[];
    inTheShot: string[];
    comesIn: string[];
    goesOut: string[];
    /** In the scene, in none of the shot. */
    offFrame: string[];
    /** Not in the room when it starts (and not coming in during it). */
    outOfRoom: string[];
    /** Whom the words (or the director's own pick) are about: "everyone". */
    meant: string[];
    /** Every open warning of the shot (openFindingWords); one marked "on purpose" is not open. */
    openWarnings: string[];
}

export function shotFramesOf(p: Project, lines: readonly ScreenplayLine[], outside: (row: Project['shotRows'][number]) => ShotOutside = () => ({})): Record<string, ShotFrameFact> {
    const names = shotListNames(p.scenes, p.shotRows, [...lines]);
    const out: Record<string, ShotFrameFact> = {};
    for (const row of p.shotRows) {
        const read = readShot(p, row.id, lines), name = names.get(row.id);
        if (!read || !name) continue;
        const said = (ids: readonly string[]) => p.bibleEntities.filter((e) => ids.includes(e.id)).map((e) => e.name);
        const inShot = new Set(read.cast), away = (read.start?.away ?? []).filter((id) => !inShot.has(id));
        const meant = [...new Set([...read.words.named, ...read.meant])];
        out[name.toUpperCase()] = {
            byCamera: read.byCamera, firstFrame: said(read.firstFrame), inTheShot: said(read.cast),
            comesIn: said(read.during.comesIn.filter((id) => inShot.has(id))), goesOut: said(read.during.goesOut.filter((id) => inShot.has(id))),
            offFrame: said([...read.offFrame, ...meant.filter((id) => !inShot.has(id) && !away.includes(id))]),
            outOfRoom: said(away), meant: said(meant),
            openWarnings: openFindingWords(name, row, read, p.bibleEntities, outside(row)),
        };
    }
    return out;
}

const list = (names: readonly string[]) => peopleWords(names, names.map((n) => ({ id: n, name: n })));
const are = (names: readonly string[]) => (names.length > 1 ? 'are' : 'is');

/** "1A's first frame holds Sal and Maya; DEKE, WALT and JUNE are off frame." */
export function shotFrameLine(shot: string, f: ShotFrameFact): string {
    if (!f.byCamera) return `${shot} has no camera yet; its words name ${list(f.inTheShot)}.`;
    return [
        `${shot}'s first frame holds ${list(f.firstFrame)}`,
        ...(f.comesIn.length ? [`${list(f.comesIn)} ${f.comesIn.length > 1 ? 'come' : 'comes'} in`] : []),
        ...(f.goesOut.length ? [`${list(f.goesOut)} ${f.goesOut.length > 1 ? 'go' : 'goes'} out`] : []),
        ...(f.offFrame.length ? [`${list(f.offFrame)} ${are(f.offFrame)} off frame`] : []),
        ...(f.outOfRoom.length ? [`${list(f.outOfRoom)} ${are(f.outOfRoom)} not in the room`] : []),
    ].join('; ') + '.';
}

const warningLine = (shot: string, f: ShotFrameFact) => (f.openWarnings.length ? `${shot}: ${f.openWarnings.join(' ')}` : `${shot} has no open warnings.`);

/** A reply may be about this at all (cheap: asked before any fact is read). */
export const mayNameAShot = (text: string): boolean =>
    /\b(?:in|off|out of|on|frame|camera|cast|previs|warnings?|words|room|holds?|sees?|starts?|missing)\b/i.test(text)
    && /\b\d+[A-Z]{1,2}\b|\b(?:frame|camera|everyone|everybody|nobody|no one|cast|previs)\b|\ball\b/i.test(text);

/** One judged sentence. `ok` = it agrees with the shot; `line` = what the app says instead; `names` = who proof must name. */
export interface FrameClaim { sentence: string; shot: string; ok: boolean; line: string; names: string[] }

const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CODE = String.raw`(?:shot\s+)?\d+[A-Z]{1,2}`;
const CODES = `${CODE}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)${CODE})*`;
const NUM: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, both: 2 };
const ADV = String.raw`(?:(?:now|still|also|already|currently|really|all|both|just|only|then|actually|fully|clearly)\s+)*`;
/** A plan, a wish, a guess or what the WORDS say: never a claim about the frame. */
const NOT_SAID = /\?|\b(?:want me|shall i|should|would|could|can|if|once|when you|let me|i'll|i will|will|going to|about to|plan to|so that|so everyone|needs? to|has to|have to|must|wants?|supposed|meant to|mentioned|heard|voice|words? names?|script (?:names?|says|has|puts)|was|were|before)\b/i;

/** Every sentence of `reply` that says who is in a shot, judged against `frames`. */
export function frameClaims(reply: string, frames: Readonly<Record<string, ShotFrameFact>>, people: readonly string[], director = ''): FrameClaim[] {
    const codesIn = (t: string) => [...t.matchAll(/\b(?:(shot)\s+)?(\d+[A-Z]{1,2})\b/gi)]
        .filter((m) => frames[m[2].toUpperCase()] && (m[1] || m[2] === m[2].toUpperCase())).map((m) => ({ code: m[2].toUpperCase(), at: m.index! }));
    // a person by their whole name, or by its first word when nobody else has it
    const alias = new Map<string, string>();
    for (const n of people) alias.set(n.toLowerCase(), n);
    for (const n of people) {
        const first = n.split(/\s+/)[0].toLowerCase();
        if (first.length > 2 && first !== 'the' && !alias.has(first) && people.filter((x) => x.split(/\s+/)[0].toLowerCase() === first).length === 1) alias.set(first, n);
    }
    const NAME = alias.size ? `(?:${[...alias.keys()].sort((a, b) => b.length - a.length).map(esc).join('|')})` : '(?!)';
    const ONE = `(?:the\\s+)?${NAME}(?!['\\w])`;
    const NAMES = `${ONE}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+|\\s*&\\s*)${ONE})*`;
    const EVERY = String.raw`(?:everyone|everybody|all (?:of them|(?:the )?\d+|(?:the )?(?:two|three|four|five|six|seven|eight|nine|ten)|the (?:cast|characters|people))|the (?:whole|full|entire) cast)(?: of them| people| characters)?`;
    const NONE = String.raw`(?:nobody|no one|no people|no characters|none of them)`;
    const WHO = `(?<who>${NAMES}|${EVERY}(?:,?\\s+(?:except|but|besides|apart from|other than)\\s+(?<but>${NAMES}))?|${NONE})`;
    const namesIn = (t: string) => [...new Set([...t.matchAll(new RegExp(`(?<!\\w)${NAME}(?!['\\w])`, 'gi'))].map((m) => alias.get(m[0].toLowerCase())!))];
    const FRAME = String.raw`(?:first|opening|starting|start)\s+frame`;
    const person = new RegExp(`(?<![\\w'])(?<not>not\\s+)?${WHO}\\s*(?<cop>\\s(?:is|are|stays?|remains?)(?:n't|\\s+not|\\s+no longer)?|'s|'re|\\s(?:appears?|shows? up))\\s+(?<mid>${ADV}(?:not\\s+|no longer\\s+)?${ADV})(?<rest>[^;:—]*)`, 'gi');
    const shotHas = new RegExp(`(?:(?<codes>${CODES})(?:'s)?|\\bthe camera|\\bthe frame)(?:'s)?\\s+(?<part>(?:the\\s+)?(?:${FRAME}|frame|camera|cast|shot)\\s+)?(?<neg>(?:does not|doesn't|no longer|never)\\s+)?(?<mid>${ADV})(?<verb>holds?(?!\\s+(?:on|still|for)\\b)|sees?|shows?|has|have|includes?|contains?|fits?|is missing|misses|leaves out)\\s+(?<just>(?:only|just)\\s+)?(?:both\\s+)?${WHO}`, 'gi');
    const label = new RegExp(`(?:^|[\\s*(-])(?<part>${FRAME}|in frame|in the shot|cast)(?: of ${CODE})?\\s*:\\s*${WHO}`, 'gi');
    const pose = new RegExp(`(?<![\\w'])${WHO}\\s+(?:(?:is|are)\\s+${ADV}(?:standing|sitting|lying|kneeling|waiting|on|at|by|beside|under|behind)|stands?|sits?|lies|kneels?|waits?)\\b(?! not)`, 'gi');

    const out: FrameClaim[] = [];
    let last = codesIn(director).length === 1 ? codesIn(director)[0].code : Object.keys(frames).length === 1 ? Object.keys(frames)[0] : undefined;
    for (const raw of sentencesOf(reply)) {
        const s = straightQuotes(raw).replace(/["“][^"“”\n]*["”]/g, '"…"').replace(/[*_`]+/g, '');
        const codes = codesIn(s);
        const carried = last;
        if (codes.length) last = codes[codes.length - 1].code;
        if (/\?/.test(s)) continue;
        const put = (shot: string, ok: boolean, names: string[], line = shotFrameLine(shot, frames[shot])) => out.push({ sentence: raw, shot, ok, line, names });
        let from = 0;
        for (const seg of s.split(/(?<=[;—])/)) {
            const start = from; from += seg.length;
            if (NOT_SAID.test(seg)) continue;
            const here = codesIn(seg), end = /\b(?:last frame|end frame|by the end|at the end|ends? on)\b/i.test(seg);
            /** The shots a match at `at` is about: named in `own`, else the last one said before it, else the sentence's, else the one carried. */
            const shotsOf = (own: string, at: number): string[] => {
                const named = [...new Set(codesIn(own).map((c) => c.code))];
                if (named.length) return named;
                const one = [...codes].reverse().find((c) => c.at <= start + at)?.code ?? codes[0]?.code ?? carried;
                return one ? [one] : [];
            };
            const judge = (shot: string, who: string, but: string | undefined, positive: boolean, first: boolean, exact: boolean) => {
                const f = frames[shot], holds = new Set(first && !end ? f.firstFrame : f.inTheShot), w = who.toLowerCase();
                const spared = but ? namesIn(but) : [];
                const said = namesIn(but ? who.slice(0, who.length - but.length) : who);
                let ok: boolean;
                if (new RegExp(`^${NONE}$`).test(w)) ok = positive ? holds.size === 0 : f.meant.every((n) => holds.has(n));
                else if (!said.length) {
                    const n = Number(/\d+/.exec(w)?.[0]) || NUM[/\b(two|three|four|five|six|seven|eight|nine|ten)\b/.exec(w)?.[0] ?? ''] || 0;
                    const all = f.meant.filter((x) => !spared.includes(x)).every((x) => holds.has(x)) && holds.size >= n - spared.length && !spared.some((x) => holds.has(x));
                    ok = positive ? all : !all;
                } else if (!positive) ok = said.every((n) => !holds.has(n));
                else {
                    const rest = namesIn(s);   // named later in the same sentence = not left out of it
                    const need = first && !end ? f.firstFrame : f.firstFrame.filter((n) => !f.goesOut.includes(n));
                    ok = said.every((n) => holds.has(n)) && (!exact || end || need.every((n) => rest.includes(n)));
                }
                put(shot, ok, f.byCamera && first ? f.firstFrame : f.inTheShot);
            };
            for (const m of seg.matchAll(person)) {
                const g = m.groups!, rest = g.rest.trim();
                // a person further on in the same words ("… are in 1A, Walt is off frame") has a match of their own
                const word = /^(?:visible |seen |shown |held |included |present |standing |sitting )?in (?:the )?(?:room (?:of|in) )?(?:(?:(first|opening|starting|start) )?frame|shot(?! list)|cast|(?:shot )?\d+[A-Z]{1,2}\b)/i.exec(rest);
                const bare = /^in\s*[.!]?$/i.test(rest) && !namesIn(g.who).length;
                const off = /^(?:off[- ]?(?:frame|screen|camera)|out of (?:the )?(?:frame|shot)|outside (?:the|of the) frame|missing\b|absent\b|left out\b|cut off\b|not in the room)/i.exec(rest);
                if ((!word && !bare && !off) || /\bof the (?:film|movie|project|story|scene)\b/i.test(rest)) continue;
                const neg = !!g.not !== /n't|\bnot\b|no longer/i.test(`${g.cop} ${g.mid}`);
                const positive = off ? neg : !neg;
                // "no one is missing" = everyone is in
                const first = /\b(?:first|opening|start|starting) frame\b|\bin (?:the )?frame\b|\bcamera\b|\bat the start\b/i.test(seg) || (!!off && !/missing|absent|left out/i.test(off[0]));
                const cut = rest.split(/,| and (?!\d)| but | while | with /)[0];
                for (const shot of shotsOf(/\d/.test(cut) ? cut : rest.slice(0, 60), m.index!)) {
                    if (off && new RegExp(`^${NONE}$`, 'i').test(g.who)) judge(shot, 'everyone', undefined, true, first, false);
                    else judge(shot, g.who, g.but, positive, first, /\bonly\b/i.test(seg.slice(Math.max(0, m.index! - 6), m.index! + g.who.length + 12)));
                }
            }
            for (const m of seg.matchAll(shotHas)) {
                const g = m.groups!;
                const missing = /missing|misses|leaves out/i.test(g.verb);
                const first = /\b(?:first|opening|start|starting) frame\b|\bframe\b|camera/i.test(`${m[0].slice(0, m[0].length - g.who.length)}`);
                const exact = (/^(?:holds?|sees?)$/i.test(g.verb) || !!g.just || /\bonly|just\b/i.test(g.mid)) && !/\balso\b/i.test(g.mid);
                for (const shot of shotsOf(g.codes ?? '', m.index!)) {
                    if (missing && new RegExp(`^${NONE}$`, 'i').test(g.who)) judge(shot, 'everyone', undefined, true, first, false);
                    else judge(shot, g.who, g.but, missing === !!g.neg, first, exact);
                }
            }
            for (const m of seg.matchAll(label)) for (const shot of shotsOf(m[0], m.index!)) judge(shot, m.groups!.who, m.groups!.but, true, /frame/i.test(m.groups!.part), true);
            // where someone stands, for a NAMED shot they are not in the room of
            if (here.length) for (const m of seg.matchAll(pose)) for (const shot of shotsOf('', m.index!)) {
                const gone = namesIn(m.groups!.who).filter((n) => frames[shot].outOfRoom.includes(n));
                if (gone.length) put(shot, false, gone);
            }
            const shot = here[0]?.code ?? codes[0]?.code ?? carried;
            if (!shot) continue;
            const f = frames[shot];
            // the app has no read that compares a picture with a previs: only a tool result of this turn may say it
            if (/\bprevis\b/i.test(seg) && /\b(?:picture|image|still|photo|frame)\b/i.test(seg) && /\b(?:match(?:es)?|agrees?|identical|same|lines? up)\b/i.test(seg) && !/\bnot\b|n't|\bdon't\b/i.test(seg)) {
                put(shot, false, ['previs', 'match'], `${shotFrameLine(shot, f)} The app has not compared ${shot}'s picture with its previs.`);
            }
            if (/\bno (?:open |orange )?warnings?\b|\b(?:agrees?|match(?:es)?) with (?:its|the) words\b|\bthe words and the first frame agree\b/i.test(seg) && !/\bn't\b|\bnot\b/i.test(seg)) {
                put(shot, !f.openWarnings.length, [], warningLine(shot, f));
            } else if (/\b(?:has|shows|there(?:'s| is)) (?:still )?(?:a|an|one|the) (?:open |orange )*warning\b|\bdisagrees with its words\b/i.test(seg) && !/on purpose/i.test(s)) {
                put(shot, f.openWarnings.length > 0, [], warningLine(shot, f));
            }
        }
    }
    return out;
}

/** Does a tool result of this turn say it: a lined-script read of the shot's scene, or a result naming the shot and these people. */
export function frameProof(c: Pick<FrameClaim, 'shot' | 'names'>, receipts: readonly ADReceipt[]): boolean {
    const scene = /^\d+/.exec(c.shot)?.[0], has = (t: string, w: string) => new RegExp(`(?<!\\w)${esc(w)}(?!\\w)`, 'i').test(t);
    return receipts.some((r) => r.ok && ((r.tool === 'readCoverage' && r.message.startsWith(`Scene ${scene} (`))
        || (has(receiptText(r), c.shot) && c.names.length > 0 && c.names.every((n) => has(receiptText(r), n)))));
}
