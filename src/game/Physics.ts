/**
 * Ball physics for one cage, in that cage's own space. Small fixed steps (the
 * rim tube is 13 mm, so a big step tunnels straight through it).
 *
 * Contacts: the rim (a torus), the backboard face, the back wall, the side and
 * top nets (soft, they soak most of the speed), the ramp (rolls the ball back
 * toward the player) and the other balls. A ball reaching the front of the
 * ramp is taken off the physics and slid into a free trough slot.
 */
import * as THREE from 'three';
import {
  BACK_WALL_Z, BALL_R, BOARD_W, BOARD_Y0, BOARD_Y1, BOARD_Z, CAGE_HALF, CAGE_TOP, COUNTER_BACK, GRAVITY,
  RAMP_RISE, RIM_R, RIM_TUBE, RIM_Y, RIM_Z, rampY,
} from './consts';
import { slotPos, type Ball, type Cage } from './Cage';

export const STEP = 1 / 240;

export interface PhysEvents {
  rim(speed: number): void;
  board(speed: number): void;
  bounce(speed: number): void;
  /** went down through the hoop; `clean` = touched neither rim nor board */
  score(ball: Ball, clean: boolean): void;
}

const _d = new THREE.Vector3();
const _n = new THREE.Vector3();
const RAMP_N = new THREE.Vector3(0, 1, RAMP_RISE).normalize();
const RETURN_TIME = 0.32;

function reflect(b: Ball, n: THREE.Vector3, e: number, friction: number) {
  const vn = b.vel.dot(n);
  if (vn >= 0) return 0;
  // split into normal and tangential, bounce the normal, scrub the tangential
  _d.copy(n).multiplyScalar(vn);
  b.vel.sub(_d).multiplyScalar(friction).addScaledVector(n, -vn * e);
  return -vn;
}

export function stepCage(cage: Cage, dt: number, ev: PhysEvents | null) {
  const flying = cage.balls.filter((b) => b.state === 'flying');
  for (const b of cage.balls) {
    if (b.state === 'return') {
      b.retT += dt / RETURN_TIME;
      const k = Math.min(1, b.retT);
      const to = slotPos(b.slot);
      b.pos.lerpVectors(b.retFrom, to, k * k * (3 - 2 * k));
      b.pos.y += Math.sin(k * Math.PI) * 0.04;
      if (k >= 1) { b.state = 'rack'; b.pos.copy(to); }
    }
  }
  if (!flying.length) return;

  let left = dt;
  while (left > 1e-6) {
    const h = Math.min(STEP, left);
    left -= h;
    for (const b of flying) {
      if (b.state !== 'flying') continue;
      b.age += h;
      b.sfxT -= h;
      b.lastY = b.pos.y;
      b.vel.y -= GRAVITY * h;
      b.vel.multiplyScalar(1 - 0.02 * h);
      b.pos.addScaledVector(b.vel, h);

      // --- rim: closest point on the ring, then a sphere-vs-tube contact ---
      const cx = cage.hoopX;
      _d.set(b.pos.x - cx, 0, b.pos.z - RIM_Z);
      const hl = _d.length();
      if (hl > 1e-6) _d.multiplyScalar(RIM_R / hl); else _d.set(RIM_R, 0, 0);
      const px = cx + _d.x, py = RIM_Y, pz = RIM_Z + _d.z;
      _n.set(b.pos.x - px, b.pos.y - py, b.pos.z - pz);
      const dist = _n.length();
      if (dist < BALL_R + RIM_TUBE && dist > 1e-6) {
        _n.multiplyScalar(1 / dist);
        b.pos.set(px, py, pz).addScaledVector(_n, BALL_R + RIM_TUBE);
        const s = reflect(b, _n, 0.58, 0.9);
        if (s > 0.25) {
          b.touchedRim = true;
          if (b.sfxT <= 0 && ev) { ev.rim(s); b.sfxT = 0.06; }
          cage.netWobble(Math.min(1, s * 0.4));
        }
      }

      // --- backboard face ---------------------------------------------------
      if (b.pos.z - BALL_R < BOARD_Z && b.pos.z > BOARD_Z - 0.25 &&
          Math.abs(b.pos.x - cx) < BOARD_W / 2 + BALL_R * 0.5 && b.pos.y > BOARD_Y0 - BALL_R * 0.5 && b.pos.y < BOARD_Y1 + BALL_R * 0.5) {
        b.pos.z = BOARD_Z + BALL_R;
        _n.set(0, 0, 1);
        const s = reflect(b, _n, 0.62, 0.95);
        if (s > 0.2) { b.touchedBoard = true; if (b.sfxT <= 0 && ev) { ev.board(s); b.sfxT = 0.06; } }
      }

      // --- back wall, nets ----------------------------------------------------
      if (b.pos.z - BALL_R < BACK_WALL_Z) {
        b.pos.z = BACK_WALL_Z + BALL_R;
        reflect(b, _n.set(0, 0, 1), 0.4, 0.9);
      }
      for (const s of [-1, 1]) {
        if (s * b.pos.x + BALL_R > CAGE_HALF) {
          b.pos.x = s * (CAGE_HALF - BALL_R);
          reflect(b, _n.set(-s, 0, 0), 0.22, 0.8);
        }
      }
      if (b.pos.y + BALL_R > CAGE_TOP - 0.03) {
        b.pos.y = CAGE_TOP - 0.03 - BALL_R;
        reflect(b, _n.set(0, -1, 0), 0.2, 0.8);
      }
      // a ball that sails out over the counter toward the player drops back
      if (b.pos.z > 0.1) { b.pos.z = 0.1; reflect(b, _n.set(0, 0, -1), 0.2, 0.7); }

      // --- ramp ----------------------------------------------------------------
      if (b.pos.z < COUNTER_BACK + 0.05) {
        const gy = rampY(b.pos.z);
        // distance from the ramp plane along its normal
        const pen = (b.pos.y - gy) * RAMP_N.y - BALL_R;
        if (pen < 0) {
          b.pos.addScaledVector(RAMP_N, -pen);
          const s = reflect(b, RAMP_N, 0.45, 0.985);
          if (s > 0.8 && b.sfxT <= 0 && ev) { ev.bounce(s); b.sfxT = 0.08; }
        }
      }

      // --- through the hoop? -----------------------------------------------------
      if (!b.scored && b.vel.y < 0 && b.lastY >= RIM_Y && b.pos.y < RIM_Y) {
        const hx = b.pos.x - cx, hz = b.pos.z - RIM_Z;
        if (hx * hx + hz * hz < (RIM_R - BALL_R * 0.3) ** 2) {
          b.scored = true;
          cage.netSwish(!b.touchedRim && !b.touchedBoard);
          if (ev) ev.score(b, !b.touchedRim && !b.touchedBoard);
        }
      }

      // --- home: off the front of the ramp, low, slow enough --------------------
      const home = b.pos.z > COUNTER_BACK - 0.12 && b.pos.y < rampY(COUNTER_BACK) + BALL_R * 2.2 && b.vel.y <= 0.5;
      if (home || b.age > 7 || b.pos.y < 0.2) {
        b.slot = cage.freeSlot(b);
        b.state = 'return';
        b.retFrom.copy(b.pos);
        b.retT = 0;
        b.vel.set(0, 0, 0);
      }
    }

    // --- ball against ball ---------------------------------------------------------
    for (let i = 0; i < flying.length; i++) {
      for (let j = i + 1; j < flying.length; j++) {
        const a = flying[i], c = flying[j];
        if (a.state !== 'flying' || c.state !== 'flying') continue;
        _n.subVectors(a.pos, c.pos);
        const d = _n.length();
        if (d > 0 && d < BALL_R * 2) {
          _n.multiplyScalar(1 / d);
          const push = (BALL_R * 2 - d) / 2;
          a.pos.addScaledVector(_n, push);
          c.pos.addScaledVector(_n, -push);
          const rel = _d.subVectors(a.vel, c.vel).dot(_n);
          if (rel < 0) {
            const j2 = -(1 + 0.6) * rel / 2;
            a.vel.addScaledVector(_n, j2);
            c.vel.addScaledVector(_n, -j2);
          }
        }
      }
    }
  }
}

