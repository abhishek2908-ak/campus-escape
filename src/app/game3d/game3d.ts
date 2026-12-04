import { Component, ElementRef, OnDestroy, afterNextRender, effect, inject, viewChild } from '@angular/core';
import { GameState } from '../game/game-state';
import type { Engine3D } from './engine3d';

const KEY_MAP: Record<string, 'up' | 'down' | 'left' | 'right'> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};

@Component({
  selector: 'app-game-3d',
  template: `
    <canvas #cv aria-label="3D campus. Use WASD or arrow keys to run, Shift to sprint, Q and E or drag to turn the camera."></canvas>
    <div #bubbles class="bubbles"></div>
    <div #flash class="flash"></div>
    <canvas #mini class="mini" width="210" height="126"></canvas>
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      display: block;
      overflow: hidden;
      background: #070d1e;
    }
    canvas {
      display: block;
    }
    canvas:first-child {
      width: 100%;
      height: 100%;
      touch-action: none;
    }
    .bubbles {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
    }
    .flash {
      position: absolute;
      inset: 0;
      pointer-events: none;
      background: radial-gradient(circle, rgba(230, 40, 40, 0.2), rgba(230, 40, 40, 0.85));
      opacity: 0;
    }
    .mini {
      position: absolute;
      top: 10px;
      right: 10px;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.25);
      pointer-events: none;
    }
  `,
  host: {
    '(window:keydown)': 'onKey($event, true)',
    '(window:keyup)': 'onKey($event, false)',
    '(window:blur)': 'releaseAll()',
    '(document:visibilitychange)': 'onVisibility()',
  },
})
export class Game3D implements OnDestroy {
  private readonly game = inject(GameState);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('cv');
  private readonly bubbles = viewChild.required<ElementRef<HTMLElement>>('bubbles');
  private readonly flash = viewChild.required<ElementRef<HTMLElement>>('flash');
  private readonly mini = viewChild.required<ElementRef<HTMLCanvasElement>>('mini');

  private engine: Engine3D | null = null;
  private observer: ResizeObserver | null = null;
  private destroyed = false;
  private readonly keys = { up: false, down: false, left: false, right: false, sprint: false, q: false, e: false };
  private stick: { id: number; ox: number; oy: number; dx: number; dy: number } | null = null;
  private look: { id: number; x: number; y: number } | null = null;

  constructor() {
    effect(() => {
      this.game.sprintButton();
      this.push();
    });

    afterNextRender(() => {
      void this.boot();
    });
  }

  private async boot(): Promise<void> {
    try {
      const { Engine3D } = await import('./engine3d');
      if (this.destroyed) return;
      const cv = this.canvas().nativeElement;
      const engine = new Engine3D(
        cv,
        { bubbles: this.bubbles().nativeElement, mini: this.mini().nativeElement, flash: this.flash().nativeElement },
        {
          hud: (s) => this.game.hud.set(s),
          zone: (z) => this.game.zone.set(z),
          shout: (t) => this.game.onShout(t),
          toast: (t) => this.game.onToast(t),
          speak: (t) => this.game.speak(t),
          end: (r) => this.game.onEnd(r),
        },
      );
      this.engine = engine;
      if (location.search.includes('debug')) (window as unknown as Record<string, unknown>)['__engine'] = engine;

      const fit = () => {
        const el = this.host.nativeElement;
        engine.resize(el.clientWidth, el.clientHeight, Math.min(window.devicePixelRatio || 1, 2));
      };
      fit();
      this.observer = new ResizeObserver(fit);
      this.observer.observe(this.host.nativeElement);

      cv.addEventListener('pointerdown', (e) => this.pointerDown(e));
      cv.addEventListener('pointermove', (e) => this.pointerMove(e));
      cv.addEventListener('pointerup', (e) => this.pointerUp(e));
      cv.addEventListener('pointercancel', (e) => this.pointerUp(e));
      this.game.attach(engine);
    } catch (err) {
      console.error('3D mode failed, falling back to 2D', err);
      this.game.fallbackTo2d();
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.observer?.disconnect();
    this.engine?.destroy();
    this.game.attach(null);
  }

  onKey(e: KeyboardEvent, down: boolean): void {
    if (down && (e.code === 'Escape' || e.code === 'KeyP')) {
      const s = this.game.status();
      if (s === 'playing') this.game.pause();
      else if (s === 'paused') this.game.resume();
      return;
    }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      this.keys.sprint = down;
      this.push();
      return;
    }
    if (e.code === 'KeyQ' || e.code === 'KeyE') {
      if (e.code === 'KeyQ') this.keys.q = down;
      else this.keys.e = down;
      this.engine?.setLookRate((this.keys.q ? 1.9 : 0) - (this.keys.e ? 1.9 : 0));
      return;
    }
    const dir = KEY_MAP[e.code];
    if (!dir) return;
    if (this.game.status() === 'playing') e.preventDefault();
    this.keys[dir] = down;
    this.push();
  }

  onVisibility(): void {
    if (document.hidden) this.game.pause();
  }

  releaseAll(): void {
    Object.assign(this.keys, { up: false, down: false, left: false, right: false, sprint: false, q: false, e: false });
    this.stick = null;
    this.look = null;
    this.engine?.setLookRate(0);
    this.push();
  }

  private pointerDown(e: PointerEvent): void {
    if (this.game.status() !== 'playing') return;
    const cv = this.canvas().nativeElement;
    cv.setPointerCapture(e.pointerId);
    const leftHalf = e.clientX < cv.getBoundingClientRect().width / 2;
    if (e.pointerType === 'touch' && leftHalf && !this.stick) {
      this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 };
    } else if (!this.look) {
      this.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }
  }

  private pointerMove(e: PointerEvent): void {
    const s = this.stick;
    if (s && s.id === e.pointerId) {
      const reach = 60;
      s.dx = (e.clientX - s.ox) / reach;
      s.dy = (e.clientY - s.oy) / reach;
      const len = Math.hypot(s.dx, s.dy);
      if (len > 1) {
        s.dx /= len;
        s.dy /= len;
        s.ox = e.clientX - s.dx * reach;
        s.oy = e.clientY - s.dy * reach;
      }
      this.push();
      return;
    }
    const l = this.look;
    if (l && l.id === e.pointerId) {
      this.engine?.look(-(e.clientX - l.x) * 0.006, (e.clientY - l.y) * 0.004);
      l.x = e.clientX;
      l.y = e.clientY;
    }
  }

  private pointerUp(e: PointerEvent): void {
    if (this.stick?.id === e.pointerId) {
      this.stick = null;
      this.push();
    }
    if (this.look?.id === e.pointerId) this.look = null;
  }

  private push(): void {
    let dx = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
    let dy = (this.keys.down ? 1 : 0) - (this.keys.up ? 1 : 0);
    if (this.stick) {
      dx += this.stick.dx;
      dy += this.stick.dy;
    }
    this.game.setInput({ dx, dy, sprint: this.keys.sprint || this.game.sprintButton() });
  }
}
