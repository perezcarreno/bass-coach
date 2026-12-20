import { api } from '../api';
import { usableLoop } from '../audio/clock';
import { Engine, type Track } from '../audio/engine';
import { History } from '../chart/edits';
import { Highway } from '../highway/scene';
import { type Settings, loadSettings, saveSettings } from '../settings';
import { STRING_COLORS, clock, noteName } from '../theme';
import { retuneSteps } from '../tuning';
import type { Chart, Note } from '../types';
import { carefulButton, el } from '../ui/dom';
import { SectionMap } from '../ui/sectionmap';
import { Timeline } from './timeline';

export type Mode = 'play' | 'edit';

const SPEEDS = [50, 60, 70, 80, 90, 100];
const SAVE_DELAY_MS = 700;
const TONE_DELAY_MS = 350;
const SKIP_SECONDS = 5;

/** One song open for playing along or for fixing its notes. Both views share the sound and the position. */
export class Session {
  private readonly engine = new Engine();
  private readonly history: History<Note[]>;
  private readonly settings: Settings = loadSettings();
  private readonly stage = el('div', { class: 'stage' });
  private readonly highwayHost = el('div', { class: 'highway' });
  private readonly timelineCanvas = el('canvas', { class: 'timeline' });
  private readonly mapCanvas = el('canvas', { class: 'map' });
  private readonly timeLabel = el('span', { class: 'time' }, '0:00');
  private readonly playButton = el('button', { class: 'play', onclick: () => this.toggle() }, 'Play');
  private readonly sectionButton = el('button', { class: 'quiet outlined', title: 'Repeat the section the song is in (L)', onclick: () => this.loopSection() });
  private readonly rangeButton = el('button', { class: 'quiet outlined', title: 'Then drag across the strip at the top to mark the part to repeat', onclick: () => this.pickRange(!this.picking) }, 'Drag a range');
  private readonly loopText = el('span', {});
  private readonly looping = el(
    'div',
    { class: 'looping' },
    this.loopText,
    el('button', { title: 'Stop repeating (Esc)', onclick: () => this.clearLoop() }, 'Stop loop'),
  );
  private picking = false;
  private sectionShown: string | null = null;
  private readonly status = el('span', { class: 'status' });
  private readonly busy = el('div', { class: 'busy' }, 'Loading the recording');
  private readonly speedButtons = new Map<number, HTMLButtonElement>();
  private readonly modeButtons = new Map<Mode, HTMLButtonElement>();
  private readonly rowButtons = new Map<boolean, HTMLButtonElement>();
  private readonly editTools: HTMLElement;
  private readonly revertButton: HTMLButtonElement;
  private readonly timeline: Timeline;
  private readonly map: SectionMap;
  private highway: Highway | null = null;
  private highwayStale = false;
  private frameId = 0;
  private lastFrame = performance.now();
  private saveTimer = 0;
  private toneTimer = 0;
  private closed = false;
  private readonly onKey = (event: KeyboardEvent) => this.key(event);

  static async open(root: HTMLElement, songId: string, mode: Mode): Promise<Session> {
    const chart = await api.chart(songId);
    const session = new Session(root, songId, chart, mode);
    await session.loadSpeed(100);
    return session;
  }

  private constructor(root: HTMLElement, private readonly songId: string, private readonly chart: Chart, private mode: Mode) {
    this.history = new History(chart.notes);
    this.timeline = new Timeline(this.timelineCanvas, chart, {
      notes: () => this.history.current,
      change: (notes, selected) => this.change(notes, selected),
      seek: (seconds) => this.engine.seek(seconds),
    });
    this.map = new SectionMap(this.mapCanvas, chart, {
      seek: (seconds) => this.engine.seek(seconds),
      loop: (start, end) => this.setLoop(start, end),
    });
    this.timeline.flipped = this.settings.lowOnTop;
    this.revertButton = carefulButton('Back to automatic', 'Click again to drop your fixes', () => void this.revert());
    this.editTools = this.buildEditTools();
    this.stage.append(this.highwayHost, this.timelineCanvas, this.busy);
    root.replaceChildren(el('div', { class: 'session' }, this.buildTop(), this.mapCanvas, this.stage, this.editTools, this.buildBottom()));

    for (const track of ['band', 'bass', 'tones'] as const) this.engine.setLevel(track, this.settings[track]);
    this.engine.onStop = () => this.showPlaying();
    window.addEventListener('keydown', this.onKey);
    // a clicked button keeps the keyboard focus, and Space would press it again instead of playing
    root.addEventListener('click', (event) => (event.target as HTMLElement).closest('button')?.blur());
    this.showLoop();
    this.showSection(0);
    this.setMode(mode);
    this.frameId = requestAnimationFrame(() => this.frame());
  }

