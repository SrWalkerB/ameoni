import { BITE, type Colosso, type Limb } from '../sim/colosso';
import { clamp, damp, smooth } from '../sim/math';
import { beat } from './onibraco';

const TAU = Math.PI * 2;
/** Curva suave por pontos (tempo, valor, tempo, valor...), sem quinas: tangentes calculadas pelos vizinhos. */
export function curve(t: number, ...p: number[]) {
  const n = p.length / 2; if (t <= p[0]) return p[1]; if (t >= p[n * 2 - 2]) return p[n * 2 - 1]; let i = 0; while (t > p[i * 2 + 2]) i++;
  const T = (k: number) => p[k * 2], V = (k: number) => p[k * 2 + 1], tan = (k: number) => (k <= 0 || k >= n - 1 ? 0 : (V(k) - V(k - 1)) * (V(k + 1) - V(k)) <= 0 ? 0 : (V(k + 1) - V(k - 1)) / (T(k + 1) - T(k - 1)));
  const h = T(i + 1) - T(i), x = (t - T(i)) / h, x2 = x * x, x3 = x2 * x; return V(i) * (2 * x3 - 3 * x2 + 1) + tan(i) * h * (x3 - 2 * x2 + x) + V(i + 1) * (3 * x2 - 2 * x3) + tan(i + 1) * h * (x3 - x2);
}
/** Mola com amortecimento: `f` em Hz e `z` abaixo de 1 passa do ponto e volta, como uma massa pesada. */
export class Spring {
  v = 0; constructor(public x = 0) {}
  to(y: number, f: number, z: number, dt: number) { const w = TAU * f, n = Math.max(1, Math.ceil(dt * w / .5)), h = dt / n; for (let i = 0; i < n; i++) { this.v += (w * w * (y - this.x) - 2 * z * w * this.v) * h; this.x += this.v * h; } return this.x; }
}

