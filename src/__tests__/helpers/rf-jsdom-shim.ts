/* jsdom has no DOMMatrixReadOnly; React Flow's `updateNodeInternals` (called by ToolCardShell
   when its measured handle tops move) reads the viewport transform through it. Identity matrix
   is right for a test canvas at zoom 1. Import this FIRST in any jsdom test that mounts a
   ToolCardShell card through <ReactFlow>. */
const w = globalThis as unknown as { DOMMatrixReadOnly?: unknown };
if (typeof w.DOMMatrixReadOnly !== 'function') {
    w.DOMMatrixReadOnly = class {
        m22 = 1; a = 1; d = 1; e = 0; f = 0;
        constructor(_transform?: string) { /* identity */ }
    };
    if (typeof window !== 'undefined') (window as unknown as { DOMMatrixReadOnly: unknown }).DOMMatrixReadOnly = w.DOMMatrixReadOnly;
}
export {};
