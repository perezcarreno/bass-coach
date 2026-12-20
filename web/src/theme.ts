/** One color per string, lowest string first: copper, brass, verdigris, steel. */
export const STRING_COLORS = ['#ee7440', '#efc050', '#4cc9a4', '#8fb0f5'];

export const INK = '#100d0b';
export const PAPER = '#efe6d8';
export const BRASS = '#e9b872';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function noteName(pitch: number): string {
  return NAMES[((pitch % 12) + 12) % 12];
}

export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
