'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
    /** Section label shown in the error UI */
    section?: string;
    /** Compact mode for inline sections */
    compact?: boolean;
    /** Custom fallback UI */
    fallback?: ReactNode;
    /** Optional callback for external logging/telemetry */
    onError?: (error: Error, section: string) => void;
    children: ReactNode;
}

interface ErrorBoundaryState {
    hasError: boolean;
    error: Error | null;
}

/**
 * Re-usable error boundary for isolating failures to individual sections.
 *
 * Usage:
 *   <ErrorBoundary section="Visual Builder">
 *     <VisualPromptBuilder ... />
 *   </ErrorBoundary>
 */
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
    state: ErrorBoundaryState = { hasError: false, error: null };

    static getDerivedStateFromError(error: Error): ErrorBoundaryState {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, info: ErrorInfo) {
        const section = this.props.section || 'unknown';
        console.error(`[ErrorBoundary:${section}]`, error, info.componentStack);
        this.props.onError?.(error, section);
    }

    handleRetry = () => {
        this.setState({ hasError: false, error: null });
    };

    render() {
        if (this.state.hasError) {
            if (this.props.fallback) return this.props.fallback;

            const { section = 'Component', compact } = this.props;
            const errorMsg = this.state.error?.message || 'An unexpected error occurred';
            const isNetworkError = errorMsg.includes('fetch') || errorMsg.includes('network') || errorMsg.includes('CORS') || errorMsg.includes('Failed to load');

            if (compact) {
                return (
                    <div className="error-boundary error-boundary--compact">
                        <span className="error-boundary-icon">{isNetworkError ? '🌐' : '⚠️'}</span>
                        <span className="error-boundary-msg">{section} {isNetworkError ? 'lost connection' : 'failed to load'}</span>
                        <button className="error-boundary-retry" onClick={this.handleRetry}>
                            Retry
                        </button>
                    </div>
                );
            }

            return (
                <div className="error-boundary">
                    <div className="error-boundary-card">
                        <div className="error-boundary-header">
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="12" cy="12" r="10" />
                                <line x1="12" y1="8" x2="12" y2="12" />
                                <line x1="12" y1="16" x2="12.01" y2="16" />
                            </svg>
                            <h3>{section} {isNetworkError ? 'Connection Error' : 'Error'}</h3>
                        </div>
                        <p className="error-boundary-message">{errorMsg}</p>
                        <div className="error-boundary-actions">
                            <button className="error-boundary-retry" onClick={this.handleRetry}>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                                    <polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                                </svg>
                                Try Again
                            </button>
                        </div>
                        <details className="error-boundary-details">
                            <summary>Technical details</summary>
                            <pre>{this.state.error?.stack || errorMsg}</pre>
                        </details>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}
