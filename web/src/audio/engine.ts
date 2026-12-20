import { api } from '../api';
import type { Note } from '../types';
import { type Loop, positionAfter } from './clock';
import { frequency, renderTones } from './tones';

export type Track = 'band' | 'bass' | 'tones';

const TONE_RATE = 22050;

/**
 * Plays one song. The recording arrives as four channels (band left and right, bass left and
 * right) already slowed to the chosen speed, so both parts stay lined up and each has its own
 * volume. All times this class takes and returns are song time, whatever the speed.
 */
export class Engine {
  readonly context = new AudioContext();
  playing = false;
  speed = 100;
  loop: Loop | null = null;
  duration = 0;
  onStop: () => void = () => {};

  private recording: AudioBuffer | null = null;
  private tones: AudioBuffer | null = null;
  private sources: AudioBufferSourceNode[] = [];
  private startedAt = 0;
  private offset = 0;
  private readonly levels: Record<Track, GainNode>;
  private readonly splitter: ChannelSplitterNode;

  constructor() {
    const { context } = this;
    this.levels = { band: context.createGain(), bass: context.createGain(), tones: context.createGain() };
    this.splitter = context.createChannelSplitter(4);
    const band = context.createChannelMerger(2);
    const bass = context.createChannelMerger(2);
    this.splitter.connect(band, 0, 0);
    this.splitter.connect(band, 1, 1);
    this.splitter.connect(bass, 2, 0);
    this.splitter.connect(bass, 3, 1);
    band.connect(this.levels.band);
    bass.connect(this.levels.bass);
    for (const level of Object.values(this.levels)) level.connect(context.destination);
  }

  /** Loads the recording at a speed (percent). Keeps the position; playback resumes if it was on. */
  async load(songId: string, speed: number, duration: number): Promise<void> {
    const data = await api.audio(songId, speed);
    const recording = await this.context.decodeAudioData(data);
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    this.recording = recording;
    this.speed = speed;
    this.duration = duration;
    this.tones = null;
    if (wasPlaying) this.play();
  }

  /** Rebuilds the tone track from the notes, for the current speed. */
  setNotes(notes: Note[]): void {
    const samples = renderTones(notes, this.duration, this.speed / 100, TONE_RATE);
    const buffer = this.context.createBuffer(1, samples.length, TONE_RATE);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    this.tones = buffer;
    if (this.playing) this.restart();
  }

  setLevel(track: Track, value: number): void {
    this.levels[track].gain.value = value;
  }

  time(): number {
    if (!this.playing) return this.offset;
    const real = this.context.currentTime - this.startedAt - (this.context.outputLatency || 0);
    return positionAfter(this.offset, (real * this.speed) / 100, this.loop, this.duration);
  }

  play(): void {
    if (this.playing || !this.recording) return;
    void this.context.resume();
    if (this.offset >= this.duration - 0.05) this.offset = 0;
    if (this.loop && (this.offset < this.loop.start || this.offset >= this.loop.end)) {
      this.offset = this.loop.start;
    }
    this.sources = [this.start(this.recording, this.splitter)];
    if (this.tones) this.sources.push(this.start(this.tones, this.levels.tones));
    this.sources[0].onended = () => this.finished();
    this.startedAt = this.context.currentTime;
    this.playing = true;
  }

  pause(): void {
    if (!this.playing) return;
    this.offset = this.time();
    this.silence();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(seconds: number): void {
    const wasPlaying = this.playing;
    if (wasPlaying) this.silence();
    this.offset = Math.max(0, Math.min(this.duration - 0.05, seconds));
    if (wasPlaying) this.play();
  }

  setLoop(loop: Loop | null): void {
    const at = this.time();
    this.loop = loop;
    this.seek(loop && (at < loop.start || at >= loop.end) ? loop.start : at);
  }

  /** Sounds one pitch for a moment, for tuning by ear. */
  ping(pitch: number, seconds = 2.5): void {
    void this.context.resume();
    const now = this.context.currentTime;
    const level = this.context.createGain();
    level.gain.setValueAtTime(0.0001, now);
    level.gain.exponentialRampToValueAtTime(0.35, now + 0.02);
    level.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    level.connect(this.context.destination);
    for (const [multiple, type] of [[1, 'triangle'], [2, 'sine']] as const) {
      const tone = this.context.createOscillator();
      tone.type = type;
      tone.frequency.value = frequency(pitch) * multiple;
      tone.connect(level);
      tone.start(now);
      tone.stop(now + seconds);
    }
  }

  dispose(): void {
    this.silence();
    void this.context.close();
  }

  private start(buffer: AudioBuffer, target: AudioNode): AudioBufferSourceNode {
    const source = this.context.createBufferSource();
    const stretch = 100 / this.speed; // buffer seconds per song second
    source.buffer = buffer;
    if (this.loop) {
      source.loop = true;
      source.loopStart = this.loop.start * stretch;
      source.loopEnd = this.loop.end * stretch;
    }
    source.connect(target);
    source.start(0, this.offset * stretch);
    return source;
  }

  private restart(): void {
    this.offset = this.time();
    this.silence();
    this.play();
  }

  private silence(): void {
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.sources = [];
    this.playing = false;
  }

  private finished(): void {
    this.silence();
    this.offset = 0;
    this.onStop();
  }
}
