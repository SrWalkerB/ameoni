import { clamp, damp, lerp, noise1, rng, smooth } from './math.ts';
import type { Car } from './car.ts';
import { ROAD } from './track.ts';

/** Medidas do gorila-oni em metros, já na escala do jogo. `hip` e `stand`: altura da bacia de quatro e em pé. */
export const COL = { k: 1.12, front: 14, handX: 10.2, handF: 9.5, footX: 6.8, footF: -7.5, hip: 16.4, stand: 19.6, handR: 3.5, footR: 2.8 };
/** Raio do soco no chão: fora dele o carro escapa. */
export const GOLPE = 3.3;
const W = ROAD.walk, EDGE = ROAD.half - 3.2;

/** Mão ou pé. `side` é o lado do próprio corpo (+1 direita). A posição está em coordenadas da pista. */
export interface Limb {
  hand: boolean; side: number; s: number; n: number; y: number; planted: boolean; attack: boolean; wall: boolean; curl: number; /** Segundos desde o último apoio. */ rest: number;
  fs: number; fn: number; fy: number; ts: number; tn: number; t: number; T: number; lift: number;
  /** Onde a mão aparece de fato na tela; só quem desenha preenche. */ vis?: { s: number; n: number; y: number };
}
/** Lugar marcado para um golpe. `soft`: é a queda de algo arremessado, não um soco. */
export interface Mark { soft?: boolean; /** Segundos de aviso antes do lançamento. */ pre?: number; s: number; n: number; r: number; t: number; T: number }
/** irrompe: sai de dentro de um prédio lá na frente. encara: ruge e arremessa. investida: vem de encontro ao carro. vira: gira
 *  depois que o carro passa. persegue: corre atrás e emparelha para golpear. demolir: salta de fachada em fachada adiante. salto: passa por cima do carro.
 *  poleiro: sobe num terraço lá na frente, arremessa de cima e salta para a avenida. barrado: esmurra a comporta que se fechou. */
export type Mood = 'oculto' | 'irrompe' | 'encara' | 'investida' | 'vira' | 'persegue' | 'demolir' | 'salto' | 'poleiro' | 'barrado';

/** Falas ao mundo: rugido, salto, parede estourada, pedaço arrancado, bote, mordida, pouso no terraço, terraço cedendo e murro na comporta. */
export type Say = 'roar' | 'leap' | 'burst' | 'rip' | 'lunge' | 'snap' | 'pouso' | 'cede' | 'murro';
/** O que o colosso pede ao mundo. */
export interface Stage {
  plant(L: Limb, power: number, r: number, h: number): void;
  scar(s: number, n: number, r: number, h: number): void;
  say(what: Say, s: number, n: number, y: number, side: number): void;
  /** Carro leve ao alcance da mão, ou null. A referência é viva: acompanha o carro andando. */
  seize(s: number, n: number, reach: number): Prey | null;
  hold(L: Limb, prey: Prey | null): number; launch(id: number, s: number, n: number, T: number, shards: number, torre?: number): void;
  /** Faz desabar o prédio mais perto de `s` neste lado; falso se não houver o que derrubar. */ ruina(s: number, side: number): boolean;
  cling(s: number, side: number, y: number, tower: number, few: boolean): void; tower(T: number): { id: number; s: number; side: number } | null;
  /** Há prédio na beira da calçada deste lado? Nas praças, não. */
  wall(s: number, side: number): boolean;
  /** Primeiro prédio baixo de terraço livre entre `a` e `b`, para ele subir. */ terrace(a: number, b: number): { s: number; side: number; y: number } | null;
  /** Onde fica a comporta que encerra a fuga; Infinity quando a corrida não tem fim. */ readonly meta: number;
}

export interface Prey { id: number; s: number; n: number }
export interface Toss { t: number; L: Limb; side: number; pick: number; y: number; id: number; prey: Prey | null; from: 'rua' | 'fachada' | 'corrida' | 'terraco'; /** Em vez do carro, mira a base desta torre. */ torre?: { s: number; side: number }; /** Onde vai cair: já se sabe enquanto o braço ainda está armando. */ mira?: { s: number; n: number; ds: number; dn: number; T: number } }
/** Emparelhado com o carro. `near`: já está ao lado; `t` conta a partir daí. */
export interface Flank { side: number; near: boolean; t: number; next: number; blows: number; done: number; bit: boolean }
interface Leap { ts: number; tn: number; ty: number; T: number; apex: number }

const TAU = Math.PI * 2, wrap = (a: number) => a - TAU * Math.round(a / TAU), frac = (x: number) => x - Math.floor(x);
/** Momento do ciclo em que cada membro toca o chão: mão esquerda, mão direita, pé esquerdo, pé direito. */
export const TOUCH = [0, .13, .50, .58];
/** Distância em metros que o corpo avança sobre um apoio, e tempos da mordida em segundos. */
const TRAVEL = 21; export const BITE = { lock: .50, snap: 1.42, end: 2.06 };

