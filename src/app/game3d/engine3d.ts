import * as THREE from 'three';
import { EngineEvents, InputState, Runner } from '../game/game-types';
import { TAU, clamp, inside, mulberry32 } from './geom';
import {
  BUILDINGS3,
  Building3,
  ENTRIES3,
  FLOOR_H,
  GATE3,
  Kind3,
  LAWNS,
  ROADS3,
  START3,
  WALLS3,
  WORLD3,
} from './map3d';
import { Sim3D, SimGuard } from './sim3d';

export interface EngineUi {
  bubbles: HTMLElement;
  mini: HTMLCanvasElement;
  flash: HTMLElement;
}

/* ───────────────────────── texture helpers ───────────────────────── */

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d') as CanvasRenderingContext2D];
}

function toTexture(c: HTMLCanvasElement, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function noiseTexture(base: string, speckles: string[], count: number, seed: number, size = 256): THREE.CanvasTexture {
  const [c, g] = makeCanvas(size, size);
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  const r = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    g.fillStyle = speckles[Math.floor(r() * speckles.length)] as string;
    g.globalAlpha = 0.25 + r() * 0.5;
    const s = 1 + r() * 3;
    g.fillRect(r() * size, r() * size, s, s);
  }
  g.globalAlpha = 1;
  return toTexture(c);
}

function concreteTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(256, 256);
  g.fillStyle = '#8c8e8d';
  g.fillRect(0, 0, 256, 256);
  const r = mulberry32(11);
  for (let i = 0; i < 1800; i++) {
    g.fillStyle = r() > 0.5 ? '#9a9c9a' : '#7b7d7c';
    g.globalAlpha = 0.25 + r() * 0.4;
    g.fillRect(r() * 256, r() * 256, 1 + r() * 2, 1 + r() * 2);
  }
  g.globalAlpha = 0.5;
  g.strokeStyle = '#6a6c6b';
  g.lineWidth = 2;
  g.strokeRect(0, 0, 256, 256);
  g.globalAlpha = 1;
  return toTexture(c);
}

function kerbTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(64, 16);
  g.fillStyle = '#e6c321';
  g.fillRect(0, 0, 32, 16);
  g.fillStyle = '#2a2d31';
  g.fillRect(32, 0, 32, 16);
  return toTexture(c);
}

function textTexture(text: string, w: number, h: number, font: string, color: string, bg?: string): THREE.CanvasTexture {
  const [c, g] = makeCanvas(w, h);
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
  }
  g.fillStyle = color;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4, w - 20);
  return toTexture(c, false);
}

function glowTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(64, 64);
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,240,200,1)');
  grad.addColorStop(0.25, 'rgba(255,220,150,0.55)');
  grad.addColorStop(1, 'rgba(255,200,120,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return toTexture(c, false);
}

interface Facade {
  map: THREE.CanvasTexture;
  emi: THREE.CanvasTexture;
  tileW: number;
  tileH: number;
}

const BAYS = 6;
const TILE_FLOORS = 3;
const BAY_PX = 64;
const BAY_M = 3.2;

function makeFacade(kind: Kind3, seed: number): Facade {
  const W = BAYS * BAY_PX;
  const H = TILE_FLOORS * BAY_PX;
  const [c, g] = makeCanvas(W, H);
  const [ce, ge] = makeCanvas(W, H);
  ge.fillStyle = '#000';
  ge.fillRect(0, 0, W, H);
  const r = mulberry32(seed);
  const S = BAY_PX;
  const litProb = { hostel: 0.45, ab1: 0.5, ab2: 0.3, lab: 0.6, plain: 0.3, mess: 0.45, shop: 0.5, cabin: 0.6, round: 0.3 }[kind];
  const warm = '#ffd27a';

  for (let fy = 0; fy < TILE_FLOORS; fy++) {
    for (let bx = 0; bx < BAYS; bx++) {
      const x = bx * S;
      const y = fy * S;
      const lit = r() < litProb;
      let wall = '#b8bbbf';
      if (kind === 'hostel') wall = ['#3b6fd0', '#f1d04c', '#e9edf6', '#7ea8e8', '#3b6fd0'][Math.floor(r() * 5)] as string;
      else if (kind === 'ab1') wall = ['#8e8697', '#a0705f', '#cbbba8', '#7f8ea3'][(bx + fy) % 4] as string;
      else if (kind === 'ab2') wall = '#a9503d';
      else if (kind === 'lab') wall = '#e9edef';
      else if (kind === 'mess') wall = '#d9c6a0';
      else if (kind === 'shop') wall = '#e2cfae';
      else if (kind === 'cabin') wall = '#8c4b3c';
      else if (kind === 'round') wall = '#c7c3b8';
      g.fillStyle = wall;
      g.fillRect(x, y, S, S);

      if (kind === 'ab2') {
        for (let yy = 0; yy < S; yy += 8) {
          for (let xx = 0; xx < S; xx += 8) {
            g.fillStyle = ((xx + yy) / 8) % 2 === 0 ? '#8f3f2e' : '#b85a45';
            g.fillRect(x + xx + 1, y + yy + 1, 6, 6);
          }
        }
      }

      if (kind === 'lab') {
        const grad = g.createLinearGradient(x, y, x + S, y + S);
        grad.addColorStop(0, '#1d2a3a');
        grad.addColorStop(1, '#0e1520');
        g.fillStyle = grad;
        g.fillRect(x + 4, y + 4, S - 8, S - 8);
        g.fillStyle = '#c9d2d8';
        g.fillRect(x + S / 2 - 1, y + 4, 2, S - 8);
        if (lit) {
          ge.fillStyle = '#9fc6ff';
          ge.globalAlpha = 0.7;
          ge.fillRect(x + 6, y + 6, S / 2 - 8, S - 12);
          ge.globalAlpha = 1;
        }
        continue;
      }

      let wx = x + 14;
      let wy = y + 14;
      let ww = 36;
      let wh = 32;
      if (kind === 'ab2') {
        wx = x + 22;
        ww = 20;
        wh = 40;
      } else if (kind === 'plain' || kind === 'round') {
        wx = x + 18;
        ww = 28;
        wh = 26;
      }
      g.fillStyle = kind === 'ab2' ? '#e6d2bb' : '#f2efe6';
      g.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
      g.fillStyle = lit ? warm : '#1f2d42';
      g.fillRect(wx, wy, ww, wh);
      g.fillStyle = 'rgba(255,255,255,0.18)';
      g.fillRect(wx, wy, ww, 3);
      if (lit) {
        ge.fillStyle = warm;
        ge.fillRect(wx, wy, ww, wh);
      }
    }
  }
  return { map: toTexture(c), emi: toTexture(ce), tileW: BAYS * BAY_M, tileH: TILE_FLOORS * FLOOR_H };
}

