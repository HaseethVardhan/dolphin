type Rgb = [number, number, number];

const DOT = 6;
const SMALL_DOT = 5;
/** Shapes are drawn this many times finer than the dots they turn into. */
const FINE = 2;
const SIZES = 20;
/** A dot smaller than this fades instead, so that a glow has no edge. */
const FADES_FROM = 6;

const DAY = {
  disc: [204, 146, 52] as Rgb,
  glow: [216, 168, 88] as Rgb,
  cloud: [120, 160, 188] as Rgb,
  land: [70, 104, 130] as Rgb,
  ink: [41, 41, 37] as Rgb,
  lamp: [204, 146, 52] as Rgb,
};
const NIGHT = {
  disc: [238, 236, 230] as Rgb,
  glow: [150, 172, 190] as Rgb,
  cloud: [128, 152, 172] as Rgb,
  land: [62, 86, 106] as Rgb,
  ink: [226, 223, 214] as Rgb,
  lamp: [244, 200, 112] as Rgb,
};

/** Fixed places, so that every visit has the same sky. */
const STARS = [
  [0.645, 0.24], [0.66, 0.62], [0.685, 0.4], [0.72, 0.2], [0.75, 0.32], [0.835, 0.19], [0.87, 0.31],
  [0.9, 0.5], [0.925, 0.24], [0.955, 0.42], [0.975, 0.19], [0.985, 0.55],
];
const CLOUD = [[-0.36, 0.02, 0.1], [-0.2, -0.05, 0.15], [0.02, -0.1, 0.2], [0.22, -0.03, 0.14], [0.38, 0.03, 0.08]];

function smooth(from: number, to: number, value: number): number {
  const part = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return part * part * (3 - 2 * part);
}

const css = ([red, green, blue]: Rgb, alpha = 1) => `rgb(${red} ${green} ${blue} / ${alpha})`;

/**
 * What stands behind the sea: the sun or the moon, clouds, a lighthouse and a boat. They are drawn
 * small, and each point becomes a dot, on the same kind of grid that Dolphin is made of.
 */
export class Scenery {
  /** The finished picture, as large as the sky. */
  readonly canvas = document.createElement('canvas');
  private readonly context = this.canvas.getContext('2d')!;
  private readonly fine = document.createElement('canvas');
  private readonly pen = this.fine.getContext('2d', { willReadFrequently: true })!;
  private width = 0;
  private horizon = 0;
  private ceiling = 0;
  private dot = DOT;
  private isNight = false;

  setNight(isNight: boolean): void {
    this.isNight = isNight;
  }

  resize(width: number, horizon: number, ceiling: number, sharpness: number): void {
    this.dot = this.isWide(width) ? DOT : SMALL_DOT;
    Object.assign(this, { width, horizon, ceiling });
    this.canvas.width = Math.round(width * sharpness);
    this.canvas.height = Math.round((horizon + this.dot) * sharpness);
    this.context.setTransform(sharpness, 0, 0, sharpness, 0, 0);
    this.fine.width = Math.ceil(width / this.dot) * FINE;
    this.fine.height = Math.ceil(horizon / this.dot) * FINE;
  }

  /** Where the light on the water comes from. */
  get lightX(): number {
    return this.width * (this.isWide(this.width) ? 0.8 : 0.62);
  }

  private isWide(width: number): boolean {
    return width >= 1024;
  }

  /** The height between the words and the sea, where a narrow screen shows its sky. */
  private get gap(): number {
    return this.horizon - this.ceiling;
  }

  draw(time: number): void {
    const { pen, fine, dot, width } = this;
    if (fine.width <= 0 || fine.height <= 0) return;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, fine.width, fine.height);
    pen.setTransform(FINE / dot, 0, 0, FINE / dot, 0, 0);
    const isWide = this.isWide(width);

