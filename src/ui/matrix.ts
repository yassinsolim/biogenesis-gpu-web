import type { App } from '../app';
import { SPECIES } from '../models/particleLife';

/** Pointer travel in pixels for the whole range from -1 to 1. */
const TRAVEL = 120;

/** The 6 × 6 force grid. Every cell is a slider: drag, click, scroll the arrow keys. */
export class MatrixGrid {
  private readonly cells: HTMLElement[] = [];
  private readonly labels: HTMLElement[] = [];

  constructor(root: HTMLElement, app: App) {
    const label = (species: number) => {
      const dot = document.createElement('span');
      dot.className = 'species';
      dot.dataset.species = String(species);
      this.labels.push(dot);
      return dot;
    };
    root.append(document.createElement('span'), ...Array.from({ length: SPECIES }, (_, i) => label(i)));
    for (let row = 0; row < SPECIES; row++) {
      root.append(label(row));
      for (let column = 0; column < SPECIES; column++) root.append(this.cell(app, row, column));
    }
  }

  private cell(app: App, row: number, column: number): HTMLElement {
    const index = row * SPECIES + column;
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.tabIndex = 0;
    cell.setAttribute('role', 'slider');
    cell.setAttribute('aria-label', `Force of species ${row + 1} towards species ${column + 1}`);
    cell.setAttribute('aria-valuemin', '-1');
    cell.setAttribute('aria-valuemax', '1');

    let drag: { y: number; value: number; moved: boolean } | null = null;
    cell.addEventListener('pointerdown', (e) => {
      cell.setPointerCapture(e.pointerId);
      drag = { y: e.clientY, value: app.state.matrix[index]!, moved: false };
    });
    cell.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dy = drag.y - e.clientY;
      if (Math.abs(dy) > 3) drag.moved = true;
      if (drag.moved) app.setForce(index, drag.value + (dy * 2) / TRAVEL);
    });
    cell.addEventListener('pointerup', () => {
      // A plain click steps through the range and starts again at the bottom.
      if (drag && !drag.moved) app.setForce(index, drag.value >= 1 ? -1 : drag.value + 0.5);
      drag = null;
    });
    cell.addEventListener('pointercancel', () => (drag = null));
    cell.addEventListener('keydown', (e) => {
      const change = { ArrowUp: 0.1, ArrowRight: 0.1, ArrowDown: -0.1, ArrowLeft: -0.1 }[e.key];
      if (change === undefined) return;
      e.preventDefault();
      app.setForce(index, app.state.matrix[index]! + change);
    });
    this.cells.push(cell);
    return cell;
  }

  show(matrix: readonly number[], species: readonly string[]): void {
    for (const dot of this.labels) dot.style.background = species[Number(dot.dataset.species)]!;
    for (const [i, cell] of this.cells.entries()) {
      const value = matrix[i]!;
      cell.textContent = value.toFixed(1).replace(/^-0\.0$/, '0.0').replace('-', '−');
      cell.setAttribute('aria-valuenow', String(value));
      cell.style.setProperty('--amount', `${Math.round(Math.abs(value) * 80)}%`);
      cell.dataset.sign = value < 0 ? 'repel' : 'attract';
    }
  }
}
