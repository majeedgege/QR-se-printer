import React, { createContext, useContext, useState } from 'react';
import { TRANSLATIONS } from '../../shared/i18n';
import type { AppLanguage } from '../../shared/types';

interface LanguageContextValue {
  lang: AppLanguage;
  dir: 'ltr' | 'rtl';
  setLang: (l: AppLanguage) => void;
  toggleLang: () => void;
  t: (key: string) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('pqpn_lang') : null;
    return saved === 'ur' ? 'ur' : 'en';
  });

  const setLang = (next: AppLanguage) => {
    setLangState(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('pqpn_lang', next);
    }
  };

  const toggleLang = () => setLang(lang === 'en' ? 'ur' : 'en');
  const dir = lang === 'ur' ? 'rtl' : 'ltr';
  const t = (key: string) => TRANSLATIONS[lang][key] || TRANSLATIONS.en[key] || key;

  return (
    <LanguageContext.Provider value={{ lang, dir, setLang, toggleLang, t }}>
      <div dir={dir} className={lang === 'ur' ? 'font-urdu' : ''}>
        {children}
      </div>
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage must be used within LanguageProvider');
  return ctx;
}
