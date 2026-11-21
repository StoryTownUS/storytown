/* ═══════════════════════════════════════════════════════════════
   Story Town — shot & sound tool icons for the editor's bottom bar.

   LICENSED 2026-10-17: wired to Iconly Pro via the shared IconlyHoverIcon
   (src/components/icons/) — static PNG at rest, plays the GIF once on hover, then
   reverts (Alejandro: "the idea is static and then they animate once you move
   your mouse over, not moving the whole time — that's very distracting").
   Files served locally from public/icons/iconly/ (Lifetime commercial licence
   bought 2026-10-17, $189). See skill storytown-muybridge-editor
   references/iconly-preview.md.
   ═══════════════════════════════════════════════════════════════ */
import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon'
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data'

const pick = (key: keyof typeof ICONLY_PICKS) => {
  const p = ICONLY_PICKS[key]
  const C = () => <IconlyHoverIcon gif={p.gif} png={p.png} size={20} alt={p.name} />
  return C
}

export const IconWords = pick('words')
export const IconAnimate = pick('animate')
export const IconAtoB = pick('atob')
export const IconToMusic = pick('tosound')
export const IconRestyle = pick('restyle')
export const IconVoice = pick('voice')
export const IconMusic = pick('music')
export const IconSfx = pick('sfx')