/** Velocidade com que se aproxima de um alvo a `e` de distância: proporcional de perto, e de longe só o que ainda dá para frear. */
const freia = (e: number, w: number, max: number) => Math.min(w * .5 * e, Math.sqrt(1.1 * max * e));
/** Valores com massa: perseguem um alvo móvel sem atraso em velocidade constante, com aceleração limitada e freando a tempo. Um salto do alvo vira um movimento rápido, nunca um corte. */
export class Massa {
  readonly x: number[]; private v: number[]; private y: number[]; private vy: number[]; private da: number[]; private on = false;
  /** `w`: firmeza em rad/s; `max`: aceleração por s²; `solta`: distância a partir da qual desiste e reaparece no alvo; `pulo`: mudança de velocidade que denuncia um salto do alvo. */
  constructor(private n: number, private w: number, private max: number, private solta = 1e9, private pulo = 95) { const z = () => new Array(n).fill(0); this.x = z(); this.v = z(); this.y = z(); this.vy = z(); this.da = z(); }
  zera() { this.on = false; }
  /** Batente no primeiro valor. */
  minimo(m: number) { if (this.x[0] < m) { this.x[0] = m; this.v[0] = Math.max(0, this.v[0]); } return this.x[0]; }
  to(t: number[], dt: number) {
    const { n, x, v, y, vy, da, w, max } = this; let e = 0; for (let i = 0; i < n; i++) e += (t[i] - x[i]) ** 2; if (!this.on || e > this.solta ** 2) { for (let i = 0; i < n; i++) { x[i] = y[i] = t[i]; v[i] = vy[i] = da[i] = 0; } this.on = true; return x; } if (dt <= 0) return x;
    let s = 0; for (let i = 0; i < n; i++) s += ((t[i] - y[i]) / dt - da[i]) ** 2; const firme = s < this.pulo ** 2; for (let i = 0; i < n; i++) { da[i] = (t[i] - y[i]) / dt; if (firme) vy[i] = da[i]; }
    const N = Math.max(1, Math.ceil(dt * w / .4)), h = dt / N;
    for (let k = 1; k <= N; k++) { const q = k / N; let d = 0; for (let i = 0; i < n; i++) d += (y[i] + (t[i] - y[i]) * q - x[i]) ** 2; d = Math.sqrt(d); const g = d > 1e-6 ? freia(d, w, max) / d : 0; let m = 0; const A = vy.map((u, i) => { const a = ((y[i] + (t[i] - y[i]) * q - x[i]) * g + u - v[i]) * 2 * w; m += a * a; return a; }); m = Math.sqrt(m); const c = m > max ? max / m : 1; for (let i = 0; i < n; i++) { v[i] += A[i] * c * h; x[i] += v[i] * h; } }
    for (let i = 0; i < n; i++) y[i] = t[i]; return x;
  }
}
type T3 = [number, number, number]; const cruz = (a: number[], b: number[]): T3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], uni = (a: number[]): T3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** Direção com massa: gira em arco até o alvo, com aceleração angular limitada. */
export class Rumo {
  x: T3 = [0, 1, 0]; private v: T3 = [0, 0, 0]; private y: T3 = [0, 1, 0]; private vy: T3 = [0, 0, 0]; private da: T3 = [0, 0, 0]; private on = false;
  constructor(private w: number, private max: number) {}
  zera() { this.on = false; }
  to(a: number, b: number, c: number, dt: number) {
    const t = uni([a, b, c]), { w, max } = this; if (!this.on) { this.x = [...t]; this.y = t; this.v = [0, 0, 0]; this.vy = [0, 0, 0]; this.da = [0, 0, 0]; this.on = true; return this.x; } if (dt <= 0) return this.x;
    const r = cruz(this.y, t), sn = Math.hypot(...r), an = Math.atan2(sn, this.y[0] * t[0] + this.y[1] * t[1] + this.y[2] * t[2]) / dt, d = r.map(q => q / (sn || 1) * an) as T3; if (Math.hypot(d[0] - this.da[0], d[1] - this.da[1], d[2] - this.da[2]) < 5) this.vy = d; this.da = d;
    const N = Math.max(1, Math.ceil(dt * w / .4)), h = dt / N, v = this.v;
    for (let k = 1; k <= N; k++) {
      const q = k / N, g = uni([0, 1, 2].map(i => this.y[i] + (t[i] - this.y[i]) * q)), x = this.x; let e = cruz(x, g), s = Math.hypot(...e); const co = x[0] * g[0] + x[1] * g[1] + x[2] * g[2], ang = Math.atan2(s, co); if (s < 1e-3 && co < 0) { e = cruz(x, Math.abs(x[1]) < .9 ? [0, 1, 0] : [1, 0, 0]); s = Math.hypot(...e); }
      const f = s > 1e-7 ? freia(ang, w, max) / s : 0, A = [0, 1, 2].map(i => (e[i] * f + this.vy[i] - v[i]) * 2 * w), m = Math.hypot(...A), l = m > max ? max / m : 1; for (let i = 0; i < 3; i++) v[i] += A[i] * l * h; const tw = v[0] * x[0] + v[1] * x[1] + v[2] * x[2]; for (let i = 0; i < 3; i++) v[i] -= x[i] * tw;
      const o = cruz(v, x); this.x = uni([x[0] + o[0] * h, x[1] + o[1] * h, x[2] + o[2] * h]);
    }
    this.y = t; return this.x;
  }
}

