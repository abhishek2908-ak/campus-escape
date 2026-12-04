import { Component, computed, inject } from '@angular/core';
import { GameCanvas } from './game/game-canvas';
import { Game3D } from './game3d/game3d';
import { GameState, formatTime } from './game/game-state';
import { Hud } from './hud/hud';

@Component({
  selector: 'app-root',
  imports: [GameCanvas, Game3D, Hud],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly game = inject(GameState);

  protected readonly playing = computed(() => {
    const s = this.game.status();
    return s === 'playing' || s === 'paused';
  });
  protected readonly resultTime = computed(() => formatTime(this.game.result()?.time ?? 0));
  protected readonly bestText = computed(() => {
    const best = this.game.bestTime();
    return best === null ? '–' : formatTime(best);
  });
}
