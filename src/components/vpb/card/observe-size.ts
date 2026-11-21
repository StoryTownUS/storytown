/* open-speed (owner GO 2026-11-13): canvas cards never read layout while they mount.
   - `measureNextFrame(cb)`: every card that needs a measure (mounted, or its rows changed) joins ONE batch run in
     the next animation frame — all cards' reads back-to-back, so the page lays out once for the whole batch,
     never once per card per render (ToolCardShell measured after EVERY render: 1.7–2.5 s opening a 1000-shot film).
   - `observeSize(el, cb)`: ONE ResizeObserver for every card; the browser hands all resized cards over in one
     callback per frame, after layout (reads there force nothing). */
const pending = new Set<() => void>();
let frame = 0;
function flush(): void {
    frame = 0;
    const list = [...pending];
    pending.clear();
    for (const cb of list) cb();
}
/** Run `cb` in the next frame's single measuring batch (de-duplicated per callback). Returns the cancel. */
export function measureNextFrame(cb: () => void): () => void {
    pending.add(cb);
    if (!frame) frame = requestAnimationFrame(flush);
    return () => { pending.delete(cb); };
}

const callbacks = new WeakMap<Element, () => void>();
let shared: ResizeObserver | null = null;
/** Run `cb` whenever the element resizes (the shared observer); returns the stop. No ResizeObserver → nothing. */
export function observeSize(el: Element, cb: () => void): () => void {
    if (typeof ResizeObserver === 'undefined') return () => {};
    shared ??= new ResizeObserver(entries => { for (const e of entries) callbacks.get(e.target)?.(); });
    callbacks.set(el, cb);
    shared.observe(el);
    return () => { shared?.unobserve(el); callbacks.delete(el); };
}
