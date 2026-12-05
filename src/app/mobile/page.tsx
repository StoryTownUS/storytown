'use client';
import { toast } from 'sonner';

/* ═══════════════════════════════════════════════════════════════
   Mobile Companion — Main Page
   
   This app is not where stories are written —
   it's where they are captured before they disappear.
   
   Flow: Login → Projects → Project (Chat)
   ═══════════════════════════════════════════════════════════════ */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { getSupabase } from '@/lib/supabase';
import { loadProjects, saveProject } from '@/lib/project-sync';
import type { SyncedProject } from '@/lib/commit-types';
import type { User } from '@supabase/supabase-js';
import { isPersonalMode } from '@/lib/personal-mode';
import { LoadingLine } from '@/components/ui/loading-line';

type Screen = 'login' | 'projects' | 'project';

/** Personal mode: the phone companion syncs through the online account — there is none on this computer. */
export default function MobilePage() {
    if (isPersonalMode()) {
        return <main style={{ padding: 24, fontFamily: 'system-ui, sans-serif' }}>The phone companion needs the online service — not in personal mode. Open Story Town on this computer.</main>;
    }
    return <MobileCompanion />;
}

function MobileCompanion() {
    const [screen, setScreen] = useState<Screen>('login');
    const [user, setUser] = useState<User | null>(null);
    const [projects, setProjects] = useState<SyncedProject[]>([]);
    // the list read (owner 2026-11-29): 'loading' until it answers (never "No projects yet." before), or its error
    const [listRead, setListRead] = useState<'loading' | 'ready' | { error: string }>('loading');
    const [activeProject, setActiveProject] = useState<SyncedProject | null>(null);
    const [loading, setLoading] = useState(true);

    // Check auth on mount
    useEffect(() => {
        const supabase = getSupabase();
        supabase.auth.getSession().then(({ data: { session } }) => {
            if (session?.user) {
                setUser(session.user);
                setScreen('projects');
            }
            setLoading(false);
        });

        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
            if (session?.user) {
                setUser(session.user);
                setScreen('projects');
            } else {
                setUser(null);
                setScreen('login');
            }
        });

        return () => subscription.unsubscribe();
    }, []);

    // Load projects when on projects screen
    useEffect(() => {
        if (screen === 'projects' && user) {
            loadProjects().then(({ projects: p, error }) => {
                setProjects(p);
                setListRead(error ? { error } : 'ready');
            });
        }
    }, [screen, user]);

    if (loading) {
        return (
            <div className="mobile-loading">
                <div className="mobile-loading-spinner" />
            </div>
        );
    }

    switch (screen) {
        case 'login':
            return <LoginScreen />;
        case 'projects':
            return (
                <ProjectsScreen
                    projects={projects}
                    listRead={listRead}
                    user={user}
                    onSelectProject={(p) => { setActiveProject(p); setScreen('project'); }}
                    onNewProject={async (title: string) => {
                        const { id, error } = await saveProject({ title });
                        if (!error && id) {
                            const newProject: SyncedProject = {
                                id,
                                userId: user?.id ?? '',
                                title,
                                createdAt: new Date().toISOString(),
                                updatedAt: new Date().toISOString(),
                            };
                            setProjects(prev => [newProject, ...prev]);
                            setActiveProject(newProject);
                            setScreen('project');
                        }
                    }}
                    onRefresh={async () => {
                        const { projects: p, error } = await loadProjects();
                        setProjects(p);
                        setListRead(error ? { error } : 'ready');
                    }}
                />
            );
        case 'project':
            return (
                <ProjectTabsScreen
                    project={activeProject!}
                    onBack={() => setScreen('projects')}
                />
            );
    }
}

/* ═══════════════════════════════════════════════════════════════
   Screen 1: Login
   ═══════════════════════════════════════════════════════════════ */

function LoginScreen() {
    const [loggingIn, setLoggingIn] = useState(false);

    const handleGoogleLogin = async () => {
        setLoggingIn(true);
        const supabase = getSupabase();
        await supabase.auth.signInWithOAuth({
            provider: 'google',
            options: {
                redirectTo: `${window.location.origin}/mobile`,
            },
        });
    };

    return (
        <div className="mobile-login">
            <div className="mobile-login-brand">
                <svg className="mobile-login-logo" viewBox="0 0 40 40" fill="none">
                    <rect width="40" height="40" rx="10" fill="url(#logo-grad)" />
                    <text x="50%" y="55%" dominantBaseline="middle" textAnchor="middle"
                        fill="#fff" fontFamily="serif" fontSize="22" fontWeight="700">S</text>
                    <defs>
                        <linearGradient id="logo-grad" x1="0" y1="0" x2="40" y2="40">
                            <stop offset="0%" stopColor="#f59e0b" />
                            <stop offset="100%" stopColor="#d97706" />
                        </linearGradient>
                    </defs>
                </svg>
                <h1 className="mobile-login-title">Story Town</h1>
                <p className="mobile-login-subtitle">Capture & Direct</p>
            </div>

            <button
                className="mobile-login-google"
                onClick={handleGoogleLogin}
                disabled={loggingIn}
            >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                </svg>
                {loggingIn ? 'Signing in...' : 'Continue with Google'}
            </button>

            <p className="mobile-login-footer">
                Capture ideas anywhere. Commit to your story.
            </p>
        </div>
    );
}