/** Para que lado um cotovelo ou joelho dobra: acompanha o giro do membro e só roda em torno dele, sem nunca virar do avesso. */
export class Dobra {
  private p: T3 = [0, 1, 0]; private d: T3 = [0, 0, 1]; private v = 0; private on = false;
  constructor(private w: number, private max: number) {}
  zera() { this.on = false; }
  /** `D`: direção do membro (unitária); `t`: lado pedido. */
  to(D: T3, t: number[], dt: number): T3 {
    const plano = (q: number[]): [T3, number] => { const k = q[0] * D[0] + q[1] * D[1] + q[2] * D[2], r = [q[0] - D[0] * k, q[1] - D[1] * k, q[2] - D[2] * k]; return [uni(r), Math.hypot(...r) / (Math.hypot(q[0], q[1], q[2]) || 1)]; }, [g, forca] = plano(t);
    if (!this.on) { this.on = true; this.p = g; this.d = D; this.v = 0; return g; }
    // leva a dobra anterior junto com o giro do membro
    const e = cruz(this.d, D), c = 1 + this.d[0] * D[0] + this.d[1] * D[1] + this.d[2] * D[2]; let p = this.p; if (c > 1e-3) { const a = cruz(e, p), b = cruz(e, a); p = [0, 1, 2].map(i => p[i] + a[i] + b[i] / c) as T3; } p = plano(p)[0]; this.d = D;
    const s = cruz(p, g), ang = Math.atan2(s[0] * D[0] + s[1] * D[1] + s[2] * D[2], p[0] * g[0] + p[1] * g[1] + p[2] * g[2]) * Math.min(1, forca * 4), N = Math.max(1, Math.ceil(dt * this.w / .4)), h = dt / N; let feito = 0;
    for (let k = 0; k < N; k++) { const r = ang - feito, a = (Math.sign(r) * freia(Math.abs(r), this.w, this.max) - this.v) * 2 * this.w; this.v += Math.max(-this.max, Math.min(this.max, a)) * h; feito += this.v * h; }
    const q = cruz(D, p), C = Math.cos(feito), S = Math.sin(feito); return (this.p = uni([0, 1, 2].map(i => p[i] * C + q[i] * S)));
  }
}

/** Canais do corpo. f, r, y: deslocamento da bacia para a frente, direita e cima (m). p: bacia; s: coluna; h: cabeça. Sufixos p, y, r: inclinar (positivo ergue a frente), girar (positivo para a esquerda) e tombar (positivo desce a esquerda), em radianos. */
const CH = ['f', 'r', 'y', 'pp', 'py', 'pr', 'sp', 'sy', 'sr', 'hp', 'hy', 'hr'] as const; type Ch = typeof CH[number];
export type Body = Record<Ch, number>;
const zero = (): Body => ({ f: 0, r: 0, y: 0, pp: 0, py: 0, pr: 0, sp: 0, sy: 0, sr: 0, hp: 0, hy: 0, hr: 0 });

/** Transforma o estado da simulação em pose do corpo: ciclo de galope, golpes, saltos e reações, somados em camadas. */
export class OniAnim {
  readonly out = zero(); stand = new Spring(); private run = 0; private slide = 0; private wind = 0; private off = zero(); private offT = 9; private key = ''; /** Deslocamentos em metros e giros em radianos, com a massa do tronco. */ private desl = new Massa(3, 24, 420, 1e9, 60); private giros = new Massa(9, 24, 46, 1e9, 6); private wall = 0;
  /** Segundos desde o fim do último soco de cada mão (esquerda, direita). */
  private tail = [9, 9];

