/**
 * modifier-icons.tsx
 *
 * Phase 2 Design Pass — centralized icon map for all modifier nodes.
 * One file, one import path. Every component pulls from here instead
 * of hardcoded emoji strings.
 *
 * Uses @hugeicons/react + @hugeicons/core-free-icons (the app's
 * established icon set — same library used by the editor, timeline,
 * toolbar, etc.).
 */

import React from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { IconlyHoverIcon as IconlyHoverIconBase } from '@/components/icons/IconlyHoverIcon';

// MENU icons are STILL (house rule): every modifier icon is used inside a menu, so it never
// plays its GIF — that mutating icon was the "glitch when you go up and down".
const IconlyHoverIcon = (p: Omit<React.ComponentProps<typeof IconlyHoverIconBase>, 'still'>) => (
  <IconlyHoverIconBase {...p} still />
);
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';
import {
    PencilEdit02Icon,
    LayerMask01Icon,
    PaintBrush01Icon,
    CropIcon,
    ShuffleIcon,
    CloudIcon,
    Camera01Icon,
    Film01Icon,
    Sun03Icon,
    PlayIcon,
    Upload01Icon,
    // Roster swap — new icons for tool-manifest.ts
    GridViewIcon,
    FaceIdIcon,
    ArrowExpandIcon,
    ArrowExpand01Icon,
    RefreshIcon,
    MagicWand01Icon,
    AiVideoIcon,
    BulbIcon,
    Mic01Icon,
    Image02Icon,
    // Full roster — additional icons
    EraserIcon,
    PaintBoardIcon,
    Layers01Icon,
    DropletIcon,
    DashboardSpeed01Icon,
    AnchorPointIcon,
    Chatting01Icon,
    VoiceIcon,
    MusicNote04Icon,
    AudioWaveIcon,
    // Key-aware roster — needs-key state icon (no emoji per standing law)
    Key01Icon,
} from '@hugeicons/core-free-icons';

/* ─── Modifier kind icons ─── */
export type ModifierKind = 'prompt' | 'emotion' | 'fx' | 'transition' | 'reframe';

const SIZE = 14;
const STYLE: React.CSSProperties = { display: 'inline-flex', flexShrink: 0 };

/** The 5 modifier kind icons — used in headers, dropdown, context menus */
export const MODIFIER_ICONS: Record<ModifierKind, React.ReactNode> = {
    prompt: <IconlyHoverIcon gif={ICONLY_PICKS.menuPrompt.gif} png={ICONLY_PICKS.menuPrompt.png} size={SIZE} />,
    emotion: <IconlyHoverIcon gif={ICONLY_PICKS.menuEmotion.gif} png={ICONLY_PICKS.menuEmotion.png} size={SIZE} />,
    fx: <IconlyHoverIcon gif={ICONLY_PICKS.menuFx.gif} png={ICONLY_PICKS.menuFx.png} size={SIZE} />,
    reframe: <IconlyHoverIcon gif={ICONLY_PICKS.menuReframe.gif} png={ICONLY_PICKS.menuReframe.png} size={SIZE} />,
    transition: <IconlyHoverIcon gif={ICONLY_PICKS.menuTransition.gif} png={ICONLY_PICKS.menuTransition.png} size={SIZE} />,
};

/* ─── FX category icons ─── */
export type FxCategory = 'color' | 'weather' | 'lens' | 'film' | 'light';

export const FX_CATEGORY_ICONS: Record<FxCategory, React.ReactNode> = {
    color:   <HugeiconsIcon icon={PaintBrush01Icon} size={12} style={STYLE} />,
    weather: <HugeiconsIcon icon={CloudIcon}        size={12} style={STYLE} />,
    lens:    <HugeiconsIcon icon={Camera01Icon}     size={12} style={STYLE} />,
    film:    <HugeiconsIcon icon={Film01Icon}       size={12} style={STYLE} />,
    light:   <HugeiconsIcon icon={Sun03Icon}        size={12} style={STYLE} />,
};

/* ─── Larger variants for context menus / add-node popover ─── */
const MENU_SIZE = 16;

export const MODIFIER_MENU_ICONS: Record<ModifierKind, React.ReactNode> = {
    prompt: <IconlyHoverIcon gif={ICONLY_PICKS.menuPrompt.gif} png={ICONLY_PICKS.menuPrompt.png} size={MENU_SIZE} />,
    emotion: <IconlyHoverIcon gif={ICONLY_PICKS.menuEmotion.gif} png={ICONLY_PICKS.menuEmotion.png} size={MENU_SIZE} />,
    fx: <IconlyHoverIcon gif={ICONLY_PICKS.menuFx.gif} png={ICONLY_PICKS.menuFx.png} size={MENU_SIZE} />,
    reframe: <IconlyHoverIcon gif={ICONLY_PICKS.menuReframe.gif} png={ICONLY_PICKS.menuReframe.png} size={MENU_SIZE} />,
    transition: <IconlyHoverIcon gif={ICONLY_PICKS.menuTransition.gif} png={ICONLY_PICKS.menuTransition.png} size={MENU_SIZE} />,
};

