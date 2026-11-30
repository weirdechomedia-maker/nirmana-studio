import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { detectPreferredLanguage, type Lang } from "./langDetect";

export { detectPreferredLanguage, type Lang };

const STORAGE_KEY = "nirmana-lang";

function getInitialBrowserLang(): Lang {
  if (typeof window === "undefined") return "id";
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    stored = null;
  }
  const navLangs =
    typeof navigator !== "undefined"
      ? navigator.languages && navigator.languages.length > 0
        ? navigator.languages
        : navigator.language
          ? [navigator.language]
          : []
      : [];
  return detectPreferredLanguage(stored, navLangs);
}

interface LanguageContextValue {
  lang: Lang;
  setLang: (next: Lang) => void;
  toggleLang: () => void;
  pick: <T = string>(idVal: T, enVal: T) => T;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: "id",
  setLang: () => {},
  toggleLang: () => {},
  pick: (idVal) => idVal,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => getInitialBrowserLang());

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  function setLang(next: Lang) {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }

  function toggleLang() {
    setLang(lang === "id" ? "en" : "id");
  }

  function pick<T = string>(idVal: T, enVal: T): T {
    return lang === "en" ? enVal : idVal;
  }

  return (
    <LanguageContext.Provider value={{ lang, setLang, toggleLang, pick }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLang() {
  return useContext(LanguageContext);
}