  update(c: Colosso, dt: number): Body {
    const B = zero(), add = (o: Partial<Body>, k = 1) => { for (const n in o) B[n as Ch] += o[n as Ch]! * k; }, p = c.phase, w = (x: number) => Math.cos(TAU * x), wall = c.limbs[0].wall || c.limbs[1].wall, ground = !c.air && !wall;
    this.run = damp(this.run, ground && c.skid <= 0 ? clamp((Math.abs(c.v) - 4) / 24) : 0, c.air ? 16 : 7, dt); this.slide = damp(this.slide, ground && c.skid > 0 && c.landT > .3 && Math.abs(c.v) > 8 ? 1 : 0, 7, dt); this.wall = damp(this.wall, wall ? 1 : 0, 8, dt); this.wind = damp(this.wind, c.wind, c.wind > this.wind ? 14 : 24, dt); const st = this.stand.to(c.stand, 1.7, .62, dt), a = this.run;
    // postura de base: de quatro ou em pé
    add({ pp: -.56 + .50 * st, sp: -.68 + .58 * st });
    // galope: a frente desce sobre as mãos, a coluna dobra para trazer as pernas e estica no empurrão
    if (a > .001) { const flex = .30 * w(p - .46) + .07 * w(2 * (p - .46)), up = -.17 * w(p - .17); add({ pp: up + flex * .5, sp: -flex, y: 1.5 * w(p - .95) + .55 * w(2 * (p - .18)), f: 1.1 * w(p - .97), pr: .055 * w(p - .32), py: .05 * w(p - .07), sy: -.10 * w(p - .07), sr: -.07 * w(p - .30), hp: -.55 * up + .5 * flex + .05 * w(p - .28), hr: .04 * w(p - .4) }, a); }
    // parado: respiração e troca de peso
    { const k = 1 - a, t = c.time; add({ sp: .028 * Math.sin(t * 1.9), y: .16 * Math.sin(t * 1.9 - .5), pr: .022 * Math.sin(t * .83), r: .45 * Math.sin(t * .83), sy: .03 * Math.sin(t * .61 + 1), hp: .03 * Math.sin(t * 1.9 - 1.1), hr: .035 * Math.sin(t * .7) }, k); }
    // impulso: encolhe antes de saltar
    add({ y: -4.4, pp: -.10, sp: -.30, hp: .30 }, this.wind); if (this.wall > .01) add({ y: .8 * this.wind, f: -1.5 * this.wind }, this.wall);
    if (c.air) { const q = c.air.t / c.air.T, up = c.mood === 'demolir' ? 1 : 0; add({ pp: curve(q, 0, .34, .22, .16, .6, -.10, 1, .02 + .2 * up), sp: curve(q, 0, .34, .16, .22, .45, -.34, .8, .02, 1, .12), hp: curve(q, 0, .1, .4, .25, 1, -.05), pr: .10 * Math.sin(TAU * q) * c.side, sy: .16 * c.side * Math.sin(Math.PI * q), y: curve(q, 0, 0, .3, 1.2, 1, 0) }); }
    // aterrissagem: afunda, segura o peso e volta passando um pouco do ponto
    if (c.landT < 1.2) { const L = c.landT, k = c.landK * (wall ? .75 : 1); add({ y: curve(L, 0, -1.6, .08, -5.4, .24, -4.3, .52, .9, .78, -.25, 1.05, 0), pp: curve(L, 0, 0, .08, -.10, .24, -.14, .52, .06, .85, 0), sp: curve(L, 0, .05, .10, -.36, .26, -.26, .56, .12, .9, 0), hp: curve(L, 0, 0, .13, -.32, .36, .16, .7, 0) }, k); if (wall) add({ sr: c.side * curve(L, 0, 0, .1, .16, .4, -.05, .8, 0), r: c.side * curve(L, 0, 0, .1, 1.6, .45, -.3, .8, 0) }, k); }
    add({ pp: .12, sp: .10, y: -2.3, hp: -.12, pr: .05 * Math.sin(c.time * 9), sr: .04 * Math.sin(c.time * 13 + 1) }, this.slide);
    // rugido: recolhe, estoura para cima e bate no peito
    if (c.mood === 'encara') { const T = c.moodT, tr = smooth(.58, .7, T) * smooth(1.25, 1.05, T), b = beat(T); add({ sp: curve(T, .14, 0, .42, -.36, .66, .38, .86, .28, 1.16, .24, 1.34, 0) + .018 * tr * Math.sin(T * 61), y: curve(T, .14, 0, .42, -2.6, .66, 1.7, 1.16, 1.2, 1.4, 0), hp: curve(T, .14, 0, .40, -.42, .68, .50, 1.16, .40, 1.36, .05) + .03 * tr * Math.sin(T * 47), hr: .05 * tr * Math.sin(T * 23), pp: curve(T, .14, 0, .42, -.12, .68, .10, 1.2, .06, 1.4, 0) }); add({ sy: .20, sr: -.13, py: .06, r: .7, hr: .06 }, b); add({ y: -.5 }, Math.abs(b)); }
    // investida: corpo baixo e cabeça à frente
    if (c.mood === 'investida') add({ sp: -.06, hp: .10, y: -.7 }, smooth(0, .4, c.moodT));
    for (const L of c.limbs) if (L.hand) this.blow(L, dt, add);
    // arremesso: abaixa ou estica até a carga, gira o tronco para trás e chicoteia
    const A = c.act; if (A && A.t > 0) { const t = A.t, P = A.pick, sd = A.L.side, low = A.prey ? 1 : 0, k = A.from === 'fachada' ? .8 : 1; add({ sy: sd * curve(t, 0, 0, P, -.24, P + .38, -.64, P + .59, .50, P + .72, .56, P + 1.0, 0), sp: curve(t, 0, 0, P * .9, -.40 * low + .05, P + .12, -.10 * low, P + .38, .30, P + .59, -.36, P + .72, -.38, P + 1.0, 0), sr: sd * curve(t, 0, 0, P * .9, -.26 * low + .10, P + .38, .16, P + .60, -.18, P + 1.0, 0), y: curve(t, 0, 0, P * .9, -3.6 * low, P + .36, 1.5, P + .60, -1.6, P + 1.0, 0), py: sd * curve(t, 0, 0, P + .38, -.16, P + .62, .18, P + 1.0, 0), hy: -sd * curve(t, 0, 0, P + .38, -.3, P + .6, .2, P + 1, 0) }, k); }
    // mordida: recua, arma o pescoço e avança de lado sobre o carro
    const F = c.flank; if (F && c.lunge >= 0) { const l = c.lunge, S = F.side, h = BITE.snap, e = BITE.end; add({ r: -S * curve(l, 0, 0, .52, -1.3, h - .34, -2.0, h, 4.6, h + .16, 4.2, e, 0), y: curve(l, 0, 0, .50, .7, h - .34, 1.5, h, -5.4, h + .14, -5.0, e, 0), sy: S * curve(l, 0, 0, .50, -.08, h - .34, -.18, h, .52, h + .16, .46, e, 0), sr: S * curve(l, 0, 0, .50, -.12, h - .34, -.22, h, .34, h + .16, .28, e, 0), sp: curve(l, 0, 0, .50, .18, h - .34, .32, h, -.36, h + .16, -.30, e, 0), pp: curve(l, 0, 0, .50, .05, h - .34, .10, h, -.12, e, 0), hp: curve(l, 0, 0, .5, .2, h - .34, .34, h, -.05, h + .12, -.25, h + .3, .1, e, 0), hr: S * .22 * Math.sin(clamp((l - h) / .5) * Math.PI * 3) * smooth(h + .5, h, l) }); }
    // ao trocar de ação, a diferença entre a pose antiga e a nova se dissolve, sem salto
    const key = c.mood + (c.air ? 'a' : wall ? 'p' : 'c') + (A ? A.from : '') + (c.lunge >= 0 ? 'm' : ''); if (key !== this.key) { const novo = !this.key; this.key = key; for (const n of CH) this.off[n] = novo ? 0 : this.out[n] - B[n]; this.offT = 0; } else this.offT += dt; const d = Math.exp(-13 * this.offT) * (1 + 13 * this.offT); const m = this.desl.to([0, 1, 2].map(i => B[CH[i]] + this.off[CH[i]] * d), dt), g = this.giros.to(CH.slice(3).map(n => B[n] + this.off[n] * d), dt); CH.forEach((n, i) => { this.out[n] = i < 3 ? m[i] : g[i - 3]; }); return this.out;
  }
  /** Soco: gira o tronco para trás, abre o peito e despeja o peso do corpo; o recuo dura meio segundo. */
  private blow(L: Limb, dt: number, add: (o: Partial<Body>, k?: number) => void) {
    const i = L.side > 0 ? 1 : 0, sd = L.side; if (L.attack) { this.tail[i] = 0; const q = L.t / L.T; add({ sy: sd * curve(q, 0, 0, .46, -.42, .66, -.48, 1, .38), sp: curve(q, 0, 0, .46, .20, .66, .28, 1, -.40), sr: sd * curve(q, 0, 0, .48, .20, .66, .24, 1, -.26), y: curve(q, 0, 0, .48, 1.2, .66, 1.6, 1, -2.8), py: sd * curve(q, 0, 0, .5, -.12, 1, .10), f: curve(q, 0, 0, .55, -1.2, 1, 1.6), hp: curve(q, 0, 0, .6, .12, 1, -.10) }); return; }
    const t = (this.tail[i] += dt); if (t < .62) { const k = curve(t, 0, 1, .09, 1.16, .34, .34, .62, 0); add({ sy: sd * .38, sp: -.40, sr: -sd * .26, y: -2.8, py: sd * .10, f: 1.6, hp: -.10 }, k); }
  }
}
