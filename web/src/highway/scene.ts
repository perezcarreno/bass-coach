import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { INK, STRING_COLORS } from '../theme';
import type { Chart, Note } from '../types';
import { type FretWindow, type Glide, HOME, fretCenter, fretsNeeded, glided, openColumn, steadyWindow, stringRow } from './layout';
import { FLOOR, Neck, STRING_GAP } from './neck';
import { hintTexture, labelTexture, padTexture, sparkTexture } from './textures';

const UNITS_PER_SECOND = 5.2; // how fast notes travel toward the strings
const SECONDS_AHEAD = 4.5; // how far into the song the highway shows
const LOOK_AHEAD = 8; // seconds of coming notes that decide which frets are in view
const VIEW_QUICKNESS = 1.5; // the view takes about three seconds to settle on a new place
const HEAD = { width: 0.84, height: 0.38, depth: 0.36 };
const TAIL_FROM = 0.3; // seconds a note must last before it gets a tail
const HINT_SECONDS = 1.4; // a target outline appears this long before its note lands
const FLASH_SECONDS = 0.32;
const MAX_BEATS = 24;
const BACKGROUND = new THREE.Color(INK);

interface NoteView {
  note: Note;
  head: THREE.Mesh;
  tail: THREE.Mesh | null;
  pad: THREE.Mesh;
}

interface StringLook {
  color: THREE.Color;
  body: THREE.MeshStandardMaterial;
  lit: THREE.MeshStandardMaterial;
  slid: THREE.MeshStandardMaterial;
  tail: THREE.MeshStandardMaterial;
  pad: THREE.MeshBasicMaterial;
  hint: THREE.Sprite;
  lamp: THREE.PointLight;
}

interface Flash {
  sprite: THREE.Sprite;
  age: number;
}