export class Colosso {
  s = -400; n = 0; y = 0; v = 0; yaw = 0; stand = 0; mouth = 0; mood: Mood = 'oculto'; moodT = 0; time = 0; phase = 0; level = 0; razed = -1e9;
  limbs: Limb[] = []; marks: Mark[] = []; air: null | { t: number; T: number; fs: number; fn: number; fy: number; ts: number; tn: number; ty: number; apex: number } = null; cling = 0; act: null | Toss = null; flank: null | Flank = null;
  /** Para a animação: fração do ciclo no chão, segundos desde a última aterrissagem e sua força, preparo do salto (0 a 1) e lado da parede. */
  stance = .4; landT = 99; landK = 0; wind = 0; side = 1; skid = 0; turn = false; biteN = 0;
  private rnd: () => number; private cool = 2; private yawT = 0; private said = false; private groove = 0; private wide = 0; private slam = false; private tower = -1; private burst = false; private hop = 0; private coil: null | { t: number; T: number; f: () => Leap } = null; private swap = 0; private near = 1; /** Arremessos ou murros já dados nesta ação. */ volley = 0; private desce = false; private plano = 0; /** Altura do terraço em que está, ou 0 no chão. */ roof = 0;
  /** Mordida: segundos desde o início, ou -1. `crouch`: 0 altura do galope, 1 rente ao chão. */
  lunge = -1; crouch = 0; /** Onde está o carro, para os passos não caírem em cima dele. */ private alvo = { s: 0, n: 0, u: 0 };

  constructor(private seed: number) {
    this.rnd = rng(seed + 77);
    for (const hand of [true, false]) for (const side of [-1, 1]) this.limbs.push({ hand, side, s: this.s, n: 0, y: 0, planted: true, attack: false, wall: false, curl: hand ? 1 : 0, rest: 9, fs: 0, fn: 0, fy: 0, ts: 0, tn: 0, t: 0, T: 1, lift: 0 });
  }

  /** Metros entre o colosso e o carro: positivo quando ele vem atrás, negativo quando está à frente. */
  gap(car: Car) { const d = car.s - this.s; return d >= 0 ? Math.max(0, d - COL.front) : Math.min(0, d + COL.front); }
  get visible() { return this.mood !== 'oculto'; }
  /** Tempo até o próximo golpe. */
  get cooldown() { return this.cool; }
  /** Ponto do corpo (à frente, à direita) em coordenadas da pista. */
  at(f: number, x: number): [number, number] { const c = Math.cos(this.yaw), q = Math.sin(this.yaw); return [this.s + f * c - x * q, this.n + f * q + x * c]; }
  private home(L: Limb): [number, number] { return this.at(L.hand ? COL.handF : COL.footF, L.side * (L.hand ? COL.handX : COL.footX + this.wide * 2.6)); }
  private go(m: Mood) { this.mood = m; this.moodT = 0; this.said = false; this.slam = false; this.act = null; this.lunge = -1; this.flank = null; this.coil = null; this.roof = 0; this.desce = false; this.volley = 0; }

