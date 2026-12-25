export type HapticKind = 'slash' | 'cleave' | 'counter' | 'heavy' | 'thermobaric' | 'clash_win';

const PATTERNS: Record<HapticKind, number | number[]> = {
  slash: 12,
  cleave: [22, 18, 42],
  counter: [18, 14, 34],
  heavy: [38, 22, 75],
  thermobaric: [30, 30, 110, 40, 150],
  clash_win: [25, 20, 45, 20, 95],
};

const STORAGE_KEY = 'jjk_shrine_haptics_v5';

/**
 * Lightweight Android haptic feedback wrapper using navigator.vibrate.
 * Gracefully no-ops on desktop browsers or when toggled off in Settings.
 */
export class HapticsEngine {
  private enabled = true;

  constructor() {
    try {
      const saved = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_KEY) : null;
      if (saved === 'false') this.enabled = false;
    } catch {
      /* ignore */
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    try {
      if (typeof window !== 'undefined') window.localStorage.setItem(STORAGE_KEY, String(enabled));
    } catch {
      /* ignore */
    }
  }

  public toggle(): boolean {
    this.setEnabled(!this.enabled);
    if (this.enabled) this.pulse('slash');
    return this.enabled;
  }

  public pulse(kind: HapticKind): void {
    if (!this.enabled) return;
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    try {
      navigator.vibrate(PATTERNS[kind]);
    } catch {
      /* ignore */
    }
  }
}
