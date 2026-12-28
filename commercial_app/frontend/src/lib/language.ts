export type LanguageCode = "id" | "en";

export type LanguageOption = {
  code: LanguageCode;
  label: string;
  nativeLabel: string;
  description: string;
  locale: string;
  currency: string;
  timezone: string;
};

export const DEFAULT_LANGUAGE: LanguageCode = "id";
export const LANGUAGE_STORAGE_KEY = "btp_language";

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  {
    code: "id",
    label: "Indonesian",
    nativeLabel: "Bahasa Indonesia",
    description: "Bahasa utama sistem.",
    locale: "id-ID",
    currency: "IDR",
    timezone: "Asia/Jakarta",
  },
  {
    code: "en",
    label: "English",
    nativeLabel: "English",
    description: "English option is disabled for now.",
    locale: "en-US",
    currency: "IDR",
    timezone: "Asia/Jakarta",
  },
];

export function isLanguageCode(value: unknown): value is LanguageCode {
  return value === "id" || value === "en";
}

export function getStoredLanguage(): LanguageCode {
  return DEFAULT_LANGUAGE;
}

export function applyLanguage(language: LanguageCode = DEFAULT_LANGUAGE) {
  void language;

  if (typeof document !== "undefined") {
    document.documentElement.lang = "id";
  }
}

export function saveLanguage(language: LanguageCode = DEFAULT_LANGUAGE) {
  void language;

  if (typeof window !== "undefined") {
    window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
  }

  applyLanguage(DEFAULT_LANGUAGE);
}

export function applyStoredLanguage() {
  applyLanguage(DEFAULT_LANGUAGE);
  return DEFAULT_LANGUAGE;
}

export function getLanguageOption(language: LanguageCode = DEFAULT_LANGUAGE) {
  void language;

  return LANGUAGE_OPTIONS[0];
}

export function getLanguageLocale(language: LanguageCode = DEFAULT_LANGUAGE) {
  void language;

  return "id-ID";
}

export function getLanguageCurrency(language: LanguageCode = DEFAULT_LANGUAGE) {
  void language;

  return "IDR";
}

export function getLanguageTimezone(language: LanguageCode = DEFAULT_LANGUAGE) {
  void language;

  return "Asia/Jakarta";
}

export function translateStaticText(value: string) {
  return value;
}

export function applyDomLanguage(language: LanguageCode = DEFAULT_LANGUAGE) {
  void language;

  applyLanguage(DEFAULT_LANGUAGE);
}

export function useLanguage() {
  return {
    language: DEFAULT_LANGUAGE,
    isEnglish: false,
    option: LANGUAGE_OPTIONS[0],
    translate: (value: string) => value,
  };
}

export function useAutoLanguage() {
  return undefined;
}
