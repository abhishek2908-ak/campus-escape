import { Injectable, computed, signal } from '@angular/core';
import { GUARD_TOTAL, Zone } from './campus-map';
import { EMPTY_HUD, GameResult, GameStatus, HudSnapshot, InputState, Runner } from './game-types';

export interface ToastItem {
  id: number;
  text: string;
}

const BEST_KEY = 'campus-escape:best-time';

export type GameMode = '2d' | '3d';

@Injectable({ providedIn: 'root' })
export class GameState {
  readonly guardTotal = GUARD_TOTAL;
  readonly maxWarnings = 3;

  readonly status = signal<GameStatus>('menu');
  readonly hud = signal<HudSnapshot>(EMPTY_HUD);
  readonly zone = signal<Zone | null>(null);
  readonly shouts = signal<string[]>([]);
  readonly toasts = signal<ToastItem[]>([]);
  readonly result = signal<GameResult | null>(null);
  readonly voiceOn = signal(true);
  readonly bestTime = signal<number | null>(this.loadBest());
  readonly newBest = signal(false);
  readonly sprintButton = signal(false);
  readonly mode = signal<GameMode>('3d');

  readonly timeText = computed(() => formatTime(this.hud().time));
  readonly staminaPct = computed(() => Math.round(this.hud().stamina));

  private engine: Runner | null = null;
  private toastId = 0;
  private pendingStart = false;

  attach(engine: Runner | null): void {
    this.engine = engine;
    if (!engine) return;
    if (this.pendingStart) {
      this.pendingStart = false;
      this.start();
    } else if (this.status() === 'menu') {
      engine.idle?.();
    }
  }

  /** Starts a run in the chosen mode, switching the canvas first if needed. */
  play(mode: GameMode): void {
    if (this.mode() === mode && this.engine) {
      this.start();
      return;
    }
    this.pendingStart = true;
    this.engine = null;
    this.mode.set(mode);
  }

  fallbackTo2d(): void {
    this.engine = null;
    this.mode.set('2d');
    this.onToast('3D is not available on this device – switched to 2D');
  }

  setInput(input: InputState): void {
    this.engine?.setInput(input);
  }

  start(): void {
    if (!this.engine) return;
    this.engine.reset();
    this.hud.set(EMPTY_HUD);
    this.zone.set(null);
    this.shouts.set([]);
    this.toasts.set([]);
    this.result.set(null);
    this.newBest.set(false);
    this.status.set('playing');
    this.engine.run();
  }

  pause(): void {
    if (this.status() !== 'playing') return;
    this.engine?.stop();
    this.cancelSpeech();
    this.status.set('paused');
  }

  resume(): void {
    if (this.status() !== 'paused') return;
    this.status.set('playing');
    this.engine?.run();
  }

  toggleVoice(): void {
    this.voiceOn.update((v) => !v);
    if (!this.voiceOn()) this.cancelSpeech();
  }

  onShout(text: string): void {
    this.shouts.update((list) => [...list.slice(-3), text]);
  }

  onToast(text: string): void {
    const id = ++this.toastId;
    this.toasts.update((list) => [...list.slice(-2), { id, text }]);
    setTimeout(() => this.toasts.update((list) => list.filter((t) => t.id !== id)), 3200);
  }

  onEnd(result: GameResult): void {
    this.cancelSpeech();
    this.result.set(result);
    if (result.outcome === 'won') {
      const best = this.bestTime();
      if (best === null || result.time < best) {
        this.bestTime.set(result.time);
        this.newBest.set(true);
        this.saveBest(result.time);
      }
    }
    this.status.set(result.outcome);
  }

  speak(text: string): void {
    if (!this.voiceOn() || typeof speechSynthesis === 'undefined') return;
    try {
      const u = new SpeechSynthesisUtterance(text.replace(/[?!]+/g, '!'));
      u.lang = 'en-IN';
      u.rate = 1.12;
      u.pitch = 0.5 + Math.random() * 0.6;
      u.volume = 0.9;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch {
      /* speech is optional */
    }
  }

  private cancelSpeech(): void {
    try {
      if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }

  private loadBest(): number | null {
    try {
      const v = localStorage.getItem(BEST_KEY);
      return v ? Number(v) : null;
    } catch {
      return null;
    }
  }

  private saveBest(t: number): void {
    try {
      localStorage.setItem(BEST_KEY, String(t));
    } catch {
      /* storage may be unavailable */
    }
  }
}

export function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const t = Math.floor((seconds * 10) % 10);
  return `${m}:${String(s).padStart(2, '0')}.${t}`;
}
