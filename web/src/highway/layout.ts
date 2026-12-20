import type { Note } from '../types';

/** The stretch of neck the highway shows, in fret wires: `lo` 0 is the nut, and fret n sits between wires n-1 and n. */
export interface FretWindow {
  lo: number;
  hi: number;
}

export const LAST_FRET = 24;
export const HOME_SPAN = 8; // frets on screen, so a fret always lands in the same place
export const HOME: FretWindow = { lo: 0, hi: HOME_SPAN };

/** The neck the fretted notes sounding between two moments need, or null when there are none. Open strings need no room. */
export function fretsNeeded(notes: Note[], from: number, to: number): FretWindow | null {
  let lowest = Infinity;
  let highest = -Infinity;
  for (const note of notes) {
    if (note.t >= to) break;
    if (note.fret === 0 || note.t + note.d <= from) continue;
    lowest = Math.min(lowest, note.fret);
    highest = Math.max(highest, note.fret);
  }
  return lowest === Infinity ? null : { lo: lowest - 1, hi: highest };
}

/**
 * Where the view should rest. It stays put while the coming notes fit, moves as little as it can when
 * they do not, and grows wider than the usual span only when the notes are spread further than that.
 */
export function steadyWindow(current: FretWindow, need: FretWindow | null): FretWindow {
  const span = Math.max(HOME_SPAN, need ? need.hi - need.lo : 0);
  const least = need ? need.hi - span : current.lo;
  const most = need ? need.lo : current.lo;
  const lo = Math.max(0, Math.min(LAST_FRET - span, Math.max(least, Math.min(most, current.lo))));
  return { lo, hi: lo + span };
}

/** Sideways position of a fretted note: the middle of its fret. */
export function fretCenter(fret: number): number {
  return fret - 0.5;
}

/** Sideways position of open-string notes: one column to the left of the lowest fret in view. */
export function openColumn(lo: number): number {
  return lo - 0.5;
}

/** Row of a string, counted from the bottom of the screen. Low string at the bottom unless flipped. */
export function stringRow(string: number, count: number, flipped: boolean): number {
  return flipped ? count - 1 - string : string;
}

/** Index of the first note starting at or after a moment. Notes are in time order. */
export function firstAtOrAfter(notes: Note[], seconds: number): number {
  let low = 0;
  let high = notes.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (notes[middle].t < seconds) low = middle + 1;
    else high = middle;
  }
  return low;
}

export interface Glide {
  value: number;
  speed: number;
}

/** Moves a value toward a target the way a soft spring would: a slow start, a slow stop and no overshoot. */
export function glided(from: Glide, target: number, quickness: number, seconds: number): Glide {
  const gap = from.value - target;
  const pull = from.speed + quickness * gap;
  const fade = Math.exp(-quickness * seconds);
  return { value: target + (gap + pull * seconds) * fade, speed: (from.speed - quickness * pull * seconds) * fade };
}