  step(dt: number, car: Car, w: Stage) {
    this.time += dt; this.moodT += dt; this.cool -= dt; this.landT += dt; for (const L of this.limbs) L.rest += dt; Object.assign(this.alvo, { s: car.s, n: car.n, u: car.u }); const u = Math.max(car.u, 24), d = this.s - car.s;
    let want = 0, rate = 2, standT = 0, mouthT = .12, nT = 0, nr = 1.6; this.wind = 0;
    switch (this.mood) {
      case 'oculto': if (this.moodT > (this.level ? .4 : 2.6) && !car.dead) { // sai de dentro de um prédio, do lado da rua
        const T = 1.15, ts = car.s + u * T + clamp(u * 4.4, 190, 330); this.side = this.rnd() < .5 ? 1 : -1; if (!w.wall(ts, this.side)) this.side *= -1;
        this.s = ts + 5; this.n = this.side * (W + 22); this.y = 3; this.yaw = this.yawT = -this.side * Math.PI / 2; this.burst = false; for (const L of this.limbs) { const [s, n] = this.home(L); Object.assign(L, { s, n, y: 6, planted: false, wall: false, attack: false, T: 0 }); } this.go('irrompe'); this.leap({ ts, tn: 0, ty: 0, T, apex: 10 }, w); } break;
      case 'irrompe': if (!this.burst && Math.abs(this.n) < W + 6) { this.burst = true; w.say('burst', this.s, this.side * (W + .6), 16, this.side); } mouthT = .7; standT = .4; break;
      case 'encara': { // aterrissa, ergue-se, ruge batendo no peito e então arremessa ou parte para cima
        this.yawT = Math.PI; const T = this.moodT, D = d - COL.front; standT = this.stoop || T < .26 ? 0 : 1; rate = 2.4; mouthT = T > .55 && T < 1.85 ? 1 : .22;
        if (T > .6 && !this.said) { this.said = true; w.say('roar', this.s, this.n, 34, 0); }
        if (!this.act && (T > 2.0 || (T > .75 && D < u * 1.5))) { if (!car.dead && D > u * 1.7 && D < 460 && (car.u > 20 || T < 6) && this.swap++ % 2 === 0) this.grab(w, 'rua'); else if (T > 2.0 || D < u * 1.5) this.go('investida'); } break; }
      case 'investida': {
        this.yawT = Math.PI; want = car.dead && d < 24 ? 0 : -lerp(26, 38, Math.min(1, this.level / 4)); rate = 2.2; mouthT = .85; nT = clamp(car.n * .4, -5, 5); const T = 1.3, close = car.u - this.v, ttc = (d - COL.front) / Math.max(close, 8);
        if (ttc < 1.62 && !this.slam && !car.dead) { // soco no ponto em que o carro vai passar; o outro lado fica livre
          this.slam = true; const sf = this.s + this.v * .62, n = clamp(car.n + car.drifting * .3, -EDGE, EDGE), L = this.limbs.find(q => q.hand && q.side * (n - this.n) < 0) ?? this.limbs[0]; this.strike(L, Math.max(car.s + car.u * T + 3, sf - 24), n, T); }
        if (this.slam) { want = -4; rate = 4; this.wide = damp(this.wide, 1, 6, dt); standT = .45; }
        if (d < -3 && !this.limbs.some(L => L.attack && L.t < L.T * .8)) this.go('vira'); break; }
      case 'vira': this.yawT = 0; mouthT = .6; if (!this.air && !this.coil && !this.said) { this.said = true; this.jump(.20, () => ({ ts: Math.max(this.s + 26, car.s + car.u * .95 - 58), tn: 0, ty: 0, T: .95, apex: 9 })); } else if (!this.air && !this.coil) { this.go('persegue'); this.cool = .5; this.phase = .9; } break;
      case 'persegue': {
        this.yawT = 0; const g = this.gap(car), hit = this.marks.find(m => m.t < m.T && !m.soft); let F = this.flank; standT = this.act && !this.stoop ? .3 : 0; want = car.u + clamp((g - (car.dead ? 3 : 25 + 8 * noise1(this.time * .4, this.seed))) * .95, -32, 58); rate = 3.2; mouthT = .5 + .4 * Math.sin(this.time * 2.1) ** 2;
        if (car.dead) { this.flank = F = null; this.lunge = -1; if (g < 9) { standT = 1; mouthT = 1; if (!this.said) { this.said = true; w.say('roar', this.s, this.n, 34, 0); } break; } }
        nT = F || g < 10 ? clamp(car.n + this.near * (this.lunge > .2 ? 14 : 19), 4 - W, W - 4) : clamp(car.n, -8, 8) * .6 + 1.6 * Math.sin(this.time * .9);
        if (F) { // emparelha pelo lado, golpeia à vista do jogador e morde
          nr = 2.8; const ds = car.s - 5 - this.s, wide = Math.abs(this.n - nT) < 4; rate = 5; want = car.u + clamp((F.near || wide ? ds : ds - 38) * 2.2, -45, 72); if (!F.near && Math.abs(ds) < 8) { F.near = true; F.t = 0; w.say('roar', this.s, this.n, 24, 0); } if (F.near) F.t += dt; else if (this.moodT > 26) this.flank = null;
          if (F.near && F.t > F.next && this.lunge < 0) {
            if (F.done < F.blows) { const T = 1.4, L = this.limbs.find(q => q.hand && q.side === -F!.side)!; if (this.strike(L, car.s + car.u * T + lerp(0, 6, this.rnd()), clamp(car.n + car.drifting * .25 + F.side * lerp(.2, 1.7, this.rnd()), -EDGE, EDGE), T)) { F.done++; F.next = F.t + T + .55; } }
            else { F.bit = true; this.lunge = 0; } }
          if (this.lunge >= 0) { const t0 = this.lunge, t = (this.lunge += dt); mouthT = t < .25 ? .3 : t < BITE.snap - .05 ? 1 : 0; if (t0 < .3 && t >= .3) w.say('lunge', this.s, this.n, 12, F.side); if (t < BITE.lock) this.biteN = clamp(car.n + F.side * .7, -EDGE, EDGE); if (t0 < BITE.snap && t >= BITE.snap) w.say('snap', car.s + .6, this.biteN, 1.4, F.side); if (t > BITE.end) { this.lunge = -1; this.flank = null; this.cool = .9; } }
          break; }
        if (hit) want = clamp((hit.s - 20 - this.s) / Math.max(hit.T - hit.t, .15), car.u * .7, 175);
        if (this.cool < 0 && !this.act && !hit && g > 6 && g < 60) { if (this.swap++ % 2 === 0) { this.grab(w, 'corrida'); this.cool = 1.8 + this.rnd() * .5; } else { this.near = Math.abs(car.n) < 2 ? (this.rnd() < .5 ? 1 : -1) : -Math.sign(car.n); this.flank = { side: this.near, near: false, t: 0, next: .3, blows: 1 + (this.level > 0 && this.rnd() < .6 ? 1 : 0), done: 0, bit: false }; } }
        if (!hit && !this.act && !car.dead && car.s < w.meta - 1500) { // terraço à frente, salto por cima ou fachadas, em rodízio
          const wait = this.level ? 4.5 : 3.5, vez = this.plano % 5, sobe = vez === 1 || vez === 4, p = sobe && this.moodT > wait ? w.terrace(car.s + u * 6.7, car.s + u * 8.8) : null;
          if (p) { this.level++; this.plano++; this.go('poleiro'); this.side = p.side; this.jump(.24, () => ({ ts: p.s - 1, tn: p.side * (W + 9.4), ty: p.y, T: 1.9, apex: 34 })); }
          else if (this.moodT > wait + (sobe ? 7 : 0)) { this.level++; this.plano++; this.go(vez === 2 ? 'salto' : 'demolir'); } } break; }
      case 'poleiro': { // de cima do prédio, de frente para o carro: arremessa com uma mão e com a outra e desce no asfalto
        const T = this.landT, ttc = d / u; this.yawT = this.air && !this.desce && this.air.t < 1.05 ? 0 : Math.PI; standT = this.air ? .3 : T < .34 || this.stoop ? 0 : 1; rate = 5; mouthT = this.air ? .35 : T > .30 && T < 1.0 ? 1 : .45; if (this.air || !this.roof) break;
        if (T > .32 && !this.said) { this.said = true; w.say('roar', this.s, this.n, this.y + 34, 0); }
        if (this.act || this.coil) break;
        if (T > .5 && this.volley < 3 && ttc > 3.05 && !car.dead) { this.volley++; this.grab(w, 'terraco'); }
        else if (T > .5 && (ttc < 2.9 || T > 8 || car.dead)) this.jump(.30, () => { this.desce = true; this.roof = 0; w.say('cede', this.s, this.n, this.y, this.side); const T = 1.12; return { ts: car.s + car.u * T + clamp(car.u * 1.02, 48, 82), tn: clamp(car.n * .3, -3.5, 3.5), ty: 0, T, apex: 9 }; });
        break; }
      case 'barrado': // a comporta caiu na frente dele: esmurra o aço, escala a muralha e ruge lá de cima, apoiado nos pilares
        if (this.moodT > 1.65) { const T = this.moodT - 1.65, k = smooth(0, 1.0, T); this.roof = 1; this.yawT = 0; standT = 1; mouthT = T > 1.0 && T < 3.4 ? 1 : .35 + .3 * Math.sin(this.time * 2.3) ** 2; if (T > .95 && !this.said) { this.said = true; w.say('roar', this.s, this.n, 62, 0); }
          this.y = damp(this.y, 27 * k, 9, dt); this.s = damp(this.s, w.meta - 13, 5, dt); this.n = damp(this.n, 0, 5, dt);
          for (const L of this.limbs) { const q = L.hand ? clamp(T * 1.5 - (L.side > 0 ? .28 : 0)) : k; L.planted = true; L.attack = L.wall = false; L.T = 0; L.rest = .05; L.s = damp(L.s, w.meta - (L.hand ? 1.5 : 6.6), 7, dt); L.n = damp(L.n, L.side * (L.hand ? 16.8 : 6.2), 8, dt); L.y = damp(L.y, (L.hand ? 52 : this.y) * (L.hand ? smooth(0, .7, q) : 1), 12, dt); L.curl = L.hand ? .75 : 0; } break; }
        this.yawT = 0; standT = 1; mouthT = .5 + .5 * Math.sin(this.time * 3) ** 2; nT = 0; want = clamp((w.meta - 19 - this.s) * 4, -10, 60); rate = 7; if (this.moodT > .55 && this.cool < 0) { this.cool = .95; this.volley++; w.say('murro', w.meta, this.volley % 2 ? 5 : -5, 11, this.volley % 2 ? 1 : -1); } break;
      case 'demolir': {
        this.yawT = this.air && this.air.t < .85 ? 0 : this.side * (this.turn ? 2.45 : 1.2); standT = this.air ? .3 : 1; mouthT = this.air ? .3 : .9; if (this.air) break;
        if (this.limbs[0].wall || this.limbs[1].wall) { this.v = 0; this.wind = clamp(1 - this.cling / .34); if ((this.cling -= dt) > 0) break; } else if (!this.ready) { want = car.u + 30; rate = 2; break; }
        if (this.moodT > 12 || car.dead) { this.go('salto'); break; }
        // alterna: escala, vira para o carro e arremessa um pedaço da fachada; derruba um prédio; esfarela outra fachada
        const T = 1.42, q = this.hop++ % 3, thr = q === 0, t = thr ? null : w.tower(T); this.turn = thr; this.tower = t?.id ?? -1; const from = this.side; this.side = t ? t.side : this.rnd() < .78 ? -from : from; const ts = t ? t.s : Math.max(this.s + 18, car.s + u * (T + (thr ? 2.75 : 1.8)) + this.rnd() * 10); if (!t && !w.wall(ts, this.side)) this.side *= -1; if (this.limbs[0].wall || this.limbs[1].wall) w.ruina(this.s, from); this.leap({ ts, tn: this.side * (W - 2.4), ty: t ? 3 : thr ? 5 + this.rnd() * 6 : 3 + this.rnd() * 9, T, apex: 13 }, w); break; }
      case 'salto': this.yawT = this.air && this.air.t > .55 ? Math.PI : 0; mouthT = .8; if (!this.said) { if (!this.limbs[0].wall && !this.ready) { want = car.u + 20; rate = 2; break; } this.said = true; const T = d < 0 ? 2.05 : 1.4; this.leap({ ts: car.s + u * T + clamp(u * 4.2, 185, 320), tn: 0, ty: 0, T, apex: d < 0 ? 32 : 15 }, w); } break;
    }
    if (this.coil && !this.air) { const c = this.coil; c.t += dt; this.wind = clamp(c.t / c.T); want = 0; rate = 5; if (c.t >= c.T) { this.coil = null; this.leap(c.f(), w); } }
    if (this.mood !== 'investida') this.wide = damp(this.wide, 0, 3, dt);
    this.crouch = damp(this.crouch, this.lunge >= 0 ? smooth(0, .5, this.lunge) * (1 - smooth(1.15, 1.6, this.lunge)) : 0, 9, dt); this.stand = damp(this.stand, standT, 5, dt); this.mouth = damp(this.mouth, mouthT, mouthT < this.mouth ? 22 : 9, dt); this.yaw = wrap(this.yaw + wrap(this.yawT - this.yaw) * (1 - Math.exp(-(this.air ? 4.2 : 6) * dt)));

    if (this.air) this.fly(dt, w);
    else if (this.roof) this.v = 0;
    else if (this.visible && !this.limbs[0].wall && !this.limbs[1].wall) {
      this.v = damp(this.v, want, rate, dt); this.s += this.v * dt; this.y = damp(this.y, 0, 8, dt); this.n = damp(this.n, nT, nr, dt);
      if (this.skid > 0) this.drag(dt, w); else this.gallop(dt);
    }
    if (this.act) this.toss(dt, car, w);
    this.move(dt, w);
    if (this.y < 5 && this.visible) this.razed = Math.max(this.razed, this.s + 8);
    this.marks = this.marks.filter(m => (m.t += dt) < m.T + .3);
  }

