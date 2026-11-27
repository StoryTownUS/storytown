'use client';

import { useMemo } from 'react';
import type { TransitionState } from '@/lib/imageTypes';

/* ─── Types ─── */

export interface NodePort {
    nodeId: string;
    portType: 'input' | 'output' | 'audio';
    x: number;
    y: number;
}

export interface WireDef {
    id: string;
    from: NodePort;
    to: NodePort;
    type: 'shot' | 'audio';
    /** Transition config (only for shot→shot wires) */
    transition?: TransitionState;
    /** Is this connection's frame anchoring broken? */
    isChainBroken?: boolean;
    /** Is one of the connected shots currently generating? */
    isGenerating?: boolean;
}

interface TransitionBadgeInfo {
    wireId: string;
    x: number;
    y: number;
    type: string;
    icon: string;
    label: string;
}

/* ─── Transition display map ─── */

const TRANSITION_ICONS: Record<string, { icon: string; label: string }> = {
    'cut': { icon: '✂', label: 'Cut' },
    'dissolve': { icon: '◐', label: 'Dissolve' },
    'morph': { icon: '⟳', label: 'Morph' },
    'whip-pan': { icon: '⟶', label: 'Whip' },
    'flash': { icon: '⚡', label: 'Flash' },
    'custom': { icon: '✦', label: 'FX' },
};

/* ─── Bezier path builder ─── */

function buildBezierPath(from: NodePort, to: NodePort): string {
    const dx = Math.abs(to.x - from.x);
    const controlOffset = Math.min(dx * 0.4, 80);
    return `M ${from.x} ${from.y} C ${from.x + controlOffset} ${from.y}, ${to.x - controlOffset} ${to.y}, ${to.x} ${to.y}`;
}

function buildVerticalBezierPath(from: NodePort, to: NodePort): string {
    const dy = Math.abs(to.y - from.y);
    const controlOffset = Math.min(dy * 0.4, 40);
    return `M ${from.x} ${from.y} C ${from.x} ${from.y + controlOffset}, ${to.x} ${to.y - controlOffset}, ${to.x} ${to.y}`;
}

/* ─── Component ─── */

interface MuybridgeNodeWiresProps {
    wires: WireDef[];
    width: number;
    height: number;
    onTransitionClick?: (wireId: string, x: number, y: number) => void;
}

export default function MuybridgeNodeWires({
    wires, width, height, onTransitionClick,
}: MuybridgeNodeWiresProps) {

    // Compute transition badges
    const badges = useMemo<TransitionBadgeInfo[]>(() => {
        return wires
            .filter(w => w.type === 'shot' && w.transition)
            .map(w => {
                const mx = (w.from.x + w.to.x) / 2;
                const my = (w.from.y + w.to.y) / 2;
                const transType = w.transition?.type || 'cut';
                const info = TRANSITION_ICONS[transType] || TRANSITION_ICONS['cut'];
                return {
                    wireId: w.id,
                    x: mx,
                    y: my,
                    type: transType,
                    icon: info.icon,
                    label: info.label,
                };
            });
    }, [wires]);

    return (
        <svg
            className="muybridge-wire-layer"
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            style={{ width, height }}
        >
            {/* Wire paths */}
            {wires.map(wire => {
                const isAudio = wire.type === 'audio';
                const path = isAudio
                    ? buildVerticalBezierPath(wire.from, wire.to)
                    : buildBezierPath(wire.from, wire.to);

                const className = [
                    'muybridge-wire',
                    isAudio && 'muybridge-wire--audio',
                    wire.isChainBroken && 'muybridge-wire--dashed',
                    wire.isGenerating && 'muybridge-wire--generating',
                    !wire.isChainBroken && !wire.isGenerating && !isAudio && 'muybridge-wire--active',
                ].filter(Boolean).join(' ');

                return (
                    <path
                        key={wire.id}
                        d={path}
                        className={className}
                    />
                );
            })}

            {/* Transition badges (rendered as foreignObject for rich HTML) */}
            {badges.map(badge => (
                <foreignObject
                    key={badge.wireId}
                    x={badge.x - 30}
                    y={badge.y - 14}
                    width={60}
                    height={28}
                    style={{ overflow: 'visible', pointerEvents: 'auto' }}
                >
                    <div
                        className="muybridge-transition-badge"
                        style={{ position: 'relative', left: '50%', top: '50%' }}
                        onClick={(e) => {
                            e.stopPropagation();
                            onTransitionClick?.(badge.wireId, badge.x, badge.y);
                        }}
                    >
                        <span className="muybridge-transition-badge__icon">{badge.icon}</span>
                        {badge.label}
                    </div>
                </foreignObject>
            ))}
        </svg>
    );
}