/* ═══════════════════════════════════════════════════════════════
   Screen 2: Projects
   ═══════════════════════════════════════════════════════════════ */

function ProjectsScreen({
    projects,
    listRead,
    user,
    onSelectProject,
    onNewProject,
    onRefresh,
}: {
    projects: SyncedProject[];
    listRead: 'loading' | 'ready' | { error: string };
    user: User | null;
    onSelectProject: (p: SyncedProject) => void;
    onNewProject: (title: string) => Promise<void>;
    onRefresh: () => Promise<void>;
}) {
    const [refreshing, setRefreshing] = useState(false);
    const [creating, setCreating] = useState(false);

    const handleRefresh = async () => {
        setRefreshing(true);
        await onRefresh();
        setRefreshing(false);
    };

    const handleSignOut = async () => {
        const supabase = getSupabase();
        await supabase.auth.signOut();
    };

    const formatDate = (iso: string) => {
        const d = new Date(iso);
        return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    };

    return (
        <div className="mobile-projects">
            <div className="mobile-projects-header">
                <h1 className="mobile-projects-title">Your Projects</h1>
                <div className="mobile-projects-actions">
                    <button
                        className="mobile-icon-btn"
                        onClick={handleRefresh}
                        disabled={refreshing}
                        aria-label="Refresh projects"
                    >
                        <svg className={refreshing ? 'spin-icon' : ''} width="18" height="18" viewBox="0 0 24 24"
                            fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                        </svg>
                    </button>
                    <button className="mobile-icon-btn" onClick={handleSignOut} aria-label="Sign out">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                            <polyline points="16 17 21 12 16 7" />
                            <line x1="21" y1="12" x2="9" y2="12" />
                        </svg>
                    </button>
                </div>
            </div>

            {typeof listRead === 'object' && (
                <p className="mobile-projects-empty-sub" role="alert">Couldn&apos;t read your projects: {listRead.error}</p>
            )}
            {projects.length === 0 && listRead === 'loading' ? (
                <div className="mobile-projects-empty"><LoadingLine text="Loading your projects…" /></div>
            ) : projects.length === 0 && listRead === 'ready' ? (
                <div className="mobile-projects-empty">
                    <p>No projects yet.</p>
                    <p className="mobile-projects-empty-sub">
                        Start one here or save from the desktop app.
                    </p>
                </div>
            ) : (
                <div className="mobile-projects-list">
                    {projects.map(p => (
                        <button
                            key={p.id}
                            className="mobile-project-card"
                            onClick={() => onSelectProject(p)}
                        >
                            <div className="mobile-project-info">
                                <span className="mobile-project-name">{p.title}</span>
                                <span className="mobile-project-date">
                                    Last edited {formatDate(p.updatedAt)}
                                </span>
                            </div>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                                stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                                className="mobile-project-arrow">
                                <polyline points="9 18 15 12 9 6" />
                            </svg>
                        </button>
                    ))}
                </div>
            )}

            <div className="mobile-new-project-bar">
                <button
                    className="mobile-new-project-btn"
                    disabled={creating}
                    onClick={async () => {
                        const title = prompt('Project name');
                        if (!title?.trim()) return;
                        setCreating(true);
                        await onNewProject(title.trim());
                        setCreating(false);
                    }}
                >
                    {creating ? 'Creating...' : 'New Project'}
                </button>
            </div>

            <div className="mobile-projects-footer">
                <span>{user?.email}</span>
            </div>
        </div>
    );
}

/* ═══════════════════════════════════════════════════════════════
   Screen 3: Chat (Open Thought)
   ═══════════════════════════════════════════════════════════════ */

interface ChatMessage {
    id: string;
    role: 'user' | 'assistant';
    content: string;
}

