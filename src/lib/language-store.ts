/* ─── Language Store (localStorage + React context) ─── */
/* Single source of truth for the entire app's language. */
/* Set once at onboarding. Drives both UI labels AND AI output. */

export type AppLanguage = 'en' | 'es' | 'pt' | 'fr' | 'ja' | 'ko' | 'zh' | 'de' | 'it' | 'ar' | 'hi';

export interface LanguageOption {
  code: AppLanguage;
  label: string;          // displayed in that language (native name)
  englishLabel: string;   // for reference
  direction: 'ltr' | 'rtl';
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'en', label: 'English',    englishLabel: 'English',    direction: 'ltr' },
  { code: 'es', label: 'Español',    englishLabel: 'Spanish',    direction: 'ltr' },
  { code: 'pt', label: 'Português',  englishLabel: 'Portuguese', direction: 'ltr' },
  { code: 'fr', label: 'Français',   englishLabel: 'French',     direction: 'ltr' },
  { code: 'ja', label: '日本語',      englishLabel: 'Japanese',   direction: 'ltr' },
  { code: 'ko', label: '한국어',      englishLabel: 'Korean',     direction: 'ltr' },
  { code: 'zh', label: '中文',        englishLabel: 'Chinese',    direction: 'ltr' },
  { code: 'de', label: 'Deutsch',    englishLabel: 'German',     direction: 'ltr' },
  { code: 'it', label: 'Italiano',   englishLabel: 'Italian',    direction: 'ltr' },
  { code: 'ar', label: 'العربية',    englishLabel: 'Arabic',     direction: 'rtl' },
  { code: 'hi', label: 'हिन्दी',       englishLabel: 'Hindi',      direction: 'ltr' },
];

const STORAGE_KEY = 'storytown_language';

export function getStoredLanguage(): AppLanguage | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw && SUPPORTED_LANGUAGES.some(l => l.code === raw)) {
      return raw as AppLanguage;
    }
    return null;
  } catch {
    return null;
  }
}

export function setStoredLanguage(lang: AppLanguage): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEY, lang);
}

/**
 * Detect the user's probable language from browser settings.
 * Used as a suggestion during onboarding — NOT auto-applied.
 */
export function detectBrowserLanguage(): AppLanguage {
  if (typeof navigator === 'undefined') return 'en';
  const browserLang = navigator.language?.split('-')[0]?.toLowerCase();
  const match = SUPPORTED_LANGUAGES.find(l => l.code === browserLang);
  return match?.code || 'en';
}
