/** One neon color per string, lowest string first: cyan, green, yellow, red. Cool colors for the thick strings. */
export const STRING_COLORS = ['#1fd9ff', '#2bf0a0', '#ffc21a', '#ff3d6b'];

export const INK = '#07060e';
export const PAPER = '#e9ecff';
export const VOLT = '#fcee0a';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function noteName(pitch: number): string {
  return NAMES[((pitch % 12) + 12) % 12];
}

export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
