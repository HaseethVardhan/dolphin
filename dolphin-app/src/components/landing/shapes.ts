import { css, type Rgb } from '@/components/landing/halftone';

type Pen = CanvasRenderingContext2D;

export function drawCircle(pen: Pen, x: number, y: number, radius: number, fill: string | CanvasGradient): void {
  pen.fillStyle = fill;
  pen.beginPath();
  pen.arc(x, y, radius, 0, 7);
  pen.fill();
}

/** A folded paper boat, 92 wide, that floats at 0: the sail has a side in the light and one in the shade. */
export function drawPaperBoat(pen: Pen, ink: Rgb): void {
  const shape = (points: number[][], alpha: number) => {
    pen.fillStyle = css(ink, alpha);
    pen.beginPath();
    points.forEach(([x, y]) => pen.lineTo(x, y));
    pen.fill();
  };
  shape([[-46, -20], [46, -20], [30, 8], [-30, 8]], 0.92);
  shape([[-23, -20], [0, -58], [0, -20]], 0.42);
  shape([[0, -58], [23, -20], [0, -20]], 0.92);
}

interface LighthouseColours {
  ink: Rgb;
  land: Rgb;
  lamp: Rgb;
}

/** A lighthouse on its rock, 234 high, that stands at 0. */
export function drawLighthouse(pen: Pen, { ink, land, lamp }: LighthouseColours, isNight: boolean): void {
  pen.fillStyle = css(land, isNight ? 0.8 : 0.72);
  pen.beginPath();
  pen.moveTo(-190, 0);
  pen.bezierCurveTo(-140, -8, -112, -34, -66, -38);
  pen.bezierCurveTo(-30, -42, -10, -52, 34, -50);
  pen.bezierCurveTo(90, -48, 130, -70, 220, -76);
  pen.lineTo(220, 0);
  pen.fill();

  pen.globalCompositeOperation = 'destination-out';
  pen.fillStyle = '#000';
  pen.fillRect(-24, -196, 48, 150);
  pen.globalCompositeOperation = 'source-over';
  // Four bands, narrower towards the top.
  for (let band = 0; band < 5; band++) {
    const [low, high] = [band / 5, (band + 1) / 5];
    const half = (part: number) => 21 - 8 * part;
    const y = (part: number) => -44 - 142 * part;
    pen.fillStyle = css(ink, band % 2 ? 0.2 : 0.95);
    pen.beginPath();
    pen.moveTo(-half(low), y(low));
    pen.lineTo(half(low), y(low));
    pen.lineTo(half(high), y(high));
    pen.lineTo(-half(high), y(high));
    pen.fill();
  }
  pen.fillStyle = css(ink, 0.95);
  pen.fillRect(-19, -194, 38, 7);
  pen.beginPath();
  pen.moveTo(-15, -217);
  pen.lineTo(0, -234);
  pen.lineTo(15, -217);
  pen.fill();
  pen.fillStyle = css(lamp, 1);
  pen.fillRect(-9, -217, 18, 23);
}

/** The light of the lighthouse. `turn` is 1 when it points right, -1 left, and 0 at us. */
export function drawBeam(pen: Pen, lamp: Rgb, turn: number, length: number): void {
  const reach = turn * length;
  const light = pen.createLinearGradient(0, 0, reach, 0);
  const strength = 0.14 + 0.3 * Math.abs(turn);
  light.addColorStop(0, css(lamp, strength));
  light.addColorStop(0.55, css(lamp, strength * 0.24));
  light.addColorStop(1, css(lamp, 0));
  pen.fillStyle = light;
  pen.beginPath();
  pen.moveTo(0, -205);
  pen.lineTo(reach, -205 - 26);
  pen.lineTo(reach, -205 + 26);
  pen.fill();
}
