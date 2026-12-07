/**
 * Renderer, scene, camera and the arcade hall: a row of cages side by side,
 * yours in the middle of the view.
 *
 * Lighting is physically based: filmic tone mapping, soft shadow maps from the
 * spotlight over each nearby cage, an environment map for reflections on the
 * rim, backboard and floor, and a little bloom so the neon and LEDs glow.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ACCENTS, BALL_R, CAGE_PITCH, CAMERA, CAGE_TOP } from './consts';
import { Cage, type Shared } from './Cage';
import { ballMaps, boardTexture, feltMaps, floorTexture, netTexture } from './textures';

/** shadows on your own cage and the two either side; further out, light only */
const SHADOW_REACH = 1;

/** the felt texture, tiled `rx` × `ry` times (one bake, cloned per repeat) */
let feltBase: ReturnType<typeof feltMaps> | null = null;
const feltCache = new Map<string, { map: THREE.Texture; bump: THREE.Texture }>();
function felt(rx: number, ry: number) {
  const k = `${rx}x${ry}`;
  let f = feltCache.get(k);
  if (!f) {
    feltBase ??= feltMaps();
    f = { map: feltBase.map.clone(), bump: feltBase.bump.clone() };
    for (const t of [f.map, f.bump]) { t.repeat.set(rx, ry); t.needsUpdate = true; }
    feltCache.set(k, f);
  }
  return f;
}

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(56, 1, 0.05, 80);
  readonly cages: Cage[] = [];
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private shared: Shared;
  /** which cage is yours (its index in `cages`) */
  mine = 0;
  private shake = 0;

  constructor(host: HTMLElement) {
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.92;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(r.domElement);
    this.renderer = r;

    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.32;
    this.scene.background = new THREE.Color(0x05070f);
    this.scene.fog = new THREE.Fog(0x05070f, 9, 26);

    // --- materials every cage shares ---------------------------------------------
    const bm = ballMaps();
    const ballMat = new THREE.MeshStandardMaterial({ map: bm.map, bumpMap: bm.bump, bumpScale: 1.2, roughness: 0.72, metalness: 0 });
    // Cast from the ball's top, not its underside (three's default for a
    // front-sided material is back faces). The underside sits within the
    // shadow bias of the ramp where they touch, so the middle of the shadow
    // came out lit and it read as a ring.
    ballMat.shadowSide = THREE.FrontSide;
    // A painted ball texture, if one has been dropped in public/ball.png.
    new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}ball.png`, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      ballMat.map = t;
      const bump = t.clone();
      bump.colorSpace = THREE.NoColorSpace;
      ballMat.bumpMap = bump;
      ballMat.bumpScale = 1.6;
      ballMat.needsUpdate = true;
    }, undefined, () => { /* none: keep the drawn one */ });

    this.shared = {
      ballGeo: new THREE.SphereGeometry(BALL_R, 40, 28),
      ballMat,
      netTex: netTexture(),
      boardTex: boardTexture(),
      metal: new THREE.MeshStandardMaterial({ color: 0xb8c2d6, metalness: 0.85, roughness: 0.32 }),
      darkMetal: new THREE.MeshStandardMaterial({ color: 0x1a2134, metalness: 0.6, roughness: 0.45 }),
      rimMat: new THREE.MeshStandardMaterial({ color: 0xff6a1f, metalness: 0.55, roughness: 0.35 }),
      // felt carpet, same colours as before
      ramp: new THREE.MeshStandardMaterial({ color: 0x222d50, roughness: 1, map: felt(1.6, 2.6).map, bumpMap: felt(1.6, 2.6).bump, bumpScale: 2.4 }),
      counter: new THREE.MeshStandardMaterial({ color: 0x141c33, roughness: 0.55, metalness: 0.15 }),
      trough: new THREE.MeshStandardMaterial({ color: 0x0b1122, roughness: 0.9 }),
      wall: new THREE.MeshStandardMaterial({ color: 0x2a3556, roughness: 1, map: felt(1.8, 3.5).map, bumpMap: felt(1.8, 3.5).bump, bumpScale: 2.4 }),
    };

    // --- the hall ---------------------------------------------------------------------
    const ft = floorTexture();
    ft.repeat.set(30, 30);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshStandardMaterial({ map: ft, roughness: 0.38, metalness: 0.1 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    // dim ambient fill: the cages' own spots do the real lighting
    this.scene.add(new THREE.HemisphereLight(0x5d78c2, 0x140c1c, 0.55));
    // a soft key from behind the player, so the counter and balls aren't silhouettes
    const key = new THREE.DirectionalLight(0xdfe8ff, 0.5);
    key.position.set(1.5, 4, 4);
    this.scene.add(key);

    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.3, 0.25, 0.96);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.layout(1, 0);
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  /**
   * `n` cages in a row, with `mine` the one the camera stands in. There are
   * always four (a game's most), the spare ones dark, so you can see how many
   * can play.
   */
  layout(n: number, mine: number) {
    const total = Math.max(n, 4);
    while (this.cages.length < total) {
      const c = new Cage(this.cages.length, ACCENTS[this.cages.length % ACCENTS.length], this.shared);
      this.scene.add(c.group);
      this.cages.push(c);
    }
    while (this.cages.length > total) {
      const c = this.cages.pop()!;
      this.scene.remove(c.group);
    }
    this.mine = mine;
    this.cages.forEach((c, i) => {
      c.group.position.x = (i - mine) * CAGE_PITCH;
      const near = Math.abs(i - mine) <= SHADOW_REACH;
      c.spot.castShadow = near;
      c.spot.shadow.mapSize.setScalar(i === mine ? 2048 : 1024);
      c.spot.shadow.map?.dispose();
      (c.spot.shadow as any).map = null;
      c.group.visible = Math.abs(i - mine) <= 3;
    });
    this.resize();
  }

  get myCage() { return this.cages[this.mine]; }

  /** a little kick on a big hit (only your own cage) */
  bump(a: number) { this.shake = Math.min(1, this.shake + a); }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloom.setSize(Math.floor(w / 2), Math.floor(h / 2));
    this.camera.aspect = w / h;
    // Portrait phones: widen the view so the hoop and the trough both fit.
    const narrow = w / h < 1;
    this.camera.fov = narrow ? 56 + (1 - w / h) * 34 : 56;
    this.camera.updateProjectionMatrix();
  }

  render(dt: number, t: number) {
    const c = this.camera;
    const s = this.shake;
    c.position.set(CAMERA.x + Math.sin(t * 61) * s * 0.008, CAMERA.y + Math.sin(t * 53) * s * 0.008, CAMERA.z);
    // on a portrait phone, stand a little further back and higher
    if (this.camera.aspect < 1) { c.position.z += 0.15; c.position.y += 0.06; }
    c.lookAt(0, CAMERA.lookY, CAMERA.lookZ);
    this.shake *= Math.exp(-dt * 9);
    this.composer.render(dt);
  }
}

export { CAGE_TOP };
