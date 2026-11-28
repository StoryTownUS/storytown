/* ai-out-of-credits (owner 2026-11-27): "If we know what the error is and the user has other API keys, let the user
   know and/or change it." The named brain can't answer (out of credits / bad key / no access) → the server sends
   `offers` (studio-bridge/credit-switch.ts BrainOffer) + `fix` (WHY + the maker's billing page, from its manifest).
   useful-error-popups (owner 2026-11-27): "add a close X. And a quick explanation of how to solve the problem ... a
   little click here to either change the model or add money." The pop-up = WHAT · WHY · HOW + up to 2 buttons; the
   ✕ is Sonner's own close button (components/ui/sonner.tsx). The Bell line is written by the caller, never here.
   CLIENT-SAFE (pure types + one toast). Doors: the script read (technical-script/run.ts), the AD chat. */

export interface BrainOffer { brain: string; label: string; maker: string }

/** The known kinds of a text AI that can't answer: out of credits / bad key / no access / busy. */
export type AiFixReason = 'credits' | 'key' | 'access' | 'busy';
/** WHY in plain words ("OpenAI says your account has no credits left") + who + where to add money (manifest billingUrl). */
export interface AiFix { reason: AiFixReason; why: string; maker: string; billingUrl?: string }

/** The offers in a route's failure body (anything else = none). */
export function offersOf(body: unknown): BrainOffer[] {
    const o = (body as { offers?: unknown } | null)?.offers;
    return Array.isArray(o) ? o.filter((x): x is BrainOffer => !!x && typeof x.brain === 'string' && typeof x.label === 'string') : [];
}

/** The `fix` on a failure (a route's body or the thrown error) — undefined when the kind is not known. */
export function fixOf(x: unknown): AiFix | undefined {
    const f = (x as { fix?: unknown } | null)?.fix as Partial<AiFix> | undefined;
    if (!f || typeof f.why !== 'string' || typeof f.maker !== 'string' || !['credits', 'key', 'access', 'busy'].includes(f.reason as string)) return undefined;
    return { reason: f.reason as AiFixReason, why: f.why, maker: f.maker, ...(typeof f.billingUrl === 'string' && /^https:\/\//.test(f.billingUrl) ? { billingUrl: f.billingUrl } : {}) };
}

interface Button { label: string; onClick: () => void }
export interface AiFailurePopup { title: string; description: string; buttons: Button[] }

const end = (s: string) => s.trim().replace(/[.?!]*$/, '.');

/** The pop-up's words + buttons (pure, so the lock test reads it). `what` = what failed ("The script read failed");
 *  `message` = the full line (shown when the kind is unknown). [Use X] only from `offers` (= brains the keys reach). */
export function aiFailurePopup(o: { what: string; message: string; fix?: AiFix; offers: readonly BrainOffer[]; retry?: () => void;
    useBrain: (brain: string) => void; openSettings: () => void; openUrl: (url: string) => void }): AiFailurePopup {
    const { fix, retry } = o;
    const use = o.offers[0] && { label: `Use ${o.offers[0].label} instead`, onClick: () => { o.useBrain(o.offers[0].brain); retry?.(); } };
    const settings = { label: 'Settings', onClick: o.openSettings };
    const again = retry && { label: 'Try again', onClick: retry };
    const pick = (...b: Array<Button | undefined | false>) => b.filter((x): x is Button => !!x).slice(0, 2);
    if (!fix) return { title: end(o.what), description: o.message, buttons: pick(again, settings) };
    const why = end(fix.why);
    const billing = !!fix.billingUrl && { label: `Add credits at ${fix.maker} ↗`, onClick: () => o.openUrl(fix.billingUrl!) };
    switch (fix.reason) {
        case 'credits': return { title: end(o.what), buttons: pick(use, billing, settings),
            description: `${why} ${use ? `Switch to ${o.offers[0].label}, or add credits at ${fix.maker}.` : `Add credits at ${fix.maker}, or add another AI key in Settings.`}` };
        case 'key': return { title: end(o.what), buttons: pick({ label: 'Fix key in Settings', onClick: o.openSettings }, use),
            description: `${why} Paste a working ${fix.maker} key in Settings → AI keys.` };
        case 'access': return { title: end(o.what), buttons: pick(use, settings),
            description: `${why} ${use ? `Switch to ${o.offers[0].label}, or pick another brain in Settings.` : 'Pick another brain in Settings.'}` };
        case 'busy': return { title: end(o.what), buttons: pick(again),
            description: `${why} Wait a minute, then try again.` };
    }
}

/** Show the failure pop-up (WHAT · WHY · HOW + buttons; always closable). [Use X] = the SAME setter Settings → Brain
 *  uses (setSelectedBrain) + `retry`; [Settings] / [Fix key] = Settings → AI keys; [Add credits ↗] = the maker's page. */
export async function offerBrains(o: { what: string; message: string; offers: readonly BrainOffer[]; fix?: AiFix; retry?: () => void }): Promise<void> {
    const [{ toast }, { setSelectedBrain }] = await Promise.all([import('@/hooks/use-app-toast'), import('@/lib/llm/llm-keys-client')]);
    const p = aiFailurePopup({
        ...o,
        useBrain: setSelectedBrain,
        openSettings: () => { void import('@/components/assistant-director/ADPersonaMenu').then((m) => m.openSettingsOn('access')); },
        openUrl: (url) => { window.open(url, '_blank', 'noopener,noreferrer'); },
    });
    const [action, cancel] = p.buttons;
    toast(p.title, { description: p.description, duration: 60_000, closeButton: true, ...(action ? { action } : {}), ...(cancel ? { cancel } : {}) });
}