/** The 3D view: notes travel down the neck toward the strings and light them as they land. */
export class Highway {
  flipped = false;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 80);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly sun = new THREE.DirectionalLight('#fff0dc', 1.7);
  private readonly neck: Neck;
  private readonly looks: StringLook[];
  private readonly headShape = new RoundedBoxGeometry(HEAD.width, HEAD.height, HEAD.depth, 4, 0.085);
  private readonly faceShape = new THREE.PlaneGeometry(HEAD.width, HEAD.height);
  private readonly tailShape = new THREE.BoxGeometry(0.24, 0.07, 1).translate(0, 0, -0.5);
  private readonly flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private readonly beats: THREE.Mesh[] = [];
  private readonly flashes: Flash[] = [];
  private readonly faces = new Map<string, THREE.MeshBasicMaterial>();
  private readonly observer: ResizeObserver;
  private readonly glow: number[];
  private views: NoteView[] = [];
  private notes: Note[] = [];
  private aim: FretWindow = HOME;
  private lo: Glide = { value: HOME.lo, speed: 0 };
  private span: Glide = { value: HOME.hi - HOME.lo, speed: 0 };
  private last = -1; // so the first frame counts as a jump and the view starts in place
  private clock = 0;

  constructor(private readonly host: HTMLElement, private readonly chart: Chart) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    host.appendChild(this.renderer.domElement);

    const reach = SECONDS_AHEAD * UNITS_PER_SECOND;
    this.scene.background = BACKGROUND;
    this.scene.fog = new THREE.Fog(BACKGROUND, reach * 0.5, reach + 3);
    this.light();

    const strings = chart.tuning.strings.length;
    this.glow = chart.tuning.strings.map(() => 0);
    this.neck = new Neck(strings, reach + 6);
    this.scene.add(this.neck.group);
    this.looks = chart.tuning.strings.map((_, string) => this.lookFor(string));
    for (let i = 0; i < MAX_BEATS; i++) this.beats.push(this.buildBeat());
    for (let i = 0; i < 10; i++) this.flashes.push(this.buildFlash());

    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.24, 0.5, 0.85);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.setNotes(chart.notes);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
  }

  setNotes(notes: Note[]): void {
    for (const view of this.views) {
      this.scene.remove(view.head, view.pad);
      if (view.tail) this.scene.remove(view.tail);
    }
    this.notes = notes;
    this.views = notes.map((note) => this.viewFor(note));
  }

  /** Draws the highway at a moment of the song. `seconds` is the real time since the last frame. */
  frame(time: number, seconds: number): void {
    const jumped = time < this.last || time - this.last > 0.25;
    this.clock += seconds;
    this.moveView(time, seconds, jumped);
    this.placeCamera();
    this.neck.place({ lo: this.lo.value, hi: this.lo.value + this.span.value }, this.looks.map((_, string) => this.rowHeight(string)));
    this.placeBeats(time);
    this.placeNotes(time, jumped);
    this.neck.ring(this.glow, this.clock);
    this.fadeGlow(seconds);
    this.ageFlashes(seconds);
    this.last = time;
    this.composer.render();
  }

  resize(): void {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    this.bloom.resolution.set(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.observer.disconnect();
    for (const face of this.faces.values()) face.map?.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private rowHeight(string: number): number {
    return stringRow(string, this.chart.tuning.strings.length, this.flipped) * STRING_GAP;
  }

  /** Soft room light from all sides plus one warm lamp from the upper left, so shapes show their sides. */
  private light(): void {
    const room = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.38;
    room.dispose();
    this.scene.add(new THREE.HemisphereLight('#ffe6c8', '#17100b', 0.55), this.sun, this.sun.target);
  }

  private lookFor(string: number): StringLook {
    const color = new THREE.Color(STRING_COLORS[string % STRING_COLORS.length]);
    const solid = (tint: THREE.Color, shine: number) =>
      new THREE.MeshStandardMaterial({ color: tint, emissive: color, emissiveIntensity: shine, roughness: 0.3, metalness: 0.05 });
    const hint = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: hintTexture(), color, transparent: true, opacity: 0, depthTest: false }),
    );
    hint.renderOrder = 5;
    const lamp = new THREE.PointLight(color, 0, 3.2, 1.8);
    this.scene.add(hint, lamp);
    return {
      color,
      body: solid(color.clone().multiplyScalar(0.8), 0.3),
      lit: solid(color, 0.28),
      slid: solid(new THREE.Color('#1b1512'), 0.12),
      tail: new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.45, roughness: 0.4, transparent: true, opacity: 0.6 }),
      pad: new THREE.MeshBasicMaterial({
        map: padTexture(),
        color,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      hint,
      lamp,
    };
  }

  private buildBeat(): THREE.Mesh {
    const material = new THREE.MeshBasicMaterial({ color: '#8a7460', transparent: true, opacity: 0.5, depthWrite: false });
    const beat = new THREE.Mesh(this.flat, material);
    this.scene.add(beat);
    return beat;
  }

  private buildFlash(): Flash {
    const material = new THREE.SpriteMaterial({
      map: sparkTexture(),
      transparent: true,
      opacity: 0,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(material);
    sprite.renderOrder = 6;
    this.scene.add(sprite);
    return { sprite, age: FLASH_SECONDS };
  }

  private viewFor(note: Note): NoteView {
    const look = this.looks[note.string];
    const head = new THREE.Mesh(this.headShape, note.legato ? look.slid : look.body);
    const face = new THREE.Mesh(this.faceShape, this.faceFor(note));
    face.position.z = HEAD.depth / 2 + 0.004;
    head.add(face);
    const tail = note.d >= TAIL_FROM ? new THREE.Mesh(this.tailShape, look.tail) : null;
    const pad = new THREE.Mesh(this.flat, look.pad);
    pad.scale.set(1.5, 1, 1.1);
    this.scene.add(head, pad);
    if (tail) this.scene.add(tail);
    return { note, head, tail, pad };
  }

  /** The print on the front of a note. Notes that look the same share one. */
  private faceFor(note: Note): THREE.MeshBasicMaterial {
    const key = `${note.string}|${note.fret}|${note.name}|${note.legato}`;
    let face = this.faces.get(key);
    if (!face) {
      const map = labelTexture(String(note.fret), note.name, STRING_COLORS[note.string % STRING_COLORS.length], note.legato);
      face = new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false });
      this.faces.set(key, face);
    }
    return face;
  }

  /** Keeps the same frets on screen for as long as the notes allow, and glides slowly when they do not. */
  private moveView(time: number, seconds: number, jumped: boolean): void {
    this.aim = steadyWindow(this.aim, fretsNeeded(this.notes, time - 0.2, time + LOOK_AHEAD));
    const span = this.aim.hi - this.aim.lo;
    if (jumped) {
      this.lo = { value: this.aim.lo, speed: 0 };
      this.span = { value: span, speed: 0 };
      return;
    }
    this.lo = glided(this.lo, this.aim.lo, VIEW_QUICKNESS, seconds);
    this.span = glided(this.span, span, VIEW_QUICKNESS, seconds);
  }

  private placeCamera(): void {
    const width = this.span.value + 1; // the frets in view plus the open-string column
    const center = this.lo.value - 1 + width / 2;
    const back = width * Math.max(1, 1.6 / this.camera.aspect); // step back on a narrow screen
    this.camera.position.set(center, 0.4 + back * 0.42, 0.4 + back * 0.6);
    this.camera.lookAt(center, -back * 0.03, -back * 0.47);
    this.sun.position.set(center - 5, 8, 6);
    this.sun.target.position.set(center, 0, -3);
  }

  private placeBeats(time: number): void {
    const width = this.span.value + 1;
    const center = this.lo.value - 1 + width / 2;
    let used = 0;
    for (const beat of this.chart.beats) {
      if (beat < time) continue;
      if (beat > time + SECONDS_AHEAD || used === MAX_BEATS) break;
      const line = this.beats[used++];
      line.visible = true;
      line.scale.set(width, 1, 0.04);
      line.position.set(center, FLOOR + 0.034, -(beat - time) * UNITS_PER_SECOND);
    }
    for (let spare = used; spare < MAX_BEATS; spare++) this.beats[spare].visible = false;
  }

  private placeNotes(time: number, jumped: boolean): void {
    const next: (NoteView | null)[] = this.looks.map(() => null);
    for (const view of this.views) {
      const { note } = view;
      const until = note.t - time;
      const left = note.t + note.d - time;
      const shown = until < SECONDS_AHEAD && left > 0;
      view.head.visible = view.pad.visible = shown;
      if (view.tail) view.tail.visible = shown;
      if (!shown) continue;
      const active = until <= 0;
      const x = this.columnOf(note);
      const y = this.rowHeight(note.string);
      const z = active ? 0 : -until * UNITS_PER_SECOND;
      const look = this.looks[note.string];
      view.head.position.set(x, y, z);
      view.head.material = active ? look.lit : note.legato ? look.slid : look.body;
      view.pad.position.set(x, FLOOR + 0.036, z);
      if (view.tail) {
        view.tail.position.set(x, y, z);
        view.tail.scale.z = Math.max(0.001, (Math.min(left, SECONDS_AHEAD) - Math.max(until, 0)) * UNITS_PER_SECOND);
      }
      if (active) this.sound(note, x, y);
      else if (!next[note.string]) next[note.string] = view;
      if (!jumped && note.t > this.last && note.t <= time) this.flash(x, y, note);
    }
    this.placeHints(next, time);
  }

  /** Sideways place of a note. Open strings have no fret, so they get their own column left of the frets in view. */
  private columnOf(note: Note): number {
    return note.fret === 0 ? openColumn(this.lo.value) : fretCenter(note.fret);
  }

  /** A sounding note lights its string and throws its color on what is near it. */
  private sound(note: Note, x: number, y: number): void {
    this.glow[note.string] = 1;
    this.looks[note.string].lamp.position.set(x, y + 0.15, 1.1); // in front of the note, so its print stays readable
  }

  private placeHints(next: (NoteView | null)[], time: number): void {
    this.looks.forEach((look, string) => {
      const view = next[string];
      const until = view ? view.note.t - time : Infinity;
      const material = look.hint.material;
      if (!view || until > HINT_SECONDS) {
        material.opacity = 0;
        return;
      }
      const closeness = 1 - until / HINT_SECONDS;
      const grow = 1.35 - 0.35 * closeness;
      look.hint.position.set(this.columnOf(view.note), this.rowHeight(string), 0.02);
      look.hint.scale.set((HEAD.width + 0.14) * grow, (HEAD.height + 0.14) * grow, 1);
      material.opacity = 0.15 + 0.75 * closeness;
    });
  }

  private fadeGlow(seconds: number): void {
    this.looks.forEach((look, string) => {
      look.lamp.intensity = 0.9 * this.glow[string];
      this.glow[string] *= Math.exp(-seconds * 7);
    });
  }

  private flash(x: number, y: number, note: Note): void {
    const flash = this.flashes.reduce((oldest, each) => (each.age > oldest.age ? each : oldest));
    flash.age = 0;
    flash.sprite.position.set(x, y, HEAD.depth / 2 + 0.05);
    flash.sprite.material.color.copy(this.looks[note.string].color);
    flash.sprite.userData.size = note.legato ? 0.9 : 1.5;
  }

  private ageFlashes(seconds: number): void {
    for (const flash of this.flashes) {
      flash.age = Math.min(FLASH_SECONDS, flash.age + seconds);
      const life = flash.age / FLASH_SECONDS;
      const size = (flash.sprite.userData.size ?? 1.5) * (0.7 + 1.1 * life);
      flash.sprite.scale.set(size, size, 1);
      flash.sprite.material.opacity = 0.55 * (1 - life) ** 2;
    }
  }
}
