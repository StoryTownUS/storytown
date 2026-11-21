'use client';
/* DEV HARNESS — renders the real Settings → ComfyUI "Local recipes" view for screenshots.
   Not linked anywhere; /dev/local-recipes only. Safe to delete. */
import ComfyUILocalRecipes from '@/components/settings/ComfyUILocalRecipes';
import { getProviderConfig } from '@/lib/providerStore';

export default function DevLocalRecipesPage() {
  const qs = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  // ?comfy=… wins; else the ComfyUI address saved in Settings (never a hard-coded machine).
  const url = qs?.get('comfy') || getProviderConfig().comfyUrl || 'http://localhost:8188';
  return (
    <div style={{ maxWidth: 720, margin: '24px auto', padding: 16, background: 'var(--st-surface, #16161a)', color: '#eee' }}>
      <ComfyUILocalRecipes comfyUrl={url} />
    </div>
  );
}
