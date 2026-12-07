/**
 * The round: input, scoring, the clock, the bonus stretch, the CPU neighbours
 * in a solo game, and other players' shots replayed in their cages online.
 */
import * as THREE from 'three';
import {
  ACCENTS, BONUS_TIME, COUNTDOWN, HOLD, HOOP_SWING, ROUND_TIME,
} from './consts';
import type { Ball, Cage } from './Cage';
import { idealLaunch, spinBalls, stepCage, type PhysEvents } from './Physics';
import type { World } from './World';
import { Sfx, setFar } from '../audio/Sfx';
import { Music } from '../audio/Music';
import { online, avatarUrl, type ShotMsg } from '../net/Online';
import { HOOP_NAMES, type RoomPlayer } from '../net/Room';

export type Phase = 'menu' | 'countdown' | 'playing' | 'over';

export interface Seat {
  id: string;
  name: string;
  score: number;
  cage: Cage;
  kind: 'me' | 'bot' | 'remote' | 'empty';
  /** CPU only: how steady its hands are, and when it next shoots */
  skill?: number;
  /** seconds between a CPU's shots (plus up to `pace` again at random) */
  pace?: number;
  nextShot?: number;
}

export interface Standing { name: string; score: number; me: boolean; bot: boolean }

/** flick speed (screen heights per second) and drag length (screen heights) of a perfect shot */
const IDEAL_SWIPE = 1.7;
const IDEAL_DRAG = 0.32;
/** within this of perfect, the shot is pulled almost onto the make */
const SWEET = 0.16;
/** past the sweet zone, how much of the error survives */
const POWER_KEEP = 0.35;
/** sideways: a little wobble in a straight swipe is ignored */
const AIM_DEADZONE = 0.14;
const AIM_KEEP = 0.45;
/** stuck-to-the-mouse ball: upward speed (screen heights / s) that counts as a flick */
const STICKY_FLICK = 0.8;
/** a 60 ms peak reads hotter than the 100 ms average a drag is judged on */
const STICKY_PEAK_SCALE = 0.75;
const LAUNCH_ANGLE = (60 * Math.PI) / 180;
const BEST_KEY = 'hoopmates.best';

const _v = new THREE.Vector3();
const _ndc = new THREE.Vector2();
const _ray = new THREE.Raycaster();
const _hit = new THREE.Vector3();
/** the upright plane the held ball moves on (z = HOLD.z) */
const _holdPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -HOLD.z);
/** how far the held ball may go: inside the cage walls, above the counter */
const HOLD_X_MAX = 0.62;
const HOLD_Y_MIN = 1.0;
const HOLD_Y_MAX = 1.75;
const _from = new THREE.Vector3();

function gauss() {
  return (Math.random() + Math.random() + Math.random() - 1.5) * 1.15;
}

export class Game {
  phase: Phase = 'menu';
  seats: Seat[] = [];
  timeLeft = ROUND_TIME;
  countdown = 0;
  streak = 0;
  best = 0;
  banner = '';
  private bannerT = 0;
  private overT = 0;
  private t = 0;
  private held: Ball | null = null;
  /** the held ball follows the mouse with no button down (after a click) */
  private sticky = false;
  private flickPeak = 0;
  private samples: { t: number; x: number; y: number }[] = [];
  /** last flick, for the test harness */
  lastFlick = { vy: 0, up: 0, power: 0 };
  private down: { x: number; y: number; t: number } | null = null;
  private lastBeep = 0;
  private online = false;
  /** each ball's previous state, to catch a miss (flying -> return unscored) */
  private prevState = new Map<Ball, string>();

  onEnd: (s: Standing[]) => void = () => {};
  onToast: (text: string, big?: boolean) => void = () => {};

