import { DOT_SIZES, drawDolphin, type Pose } from '@/components/dolphin/body';

const BODY = 28;

interface Place {
  x: number;
  y: number;
  /** From the beak to the tail, in pixels. */
  length: number;
}

/**
 * Dolphin at a place on a canvas. Give it back a colour to show it in, and a size for all dots to cover
 * what is behind it. `dot` is how much of the space that a pose is measured in one dot stands for. The dots stand on a grid that does not move with Dolphin, as on a screen of lamps.
 */
export function swimmerAt({ x, y, length }: Place, pose: Omit<Pose, 'x' | 'y' | 'length' | 'isEyeOpen'>, dot = 0.6) {
  // One unit of a pose, and one dot, in pixels.
  const unit = length / BODY;
  const cell = unit * dot;
  const left = Math.floor((x - 22 * unit) / cell) * cell;
  const top = Math.floor((y - 17 * unit) / cell) * cell;
  const dots = drawDolphin(
    { ...pose, x: (x - left) / unit, y: (y - top) / unit, length: BODY, isEyeOpen: true },
    [],
    dot,
  ).map((path) => new Path2D(path));

  return (context: CanvasRenderingContext2D, colour: string, coverSize = 0) => {
    context.save();
    context.translate(left, top);
    context.scale(cell, cell);
    context.lineCap = 'round';
    context.strokeStyle = colour;
    dots.forEach((path, index) => {
      context.lineWidth = coverSize || DOT_SIZES[index];
      context.stroke(path);
    });
    context.restore();
  };
}

/** Large enough that the dots run together and nothing shows between them. */
export const COVER = 1.7;
