import type { Colosso, Limb } from '../sim/colosso';
import { clamp, smooth } from '../sim/math';

/** Direções de um braço no referencial do tronco: [frente, para fora, cima]. u: braço, v: antebraço, h: mão, w: para onde a palma olha. c: 0 aberta, 1 punho. */
export interface Gesto { u: number[]; v: number[]; h: number[]; w: number[]; c: number }
const G = (u: number[], v: number[], h: number[], w: number[], c: number): Gesto => ({ u, v, h, w, c });
/** Cada pose foi desenhada para o antebraço aparecer inteiro de quem olha pela frente e para o cotovelo nunca dobrar para trás. */
const P = {
  recolhe: G([.55, .55, -.62], [.62, -.62, .30], [.55, -.55, .62], [-.6, -.3, .4], .85),
  abre: G([.16, .97, .16], [.34, .42, .84], [.22, .34, .92], [.95, -.10, .05], .12),
  peitoFora: G([.30, .93, -.10], [.90, -.28, .22], [.80, -.58, .10], [-.5, -.8, 0], 1),
  peitoBate: G([.24, .93, -.26], [.62, -.76, -.05], [-.05, -.98, -.10], [-.95, .05, -.2], 1),
  solto: G([.22, .52, -.82], [.42, .06, -.90], [.18, -.05, -.98], [-.55, -.80, 0], .45),
  tenso: G([.10, .74, -.66], [.66, .10, -.74], [.42, -.12, -.90], [-.30, -.92, .1], .30),
  impulso: G([-.62, .52, -.58], [-.30, .22, -.93], [-.45, .10, -.88], [.4, -.8, .2], .8),
  voo: G([.30, .82, .48], [.42, .40, .81], [.55, .30, .78], [.84, -.2, -.5], .10),
  agarra: G([.58, .50, .64], [.72, .08, .69], [.90, 0, .43], [.35, -.1, -.93], .16),
  pousa: G([.62, .52, -.58], [.52, .08, -.85], [.40, 0, -.92], [-.7, -.3, -.5], .55),
  escudo: G([.72, .52, .46], [.52, -.70, .49], [.45, -.62, .64], [-.6, -.3, .5], 1),
  arma: G([-.28, .80, .53], [-.34, .06, .94], [-.82, -.06, .56], [.55, -.1, .83], .55),
  solta: G([.62, .42, .66], [.90, .02, .43], [.96, 0, .26], [.26, 0, -.96], .20),
  segue: G([.72, .12, -.68], [.66, -.42, -.62], [.45, -.50, -.74], [-.6, -.5, -.3], .15),
  aponta: G([.72, .66, .20], [.90, .10, .42], [.96, .05, .28], [.1, -.2, -.97], .10),
  puxa: G([-.42, .72, -.55], [.55, .16, .20], [.62, -.10, .30], [-.2, -.95, 0], .8),
  soco: G([-.22, .72, .66], [-.46, -.02, .89], [-.30, -.05, .95], [.93, 0, .30], 1),
};
const norma = (a: number[]) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const entre = (a: Gesto, b: Gesto, t: number): Gesto => { const m = (x: number[], y: number[]) => norma([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]); return { u: m(a.u, b.u), v: m(a.v, b.v), h: m(a.h, b.h), w: m(a.w, b.w), c: a.c + (b.c - a.c) * t }; };
/** Quadros-chave: tempo, pose, tempo, pose... com entrada e saída macias. */
function linha(t: number, ...k: (number | Gesto)[]): Gesto { let i = 0; while (i + 2 < k.length && t > (k[i + 2] as number)) i += 2; const a = k[i + 1] as Gesto; if (i + 2 >= k.length || t <= (k[i] as number)) return a; return entre(a, k[i + 3] as Gesto, smooth(k[i] as number, k[i + 2] as number, t)); }
const mexe = (g: Gesto, f: number, o: number, y: number): Gesto => ({ ...g, u: norma([g.u[0] + f * .5, g.u[1] + o * .5, g.u[2] + y * .5]), v: norma([g.v[0] + f, g.v[1] + o, g.v[2] + y]) });