  close(): void {
    this.closed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.toneTimer);
    if (this.saveTimer) void this.save();
    window.removeEventListener('keydown', this.onKey);
    this.highway?.dispose();
    this.engine.dispose();
  }

  private buildTop(): HTMLElement {
    const modes = el('div', { class: 'segmented modes' });
    for (const [mode, text] of [['play', 'Highway'], ['edit', 'Fix notes']] as const) {
      const button = el('button', { onclick: () => this.setMode(mode) }, text);
      this.modeButtons.set(mode, button);
      modes.append(button);
    }
    return el(
      'header',
      { class: 'bar top' },
      el('a', { class: 'back', href: '#/' }, '← Library'),
      el('h1', {}, this.chart.title),
      el('span', { class: 'tempo' }, `${Math.round(this.chart.tempo)} BPM`),
      this.buildTuning(),
      modes,
    );
  }

  private buildTuning(): HTMLElement {
    const { strings, name } = this.chart.tuning;
    const steps = retuneSteps(strings);
    const pings = strings.map((pitch, string) =>
      el('button', { class: 'ping', style: `--string:${STRING_COLORS[string]}`, onclick: () => this.engine.ping(pitch + 12) }, noteName(pitch)),
    );
    return el(
      'details',
      { class: `tuning ${steps.length ? 'retune' : ''}` },
      el('summary', {}, steps.length ? `Retune: ${name}` : name),
      el(
        'div',
        { class: 'popover' },
        steps.length ? el('p', {}, 'This song goes lower than standard tuning. Tune your:') : el('p', {}, 'Standard tuning. Nothing to change.'),
        steps.length ? el('ul', {}, ...steps.map((step) => el('li', {}, step))) : null,
        el('p', { class: 'hint' }, 'Hear each string, low to high (one octave up, so small speakers can play it):'),
        el('div', { class: 'pings' }, ...pings),
      ),
    );
  }

  private buildBottom(): HTMLElement {
    const speeds = el('div', { class: 'segmented' });
    for (const speed of SPEEDS) {
      const button = el('button', { onclick: () => void this.loadSpeed(speed) }, `${speed}%`);
      this.speedButtons.set(speed, button);
      speeds.append(button);
    }
    const rows = el('div', { class: 'segmented' });
    for (const [onTop, text] of [[false, 'Bottom'], [true, 'Top']] as const) {
      const button = el('button', { onclick: () => this.putLowString(onTop) }, text);
      this.rowButtons.set(onTop, button);
      rows.append(button);
    }
    this.putLowString(this.settings.lowOnTop);
    return el(
      'footer',
      { class: 'bar bottom' },
      el('div', { class: 'group' }, this.playButton, this.timeLabel),
      el('div', { class: 'group' }, el('span', { class: 'label' }, 'Speed'), speeds),
      el(
        'div',
        { class: 'group' },
        el('span', { class: 'label' }, 'Loop'),
        this.sectionButton,
        this.rangeButton,
        this.looping,
      ),
      el('div', { class: 'group mix' }, this.slider('band', 'Band', 1.5), this.slider('bass', 'Bass', 2), this.slider('tones', 'Note tones', 1.5)),
      el('div', { class: 'group' }, el('span', { class: 'label' }, 'Low string'), rows),
    );
  }

  private slider(track: Track, text: string, most: number): HTMLElement {
    const input = el('input', { type: 'range', min: '0', max: String(most), step: '0.01', value: String(this.settings[track]) });
    input.addEventListener('input', () => {
      this.settings[track] = Number(input.value);
      this.engine.setLevel(track, this.settings[track]);
      saveSettings(this.settings);
    });
    return el('label', { class: 'slider' }, el('span', {}, text), input);
  }

  private buildEditTools(): HTMLElement {
    const keys = 'Click a note to select it. Drag to move, pull its right end to resize. Double-click a string to add a note. ↑↓ fret · Shift ↑↓ string · ←→ nudge · S slide · Delete · ⌘Z undo';
    return el(
      'div',
      { class: 'edit-tools' },
      el('p', {}, keys),
      el('button', { class: 'quiet', onclick: () => this.timeline.zoomBy(-1) }, 'Zoom out'),
      el('button', { class: 'quiet', onclick: () => this.timeline.zoomBy(1) }, 'Zoom in'),
      this.status,
      this.revertButton,
    );
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.stage.dataset.mode = mode;
    this.editTools.hidden = mode !== 'edit';
    this.modeButtons.forEach((button, each) => button.classList.toggle('on', each === mode));
    history.replaceState(null, '', mode === 'edit' ? `#/song/${this.songId}/edit` : `#/song/${this.songId}`);
    this.revertButton.hidden = !this.chart.edited;
    if (mode !== 'play') return;
    if (!this.highway) {
      this.highway = new Highway(this.highwayHost, this.chart);
      this.highway.flipped = this.settings.lowOnTop;
      this.highwayStale = true;
    }
    if (this.highwayStale) this.highway.setNotes(this.history.current);
    this.highwayStale = false;
  }

  private async loadSpeed(speed: number): Promise<void> {
    this.busy.textContent = speed === 100 ? 'Loading the recording' : `Slowing the recording to ${speed}%`;
    this.busy.hidden = false;
    try {
      await this.engine.load(this.songId, speed, this.chart.duration);
      if (this.closed) return;
      this.engine.setNotes(this.history.current);
      this.speedButtons.forEach((button, each) => button.classList.toggle('on', each === speed));
      this.busy.hidden = true;
    } catch (problem) {
      this.busy.textContent = (problem as Error).message;
    }
  }

  private frame(): void {
    const now = performance.now();
    const seconds = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const time = this.engine.time();
    if (this.mode === 'play') this.highway?.frame(time, seconds);
    else this.timeline.draw(time);
    this.map.draw(time, this.engine.loop);
    this.showSection(time);
    this.timeLabel.textContent = `${clock(time)} / ${clock(this.chart.duration)}`;
    this.frameId = requestAnimationFrame(() => this.frame());
  }

  private toggle(): void {
    this.engine.toggle();
    this.showPlaying();
  }

  private showPlaying(): void {
    this.playButton.textContent = this.engine.playing ? 'Pause' : 'Play';
    this.playButton.classList.toggle('on', this.engine.playing);
  }

  private setLoop(start: number, end: number): void {
    this.engine.setLoop(usableLoop(start, end, this.chart.duration));
    this.pickRange(false);
    this.showLoop();
  }

  private clearLoop(): void {
    this.engine.setLoop(null);
    this.pickRange(false);
    this.showLoop();
  }

  private loopSection(): void {
    const section = this.map.sectionAt(this.engine.time());
    if (section) this.setLoop(section.start, section.end);
  }

  /** Turns on picking: the next drag across the section strip marks the part to repeat. */
  private pickRange(on: boolean): void {
    this.picking = on;
    this.map.pickRange(on);
    this.rangeButton.classList.toggle('on', on);
    this.rangeButton.textContent = on ? 'Drag across the strip above' : 'Drag a range';
  }

  /** Says plainly whether a loop is on, and which part it repeats. */
  private showLoop(): void {
    const { loop } = this.engine;
    this.looping.hidden = !loop;
    if (!loop) return;
    const section = this.chart.sections.find((each) => Math.abs(each.start - loop.start) < 0.01 && Math.abs(each.end - loop.end) < 0.01);
    this.loopText.textContent = `Looping ${section ? `section ${section.label}, ` : ''}${clock(loop.start)} to ${clock(loop.end)}`;
  }

  /** Names the section the song is in on its loop button. */
  private showSection(time: number): void {
    const label = this.map.sectionAt(time)?.label ?? '';
    if (label === this.sectionShown) return;
    this.sectionShown = label;
    this.sectionButton.hidden = !label;
    this.sectionButton.textContent = `Section ${label}`;
  }

  private putLowString(onTop: boolean): void {
    this.settings.lowOnTop = onTop;
    saveSettings(this.settings);
    this.timeline.flipped = onTop;
    if (this.highway) this.highway.flipped = onTop;
    this.rowButtons.forEach((button, each) => button.classList.toggle('on', each === onTop));
  }

  /** Takes a new version of the notes from the editor, then saves it and refreshes everything that shows notes. */
  private change(notes: Note[], selected: Note | null): void {
    this.history.push(notes);
    this.timeline.selected = selected;
    this.afterChange();
  }

  private afterChange(): void {
    this.chart.edited = true;
    this.revertButton.hidden = false;
    this.highwayStale = true;
    this.map.setNotes(this.history.current);
    this.status.textContent = 'Saving';
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.save(), SAVE_DELAY_MS);
    window.clearTimeout(this.toneTimer);
    this.toneTimer = window.setTimeout(() => this.engine.setNotes(this.history.current), TONE_DELAY_MS);
  }

  private async save(): Promise<void> {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    try {
      await api.saveNotes(this.songId, this.history.current);
      this.status.textContent = 'Saved';
    } catch (problem) {
      this.status.textContent = `Not saved: ${(problem as Error).message}`;
    }
  }

  private async revert(): Promise<void> {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    const chart = await api.discardNotes(this.songId);
    this.history.reset(chart.notes);
    this.timeline.selected = null;
    this.chart.edited = false;
    this.revertButton.hidden = true;
    this.highwayStale = true;
    this.map.setNotes(chart.notes);
    this.engine.setNotes(chart.notes);
    this.status.textContent = 'Back to the automatic notes';
  }

  private step(direction: 'undo' | 'redo'): void {
    if (!this.history[direction]()) return;
    this.timeline.selected = null;
    this.afterChange();
  }

  private key(event: KeyboardEvent): void {
    const typing = event.target instanceof HTMLInputElement && event.target.type !== 'range';
    if (typing) return;
    if (this.mode === 'edit' && this.editKey(event)) {
      event.preventDefault();
      return;
    }
    const actions: Record<string, () => void> = {
      Space: () => this.toggle(),
      ArrowLeft: () => this.engine.seek(this.engine.time() - SKIP_SECONDS),
      ArrowRight: () => this.engine.seek(this.engine.time() + SKIP_SECONDS),
      Home: () => this.engine.seek(this.engine.loop?.start ?? 0),
      KeyL: () => this.loopSection(),
      Escape: () => this.clearLoop(),
    };
    const action = !event.metaKey && !event.ctrlKey ? actions[event.code] : undefined;
    if (!action) return;
    event.preventDefault();
    action();
  }

  /** Keys that act on the selected note. Returns false when the key is not an editing key right now. */
  private editKey(event: KeyboardEvent): boolean {
    const command = event.metaKey || event.ctrlKey;
    if (command && event.code === 'KeyZ') {
      this.step(event.shiftKey ? 'redo' : 'undo');
      return true;
    }
    if (command || !this.timeline.selected) return false;
    const nudge = event.shiftKey ? 0.05 : 0.01;
    const actions: Record<string, () => void> = {
      ArrowUp: () => (event.shiftKey ? this.timeline.restring(this.settings.lowOnTop ? -1 : 1) : this.timeline.refret(1)),
      ArrowDown: () => (event.shiftKey ? this.timeline.restring(this.settings.lowOnTop ? 1 : -1) : this.timeline.refret(-1)),
      ArrowLeft: () => this.timeline.nudge(-nudge),
      ArrowRight: () => this.timeline.nudge(nudge),
      KeyS: () => this.timeline.toggleLegato(),
      Delete: () => this.timeline.remove(),
      Backspace: () => this.timeline.remove(),
      Escape: () => (this.timeline.selected = null),
    };
    actions[event.code]?.();
    return event.code in actions;
  }
}
