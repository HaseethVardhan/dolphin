export type Rgb = [number, number, number];

/** Shapes are drawn this many times finer than the dots they turn into. */
const FINE = 2;
const SIZES = 20;
/** A dot smaller than this fades instead, so that a glow has no edge. */
const FADES_FROM = 6;

export const css = ([red, green, blue]: Rgb, alpha = 1) => `rgb(${red} ${green} ${blue} / ${alpha})`;

/** Turns shapes into dots. Draw with `pen`, in the pixels of the page, and `print` what is there. */
export class Halftone {
  /** The finished picture. */
  readonly canvas = document.createElement('canvas');
  private readonly context = this.canvas.getContext('2d')!;
  private readonly fine = document.createElement('canvas');
  readonly pen = this.fine.getContext('2d', { willReadFrequently: true })!;
  private width = 0;
  private height = 0;
  private dot = 1;

  resize(width: number, height: number, dot: number, sharpness: number): void {
    Object.assign(this, { width, height, dot });
    this.canvas.width = Math.round(width * sharpness);
    this.canvas.height = Math.round((height + dot) * sharpness);
    this.context.setTransform(sharpness, 0, 0, sharpness, 0, 0);
    this.fine.width = Math.ceil(width / dot) * FINE;
    this.fine.height = Math.ceil(height / dot) * FINE;
  }

  get isEmpty(): boolean {
    return this.fine.width <= 0 || this.fine.height <= 0;
  }

  /** Takes away what was drawn before. */
  clear(): void {
    const { pen, fine, dot } = this;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, fine.width, fine.height);
    pen.setTransform(FINE / dot, 0, 0, FINE / dot, 0, 0);
  }

  print(): void {
    const { context, fine, pen, dot, width, height } = this;
    const { data } = pen.getImageData(0, 0, fine.width, fine.height);
    const columns = fine.width / FINE;
    const rows = fine.height / FINE;
    // Dots of one colour and size are one shape, which is far quicker than one for each dot.
    const shapes = new Map<string, Path2D>();
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        let [alpha, red, green, blue] = [0, 0, 0, 0];
        for (let part = 0; part < FINE * FINE; part++) {
          const line = row * FINE + (part >> 1);
          const at = (line * fine.width + column * FINE + (part & 1)) * 4;
          alpha += data[at + 3];
          red += data[at] * data[at + 3];
          green += data[at + 1] * data[at + 3];
          blue += data[at + 2] * data[at + 3];
        }
        const amount = alpha / (255 * FINE * FINE);
        const size = Math.round(Math.sqrt(amount) * SIZES);
        if (size < 1) continue;
        const near = (value: number) => Math.round(value / alpha / 8) * 8;
        const key = `${near(red)} ${near(green)} ${near(blue)}/${size}`;
        let shape = shapes.get(key);
        if (!shape) shapes.set(key, (shape = new Path2D()));
        const x = (column + 0.5) * dot;
        const y = (row + 0.5) * dot;
        const radius = (Math.max(size, FADES_FROM) / SIZES) * dot * 0.46;
        shape.moveTo(x + radius, y);
        shape.arc(x, y, radius, 0, 7);
      }
    }
    context.clearRect(0, 0, width, height + dot);
    for (const [key, shape] of shapes) {
      const [colour, size] = key.split('/');
      context.fillStyle = `rgb(${colour} / ${Math.min(1, (Number(size) / FADES_FROM) ** 1.5)})`;
      context.fill(shape);
    }
  }
}
