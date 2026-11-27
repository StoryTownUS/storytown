/* Drive THE shared drop-down (`StSelect`, src/components/ui/select.tsx) in a jsdom test, the way a person does:
   open it from the keyboard, read the rows, click one. (Native <select>s are gone — one-menu-look-lock.) */
import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';

// jsdom lacks these; Radix's select calls them while open.
if (typeof Element !== 'undefined') {
    const P = Element.prototype as unknown as Record<string, unknown>;
    P.scrollIntoView ??= () => {};
    P.hasPointerCapture ??= () => false;
    P.releasePointerCapture ??= () => {};
}

/** The trigger(s): `<button role="combobox" class="st-select" data-value="…" aria-label="…">`. */
export const ST = 'button.st-select';
export const stPick = (root: ParentNode, label?: string) =>
    root.querySelector<HTMLButtonElement>(label ? `${ST}[aria-label="${label}"]` : ST);
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Static markup (renderToStaticMarkup): the drop-down's button shows `label` and holds `value` (= the chosen row). */
export const stShownIn = (html: string, value: string, label: string) =>
    new RegExp(`<button[^>]*data-value="${esc(value)}"[^>]*>(?:(?!</button>)[\\s\\S])*?>${esc(label)}<`).test(html);
export const stValue = (trigger: Element | null) => trigger?.getAttribute('data-value') ?? null;

const key = (el: Element, k: string) =>
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

export type StRow = { value: string; text: string; disabled: boolean; why: string | null; attrs: Record<string, string> };
const rows = (): StRow[] => [...document.querySelectorAll<HTMLElement>('[role="option"][data-st-value]')].map(o => ({
    value: o.getAttribute('data-st-value')!,
    text: o.firstElementChild?.textContent ?? '',
    disabled: o.hasAttribute('data-disabled'),
    why: o.querySelector('.st-select-why')?.textContent ?? null,
    attrs: Object.fromEntries([...o.attributes].filter(a => a.name.startsWith('data-')).map(a => [a.name, a.value])),
}));

/** Wait (bounded) until `ok()` — Radix opens / closes a beat later under a busy test run. */
async function until(ok: () => boolean, what: string, ms = 3000) {
    const t0 = Date.now();
    while (!ok()) {
        if (Date.now() - t0 > ms) throw new Error(`st-select: ${what} (waited ${ms} ms)`);
        await act(async () => { await new Promise(r => setTimeout(r, 15)); });
    }
}
const listOpen = () => !!document.querySelector('[role="listbox"]');
async function open(trigger: Element) {
    if (!trigger.isConnected) throw new Error('st-select: that trigger is no longer on the page (the card re-rendered) — query it again');
    await until(() => !listOpen(), 'a menu from before is still open');
    await act(async () => { key(trigger, 'Enter'); });
    await until(() => document.querySelectorAll('[role="option"][data-st-value]').length > 0, 'the menu did not open');
}
async function close() {
    const list = document.querySelector('[role="listbox"]');
    if (list) await act(async () => { key(list, 'Escape'); });
    await until(() => !listOpen(), 'the menu did not close');
}

/** Open the menu, read every row, close it again. */
export async function stOptions(trigger: Element): Promise<StRow[]> {
    await open(trigger);
    const out = rows();
    await close();
    return out;
}

/** Open the menu and click the row with this value (a disabled row is not clickable — like a person, nothing happens). */
export async function stChoose(trigger: Element, value: string): Promise<void> {
    await open(trigger);
    const row = document.querySelector<HTMLElement>(`[role="option"][data-st-value="${value.replace(/["\\]/g, "\\$&")}"]`);
    if (!row) throw new Error(`no row "${value}" in ${JSON.stringify(rows().map(r => r.value))}`);
    await act(async () => { row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });
    if (listOpen()) await close(); // a disabled row leaves it open
}

/** Mount an element into document.body (jsdom) for a test that has to open a drop-down. */
export async function mountForMenus(el: ReactElement): Promise<{ host: HTMLElement; unmount: () => void }> {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(el); });
    return { host, unmount: () => { act(() => root.unmount()); host.remove(); } };
}
