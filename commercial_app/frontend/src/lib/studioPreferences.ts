import { useEffect, useState } from "react";

export const STUDIO_CONCEPTS = [
  { id: "desk", label: "Aurora Desk", description: "Floating dock · open canvas" },
  { id: "ledger", label: "Velvet Flow", description: "Sidebar · ruang kerja ringan" },
  { id: "monolith", label: "Studio Mono", description: "Icon rail · workspace tabs" },
] as const;
export const STUDIO_PALETTES = [
  { id: "emerald", label: "Forest Emerald", colors: ["#051F20","#0B2B26","#163832","#235347","#8EB69B","#DAF1DE"] },
  { id: "crimson", label: "Crimson Velvet", colors: ["#2C0107","#550416","#C42759","#D8D6D7","#C3C3C3","#ABABAB","#797878"] },
  { id: "obsidian", label: "Obsidian Mono", colors: ["#0B0B0B","#1A1A1A","#333333","#6B6B6B","#D9D9D9","#FFFFFF"] },
  { id: "espresso", label: "Espresso Sand", colors: ["#4A3A34","#77574A","#A8836C","#D0AE92","#EBD7BE","#F9F2E4"] },
  { id: "plum", label: "Plum Dusk", colors: ["#190019","#2B124C","#522B5B","#854F6C","#DFB6B2","#FBE4D8"] },
] as const;
export type StudioConcept = typeof STUDIO_CONCEPTS[number]["id"];
export type StudioPalette = typeof STUDIO_PALETTES[number]["id"];
export type StudioPreferences = { concept: StudioConcept; palette: StudioPalette };
const KEY = "bubiq-commercial-studio-preferences-v1";
const EVENT = "bubiq-commercial-studio-appearance";
const DEFAULTS: StudioPreferences = { concept: "desk", palette: "emerald" };
let memory: StudioPreferences = { ...DEFAULTS };

function validated(value: unknown): StudioPreferences {
  const data = (value && typeof value === "object" ? value : {}) as Partial<StudioPreferences>;
  return {
    concept: STUDIO_CONCEPTS.some((c) => c.id === data.concept) ? data.concept! : DEFAULTS.concept,
    palette: STUDIO_PALETTES.some((p) => p.id === data.palette) ? data.palette! : DEFAULTS.palette,
  };
}
export function readStudioPreferences(): StudioPreferences {
  try {
    const value = window.localStorage.getItem(KEY);
    if (value !== null) memory = validated(JSON.parse(value));
  } catch { /* Persist in memory when local storage is unavailable. */ }
  return memory;
}
export function saveStudioPreferences(update: Partial<StudioPreferences>) {
  memory = validated({ ...readStudioPreferences(), ...update });
  try { window.localStorage.setItem(KEY, JSON.stringify(memory)); } catch { /* session only */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: memory }));
}
export function useStudioPreferences(): StudioPreferences {
  const [preferences, setPreferences] = useState(readStudioPreferences);
  useEffect(() => {
    const sameWindow = (event: Event) => setPreferences(validated((event as CustomEvent).detail));
    const otherWindow = (event: StorageEvent) => {
      if (event.key === KEY || event.key === null) {
        try { memory = event.newValue && event.key === KEY ? validated(JSON.parse(event.newValue)) : { ...DEFAULTS }; }
        catch { memory = { ...DEFAULTS }; }
        setPreferences(memory);
      }
    };
    window.addEventListener(EVENT, sameWindow);
    window.addEventListener("storage", otherWindow);
    return () => { window.removeEventListener(EVENT, sameWindow); window.removeEventListener("storage", otherWindow); };
  }, []);
  return preferences;
}