  constructor(readonly world: World) {
    try { this.best = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch { /* */ }
    const el = world.renderer.domElement;
    el.addEventListener('pointerdown', (e) => this.pointerDown(e));
    addEventListener('pointermove', (e) => this.pointerMove(e));
    addEventListener('pointerup', (e) => this.pointerUp(e));
    addEventListener('pointercancel', () => this.cancelHold());
    online.onShot = (m) => this.remoteShot(m);
    online.onScore = (from, score) => {
      const s = this.seats.find((x) => x.id === from);
      if (s && s.kind === 'remote') s.score = score;
    };
    this.setupSolo('');
  }

  get me(): Seat | undefined { return this.seats.find((s) => s.kind === 'me'); }
  get myScore() { return this.me?.score ?? 0; }
  get onFire() { return this.streak >= 3; }
  get bonus() { return this.phase === 'playing' && this.timeLeft <= BONUS_TIME; }

  // ---------------------------------------------------------------- setup

  /** you with a CPU either side, and the fourth cage open */
  setupSolo(name: string) {
    this.online = false;
    this.world.layout(4, 1);
    const c = this.world.cages;
    // the two CPUs get a pair of the room names, different every game
    const pool = HOOP_NAMES.filter((n) => n !== name);
    const a = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
    const b = pool[Math.floor(Math.random() * pool.length)];
    this.seats = [
      { id: 'cpu1', name: a, score: 0, cage: c[0], kind: 'bot', skill: 0.067, pace: 1.1, nextShot: 1.4 },
      { id: 'me', name: name || 'You', score: 0, cage: c[1], kind: 'me' },
      { id: 'cpu2', name: b, score: 0, cage: c[2], kind: 'bot', skill: 0.05, pace: 1.0, nextShot: 2 },
      { id: 'empty3', name: '', score: 0, cage: c[3], kind: 'empty' },
    ];
    this.dressCages();
  }

  /** online: one cage per player in lobby order, yours where your slot is */
  setupOnline(lineup: RoomPlayer[]) {
    // On your own in a room: play it like solo — the middle hoop, a CPU either
    // side — but stay "online" so the room's round flow (scores, results,
    // ready-up for the next round) still runs.
    if (lineup.length === 1 && lineup[0].id === online.myId) {
      this.setupSolo(lineup[0].name);
      this.online = true;
      return;
    }
    this.online = true;
    const mine = Math.max(0, lineup.findIndex((p) => p.id === online.myId));
    this.world.layout(lineup.length, mine);
    const c = this.world.cages;
    this.seats = c.map((cage, i) => {
      const p = lineup[i];
      if (!p) return { id: 'empty' + i, name: '', score: 0, cage, kind: 'empty' as const };
      return { id: p.id, name: p.name, score: 0, cage, kind: p.id === online.myId ? 'me' as const : 'remote' as const };
    });
    this.dressCages();
  }

  private dressCages() {
    this.seats.forEach((s, i) => {
      s.cage.setAccent(ACCENTS[i % ACCENTS.length]);
      s.cage.setActive(s.kind !== 'empty');
      if (s.kind === 'empty' || s.kind === 'me') s.cage.setNameTag('');
      else {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = avatarUrl(s.name);
        s.cage.setNameTag(s.name, img);
      }
      s.cage.resetBalls();
    });
    this.prevState.clear();
  }

  // ---------------------------------------------------------------- round flow

  startCountdown() {
    this.held = null;
    this.down = null;
    for (const s of this.seats) { s.score = 0; s.cage.resetBalls(); s.cage.setFire(false); }
    this.streak = 0;
    this.timeLeft = ROUND_TIME;
    this.countdown = COUNTDOWN;
    this.lastBeep = COUNTDOWN + 1;
    this.phase = 'countdown';
    Music.nextRound();
    this.banner = '';
    online.roundLive = this.online;
  }

  toMenu() {
    this.phase = 'menu';
    Music.stop();
    this.held = null;
    online.roundLive = false;
    for (const s of this.seats) s.cage.resetBalls();
  }

  private end() {
    this.phase = 'over';
    Music.results();
    this.overT = 0;
    this.held = null;
    Sfx.buzzer();
    this.flash('GAME OVER', 3);
    for (const s of this.seats) s.cage.setFire(false);
    if (this.myScore > this.best) {
      this.best = this.myScore;
      try { localStorage.setItem(BEST_KEY, String(this.best)); } catch { /* */ }
    }
  }

  private finish() {
    online.roundLive = false;
    if (this.online) { online.sendScore(this.myScore); online.roundOver(); }
    const standings = this.seats
      .filter((s) => s.kind !== 'empty')
      .map((s) => ({ name: s.name, score: s.score, me: s.kind === 'me', bot: s.kind === 'bot' }))
      .sort((a, b) => b.score - a.score);
    this.onEnd(standings);
  }

  private flash(text: string, secs = 1.4) { this.banner = text; this.bannerT = secs; }

  // ---------------------------------------------------------------- input

  private canShoot() { return this.phase === 'playing' || this.phase === 'menu'; }

  private pointerDown(e: PointerEvent) {
    if (!this.canShoot()) return;
    const now = performance.now();
    if (this.held) {
      // A ball stuck to the mouse: pressing again turns it into a normal
      // drag-and-release from here.
      if (!this.sticky) return;
      this.sticky = false;
      this.down = { x: e.clientX, y: e.clientY, t: now };
      this.samples = [{ t: now, x: e.clientX, y: e.clientY }];
      return;
    }
    const me = this.me;
    if (!me) return;
    const b = me.cage.takeRackBall();
    if (!b) return;
    b.state = 'held';
    this.held = b;
    this.sticky = false;
    this.down = { x: e.clientX, y: e.clientY, t: now };
    this.samples = [{ t: now, x: e.clientX, y: e.clientY }];
    this.placeHeld(e.clientX, e.clientY);
  }

  private pointerMove(e: PointerEvent) {
    if (!this.held || !this.down) return;
    const now = performance.now();
    this.samples.push({ t: now, x: e.clientX, y: e.clientY });
    while (this.samples.length > 2 && now - this.samples[0].t > 160) this.samples.shift();
    const H = innerHeight;
    if (this.sticky) {
      // Stuck to the mouse: the ball follows it, and moving down just re-bases
      // the flick, so you can line up without a button held.
      if (e.clientY > this.down.y) { this.down.y = e.clientY; this.flickPeak = 0; }
      const vy = this.flickSpeed(now, 60);
      if (vy > STICKY_FLICK) this.flickPeak = Math.max(this.flickPeak, vy);
      const up = (this.down.y - e.clientY) / H;
      // The flick is over once the mouse slows right down, or has gone far
      // enough: that's the release.
      if (this.flickPeak > 0 && (vy < this.flickPeak * 0.35 || up > 0.5)) {
        // judged on the flick's peak: by the time the mouse has slowed, the
        // last 100 ms are mostly the slow-down
        this.release(now, e.clientX, e.clientY, this.flickPeak * STICKY_PEAK_SCALE);
        return;
      }
    }
    this.placeHeld(e.clientX, e.clientY);
  }

  /** upward speed (screen heights / s) over the last `ms` of samples */
  private flickSpeed(now: number, ms: number) {
    let i = this.samples.length - 1;
    while (i > 0 && now - this.samples[i - 1].t < ms) i--;
    const a = this.samples[Math.max(0, i - 1)], z = this.samples[this.samples.length - 1];
    const dt = Math.max(0.008, (z.t - a.t) / 1000);
    return (a.y - z.y) / innerHeight / dt;
  }

  /** the ball rides up with your finger a little, so the drag feels held */
  /**
   * The held ball sits right under the cursor / finger: the pointer's ray onto
   * the upright plane through the hand position, kept inside the cage. (It
   * used to start at a fixed spot and move a third as far as the drag, so it
   * never lined up with the pointer and was easy to drop.)
   */
  private placeHeld(px: number, py: number) {
    const b = this.held!;
    _ndc.set((px / innerWidth) * 2 - 1, -(py / innerHeight) * 2 + 1);
    _ray.setFromCamera(_ndc, this.world.camera);
    if (!_ray.ray.intersectPlane(_holdPlane, _hit)) return;
    b.pos.set(
      Math.max(-HOLD_X_MAX, Math.min(HOLD_X_MAX, _hit.x)),
      Math.max(HOLD_Y_MIN, Math.min(HOLD_Y_MAX, _hit.y)),
      HOLD.z,
    );
  }

  private cancelHold() {
    const b = this.held;
    if (!b) return;
    // claim a slot that's free NOW: while it was in your hand a returning ball
    // may have taken the one it came from, and the two ended up inside each other
    b.slot = this.me!.cage.freeSlot(b);
    b.state = 'return';
    b.retFrom.copy(b.pos);
    b.retT = 0;
    this.held = null;
    this.sticky = false;
    this.down = null;
  }

  private pointerUp(e: PointerEvent) {
    const b = this.held;
    if (!b || !this.down || this.sticky) return;
    const now = performance.now();
    const H = innerHeight;
    // A click (press and let go without moving): the ball sticks to the mouse,
    // and a flick up throws it. Easier than holding the button through a drag.
    const moved = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) / H;
    if (moved < 0.025 && now - this.down.t < 400) {
      this.sticky = true;
      this.flickPeak = 0;
      this.down = { x: e.clientX, y: e.clientY, t: now };
      this.samples = [{ t: now, x: e.clientX, y: e.clientY }];
      return;
    }
    this.release(now, e.clientX, e.clientY);
  }

