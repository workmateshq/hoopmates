/**
 * One arcade cage: counter and ball trough, the ramp, the backboard, rim and
 * net, the LED scoreboard, the side and top netting, neon trim, and a
 * spotlight. Built once per slot; every player's cage is the same model.
 */
import * as THREE from 'three';
import {
  BALL_R, BOARD_W, BOARD_Y0, BOARD_Y1, BOARD_Z, CAGE_BACK, CAGE_HALF, CAGE_TOP, COUNTER_BACK, COUNTER_FRONT,
  COUNTER_Y, RACK_SLOTS, RACK_Z, RAMP_FRONT, RAMP_RISE, RIM_R, RIM_TUBE, RIM_Y, RIM_Z, rampY,
} from './consts';
import { Scoreboard, boardTexture, consoleTexture, logo, nameTag, type BoardState } from './textures';

/** cage spotlight. Was 34: on a real GPU the white backboard blew out into a bloom haze */
const SPOT_ON = 9;
const SPOT_OFF = 3;

export type BallState = 'rack' | 'held' | 'flying' | 'return';

export interface Ball {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  state: BallState;
  slot: number;
  scored: boolean;
  /** seconds since it left the hand */
  age: number;
  spinAxis: THREE.Vector3;
  spin: number;
  retFrom: THREE.Vector3;
  retT: number;
  /** last y, for the down-through-the-rim test */
  lastY: number;
  touchedRim: boolean;
  touchedBoard: boolean;
  /** cooldown so one contact makes one sound */
  sfxT: number;
}

/** where a ball rests in trough slot i */
export function slotPos(i: number, out = new THREE.Vector3()) {
  return out.set(RACK_SLOTS[i], COUNTER_Y - 0.035 + BALL_R, RACK_Z);
}

const NET_STRANDS = 14;
const NET_ROWS = 5;
const NET_DEPTH = 0.36;
const NET_BOTTOM_R = 0.13;

export interface Shared {
  ballGeo: THREE.SphereGeometry;
  ballMat: THREE.MeshStandardMaterial;
  netTex: THREE.Texture;
  boardTex: THREE.Texture;
  metal: THREE.MeshStandardMaterial;
  darkMetal: THREE.MeshStandardMaterial;
  rimMat: THREE.MeshStandardMaterial;
  ramp: THREE.MeshStandardMaterial;
  counter: THREE.MeshStandardMaterial;
  trough: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
}

export class Cage {
  readonly group = new THREE.Group();
  /** backboard + rim + net: slides in the bonus stretch */
  readonly hoop = new THREE.Group();
  readonly balls: Ball[] = [];
  readonly spot: THREE.SpotLight;
  hoopX = 0;
  private board = new Scoreboard();
  private boardKey = '';
  private net: THREE.LineSegments;
  private netBase: Float32Array;
  private swish = 0;
  private wobble = 0;
  private neonMats: THREE.MeshStandardMaterial[] = [];
  private tag: THREE.Sprite | null = null;
  private rimMesh: THREE.Mesh;
  private fire = 0;
  accent: number;

