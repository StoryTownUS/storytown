'use client';

import React, { useRef, useState } from 'react';
import { getProviderConfig } from '@/lib/providerStore';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { recordUsageFromResponse } from '@/lib/fetchAI';

interface DocumentUploadProps {
    onExtracted: (data: ExtractedDocument) => void;
    disabled?: boolean;
}

export interface ExtractedDocument {
    projectName?: string;
    topic?: string;
    storyVision?: string;
    visualTone?: string;
    timeOfDay?: string;
    keywords?: string[];
    antiKeywords?: string[];
    mustIncludeFacts?: string[];
    suggestedDuration?: number;
    suggestedLanguage?: string;
    suggestedPlatform?: string;
    detectedCity?: string;
    detectedState?: string;
    detectedDepartment?: string;
    detectedAudience?: string;
}

export default function DocumentUpload({ onExtracted, disabled }: DocumentUploadProps) {
    const [isDragging, setIsDragging] = useState(false);
    const [isExtracting, setIsExtracting] = useState(false);
    const [fileName, setFileName] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleFile = async (file: File) => {
        setFileName(file.name);
        setError(null);
        setIsExtracting(true);

        try {
            const formData = new FormData();
            formData.append('file', file);
            const openaiKey = getProviderConfig().openaiKey;
            if (openaiKey) formData.append('openaiKey', openaiKey);

            const auth = await getAuthHeaders();
            const res = await fetch('/api/extract-document', {
                method: 'POST',
                headers: auth.Authorization ? { Authorization: auth.Authorization } : {},
                body: formData,
            });

            if (!res.ok) {
                const data = await res.json();
                throw new Error(data.error || 'Extraction failed');
            }

            const extracted = await res.json();
            recordUsageFromResponse(extracted); // MONEY-GRID: the paid read lands in the ledger
            onExtracted(extracted);
            setFileName(null); // Clear after success
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : 'Failed to extract document';
            setError(msg);
        } finally {
            setIsExtracting(false);
        }
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files[0];
        if (file) handleFile(file);
    };

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(true);
    };

    const handleDragLeave = () => {
        setIsDragging(false);
    };

    const handleClick = () => {
        fileInputRef.current?.click();
    };

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) handleFile(file);
    };

    return (
        <div className="form-group">
            <div
                className={`document-upload-zone ${isDragging ? 'dragging' : ''} ${isExtracting ? 'extracting' : ''}`}
                onDrop={handleDrop}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onClick={disabled || isExtracting ? undefined : handleClick}
                style={{
                    border: '2px dashed var(--border-default)',
                    borderRadius: '12px',
                    padding: '20px',
                    textAlign: 'center',
                    cursor: disabled || isExtracting ? 'default' : 'pointer',
                    background: isDragging
                        ? 'rgba(var(--accent-orange-rgb, 255,140,50), 0.08)'
                        : 'var(--bg-input)',
                    borderColor: isDragging
                        ? 'var(--accent-orange)'
                        : 'var(--border-default)',
                    transition: 'all 0.2s ease',
                    opacity: disabled ? 0.5 : 1,
                }}
            >
                <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,.pdf,.txt,.doc,.docx"
                    onChange={handleInputChange}
                    style={{ display: 'none' }}
                />

                {isExtracting ? (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                        <div className="upload-spinner" style={{
                            width: '24px',
                            height: '24px',
                            border: '3px solid var(--border-default)',
                            borderTopColor: 'var(--accent-orange)',
                            borderRadius: '50%',
                            animation: 'spin 0.8s linear infinite',
                        }} />
                        <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                            Extracting from {fileName}...
                        </span>
                    </div>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--text-secondary)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="17 8 12 3 7 8" />
                            <line x1="12" y1="3" x2="12" y2="15" />
                        </svg>
                        <span style={{ fontSize: '0.85rem', color: 'var(--text-primary)', fontWeight: 500 }}>
                            Drop a document to auto-fill
                        </span>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                            PDF, image, or text file — we&apos;ll extract everything
                        </span>
                    </div>
                )}

                {error && (
                    <div style={{
                        marginTop: '8px',
                        fontSize: '0.8rem',
                        color: 'var(--accent-red)',
                    }}>
                        {error}
                    </div>
                )}
            </div>
        </div>
    );
}
