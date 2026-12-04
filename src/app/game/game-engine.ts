import {
  BUILDINGS,
  Building,
  COURT,
  GATE,
  OBSTACLES,
  PAVEMENTS,
  PICKUPS,
  PLAYER_START,
  RACKS,
  Rect,
  ROADS,
  SOLIDS,
  WORLD,
  ZONES,
  Zone,
} from './campus-map';
import { EngineEvents, GameResult, HudSnapshot, InputState } from './game-types';

type GuardState = 'patrol' | 'search' | 'chase';

interface Guard {
  x: number;
  y: number;
  r: number;
  zone: number;
  state: GuardState;
  tx: number;
  ty: number;
  wait: number;
  speed: number;
  heading: number;
  seeing: boolean;
  losTimer: number;
  sinceSeen: number;
  lastX: number;
  lastY: number;
  shoutAt: number;
  bubble: string;
  bubbleT: number;
  stun: number;
  stuck: number;
  side: number;
  sideT: number;
  swing: number;
  alertDelay: number;
  fast: boolean;
  moving: boolean;
}

interface Pickup {
  kind: 'cycle' | 'id';
  x: number;
  y: number;
  alive: boolean;
}

const TAU = Math.PI * 2;
const PLAYER_R = 11;
const GUARD_R = 11;
const WALK = 200;
const SPRINT = 288;
const GRACE = 2.5;
const MAX_WARNINGS = 3;
const BOOST_TIME = 6;
const MAX_BUBBLES = 9;

const SHORTS_LINES = [
  'Why are you wearing shorts?!',
  'Shorts?! Not allowed!',
  'Oye! Shorts kyun pehne hain?!',
  'Dress code violation – SHORTS!',
  'Where are your trousers?!',
  'Stop! Those are shorts!',
];
const ID_LINES = [
  'Where is your ID?!',
  'ID card kahan hai?!',
  'Show your ID right now!',
  'No ID, no entry! Stop!',
  'Where is your ID card?!',
  'ID dikhao, ID!',
];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)] as T;

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pushes a circle out of every rectangle it overlaps. Returns true if anything was hit. */
function pushOut(p: { x: number; y: number }, r: number, rects: readonly Rect[]): boolean {
  let hit = false;
  for (const q of rects) {
    if (p.x + r < q.x || p.x - r > q.x + q.w || p.y + r < q.y || p.y - r > q.y + q.h) continue;
    const cx = clamp(p.x, q.x, q.x + q.w);
    const cy = clamp(p.y, q.y, q.y + q.h);
    const dx = p.x - cx;
    const dy = p.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= r * r) continue;
    hit = true;
    if (d2 > 1e-6) {
      const d = Math.sqrt(d2);
      const k = (r - d) / d;
      p.x += dx * k;
      p.y += dy * k;
    } else {
      const l = p.x - q.x;
      const rt = q.x + q.w - p.x;
      const t = p.y - q.y;
      const b = q.y + q.h - p.y;
      const m = Math.min(l, rt, t, b);
      if (m === l) p.x = q.x - r;
      else if (m === rt) p.x = q.x + q.w + r;
      else if (m === t) p.y = q.y - r;
      else p.y = q.y + q.h + r;
    }
  }
  return hit;
}