  constructor(readonly index: number, accent: number, private sh: Shared) {
    this.accent = accent;
    const g = this.group;
    const accentCss = '#' + accent.toString(16).padStart(6, '0');

    // --- counter, with the trough the balls come back to -------------------
    const W = CAGE_HALF * 2 + 0.12;
    const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, cast = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = cast; m.receiveShadow = true;
      g.add(m);
      return m;
    };
    const tz0 = RACK_Z - 0.14, tz1 = RACK_Z + 0.135;
    box(W, COUNTER_Y - 0.035, tz1 - tz0, sh.trough, 0, (COUNTER_Y - 0.035) / 2, (tz0 + tz1) / 2, false);
    box(W, COUNTER_Y + 0.05, COUNTER_FRONT - tz1, sh.counter, 0, (COUNTER_Y + 0.05) / 2, (tz1 + COUNTER_FRONT) / 2);
    box(W, COUNTER_Y, tz0 - COUNTER_BACK, sh.counter, 0, COUNTER_Y / 2, (COUNTER_BACK + tz0) / 2);
    // trough ends
    for (const s of [-1, 1]) box(0.06, 0.1, tz1 - tz0, sh.counter, s * 0.6, COUNTER_Y + 0.0, (tz0 + tz1) / 2);
    // the slanted instruction plaque, just in front of the balls where you look
    // (it was on the counter's front edge, below the bottom of the screen)
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(W * 0.62, 0.062),
      new THREE.MeshStandardMaterial({ map: consoleTexture(accentCss), roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0.18, emissiveMap: null }),
    );
    (strip.material as THREE.MeshStandardMaterial).emissiveMap = (strip.material as THREE.MeshStandardMaterial).map;
    strip.position.set(0, COUNTER_Y + 0.05 + 0.012, tz1 + 0.2);
    strip.rotation.x = -1.05;
    strip.receiveShadow = true;
    strip.visible = false;   // the how-to line is on screen now (UI .hm-tip)
    g.add(strip);

    // --- ramp ----------------------------------------------------------------
    const rampLen = (RAMP_FRONT - CAGE_BACK) * Math.hypot(1, RAMP_RISE);
    const ramp = new THREE.Mesh(new THREE.PlaneGeometry(CAGE_HALF * 2, rampLen), sh.ramp);
    ramp.rotation.x = -Math.PI / 2 + Math.atan(RAMP_RISE);
    ramp.position.set(0, (rampY(RAMP_FRONT) + rampY(CAGE_BACK)) / 2, (RAMP_FRONT + CAGE_BACK) / 2);
    ramp.receiveShadow = true;
    g.add(ramp);
    // the box under the ramp, so the cabinet reads as solid from the side
    const under = new THREE.Mesh(new THREE.BoxGeometry(W, 1, RAMP_FRONT - CAGE_BACK), sh.counter);
    under.scale.y = COUNTER_Y;
    under.position.set(0, COUNTER_Y / 2, (RAMP_FRONT + CAGE_BACK) / 2);
    under.receiveShadow = true;
    g.add(under);
    // ramp side rails
    for (const s of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, rampLen), sh.metal);
      rail.rotation.x = Math.atan(RAMP_RISE);
      rail.position.set(s * (CAGE_HALF - 0.02), ramp.position.y + 0.04, ramp.position.z);
      rail.castShadow = true; rail.receiveShadow = true;
      g.add(rail);
    }

    // --- back wall ---------------------------------------------------------
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(CAGE_HALF * 2 + 0.2, CAGE_TOP), sh.wall);
    wall.position.set(0, CAGE_TOP / 2, CAGE_BACK - 0.005);
    wall.receiveShadow = true;
    g.add(wall);

    // --- hoop: backboard, rim, net -----------------------------------------
    const bh = BOARD_Y1 - BOARD_Y0;
    const boardMats = [sh.darkMetal, sh.darkMetal, sh.darkMetal, sh.darkMetal,
      // satin, not gloss: a glossy board mirrored the spot straight down the shooter's eyeline
      new THREE.MeshPhysicalMaterial({ map: sh.boardTex, roughness: 0.62, clearcoat: 0.2, clearcoatRoughness: 0.55 }), sh.darkMetal];
    const board = new THREE.Mesh(new THREE.BoxGeometry(BOARD_W, bh, 0.03), boardMats);
    board.position.set(0, BOARD_Y0 + bh / 2, BOARD_Z - 0.015);
    board.castShadow = true; board.receiveShadow = true;
    this.hoop.add(board);
    // frame around the board
    for (const [w, h, x, y] of [[BOARD_W + 0.04, 0.03, 0, BOARD_Y1 + 0.005], [BOARD_W + 0.04, 0.03, 0, BOARD_Y0 - 0.005],
      [0.03, bh, -BOARD_W / 2 - 0.005, BOARD_Y0 + bh / 2], [0.03, bh, BOARD_W / 2 + 0.005, BOARD_Y0 + bh / 2]] as const) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.045), sh.darkMetal);
      f.position.set(x, y, BOARD_Z - 0.015);
      f.castShadow = true;
      this.hoop.add(f);
    }
    // rim + bracket
    const rim = new THREE.Mesh(new THREE.TorusGeometry(RIM_R, RIM_TUBE, 14, 56), sh.rimMat.clone());
    rim.rotation.x = Math.PI / 2;
    rim.position.set(0, RIM_Y, RIM_Z);
    rim.castShadow = true;
    this.rimMesh = rim;
    this.hoop.add(rim);
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.025, RIM_Z - RIM_R - BOARD_Z + 0.01), sh.rimMat);
    bracket.position.set(0, RIM_Y - 0.005, (BOARD_Z + RIM_Z - RIM_R) / 2);
    bracket.castShadow = true;
    this.hoop.add(bracket);
    // net: strands from the rim down to a narrower ring, crossed diagonally
    const segs: number[] = [];
    const pt = (strand: number, row: number) => {
      const f = row / NET_ROWS;
      const a = ((strand + (row % 2) * 0.5) / NET_STRANDS) * Math.PI * 2;
      const r = RIM_R + (NET_BOTTOM_R - RIM_R) * f;
      return [Math.cos(a) * r, -NET_DEPTH * f, Math.sin(a) * r];
    };
    for (let row = 0; row < NET_ROWS; row++) {
      for (let s = 0; s < NET_STRANDS; s++) {
        const a = pt(s, row);
        const b = pt(s, row + 1);
        const c = pt(s - (row % 2 ? 0 : 1) + (row % 2 ? 1 : 0), row + 1);
        segs.push(...a, ...b, ...a, ...c);
      }
    }
    const ng = new THREE.BufferGeometry();
    this.netBase = new Float32Array(segs);
    ng.setAttribute('position', new THREE.BufferAttribute(new Float32Array(segs), 3));
    this.net = new THREE.LineSegments(ng, new THREE.LineBasicMaterial({ color: 0xf2f5ff, transparent: true, opacity: 0.92 }));
    this.net.position.set(0, RIM_Y - RIM_TUBE, RIM_Z);
    this.hoop.add(this.net);
    g.add(this.hoop);

    // --- scoreboard, over the board ------------------------------------------
    const housing = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.6, 0.12), sh.darkMetal);
    housing.position.set(0, 3.13, BOARD_Z - 0.08);
    housing.castShadow = true;
    g.add(housing);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(1.24, 0.504),
      // unlit: a lit screen caught the cage spotlight as a grey haze over the digits
      new THREE.MeshBasicMaterial({ map: this.board.texture, color: 0xcfcfcf }),
    );
    screen.position.set(0, 3.13, BOARD_Z - 0.019);
    g.add(screen);
    // its neon edge
    const edge = this.neon(1.34, 0.025, 0.03);
    edge.position.set(0, 2.82, BOARD_Z - 0.03);
    g.add(edge);

    // --- frame, nets and neon ----------------------------------------------
    const postZ = [COUNTER_FRONT - 0.04, CAGE_BACK + 0.02];
    for (const s of [-1, 1]) {
      for (const z of postZ) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.07, CAGE_TOP, 0.07), sh.darkMetal);
        p.position.set(s * (CAGE_HALF + 0.035), CAGE_TOP / 2, z);
        p.castShadow = true; p.receiveShadow = true;
        g.add(p);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, postZ[0] - postZ[1]), sh.darkMetal);
      beam.position.set(s * (CAGE_HALF + 0.035), CAGE_TOP, (postZ[0] + postZ[1]) / 2);
      g.add(beam);
      // neon down the inside face of each front post and along the side top
      const strip = this.neon(0.018, CAGE_TOP - COUNTER_Y - 0.1, 0.018);
      strip.position.set(s * (CAGE_HALF - 0.002), (CAGE_TOP + COUNTER_Y) / 2, postZ[0] - 0.04);
      g.add(strip);
      const top = this.neon(0.018, 0.018, postZ[0] - postZ[1] - 0.1);
      top.position.set(s * (CAGE_HALF - 0.002), CAGE_TOP - 0.06, (postZ[0] + postZ[1]) / 2);
      g.add(top);
    }
    const front = new THREE.Mesh(new THREE.BoxGeometry(CAGE_HALF * 2 + 0.14, 0.12, 0.07), sh.darkMetal);
    front.position.set(0, CAGE_TOP, postZ[0]);
    g.add(front);
    const frontNeon = this.neon(CAGE_HALF * 2, 0.025, 0.02);
    frontNeon.position.set(0, CAGE_TOP - 0.075, postZ[0] + 0.03);
    g.add(frontNeon);

    const netMat = new THREE.MeshStandardMaterial({
      map: sh.netTex, alphaMap: null, transparent: true, alphaTest: 0.25, side: THREE.DoubleSide, roughness: 0.9, depthWrite: true,
      // steel-grey mesh: bright white netting under the spot washed the frame out
      color: 0x7d879c,
    });
    const sideLen = (COUNTER_BACK + 0.6) - CAGE_BACK;
    const sideH = CAGE_TOP - COUNTER_Y;
    for (const s of [-1, 1]) {
      const m = netMat.clone();
      m.map = sh.netTex.clone(); m.map.repeat.set(sideLen / 0.17, sideH / 0.17); m.map.needsUpdate = true;
      const side = new THREE.Mesh(new THREE.PlaneGeometry(sideLen, sideH), m);
      side.rotation.y = Math.PI / 2;
      side.position.set(s * CAGE_HALF, COUNTER_Y + sideH / 2, CAGE_BACK + sideLen / 2);
      g.add(side);
    }
    {
      const len = -0.55 - CAGE_BACK;
      const m = netMat.clone();
      m.map = sh.netTex.clone(); m.map.repeat.set((CAGE_HALF * 2) / 0.17, len / 0.17); m.map.needsUpdate = true;
      const top = new THREE.Mesh(new THREE.PlaneGeometry(CAGE_HALF * 2, len), m);
      top.rotation.x = Math.PI / 2;
      top.position.set(0, CAGE_TOP - 0.02, CAGE_BACK + len / 2);
      g.add(top);
    }

    // --- the light over the cage ---------------------------------------------
    const spot = new THREE.SpotLight(0xfff1e0, SPOT_ON, 9, 0.78, 0.55, 2);
    spot.position.set(0, CAGE_TOP - 0.12, -0.35);
    spot.target.position.set(0, 1.6, -2.4);
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.camera.near = 0.3;
    spot.shadow.camera.far = 6;
    spot.shadow.bias = -0.0004;
    spot.shadow.normalBias = 0.025;
    spot.shadow.radius = 4;
    g.add(spot, spot.target);
    this.spot = spot;

    // --- balls -------------------------------------------------------------
    for (let i = 0; i < RACK_SLOTS.length; i++) {
      const mesh = new THREE.Mesh(sh.ballGeo, sh.ballMat);
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      const pos = slotPos(i);
      mesh.position.copy(pos);
      g.add(mesh);
      this.balls.push({
        mesh, pos, vel: new THREE.Vector3(), state: 'rack', slot: i, scored: false, age: 0,
        spinAxis: new THREE.Vector3(1, 0, 0), spin: 0, retFrom: new THREE.Vector3(), retT: 0, lastY: 0,
        touchedRim: false, touchedBoard: false, sfxT: 0,
      });
    }
  }

  private neon(w: number, h: number, d: number) {
    const m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: this.accent, emissiveIntensity: 2.4 });
    this.neonMats.push(m);
    return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  }

  setAccent(accent: number) {
    this.accent = accent;
    for (const m of this.neonMats) m.emissive.setHex(accent);
    this.boardKey = '';
  }

  /** an empty cage is dimmed and its neon off */
  setActive(on: boolean) {
    for (const m of this.neonMats) m.emissiveIntensity = on ? 2.4 : 0.25;
    this.spot.intensity = on ? SPOT_ON : SPOT_OFF;
  }

  setNameTag(name: string, avatar?: HTMLImageElement) {
    if (this.tag) { this.group.remove(this.tag); (this.tag.material as THREE.SpriteMaterial).map?.dispose(); this.tag = null; }
    if (!name) return;
    const css = '#' + this.accent.toString(16).padStart(6, '0');
    const mat = new THREE.SpriteMaterial({ map: nameTag(name, css, avatar), depthWrite: false });
    const s = new THREE.Sprite(mat);
    s.scale.set(1.1, 0.24, 1);
    s.position.set(0, CAGE_TOP + 0.3, COUNTER_FRONT - 0.1);
    this.group.add(s);
    this.tag = s;
  }

  drawBoard(s: BoardState) {
    const key = `${s.score}|${Math.ceil(s.time)}|${s.best}|${s.banner}|${s.accent}|${s.name}|${logo.ready}`;
    if (key === this.boardKey) return;
    this.boardKey = key;
    this.board.draw(s);
  }

  /** a clean basket: the net kicks */
  netSwish(clean: boolean) { this.swish = clean ? 1 : 0.7; }
  netWobble(a: number) { this.wobble = Math.max(this.wobble, a); }
  /** "on fire": the rim glows */
  setFire(on: boolean) { this.fire = on ? 1 : 0; }

  /** the next ball to pick up: the one nearest the middle of the trough */
  takeRackBall(): Ball | null {
    let best: Ball | null = null;
    for (const b of this.balls) {
      if (b.state !== 'rack') continue;
      if (!best || Math.abs(RACK_SLOTS[b.slot]) < Math.abs(RACK_SLOTS[best.slot])) best = b;
    }
    return best;
  }

  /**
   * A free trough slot for `ball` (nearest the middle first). The ball itself
   * never counts: it used to, once it was already marked 'return', so its OLD
   * slot read as taken, every slot looked full, and it landed on the middle
   * ball (the "balls inside each other" bug).
   */
  freeSlot(ball?: Ball): number {
    const used = new Set(this.balls.filter((b) => b !== ball && (b.state === 'rack' || b.state === 'return')).map((b) => b.slot));
    const order = RACK_SLOTS.map((x, i) => [Math.abs(x), i]).sort((a, b) => a[0] - b[0]).map((a) => a[1]);
    for (const i of order) if (!used.has(i)) return i;
    return order[0];
  }

  /** everything back in the trough, hoop centred */
  resetBalls() {
    this.balls.forEach((b, i) => {
      b.state = 'rack'; b.slot = i; b.scored = false; b.vel.set(0, 0, 0);
      slotPos(i, b.pos); b.mesh.position.copy(b.pos);
    });
    this.hoopX = 0;
    this.hoop.position.x = 0;
    this.fire = 0;
  }

  update(dt: number, t: number) {
    this.hoop.position.x = this.hoopX;
    // rim glow when on fire
    const rm = this.rimMesh.material as THREE.MeshStandardMaterial;
    rm.emissive.setHex(0xff5a1a);
    rm.emissiveIntensity = this.fire ? 0.9 + Math.sin(t * 14) * 0.35 : 0;
    // net: a swish pulls the bottom down and in, then it springs back
    if (this.swish > 0.001 || this.wobble > 0.001) {
      const arr = (this.net.geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
      const base = this.netBase;
      const s = this.swish, w = this.wobble;
      for (let i = 0; i < arr.length; i += 3) {
        const f = -base[i + 1] / NET_DEPTH; // 0 at the rim, 1 at the bottom
        const pinch = 1 - s * 0.35 * f;
        const sway = Math.sin(t * 22 + f * 3) * w * 0.03 * f;
        arr[i] = base[i] * pinch + sway;
        arr[i + 1] = base[i + 1] * (1 + s * 0.45);
        arr[i + 2] = base[i + 2] * pinch;
      }
      this.net.geometry.getAttribute('position').needsUpdate = true;
      this.swish *= Math.exp(-dt * 5);
      this.wobble *= Math.exp(-dt * 4);
    }
  }
}