/**
 * The velocity that drops a ball from `from` into the hoop at launch angle
 * `angle` (radians above horizontal). Null if the angle can't reach it.
 */
export function idealLaunch(from: THREE.Vector3, hoopX: number, angle: number, out: THREE.Vector3): THREE.Vector3 | null {
  // aim past the rim's centre: a ball dropping steeply in clears the front rim
  // (tuned by sweeping angle × offset: this sits mid-window, ±2.5% of speed)
  const tx = hoopX, ty = RIM_Y, tz = RIM_Z - 0.09;
  const dx = tx - from.x, dz = tz - from.z;
  const D = Math.hypot(dx, dz);
  const hgt = ty - from.y;
  const c = Math.cos(angle), tn = Math.tan(angle);
  const den = 2 * c * c * (D * tn - hgt);
  if (den <= 0) return null;
  const v = Math.sqrt((GRAVITY * D * D) / den);
  const vh = v * c;
  return out.set((dx / D) * vh, v * Math.sin(angle), (dz / D) * vh);
}

/** visual spin: roll about the axis across the direction of travel */
export function spinBalls(cage: Cage, dt: number) {
  for (const b of cage.balls) {
    b.mesh.position.copy(b.pos);
    if (b.state === 'flying') {
      const sp = Math.hypot(b.vel.x, b.vel.z);
      if (sp > 0.05) {
        b.spinAxis.set(b.vel.z, 0, -b.vel.x).normalize();
        b.spin = sp / BALL_R;
      }
    } else if (b.state === 'return') {
      b.spinAxis.set(-1, 0, 0); b.spin = 6;
    } else {
      b.spin *= Math.exp(-dt * 6);
    }
    if (b.spin > 0.01) b.mesh.rotateOnWorldAxis(b.spinAxis, -b.spin * dt * 0.6);
  }
}
