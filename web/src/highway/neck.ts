import * as THREE from 'three';
import { BRASS, PAPER, STRING_COLORS } from '../theme';
import { LAST_FRET, type FretWindow, fretCenter, openColumn } from './layout';
import { numberTexture, windingTexture, woodTexture } from './textures';

export const STRING_GAP = 0.5;
export const FLOOR = -0.6;

const NEAR = 9; // how far the floor reaches past the strings, toward the player
const SIDE = 10; // floor beyond the first and last fret
const INLAYS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24]);
const DOUBLE_INLAYS = new Set([12, 24]);
const GAUGES = [0.036, 0.03, 0.024, 0.018, 0.015, 0.013]; // string thickness, lowest string first
const STEEL = new THREE.Color('#b3a591');
const NUMBER_ROW = { height: FLOOR + 0.24, forward: 0.8, lean: -0.75 };

interface StringView {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  rest: number;
}

/** The part of the scene that stays in place: the wood floor, fret wires, strings and fret numbers. */
export class Neck {
  readonly group = new THREE.Group();

  private readonly strings: StringView[];
  private readonly numbers: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly openNumber: THREE.Mesh;
  private readonly openBar: THREE.Mesh;
  private readonly openLane: THREE.Mesh;
  private readonly shades: THREE.Mesh[];
  private readonly flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private readonly top: number;

  constructor(stringCount: number, private readonly length: number) {
    this.top = (stringCount - 1) * STRING_GAP + 0.3;
    this.group.add(this.buildFloor(), this.buildWires(), this.buildBars(), ...this.buildInlays());
    this.shades = [this.buildShade(), this.buildShade()];
    this.openLane = new THREE.Mesh(this.flat, new THREE.MeshBasicMaterial({ color: BRASS, transparent: true, opacity: 0.05, depthWrite: false }));
    this.openBar = this.buildOpenBar();
    this.strings = Array.from({ length: stringCount }, (_, string) => this.buildString(string));
    for (let fret = 1; fret <= LAST_FRET; fret++) this.numbers.push(this.buildNumber(fret, INLAYS.has(fret) ? BRASS : PAPER));
    this.openNumber = this.buildNumber(0, PAPER);
    this.group.add(...this.shades, this.openLane, this.openBar, ...this.strings.map((each) => each.mesh), ...this.numbers, this.openNumber);
  }

  /** Fits the neck to the frets in view and to the order of the strings. */
  place(view: FretWindow, rows: number[]): void {
    const depth = this.length + NEAR;
    const middle = NEAR - depth / 2;
    const open = view.lo - 1; // left edge of the open-string column
    this.shades[0].scale.set(open + SIDE, 1, depth);
    this.shades[0].position.set((open - SIDE) / 2, FLOOR + 0.03, middle);
    this.shades[1].scale.set(LAST_FRET + SIDE - view.hi, 1, depth);
    this.shades[1].position.set((LAST_FRET + SIDE + view.hi) / 2, FLOOR + 0.03, middle);
    this.openLane.scale.set(1, 1, depth);
    this.openLane.position.set(openColumn(view.lo), FLOOR + 0.004, middle);
    this.openBar.position.x = view.lo;
    this.openNumber.position.x = openColumn(view.lo);
    this.strings.forEach((string, index) => (string.rest = rows[index]));
    this.numbers.forEach((number, index) => {
      const center = fretCenter(index + 1);
      const inside = Math.min((center - view.lo) * 2, view.hi - center + 0.5); // the fret under the open column fades out
      const faint = center > view.hi ? 0.16 : 0;
      number.material.opacity = Math.max(faint, Math.min(1, inside)) * (INLAYS.has(index + 1) ? 1 : 0.8);
    });
  }

  /** Lights and shakes each string by how hard it is ringing, from 0 to 1. */
  ring(levels: number[], now: number): void {
    this.strings.forEach((string, index) => {
      const level = levels[index];
      string.material.emissiveIntensity = 0.05 + 0.7 * level;
      string.mesh.scale.set(1, 1 + 0.4 * level, 1 + 0.4 * level);
      string.mesh.position.y = string.rest + Math.sin(now * 95 + index * 2) * 0.014 * level;
    });
  }