/* ───────────────────────── characters ───────────────────────── */

interface Rig {
  group: THREE.Group;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  torso: THREE.Mesh;
  arms: THREE.Mesh[];
  beam: THREE.Mesh | null;
  shadow: THREE.Mesh;
  alert: boolean;
  yaw: number;
  amp: number;
}

const BODY = {
  torso: new THREE.BoxGeometry(0.5, 0.62, 0.28),
  head: new THREE.SphereGeometry(0.17, 12, 10),
  leg: new THREE.BoxGeometry(0.18, 0.8, 0.2).translate(0, -0.4, 0),
  thigh: new THREE.BoxGeometry(0.2, 0.4, 0.22).translate(0, -0.2, 0),
  shin: new THREE.BoxGeometry(0.15, 0.4, 0.17).translate(0, -0.2, 0),
  arm: new THREE.BoxGeometry(0.12, 0.56, 0.14).translate(0, -0.27, 0),
  cap: new THREE.SphereGeometry(0.185, 12, 6, 0, TAU, 0, Math.PI / 2),
  visor: new THREE.BoxGeometry(0.22, 0.025, 0.14),
  hair: new THREE.SphereGeometry(0.18, 10, 6, 0, TAU, 0, Math.PI / 1.8),
  shadow: new THREE.CircleGeometry(0.6, 14).rotateX(-Math.PI / 2),
  beam: new THREE.ConeGeometry(13, 24, 20, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 12),
};

/* ───────────────────────── engine ───────────────────────── */

const BUBBLE_STYLE =
  'position:absolute;left:0;top:0;display:none;background:#fff;color:#111;border:2px solid #111;border-radius:10px;' +
  'padding:3px 9px;font:700 13px "Segoe UI",system-ui,sans-serif;white-space:nowrap;pointer-events:none;will-change:transform;';

export class Engine3D implements Runner {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(65, 1, 0.2, 900);
  private readonly sim: Sim3D;

  private raf = 0;
  private last = 0;
  private running = false;
  private idleMode = false;
  private time = 0;
  private width = 800;
  private height = 600;

  private input: InputState = { dx: 0, dy: 0, sprint: false };
  private yaw = Math.PI / 2;
  private pitch = 0.38;
  private lookRate = 0;
  private lastLook = -99;
  private fov = 65;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camReady = false;

  private playerRig!: Rig;
  private guardRigs: Rig[] = [];
  private pickupObjs: { sprite: THREE.Sprite; ring: THREE.Mesh }[] = [];
  private boostRing!: THREE.Mesh;
  private lamps: THREE.Vector3[] = [];
  private lightPool: THREE.PointLight[] = [];
  private lightClock = 0;
  private bubbleEls: HTMLDivElement[] = [];
  private miniClock = 0;
  private heights: number[] = [];

