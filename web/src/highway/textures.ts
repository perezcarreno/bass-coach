import * as THREE from 'three';
import { INK } from '../theme';

const NUMBER_FONT = '"DM Mono", ui-monospace, monospace';
const NAME_FONT = '"Instrument Sans Variable", system-ui, sans-serif';

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return [element, element.getContext('2d')!];
}

function textured(element: HTMLCanvasElement): THREE.Texture {
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** The print on the front of a note: its fret number, large, and its note name beside it. */
export function labelTexture(fret: string, name: string, color: string, legato: boolean): THREE.Texture {
  const [element, pen] = canvas(256, 128);
  if (legato) {
    // a slid or hammered note is a dark plate with a dashed edge, so it reads as "no new pluck"
    pen.beginPath();
    pen.roundRect(7, 7, 242, 114, 24);
    pen.fillStyle = INK;
    pen.fill();
    pen.setLineDash([16, 10]);
    pen.lineWidth = 7;
    pen.strokeStyle = color;
    pen.stroke();
  }
  pen.fillStyle = legato ? color : INK;
  pen.textBaseline = 'middle';
  pen.textAlign = 'right';
  pen.font = `500 92px ${NUMBER_FONT}`;
  pen.fillText(fret, 136, 70);
  pen.textAlign = 'left';
  pen.font = `600 46px ${NAME_FONT}`;
  pen.fillText(name, 150, 80);
  return textured(element);
}

/** A fret number for the front of the neck. Drawn white so its material can tint it. */
export function numberTexture(fret: number): THREE.Texture {
  const [element, pen] = canvas(96, 96);
  pen.fillStyle = '#ffffff';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.font = `500 58px ${NUMBER_FONT}`;
  pen.fillText(String(fret), 48, 52);
  return textured(element);
}

let hint: THREE.Texture | null = null;

/** A rounded outline that marks where the next note on a string will land. */
export function hintTexture(): THREE.Texture {
  if (hint) return hint;
  const [element, pen] = canvas(256, 128);
  pen.beginPath();
  pen.roundRect(10, 10, 236, 108, 30);
  pen.lineWidth = 9;
  pen.strokeStyle = '#ffffff';
  pen.stroke();
  return (hint = textured(element));
}

let spark: THREE.Texture | null = null;

/** A soft round glow for the moment a note lands. */
export function sparkTexture(): THREE.Texture {
  if (spark) return spark;
  const [element, pen] = canvas(128, 128);
  const glow = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, 'rgba(255,255,255,0.95)');
  glow.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  pen.fillStyle = glow;
  pen.fillRect(0, 0, 128, 128);
  return (spark = textured(element));
}

let pad: THREE.Texture | null = null;

/** The soft patch of light a note throws on the floor under it. */
export function padTexture(): THREE.Texture {
  if (pad) return pad;
  const [element, pen] = canvas(128, 128);
  const glow = pen.createRadialGradient(64, 64, 6, 64, 64, 62);
  glow.addColorStop(0, 'rgba(255,255,255,0.9)');
  glow.addColorStop(0.45, 'rgba(255,255,255,0.32)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  pen.fillStyle = glow;
  pen.fillRect(0, 0, 128, 128);
  return (pad = textured(element));
}

/** A small repeatable pseudo-random number, so the wood looks the same on every visit. */
function scatter(seed: number): number {
  const wave = Math.sin(seed * 127.1) * 43758.5453;
  return wave - Math.floor(wave);
}

/** A dark violet board with grain running down the highway. */
export function woodTexture(): THREE.Texture {
  const [element, pen] = canvas(256, 1024);
  pen.fillStyle = '#0d0b1e';
  pen.fillRect(0, 0, 256, 1024);
  for (let streak = 0; streak < 420; streak++) {
    const x = scatter(streak) * 256;
    const light = scatter(streak + 0.5) > 0.6;
    pen.strokeStyle = light ? `rgba(110,96,255,${0.03 + scatter(streak + 0.2) * 0.07})` : `rgba(3,2,10,${0.1 + scatter(streak + 0.3) * 0.25})`;
    pen.lineWidth = 0.6 + scatter(streak + 0.7) * 2.4;
    pen.beginPath();
    pen.moveTo(x, 0);
    pen.bezierCurveTo(x + scatter(streak + 0.1) * 10 - 5, 340, x + scatter(streak + 0.9) * 10 - 5, 680, x, 1024);
    pen.stroke();
  }
  const texture = textured(element);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** The ridges of a wound bass string, used as a bump pattern along its length. */
export function windingTexture(turns: number): THREE.Texture {
  const [element, pen] = canvas(4, 16);
  const ridge = pen.createLinearGradient(0, 0, 0, 16);
  ridge.addColorStop(0, '#303030');
  ridge.addColorStop(0.5, '#ffffff');
  ridge.addColorStop(1, '#303030');
  pen.fillStyle = ridge;
  pen.fillRect(0, 0, 4, 16);
  const texture = new THREE.CanvasTexture(element);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, turns);
  return texture;
}
