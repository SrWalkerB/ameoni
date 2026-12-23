import { noise1, smooth } from './math.ts';

/** Medidas da avenida, em metros, a partir do eixo central. */
export const ROAD = { half: 13.7, wall: 13.52, walk: 27, lanes: [-11.25, -6.75, -2.25, 2.25, 6.75, 11.25] };

export interface Frame { x: number; z: number; h: number }

/**
 * Avenida infinita descrita só pela direção em função da distância `s`.
 * A direção é limitada, então a pista nunca cruza a si mesma e segue sempre para -Z.
 */
export class Track {
  private readonly ds = 2;
  private xs = [0];
  private zs = [0];
  constructor(readonly seed: number) {}

  heading(s: number) {
    if (s <= 0) return 0;
    return smooth(120, 520, s) * (0.52 * noise1(s / 430, this.seed) + 0.17 * noise1(s / 190, this.seed + 1));
  }
  curvature(s: number) { return (this.heading(s + 2) - this.heading(s - 2)) / 4; }

  at(s: number): Frame {
    const h = this.heading(s);
    if (s <= 0) return { x: 0, z: -s, h };
    const f = s / this.ds, i = Math.floor(f), t = f - i;
    for (let k = this.xs.length; k <= i + 1; k++) {
      const a = this.heading((k - 0.5) * this.ds);
      this.xs.push(this.xs[k - 1] + Math.sin(a) * this.ds);
      this.zs.push(this.zs[k - 1] - Math.cos(a) * this.ds);
    }
    return { x: this.xs[i] + (this.xs[i + 1] - this.xs[i]) * t, z: this.zs[i] + (this.zs[i + 1] - this.zs[i]) * t, h };
  }
  /** Converte (distância, deslocamento lateral) em posição no mundo. */
  world(s: number, n: number): Frame {
    const f = this.at(s);
    return { x: f.x + Math.cos(f.h) * n, z: f.z + Math.sin(f.h) * n, h: f.h };
  }
}
