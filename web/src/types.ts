export interface Note {
  t: number; // seconds from the start of the song
  d: number; // seconds held
  pitch: number; // MIDI number
  name: string;
  string: number; // 0 is the lowest string
  fret: number;
  legato: boolean; // reached by a slide or hammer-on, with no new pluck
}

export interface Section {
  start: number;
  end: number;
  label: string;
}

export interface Tuning {
  name: string;
  strings: number[]; // open-string pitches, lowest first
}

export interface Chart {
  title: string;
  duration: number;
  tempo: number;
  beats: number[];
  division: number;
  tuning: Tuning;
  notes: Note[];
  sections: Section[];
  edited: boolean;
}

export interface SongSummary {
  id: string;
  title: string;
  duration: number;
  tempo: number;
  tuning: string;
  notes: number;
  edited: boolean;
}

export interface Job {
  id: string;
  title: string;
  state: 'queued' | 'working' | 'failed';
  stage: string;
  error: string;
}

export interface Library {
  ready: SongSummary[];
  working: Job[];
  speeds: number[];
}