function ChatScreen({
    project,
}: {
    project: SyncedProject;
    onBack: () => void;
}) {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [input, setInput] = useState('');
    const [sending, setSending] = useState(false);
    const [committing, setCommitting] = useState(false);
    const [listening, setListening] = useState(false);
    const [speaking, setSpeaking] = useState<string | null>(null);
    const [inputFocused, setInputFocused] = useState(false);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const recognitionRef = useRef<any>(null);

    const scrollToBottom = useCallback(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, []);

    useEffect(() => { scrollToBottom(); }, [messages, scrollToBottom]);

    const handleSend = async () => {
        const text = input.trim();
        if (!text || sending) return;

        const userMsg: ChatMessage = {
            id: crypto.randomUUID(),
            role: 'user',
            content: text,
        };
        setMessages(prev => [...prev, userMsg]);
        setInput('');
        setSending(true);

        try {
            const supabase = getSupabase();
            const { data: { session } } = await supabase.auth.getSession();
            const token = session?.access_token;

            const res = await fetch('/api/chat/open-thought', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
                },
                body: JSON.stringify({
                    messages: [...messages, userMsg].map(m => ({
                        role: m.role,
                        content: m.content,
                    })),
                    projectContext: {
                        title: project.title,
                        genre: project.metadata?.genre,
                    },
                }),
            });

            if (!res.ok) throw new Error(`API error: ${res.status}`);

            // The OT API streams plain text — read it chunk by chunk
            const reader = res.body?.getReader();
            const decoder = new TextDecoder();

            if (!reader) throw new Error('No response body');

            const assistantId = crypto.randomUUID();
            // Add empty assistant message that we'll fill in real-time
            setMessages(prev => [...prev, {
                id: assistantId,
                role: 'assistant' as const,
                content: '',
            }]);

            let fullContent = '';
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                const chunk = decoder.decode(value, { stream: true });
                fullContent += chunk;
                const snapshot = fullContent;
                setMessages(prev => prev.map(m =>
                    m.id === assistantId ? { ...m, content: snapshot } : m
                ));
            }
        } catch (err) {
            console.error('[mobile] Chat error:', err);
            const errorMsg: ChatMessage = {
                id: crypto.randomUUID(),
                role: 'assistant',
                content: 'Something went wrong. Try again.',
            };
            setMessages(prev => [...prev, errorMsg]);
        } finally {
            setSending(false);
        }
    };

    const handleCommit = async () => {
        if (messages.length === 0 || committing) return;
        setCommitting(true);

        try {
            // For now, save messages to Supabase as OT messages
            const supabase = getSupabase();
            const { data: { session } } = await supabase.auth.getSession();
            const user = session?.user;
            if (!user) throw new Error('Not authenticated');

            const rows = messages.map(m => ({
                project_id: project.id,
                user_id: user.id,
                role: m.role,
                content: m.content,
                source: 'mobile' as const,
            }));

            const { error } = await supabase.from('ot_messages').insert(rows);
            if (error) throw error;

            // Visual feedback
            const commitMsg: ChatMessage = {
                id: crypto.randomUUID(),
                role: 'assistant',
                content: `Committed ${messages.length} messages to "${project.title}". They'll appear on the desktop next time you open this project.`,
            };
            setMessages(prev => [...prev, commitMsg]);
        } catch (err) {
            console.error('[mobile] Commit error:', err);
        } finally {
            setCommitting(false);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSend();
        }
    };

    // ── Voice Input (Speech-to-Text) ──
    const toggleVoiceInput = useCallback(() => {
        if (listening) {
            recognitionRef.current?.stop();
            setListening(false);
            return;
        }
        const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!SpeechRecognition) {
            toast.error('Voice input not supported on this browser.');
            return;
        }
        const recognition = new SpeechRecognition();
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.lang = 'en-US';
        recognition.onresult = (event: any) => {
            let transcript = '';
            for (let i = 0; i < event.results.length; i++) {
                transcript += event.results[i][0].transcript;
            }
            setInput(prev => {
                // Replace interim results
                const base = prev.replace(/\[🎙.*\]$/, '').trim();
                if (event.results[0].isFinal) {
                    return base ? base + ' ' + transcript : transcript;
                }
                return base ? base + ' ' + transcript : transcript;
            });
        };
        recognition.onerror = () => setListening(false);
        recognition.onend = () => setListening(false);
        recognitionRef.current = recognition;
        recognition.start();
        setListening(true);
    }, [listening]);

    // ── Text-to-Speech ──
    const speakMessage = useCallback((msgId: string, text: string) => {
        if (speaking === msgId) {
            window.speechSynthesis.cancel();
            setSpeaking(null);
            return;
        }
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.0;
        utterance.pitch = 1.0;
        utterance.onend = () => setSpeaking(null);
        utterance.onerror = () => setSpeaking(null);
        setSpeaking(msgId);
        window.speechSynthesis.speak(utterance);
    }, [speaking]);

    /* ── Smart commit: show when intent emerges ── */
    const showCommit = messages.length >= 3 || messages.some(m => {
        if (m.role !== 'assistant' || !m.content) return false;
        // Structured/actionable: contains lists, colons, multi-line blocks
        return /^\s*[-*\d]\./m.test(m.content) ||
               (m.content.includes('\n') && m.content.includes(':')) ||
               m.content.split('\n').length >= 4;
    });

    return (
        <div className={`mobile-chat${inputFocused ? ' mobile-chat-typing-active' : ''}`}>

            <div className="mobile-chat-messages">
                {messages.length === 0 && (
                    <div className="mobile-chat-empty">
                        <p className="mobile-chat-empty-title">What are you thinking?</p>
                        <p className="mobile-chat-empty-sub">
                            Start talking about your story. I'll help you find the structure.
                        </p>
                    </div>
                )}
                {messages.map(m => (
                    <div key={m.id} className={`mobile-chat-msg mobile-chat-msg-${m.role}`}>
                        {m.role === 'assistant' && (
                            <span className="mobile-chat-ai-icon">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                                    <path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 16.8l-6.2 4.5 2.4-7.4L2 9.4h7.6z" />
                                </svg>
                            </span>
                        )}
                        <div className="mobile-chat-bubble">
                            {m.content}
                            {m.role === 'assistant' && m.content && (
                                <button
                                    className={`mobile-chat-speak-btn${speaking === m.id ? ' active' : ''}`}
                                    onClick={() => speakMessage(m.id, m.content)}
                                    aria-label={speaking === m.id ? 'Stop speaking' : 'Read aloud'}
                                >
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                                        stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        {speaking === m.id ? (
                                            <><rect x="6" y="4" width="4" height="16" /><rect x="14" y="4" width="4" height="16" /></>
                                        ) : (
                                            <><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M15.54 8.46a5 5 0 0 1 0 7.07" /><path d="M19.07 4.93a10 10 0 0 1 0 14.14" /></>
                                        )}
                                    </svg>
                                </button>
                            )}
                        </div>
                    </div>
                ))}
                {sending && (
                    <div className="mobile-chat-msg mobile-chat-msg-assistant">
                        <span className="mobile-chat-ai-icon">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                                <path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 16.8l-6.2 4.5 2.4-7.4L2 9.4h7.6z" />
                            </svg>
                        </span>
                        <div className="mobile-chat-bubble mobile-chat-typing">
                            <span /><span /><span />
                        </div>
                    </div>
                )}
                <div ref={messagesEndRef} />
            </div>

            <div className="mobile-chat-input-bar">
                <textarea
                    ref={inputRef}
                    className="mobile-chat-input"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    onFocus={() => setInputFocused(true)}
                    onBlur={() => setInputFocused(false)}
                    placeholder="What are you thinking..."
                    rows={1}
                    disabled={sending}
                />
                <button
                    className={`mobile-chat-mic${listening ? ' mobile-chat-mic-active' : ''}`}
                    onClick={toggleVoiceInput}
                    aria-label={listening ? 'Stop listening' : 'Voice input'}
                >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
                        stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                        <line x1="12" y1="19" x2="12" y2="23" />
                        <line x1="8" y1="23" x2="16" y2="23" />
                    </svg>
                </button>
                <button
                    className="mobile-chat-send"
                    onClick={handleSend}
                    disabled={!input.trim() || sending}
                    aria-label="Send"
                >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
                        stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="22" y1="2" x2="11" y2="13" />
                        <polygon points="22 2 15 22 11 13 2 9 22 2" />
                    </svg>
                </button>
            </div>

            {showCommit && (
                <div className="mobile-chat-commit-bar">
                    <button
                        className="mobile-chat-commit"
                        onClick={handleCommit}
                        disabled={messages.length === 0 || committing}
                    >
                        {committing ? 'Committing...' : 'Commit to Story'}
                    </button>
                </div>
            )}
        </div>
    );
}

/* ═══════════════════════════════════════════════════════════════
   Screen 4: Project (Chat)
   The old Capture tab recorded takes into the retired cloud take
   store; it was removed with it (AD-M0). The phone gets rewritten later.
   ═══════════════════════════════════════════════════════════════ */

function ProjectTabsScreen({
    project,
    onBack,
}: {
    project: SyncedProject;
    onBack: () => void;
}) {
    return (
        <div className="mobile-project-tabs" data-tab="chat">
            {/* Header */}
            <div className="mobile-tabs-header">
                <button className="mobile-chat-back" onClick={onBack} aria-label="Back to projects">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none"
                        stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="15 18 9 12 15 6" />
                    </svg>
                </button>
                <div className="mobile-tabs-header-info">
                    <span className="mobile-chat-project-name">{project.title}</span>
                    <span className="mobile-chat-header-sub">Open Thought</span>
                </div>
            </div>

            {/* Content */}
            <div className="mobile-tabs-content">
                <ChatScreen project={project} onBack={onBack} />
            </div>
        </div>
    );
}