/** Pose pedida pelo momento, e quanto ela manda sobre o apoio calculado. `null`: a mão segue o chão, a parede ou o alvo. */
export function gesto(c: Colosso, L: Limb): { g: Gesto; k: number } | null {
  const sd = L.side, A = c.act, T = c.moodT, t0 = c.time;
  if (L.attack) { const q = L.t / L.T; return { g: linha(q, 0, P.puxa, .30, P.soco, .62, mexe(P.soco, -.18, .06, .1)), k: smooth(0, .16, q) * (1 - smooth(.62, .78, q)) }; }
  if (A && A.t > 0 && A.L === L) { const P0 = A.pick, t = A.t - P0; if (t < 0) return null; return { g: linha(t, 0, P.tenso, .24, P.arma, .46, mexe(P.arma, -.12, 0, .05), .61, P.solta, .80, P.segue, 1.1, P.tenso), k: smooth(0, .12, t) }; }
  if (A && A.t > 0 && A.from !== 'corrida' && !L.wall) { const t = A.t - A.pick; return t < -.12 ? c.mood === 'poleiro' ? { g: P.tenso, k: 1 } : null : { g: linha(t, -.12, P.tenso, .30, P.aponta, .48, P.aponta, .66, P.puxa, 1.0, P.tenso), k: smooth(-.12, .1, t) * (L.planted && c.mood !== 'poleiro' ? smooth(.4, .9, c.stand) : 1) }; }
  if (c.air) {
    const q = clamp(c.air.t / c.air.T), sobe = c.mood === 'demolir', a = Math.sin(t0 * 9 + sd * 1.3) * .05;
    if (c.mood === 'irrompe') return { g: linha(q, 0, P.escudo, .26, P.escudo, .48, P.abre, .72, mexe(P.voo, a, 0, a), .97, P.pousa), k: 1 };
    return { g: linha(q, 0, P.impulso, .14, P.impulso, .42, mexe(P.voo, a, a, 0), .70, mexe(sobe ? P.agarra : P.voo, 0, a, a), .97, sobe ? P.agarra : P.pousa), k: 1 };
  }
  if (c.mood === 'encara' && !A && T > .16 && !c.quadrupede) {
    const b = beat(T) * sd, bate = b > 0 ? b : 0, tr = smooth(.58, .7, T) * smooth(1.2, 1.02, T); let g = linha(T, .16, P.solto, .42, P.recolhe, .66, P.abre, 1.10, mexe(P.abre, .04 * Math.sin(t0 * 47 + sd) * tr, 0, .05 * Math.sin(t0 * 39) * tr), 1.27, P.peitoFora, 2.02, P.peitoFora, 2.4, P.tenso); if (bate) g = entre(g, P.peitoBate, bate); return { g, k: smooth(.16, .34, T) };
  }
  if (c.mood === 'poleiro' && c.landT > .34) { const s = Math.sin(t0 * 1.9 + sd * .7) * .05; return { g: mexe(c.landT < 1 && c.mouth > .6 ? entre(P.tenso, P.abre, .55) : P.tenso, s, -s, s * .6), k: smooth(.34, .6, c.landT) * (1 - c.wind) }; }
  if (c.mood === 'barrado') { // um murro com cada mão na comporta
    if (T > 1.65) return null; const q = clamp(1 - c.cooldown / .95), vez = (c.volley % 2 ? 1 : -1) === sd; return { g: vez ? linha(q, 0, P.soco, .16, P.soco, .5, P.tenso) : linha(q, 0, P.tenso, .5, P.puxa, .78, P.puxa, 1, P.soco), k: smooth(0, .3, T) * smooth(1.65, 1.45, T) };
  }
  if (c.mood === 'persegue' && c.stand > .55 && !A) return { g: P.tenso, k: smooth(.55, .9, c.stand) };
  return null;
}
/** Batidas no peito, de -1 (mão esquerda) a 1 (direita). */
export function beat(T: number) { return T < 1.24 || T > 2.06 ? 0 : Math.sin((T - 1.24) / .82 * Math.PI * 4) * smooth(1.24, 1.34, T) * smooth(2.06, 1.96, T); }
