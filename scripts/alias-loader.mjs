// Register the alias resolver hook (Node's module customization API).
// This file is the one passed to `--import`; it registers alias-resolve-hook.mjs
// as the actual resolve hook running in the loader thread.
import { register } from 'node:module';

register('./alias-resolve-hook.mjs', import.meta.url);