/* ─── Toolbar-size icons for the Tools drawer ─── */
const TB_SIZE = 13;

export const TOOLBAR_ICONS = {
    output:     <HugeiconsIcon icon={PlayIcon}          size={TB_SIZE} style={STYLE} />,
    prompt:     <HugeiconsIcon icon={PencilEdit02Icon}  size={TB_SIZE} style={STYLE} />,
    emotion:    <HugeiconsIcon icon={LayerMask01Icon}   size={TB_SIZE} style={STYLE} />,
    fx:         <HugeiconsIcon icon={PaintBrush01Icon}  size={TB_SIZE} style={STYLE} />,
    reframe:    <HugeiconsIcon icon={CropIcon}          size={TB_SIZE} style={STYLE} />,
    upload:     <HugeiconsIcon icon={Upload01Icon}      size={TB_SIZE} style={STYLE} />,
};

/* ═══════════════════════════════════════════════════════════════════════
   Roster Swap — TOOL_ICONS keyed by tool-manifest.ts iconKey
   One icon per tool. Used in the dropdown, headers, and context menus.
   ═══════════════════════════════════════════════════════════════════════ */

const TOOL_SIZE = 14;

export const TOOL_ICONS: Record<string, React.ReactNode> = {
    // Iconly (licensed set, hover-to-play) — 2026-10-17. One icon family app-wide.
    prompt: <IconlyHoverIcon gif={ICONLY_PICKS.menuPrompt.gif} png={ICONLY_PICKS.menuPrompt.png} size={TOOL_SIZE} />,
    emotion: <IconlyHoverIcon gif={ICONLY_PICKS.menuEmotion.gif} png={ICONLY_PICKS.menuEmotion.png} size={TOOL_SIZE} />,
    fx: <IconlyHoverIcon gif={ICONLY_PICKS.menuFx.gif} png={ICONLY_PICKS.menuFx.png} size={TOOL_SIZE} />,
    transition: <IconlyHoverIcon gif={ICONLY_PICKS.menuTransition.gif} png={ICONLY_PICKS.menuTransition.png} size={TOOL_SIZE} />,
    reframe: <IconlyHoverIcon gif={ICONLY_PICKS.menuReframe.gif} png={ICONLY_PICKS.menuReframe.png} size={TOOL_SIZE} />,
    crop: <IconlyHoverIcon gif={ICONLY_PICKS.crop.gif} png={ICONLY_PICKS.crop.png} size={TOOL_SIZE} />,
    coverage: <IconlyHoverIcon gif={ICONLY_PICKS.coverage.gif} png={ICONLY_PICKS.coverage.png} size={TOOL_SIZE} />,
    skin: <IconlyHoverIcon gif={ICONLY_PICKS.face.gif} png={ICONLY_PICKS.face.png} size={TOOL_SIZE} />,
    upscale: <IconlyHoverIcon gif={ICONLY_PICKS.upscale.gif} png={ICONLY_PICKS.upscale.png} size={TOOL_SIZE} />,
    edit: <IconlyHoverIcon gif={ICONLY_PICKS.imageEdit.gif} png={ICONLY_PICKS.imageEdit.png} size={TOOL_SIZE} />,
    recreate: <IconlyHoverIcon gif={ICONLY_PICKS.recreate.gif} png={ICONLY_PICKS.recreate.png} size={TOOL_SIZE} />,
    expand: <IconlyHoverIcon gif={ICONLY_PICKS.expand.gif} png={ICONLY_PICKS.expand.png} size={TOOL_SIZE} />,
    variation: <IconlyHoverIcon gif={ICONLY_PICKS.variation.gif} png={ICONLY_PICKS.variation.png} size={TOOL_SIZE} />,
    removeBg: <IconlyHoverIcon gif={ICONLY_PICKS.removeBg.gif} png={ICONLY_PICKS.removeBg.png} size={TOOL_SIZE} />,
    inpaint: <IconlyHoverIcon gif={ICONLY_PICKS.inpaint.gif} png={ICONLY_PICKS.inpaint.png} size={TOOL_SIZE} />,
    restyleImage: <IconlyHoverIcon gif={ICONLY_PICKS.restyle.gif} png={ICONLY_PICKS.restyle.png} size={TOOL_SIZE} />,
    depthMap: <IconlyHoverIcon gif={ICONLY_PICKS.depthMap.gif} png={ICONLY_PICKS.depthMap.png} size={TOOL_SIZE} />,
    colorGrade: <IconlyHoverIcon gif={ICONLY_PICKS.colorGrade.gif} png={ICONLY_PICKS.colorGrade.png} size={TOOL_SIZE} />,
    motion: <IconlyHoverIcon gif={ICONLY_PICKS.motion.gif} png={ICONLY_PICKS.motion.png} size={TOOL_SIZE} />,
    editVideo: <IconlyHoverIcon gif={ICONLY_PICKS.film.gif} png={ICONLY_PICKS.film.png} size={TOOL_SIZE} />,
    replaceBg: <IconlyHoverIcon gif={ICONLY_PICKS.removeBg.gif} png={ICONLY_PICKS.removeBg.png} size={TOOL_SIZE} />,
    relight: <IconlyHoverIcon gif={ICONLY_PICKS.relight.gif} png={ICONLY_PICKS.relight.png} size={TOOL_SIZE} />,
    vfx: <IconlyHoverIcon gif={ICONLY_PICKS.vfx.gif} png={ICONLY_PICKS.vfx.png} size={TOOL_SIZE} />,
    motionSync: <IconlyHoverIcon gif={ICONLY_PICKS.menuTransition.gif} png={ICONLY_PICKS.menuTransition.png} size={TOOL_SIZE} />,
    replaceChar: <IconlyHoverIcon gif={ICONLY_PICKS.replaceChar.gif} png={ICONLY_PICKS.replaceChar.png} size={TOOL_SIZE} />,
    extendVideo: <IconlyHoverIcon gif={ICONLY_PICKS.extend.gif} png={ICONLY_PICKS.extend.png} size={TOOL_SIZE} />,
    restyle: <IconlyHoverIcon gif={ICONLY_PICKS.restyleVideo.gif} png={ICONLY_PICKS.restyleVideo.png} size={TOOL_SIZE} />,
    perfReimagine: <IconlyHoverIcon gif={ICONLY_PICKS.reimagine.gif} png={ICONLY_PICKS.reimagine.png} size={TOOL_SIZE} />,
    upscaleVideo: <IconlyHoverIcon gif={ICONLY_PICKS.upscale.gif} png={ICONLY_PICKS.upscale.png} size={TOOL_SIZE} />,
    speedRamp: <IconlyHoverIcon gif={ICONLY_PICKS.speedRamp.gif} png={ICONLY_PICKS.speedRamp.png} size={TOOL_SIZE} />,
    stabilize: <IconlyHoverIcon gif={ICONLY_PICKS.stabilize.gif} png={ICONLY_PICKS.stabilize.png} size={TOOL_SIZE} />,
    lipSync: <IconlyHoverIcon gif={ICONLY_PICKS.lipSync.gif} png={ICONLY_PICKS.lipSync.png} size={TOOL_SIZE} />,
    tts: <IconlyHoverIcon gif={ICONLY_PICKS.voice.gif} png={ICONLY_PICKS.voice.png} size={TOOL_SIZE} />,
    voiceClone: <IconlyHoverIcon gif={ICONLY_PICKS.voiceChange.gif} png={ICONLY_PICKS.voiceChange.png} size={TOOL_SIZE} />,
    addSfx: <IconlyHoverIcon gif={ICONLY_PICKS.sfx.gif} png={ICONLY_PICKS.sfx.png} size={TOOL_SIZE} />,
    musicGen: <IconlyHoverIcon gif={ICONLY_PICKS.music.gif} png={ICONLY_PICKS.music.png} size={TOOL_SIZE} />,
    audioClean: <IconlyHoverIcon gif={ICONLY_PICKS.audioClean.gif} png={ICONLY_PICKS.audioClean.png} size={TOOL_SIZE} />,
    blocking: <IconlyHoverIcon gif={ICONLY_PICKS.blocking.gif} png={ICONLY_PICKS.blocking.png} size={TOOL_SIZE} />,
    'step-inside': <IconlyHoverIcon gif={ICONLY_PICKS.stepInside.gif} png={ICONLY_PICKS.stepInside.png} size={TOOL_SIZE} />,
};

