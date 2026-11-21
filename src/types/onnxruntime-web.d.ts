// onnxruntime-web's package.json "exports" has no "types" entry, so TypeScript (moduleResolution bundler) can't
// find its own types.d.ts. That file only says this — repeated here (Job 44 Remove imports onnxruntime-web).
declare module 'onnxruntime-web' {
    export * from 'onnxruntime-common';
}
