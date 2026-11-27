/* ═══════════════════════════════════════════════════════════════
   BibleDock — macOS-style dock toolbar for Story Bible Studio
   Adapted from 21st.dev/community/components/aliimam/dock-tabs
   ═══════════════════════════════════════════════════════════════ */

import React, { useRef, useState } from 'react';
import { motion, useMotionValue, useSpring, useTransform } from 'framer-motion';
import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon';
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';
import ProjectLorasDockButton from './ProjectLorasPanel';

// ── Types ──
interface DockItemConfig {
    id: string;
    name: string;
    icon: React.ReactNode;
    color: string; // entity color (CSS var) — outline, icon and hover glow
    onClick: () => void;
    disabled?: boolean;
    badge?: string; // optional badge text
}

// ── Single Dock Icon with magnification ──
function DockIcon({ item, mouseX }: { item: DockItemConfig; mouseX: ReturnType<typeof useMotionValue<number>> }) {
    const ref = useRef<HTMLDivElement>(null);

    const distance = useTransform(mouseX, (val: number) => {
        const bounds = ref.current?.getBoundingClientRect() ?? { x: 0, width: 0 };
        return val - bounds.x - bounds.width / 2;
    });

    const sizeSync = useTransform(distance, [-120, 0, 120], [44, 68, 44]);
    const size = useSpring(sizeSync, { mass: 0.1, stiffness: 150, damping: 12 });

    const [isHovered, setIsHovered] = useState(false);
    const [isClicked, setIsClicked] = useState(false);

    return (
        <motion.div
            ref={ref}
            style={{ width: size, height: size }}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => { setIsHovered(false); setIsClicked(false); }}
            onMouseDown={() => !item.disabled && setIsClicked(true)}
            onMouseUp={() => setIsClicked(false)}
            className="bible-dock-icon-wrapper"
            whileTap={item.disabled ? undefined : { scale: 0.92 }}
            onClick={item.disabled ? undefined : item.onClick}
        >
            <motion.div
                className="bible-dock-icon-face"
                style={{ ['--glow' as string]: item.color } as React.CSSProperties}
                animate={{
                    y: item.disabled ? 0 : isClicked ? 2 : isHovered ? -10 : 0,
                }}
                transition={{ type: 'spring', stiffness: 400, damping: 17 }}
            >
                <motion.div
                    className="bible-dock-icon-inner"
                    animate={{ scale: isHovered ? 1.15 : 1 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 17 }}
                >
                    {item.icon}
                </motion.div>

                {/* Shine */}
                <motion.div
                    className="bible-dock-icon-shine"
                    animate={{ opacity: isHovered ? 0.35 : 0.1 }}
                    transition={{ duration: 0.2 }}
                />

                {/* Badge */}
                {item.badge && (
                    <span className="bible-dock-badge">{item.badge}</span>
                )}
            </motion.div>

            {/* Tooltip */}
            <motion.div
                className="bible-dock-tooltip"
                initial={{ opacity: 0, y: 8, scale: 0.8 }}
                animate={{
                    opacity: isHovered ? 1 : 0,
                    y: isHovered ? -6 : 8,
                    scale: isHovered ? 1 : 0.8,
                }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
            >
                {item.name}
            </motion.div>

            {/* Active dot */}
            <motion.div
                className="bible-dock-dot"
                animate={{
                    scale: isClicked ? 1.5 : 1,
                    opacity: isClicked ? 1 : 0.6,
                }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
            />
        </motion.div>
    );
}

// ── Text button that magnifies with the mouse, like the icons (the owner 2026-10-09) ──
function DockTextButton({ mouseX, tooltip, children }: {
    mouseX: ReturnType<typeof useMotionValue<number>>; tooltip: string; children: React.ReactNode;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const distance = useTransform(mouseX, (val: number) => {
        const b = ref.current?.getBoundingClientRect() ?? { x: 0, width: 0 };
        return val - b.x - b.width / 2;
    });
    // Same feel as the icons (44→68px ≈ 1.0→1.25 at the closest point), a little gentler for wide buttons.
    const scale = useSpring(useTransform(distance, [-140, 0, 140], [1, 1.16, 1]), { mass: 0.1, stiffness: 150, damping: 12 });
    const y = useSpring(useTransform(distance, [-140, 0, 140], [0, -8, 0]), { mass: 0.1, stiffness: 150, damping: 12 });
    return (
        <motion.div ref={ref} className="bible-dock-mood-wrap" style={{ scale, y, transformOrigin: 'bottom center' }}>
            {children}
            <span className="bible-dock-mood-tooltip">{tooltip}</span>
        </motion.div>
    );
}

// ── Separator ──
function DockSeparator() {
    return <div className="bible-dock-sep" />;
}

// ── Main Dock ──
interface BibleDockProps {
    onAddCharacter: () => void;
    onAddLocation: () => void;
    onAddProp: () => void;
    onScreenplay: () => void;
    screenplayOpen: boolean;
    onMoodBoard: () => void;
    onDeepExtract: () => void;
    deepExtractOpen: boolean;
    onGenerateAll: () => void;
    generatingAll: boolean;
    totalCards: number;
    moodBoardHasRefs: boolean;
}

export default function BibleDock({
    onAddCharacter, onAddLocation, onAddProp,
    onScreenplay, screenplayOpen,
    onMoodBoard, onDeepExtract, deepExtractOpen, moodBoardHasRefs,
}: BibleDockProps) {
    const mouseX = useMotionValue(Infinity);

    const addItems: DockItemConfig[] = [
        {
            id: 'character',
            name: 'Add Character',
            color: 'var(--st-character)',
            onClick: onAddCharacter,
            icon: (
                <IconlyHoverIcon gif={ICONLY_PICKS.characters.gif} png={ICONLY_PICKS.characters.png} size={20} />
            ),
        },
        {
            id: 'location',
            name: 'Add Location',
            color: 'var(--st-location)',
            onClick: onAddLocation,
            icon: (
                <IconlyHoverIcon gif={ICONLY_PICKS.locations.gif} png={ICONLY_PICKS.locations.png} size={20} />
            ),
        },
        {
            id: 'prop',
            name: 'Add Prop',
            color: 'var(--st-prop)',
            onClick: onAddProp,
            icon: (
                <IconlyHoverIcon gif={ICONLY_PICKS.props.gif} png={ICONLY_PICKS.props.png} size={20} />
            ),
        },
    ];


    return (
        <div className="bible-dock-wrapper">
            <motion.div
                className="bible-dock"
                onMouseMove={(e) => mouseX.set(e.pageX)}
                onMouseLeave={() => mouseX.set(Infinity)}
                initial={{ y: 80, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 260, damping: 20, delay: 0.15 }}
            >
                {/* Add entity icons — magnifiable */}
                {addItems.map(item => (
                    <DockIcon key={item.id} item={item} mouseX={mouseX} />
                ))}

                <DockSeparator />

                {/* Screenplay — read-only reference viewer toggle */}
                <DockTextButton mouseX={mouseX} tooltip="Read the screenplay">
                    <button
                        className="bible-dock-mood-btn"
                        onClick={onScreenplay}
                        style={screenplayOpen ? { background: 'var(--accent, #ff9030)', color: '#111', borderColor: 'transparent' } : undefined}
                    >
                        <IconlyHoverIcon gif={ICONLY_PICKS.script.gif} png={ICONLY_PICKS.script.png} size={16} />
                        Script
                    </button>
                </DockTextButton>

                <DockSeparator />

                {/* Mood Board — text button with hover tooltip */}
                <DockTextButton mouseX={mouseX} tooltip="Create Your Style">
                    <button className="bible-dock-mood-btn" onClick={onMoodBoard}>
                        <IconlyHoverIcon gif={ICONLY_PICKS.moodBoard.gif} png={ICONLY_PICKS.moodBoard.png} size={16} />
                        {moodBoardHasRefs ? 'Visual DNA' : 'Mood Board'}
                        {moodBoardHasRefs && <span className="bible-dock-mood-check">✓</span>}
                    </button>
                </DockTextButton>

                <DockSeparator />

                {/* Deep Extract — text button with hover tooltip */}
                <DockTextButton mouseX={mouseX} tooltip="Analyze Script → Looks &amp; States">
                    <button className="bible-dock-mood-btn" onClick={onDeepExtract} aria-pressed={deepExtractOpen}>
                        <IconlyHoverIcon gif={ICONLY_PICKS.deepExtract.gif} png={ICONLY_PICKS.deepExtract.png} size={16} />
                        {deepExtractOpen ? 'Hide Extraction' : 'Deep Extract'}
                    </button>
                </DockTextButton>

                <DockSeparator />

                {/* LoRAs — the project's trained LoRAs (owner 2026-11-20: moved here from a floating box) */}
                <DockTextButton mouseX={mouseX} tooltip="This project's trained LoRAs">
                    <ProjectLorasDockButton />
                </DockTextButton>

            </motion.div>
        </div>
    );
}