/** SVG key icon for the 'needs-key' state in the dropdown.
 *  Standing law: no emoji in node UI. */
export const NEEDS_KEY_ICON = <span style={{ ...STYLE, opacity: 0.7 }}><IconlyHoverIcon gif={ICONLY_PICKS.key.gif} png={ICONLY_PICKS.key.png} size={12} /></span>;

/* ─── Raw icon components for custom sizing ─── */
export {
    PencilEdit02Icon,
    LayerMask01Icon,
    PaintBrush01Icon,
    CropIcon,
    ShuffleIcon,
    CloudIcon,
    Camera01Icon,
    Film01Icon,
    Sun03Icon,
    PlayIcon,
    Upload01Icon,
    GridViewIcon,
    FaceIdIcon,
    ArrowExpandIcon,
    ArrowExpand01Icon,
    RefreshIcon,
    MagicWand01Icon,
    AiVideoIcon,
    BulbIcon,
    Mic01Icon,
    Image02Icon,
    EraserIcon,
    PaintBoardIcon,
    Layers01Icon,
    DropletIcon,
    DashboardSpeed01Icon,
    AnchorPointIcon,
    Chatting01Icon,
    VoiceIcon,
    MusicNote04Icon,
    AudioWaveIcon,
    Key01Icon,
};
export { HugeiconsIcon };