  /** let go of the held ball at (x, y): a shot if it was a flick, else it rolls back */
  private release(now: number, x: number, y: number, vyOverride?: number) {
    const b = this.held;
    if (!b || !this.down) return;
    this.samples.push({ t: now, x, y });
    const H = innerHeight;
    const totalUp = (this.down.y - y) / H;
    // the flick: speed over the last ~100 ms of the drag
    let i = this.samples.length - 1;
    while (i > 0 && now - this.samples[i - 1].t < 100) i--;
    const a = this.samples[Math.max(0, i - 1)], z = this.samples[this.samples.length - 1];
    const dt = Math.max(0.016, (z.t - a.t) / 1000);
    const vy = vyOverride ?? (a.y - z.y) / H / dt;
    const vx = vyOverride ? 0 : (z.x - a.x) / H / dt;
    this.sticky = false;
    if (totalUp < 0.06 || vy < 0.35) { this.cancelHold(); return; }
    this.held = null;
    this.down = null;
    // power blends how fast and how far you flicked, so short snappy flicks
    // and long smooth drags both work
    const power = 0.55 * (vy / IDEAL_SWIPE) + 0.45 * (totalUp / IDEAL_DRAG);
    this.lastFlick = { vy, up: totalUp, power };
    this.shoot(this.me!.cage, b, power, vx / vy, true);
  }

