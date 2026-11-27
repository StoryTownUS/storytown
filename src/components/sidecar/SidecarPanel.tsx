/* ═══════════════════════════════════════════════════════════════
   SidecarPanel — MiroFish Swarm Intelligence Sidecar
   
   Slide-out panel with Writers Room + Film Crew tabs.
   Shows:
     - Compact team roster (names + roles only)
     - Rounds selector
     - Start button per mode
     - Real-time agent message feed during simulation
     - Structured suggestions after completion
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useRef, useEffect, useState } from 'react';
import { useMiroFish } from '@/hooks/use-mirofish';
import type { MiroFishMode, MiroFishAgentMessage, MiroFishSuggestion } from '@/lib/mirofish/types';
import { getPersonasForMode } from '@/lib/mirofish/persona-configs';

// ─── Props ───────────────────────────────────────────────────

interface SidecarPanelProps {
    onClose: () => void;
    onToast?: (message: string, type: 'info' | 'error' | 'success') => void;
}

// ─── Component ───────────────────────────────────────────────

export default function SidecarPanel({ onToast }: SidecarPanelProps) {
    const [activeTab, setActiveTab] = useState<MiroFishMode>('writers-room');
    const [rounds, setRounds] = useState(5);
    const feedEndRef = useRef<HTMLDivElement>(null);

    const miro = useMiroFish({ onToast });

    // Auto-scroll feed
    useEffect(() => {
        feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [miro.messages.length]);

    const isRunning = miro.status === 'running' || miro.status === 'initializing';
    const isComplete = miro.status === 'complete';
    const isIdle = miro.status === 'idle';
    const activePersonas = getPersonasForMode(activeTab);

    // ── Render ──

    return (
        <div className="mf-panel">
            {/* Mode Tabs */}
            <div className="mf-tabs">
                <button
                    onClick={() => !isRunning && setActiveTab('writers-room')}
                    className={`mf-tab ${activeTab === 'writers-room' ? 'mf-tab--active' : ''} ${isRunning ? 'mf-tab--disabled' : ''}`}
                >
                    Writers Room
                </button>
                <button
                    onClick={() => !isRunning && setActiveTab('film-crew')}
                    className={`mf-tab ${activeTab === 'film-crew' ? 'mf-tab--active' : ''} ${isRunning ? 'mf-tab--disabled' : ''}`}
                >
                    Film Crew
                </button>
            </div>

            {/* Idle State: Roster + Controls */}
            {isIdle && (
                <div className="mf-idle-content">
                    {/* Compact Crew Roster */}
                    <div className="mf-roster">
                        <div className="mf-roster-title">
                            {activeTab === 'writers-room' ? 'Writing Team' : 'Film Crew'}
                        </div>
                        <div className="mf-roster-grid">
                            {activePersonas.map((p, _i) => (
                                <div key={p.id} className="mf-roster-item">
                                    <div className="mf-roster-avatar">{p.name.charAt(0)}</div>
                                    <div className="mf-roster-info">
                                        <span className="mf-roster-name">{p.name}</span>
                                        <span className="mf-roster-role">{p.role}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Rounds Selector */}
                    <div className="mf-rounds">
                        <div className="mf-rounds-header">
                            <span className="mf-rounds-label">Rounds</span>
                            <span className="mf-rounds-value">{rounds}</span>
                        </div>
                        <input
                            type="range"
                            min={1}
                            max={10}
                            value={rounds}
                            onChange={(e) => setRounds(Number(e.target.value))}
                            className="mf-rounds-slider"
                        />
                        <div className="mf-rounds-hint">
                            More rounds = deeper analysis, longer runtime
                        </div>
                    </div>

                    {/* Start Button */}
                    <div className="mf-start-section">
                        <button
                            onClick={() => miro.startSimulation(activeTab)}
                            className="mf-start-btn"
                        >
                            Start {activeTab === 'writers-room' ? 'Writers Room' : 'Film Crew'}
                        </button>
                        <div className="mf-start-hint">
                            {activePersonas.length} {activeTab === 'writers-room' ? 'writers' : 'crew members'} will review over {rounds} rounds
                        </div>
                    </div>
                </div>
            )}

            {/* Progress Bar */}
            {isRunning && (
                <div className="mf-progress">
                    <div className="mf-progress-label">
                        Round {miro.currentRound} / {miro.totalRounds}
                    </div>
                    <div className="mf-progress-bar">
                        <div
                            className="mf-progress-fill"
                            style={{ width: `${miro.totalRounds > 0 ? (miro.currentRound / miro.totalRounds) * 100 : 0}%` }}
                        />
                    </div>
                    <div className="mf-status-text">
                        {miro.status === 'initializing' ? 'Assembling team...' : 'Simulation in progress...'}
                    </div>
                </div>
            )}

            {/* Error */}
            {miro.error && (
                <div className="mf-error">
                    <span>{miro.error}</span>
                    <button onClick={miro.clearSession} className="mf-retry-btn">Try Again</button>
                </div>
            )}

            {/* Agent Feed */}
            {miro.messages.length > 0 && (
                <div className="mf-feed">
                    <div className="mf-feed-title">
                        Discussion ({miro.messages.length} messages)
                    </div>
                    <div className="mf-feed-scroll">
                        {miro.messages.map((msg: MiroFishAgentMessage) => (
                            <div key={msg.id} className="mf-message">
                                <div className="mf-msg-header">
                                    <span className="mf-msg-avatar">{msg.agentName.charAt(0)}</span>
                                    <span className="mf-msg-name">{msg.agentName}</span>
                                    <span className="mf-msg-role">{msg.role}</span>
                                    <span className="mf-msg-round">R{msg.round}</span>
                                </div>
                                <div className="mf-msg-content">{msg.content}</div>
                            </div>
                        ))}
                        <div ref={feedEndRef} />
                    </div>
                </div>
            )}

            {/* Report / Suggestions */}
            {isComplete && miro.report && (
                <div className="mf-report">
                    <div className="mf-report-title">Analysis Report</div>

                    {miro.report.summary && (
                        <div className="mf-report-summary">{miro.report.summary}</div>
                    )}

                    {miro.report.consensusPoints?.length > 0 && (
                        <div className="mf-consensus-section">
                            <div className="mf-section-label">Consensus Points</div>
                            {miro.report.consensusPoints.map((point: string, i: number) => (
                                <div key={i} className="mf-consensus-point">{point}</div>
                            ))}
                        </div>
                    )}

                    {miro.report.suggestions?.length > 0 && (
                        <div className="mf-suggestions-section">
                            <div className="mf-section-label">
                                Suggestions ({miro.report.suggestions.filter(
                                    (s: MiroFishSuggestion) => s.status === 'pending'
                                ).length} pending)
                            </div>
                            {miro.report.suggestions.map((s: MiroFishSuggestion) => (
                                <div
                                    key={s.id}
                                    className={`mf-suggestion ${s.status === 'accepted' ? 'mf-suggestion--accepted' : ''} ${s.status === 'dismissed' ? 'mf-suggestion--dismissed' : ''}`}
                                >
                                    <div className="mf-suggestion-header">
                                        <span className="mf-suggestion-category">{s.category}</span>
                                        <span className="mf-suggestion-agent">{s.agentName}</span>
                                        {s.severity === 'critical' && <span className="mf-critical-badge">!</span>}
                                    </div>
                                    <div className="mf-suggestion-title">{s.title}</div>
                                    <div className="mf-suggestion-desc">{s.description}</div>
                                    {s.status === 'pending' && (
                                        <div className="mf-suggestion-actions">
                                            <button onClick={() => miro.acceptSuggestion(s.id)} className="mf-accept-btn">Accept</button>
                                            <button onClick={() => miro.dismissSuggestion(s.id)} className="mf-dismiss-btn">Dismiss</button>
                                        </div>
                                    )}
                                    {s.status === 'accepted' && (
                                        <div className="mf-status-badge">Applied</div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* Footer Actions */}
            {(isComplete || miro.error) && (
                <div className="mf-footer">
                    <button onClick={miro.clearSession} className="mf-new-session-btn">
                        New Session
                    </button>
                </div>
            )}
        </div>
    );
}
