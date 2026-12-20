const KEY = 'bass-coach';

export interface Settings {
  band: number;
  bass: number;
  tones: number;
  lowOnTop: boolean; // the low string is drawn at the top, as you see it looking down at the bass
}

const DEFAULTS: Settings = { band: 0.8, bass: 1, tones: 0, lowOnTop: true };

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(settings));
}