  /**
   * Turn a flick into a launch. `power` 1 = perfect; `side` = sideways over up.
   * Both are pulled toward a make, so a decent flick goes in and a wild one
   * still looks like the flick it was.
   */
  private shoot(cage: Cage, b: Ball, power: number, side: number, mine: boolean) {
    const d = Math.max(-0.6, Math.min(0.9, power - 1));
    const ad = Math.abs(d);
    const p = 1 + Math.sign(d) * (ad <= SWEET ? ad * 0.1 : SWEET * 0.1 + (ad - SWEET) * POWER_KEEP);
    let s = Math.abs(side) < AIM_DEADZONE ? 0 : (side - Math.sign(side) * AIM_DEADZONE) * AIM_KEEP;
    s = Math.max(-0.4, Math.min(0.4, s));
    _from.copy(b.pos);
    if (!idealLaunch(_from, cage.hoopX, LAUNCH_ANGLE, _v)) return this.cancelHold();
    _v.multiplyScalar(p * (1 + (Math.random() - 0.5) * 0.012));
    _v.applyAxisAngle(THREE.Object3D.DEFAULT_UP, -s);
    this.launch(cage, b, _from, _v);
    if (mine && this.online) online.sendShot(_from.toArray(), _v.toArray());
  }

  private launch(cage: Cage, b: Ball, from: THREE.Vector3, vel: THREE.Vector3) {
    b.pos.copy(from);
    b.vel.copy(vel);
    b.state = 'flying';
    b.scored = false;
    b.touchedRim = false;
    b.touchedBoard = false;
    b.age = 0;
    b.lastY = from.y;
    b.sfxT = 0;
    // backspin, as a real release has
    b.spinAxis.set(1, 0, 0);
    b.spin = 12;
    void cage;
  }

  private remoteShot(m: ShotMsg) {
    const s = this.seats.find((x) => x.id === m.from);
    if (!s || s.kind !== 'remote') return;
    const b = s.cage.takeRackBall() ?? s.cage.balls.find((x) => x.state === 'return') ?? s.cage.balls[0];
    _from.fromArray(m.p);
    _v.fromArray(m.v);
    this.launch(s.cage, b, _from, _v);
  }

  // ---------------------------------------------------------------- frame