  private buildFloor(): THREE.Mesh {
    const wood = woodTexture();
    const width = LAST_FRET + SIDE * 2;
    const depth = this.length + NEAR;
    wood.repeat.set(width / 3.2, depth / 9);
    const floor = new THREE.Mesh(this.flat, new THREE.MeshStandardMaterial({ map: wood, roughness: 0.5, metalness: 0.05 }));
    floor.scale.set(width, 1, depth);
    floor.position.set(LAST_FRET / 2, FLOOR, NEAR - depth / 2);
    return floor;
  }

  /** The fret wires, lying along the floor so each fret has its own lane. */
  private buildWires(): THREE.InstancedMesh {
    const depth = this.length + NEAR;
    const shape = new THREE.BoxGeometry(0.03, 0.03, depth);
    const wires = new THREE.InstancedMesh(shape, metal('#6f6252', 0.45), LAST_FRET + 1);
    const spot = new THREE.Matrix4();
    for (let fret = 0; fret <= LAST_FRET; fret++) wires.setMatrixAt(fret, spot.makeTranslation(fret, FLOOR + 0.015, NEAR - depth / 2));
    return wires;
  }

  /** The same wires standing upright where the notes land, so a note arrives in a box made by its string and its fret. */
  private buildBars(): THREE.InstancedMesh {
    const height = this.top - FLOOR;
    const bars = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.022, height, 12), metal('#b9a58a', 0.28), LAST_FRET + 1);
    const spot = new THREE.Matrix4();
    for (let fret = 0; fret <= LAST_FRET; fret++) bars.setMatrixAt(fret, spot.makeTranslation(fret, FLOOR + height / 2, 0));
    return bars;
  }

  private buildOpenBar(): THREE.Mesh {
    const height = this.top - FLOOR;
    const material = new THREE.MeshStandardMaterial({ color: '#b8ab95', roughness: 0.6, metalness: 0 });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.07, height, 0.1), material);
    bar.position.set(0, FLOOR + height / 2, 0);
    return bar;
  }

  private buildInlays(): THREE.Mesh[] {
    const dot = new THREE.CircleGeometry(0.12, 28).rotateX(-Math.PI / 2);
    const pearl = new THREE.MeshStandardMaterial({ color: '#a89c88', roughness: 0.35, metalness: 0.1, emissive: '#d9ccb4', emissiveIntensity: 0.04 });
    const dots: THREE.Mesh[] = [];
    for (const fret of INLAYS) {
      for (const z of DOUBLE_INLAYS.has(fret) ? [-0.55, -1.15] : [-0.85]) {
        const inlay = new THREE.Mesh(dot, pearl);
        inlay.position.set(fretCenter(fret), FLOOR + 0.004, z);
        dots.push(inlay);
      }
    }
    return dots;
  }

  /** Darkens the floor outside the frets in view. */
  private buildShade(): THREE.Mesh {
    return new THREE.Mesh(this.flat, new THREE.MeshBasicMaterial({ color: '#070504', transparent: true, opacity: 0.78, depthWrite: false }));
  }

  private buildString(string: number): StringView {
    const color = new THREE.Color(STRING_COLORS[string % STRING_COLORS.length]);
    const reach = LAST_FRET + SIDE * 2;
    const gauge = GAUGES[Math.min(string, GAUGES.length - 1)];
    const material = new THREE.MeshStandardMaterial({
      color: STEEL.clone().lerp(color, 0.5),
      metalness: 0.9,
      roughness: 0.34,
      emissive: color,
      emissiveIntensity: 0.1,
      bumpMap: windingTexture(reach * 7),
      bumpScale: 0.8,
    });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(gauge, gauge, reach, 14, 1, true).rotateZ(Math.PI / 2), material);
    mesh.position.set(LAST_FRET / 2, 0, 0);
    return { mesh, material, rest: 0 };
  }

  private buildNumber(fret: number, tint: string): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
    const material = new THREE.MeshBasicMaterial({ map: numberTexture(fret), color: tint, transparent: true, depthWrite: false, fog: false });
    const number = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), material);
    number.position.set(fretCenter(fret), NUMBER_ROW.height, NUMBER_ROW.forward);
    number.rotation.x = NUMBER_ROW.lean;
    return number;
  }
}

function metal(color: string, roughness: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, metalness: 1, roughness });
}
