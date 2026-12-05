/**
 * Everything here is drawn in code on canvases: no image assets.
 */
import * as THREE from 'three';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, g: c.getContext('2d')! };
}

function tex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** cheap value noise, for pebble grain and grime */
function rnd(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/**
 * Basketball: an equirectangular map. Pebbled orange leather, the equator and
 * one meridian as straight seams, and the two curved seams as offset sines —
 * which is what a real ball's seams unwrap to.
 */
export function ballMaps() {
  const W = 1024, H = 512;
  const { c, g } = canvas(W, H);
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#d9692a'); grad.addColorStop(0.5, '#e8762f'); grad.addColorStop(1, '#c95e24');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  const r = rnd(7);
  for (let i = 0; i < 26000; i++) {
    const x = r() * W, y = r() * H;
    g.fillStyle = r() < 0.5 ? 'rgba(120,40,10,0.16)' : 'rgba(255,190,140,0.10)';
    g.fillRect(x, y, 2, 2);
  }
  // bump map shares the pebbles: light dots on grey
  const b = canvas(W, H);
  b.g.fillStyle = '#808080'; b.g.fillRect(0, 0, W, H);
  const r2 = rnd(7);
  for (let i = 0; i < 26000; i++) {
    const x = r2() * W, y = r2() * H;
    b.g.fillStyle = r2() < 0.5 ? '#5a5a5a' : '#a8a8a8';
    b.g.fillRect(x, y, 2, 2);
  }
  const seam = (gg: CanvasRenderingContext2D, col: string, w: number) => {
    gg.strokeStyle = col; gg.lineWidth = w; gg.lineCap = 'round';
    gg.beginPath(); gg.moveTo(0, H / 2); gg.lineTo(W, H / 2); gg.stroke();
    for (const x of [W * 0.25, W * 0.75]) { gg.beginPath(); gg.moveTo(x, 0); gg.lineTo(x, H); gg.stroke(); }
    for (const off of [0, W / 2]) {
      gg.beginPath();
      for (let x = 0; x <= W / 2; x += 4) {
        const y = H / 2 + Math.sin((x / (W / 2)) * Math.PI) * H * 0.36;
        if (x === 0) gg.moveTo(off + x, y); else gg.lineTo(off + x, y);
      }
      gg.stroke();
    }
  };
  seam(g, '#1b0e08', 7);
  seam(b.g, '#202020', 9);
  return { map: tex(c), bump: tex(b.c, false) };
}

/** Diamond mesh netting, white cord on transparent. Tiled across the cage. */
export function netTexture() {
  const S = 256;
  const { c, g } = canvas(S, S);
  g.clearRect(0, 0, S, S);
  g.strokeStyle = 'rgba(235,242,255,0.95)';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(0, 0); g.lineTo(S, S);
  g.moveTo(S, 0); g.lineTo(0, S);
  g.stroke();
  // knots
  g.fillStyle = 'rgba(245,248,255,1)';
  for (const [x, y] of [[0, 0], [S, 0], [0, S], [S, S], [S / 2, S / 2]]) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Backboard face: white acrylic, blue border and shooter's square. */
export function boardTexture() {
  const W = 512, H = 340;
  const { c, g } = canvas(W, H);
  g.fillStyle = '#d9dfea'; g.fillRect(0, 0, W, H);
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(180,195,220,0.35)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#1f5fd6'; g.lineWidth = 14; g.strokeRect(10, 10, W - 20, H - 20);
  // shooter's square, sitting on the rim line
  g.lineWidth = 10;
  g.strokeRect(W / 2 - 92, H - 196, 184, 132);
  return tex(c);
}

/** Dark floor with a faint blue tile grid. */
export function floorTexture() {
  const S = 512;
  const { c, g } = canvas(S, S);
  g.fillStyle = '#0b1020'; g.fillRect(0, 0, S, S);
  const r = rnd(3);
  for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(120,150,220,${r() * 0.05})`; g.fillRect(r() * S, r() * S, 2, 2); }
  g.strokeStyle = 'rgba(70,120,255,0.22)'; g.lineWidth = 3;
  g.strokeRect(0, 0, S, S);
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** The counter's front panel: the instruction, in the cabinet's own lettering. */
export function consoleTexture(accent: string) {
  const W = 1024, H = 128;
  const { c, g } = canvas(W, H);
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#16213d'); gr.addColorStop(1, '#0c1326');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.fillStyle = accent; g.fillRect(0, 0, W, 6);
  g.font = 'italic 900 46px system-ui, -apple-system, Segoe UI, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#eaf2ff';
  g.fillText('DRAG UP & RELEASE TO SHOOT', W / 2, H / 2 + 6);
  return tex(c);
}

export interface BoardState {
  score: number;
  time: number;
  best: number;
  /** a short flashing line: ON FIRE, 3 POINTS, GAME OVER... */
  banner: string;
  accent: string;
  name: string;
}

/** the logo for the scoreboards; boards redraw once it's in (Cage.drawBoard keys on it) */
export const logo = { img: new Image(), ready: false };
logo.img.onload = () => { logo.ready = true; };
logo.img.src = `${import.meta.env.BASE_URL}logo.svg`;

/**
 * Felt: the cabinet's carpeted back panel and ramp. Fine fibre speckle and a
 * soft nap at mid-scale over a flat colour (the material's colour tints it),
 * plus a matching bump map so light catches the pile.
 */
export function feltMaps() {
  const S = 512;
  const r = rnd(11);
  const { c, g } = canvas(S, S);
  // near-white, so the material's colour comes through as it was
  g.fillStyle = '#ececec'; g.fillRect(0, 0, S, S);
  // nap: big soft blotches
  for (let i = 0; i < 260; i++) {
    const x = r() * S, y = r() * S, rad = 10 + r() * 34, v = r() < 0.5 ? 165 : 255;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, `rgba(${v},${v},${v},0.32)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = gr;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { g.save(); g.translate(ox, oy); g.fillRect(x - rad, y - rad, rad * 2, rad * 2); g.restore(); }
  }
  // fibres: thousands of short random strokes
  g.lineWidth = 1;
  for (let i = 0; i < 40000; i++) {
    const x = r() * S, y = r() * S, a = r() * Math.PI * 2, l = 1.5 + r() * 3.5, v = 115 + r() * 140;
    g.strokeStyle = `rgba(${v},${v},${v},${0.3 + r() * 0.4})`;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  const map = tex(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const bump = tex(c, false);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  return { map, bump };
}

/**
 * The LED scoreboard over the backboard. Redrawn only when what it shows
 * changes (see Cage.drawBoard).
 */
export class Scoreboard {
  readonly c: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
  constructor() {
    const { c, g } = canvas(640, 260);
    this.c = c; this.g = g;
    this.texture = tex(c);
  }

  draw(s: BoardState) {
    const g = this.g, W = this.c.width, H = this.c.height;
    g.fillStyle = '#060a16'; g.fillRect(0, 0, W, H);
    // LED dot texture
    g.fillStyle = 'rgba(40,60,110,0.25)';
    for (let y = 4; y < H; y += 8) for (let x = 4; x < W; x += 8) g.fillRect(x, y, 2, 2);
    g.strokeStyle = s.accent; g.lineWidth = 6; g.strokeRect(6, 6, W - 12, H - 12);
    const glow = (col: string, blur: number) => { g.shadowColor = col; g.shadowBlur = blur; };
    g.textBaseline = 'alphabetic';
    // header: the logo (public/logo.svg) and the player's best
    if (logo.ready) {
      const lh = 40, lw = lh * (logo.img.naturalWidth / logo.img.naturalHeight || 3.94);
      g.drawImage(logo.img, 24, 18, lw, lh);
    }
    g.textAlign = 'right';
    g.font = '800 22px system-ui, sans-serif';
    glow('transparent', 0); g.fillStyle = '#9fb1d6';
    g.fillText(`BEST ${s.best}`, W - 28, 48);
    // labels
    g.font = '800 20px system-ui, sans-serif';
    g.textAlign = 'left'; g.fillStyle = '#9fb1d6'; g.fillText('SCORE', 28, 92);
    g.textAlign = 'right'; g.fillText('TIME', W - 28, 92);
    // numbers
    g.font = '900 112px ui-monospace, SFMono-Regular, Menlo, monospace';
    g.textAlign = 'left'; glow('#ffb347', 22); g.fillStyle = '#ffcf5a';
    g.fillText(String(s.score), 24, 200);
    g.textAlign = 'right';
    const low = s.time <= 10;
    glow(low ? '#ff4d5e' : '#4dd2ff', 22); g.fillStyle = low ? '#ff7a85' : '#7fe3ff';
    g.fillText(String(Math.max(0, Math.ceil(s.time))), W - 24, 200);
    glow('transparent', 0);
    // footer: name / banner
    g.font = '800 22px system-ui, sans-serif';
    g.textAlign = 'center';
    if (s.banner) { glow('#ff9a3d', 12); g.fillStyle = '#ffd08a'; g.fillText(s.banner, W / 2, H - 22); }
    else { g.fillStyle = '#c9d6f2'; g.fillText(s.name.toUpperCase(), W / 2, H - 22); }
    glow('transparent', 0);
    this.texture.needsUpdate = true;
  }
}

/** Name plate over a cage: avatar circle and name. */
export function nameTag(name: string, accent: string, avatar?: HTMLImageElement) {
  const { c, g } = canvas(512, 112);
  const draw = () => {
    g.clearRect(0, 0, 512, 112);
    g.fillStyle = 'rgba(8,14,30,0.82)';
    g.beginPath(); g.roundRect(4, 8, 504, 96, 48); g.fill();
    g.strokeStyle = accent; g.lineWidth = 5; g.stroke();
    g.save(); g.beginPath(); g.arc(56, 56, 38, 0, 7); g.clip();
    g.fillStyle = accent; g.fillRect(18, 18, 76, 76);
    if (avatar && avatar.complete && avatar.naturalWidth) g.drawImage(avatar, 18, 18, 76, 76);
    g.restore();
    g.fillStyle = '#eef4ff';
    g.font = '800 44px system-ui, -apple-system, Segoe UI, sans-serif';
    g.textBaseline = 'middle';
    g.fillText(name, 112, 58, 380);
    t.needsUpdate = true;
  };
  const t = tex(c);
  draw();
  if (avatar && !avatar.complete) avatar.addEventListener('load', draw, { once: true });
  return t;
}
