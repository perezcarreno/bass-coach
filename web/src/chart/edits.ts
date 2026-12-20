import { noteName } from '../theme';
import type { Note } from '../types';

export const LAST_FRET = 24;
export const SHORTEST = 0.04; // seconds

export function sorted(notes: Note[]): Note[] {
  return [...notes].sort((a, b) => a.t - b.t || a.string - b.string);
}

/** A note at a string and fret. The pitch and name follow from the tuning. */
export function noteAt(t: number, d: number, string: number, fret: number, tuning: number[], legato = false): Note {
  const pitch = tuning[string] + fret;
  return { t, d, pitch, name: noteName(pitch), string, fret, legato };
}

/** The same note earlier or later, kept inside the song. */
export function shifted(note: Note, seconds: number, duration: number): Note {
  const t = Math.max(0, Math.min(duration - note.d, note.t + seconds));
  return { ...note, t: Math.round(t * 1000) / 1000 };
}

export function resized(note: Note, length: number): Note {
  return { ...note, d: Math.round(Math.max(SHORTEST, length) * 1000) / 1000 };
}

/** The note moved up or down the same string. Null when that would leave the neck. */
export function refretted(note: Note, frets: number, tuning: number[]): Note | null {
  const fret = note.fret + frets;
  if (fret < 0 || fret > LAST_FRET) return null;
  return noteAt(note.t, note.d, note.string, fret, tuning, note.legato);
}

/** The same pitch played on another string. Null when that string cannot reach it. */
export function restrung(note: Note, string: number, tuning: number[]): Note | null {
  if (string < 0 || string >= tuning.length) return null;
  const fret = note.pitch - tuning[string];
  if (fret < 0 || fret > LAST_FRET) return null;
  return noteAt(note.t, note.d, string, fret, tuning, note.legato);
}

/** A list with one note swapped for another (or removed, when the replacement is null), back in time order. */
export function replaced(notes: Note[], old: Note, next: Note | null): Note[] {
  const rest = notes.filter((note) => note !== old);
  return next ? sorted([...rest, next]) : rest;
}

/** The fret a new note on this string most likely wants: the fret of the nearest note already on it. */
export function likelyFret(notes: Note[], string: number, t: number): number {
  let best: Note | null = null;
  for (const note of notes) {
    if (note.string !== string) continue;
    if (!best || Math.abs(note.t - t) < Math.abs(best.t - t)) best = note;
  }
  return best ? best.fret : 0;
}

/** Undo and redo over whole versions of something. */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];

  constructor(public current: T) {}

  push(next: T): void {
    this.past.push(this.current);
    this.current = next;
    this.future = [];
  }

  undo(): boolean {
    const previous = this.past.pop();
    if (previous === undefined) return false;
    this.future.push(this.current);
    this.current = previous;
    return true;
  }

  redo(): boolean {
    const next = this.future.pop();
    if (next === undefined) return false;
    this.past.push(this.current);
    this.current = next;
    return true;
  }

  reset(value: T): void {
    this.past = [];
    this.future = [];
    this.current = value;
  }
}