  /** A comporta fechou na cara dele. */
  barra() { this.air = null; this.go('barrado'); this.v = 0; this.y = 0; this.landT = 0; this.landK = .7; for (const L of this.limbs) if (!L.planted) { const [s, n] = this.home(L); Object.assign(L, { s, n, y: 0, planted: true, attack: false, wall: false, T: 0, rest: 0 }); } }
  // --- locomoção ---
  /** Correndo, só salta quando as pernas estão empurrando o chão. */
  private get ready() { const p = frac(this.phase); return Math.abs(this.v) < 12 || p > .84 || p < .02; }
  /** Encolhe por `T` segundos e então salta para onde `f` disser. */
  private jump(T: number, f: () => Leap) { this.coil = { t: 0, T, f }; }
  private leap(o: Leap, w: Stage) { this.air = { t: 0, T: o.T, fs: this.s, fn: this.n, fy: this.y, ts: o.ts, tn: o.tn, ty: o.ty, apex: o.apex }; this.skid = 0; w.say('leap', this.s, this.n, this.y, 0); for (const L of this.limbs) if (!L.attack) { L.planted = false; L.wall = false; L.T = 0; } }
  private fly(dt: number, w: Stage) {
    const a = this.air!; a.t += dt; const q = clamp(a.t / a.T); this.s = lerp(a.fs, a.ts, q); this.n = lerp(a.fn, a.tn, smooth(0, 1, q)); this.y = lerp(a.fy, a.ty, q) + 4 * a.apex * q * (1 - q); this.v = (a.ts - a.fs) / a.T; if (q < 1) return;
    this.air = null; this.act = null; this.landT = 0;
    if (this.mood === 'demolir') { // agarra a fachada: mãos em cima, pés embaixo
      this.landK = .6; this.cling = this.tower >= 0 ? .72 : this.turn ? 1.78 : .72; w.cling(this.s, this.side, this.y + COL.stand + 6, this.tower, this.turn); this.v = 0;
      for (const L of this.limbs) this.grip(L); if (this.turn) this.grab(w, 'fachada'); return; }
    if (this.mood === 'poleiro' && !this.desce) { // cai de quatro no terraço e se ergue na beirada
      this.landK = .9; this.roof = this.y = a.ty; this.v = 0; this.yaw = Math.PI; for (const L of this.limbs) { const [s, n] = this.at(L.hand ? 9.2 : -7, L.side * (L.hand ? 7.6 : 6.4)); Object.assign(L, { s, n, y: a.ty, planted: true, attack: false, wall: false, rest: 0, curl: L.hand ? 1 : 0 }); } w.say('pouso', this.s, this.n, a.ty, this.side); return; }
    const hard = this.mood === 'vira' ? .10 : .30; this.landK = this.mood === 'vira' ? .5 : 1; this.skid = this.mood === 'vira' ? 0 : 1.5; this.groove = 0; this.v *= this.mood === 'irrompe' ? 0 : this.mood === 'poleiro' ? .25 : .62;
    for (const L of this.limbs) { const [s, n] = this.at(L.hand ? 9 : -5, L.side * (L.hand ? 7.4 : 5.8)); L.s = s; L.n = n; L.y = 0; L.planted = true; L.attack = false; L.wall = false; L.rest = 0; L.curl = L.hand ? .1 : 0; w.plant(L, hard * .55, L.hand ? 3.6 : 3.2, .75); }
    w.plant({ ...this.limbs[0], s: this.s, n: this.n, attack: hard > .2 }, hard, 6.5, .9); if (this.mood === 'irrompe') w.ruina(this.s, this.side); if (this.mood === 'irrompe' || this.mood === 'salto' || this.mood === 'poleiro') this.go('encara');
  }
  /** Desliza cravando mãos e pés no asfalto e abre sulcos. */
  private drag(dt: number, w: Stage) {
    this.skid -= dt; if (Math.abs(this.v) < 7) this.skid = 0; this.groove += Math.abs(this.v) * dt; const mark = this.groove > 2.4; if (mark) this.groove = 0;
    for (const L of this.limbs) if (L.planted && !L.wall) { const [s, n] = this.at(L.hand ? 9 : -5, L.side * (L.hand ? 7.4 : 5.8)); L.s = damp(L.s, s, 14, dt); L.n = damp(L.n, n, 14, dt); if (mark) w.scar(L.s, L.n, L.hand ? 1.9 : 1.6, .55); }
  }
  /** Galope: as mãos caem uma após a outra, o corpo passa por cima delas e os pés empurram. Cada apoio fica fixo no chão. */
  private gallop(dt: number) {
    const v = Math.abs(this.v); if (v < 5) { this.stance = .5; this.phase = .9; for (const L of this.limbs) { const [s, n] = this.home(L); if (L.hand && this.mood === 'encara' && this.moodT > .3 && !this.act && L.planted) { L.s = damp(L.s, s, 6, dt); L.n = damp(L.n, n, 6, dt); continue; } if (L.planted && !L.attack && this.act?.L !== L && Math.hypot(L.s - s, L.n - n) > 3.5 && !this.limbs.some(q => q !== L && q.hand === L.hand && !q.planted)) this.swing(L, s, n, .46, 4.5); } return; }
    const Tc = clamp(62 / v, .74, 1.2), st = this.stance = Math.min(.52, TRAVEL / (v * Tc)); this.phase += dt / Tc;
    this.limbs.forEach((L, i) => { const p = frac(this.phase - TOUCH[i]); if (!L.planted || L.attack || this.act?.L === L || p < st || L.rest < .06) return; const T = (1 - p) * Tc, [s, n] = this.home(L), A = this.alvo; if (T < .12) return; const ts = s + this.v * (T + st * Tc / 2); let tn = n + (this.rnd() - .5) * 1.4; if (this.mood === 'persegue' && Math.abs(ts - A.s - A.u * T) < 15 && Math.abs(tn - A.n) < 6) tn = A.n + (this.n >= A.n ? 6 : -6); this.swing(L, ts, tn, T, L.hand ? 7.5 : 5.2); });
  }
  private swing(L: Limb, ts: number, tn: number, T: number, lift: number) { L.planted = false; L.attack = false; L.wall = false; L.t = 0; L.T = T; L.fs = L.s; L.fn = L.n; L.fy = L.y; L.ts = ts; L.tn = tn; L.lift = lift; }
  /** Devolve a mão ao galope depois de um arremesso, já contando com o avanço do corpo. */
  private back(L: Limb, T: number) { const [s, n] = this.home(L); this.swing(L, s + this.v * T, n, T, 1); }
  /** Soco com alvo marcado: o punho sobe, paira e desce de uma vez. */
  private strike(L: Limb, ts: number, tn: number, T: number) { if (L.attack || this.act?.L === L) return false; this.swing(L, ts, tn, T, 0); L.attack = true; L.curl = 1; this.marks.push({ s: ts, n: tn, r: GOLPE, t: 0, T }); return true; }

