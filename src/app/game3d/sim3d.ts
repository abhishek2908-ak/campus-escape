import { Zone } from '../game/campus-map';
import { EngineEvents, GameResult, HudSnapshot } from '../game/game-types';
import { TAU, clamp, inside, pick, pushOut, rand, segHitsRect } from './geom';
import { GATE3, OBSTACLES3, PICKUPS3, SOLIDS3, START3, ZONES3 } from './map3d';

export type GuardState = 'patrol' | 'search' | 'chase';

export interface SimGuard {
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

export interface SimPickup {
  kind: 'cycle' | 'id';
  x: number;
  y: number;
  alive: boolean;
}

export interface SimInput {
  /** World-space move direction (x east, y south), length ≤ 1. */
  wx: number;
  wy: number;
  sprint: boolean;
}

export const TUNING = {
  walk: 6.0,
  sprint: 8.4,
  playerR: 0.45,
  guardR: 0.45,
  grace: 3,
  vision: 40,
  fov: Math.PI * 0.34,
  hearing: 12,
  radio: 38,
  loseAfter: 4.5,
  maxWarnings: 3,
  boostTime: 6,
  spawnClear: 70,
};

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

export class Sim3D {
  readonly player = { x: START3.x, y: START3.y, face: Math.PI, swing: 0, moving: false, sprinting: false };
  guards: SimGuard[] = [];
  pickups: SimPickup[] = [];
  stamina = 100;
  exhausted = false;
  boost = 0;
  warnings = 0;
  shields = 0;
  invuln = 0;
  flash = 0;
  elapsed = 0;
  peakChasers = 0;
  finished = false;

  private currentZone: Zone | null = null;
  private hudClock = 0;
  private voiceClock = -99;
  private logClock = -99;
  private clock = 0;
  private sprintNow = false;

  constructor(private readonly events: EngineEvents) {
    this.reset();
  }

  reset(): void {
    Object.assign(this.player, { x: START3.x, y: START3.y, face: Math.PI, swing: 0, moving: false, sprinting: false });
    this.stamina = 100;
    this.exhausted = false;
    this.boost = 0;
    this.warnings = 0;
    this.shields = 0;
    this.invuln = 0;
    this.flash = 0;
    this.elapsed = 0;
    this.peakChasers = 0;
    this.finished = false;
    this.currentZone = null;
    this.clock = 0;
    this.voiceClock = -99;
    this.logClock = -99;
    this.pickups = PICKUPS3.map((p) => ({ ...p, alive: true }));
    this.spawnGuards();
    this.emitHud();
  }

  get chasing(): number {
    let n = 0;
    for (const g of this.guards) if (g.state === 'chase') n++;
    return n;
  }

