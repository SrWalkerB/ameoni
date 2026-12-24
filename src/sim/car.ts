import { clamp, damp, noise1 } from './math.ts';
import { ROAD, type Track } from './track.ts';

export interface Input { steer: number; gas: number; brake: number; nitro: boolean; hand: boolean; /** Volante vindo de um analógico: o polegar já dosa a subida, o filtro não precisa. */ analog?: boolean }
export const NO_INPUT: Input = { steer: 0, gas: 0, brake: 0, nitro: false, hand: false };

/** Onda que se espalha pelo asfalto a partir de uma pisada do colosso. */
export interface Shock { s: number; n: number; t: number; power: number }

export interface Wheel { x: number; y: number; ground: number; comp: number; vel: number; travel: number; spin: number; air: boolean }

const G = 9.81;
const OMEGA2 = (2 * Math.PI * 1.55) ** 2;      // rigidez vertical: 1,55 Hz, macia como um carro de rally
const K = OMEGA2 / 4, REST = G / OMEGA2;        // mola por roda e compressão em repouso (massa = 1)
const D_BUMP = 1.25, D_REB = 2.0;               // amortecimento na compressão e no retorno
const STOP = 0.15, DROOP = 0.12;                // batente e curso livre
const I_PITCH = 1.55, I_ROLL = 0.42, H_CG = 0.42;
export const WHEEL_R = 0.345;

export class Car {
  s = 0; n = 2.25; psi = 0;                     // posição na pista e ângulo em relação a ela
  u = 0; v = 0; r = 0;                          // velocidade à frente, lateral e de guinada
  ax = 0; ay = 0; steer = 0; brake = 0; gas = 0;
  nitro = 0.6; boosting = false; drift = 0;
  integrity = 1; dead = false;
  heave = 0; vh = 0; pitch = 0; vp = 0; roll = 0; vr = 0;   // corpo suspenso
  jumping = false;                              // no ar depois de uma rampa
  bend = 0;                                     // curvatura da pista vista pelo motorista
  wheels: Wheel[] = [[1, 1.3], [-1, 1.3], [1, -1.24], [-1, -1.24]].map(([x, y]) =>
    ({ x: x * 0.845, y, ground: 0, comp: REST, vel: 0, travel: 0, spin: 0, air: false }));

  get kmh() { return this.u * 3.6; }

  /** Altura do piso sob um ponto: ondulação do asfalto, juntas, buracos e ondas de choque. */
  static ground(track: Track, s: number, n: number, shocks: Shock[]) {
    let g = 0.010 * noise1(s * 0.55 + n * 3.1, track.seed + 9) + 0.022 * noise1(s * 0.085, track.seed + 10 + Math.round(n / 4));
    const joint = ((s % 24) + 24) % 24; if (joint < 0.5) g += 0.028 * Math.sin((joint / 0.5) * Math.PI);
    return g + Car.shock(s, n, shocks);
  }
  private static shock(s: number, n: number, shocks: Shock[]) {
    let g = 0;
    for (const w of shocks) {
      const d = Math.hypot(s - w.s, n - w.n), front = 6 + w.t * 62, k = (d - front) / 5.5;
      if (k > -2.6 && k < 1) g += w.power * Math.exp(-w.t * 1.5) * (24 / (24 + d)) * Math.exp(-k * k * 1.6) * Math.cos(k * 2.2);
    }
    return g;
  }

