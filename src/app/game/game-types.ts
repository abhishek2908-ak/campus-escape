import { Zone } from './campus-map';

export type GameStatus = 'menu' | 'playing' | 'paused' | 'won' | 'lost';

export interface HudSnapshot {
  time: number;
  warnings: number;
  shields: number;
  stamina: number;
  exhausted: boolean;
  chasing: number;
  boost: number;
  gateMeters: number;
}

export interface GameResult {
  outcome: 'won' | 'lost';
  time: number;
  warnings: number;
  peakChasers: number;
}

export interface EngineEvents {
  hud(snapshot: HudSnapshot): void;
  zone(zone: Zone | null): void;
  shout(text: string): void;
  toast(text: string): void;
  speak(text: string): void;
  end(result: GameResult): void;
}

export interface InputState {
  dx: number;
  dy: number;
  sprint: boolean;
}

export const EMPTY_HUD: HudSnapshot = {
  time: 0,
  warnings: 0,
  shields: 0,
  stamina: 100,
  exhausted: false,
  chasing: 0,
  boost: 0,
  gateMeters: 0,
};

/** Anything the game state can drive: the 2D canvas engine or the 3D engine. */
export interface Runner {
  reset(): void;
  run(): void;
  stop(): void;
  setInput(input: InputState): void;
  /** Optional: render a calm menu backdrop without running the game. */
  idle?(): void;
}