  // --- arremesso ---
  /** De quatro mesmo encarando: curvado para pegar algo no chão. */
  get quadrupede() { return this.stoop; }
  /** Curvado até o chão para pegar um carro. */
  private get stoop() { const a = this.act; return !!a && (!!a.prey || a.from === 'terraco') && a.t < a.pick + .06; }
  /** Crava a mão ou o pé na fachada; de costas para ela, os lados se invertem. */
  private grip(L: Limb) { L.wall = true; L.planted = false; L.T = 0; L.rest = 0; L.ts = this.s + (L.hand ? 5 : 0) - L.side * this.side * 5.5; L.tn = this.side * (L.hand ? W + .2 : W - .2); L.fy = this.y + COL.stand + (L.hand ? 16 + L.side * 2 : -11 + L.side * 1.5); }
  /** Correndo atrás, arranca um pedaço de prédio e o joga por cima do carro na base de uma torre. */
  derruba(w: Stage, s: number, side: number) { if (this.mood !== 'persegue' || this.act || this.flank || this.air || this.coil || s - this.s < 90) return false; this.grab(w, 'corrida', true); if (this.act) (this.act as Toss).torre = { s, side }; return !!this.act; }
  /** Pega munição: um carro da rua, se houver um por perto, ou um pedaço de prédio. */
  private grab(w: Stage, from: Toss['from'], pedra = false) {
    if (from === 'terraco') { const L = this.limbs[this.volley % 2 ? 1 : 0]; this.act = { t: 0, L, side: this.side, pick: .42, y: this.y, id: -1, prey: null, from }; L.planted = false; L.T = 0; return; }
    const reach = from === 'corrida' ? 6 : 0, prey = from === 'fachada' || pedra ? null : w.seize(this.s + reach, this.n, 24), face = Math.cos(this.yaw) < 0 ? -1 : 1;
    let side = from === 'fachada' ? this.side : prey ? (prey.n >= this.n ? 1 : -1) : this.rnd() < .5 ? 1 : -1; if (!prey && from !== 'fachada' && !w.wall(this.s + reach, side)) side *= -1; const L = this.limbs.find(q => q.hand && q.side === (from === 'fachada' ? side : side * face))!;
    if (L.attack) return; this.act = { t: from === 'fachada' ? -.2 : 0, L, side, pick: prey ? .62 : .46, y: 17 + this.rnd() * 7, id: -1, prey, from }; L.planted = false; L.T = 0;
  }
  private toss(dt: number, car: Car, w: Stage) {
    const a = this.act!, L = a.L, t0 = a.t; a.t += dt; const t = a.t, P = a.pick, wall = a.from === 'fachada', Y = this.y + lerp(COL.hip, COL.stand, this.stand); if (t < 0) return; L.planted = false; L.T = 0;
    if (t >= P && t0 < P + .60 && !car.dead && !a.torre) { // o alvo acompanha o carro enquanto o braço arma e trava no lançamento
      const over = a.from === 'corrida', T = over ? 1.55 : clamp(Math.abs(L.s - car.s) / 150, 1.45, 1.85), m = a.mira ??= { s: 0, n: car.n, ds: over ? lerp(38, 62, this.rnd()) : lerp(-2, 9, this.rnd()), dn: lerp(-1.4, 1.4, this.rnd()), T };
      m.T = T; m.s = car.s + car.u * (T + Math.max(0, P + .60 - t)) + m.ds; m.n = damp(m.n, clamp(car.n + car.drifting * .4 + m.dn, -EDGE, EDGE), 7, dt);
    }
    if (t < P) { // alcança o carro no chão ou enterra a mão na fachada
      L.curl = lerp(L.curl, .1, 1 - Math.exp(-12 * dt)); if (a.from === 'terraco') { [L.ts, L.tn] = this.at(7.5, L.side * 9.5); L.fy = this.y + lerp(9, 1.2, smooth(0, P, t)); } else if (a.prey) { L.ts = a.prey.s; L.tn = a.prey.n; L.fy = lerp(7, 1, smooth(P * .45, P, t)); } else { L.ts = this.s + (wall ? -7 : a.from === 'corrida' ? 9 : -5); L.tn = a.side * lerp(W - 8, W, smooth(P * .3, P, t)); L.fy = wall ? this.y + 25 : a.y; }
    } else if (t < P + .46) { // arranca e arma o braço por cima do ombro
      if (t0 < P) { if (a.prey && Math.abs(a.prey.s - this.s) > 40) { this.act = null; this.back(L, .35); return; } if (!a.prey) w.say('rip', L.ts, a.from === 'terraco' ? L.tn : a.side * (W + .4), L.fy, a.side); a.id = w.hold(L, a.prey); L.wall = false; }
      L.curl = .55; const q = (t - P) / .46, [s, n] = this.at(lerp(2, -7, q), L.side * lerp(13, 7.5, q)); L.ts = s; L.tn = n; L.fy = Y + lerp(12, 21, q);
    } else { // solta
      const q = clamp((t - P - .46) / .14), [s, n] = this.at(lerp(4, 18, q), L.side * 3); L.ts = s; L.tn = n; L.fy = Y + lerp(20, 4, q * q);
      if (t0 < P + .60 && t >= P + .60) {
        L.curl = 0; if (a.torre) { w.launch(a.id, a.torre.s - 3, a.torre.side * (W + 1.5), clamp((a.torre.s - this.s) / 170, .9, 1.5), 0, a.torre.s); a.id = -1; } else { const { s: ts, n: tn, T } = a.mira ?? { s: car.s + 40, n: car.n, T: 1.4 }; a.mira = undefined;
        w.launch(a.id, ts, tn, T, a.prey ? 0 : wall || a.from === 'terraco' ? 2 : 1); this.marks.push({ s: ts, n: tn, r: 2.3, t: 0, T, soft: true, pre: .6 }); a.id = -1; } }
    }
    if (t > P + .95) { this.act = null; if (wall) this.grip(L); else if (this.roof) { const [s, n] = this.at(9.2, L.side * 7.6); Object.assign(L, { s, n, y: this.roof, planted: true, rest: 9 }); } else this.back(L, .42); }
  }