  private readonly mats = {
    guardCalm: new THREE.MeshStandardMaterial({ color: '#8fa6bd', roughness: 0.9 }),
    guardAlert: new THREE.MeshStandardMaterial({ color: '#c0392b', roughness: 0.9, emissive: '#5a0d08' }),
    pants: new THREE.MeshStandardMaterial({ color: '#1d2840', roughness: 0.9 }),
    skin: new THREE.MeshStandardMaterial({ color: '#e0b48c', roughness: 0.8 }),
    cap: new THREE.MeshStandardMaterial({ color: '#16203a', roughness: 0.9 }),
    playerShirt: new THREE.MeshStandardMaterial({ color: '#29b6f6', roughness: 0.8, emissive: '#0a3a52' }),
    shorts: new THREE.MeshStandardMaterial({ color: '#e8453c', roughness: 0.8, emissive: '#4a0f0b' }),
    hair: new THREE.MeshStandardMaterial({ color: '#241812', roughness: 1 }),
    beamCalm: new THREE.MeshBasicMaterial({
      color: 0xfff1c4,
      transparent: true,
      opacity: 0.065,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    beamAlert: new THREE.MeshBasicMaterial({
      color: 0xff9a8a,
      transparent: true,
      opacity: 0.11,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    shadow: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false }),
  };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly ui: EngineUi,
    private readonly events: EngineEvents,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;

    this.sim = new Sim3D({
      ...events,
      end: (r) => {
        this.renderFrame();
        this.stop();
        events.end(r);
      },
    });

    this.buildScene();
    this.buildActors();
    this.buildBubbles();
    this.reset();
  }

  /* ───────────────────────── Runner ───────────────────────── */

  reset(): void {
    this.sim.reset();
    this.yaw = Math.PI / 2;
    this.pitch = 0.38;
    this.camReady = false;
    this.pickupObjs.forEach((o) => {
      o.sprite.visible = true;
      o.ring.visible = true;
    });
    this.syncActors(0);
    this.updateCamera(1);
    this.renderFrame();
  }

  run(): void {
    this.idleMode = false;
    this.start();
  }

  idle(): void {
    this.idleMode = true;
    this.start();
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  destroy(): void {
    this.stop();
    this.renderer.dispose();
    this.ui.bubbles.replaceChildren();
  }

  setInput(input: InputState): void {
    this.input = input;
  }

  /** Camera orbit from mouse/touch drag (radians). */
  look(dyaw: number, dpitch: number): void {
    this.yaw += dyaw;
    this.pitch = clamp(this.pitch + dpitch, 0.12, 0.95);
    this.lastLook = this.time;
  }

  setLookRate(rate: number): void {
    this.lookRate = rate;
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    if (!this.running) this.renderFrame();
  }

  private start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /* ───────────────────────── loop ───────────────────────── */

  private frame(now: number): void {
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;

    if (this.idleMode) {
      this.yaw += dt * 0.1;
    } else {
      this.stepGame(dt);
    }
    this.syncActors(dt);
    this.updateCamera(dt);
    this.updateLights(dt);
    this.renderFrame();
    if (this.running) this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  private stepGame(dt: number): void {
    const { dx, dy, sprint } = this.input;
    const fx = -Math.sin(this.yaw);
    const fy = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const ry = -Math.sin(this.yaw);
    this.sim.update(dt, { wx: rx * dx + fx * -dy, wy: ry * dx + fy * -dy, sprint });

    if (this.lookRate) {
      this.yaw += this.lookRate * dt;
      this.lastLook = this.time;
    }
    const p = this.sim.player;
    if (dy < -0.3 && p.moving && this.time - this.lastLook > 0.8) {
      const target = Math.atan2(-Math.cos(p.face), -Math.sin(p.face));
      let diff = target - this.yaw;
      while (diff > Math.PI) diff -= TAU;
      while (diff < -Math.PI) diff += TAU;
      this.yaw += diff * Math.min(1, dt * 1.3);
    }
  }

  private renderFrame(): void {
    this.renderer.render(this.scene, this.camera);
    this.updateBubbles();
    this.ui.flash.style.opacity = String(clamp(this.sim.flash * 1.6, 0, 0.6));
    this.miniClock -= 1;
    if (this.miniClock <= 0) {
      this.miniClock = 4;
      this.drawMini();
    }
  }

  /* ───────────────────────── camera ───────────────────────── */

  private blocked(x: number, y: number, z: number): boolean {
    if (y < 0.5) return true;
    for (let i = 0; i < BUILDINGS3.length; i++) {
      const b = BUILDINGS3[i] as Building3;
      if (y < (this.heights[i] as number) + 0.3 && x > b.x - 0.5 && x < b.x + b.w + 0.5 && z > b.y - 0.5 && z < b.y + b.h + 0.5) {
        return true;
      }
    }
    return false;
  }

  private updateCamera(dt: number): void {
    const p = this.sim.player;
    const tx = p.x;
    const ty = 1.45;
    const tz = p.y;
    const cp = Math.cos(this.pitch);
    const dirX = Math.sin(this.yaw) * cp;
    const dirY = Math.sin(this.pitch);
    const dirZ = Math.cos(this.yaw) * cp;

    let dist = 7.4;
    while (dist > 1.4 && this.blocked(tx + dirX * dist, ty + dirY * dist, tz + dirZ * dist)) dist -= 0.7;
    const want = new THREE.Vector3(tx + dirX * dist, ty + dirY * dist, tz + dirZ * dist);
    const look = new THREE.Vector3(tx, 1.3, tz);

    if (!this.camReady) {
      this.camPos.copy(want);
      this.camLook.copy(look);
      this.camReady = true;
    } else {
      const k = 1 - Math.exp(-dt * 12);
      this.camPos.lerp(want, k);
      this.camLook.lerp(look, k);
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    const wantFov = p.sprinting ? 72 : 65;
    this.fov += (wantFov - this.fov) * Math.min(1, dt * 4);
    if (Math.abs(this.camera.fov - this.fov) > 0.05) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /* ───────────────────────── actors ───────────────────────── */

  private syncActors(dt: number): void {
    const s = this.sim;
    const p = s.player;

    const pr = this.playerRig;
    pr.group.position.set(p.x, 0, p.y);
    this.faceRig(pr, Math.atan2(Math.cos(p.face), Math.sin(p.face)), dt, 14);
    this.animateRig(pr, p.moving, p.swing, p.sprinting, dt);
    pr.group.visible = !(s.invuln > 0 && Math.floor(this.time * 12) % 2 === 0);
    this.boostRing.visible = s.boost > 0;
    this.boostRing.position.set(p.x, 0.08, p.y);
    this.boostRing.rotation.z = this.time * 3;

    for (let i = 0; i < s.guards.length; i++) {
      const g = s.guards[i] as SimGuard;
      const rig = this.guardRigs[i] as Rig;
      const near = Math.abs(g.x - p.x) < 170 && Math.abs(g.y - p.y) < 170;
      rig.group.visible = near;
      if (!near) continue;
      rig.group.position.set(g.x, 0, g.y);
      this.faceRig(rig, Math.atan2(Math.cos(g.heading), Math.sin(g.heading)), dt, 10);
      this.animateRig(rig, g.moving, g.swing, g.state === 'chase', dt);
      const alert = g.state === 'chase';
      if (alert !== rig.alert) {
        rig.alert = alert;
        rig.torso.material = alert ? this.mats.guardAlert : this.mats.guardCalm;
        rig.arms.forEach((a) => (a.material = alert ? this.mats.guardAlert : this.mats.guardCalm));
        if (rig.beam) rig.beam.material = alert ? this.mats.beamAlert : this.mats.beamCalm;
      }
      if (rig.beam) rig.beam.visible = g.stun <= 0;
      rig.group.rotation.z = g.stun > 0 ? Math.sin(this.time * 18) * 0.06 : 0;
    }

    const bob = Math.sin(this.time * 4);
    this.pickupObjs.forEach((o, i) => {
      const pk = s.pickups[i];
      const alive = !!pk && pk.alive;
      o.sprite.visible = alive;
      o.ring.visible = alive;
      if (pk && alive) {
        o.sprite.position.set(pk.x, 1.5 + bob * 0.15, pk.y);
        o.ring.position.set(pk.x, 0.06, pk.y);
        o.ring.rotation.z = this.time * 2;
      }
    });
  }

  private faceRig(rig: Rig, target: number, dt: number, rate: number): void {
    let diff = target - rig.yaw;
    while (diff > Math.PI) diff -= TAU;
    while (diff < -Math.PI) diff += TAU;
    rig.yaw += dt === 0 ? diff : diff * Math.min(1, dt * rate);
    rig.group.rotation.y = rig.yaw;
  }

  private animateRig(rig: Rig, moving: boolean, swing: number, fast: boolean, dt: number): void {
    rig.amp += ((moving ? 1 : 0) - rig.amp) * Math.min(1, dt === 0 ? 1 : dt * 12);
    const a = Math.sin(swing) * 0.85 * rig.amp;
    rig.legL.rotation.x = a;
    rig.legR.rotation.x = -a;
    rig.armL.rotation.x = -a * 0.9;
    rig.armR.rotation.x = a * 0.9;
    rig.torso.parent!.rotation.x = fast && moving ? 0.22 : 0.04 * rig.amp;
    rig.torso.parent!.position.y = Math.abs(Math.sin(swing)) * 0.06 * rig.amp;
  }

  private buildPerson(kind: 'player' | 'guard'): Rig {
    const m = this.mats;
    const group = new THREE.Group();
    const body = new THREE.Group();
    group.add(body);

    const shirt = kind === 'player' ? m.playerShirt : m.guardCalm;
    const torso = new THREE.Mesh(BODY.torso, shirt);
    torso.position.y = 1.12;
    body.add(torso);
    const head = new THREE.Mesh(BODY.head, m.skin);
    head.position.y = 1.6;
    body.add(head);

    if (kind === 'guard') {
      const cap = new THREE.Mesh(BODY.cap, m.cap);
      cap.position.y = 1.62;
      body.add(cap);
      const visor = new THREE.Mesh(BODY.visor, m.cap);
      visor.position.set(0, 1.64, 0.17);
      body.add(visor);
    } else {
      const hair = new THREE.Mesh(BODY.hair, m.hair);
      hair.position.y = 1.62;
      body.add(hair);
    }

    const legL = new THREE.Group();
    const legR = new THREE.Group();
    legL.position.set(-0.12, 0.82, 0);
    legR.position.set(0.12, 0.82, 0);
    if (kind === 'player') {
      for (const leg of [legL, legR]) {
        const thigh = new THREE.Mesh(BODY.thigh, m.shorts);
        const shin = new THREE.Mesh(BODY.shin, m.skin);
        shin.position.y = -0.4;
        leg.add(thigh, shin);
      }
    } else {
      legL.add(new THREE.Mesh(BODY.leg, m.pants));
      legR.add(new THREE.Mesh(BODY.leg, m.pants));
    }
    body.add(legL, legR);

    const armL = new THREE.Group();
    const armR = new THREE.Group();
    armL.position.set(-0.32, 1.38, 0);
    armR.position.set(0.32, 1.38, 0);
    const a1 = new THREE.Mesh(BODY.arm, shirt);
    const a2 = new THREE.Mesh(BODY.arm, shirt);
    armL.add(a1);
    armR.add(a2);
    body.add(armL, armR);

    const shadow = new THREE.Mesh(BODY.shadow, m.shadow);
    shadow.position.y = 0.04;
    group.add(shadow);

    let beam: THREE.Mesh | null = null;
    if (kind === 'guard') {
      beam = new THREE.Mesh(BODY.beam, m.beamCalm);
      beam.position.set(0, 1.25, 0.3);
      beam.rotation.x = 0.1;
      beam.renderOrder = 2;
      group.add(beam);
    }
    this.scene.add(group);
    return { group, legL, legR, armL, armR, torso, arms: [a1, a2], beam, shadow, alert: false, yaw: 0, amp: 0 };
  }

  private buildActors(): void {
    this.playerRig = this.buildPerson('player');
    for (let i = 0; i < this.sim.guards.length; i++) this.guardRigs.push(this.buildPerson('guard'));

    const mk = (emoji: string, color: string) => {
      const [c, g] = makeCanvas(128, 128);
      g.fillStyle = color;
      g.beginPath();
      g.arc(64, 64, 58, 0, TAU);
      g.fill();
      g.lineWidth = 7;
      g.strokeStyle = '#fff';
      g.stroke();
      g.font = '64px "Segoe UI Emoji","Apple Color Emoji",sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(emoji, 64, 70);
      return toTexture(c, false);
    };
    const cycleTex = mk('🚲', '#18a999');
    const idTex = mk('🪪', '#3a7bd5');
    const ringGeo = new THREE.RingGeometry(0.9, 1.15, 28).rotateX(-Math.PI / 2);
    for (const pk of this.sim.pickups) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: pk.kind === 'cycle' ? cycleTex : idTex }));
      sprite.scale.set(1.6, 1.6, 1);
      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color: pk.kind === 'cycle' ? 0x3ff0d8 : 0x7fb4ff, transparent: true, opacity: 0.8 }),
      );
      this.scene.add(sprite, ring);
      this.pickupObjs.push({ sprite, ring });
    }

    this.boostRing = new THREE.Mesh(
      new THREE.RingGeometry(0.8, 1.0, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x3ff0d8, transparent: true, opacity: 0.85 }),
    );
    this.scene.add(this.boostRing);
  }

  /* ───────────────────────── speech bubbles ───────────────────────── */

  private buildBubbles(): void {
    for (let i = 0; i < 9; i++) {
      const el = document.createElement('div');
      el.style.cssText = BUBBLE_STYLE;
      this.ui.bubbles.appendChild(el);
      this.bubbleEls.push(el);
    }
  }

  private readonly tmp = new THREE.Vector3();

  private updateBubbles(): void {
    const p = this.sim.player;
    const talking = this.sim.guards
      .filter((g) => g.bubbleT > 0 && Math.abs(g.x - p.x) < 60 && Math.abs(g.y - p.y) < 60)
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))
      .slice(0, this.bubbleEls.length);
    this.bubbleEls.forEach((el, i) => {
      const g = talking[i];
      if (!g) {
        el.style.display = 'none';
        return;
      }
      this.tmp.set(g.x, 2.35, g.y).project(this.camera);
      if (this.tmp.z > 1 || this.tmp.z < -1) {
        el.style.display = 'none';
        return;
      }
      const x = (this.tmp.x * 0.5 + 0.5) * this.width;
      const y = (-this.tmp.y * 0.5 + 0.5) * this.height;
      if (el.textContent !== g.bubble) el.textContent = g.bubble;
      el.style.display = 'block';
      el.style.opacity = String(clamp(g.bubbleT / 0.4, 0, 1));
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    });
  }

  /* ───────────────────────── minimap ───────────────────────── */

  private drawMini(): void {
    const c = this.ui.mini;
    const g = c.getContext('2d');
    if (!g) return;
    const W = c.width;
    const H = c.height;
    const k = Math.min((W - 6) / (WORLD3.maxX - WORLD3.minX), (H - 6) / (WORLD3.maxY - WORLD3.minY));
    const ox = 3 - WORLD3.minX * k;
    const oy = 3 - WORLD3.minY * k;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(14,28,20,0.88)';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#3d5f35';
    g.fillRect(ox + WORLD3.minX * k, oy + WORLD3.minY * k, (WORLD3.maxX - WORLD3.minX) * k, (WORLD3.maxY - WORLD3.minY) * k);
    g.fillStyle = '#8b8e90';
    for (const r of ROADS3) if (r.kind === 'road') g.fillRect(ox + r.x * k, oy + r.y * k, Math.max(1.5, r.w * k), Math.max(1.5, r.h * k));
    g.fillStyle = '#d4d7da';
    for (const b of BUILDINGS3) g.fillRect(ox + b.x * k, oy + b.y * k, b.w * k, b.h * k);
    g.fillStyle = '#3ddc84';
    g.fillRect(ox + (GATE3.x - 6) * k, oy + (GATE3.y - 2) * k, 12 * k, 4);
    for (const gd of this.sim.guards) {
      g.fillStyle = gd.state === 'chase' ? '#ff3b30' : gd.state === 'search' ? '#ff9f0a' : '#ffd60a';
      g.fillRect(ox + gd.x * k - 1, oy + gd.y * k - 1, 2.4, 2.4);
    }
    const p = this.sim.player;
    const px = ox + p.x * k;
    const py = oy + p.y * k;
    g.fillStyle = 'rgba(41,182,246,0.35)';
    g.beginPath();
    g.moveTo(px, py);
    const a = Math.atan2(-Math.cos(this.yaw), -Math.sin(this.yaw));
    g.arc(px, py, 16, a - 0.6, a + 0.6);
    g.closePath();
    g.fill();
    g.fillStyle = '#29b6f6';
    g.strokeStyle = '#fff';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(px, py, 3.4, 0, TAU);
    g.fill();
    g.stroke();
  }

  /* ───────────────────────── lights ───────────────────────── */

  private updateLights(dt: number): void {
    this.lightClock -= dt;
    if (this.lightClock > 0) return;
    this.lightClock = 0.35;
    const p = this.sim.player;
    const sorted = this.lamps
      .map((v) => ({ v, d: (v.x - p.x) ** 2 + (v.z - p.y) ** 2 }))
      .sort((a, b) => a.d - b.d)
      .slice(0, this.lightPool.length);
    this.lightPool.forEach((l, i) => {
      const s = sorted[i];
      if (s) {
        l.position.copy(s.v);
        l.visible = true;
      } else {
        l.visible = false;
      }
    });
  }

  /* ───────────────────────── world ───────────────────────── */

  private buildScene(): void {
    const sc = this.scene;
    const night = new THREE.Color(0x070d1e);
    sc.background = night;
    sc.fog = new THREE.FogExp2(0x0a1226, 0.0062);

    sc.add(new THREE.HemisphereLight(0x6b7fc4, 0x2a2418, 0.95));
    const moon = new THREE.DirectionalLight(0x9db4ff, 0.8);
    moon.position.set(-120, 200, 80);
    sc.add(moon);

    for (let i = 0; i < 8; i++) {
      const l = new THREE.PointLight(0xffe2a8, 520, 46, 2);
      this.lightPool.push(l);
      sc.add(l);
    }

    this.buildSky();
    this.buildGround();
    this.buildBuildings();
    this.buildFurniture();
    this.buildGate();
    this.buildPlants();
  }

  private buildSky(): void {
    const r = mulberry32(5);
    const pos = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i++) {
      const th = r() * TAU;
      const ph = Math.acos(0.15 + r() * 0.85);
      const R = 820;
      pos[i * 3] = R * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = R * Math.cos(ph);
      pos[i * 3 + 2] = R * Math.sin(ph) * Math.sin(th);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xcfd8ff, size: 2.2, sizeAttenuation: false, fog: false })));

    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xbcd0ff, fog: false, depthWrite: false }));
    moon.position.set(-400, 520, 300);
    moon.scale.set(160, 160, 1);
    this.scene.add(moon);
  }

  private buildGround(): void {
    const sc = this.scene;
    const dirt = noiseTexture('#6b5a46', ['#5a4a38', '#7d6a53', '#4e4030', '#8a7860'], 2600, 3);
    dirt.repeat.set(140, 100);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1700, 1200).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: dirt, roughness: 1 }),
    );
    ground.position.set(70, 0, -90);
    sc.add(ground);

    const grass = noiseTexture('#3f6a34', ['#2f5a2a', '#4f7d3d', '#355f2f', '#5a8a45'], 2600, 4);
    for (const l of LAWNS) {
      const t = grass.clone();
      t.needsUpdate = true;
      t.repeat.set(l.w / 6, l.h / 6);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(l.w, l.h).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: t, roughness: 1 }));
      m.position.set(l.x + l.w / 2, 0.04, l.y + l.h / 2);
      sc.add(m);
    }

    const concrete = concreteTexture();
    const kerb = kerbTexture();
    for (const r of ROADS3) {
      const t = concrete.clone();
      t.needsUpdate = true;
      t.repeat.set(r.w / 7, r.h / 7);
      const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, color: r.kind === 'pad' ? 0xcfcdc4 : 0xffffff });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.h).rotateX(-Math.PI / 2), mat);
      m.position.set(r.x + r.w / 2, r.kind === 'pad' ? 0.06 : 0.05, r.y + r.h / 2);
      sc.add(m);

      if (r.kind === 'road' && Math.max(r.w, r.h) > 60) {
        const horizontal = r.w > r.h;
        const len = horizontal ? r.w : r.h;
        for (const side of [0, 1]) {
          const kt = kerb.clone();
          kt.needsUpdate = true;
          kt.repeat.set(len / 1.6, 1);
          const km = new THREE.Mesh(
            new THREE.BoxGeometry(horizontal ? len : 0.45, 0.22, horizontal ? 0.45 : len),
            new THREE.MeshStandardMaterial({ map: kt, roughness: 0.9 }),
          );
          if (horizontal) km.position.set(r.x + len / 2, 0.11, side ? r.y + r.h + 0.22 : r.y - 0.22);
          else {
            km.position.set(side ? r.x + r.w + 0.22 : r.x - 0.22, 0.11, r.y + len / 2);
            kt.rotation = Math.PI / 2;
          }
          sc.add(km);
        }
      }
    }

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x8b8e90, roughness: 1 });
    for (const w of WALLS3) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w.w, 3, w.h), wallMat);
      m.position.set(w.x + w.w / 2, 1.5, w.y + w.h / 2);
      sc.add(m);
    }
  }

  private facadeMaterial(f: Facade, wM: number, hM: number): THREE.MeshStandardMaterial {
    const map = f.map.clone();
    map.needsUpdate = true;
    map.repeat.set(wM / f.tileW, hM / f.tileH);
    const emi = f.emi.clone();
    emi.needsUpdate = true;
    emi.repeat.copy(map.repeat);
    return new THREE.MeshStandardMaterial({ map, emissiveMap: emi, emissive: 0xffffff, emissiveIntensity: 1.25, roughness: 0.85, metalness: 0.04 });
  }

  private buildBuildings(): void {
    const sc = this.scene;
    const facades = new Map<Kind3, Facade>();
    let seed = 100;
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 1 });
    const labelled = new Set<string>();

    for (const b of BUILDINGS3) {
      let f = facades.get(b.kind);
      if (!f) {
        f = makeFacade(b.kind, (seed += 17));
        facades.set(b.kind, f);
      }
      const h = b.floors * FLOOR_H + (b.kind === 'shop' || b.kind === 'cabin' ? 0 : 0.4);
      this.heights.push(h);
      const mats = [
        this.facadeMaterial(f, b.h, h),
        this.facadeMaterial(f, b.h, h),
        roofMat,
        roofMat,
        this.facadeMaterial(f, b.w, h),
        this.facadeMaterial(f, b.w, h),
      ];
      let mesh: THREE.Mesh;
      if (b.kind === 'round') {
        const geo = new THREE.CylinderGeometry(22, 22, h, 8, 1).rotateY(Math.PI / 8);
        mesh = new THREE.Mesh(geo, [this.facadeMaterial(f, 140, h), roofMat, roofMat]);
      } else {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, h, b.h), mats);
      }
      mesh.position.set(b.cx, h / 2, b.cy);
      sc.add(mesh);

      if (b.kind === 'cabin' || b.kind === 'shop' || b.kind === 'mess') {
        const roof = new THREE.Mesh(
          new THREE.BoxGeometry(b.w + 1.2, 0.35, b.h + 1.2),
          new THREE.MeshStandardMaterial({ color: b.kind === 'shop' ? 0xb02a2a : 0x8b2f2a, roughness: 0.9 }),
        );
        roof.position.set(b.cx, h + 0.17, b.cy);
        sc.add(roof);
      }

      const labelKey = b.kind === 'hostel' ? 'Boys Hostel' : b.label;
      if (!labelled.has(labelKey) && b.kind !== 'cabin') {
        labelled.add(labelKey);
        const isHostel = b.kind === 'hostel';
        const tex = textTexture(labelKey, 512, 96, '700 52px "Segoe UI",system-ui,sans-serif', '#ffffff', 'rgba(0,0,0,0.0)');
        const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
        spr.scale.set(26, 4.9, 1);
        const at = isHostel ? { x: 300, z: -128 } : b.kind === 'ab1' ? { x: -150, z: -250 } : b.kind === 'ab2' ? { x: 0, z: 0 } : { x: b.cx, z: b.cy };
        spr.position.set(at.x, h + 5, at.z);
        sc.add(spr);
      }
    }

    // walk-through entrances: floors above bridge the opening, warm light inside, ENTRY signs outside
    const warm = new THREE.MeshBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.55, toneMapped: false });
    for (const e of ENTRIES3) {
      let f = facades.get(e.kind);
      if (!f) {
        f = makeFacade(e.kind, (seed += 17));
        facades.set(e.kind, f);
      }
      const total = e.floors * FLOOR_H + 0.4;
      const low = 3.9;
      const bh = total - low;
      const ew = e.axis === 'z' ? e.w : e.d;
      const ed = e.axis === 'z' ? e.d : e.w;
      const along = e.axis === 'z' ? e.w : e.d;
      const lintelMats = [
        this.facadeMaterial(f, ed, bh),
        this.facadeMaterial(f, ed, bh),
        roofMat,
        roofMat,
        this.facadeMaterial(f, ew, bh),
        this.facadeMaterial(f, ew, bh),
      ];
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(ew, bh, ed), lintelMats);
      lintel.position.set(e.cx, low + bh / 2, e.cy);
      sc.add(lintel);

      const glow = new THREE.Mesh(new THREE.PlaneGeometry(ew - 0.6, ed - 0.6).rotateX(-Math.PI / 2), warm);
      glow.position.set(e.cx, 0.09, e.cy);
      sc.add(glow);
      const ceil = new THREE.Mesh(new THREE.PlaneGeometry(ew - 0.4, ed - 0.4).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff0cf, toneMapped: false }));
      ceil.position.set(e.cx, low - 0.02, e.cy);
      sc.add(ceil);

      const signTex = textTexture('ENTRY', 256, 64, '800 40px "Segoe UI",system-ui,sans-serif', '#0d2a14', '#7dffa8');
      for (const side of [-1, 1]) {
        const sg = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.9), new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false }));
        if (e.axis === 'z') {
          sg.position.set(e.cx, low + 0.8, e.cy + side * (e.d / 2 + 0.05));
          sg.rotation.y = side > 0 ? 0 : Math.PI;
        } else {
          sg.position.set(e.cx + side * (e.d / 2 + 0.05), low + 0.8, e.cy);
          sg.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        }
        sc.add(sg);
      }
      void along;
    }

    // AB1 portico, columns and the glowing VIT sign (west face, as in the night photo)
    const white = new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.8, emissive: 0x3a3830 });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(14, 0.7, 14), white);
    canopy.position.set(-196, 4.6, -250);
    sc.add(canopy);
    for (const dz of [-5.5, -1.8, 1.8, 5.5]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 4.4, 10), white);
      col.position.set(-201.5, 2.2, -250 + dz);
      sc.add(col);
    }
    const towerH = 6 * FLOOR_H + 3.6;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(3, towerH, 16), white);
    tower.position.set(-189.5, towerH / 2, -250);
    sc.add(tower);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 3.6),
      new THREE.MeshBasicMaterial({ map: textTexture('VIT', 512, 160, '800 120px "Segoe UI",system-ui,sans-serif', '#1b2a55', '#ffffff'), toneMapped: false }),
    );
    sign.position.set(-191.1, towerH + 2.2, -250);
    sign.rotation.y = -Math.PI / 2;
    sc.add(sign);
    const signGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }));
    signGlow.scale.set(30, 16, 1);
    signGlow.position.set(-194, towerH + 2.2, -250);
    sc.add(signGlow);
  }

  private buildFurniture(): void {
    const sc = this.scene;
    const pts: THREE.Vector3[] = [];
    const add = (x: number, z: number) => pts.push(new THREE.Vector3(x, 8, z));
    for (let x = -290, i = 0; x <= 550; x += 26, i++) add(x, i % 2 ? -50 : -70);
    for (let z = -370, i = 0; z <= -70; z += 26, i++) add(i % 2 ? -239 : -261, z);
    for (let x = -365, i = 0; x <= -270; x += 24, i++) add(x, i % 2 ? -238 : -262);
    for (let x = -240, i = 0; x <= -70; x += 28, i++) add(x, i % 2 ? -192 : -206);
    for (let x = 190; x <= 420; x += 28) add(x, -131);
    for (let x = 190; x <= 420; x += 28) add(x, -122);
    add(-80, -102);
    add(-30, -20);
    add(30, -20);
    add(310, 22);
    add(350, 22);
    add(-262, -372);
    add(-238, -372);
    add(-232, -345);
    this.lamps = pts;

    const poleGeo = new THREE.CylinderGeometry(0.1, 0.14, 8, 6).translate(0, 4, 0);
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.6, metalness: 0.5 }), pts.length);
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.42, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff1c9, toneMapped: false }), pts.length);
    const m = new THREE.Matrix4();
    const glowPos = new Float32Array(pts.length * 3);
    pts.forEach((p, i) => {
      m.makeTranslation(p.x, 0, p.z);
      poles.setMatrixAt(i, m);
      m.makeTranslation(p.x, 8.1, p.z);
      heads.setMatrixAt(i, m);
      glowPos.set([p.x, 8.1, p.z], i * 3);
    });
    sc.add(poles, heads);
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.BufferAttribute(glowPos, 3));
    sc.add(
      new THREE.Points(
        gg,
        new THREE.PointsMaterial({
          map: glowTexture(),
          size: 14,
          sizeAttenuation: true,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          color: 0xffe7b3,
        }),
      ),
    );
  }

  private buildGate(): void {
    const sc = this.scene;
    const stone = new THREE.MeshStandardMaterial({ color: 0xcfc9bd, roughness: 0.85, emissive: 0x2a2822 });
    for (const dx of [-8, 8]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(3, 6.5, 3), stone);
      pillar.position.set(GATE3.x + dx, 3.25, -390);
      sc.add(pillar);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(19, 1.1, 3), stone);
    beam.position.set(GATE3.x, 7, -390);
    sc.add(beam);
    const gateSign = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 1.6),
      new THREE.MeshBasicMaterial({ map: textTexture('MAIN GATE → FREEDOM', 1024, 120, '800 70px "Segoe UI",system-ui,sans-serif', '#102a14', '#ffd23f'), toneMapped: false }),
    );
    gateSign.position.set(GATE3.x, 7, -388.4);
    sc.add(gateSign);

    // the "VIT BHOPAL" sign on its lawn (night photo)
    const base = new THREE.Mesh(new THREE.BoxGeometry(17, 0.5, 2), new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.8, emissive: 0x303030 }));
    base.position.set(-228, 0.3, -352);
    sc.add(base);
    const letters = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 3.4),
      new THREE.MeshStandardMaterial({
        map: textTexture('VIT BHOPAL', 1024, 220, '800 150px "Segoe UI",system-ui,sans-serif', '#c78a2c'),
        transparent: true,
        alphaTest: 0.35,
        emissive: 0x5a3a10,
        roughness: 0.7,
        side: THREE.DoubleSide,
      }),
    );
    letters.position.set(-228, 2.2, -351.9);
    sc.add(letters);

    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.2, 160, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x3ddc84, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }),
    );
    beacon.position.set(GATE3.x, 80, -394);
    sc.add(beacon);
  }

  private buildPlants(): void {
    const sc = this.scene;
    const r = mulberry32(42);
    const blocked = [
      ...BUILDINGS3.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h })),
      ...ROADS3,
      ...LAWNS,
      { x: -260, y: -380, w: 100, h: 60 },
    ];
    const trees: { x: number; z: number; s: number }[] = [];
    let tries = 0;
    while (trees.length < 150 && tries < 4000) {
      tries++;
      const x = WORLD3.minX + 10 + r() * (WORLD3.maxX - WORLD3.minX - 20);
      const z = WORLD3.minY + 10 + r() * (WORLD3.maxY - WORLD3.minY - 20);
      if (blocked.some((b) => inside(x, z, b, 6))) continue;
      if (Math.hypot(x - START3.x, z - START3.y) < 8) continue;
      trees.push({ x, z, s: 0.8 + r() * 0.9 });
    }
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.28, 3, 6).translate(0, 1.5, 0), new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 }), trees.length);
    const crown = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshStandardMaterial({ color: 0x2f6a38, roughness: 1 }), trees.length);
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    trees.forEach((t, i) => {
      m.makeScale(t.s, t.s, t.s).setPosition(t.x, 0, t.z);
      trunk.setMatrixAt(i, m);
      m.makeScale(2.2 * t.s, 2 * t.s, 2.2 * t.s).setPosition(t.x, 3.8 * t.s, t.z);
      crown.setMatrixAt(i, m);
      crown.setColorAt(i, col.setHSL(0.3 + r() * 0.06, 0.45, 0.22 + r() * 0.1));
    });
    sc.add(trunk, crown);

    const hedges: { x: number; z: number }[] = [];
    for (const b of BUILDINGS3) {
      if (b.kind === 'cabin' || b.kind === 'round') continue;
      for (let x = b.x + 2; x < b.x + b.w - 1; x += 3.2) hedges.push({ x, z: b.y + b.h + 1.3 });
    }
    const hedge = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 5), new THREE.MeshStandardMaterial({ color: 0x8a3340, roughness: 1 }), hedges.length);
    hedges.forEach((h, i) => {
      m.makeScale(1.7, 0.75, 1.1).setPosition(h.x, 0.6, h.z);
      hedge.setMatrixAt(i, m);
      hedge.setColorAt(i, col.setHSL(r() > 0.3 ? 0.97 : 0.33, 0.45, 0.28));
    });
    sc.add(hedge);
  }
}
