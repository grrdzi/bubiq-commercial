/** Sound alerts are intentionally local to the current Bubiq device. */
export type NotificationSoundPriority = "HIGH" | "MEDIUM" | "LOW";
export type NotificationSoundPreferences = { enabled: boolean; volume: number };

const STORAGE_KEY = "bubiq.notification.sound.v1";
const DEFAULT_PREFERENCES: NotificationSoundPreferences = { enabled: true, volume: 80 };

export function loadNotificationSoundPreferences(): NotificationSoundPreferences {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (!saved) return DEFAULT_PREFERENCES;
    const parsed: unknown = JSON.parse(saved);
    if (!parsed || typeof parsed !== "object") return DEFAULT_PREFERENCES;
    const entry = parsed as Record<string, unknown>;
    const enabled = typeof entry.enabled === "boolean" ? entry.enabled : true;
    const volume = typeof entry.volume === "number" && Number.isFinite(entry.volume)
      ? Math.round(Math.max(0, Math.min(100, entry.volume)))
      : DEFAULT_PREFERENCES.volume;
    return { enabled, volume };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function saveNotificationSoundPreferences(preferences: NotificationSoundPreferences): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Some Electron/browser privacy configurations can block localStorage.
  }
}

let sharedContext: AudioContext | null = null;
function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Constructor = window.AudioContext || (window as Window & {
    webkitAudioContext?: typeof AudioContext;
  }).webkitAudioContext;
  if (!Constructor) return null;
  try {
    if (!sharedContext || sharedContext.state === "closed") sharedContext = new Constructor();
    return sharedContext;
  } catch {
    return null;
  }
}

/** Browser/Electron policies may require calling this within a pointer/keyboard gesture. */
export async function unlockNotificationSound(): Promise<boolean> {
  const context = getAudioContext();
  if (!context) return false;
  if (context.state === "suspended") {
    try {
      await context.resume();
    } catch {
      return false;
    }
  }
  return context.state === "running";
}

function scheduleTone(context: AudioContext, startAt: number, frequency: number, peak: number): void {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(frequency, startAt);
  oscillator.frequency.exponentialRampToValueAtTime(frequency * 1.12, startAt + 0.18);
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(peak, startAt + 0.025);
  gain.gain.setTargetAtTime(0.0001, startAt + 0.065, 0.07);
  gain.gain.setValueAtTime(0.0001, startAt + 0.34);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(startAt);
  oscillator.stop(startAt + 0.35);
  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
  };
}

/** User-supplied MP3 copied into frontend/public by the Stage 8A installer. */
let userNotificationAudio: HTMLAudioElement | null = null;
function getCustomAudio(): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  try {
    if (!userNotificationAudio) {
      // In a Vite dev server BASE_URL is '/'. In an Electron build the
      // bundle lives under dist/assets/, while the copied MP3 is in dist/.
      // Resolve production URL from the bundle, not the current SPA route.
      const source = import.meta.env.DEV
        ? `${import.meta.env.BASE_URL}notification-custom.mp3`
        : new URL("../" + "notification-custom.mp3", import.meta.url).href;
      userNotificationAudio = new Audio(source);
      userNotificationAudio.preload = "auto";
    }
    return userNotificationAudio;
  } catch { return null; }
}

async function playUserNotificationMp3(volume: number): Promise<boolean> {
  const audio = getCustomAudio();
  if (!audio) return false;
  try {
    audio.pause();
    audio.currentTime = 0;
    audio.volume = Math.max(0, Math.min(1, volume / 100));
    await audio.play();
    return true;
  } catch {
    // MP3 unavailable or autoplay blocked: fall back to original generated chime.
    return false;
  }
}

/** Returns false if sound is blocked/unavailable; a successful return cannot detect OS hardware mute. */
export async function playNotificationChime(
  priority: NotificationSoundPriority,
  volume: number,
): Promise<boolean> {
  if (priority === "LOW" || volume <= 0) return false;
  if (await playUserNotificationMp3(volume)) return true;
  if (!(await unlockNotificationSound())) return false;
  const context = sharedContext;
  if (!context || context.state !== "running") return false;
  const level = Math.min(1, Math.max(0, volume / 100));
  const peak = level * (priority === "HIGH" ? 0.23 : 0.19);
  const startAt = context.currentTime + 0.016;
  try {
    scheduleTone(context, startAt, priority === "HIGH" ? 775 : 650, peak);
    scheduleTone(context, startAt + 0.24, priority === "HIGH" ? 1040 : 840, peak * 0.85);
    return true;
  } catch {
    return false;
  }
}