  // --- membros ---
  private move(dt: number, w: Stage) {
    for (const L of this.limbs) {
      if (L.planted) continue;
      if (L.T > 0) {
        L.t += dt; const q = clamp(L.t / L.T);
        if (L.attack) { // recolhe atrás do ombro, paira e desaba no alvo acelerando até o fim
          const f = Math.cos(this.yaw) < 0 ? 1 : 0, [us, un] = this.at(lerp(-1, 5, smooth(.3, .6, q)) + f * 3, L.side * 9.5), hi = this.y + COL.hip + 21, up = smooth(0, .48, q), dn = clamp((q - .64) / .36) ** 2.3, arc = Math.sqrt(dn); L.s = lerp(lerp(L.fs, us, up), L.ts, arc); L.n = lerp(lerp(L.fn, un, up), L.tn, arc); L.y = lerp(lerp(L.fy, hi, up), 0, dn);
        } else { // fica para trás ao soltar o chão, passa alto e volta um pouco antes de bater
          const k = smooth(0, .9, q) + .06 * Math.sin(Math.PI * clamp((q - .55) / .45)), h = q < .42 ? smooth(0, .42, q) : 1 - ((q - .42) / .58) ** 2.4; L.s = lerp(L.fs, L.ts, k); L.n = lerp(L.fn, L.tn, smooth(0, 1, q)) + (L.n >= this.n ? 1 : -1) * (L.hand ? 1.7 : .9) * Math.sin(Math.PI * q); L.y = L.fy * (1 - smooth(0, .5, q)) + L.lift * h; L.curl = damp(L.curl, L.hand ? (q < .75 ? .35 : .9) : 0, 11, dt); }
        if (q >= 1) { L.planted = true; L.rest = 0; L.s = L.ts; L.n = L.tn; L.y = 0; w.plant(L, L.attack ? .26 : Math.abs(this.v) > 12 ? .05 : .03, L.attack ? 4.4 : L.hand ? 2.7 : 2.3, L.attack ? .95 : .5); L.attack = false; }
        continue;
      }
      if (this.act?.L !== L && !L.wall) { // no ar: impulso para trás, corpo recolhido no alto e tudo esticado para receber o chão
        const a = this.air, q = a ? a.t / a.T : .5, up = this.mood === 'demolir', tuck = Math.sin(Math.PI * clamp((q - .08) / .74)); let f: number, x: number, y: number;
        if (L.hand) { f = q < .3 ? lerp(-3, 12, smooth(0, .3, q)) : lerp(12, up ? 14 : 13, q); x = lerp(11.5, up ? 7 : 9, q) + 2.5 * tuck; y = COL.hip + (q < .3 ? lerp(-8, 15, smooth(0, .3, q)) : lerp(15, up ? 17 : -8, smooth(.35, 1, q) ** 1.6)); }
        else { f = lerp(-17, up ? 3 : 1.5, smooth(.12, .8, q)); x = lerp(5.2, 7, q) + tuck; y = lerp(-1.5, up ? 5 : 1, q) + 7.5 * tuck; }
        const [s, n] = this.at(f, L.side * x); L.ts = s; L.tn = n; L.fy = this.y + y; L.curl = damp(L.curl, L.hand ? (q < .2 ? .7 : .12) : 0, 8, dt); }
      const r = 1 - Math.exp(-(L.wall ? 24 : 17) * dt), base = this.air ? this.v * dt : this.act?.L === L ? this.v * dt : 0; L.s += base; L.s += (L.ts - L.s) * r; L.n += (L.tn - L.n) * r; L.y += (L.fy - L.y) * r;
    }
  }