function segHitsRect(x1: number, y1: number, x2: number, y2: number, q: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const checks: [number, number][] = [
    [-dx, x1 - q.x],
    [dx, q.x + q.w - x1],
    [-dy, y1 - q.y],
    [dy, q.y + q.h - y1],
  ];
  for (const [p, qq] of checks) {
    if (p === 0) {
      if (qq < 0) return false;
    } else {
      const t = qq / p;
      if (p < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return true;
}

function inside(x: number, y: number, q: Rect, pad = 0): boolean {
  return x >= q.x - pad && x <= q.x + q.w + pad && y >= q.y - pad && y <= q.y + q.h + pad;
}

export class GameEngine {
  private readonly ctx: CanvasRenderingContext2D;
  private raf = 0;
  private last = 0;
  private running = false;
  private width = 800;
  private height = 600;
  private dpr = 1;

  private input: InputState = { dx: 0, dy: 0, sprint: false };
  private guards: Guard[] = [];
  private pickups: Pickup[] = [];
  private bushes: { x: number; y: number; r: number; shade: number }[] = [];
  private patches: { x: number; y: number; r: number; shade: number }[] = [];

  private player = { x: PLAYER_START.x, y: PLAYER_START.y, face: 0, swing: 0, moving: false };
  private stamina = 100;
  private exhausted = false;
  private boost = 0;
  private warnings = 0;
  private shields = 0;
  private invuln = 0;
  private elapsed = 0;
  private peakChasers = 0;
  private currentZone: Zone | null = null;
  private hudClock = 0;
  private voiceClock = 0;
  private logClock = 0;
  private flash = 0;
  private finished = false;
  private time = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly events: EngineEvents,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.buildDecor();
    this.reset();
  }

  /* ───────────────────────── lifecycle ───────────────────────── */

  reset(): void {
    this.player = { x: PLAYER_START.x, y: PLAYER_START.y, face: 0, swing: 0, moving: false };
    this.stamina = 100;
    this.exhausted = false;
    this.boost = 0;
    this.warnings = 0;
    this.shields = 0;
    this.invuln = 0;
    this.elapsed = 0;
    this.peakChasers = 0;
    this.currentZone = null;
    this.finished = false;
    this.flash = 0;
    this.pickups = PICKUPS.map((p) => ({ ...p, alive: true }));
    this.spawnGuards();
    this.emitHud();
    this.draw();
  }

  run(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  destroy(): void {
    this.stop();
  }

  setInput(input: InputState): void {
    this.input = input;
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.dpr = dpr;
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    if (!this.running) this.draw();
  }

  /* ───────────────────────── setup ───────────────────────── */

  private buildDecor(): void {
    const rnd = mulberry32(20260);
    for (let i = 0; i < 90; i++) {
      this.patches.push({
        x: rnd() * WORLD.w,
        y: rnd() * WORLD.h,
        r: 60 + rnd() * 140,
        shade: rnd(),
      });
    }
    const blocked: Rect[] = [...BUILDINGS, ...ROADS, ...PAVEMENTS, COURT, ...ZONES];
    let tries = 0;
    while (this.bushes.length < 170 && tries < 3000) {
      tries++;
      const x = rnd() * WORLD.w;
      const y = rnd() * WORLD.h;
      if (blocked.some((b) => inside(x, y, b, 26))) continue;
      this.bushes.push({ x, y, r: 10 + rnd() * 14, shade: rnd() });
    }
  }

  private spawnGuards(): void {
    this.guards = [];
    ZONES.forEach((zone, zi) => {
      for (let k = 0; k < zone.guards; k++) {
        const p = { x: 0, y: 0 };
        for (let tries = 0; tries < 60; tries++) {
          p.x = rand(zone.x + 20, zone.x + zone.w - 20);
          p.y = rand(zone.y + 20, zone.y + zone.h - 20);
          const tooClose = Math.hypot(p.x - PLAYER_START.x, p.y - PLAYER_START.y) < 560;
          if (!tooClose && !pushOut({ ...p }, GUARD_R + 2, SOLIDS)) break;
        }
        const fast = Math.random() < 0.1;
        this.guards.push({
          x: p.x,
          y: p.y,
          r: GUARD_R,
          zone: zi,
          state: 'patrol',
          tx: p.x,
          ty: p.y,
          wait: rand(0.2, 2.5),
          speed: fast ? rand(200, 214) : rand(155, 192),
          heading: rand(0, TAU),
          seeing: false,
          losTimer: rand(0, 0.2),
          sinceSeen: 0,
          lastX: p.x,
          lastY: p.y,
          shoutAt: 0,
          bubble: '',
          bubbleT: 0,
          stun: 0,
          stuck: 0,
          side: 1,
          sideT: 0,
          swing: rand(0, TAU),
          alertDelay: 0,
          fast,
          moving: false,
        });
      }
    });
  }

  /* ───────────────────────── main loop ───────────────────────── */

  private frame(now: number): void {
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time = now / 1000;
    this.update(dt);
    this.draw();
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  private update(dt: number): void {
    if (this.finished) return;
    this.elapsed += dt;
    this.invuln = Math.max(0, this.invuln - dt);
    this.flash = Math.max(0, this.flash - dt);
    this.boost = Math.max(0, this.boost - dt);

    this.updatePlayer(dt);
    for (const g of this.guards) this.updateGuard(g, dt);
    this.separateGuards();
    this.checkCatches();

    if (this.player.x > WORLD.w + 4 && this.player.y > GATE.y && this.player.y < GATE.y + GATE.h) {
      this.finish('won');
      return;
    }

    this.hudClock -= dt;
    if (this.hudClock <= 0) {
      this.hudClock = 0.1;
      this.emitHud();
    }
  }

  /* ───────────────────────── player ───────────────────────── */

  private zoneAt(x: number, y: number): Zone | null {
    for (const z of ZONES) if (inside(x, y, z)) return z;
    return null;
  }

  private updatePlayer(dt: number): void {
    const p = this.player;
    let dx = this.input.dx;
    let dy = this.input.dy;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    const moving = len > 0.05;
    p.moving = moving;

    const wantsSprint = this.input.sprint && moving;
    if (this.exhausted && this.stamina > 25) this.exhausted = false;
    const sprinting = wantsSprint && !this.exhausted && this.stamina > 0;
    if (sprinting) {
      this.stamina = Math.max(0, this.stamina - 28 * dt);
      if (this.stamina === 0) this.exhausted = true;
    } else {
      this.stamina = Math.min(100, this.stamina + (moving ? 18 : 30) * dt);
    }

    const zone = this.zoneAt(p.x, p.y);
    let mult = zone ? zone.speed : 1;
    if (this.boost > 0) mult = Math.max(mult, 1) * 1.5;
    const speed = (sprinting ? SPRINT : WALK) * mult;

    if (moving) {
      p.x += dx * speed * dt;
      p.y += dy * speed * dt;
      p.face = Math.atan2(dy, dx);
      p.swing += dt * (sprinting ? 17 : 11);
    }
    pushOut(p, PLAYER_R, OBSTACLES);

    if (zone !== this.currentZone) {
      this.currentZone = zone;
      this.events.zone(zone);
    }

    for (const pk of this.pickups) {
      if (!pk.alive || Math.hypot(pk.x - p.x, pk.y - p.y) > 26) continue;
      pk.alive = false;
      if (pk.kind === 'cycle') {
        this.boost = BOOST_TIME;
        this.events.toast('🚲 Borrowed a cycle – speed boost!');
      } else {
        this.shields++;
        this.events.toast('🪪 Found an ID card – it will cover one catch');
      }
    }
  }

  /* ───────────────────────── guards ───────────────────────── */

  private updateGuard(g: Guard, dt: number): void {
    const p = this.player;
    g.shoutAt -= dt;
    g.bubbleT -= dt;
    g.sideT -= dt;
    g.moving = false;

    if (g.stun > 0) {
      g.stun -= dt;
      return;
    }

    const dxp = p.x - g.x;
    const dyp = p.y - g.y;
    const dist = Math.hypot(dxp, dyp);

    g.losTimer -= dt;
    if (g.losTimer <= 0) {
      g.losTimer = 0.12 + Math.random() * 0.08;
      g.seeing = this.canSee(g, dist, dxp, dyp);
    }

    if (g.state === 'patrol') {
      if (g.seeing) {
        this.startChase(g, true);
      } else {
        this.patrol(g, dt);
      }
    } else if (g.state === 'search') {
      if (g.alertDelay > 0) {
        g.alertDelay -= dt;
      } else if (g.seeing) {
        this.startChase(g, false);
      } else {
        const arrived = this.steer(g, g.lastX, g.lastY, g.speed * 0.95, dt);
        if (arrived) {
          g.state = 'patrol';
          g.wait = rand(0.5, 1.5);
          this.pickPatrolTarget(g);
        }
      }
    } else {
      if (g.seeing) {
        g.sinceSeen = 0;
        g.lastX = p.x;
        g.lastY = p.y;
      } else {
        g.sinceSeen += dt;
      }
      if (g.sinceSeen > 3) {
        g.state = 'patrol';
        g.wait = rand(0.5, 1.5);
        this.pickPatrolTarget(g);
      } else {
        this.steer(g, g.lastX, g.lastY, g.speed, dt);
        if (g.seeing && g.shoutAt <= 0) this.shout(g, dist);
      }
    }
  }

  private canSee(g: Guard, dist: number, dx: number, dy: number): boolean {
    const sprinting = this.input.sprint && this.player.moving && !this.exhausted;
    let range = 265 * (sprinting ? 1.3 : 1);
    if (g.state === 'chase') range *= 1.6;
    if (this.elapsed < GRACE) return false;
    if (dist > range) return false;
    if (g.state === 'patrol' && dist > 70) {
      let diff = Math.atan2(dy, dx) - g.heading;
      while (diff > Math.PI) diff -= TAU;
      while (diff < -Math.PI) diff += TAU;
      if (Math.abs(diff) > Math.PI * 0.42) return false;
    }
    for (const s of SOLIDS) {
      if (segHitsRect(g.x, g.y, this.player.x, this.player.y, s)) return false;
    }
    return true;
  }

  private patrol(g: Guard, dt: number): void {
    if (g.wait > 0) {
      g.wait -= dt;
      return;
    }
    const arrived = this.steer(g, g.tx, g.ty, 62, dt);
    if (arrived) {
      g.wait = rand(1, 3.2);
      this.pickPatrolTarget(g);
    }
  }

  private pickPatrolTarget(g: Guard): void {
    const z = ZONES[g.zone] as Zone;
    for (let i = 0; i < 20; i++) {
      const x = rand(z.x + 16, z.x + z.w - 16);
      const y = rand(z.y + 16, z.y + z.h - 16);
      if (!pushOut({ x, y }, GUARD_R + 2, SOLIDS)) {
        g.tx = x;
        g.ty = y;
        return;
      }
    }
    g.tx = g.x;
    g.ty = g.y;
  }

  private startChase(g: Guard, radio: boolean): void {
    g.state = 'chase';
    g.sinceSeen = 0;
    g.lastX = this.player.x;
    g.lastY = this.player.y;
    g.shoutAt = 0;
    this.shout(g, Math.hypot(this.player.x - g.x, this.player.y - g.y));
    if (!radio) return;
    for (const h of this.guards) {
      if (h === g || h.state !== 'patrol') continue;
      if (Math.hypot(h.x - g.x, h.y - g.y) < 260) {
        h.state = 'search';
        h.alertDelay = rand(0.2, 0.9);
        h.lastX = this.player.x;
        h.lastY = this.player.y;
      }
    }
  }

  private shout(g: Guard, dist: number): void {
    const line = Math.random() < 0.5 ? pick(SHORTS_LINES) : pick(ID_LINES);
    g.bubble = line;
    g.bubbleT = 2.3;
    g.shoutAt = rand(2.6, 5);
    if (dist < 700 && this.time - this.logClock > 0.7) {
      this.logClock = this.time;
      this.events.shout(line);
    }
    if (dist < 420 && this.time - this.voiceClock > 2.4) {
      this.voiceClock = this.time;
      this.events.speak(line);
    }
  }

  /** Moves a guard toward a target with simple wall-sliding and side-stepping. Returns true on arrival. */
  private steer(g: Guard, tx: number, ty: number, speed: number, dt: number): boolean {
    const dx = tx - g.x;
    const dy = ty - g.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 14) return true;

    const zone = this.zoneAt(g.x, g.y);
    const v = speed * (zone ? zone.speed : 1);
    let ang = Math.atan2(dy, dx);
    if (g.sideT > 0) ang += g.side * 1.2;
    const step = Math.min(v * dt, dist);
    const px = g.x;
    const py = g.y;
    g.x += Math.cos(ang) * step;
    g.y += Math.sin(ang) * step;
    pushOut(g, g.r, OBSTACLES);

    const moved = Math.hypot(g.x - px, g.y - py);
    if (moved < step * 0.45) {
      g.stuck += dt;
      if (g.stuck > 0.25 && g.sideT <= 0) {
        g.side = Math.random() < 0.5 ? -1 : 1;
        g.sideT = rand(0.5, 1);
        g.stuck = 0;
      }
    } else {
      g.stuck = Math.max(0, g.stuck - dt);
    }
    if (moved > 0.05) {
      g.heading = Math.atan2(g.y - py, g.x - px);
      g.swing += dt * (v / 14);
      g.moving = true;
    }
    return false;
  }

  private separateGuards(): void {
    const gs = this.guards;
    for (let i = 0; i < gs.length; i++) {
      const a = gs[i] as Guard;
      for (let j = i + 1; j < gs.length; j++) {
        const b = gs[j] as Guard;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (Math.abs(dx) > 20 || Math.abs(dy) > 20) continue;
        const d = Math.hypot(dx, dy);
        if (d >= 20 || d < 0.001) continue;
        const k = (20 - d) / 2 / d;
        a.x -= dx * k;
        a.y -= dy * k;
        b.x += dx * k;
        b.y += dy * k;
      }
    }
  }

  private checkCatches(): void {
    const p = this.player;
    let chasing = 0;
    for (const g of this.guards) {
      if (g.state === 'chase') chasing++;
      if (this.invuln > 0 || g.stun > 0 || this.finished) continue;
      if (Math.hypot(g.x - p.x, g.y - p.y) > g.r + PLAYER_R + 2) continue;

      if (this.shields > 0) {
        this.shields--;
        this.events.toast('🪪 ID checked – guard waves you on (still shouting about shorts)');
        this.afterCatch(g);
      } else {
        this.warnings++;
        this.flash = 0.35;
        this.events.toast(`📄 Warning slip ${this.warnings} of ${MAX_WARNINGS}`);
        this.afterCatch(g);
        if (this.warnings >= MAX_WARNINGS) {
          this.finish('lost');
          return;
        }
      }
    }
    this.peakChasers = Math.max(this.peakChasers, chasing);
  }

  private afterCatch(culprit: Guard): void {
    const p = this.player;
    this.invuln = 3;
    culprit.stun = 2.5;
    for (const g of this.guards) {
      if (g === culprit) continue;
      const d = Math.hypot(g.x - p.x, g.y - p.y);
      if (d < 200) g.stun = Math.max(g.stun, 1.6);
    }
    const dx = p.x - culprit.x;
    const dy = p.y - culprit.y;
    const d = Math.hypot(dx, dy) || 1;
    p.x += (dx / d) * 60;
    p.y += (dy / d) * 60;
    pushOut(p, PLAYER_R, OBSTACLES);
  }

  private finish(outcome: 'won' | 'lost'): void {
    if (this.finished) return;
    this.finished = true;
    this.stop();
    this.emitHud();
    const result: GameResult = {
      outcome,
      time: this.elapsed,
      warnings: this.warnings,
      peakChasers: this.peakChasers,
    };
    this.draw();
    this.events.end(result);
  }

  private emitHud(): void {
    let chasing = 0;
    for (const g of this.guards) if (g.state === 'chase') chasing++;
    const gx = WORLD.w - this.player.x;
    const gy = GATE.y + GATE.h / 2 - this.player.y;
    const snap: HudSnapshot = {
      time: this.elapsed,
      warnings: this.warnings,
      shields: this.shields,
      stamina: this.stamina,
      exhausted: this.exhausted,
      chasing,
      boost: this.boost,
      gateMeters: Math.round(Math.hypot(gx, gy) / 10),
    };
    this.events.hud(snap);
  }

  /* ───────────────────────── rendering ───────────────────────── */

  private draw(): void {
    const ctx = this.ctx;
    const scale = clamp(this.width / 1000, 0.7, 1.25);
    const viewW = this.width / scale;
    const viewH = this.height / scale;
    const camX = clamp(this.player.x - viewW / 2, -60, WORLD.w + 60 - viewW);
    const camY = clamp(this.player.y - viewH / 2, -60, WORLD.h + 60 - viewH);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#5c8f47';
    ctx.fillRect(0, 0, this.width, this.height);

    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(-camX, -camY);
    const view: Rect = { x: camX - 80, y: camY - 80, w: viewW + 160, h: viewH + 160 };
    const vis = (r: Rect) => r.x < view.x + view.w && r.x + r.w > view.x && r.y < view.y + view.h && r.y + r.h > view.y;

    this.drawGround(ctx, view, vis);
    this.drawPickups(ctx, vis);
    for (const b of BUILDINGS) if (vis(b)) this.drawBuilding(ctx, b);
    for (const r of RACKS) if (vis(r)) this.drawRack(ctx, r);
    this.drawGate(ctx);
    this.drawActors(ctx, view);
    ctx.restore();

    this.drawOverlay(ctx, camX, camY, scale);
  }

  private drawGround(ctx: CanvasRenderingContext2D, view: Rect, vis: (r: Rect) => boolean): void {
    for (const p of this.patches) {
      if (!inside(p.x, p.y, view, p.r)) continue;
      ctx.fillStyle = p.shade > 0.5 ? 'rgba(90,150,70,0.45)' : 'rgba(60,110,50,0.35)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, TAU);
      ctx.fill();
    }
    for (const r of PAVEMENTS) {
      if (!vis(r)) continue;
      ctx.fillStyle = '#d6c4a0';
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
    for (const r of ROADS) {
      if (!vis(r)) continue;
      ctx.fillStyle = '#6c7076';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.fillStyle = '#e8e2b0';
      for (let x = r.x; x < r.x + r.w; x += 80) ctx.fillRect(x, r.y + r.h / 2 - 3, 40, 6);
      ctx.fillStyle = '#e6c321';
      ctx.fillRect(r.x, r.y - 6, r.w, 6);
      ctx.fillRect(r.x, r.y + r.h, r.w, 6);
    }
    if (vis(COURT)) {
      ctx.fillStyle = '#c0634f';
      ctx.fillRect(COURT.x, COURT.y, COURT.w, COURT.h);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 3;
      ctx.strokeRect(COURT.x + 8, COURT.y + 8, COURT.w - 16, COURT.h - 16);
      ctx.beginPath();
      ctx.moveTo(COURT.x + COURT.w / 2, COURT.y + 8);
      ctx.lineTo(COURT.x + COURT.w / 2, COURT.y + COURT.h - 8);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(COURT.x + COURT.w / 2, COURT.y + COURT.h / 2, 34, 0, TAU);
      ctx.stroke();
    }
    for (const z of ZONES) {
      if (!z.tint || !vis(z)) continue;
      ctx.fillStyle = z.tint;
      ctx.fillRect(z.x, z.y, z.w, z.h);
      if (z.id === 'walkway') {
        ctx.fillStyle = '#2f9a52';
        for (let x = z.x; x < z.x + z.w; x += 90) {
          ctx.fillRect(x, z.y - 3, 6, 6);
          ctx.fillRect(x, z.y + z.h - 3, 6, 6);
        }
      }
    }
    for (const b of this.bushes) {
      if (!inside(b.x, b.y, view, b.r)) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.arc(b.x + 3, b.y + 4, b.r, 0, TAU);
      ctx.fill();
      ctx.fillStyle = b.shade > 0.5 ? '#2f7a3b' : '#3c8f45';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.45, 0, TAU);
      ctx.fill();
    }
  }

  private drawBuilding(ctx: CanvasRenderingContext2D, b: Building): void {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(b.x + 10, b.y + 12, b.w, b.h);

    const facadeH = Math.min(36, b.h * 0.3);
    switch (b.style) {
      case 'hostel': {
        const cols = ['#3b6fd0', '#f1d04c', '#e9edf6', '#7ea8e8', '#3b6fd0'];
        const c = 30;
        for (let y = 0; y < b.h; y += c) {
          for (let x = 0; x < b.w; x += c) {
            const idx = (Math.floor(x / c) * 7 + Math.floor(y / c) * 3) % cols.length;
            ctx.fillStyle = cols[idx] as string;
            ctx.fillRect(b.x + x, b.y + y, Math.min(c, b.w - x), Math.min(c, b.h - y));
          }
        }
        break;
      }
      case 'academic': {
        ctx.fillStyle = '#d9b99c';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        const c = 22;
        for (let y = 0; y < b.h * 0.62; y += c) {
          for (let x = 0; x < b.w; x += c) {
            ctx.fillStyle = (x / c + y / c) % 2 === 0 ? '#b2523d' : '#9a4331';
            ctx.fillRect(b.x + x, b.y + y, Math.min(c, b.w - x), Math.min(c, b.h * 0.62 - y));
          }
        }
        break;
      }
      case 'shed': {
        ctx.fillStyle = '#c4402f';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        for (let x = 0; x < b.w; x += 26) ctx.fillRect(b.x + x, b.y, 4, b.h);
        break;
      }
      case 'hall': {
        ctx.fillStyle = '#8a97a6';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        for (let x = 0; x < b.w; x += 40) ctx.fillRect(b.x + x, b.y, 8, b.h);
        break;
      }
      case 'shop': {
        ctx.fillStyle = '#ead9bb';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        for (let x = 0; x < b.w; x += 24) {
          ctx.fillStyle = (x / 24) % 2 === 0 ? '#d63a3a' : '#ffffff';
          ctx.fillRect(b.x + x, b.y + b.h - 30, Math.min(24, b.w - x), 30);
        }
        break;
      }
      case 'cabin': {
        ctx.fillStyle = '#f2f2ec';
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.fillStyle = '#2f5fb8';
        ctx.fillRect(b.x, b.y, b.w, 12);
        break;
      }
      default: {
        ctx.fillStyle = '#bcbfc3';
        ctx.fillRect(b.x, b.y, b.w, b.h);
      }
    }
    if (b.style !== 'shed' && b.style !== 'shop' && b.style !== 'cabin') {
      ctx.fillStyle = 'rgba(20,30,50,0.22)';
      ctx.fillRect(b.x, b.y + b.h - facadeH, b.w, facadeH);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      for (let x = 12; x < b.w - 20; x += 34) ctx.fillRect(b.x + x, b.y + b.h - facadeH + 8, 18, 14);
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 3;
    ctx.strokeRect(b.x, b.y, b.w, b.h);

    if (b.style !== 'cabin') {
      const size = clamp(b.w / 14, 16, 26);
      ctx.font = `700 ${size}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.strokeText(b.label, b.x + b.w / 2, b.y + b.h / 2 - 4);
      ctx.fillStyle = '#fff';
      ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 - 4);
    }
  }

  private drawRack(ctx: CanvasRenderingContext2D, r: Rect): void {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(r.x + 3, r.y + 4, r.w, r.h);
    const wide = r.h > 25;
    ctx.fillStyle = wide ? '#7d2c2c' : '#3b4252';
    ctx.fillRect(r.x, r.y, r.w, r.h);
    const cols = ['#e63946', '#2a9d8f', '#f4a261', '#4361ee', '#9b5de5'];
    for (let x = 4, i = 0; x < r.w - 8; x += 14, i++) {
      ctx.fillStyle = cols[i % cols.length] as string;
      ctx.fillRect(r.x + x, r.y + 3, 9, r.h - 6);
    }
  }

  private drawGate(ctx: CanvasRenderingContext2D): void {
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 4);
    ctx.fillStyle = `rgba(60,220,110,${0.18 + pulse * 0.2})`;
    ctx.fillRect(WORLD.w - 140, GATE.y, 140, GATE.h);
    ctx.fillStyle = '#ffd23f';
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(WORLD.w - 150, GATE.y - 40, 190, 30, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#222';
    ctx.font = '800 17px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('MAIN GATE → FREEDOM', WORLD.w - 55, GATE.y - 25);
    ctx.fillStyle = '#222';
    for (let i = 0; i < 3; i++) {
      const x = WORLD.w - 120 + i * 36 + (this.time * 30) % 36;
      ctx.beginPath();
      ctx.moveTo(x, GATE.y + 40);
      ctx.lineTo(x + 18, GATE.y + GATE.h / 2);
      ctx.lineTo(x, GATE.y + GATE.h - 40);
      ctx.lineTo(x + 8, GATE.y + GATE.h / 2);
      ctx.closePath();
      ctx.globalAlpha = 0.35;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  private drawPickups(ctx: CanvasRenderingContext2D, vis: (r: Rect) => boolean): void {
    for (const pk of this.pickups) {
      if (!pk.alive || !vis({ x: pk.x - 20, y: pk.y - 20, w: 40, h: 40 })) continue;
      const bob = Math.sin(this.time * 4 + pk.x) * 3;
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.ellipse(pk.x, pk.y + 10, 11, 4, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = pk.kind === 'cycle' ? '#18a999' : '#3a7bd5';
      ctx.beginPath();
      ctx.arc(pk.x, pk.y + bob, 14, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.font = '16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pk.kind === 'cycle' ? '🚲' : '🪪', pk.x, pk.y + bob + 1);
    }
  }

  private drawActors(ctx: CanvasRenderingContext2D, view: Rect): void {
    const visible = this.guards.filter((g) => inside(g.x, g.y, view, 30));
    const list: { y: number; draw: () => void }[] = [];
    for (const g of visible) {
      list.push({
        y: g.y,
        draw: () =>
          this.drawPerson(ctx, g.x, g.y, {
            shirt: g.state === 'chase' ? '#c0392b' : '#8fa6bd',
            pants: '#1d2840',
            cap: '#1d2840',
            swing: g.moving ? g.swing : 0,
            face: g.heading,
            shorts: false,
            scale: 1.05,
            alert: g.state === 'chase' && g.bubbleT <= 0,
            stunned: g.stun > 0,
          }),
      });
    }
    const p = this.player;
    list.push({
      y: p.y,
      draw: () => {
        const blink = this.invuln > 0 && Math.floor(this.time * 12) % 2 === 0;
        if (blink) ctx.globalAlpha = 0.45;
        if (this.boost > 0) this.drawBoostRing(ctx, p.x, p.y);
        this.drawPerson(ctx, p.x, p.y, {
          shirt: '#29b6f6',
          pants: '#e8453c',
          cap: null,
          swing: p.moving ? p.swing : 0,
          face: p.face,
          shorts: true,
          scale: 1.1,
          alert: false,
          stunned: false,
        });
        ctx.globalAlpha = 1;
      },
    });
    list.sort((a, b) => a.y - b.y);
    for (const item of list) item.draw();

    const bubbly = visible
      .filter((g) => g.bubbleT > 0)
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))
      .slice(0, MAX_BUBBLES);
    for (const g of bubbly) this.drawBubble(ctx, g);
  }

  private drawBoostRing(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.strokeStyle = `rgba(24,169,153,${0.5 + 0.4 * Math.sin(this.time * 12)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y + 4, 22, 0, TAU);
    ctx.stroke();
  }

  private drawPerson(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    o: {
      shirt: string;
      pants: string;
      cap: string | null;
      swing: number;
      face: number;
      shorts: boolean;
      scale: number;
      alert: boolean;
      stunned: boolean;
    },
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(o.scale, o.scale);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 13, 10, 4, 0, 0, TAU);
    ctx.fill();

    const s = Math.sin(o.swing) * 4;
    if (o.shorts) {
      ctx.fillStyle = '#f2c9a0';
      ctx.fillRect(-6, 7, 4, 7 + s * 0.4);
      ctx.fillRect(2, 7, 4, 7 - s * 0.4);
      ctx.fillStyle = o.pants;
      ctx.fillRect(-7, 2, 14, 6);
    } else {
      ctx.fillStyle = o.pants;
      ctx.fillRect(-6, 3, 5, 11 + s * 0.5);
      ctx.fillRect(1, 3, 5, 11 - s * 0.5);
    }
    ctx.fillStyle = o.shirt;
    ctx.beginPath();
    ctx.roundRect(-8, -10, 16, 14, 4);
    ctx.fill();
    ctx.fillStyle = o.shirt;
    ctx.fillRect(-11, -9, 3, 9 + s * 0.4);
    ctx.fillRect(8, -9, 3, 9 - s * 0.4);
    ctx.fillStyle = '#f2c9a0';
    ctx.beginPath();
    ctx.arc(0, -15, 6.5, 0, TAU);
    ctx.fill();
    if (o.cap) {
      ctx.fillStyle = o.cap;
      ctx.beginPath();
      ctx.arc(0, -16, 6.8, Math.PI, TAU);
      ctx.fill();
      ctx.fillRect(Math.cos(o.face) * 2 - 6, -17, 12, 2);
    } else {
      ctx.fillStyle = '#2a1a12';
      ctx.beginPath();
      ctx.arc(0, -17, 6.8, Math.PI, TAU);
      ctx.fill();
    }
    ctx.fillStyle = '#222';
    const ex = Math.cos(o.face) * 2.4;
    ctx.fillRect(ex - 3, -15, 1.8, 2.2);
    ctx.fillRect(ex + 1.5, -15, 1.8, 2.2);

    if (o.alert) {
      ctx.fillStyle = '#e63946';
      ctx.font = '800 17px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', 0, -32);
    }
    if (o.stunned) {
      ctx.font = '12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('💫', 0, -30);
    }
    ctx.restore();
  }

  private drawBubble(ctx: CanvasRenderingContext2D, g: Guard): void {
    const text = g.bubble;
    ctx.font = '700 13px "Segoe UI", system-ui, sans-serif';
    const w = ctx.measureText(text).width + 16;
    const h = 24;
    const x = g.x - w / 2;
    const y = g.y - 62;
    const a = clamp(g.bubbleT / 0.4, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(g.x - 5, y + h);
    ctx.lineTo(g.x + 1, y + h + 9);
    ctx.lineTo(g.x + 5, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#111';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, g.x, y + h / 2 + 1);
    ctx.globalAlpha = 1;
  }

  private drawOverlay(ctx: CanvasRenderingContext2D, camX: number, camY: number, scale: number): void {
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(230,40,40,${this.flash * 1.2})`;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // arrow pointing to the gate when it is off-screen
    const gx = (WORLD.w - camX) * scale;
    const gy = (GATE.y + GATE.h / 2 - camY) * scale;
    const margin = 46;
    const off = gx > this.width - margin || gx < margin || gy < margin || gy > this.height - margin;
    if (off) {
      const cx = this.width / 2;
      const cy = this.height / 2;
      const ang = Math.atan2(gy - cy, gx - cx);
      const rx = (this.width / 2 - margin) / Math.max(0.001, Math.abs(Math.cos(ang)));
      const ry = (this.height / 2 - margin) / Math.max(0.001, Math.abs(Math.sin(ang)));
      const r = Math.min(rx, ry);
      ctx.save();
      ctx.translate(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
      ctx.rotate(ang);
      ctx.fillStyle = '#3ddc84';
      ctx.strokeStyle = '#06361b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(-10, -13);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-10, 13);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    this.drawMinimap(ctx);
  }

  private drawMinimap(ctx: CanvasRenderingContext2D): void {
    const mw = clamp(this.width * 0.26, 120, 210);
    const k = mw / WORLD.w;
    const mh = WORLD.h * k;
    const ox = this.width - mw - 10;
    const oy = 10;
    ctx.save();
    ctx.globalAlpha = 0.88;
    ctx.fillStyle = '#16301d';
    ctx.fillRect(ox - 3, oy - 3, mw + 6, mh + 6);
    ctx.fillStyle = '#4f7f3f';
    ctx.fillRect(ox, oy, mw, mh);
    ctx.fillStyle = '#6c7076';
    for (const r of ROADS) ctx.fillRect(ox + r.x * k, oy + r.y * k, r.w * k, r.h * k);
    ctx.fillStyle = '#c8cbd0';
    for (const b of BUILDINGS) ctx.fillRect(ox + b.x * k, oy + b.y * k, b.w * k, b.h * k);
    ctx.fillStyle = '#3ddc84';
    ctx.fillRect(ox + mw - 4, oy + GATE.y * k, 4, GATE.h * k);
    for (const g of this.guards) {
      ctx.fillStyle = g.state === 'chase' ? '#ff3b30' : g.state === 'search' ? '#ff9f0a' : '#ffd60a';
      ctx.fillRect(ox + g.x * k - 1, oy + g.y * k - 1, 2.5, 2.5);
    }
    ctx.fillStyle = '#29b6f6';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(ox + this.player.x * k, oy + this.player.y * k, 3.5, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
