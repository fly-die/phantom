import { clearToPaper, sourceCanvas } from './source';

export type Tool = 'brush' | 'eraser';

const UNDO_LIMIT = 30;

/**
 * A drawing kept at source size: black ink on white paper. Strokes come from
 * pointer events on whatever element shows it, mapped to drawing pixels.
 */
export class Drawing {
  readonly canvas = sourceCanvas();
  tool: Tool = 'brush';
  size = 14;
  private readonly context: CanvasRenderingContext2D;
  private readonly undoStack: ImageData[] = [];
  private last: { x: number; y: number } | null = null;

  constructor() {
    this.context = clearToPaper(this.canvas);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  private remember(): void {
    this.undoStack.push(this.context.getImageData(0, 0, this.canvas.width, this.canvas.height));
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
  }

  undo(): void {
    const previous = this.undoStack.pop();
    if (previous) this.context.putImageData(previous, 0, 0);
  }

  clear(): void {
    this.remember();
    clearToPaper(this.canvas);
  }

  /** Makes `surface` draw into this drawing. `onChange` runs after every bit of ink. */
  attach(surface: HTMLElement, isActive: () => boolean, onChange: () => void): void {
    const point = (event: PointerEvent): { x: number; y: number } => {
      const box = surface.getBoundingClientRect();
      return {
        x: ((event.clientX - box.left) / box.width) * this.canvas.width,
        y: ((event.clientY - box.top) / box.height) * this.canvas.height,
      };
    };
    surface.addEventListener('pointerdown', (event) => {
      if (!isActive() || event.button !== 0) return;
      event.preventDefault();
      surface.setPointerCapture(event.pointerId);
      this.remember();
      this.last = point(event);
      this.stroke(this.last, this.last, event.pressure);
      onChange();
    });
    surface.addEventListener('pointermove', (event) => {
      if (!this.last || !isActive()) return;
      for (const sample of event.getCoalescedEvents?.() ?? [event]) {
        const next = point(sample);
        this.stroke(this.last, next, sample.pressure);
        this.last = next;
      }
      onChange();
    });
    const end = (): void => {
      this.last = null;
    };
    surface.addEventListener('pointerup', end);
    surface.addEventListener('pointercancel', end);
  }

  private stroke(from: { x: number; y: number }, to: { x: number; y: number }, pressure: number): void {
    const ctx = this.context;
    // Mice report 0.5 while pressed; pens vary it. Keep a pen's light touch visible.
    const weight = pressure > 0 && pressure !== 0.5 ? 0.4 + pressure : 1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = this.size * weight;
    ctx.strokeStyle = this.tool === 'brush' ? '#000000' : '#ffffff';
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x + 0.01, to.y);
    ctx.stroke();
  }
}
