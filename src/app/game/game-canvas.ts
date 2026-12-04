import { Component, ElementRef, OnDestroy, afterNextRender, effect, inject, viewChild } from '@angular/core';
import { GameEngine } from './game-engine';
import { GameState } from './game-state';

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
  selector: 'app-game-canvas',
  template: `<canvas #cv aria-label="Campus map. Use WASD or arrow keys to run, Shift to sprint."></canvas>`,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      display: block;
    }
    canvas {
      width: 100%;
      height: 100%;
      display: block;
      touch-action: none;
    }
  `,
  host: {
    '(window:keydown)': 'onKey($event, true)',
    '(window:keyup)': 'onKey($event, false)',
    '(window:blur)': 'releaseAll()',
    '(document:visibilitychange)': 'onVisibility()',
  },
})
export class GameCanvas implements OnDestroy {
  private readonly game = inject(GameState);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('cv');

  private engine: GameEngine | null = null;
  private observer: ResizeObserver | null = null;
  private readonly keys = { up: false, down: false, left: false, right: false, sprint: false };
  private pointer: { id: number; ox: number; oy: number; dx: number; dy: number } | null = null;

  constructor() {
    effect(() => {
      this.game.sprintButton();
      this.push();
    });

    afterNextRender(() => {
      const cv = this.canvas().nativeElement;
      this.engine = new GameEngine(cv, {
        hud: (s) => this.game.hud.set(s),
        zone: (z) => this.game.zone.set(z),
        shout: (t) => this.game.onShout(t),
        toast: (t) => this.game.onToast(t),
        speak: (t) => this.game.speak(t),
        end: (r) => this.game.onEnd(r),
      });
      this.game.attach(this.engine);

      const fit = () => {
        const el = this.host.nativeElement;
        this.engine?.resize(el.clientWidth, el.clientHeight, Math.min(window.devicePixelRatio || 1, 2));
      };
      fit();
      this.observer = new ResizeObserver(fit);
      this.observer.observe(this.host.nativeElement);

      cv.addEventListener('pointerdown', (e) => this.pointerDown(e));
      cv.addEventListener('pointermove', (e) => this.pointerMove(e));
      cv.addEventListener('pointerup', (e) => this.pointerUp(e));
      cv.addEventListener('pointercancel', (e) => this.pointerUp(e));
    });
  }

  ngOnDestroy(): void {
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
    this.keys.up = this.keys.down = this.keys.left = this.keys.right = this.keys.sprint = false;
    this.pointer = null;
    this.push();
  }

  private pointerDown(e: PointerEvent): void {
    if (this.game.status() !== 'playing') return;
    this.canvas().nativeElement.setPointerCapture(e.pointerId);
    this.pointer = { id: e.pointerId, ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 };
    this.push();
  }

  private pointerMove(e: PointerEvent): void {
    const p = this.pointer;
    if (!p || p.id !== e.pointerId) return;
    const reach = 60;
    p.dx = (e.clientX - p.ox) / reach;
    p.dy = (e.clientY - p.oy) / reach;
    const len = Math.hypot(p.dx, p.dy);
    if (len > 1) {
      p.dx /= len;
      p.dy /= len;
      // drag the anchor along so the stick feels relative to the thumb
      p.ox = e.clientX - p.dx * reach;
      p.oy = e.clientY - p.dy * reach;
    }
    this.push();
  }

  private pointerUp(e: PointerEvent): void {
    if (this.pointer?.id === e.pointerId) {
      this.pointer = null;
      this.push();
    }
  }

  private push(): void {
    let dx = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
    let dy = (this.keys.down ? 1 : 0) - (this.keys.up ? 1 : 0);
    if (this.pointer) {
      dx += this.pointer.dx;
      dy += this.pointer.dy;
    }
    this.game.setInput({ dx, dy, sprint: this.keys.sprint || this.game.sprintButton() });
  }
}