  step(dt: number, inp: Input, track: Track, shocks: Shock[], onWall: (hit: number, side: number) => void) {
    this.steer = damp(this.steer, inp.steer, inp.analog ? 20 : inp.steer === 0 ? 9 : 6.5, dt);
    this.gas = inp.gas; this.brake = inp.brake;
    this.boosting = inp.nitro && this.nitro > 0.01 && !this.dead;
    this.nitro = clamp(this.nitro + (this.boosting ? -0.26 : 0.028) * dt);
    const grounded = this.wheels.reduce((a, w) => a + (w.air ? 0 : 0.25), 0);

    // longitudinal
    const top = this.boosting ? 107 : 80, u0 = this.u;
    let a = this.dead ? -7 : inp.gas * (this.boosting ? 27 : 15) * (1 - (this.u / top) ** 2) * (0.35 + 0.65 * grounded);
    if (this.u > top) a = Math.max(a, -9);
    a -= inp.brake * 27 * grounded + (inp.hand ? 7 : 0) + (inp.gas === 0 ? 2.5 : 0);
    this.u = Math.max(0, this.u + a * dt);
    this.ax = damp(this.ax, (this.u - u0) / dt, 14, dt);

    // lateral: guinada pedida pelo volante, somada a uma ajuda que acompanha a curva
    this.bend = track.curvature(this.s);
    const grip = (inp.hand ? 13 : 34) * (0.25 + 0.75 * grounded);
    const maxR = Math.min(1.7, (inp.hand ? 44 : 30) / Math.max(this.u, 6)) * clamp(this.u / 5);
    let want = this.steer * maxR + this.bend * this.u;
    if (!inp.hand) want -= this.psi * (Math.abs(inp.steer) < 0.1 ? 2.6 : 0.5);
    this.r = damp(this.r, want, inp.hand ? 5 : 8, dt);
    const slide = clamp(-this.v * 13 + this.r * this.u, -grip, grip);
    this.v += (slide - this.r * this.u) * dt;
    this.ay = damp(this.ay, slide, 14, dt);
    this.drift = damp(this.drift, clamp(Math.abs(this.v) / 9), 8, dt);

    const c = Math.cos(this.psi), sn = Math.sin(this.psi);
    // v é a velocidade para a direita do carro
    const sdot = (this.u * c - this.v * sn) / Math.max(0.5, 1 - this.bend * this.n);
    this.s += sdot * dt; this.n += (this.u * sn + this.v * c) * dt;
    this.psi = clamp(this.psi + (this.r - this.bend * sdot) * dt, -1.1, 1.1);

    const lim = ROAD.wall - 0.99 - Math.abs(sn) * 1.2;
    if (Math.abs(this.n) > lim) {
      const side = Math.sign(this.n), into = Math.max(0, (this.u * sn + this.v * c) * side);
      // a mureta endireita o carro e devolve um pouco do impacto
      this.n = side * lim; if (this.psi * side > 0) this.psi *= 0.35; this.v = -side * Math.min(4, into * 0.3);
      this.r = this.bend * this.u; this.u *= 1 - clamp(into * 0.0075, 0, 0.22) - 0.12 * dt; this.vr += side * into * 0.10;
      onWall(into, side);
    }
    this.suspend(dt, track, shocks);
  }

  /** Quatro molas com amortecedor; a transferência de peso inclina a carroceria em frenagem e curva. */
  private suspend(dt: number, track: Track, shocks: Shock[]) {
    let F = 0, P = this.ax * H_CG, R = this.ay * H_CG;
    const c = Math.cos(this.psi), sn = Math.sin(this.psi);
    for (const w of this.wheels) {
      // as ondas têm efeito lateral atenuado para não tombar o carro
      const at = this.s + w.y * c - w.x * sn, g = Car.ground(track, at, this.n + w.y * sn + w.x * c, []) + 0.55 * Car.shock(at, this.n + w.x * 0.35, shocks);
      const corner = this.heave + this.pitch * w.y + this.roll * w.x;
      const comp = REST + g - corner, vel = clamp((comp - w.comp) / dt, -6, 6);
      w.vel = vel; w.comp = comp; w.ground = g; w.air = comp < -DROOP + REST * 0.4;
      w.travel = clamp(comp - REST, -DROOP, STOP);
      if (comp > 0) {
        const f = clamp(K * comp + (vel > 0 ? D_BUMP : D_REB) * vel + (comp > REST + STOP ? 90 * (comp - REST - STOP) : 0), 0, 0.95 * G);
        F += f; P += f * w.y; R += f * w.x;
      }
      w.spin += (w.air ? this.u * 1.15 : this.u) / WHEEL_R * dt;
    }
    this.vh += (F - G) * dt; this.heave += this.vh * dt;
    // fim de curso: o batente segura a carroceria antes de ela encostar no asfalto
    const over = Math.max(...this.wheels.map(w => w.comp)) - REST - STOP;
    if (over > 0) { this.heave += over * Math.min(1, dt * 45); if (this.vh < 0) this.vh *= Math.exp(-28 * dt); this.vp *= Math.exp(-6 * dt); this.vr *= Math.exp(-6 * dt); }
    this.vp += (P / I_PITCH) * dt; this.pitch += this.vp * dt;
    this.vr += (R / I_ROLL) * dt; this.roll += this.vr * dt;
    const lim = (x: number, m: number) => clamp(x, -m, m);
    if (Math.abs(this.pitch) > 0.24) { this.pitch = lim(this.pitch, 0.24); this.vp *= -0.2; }
    if (Math.abs(this.roll) > 0.3) { this.roll = lim(this.roll, 0.3); this.vr *= -0.2; }
  }

  /** Velocidade lateral em relação à pista. */
  get drifting() { return this.u * Math.sin(this.psi) + this.v * Math.cos(this.psi); }
}
