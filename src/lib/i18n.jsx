import React, { createContext, useContext, useEffect, useState, useRef } from 'react';
import translations from './translations.json';

// Vietnamese is the source language. English comes from translations.json (exact strings)
// and from PATTERNS below (strings with a variable part, often built by the backend).
let currentLanguage = 'vi';
export const isEn = () => currentLanguage === 'en';
export const locale = () => (currentLanguage === 'en' ? 'en-US' : 'vi-VN');

const PATTERNS = [
  [/^Quét (.+)$/, (m) => `Scan: ${m[1]}`],
  [/^(.+) · gói (.+)$/, (m) => `${m[1]} · ${m[2]} plan`],
  [/^gói (.+)$/, (m) => `${m[1]} plan`],
  [/^(\d+) giờ$/, (m) => `${m[1]} hours`],
  [/^(\d+) ngày( \((.+)\))?$/, (m) => `${m[1]} days${m[2] ? ` (${m[3]})` : ''}`],
  [/^Task (\d+)$/, (m) => `Task ${m[1]}`],
];

export const t = (value) => {
  if (currentLanguage !== 'en' || typeof value !== 'string') return value;
  if (translations[value] != null) return translations[value];
  for (const [re, fn] of PATTERNS) { const m = value.match(re); if (m) return fn(m); }
  return value;
};

const Context = createContext({ language: 'vi', setLanguage: () => {} });
export const useLanguage = () => useContext(Context);
export function LanguageProvider({ children }) {
  const [language, set] = useState('vi');
  const changed = useRef(false);
  useEffect(() => { window.supercha?.init().then(d => { if (!changed.current) set(d.prefs?.language === 'en' ? 'en' : 'vi'); }).catch(() => {}); }, []);
  const setLanguage = async value => { changed.current = true; await window.supercha.setPrefs({ language: value }); set(value); };
  currentLanguage = language;
  useEffect(() => { document.documentElement.lang = language; }, [language]);
  return <Context.Provider value={{ language, setLanguage }}>{children}</Context.Provider>;
}
export function T({ vi, en }) { const { language } = useLanguage(); return language === 'en' ? en : vi; }
