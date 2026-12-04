import { Component, computed, inject } from '@angular/core';
import { GameState } from '../game/game-state';

@Component({
  selector: 'app-hud',
  templateUrl: './hud.html',
  styleUrl: './hud.css',
})
export class Hud {
  protected readonly game = inject(GameState);
  protected readonly slips = computed(() =>
    Array.from({ length: this.game.maxWarnings }, (_, i) => i < this.game.hud().warnings),
  );
  protected readonly zoneKey = computed(() => this.game.zone()?.id ?? 'none');
}
