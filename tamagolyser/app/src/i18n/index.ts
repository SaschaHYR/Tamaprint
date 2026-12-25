import fr from './fr.json';
import en from './en.json';

type Strings = typeof fr;
type Lang = 'fr' | 'en';

let lang: Lang = navigator.language.startsWith('fr') ? 'fr' : 'en';
let strings: Strings = lang === 'fr' ? fr : en;

export function t(key: string, vars?: Record<string, string | number>): string {
  let s = (strings as Record<string, string>)[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.replace(`{${k}}`, String(v));
    }
  }
  return s;
}

export function getLang(): Lang { return lang; }

export function toggleLang(): Lang {
  lang = lang === 'fr' ? 'en' : 'fr';
  strings = lang === 'fr' ? fr : en;
  return lang;
}