    if (this.isNight && isWide) this.drawStars(time);
    // The moon is in front of the beam, or it would take on its colour.
    if (this.isNight) this.drawBeam(time, isWide);
    this.drawLight(isWide);
    this.drawClouds(time, isWide);
    this.drawBoat(time, isWide);
    this.drawLighthouse(isWide);
    if (!this.isNight && isWide) this.drawGulls(time);
    this.turnIntoDots();
  }

  private get colours() {
    return this.isNight ? NIGHT : DAY;
  }

  private drawStars(time: number): void {
    const { pen, width, horizon, dot } = this;
    STARS.forEach(([x, y], index) => {
      const shine = 0.1 + 0.16 * (1 + Math.sin(time * 1.3 + index * 2.4));
      pen.fillStyle = css(NIGHT.disc, shine);
      // Exactly on one dot.
      pen.fillRect(Math.round((x * width) / dot) * dot, Math.round((y * horizon) / dot) * dot, dot, dot);
    });
  }

  private drawLight(isWide: boolean): void {
    const { pen, horizon, lightX: x } = this;
    const { disc, glow } = this.colours;
    // Small and high, as it is in a real sky, and clear of the beam of the lighthouse.
    const radius = isWide ? Math.min(44, horizon * 0.075) : Math.min(26, this.gap * 0.24);
    const y = isWide ? horizon * 0.4 : horizon - this.gap * 0.6;

    const halo = pen.createRadialGradient(x, y, radius, x, y, radius * 2.4);
    halo.addColorStop(0, css(glow, 0.13));
    halo.addColorStop(0.5, css(glow, 0.035));
    halo.addColorStop(1, css(glow, 0));
    pen.fillStyle = halo;
    pen.fillRect(x - radius * 4, y - radius * 4, radius * 8, radius * 8);

    const face = pen.createRadialGradient(x - radius * 0.3, y - radius * 0.35, radius * 0.1, x, y, radius);
    face.addColorStop(0, css(disc, 1));
    face.addColorStop(0.65, css(disc, 0.82));
    face.addColorStop(1, css(disc, this.isNight ? 0.8 : 0.46));
    pen.globalCompositeOperation = 'destination-out';
    this.circle(x, y, radius, '#000');
    pen.globalCompositeOperation = 'source-over';
    this.circle(x, y, radius, face);

    if (this.isNight) {
      // A crescent, with a trace of the side in the dark.
      pen.save();
      pen.beginPath();
      pen.arc(x, y, radius, 0, 7);
      pen.clip();
      pen.globalCompositeOperation = 'destination-out';
      this.circle(x - radius * 0.42, y - radius * 0.2, radius * 0.96, 'rgb(0 0 0 / 0.93)');
      pen.restore();
    }
  }

  private circle(x: number, y: number, radius: number, fill: string | CanvasGradient): void {
    const { pen } = this;
    pen.fillStyle = fill;
    pen.beginPath();
    pen.arc(x, y, radius, 0, 7);
    pen.fill();
  }

  private drawClouds(time: number, isWide: boolean): void {
    const { width, horizon } = this;
    if (!isWide) return;
    const sway = (index: number) => Math.sin(time * 0.05 + index * 2) * width * 0.02;
    this.drawCloud(width * 0.7 + sway(0), horizon * 0.56, width * 0.115, 0.24);
    this.drawCloud(width * 0.92 + sway(1), horizon * 0.3, width * 0.14, 0.2);
  }

  private drawCloud(x: number, y: number, size: number, alpha: number): void {
    const { pen } = this;
    pen.save();
    // Flat below, as clouds over water are.
    pen.beginPath();
    pen.rect(x - size, y - size, size * 2, size * 1.04);
    pen.clip();
    pen.fillStyle = css(this.colours.cloud, alpha);
    pen.beginPath();
    for (const [dx, dy, radius] of CLOUD) {
      pen.moveTo(x + (dx + radius) * size, y + dy * size);
      pen.ellipse(x + dx * size, y + dy * size, radius * size, radius * size * 0.62, 0, 0, 7);
    }
    pen.fill();
    pen.restore();
  }

  private drawBoat(time: number, isWide: boolean): void {
    const { pen, width, horizon } = this;
    const { ink } = this.colours;
    const size = isWide ? 0.74 : Math.min(0.66, this.gap / 140);
    pen.save();
    pen.translate(width * (isWide ? 0.415 : 0.2), horizon + 5 + Math.sin(time * 1.1) * 2.5);
    pen.rotate(Math.sin(time * 0.9) * 0.05);
    pen.scale(size, size);
    // A folded paper boat: the sail has a side in the light and one in the shade.
    const shape = (points: number[][], alpha: number) => {
      pen.fillStyle = css(ink, alpha);
      pen.beginPath();
      points.forEach(([x, y]) => pen.lineTo(x, y));
      pen.fill();
    };
    shape([[-46, -20], [46, -20], [30, 8], [-30, 8]], 0.92);
    shape([[-23, -20], [0, -58], [0, -20]], 0.42);
    shape([[0, -58], [23, -20], [0, -20]], 0.92);
    pen.restore();
  }

  /** Everything about the lighthouse is measured from its foot. */
  private standAtLighthouse(isWide: boolean): void {
    const { pen, width, horizon } = this;
    const size = isWide ? Math.min(1, horizon / 560) : Math.min(0.56, (this.gap - 6) / 236);
    pen.translate(width * (isWide ? 0.935 : 0.88), horizon + 6);
    pen.scale(size, size);
  }

  /** The beam turns, so it is long to the sides and short when it points at us. */
  private drawBeam(time: number, isWide: boolean): void {
    const { pen } = this;
    const { lamp } = NIGHT;
    const turn = Math.cos(time * 0.55);
    const reach = turn * (isWide ? 400 : 300);
    pen.save();
    this.standAtLighthouse(isWide);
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
    pen.restore();
  }

  private drawLighthouse(isWide: boolean): void {
    const { pen, isNight } = this;
    const { ink, land, lamp } = this.colours;
    pen.save();
    this.standAtLighthouse(isWide);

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
    pen.restore();
  }

  private drawGulls(time: number): void {
    const { pen, width, horizon } = this;
    pen.strokeStyle = css(DAY.ink, 0.8);
    pen.lineWidth = 5;
    pen.lineCap = 'round';
    for (const [index, x, y] of [[0, 0.668, 0.25], [1, 0.698, 0.31], [2, 0.875, 0.53]]) {
      const flap = Math.sin(time * 4.2 + index * 1.9) * 8;
      pen.save();
      pen.translate((x + Math.sin(time * 0.11 + index) * 0.018) * width, y * horizon + Math.sin(time * 0.7 + index) * 6);
      pen.beginPath();
      pen.moveTo(-23, -flap);
      pen.quadraticCurveTo(-10, -9, 0, 2);
      pen.quadraticCurveTo(10, -9, 23, -flap);
      pen.stroke();
      pen.restore();
    }
  }

  private turnIntoDots(): void {
    const { context, fine, pen, dot, width, horizon } = this;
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
    context.clearRect(0, 0, width, horizon + dot);
    for (const [key, shape] of shapes) {
      const [colour, size] = key.split('/');
      context.fillStyle = `rgb(${colour} / ${Math.min(1, (Number(size) / FADES_FROM) ** 1.5)})`;
      context.fill(shape);
    }
  }

  /** How much of the light's own colour the water shows at a place. */
  lightOn(x: number, depth: number): number {
    return 1 - smooth(0.5, 1, Math.abs(x - this.lightX) / (34 + depth * 0.6));
  }
}
