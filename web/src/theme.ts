/** One color per string, lowest string first: steel, verdigris, brass, copper. Cool colors for the thick strings. */
export const STRING_COLORS = ['#8fb0f5', '#4cc9a4', '#efc050', '#ee7440'];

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