  update(dt: number) {
    dt = Math.min(dt, 1 / 20);
    this.t += dt;

    if (this.phase === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown);
      if (n !== this.lastBeep && n > 0) { this.lastBeep = n; Sfx.beep(); this.onToast(String(n), true); }
      if (this.countdown <= 0) {
        this.phase = 'playing';
        Sfx.beep(true);
        this.onToast('GO!', true);
      }
    } else if (this.phase === 'playing') {
      const before = this.timeLeft;
      this.timeLeft -= dt;
      if (before > BONUS_TIME && this.timeLeft <= BONUS_TIME) {
        this.onToast('BONUS · 3 POINTS', true);
        this.flash('3 POINTS PER BASKET', 2.5);
        Sfx.fire();
      }
      if (this.timeLeft <= 0) { this.timeLeft = 0; this.end(); }
    } else if (this.phase === 'over') {
      this.overT += dt;
      if (this.overT > 2.2 && this.overT - dt <= 2.2) this.finish();
    }
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.banner = ''; }

    // the hoops slide in the bonus stretch: everyone's together
    const swing = this.phase === 'playing' && this.timeLeft <= BONUS_TIME
      ? HOOP_SWING * Math.min(1, (BONUS_TIME - this.timeLeft) / 1.2) * Math.sin((BONUS_TIME - this.timeLeft) * 1.55)
      : 0;

    for (const seat of this.seats) {
      const cage = seat.cage;
      cage.hoopX += (swing - cage.hoopX) * Math.min(1, dt * 8);
      if (seat.kind === 'bot') this.bot(seat, dt);
      const mine = seat.kind === 'me';
      setFar(mine ? 1 : 0.16);
      stepCage(cage, dt, this.events(seat));
      if (mine) this.watchMisses(cage);
      spinBalls(cage, dt);
      cage.update(dt, this.t);
      cage.drawBoard({
        score: seat.score,
        time: this.phase === 'menu' ? ROUND_TIME : this.timeLeft,
        best: mine ? this.best : 0,
        banner: this.boardBanner(seat),
        accent: '#' + cage.accent.toString(16).padStart(6, '0'),
        name: seat.kind === 'empty' ? 'Open' : seat.name,
      });
    }
    setFar(1);
  }

  private boardBanner(seat: Seat) {
    if (this.phase === 'countdown') return `GET READY · ${Math.max(1, Math.ceil(this.countdown))}`;
    if (this.phase === 'over') return 'GAME OVER';
    if (seat.kind === 'me') {
      if (this.banner) return this.banner;
      if (this.onFire) return 'ON FIRE';
    }
    if (this.bonus) return '3 POINTS PER BASKET';
    return '';
  }

  /** points count while the clock runs, and for balls already in the air at the buzzer */
  private scoring() { return this.phase === 'playing' || (this.phase === 'over' && this.overT < 1.6); }

  private events(seat: Seat): PhysEvents {
    const mine = seat.kind === 'me';
    return {
      rim: (s) => { Sfx.rim(s); if (mine && s > 2.5) this.world.bump(0.15); },
      board: (s) => Sfx.board(s),
      bounce: (s) => Sfx.bounce(s),
      score: (_ball, clean) => {
        Sfx.swish(clean);
        if (!this.scoring()) return;
        if (seat.kind === 'bot') { seat.score += this.timeLeft <= BONUS_TIME ? 3 : 2; return; }
        if (!mine) return; // a remote player's score comes from them
        this.streak++;
        let pts = this.timeLeft <= BONUS_TIME ? 3 : 2;
        if (this.streak > 3) pts += 1;
        seat.score += pts;
        Sfx.score(pts);
        if (this.streak === 3) { Sfx.fire(); this.onToast('ON FIRE!', true); seat.cage.setFire(true); }
        else this.onToast(clean ? `SWISH! +${pts}` : `+${pts}`);
        if (this.online) online.sendScore(seat.score);
      },
    };
  }

  /** a ball of yours that came back without going in breaks the streak */
  private watchMisses(cage: Cage) {
    for (const b of cage.balls) {
      const prev = this.prevState.get(b);
      if (prev === 'flying' && b.state === 'return') {
        Sfx.roll();
        if (!b.scored && this.phase === 'playing') {
          if (this.streak >= 3) this.onToast('Fire out');
          this.streak = 0;
          cage.setFire(false);
        }
      }
      this.prevState.set(b, b.state);
    }
  }

  /** a CPU neighbour: shoots when it has a ball, with steadier hands than most */
  private bot(seat: Seat, dt: number) {
    if (this.phase === 'countdown' || this.phase === 'over') return;
    seat.nextShot = (seat.nextShot ?? 1) - dt;
    if (seat.nextShot > 0) return;
    const b = seat.cage.takeRackBall();
    if (!b) { seat.nextShot = 0.2; return; }
    // Human pace: a person picks up, aims and flicks about every 1.5-2.5 s.
    // (At 0.6-1.2 s the CPUs out-scored real players two to one.)
    const pace = seat.pace ?? 1.6;
    seat.nextShot = (this.phase === 'menu' ? 2.2 : pace) + Math.random() * pace * 0.6;
    b.pos.set(HOLD.x + (Math.random() - 0.5) * 0.06, HOLD.y + 0.12, HOLD.z - 0.08);
    const sk = seat.skill ?? 0.05;
    _from.copy(b.pos);
    if (!idealLaunch(_from, seat.cage.hoopX, LAUNCH_ANGLE, _v)) return;
    _v.multiplyScalar(1 + gauss() * sk);
    _v.applyAxisAngle(THREE.Object3D.DEFAULT_UP, gauss() * sk * 0.45);
    this.launch(seat.cage, b, _from, _v);
  }
}
