export type AppearanceMode = "dark" | "light" | "system";

export type AccentColor =
  | "aqua"
  | "blue"
  | "emerald"
  | "violet"
  | "amber"
  | "rose"
  | "slate";

export type ThemeSettings = {
  appearance: AppearanceMode;
  accent: AccentColor;
};

export const APPEARANCE_OPTIONS: {
  value: AppearanceMode;
  label: string;
  description: string;
}[] = [
  { value: "dark", label: "Dark", description: "Tampilan gelap premium seperti AquaFlow." },
  { value: "light", label: "Light", description: "Tampilan terang bersih untuk ruangan terang." },
  { value: "system", label: "System", description: "Ikuti pengaturan tema dari device." },
];

export const ACCENT_OPTIONS: {
  value: AccentColor;
  label: string;
  description: string;
}[] = [
  { value: "aqua", label: "Aqua", description: "Default BTP, segar dan modern." },
  { value: "blue", label: "Blue", description: "Corporate, rapi, dan stabil." },
  { value: "emerald", label: "Emerald", description: "Cocok untuk kas, profit, dan finance." },
  { value: "violet", label: "Violet", description: "Premium, modern, dan berbeda." },
  { value: "amber", label: "Amber", description: "Hangat, cocok untuk warning/highlight." },
  { value: "rose", label: "Rose", description: "Tegas untuk aksen yang berani." },
  { value: "slate", label: "Slate", description: "Netral minimal dan tidak ramai." },
];

const APPEARANCE_KEY = "btp_appearance";
const ACCENT_KEY = "btp_accent";

function isAppearanceMode(value: string | null): value is AppearanceMode {
  return value === "dark" || value === "light" || value === "system";
}

function isAccentColor(value: string | null): value is AccentColor {
  return (
    value === "aqua" ||
    value === "blue" ||
    value === "emerald" ||
    value === "violet" ||
    value === "amber" ||
    value === "rose" ||
    value === "slate"
  );
}

export function getSystemTheme(): "dark" | "light" {
  if (typeof window === "undefined") return "dark";

  return window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
}

export function getStoredThemeSettings(): ThemeSettings {
  if (typeof window === "undefined") {
    return {
      appearance: "light",
      accent: "violet",
    };
  }

  const storedAppearance = window.localStorage.getItem(APPEARANCE_KEY);
  const storedAccent = window.localStorage.getItem(ACCENT_KEY);

  return {
    appearance: isAppearanceMode(storedAppearance)
      ? storedAppearance
      : "light",
    accent: isAccentColor(storedAccent) ? storedAccent : "violet",
  };
}

export function resolveTheme(appearance: AppearanceMode): "dark" | "light" {
  if (appearance === "system") {
    return getSystemTheme();
  }

  return appearance;
}

export function applyThemeSettings(settings: ThemeSettings) {
  if (typeof document === "undefined") return;

  const resolvedTheme = resolveTheme(settings.appearance);
  const root = document.documentElement;

  root.dataset.theme = resolvedTheme;
  root.dataset.appearance = settings.appearance;
  root.dataset.accent = settings.accent;

  root.classList.toggle("dark", resolvedTheme === "dark");
  root.classList.toggle("light", resolvedTheme === "light");
}

/**
 * Save theme safely.
 *
 * Important:
 * This accepts partial changes and merges them with the latest localStorage value.
 * That prevents SettingsPage from accidentally restoring an old appearance
 * when only the accent is changed, and prevents MainLayout from accidentally
 * restoring an old accent when only light/dark is toggled.
 */
export function saveThemeSettings(nextSettings: Partial<ThemeSettings>) {
  if (typeof window === "undefined") return getStoredThemeSettings();

  const currentSettings = getStoredThemeSettings();

  const settings: ThemeSettings = {
    appearance: nextSettings.appearance ?? currentSettings.appearance,
    accent: nextSettings.accent ?? currentSettings.accent,
  };

  window.localStorage.setItem(APPEARANCE_KEY, settings.appearance);
  window.localStorage.setItem(ACCENT_KEY, settings.accent);

  applyThemeSettings(settings);

  window.dispatchEvent(
    new CustomEvent<ThemeSettings>("btp-theme-change", {
      detail: settings,
    }),
  );

  return settings;
}

export function initTheme() {
  const settings = getStoredThemeSettings();
  applyThemeSettings(settings);

  if (typeof window === "undefined") return;

  const media = window.matchMedia("(prefers-color-scheme: light)");

  const handleSystemThemeChange = () => {
    const latest = getStoredThemeSettings();

    if (latest.appearance === "system") {
      applyThemeSettings(latest);

      window.dispatchEvent(
        new CustomEvent<ThemeSettings>("btp-theme-change", {
          detail: latest,
        }),
      );
    }
  };

  media.addEventListener?.("change", handleSystemThemeChange);

  return () => {
    media.removeEventListener?.("change", handleSystemThemeChange);
  };
}