  private spawnGuards(): void {
    this.guards = [];
    ZONES3.forEach((zone, zi) => {
      for (let k = 0; k < zone.guards; k++) {
        const p = { x: zone.x + zone.w / 2, y: zone.y + zone.h / 2 };
        for (let tries = 0; tries < 80; tries++) {
          p.x = rand(zone.x + 2, zone.x + zone.w - 2);
          p.y = rand(zone.y + 2, zone.y + zone.h - 2);
          const far = Math.hypot(p.x - START3.x, p.y - START3.y) >= TUNING.spawnClear;
          if (far && !pushOut({ ...p }, TUNING.guardR + 0.6, SOLIDS3)) break;
        }
        const fast = Math.random() < 0.1;
        this.guards.push({
          x: p.x,
          y: p.y,
          r: TUNING.guardR,
          zone: zi,
          state: 'patrol',
          tx: p.x,
          ty: p.y,
          wait: rand(0.2, 3),
          speed: fast ? rand(7.2, 7.9) : rand(5.7, 6.9),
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

  update(dt: number, input: SimInput): void {
    if (this.finished) return;
    this.clock += dt;
    this.elapsed += dt;
    this.invuln = Math.max(0, this.invuln - dt);
    this.flash = Math.max(0, this.flash - dt);
    this.boost = Math.max(0, this.boost - dt);

    this.updatePlayer(dt, input);
    for (const g of this.guards) this.updateGuard(g, dt);
    this.separate();
    this.checkCatches();
    if (this.finished) return;

    const p = this.player;
    if (p.y < GATE3.y - 6 && Math.abs(p.x - GATE3.x) < GATE3.halfW + 4) {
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

  zoneAt(x: number, y: number): Zone | null {
    for (const z of ZONES3) if (inside(x, y, z)) return z;
    return null;
  }

  private updatePlayer(dt: number, input: SimInput): void {
    const p = this.player;
    let dx = input.wx;
    let dy = input.wy;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    const moving = len > 0.05;
    p.moving = moving;

    if (this.exhausted && this.stamina > 25) this.exhausted = false;
    const sprinting = input.sprint && moving && !this.exhausted && this.stamina > 0;
    p.sprinting = sprinting;
    this.sprintNow = sprinting;
    if (sprinting) {
      this.stamina = Math.max(0, this.stamina - 33 * dt);
      if (this.stamina === 0) this.exhausted = true;
    } else {
      this.stamina = Math.min(100, this.stamina + (moving ? 18 : 30) * dt);
    }

    let mult = 1;
    if (this.boost > 0) mult = 1.5;
    const speed = (sprinting ? TUNING.sprint : TUNING.walk) * mult;
    if (moving) {
      p.x += dx * speed * dt;
      p.y += dy * speed * dt;
      p.face = Math.atan2(dy, dx);
      p.swing += dt * (sprinting ? 14 : 9) * (mult > 1 ? 1.2 : 1);
    }
    pushOut(p, TUNING.playerR, OBSTACLES3);

    const zone = this.zoneAt(p.x, p.y);
    if (zone !== this.currentZone) {
      this.currentZone = zone;
      this.events.zone(zone);
    }

    for (const pk of this.pickups) {
      if (!pk.alive || Math.hypot(pk.x - p.x, pk.y - p.y) > 1.8) continue;
      pk.alive = false;
      if (pk.kind === 'cycle') {
        this.boost = TUNING.boostTime;
        this.events.toast('🚲 Borrowed a cycle – speed boost!');
      } else {
        this.shields++;
        this.events.toast('🪪 Found an ID card – it will cover one catch');
      }
    }
  }

  /* ───────────────────────── guards ───────────────────────── */

  private updateGuard(g: SimGuard, dt: number): void {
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
      if (g.seeing) this.startChase(g, true);
      else this.patrol(g, dt);
    } else if (g.state === 'search') {
      if (g.alertDelay > 0) {
        g.alertDelay -= dt;
      } else if (g.seeing) {
        this.startChase(g, false);
      } else if (this.steer(g, g.lastX, g.lastY, g.speed * 0.95, dt)) {
        g.state = 'patrol';
        g.wait = rand(0.5, 1.5);
        this.pickPatrolTarget(g);
      }
    } else {
      if (g.seeing) {
        g.sinceSeen = 0;
        g.lastX = p.x;
        g.lastY = p.y;
      } else {
        g.sinceSeen += dt;
      }
      if (g.sinceSeen > TUNING.loseAfter) {
        g.state = 'patrol';
        g.wait = rand(0.5, 1.5);
        this.pickPatrolTarget(g);
      } else {
        this.steer(g, g.lastX, g.lastY, g.speed, dt);
        if (g.seeing && g.shoutAt <= 0) this.shout(g, dist);
      }
    }
  }

  private canSee(g: SimGuard, dist: number, dx: number, dy: number): boolean {
    if (this.elapsed < TUNING.grace) return false;
    let range = TUNING.vision * (this.sprintNow ? 1.3 : 1);
    if (g.state === 'chase') range *= 1.7;
    if (dist > range) return false;
    if (g.state === 'patrol' && dist > TUNING.hearing) {
      let diff = Math.atan2(dy, dx) - g.heading;
      while (diff > Math.PI) diff -= TAU;
      while (diff < -Math.PI) diff += TAU;
      if (Math.abs(diff) > TUNING.fov) return false;
    }
    for (const s of SOLIDS3) {
      if (segHitsRect(g.x, g.y, this.player.x, this.player.y, s)) return false;
    }
    return true;
  }

  private patrol(g: SimGuard, dt: number): void {
    if (g.wait > 0) {
      g.wait -= dt;
      return;
    }
    if (this.steer(g, g.tx, g.ty, 2.2, dt)) {
      g.wait = rand(1, 3.5);
      this.pickPatrolTarget(g);
    }
  }

  private pickPatrolTarget(g: SimGuard): void {
    const z = ZONES3[g.zone] as Zone;
    for (let i = 0; i < 20; i++) {
      const x = rand(z.x + 1.5, z.x + z.w - 1.5);
      const y = rand(z.y + 1.5, z.y + z.h - 1.5);
      if (!pushOut({ x, y }, TUNING.guardR + 0.6, SOLIDS3)) {
        g.tx = x;
        g.ty = y;
        return;
      }
    }
    g.tx = g.x;
    g.ty = g.y;
  }

  private startChase(g: SimGuard, radio: boolean): void {
    g.state = 'chase';
    g.sinceSeen = 0;
    g.lastX = this.player.x;
    g.lastY = this.player.y;
    g.shoutAt = 0;
    this.shout(g, Math.hypot(this.player.x - g.x, this.player.y - g.y));
    if (!radio) return;
    for (const h of this.guards) {
      if (h === g || h.state !== 'patrol') continue;
      if (Math.hypot(h.x - g.x, h.y - g.y) < TUNING.radio) {
        h.state = 'search';
        h.alertDelay = rand(0.2, 0.9);
        h.lastX = this.player.x;
        h.lastY = this.player.y;
      }
    }
  }

  private shout(g: SimGuard, dist: number): void {
    const line = Math.random() < 0.5 ? pick(SHORTS_LINES) : pick(ID_LINES);
    g.bubble = line;
    g.bubbleT = 2.4;
    g.shoutAt = rand(2.6, 5);
    if (dist < 70 && this.clock - this.logClock > 0.7) {
      this.logClock = this.clock;
      this.events.shout(line);
    }
    if (dist < 45 && this.clock - this.voiceClock > 2.4) {
      this.voiceClock = this.clock;
      this.events.speak(line);
    }
  }

  private steer(g: SimGuard, tx: number, ty: number, speed: number, dt: number): boolean {
    const dx = tx - g.x;
    const dy = ty - g.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.8) return true;

    let ang = Math.atan2(dy, dx);
    if (g.sideT > 0) ang += g.side * 1.2;
    const step = Math.min(speed * dt, dist);
    const px = g.x;
    const py = g.y;
    g.x += Math.cos(ang) * step;
    g.y += Math.sin(ang) * step;
    pushOut(g, g.r, OBSTACLES3);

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
    if (moved > 0.002) {
      const target = Math.atan2(g.y - py, g.x - px);
      let diff = target - g.heading;
      while (diff > Math.PI) diff -= TAU;
      while (diff < -Math.PI) diff += TAU;
      g.heading += diff * Math.min(1, dt * 10);
      g.swing += dt * (speed * 1.7);
      g.moving = true;
    }
    return false;
  }

  private separate(): void {
    const gs = this.guards;
    const min = 1.1;
    for (let i = 0; i < gs.length; i++) {
      const a = gs[i] as SimGuard;
      for (let j = i + 1; j < gs.length; j++) {
        const b = gs[j] as SimGuard;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (Math.abs(dx) > min || Math.abs(dy) > min) continue;
        const d = Math.hypot(dx, dy);
        if (d >= min || d < 0.0001) continue;
        const k = (min - d) / 2 / d;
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
      if (Math.hypot(g.x - p.x, g.y - p.y) > g.r + TUNING.playerR + 0.5) continue;

      if (this.shields > 0) {
        this.shields--;
        this.events.toast('🪪 ID checked – guard waves you on (still shouting about shorts)');
        this.afterCatch(g);
      } else {
        this.warnings++;
        this.flash = 0.35;
        this.events.toast(`📄 Warning slip ${this.warnings} of ${TUNING.maxWarnings}`);
        this.afterCatch(g);
        if (this.warnings >= TUNING.maxWarnings) {
          this.finish('lost');
          return;
        }
      }
    }
    this.peakChasers = Math.max(this.peakChasers, chasing);
  }

  private afterCatch(culprit: SimGuard): void {
    const p = this.player;
    this.invuln = 3;
    culprit.stun = 2.5;
    for (const g of this.guards) {
      if (g === culprit) continue;
      if (Math.hypot(g.x - p.x, g.y - p.y) < 6) g.stun = Math.max(g.stun, 1.6);
    }
    const dx = p.x - culprit.x;
    const dy = p.y - culprit.y;
    const d = Math.hypot(dx, dy) || 1;
    p.x += (dx / d) * 3.2;
    p.y += (dy / d) * 3.2;
    pushOut(p, TUNING.playerR, OBSTACLES3);
  }

  private finish(outcome: 'won' | 'lost'): void {
    if (this.finished) return;
    this.finished = true;
    this.emitHud();
    const result: GameResult = {
      outcome,
      time: this.elapsed,
      warnings: this.warnings,
      peakChasers: this.peakChasers,
    };
    this.events.end(result);
  }

  private emitHud(): void {
    const snap: HudSnapshot = {
      time: this.elapsed,
      warnings: this.warnings,
      shields: this.shields,
      stamina: clamp(this.stamina, 0, 100),
      exhausted: this.exhausted,
      chasing: this.chasing,
      boost: this.boost,
      gateMeters: Math.round(Math.hypot(GATE3.x - this.player.x, GATE3.y - this.player.y)),
    };
    this.events.hud(snap);
  }
}