  // --- ensaio, para a página de animações ---
  /** Põe o colosso numa ação isolada, perto de `car`. */
  rehearse(name: string, car: Car, w: Stage) {
    const chase = () => { this.go('persegue'); this.air = null; this.skid = 0; this.yaw = this.yawT = 0; this.y = 0; this.n = 0; this.s = car.s - 40; this.v = car.u; this.cool = 1e9; this.moodT = -1e9; for (const L of this.limbs) { const [s, n] = this.home(L); Object.assign(L, { s, n, y: 0, planted: true, attack: false, wall: false, T: 0, rest: 9 }); } };
    const front = (d: number) => { chase(); this.yaw = this.yawT = Math.PI; this.v = 0; this.s = car.s + d; for (const L of this.limbs) { const [s, n] = this.home(L); L.s = s; L.n = n; } };
    this.marks = []; this.landT = 99; this.lunge = -1; this.stand = 0;
    if (name === 'galope') chase();
    else if (name === 'soco') { chase(); this.near = car.n > 0 ? -1 : 1; this.n = car.n + this.near * 19; this.s = car.s - 12; this.flank = { side: this.near, near: false, t: 0, next: .3, blows: 2, done: 0, bit: false }; }
    else if (name === 'mordida') { chase(); this.near = car.n > 0 ? -1 : 1; this.n = car.n + this.near * 19; this.s = car.s - 12; this.flank = { side: this.near, near: false, t: 0, next: .3, blows: 0, done: 0, bit: false }; }
    else if (name === 'arremesso') { if (this.mood !== 'persegue') chase(); this.grab(w, 'corrida'); }
    else if (name === 'surge') { this.go('oculto'); this.air = null; this.level = 1; this.moodT = 9; }
    else if (name === 'rugido') { front(300); this.go('encara'); this.landT = 0; this.landK = 1; }
    else if (name === 'investida') { front(260); this.go('investida'); }
    else if (name === 'vira') { front(-6); this.go('vira'); }
    else if (name === 'escala') { chase(); this.s = car.s + 60; this.hop = 1; this.go('demolir'); this.phase = .9; this.v = 5; }
    else if (name === 'terraco') { chase(); this.s = car.s - 30; const p = w.terrace(car.s + 330, car.s + 1200); if (p) { this.go('poleiro'); this.side = p.side; this.leap({ ts: p.s - 1, tn: p.side * (W + 9.4), ty: p.y, T: 1.9, apex: 34 }, w); } }
    else if (name === 'salto') { if (this.mood !== 'persegue') chase(); this.go('salto'); }
  }
}
