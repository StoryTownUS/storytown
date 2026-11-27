// Ambient shims for the vendored LTX-Desktop editor (Electron app running on web).
export {}
declare global {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  interface Window { electronAPI: any; __ltxProjectStorageDebug?: any }
}
