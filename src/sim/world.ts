import { Car, type Input, type Shock } from './car.ts';
import { COL, Colosso, GOLPE, type Limb, type Prey, type Say, type Stage } from './colosso.ts';
import { clamp, hash, rng } from './math.ts';
import { ROAD, Track } from './track.ts';

export type Kind = 'seda' | 'taxi' | 'kei' | 'furgao' | 'caminhao' | 'onibus';
const SIZE: Record<Kind, [number, number]> = { seda: [4.6, 1.86], taxi: [4.6, 1.86], kei: [3.4, 1.5], furgao: [5, 1.95], caminhao: [10.8, 2.45], onibus: [11.2, 2.5] };
const heavy = (k: Kind) => k === 'caminhao' || k === 'onibus';

export interface Vehicle {
  id: number; kind: Kind; s: number; n: number; v: number; color: number; passed: boolean;
  wreck: null | { grip?: Limb; thrown?: boolean; t: number; vs: number; vn: number; vy: number; y: number; spin: [number, number, number]; rot: [number, number, number] };
}
export interface Bridge { s: number; broken: number; torii: boolean }   // broken: instante da queda, ou -1

/** Prédio que tomba sobre a avenida. t0 é o instante do disparo; a queda começa logo depois. */
export interface Fall { s: number; side: number; t0: number; slammed: boolean; gone: boolean }
/** Prédio da beira da calçada que desaba sobre a própria base. */
export interface Ruin { s: number; side: number; t0: number }
export const FALL = { wait: 0.42, time: 2.3, hinge: 14, split: 44, block: 120 };
export const RAMP = { len: 9.6, w: 6.4, h: 2.05 };
/** A cada três quarteirões, um prédio baixo de terraço livre com uma praça em frente: é onde o colosso sobe. `h`: altura do terraço. */
export const TERRACE = { h: 24, at: 60 };
export const terraceSide = (seed: number, q: number) => (q >= 2 && q % 3 === 2 ? (hash(q, seed + 90) < 0.5 ? 1 : -1) : 0);
/** Lado do próximo terraço. Os dois quarteirões antes dele ficam abertos desse lado, para o colosso aparecer inteiro de longe. */
const mirante = (seed: number, q: number) => (q % 3 === 2 ? 0 : terraceSide(seed, q - (q % 3) + 2));
/** Lado do prédio que cai no quarteirão `q`, ou 0 se nenhum cair ali: sempre em frente a uma praça. */
export const fallSide = (seed: number, q: number) => (q >= 3 && hash(q, seed + 60) < 0.95 ? -mirante(seed, q) : 0);
/** Distância da fuga até a comporta, em metros. */
export const FUGA = 8000;
/** Lado do quarteirão `q` que é uma praça aberta, sem prédios na frente, ou 0. */
export const plaza = (seed: number, q: number) => (terraceSide(seed, q) ? -terraceSide(seed, q) : q >= 2 ? mirante(seed, q) : 0);
/** Pedaço de prédio na pista. `land` é o instante em que toca o chão; a placa é baixa e serve de rampa. Os blocos que o colosso
 *  arranca ficam na mão (`held`) e depois voam de `from` até (s, n). */
export interface Rubble { id: number; kind: 'bloco' | 'placa' | 'laje' | 'rampa'; s: number; n: number; r: number; land: number; hit: boolean; held?: Limb; /** Vai bater na torre desta distância e derrubá-la. */ torre?: number; from?: { s: number; n: number; y: number; t: number } }
/** Cratera ou sulco no asfalto. A profundidade fica em metros; a borda levanta. */
export interface Scar { id: number; s: number; n: number; r: number; h: number; t: number }

export type Event =
  | { type: 'stomp'; s: number; n: number; power: number; attack: boolean; r: number }
  | { type: 'crash'; s: number; n: number; force: number }
  | { type: 'scrape'; s: number; n: number; side: number; force: number }
  | { type: 'near'; what: 'carro' | 'pisada'; gap: number }
  | { type: 'bridge'; s: number }
  | { type: 'wreck'; s: number; n: number }
  | { type: Say; s: number; n: number; y: number; side: number }
  | { type: 'win' }
  | { type: 'throw'; id: number }
  | { type: 'kick'; s: number; side: number }
  | { type: 'jump'; s: number; n: number; v: number }
  | { type: 'touch'; s: number; n: number; force: number }
  | { type: 'cut'; s: number; len: number; side: number; y: number }
  | { type: 'land'; s: number; n: number; r: number }
  | { type: 'slam'; s: number; side: number }
  | { type: 'smash'; s: number; side: number }
  | { type: 'rui'; s: number; side: number }
  | { type: 'raio'; s: number; side: number; torre: boolean }
  | { type: 'dano'; x: number }
  | { type: 'dead'; why: string };

/** Estado completo da partida. Não conhece tela, som nem teclado: pode rodar num servidor. */
export class World implements Stage {
  readonly track: Track; readonly car = new Car(); readonly col: Colosso;
  falls: Fall[] = []; ruins: Ruin[] = []; rubble: Rubble[] = []; scars: Scar[] = []; private fallQ = 3; private calma = 7; private trilha = 1e9; private vezRuina = 1; private rampS = 760; private limbHit = 0; private grit = 0;
  traffic: Vehicle[] = []; bridges: Bridge[] = []; shocks: Shock[] = []; events: Event[] = [];
  time = 0; near = 0; god = false; shield = false; /** Rua vazia, para a página de animações. */ quiet = false;
  private rnd: () => number; private nextId = 1; private spawnS = 170; private bridgeS = 420; private hurt = 0; private golpe = 0;

  /** Comporta no fim da fuga. `fecha`: 0 aberta, 1 no chão. `venceu`: instante em que o carro passou, ou -1. `dano`: quanto o carro sofre. */
  fecha = 0; venceu = -1; dano = 1;
  constructor(readonly seed: number, readonly meta = Infinity) {
    this.track = new Track(seed); this.col = new Colosso(seed); this.rnd = rng(seed + 5);
  }

  step(dt: number, input: Input) {
    if (!(dt > 0)) return; // quadro sem duração: dividir por dt espalharia NaN pelo carro inteiro
    this.time += dt; this.hurt -= dt;
    // sem bater por alguns segundos, o carro se recompõe só até o fim do quarto em que está: quarto perdido não volta
    if (this.hurt < -4 && !this.car.dead) this.car.integrity = Math.min(Math.ceil(this.car.integrity * 4 - 1e-6) / 4, this.car.integrity + 0.02 * dt);
    const { car, track } = this;
    for (const w of this.shocks) w.t += dt;
    this.shocks = this.shocks.filter(w => w.t < 2.2);
    car.step(dt, car.dead ? { steer: 0, gas: 0, brake: 0, nitro: false, hand: true } : input, track, this.shocks, (hit, side) => {
      this.events.push({ type: 'scrape', s: car.s, n: car.n + side, side, force: hit });
      if (hit > 6) this.damage(clamp((hit - 3) * 0.006, 0, 0.3), 'Você bateu na mureta');
    });
    this.ramps(dt); this.col.step(dt, car, this); this.sweep(dt); this.bump();
    this.stepTraffic(dt); this.stepBridges(); this.stepFalls(dt); this.stepRuina(dt); this.stepMeta(dt);
  }

  /** A comporta começa a descer quando o carro se aproxima e bate no chão logo atrás dele. */
  private stepMeta(dt: number) {
    const { car, col, meta } = this; if (!Number.isFinite(meta)) return; const d = meta - car.s;
    if (this.venceu < 0) { if (!car.dead) this.fecha = Math.max(this.fecha, 0.62 * clamp(1 - d / Math.max(car.u, 30) / 3.2)); if (d < -6 && !car.dead) { this.venceu = this.time; car.integrity = Math.max(car.integrity, 0.05); this.events.push({ type: 'win' }); } }
    else if (this.fecha < 1) { this.fecha = Math.min(1, this.fecha + dt * (0.5 + 3.4 * (this.time - this.venceu))); if (this.fecha >= 1) { this.events.push({ type: 'stomp', s: meta, n: 0, power: 0.3, attack: false, r: 4 }); if (col.mood !== 'barrado') col.barra(); } }
    if (col.s > meta - 18 && this.venceu >= 0 && !(col.mood === 'barrado' && col.moodT > 1.6)) { col.s = meta - 18; for (const L of col.limbs) L.s = Math.min(L.s, meta - 3); if (col.mood !== 'barrado') col.barra(); }
  }

  // --- pedidos do colosso ---
  plant(L: Limb, power: number, r: number, h: number) {
    const { car } = this; this.shocks.push({ s: L.s, n: L.n, t: 0, power }); this.scar(L.s, L.n, r, h); this.events.push({ type: 'stomp', s: L.s, n: L.n, power, attack: L.attack, r });
    const d = Math.hypot(car.s - L.s, car.n - L.n), R = L.attack ? GOLPE : (L.hand ? COL.handR : COL.footR) + 0.4;
    if (d < R) { car.vh = Math.min(6, car.vh + (L.attack ? 5.5 : 3)); car.vr += (car.n > L.n ? 1 : -1) * 4; car.u *= L.attack ? 0.6 : 0.9; this.limbHit = 1; if (L.attack) this.damage(this.pego() ? 9 : 0.26, 'Esmagado pelo colosso'); }
    else if (L.attack && d < R + 8) { this.near++; car.nitro = clamp(car.nitro + 0.22); this.events.push({ type: 'near', what: 'pisada', gap: d - R }); }
    for (const o of this.traffic) if (!o.wreck && Math.hypot(o.s - L.s, o.n - L.n) < R + 3) this.wreck(o, (o.s - L.s) * 1.6, (o.n - L.n) * 1.6 || 4, 13);
  }
  scar(s: number, n: number, r: number, h: number) { this.scars.push({ id: this.nextId++, s, n, r, h, t: this.time }); if (this.scars.length > 260) this.scars.shift(); }
  say(type: Say, s: number, n: number, y: number, side: number) {
    this.events.push({ type, s, n, y, side }); const { car } = this; // a mordida machuca se pegar; passando raspando, rende nitro
    if (type !== 'snap' || car.dead) return;
    if (Math.abs(car.n - n) < 2.4 && car.heave < 1.5) { const k = side || 1; car.v -= k * 11; car.vr -= k * 3.5; car.vh = Math.min(4, car.vh + 2.4); const x = this.pego() ? 9 : 0.2; car.u *= 0.8; this.events.push({ type: 'crash', s: car.s, n: car.n + k, force: 34 }); this.damage(x, 'Mordido pelo colosso'); }
    else { car.u += 4; car.nitro = clamp(car.nitro + 0.3); this.near++; this.events.push({ type: 'near', what: 'pisada', gap: 0.5 }); }
  }
  seize(s: number, n: number, reach: number): Prey | null { let best: Vehicle | null = null, d = reach; for (const o of this.traffic) { if (heavy(o.kind) || (o.wreck && (o.wreck.y > 2 || o.wreck.grip || o.wreck.thrown))) continue; const q = Math.hypot(o.s - s, (o.n - n) * 0.6); if (q < d) { d = q; best = o; } } return best; }
  hold(L: Limb, prey: Prey | null) {
    const o = prey && this.traffic.find(q => q.id === prey.id); if (o) { const k = () => (this.rnd() - 0.5) * 7; if (!o.wreck) this.events.push({ type: 'wreck', s: o.s, n: o.n }); o.passed = true; o.wreck = { grip: L, t: 0, vs: 0, vn: 0, vy: 0, y: 0, spin: [k(), k(), k()], rot: o.wreck?.rot ?? [0, 0, 0] }; return o.id; }
    const id = this.nextId++; this.rubble.push({ id, kind: 'bloco', s: 1e9, n: 0, r: 2.3 + this.rnd() * 0.5, land: Infinity, hit: false, held: L }); return id;
  }
  launch(id: number, s: number, n: number, T: number, shards: number, torre?: number) {
    const o = this.traffic.find(q => q.id === id && q.wreck?.grip), w = o?.wreck; if (o && w) { w.grip = undefined; w.thrown = true; w.vs = (s - o.s) / T; w.vn = (n - o.n) / T; w.vy = 10 * T - w.y / T; this.events.push({ type: 'throw', id }); return; }
    const r = this.rubble.find(q => q.id === id); if (!r?.held) return; const h = r.held.vis ?? { s: r.held.s, n: r.held.n, y: r.held.y + 5 }, from = { s: h.s, n: h.n, y: h.y, t: this.time }; r.from = from; r.held = undefined; r.torre = torre; r.s = s; r.n = n; r.land = this.time + T; this.events.push({ type: 'throw', id });
    // o pedaço se desfaz no ar; os estilhaços caem logo atrás e a faixa mais distante do alvo fica sempre livre
    const lanes = ROAD.lanes.slice().sort((a, b) => Math.abs(b - n) - Math.abs(a - n)).slice(1); for (let i = 0; i < shards; i++) this.rubble.push({ id: this.nextId++, kind: 'bloco', s: s + 7 + i * 9 + this.rnd() * 5, n: lanes[Math.floor(this.rnd() * lanes.length)] + (this.rnd() - 0.5), r: 0.8 + this.rnd() * 0.45, land: this.time + T + 0.08 + i * 0.1 + this.rnd() * 0.12, hit: false, from });
  }
  /** Há prédio encostado na calçada deste lado? */
  wall(s: number, side: number) { const q = Math.floor(s / FALL.block); return plaza(this.seed, q) !== side && !(terraceSide(this.seed, q) === side && s - q * FALL.block < 47); }
  terrace(a: number, b: number) { for (let q = Math.floor(a / FALL.block); q * FALL.block < b; q++) { const side = terraceSide(this.seed, q), s = q * FALL.block + TERRACE.at; if (side && s >= a && s <= b) return { s, side, y: TERRACE.h }; } return null; }
  tower(T: number) { const { car } = this, u = Math.max(car.u, 24), f = this.falls.find(q => { const a = (q.s - car.s) / u - T; return q.t0 < 0 && a > 2.6 && a < 4.2; }); return f ? { id: f.s, s: f.s, side: f.side } : null; }
  cling(s: number, side: number, y: number, tower: number, few: boolean) {
    const f = this.falls.find(q => q.s === tower && q.t0 < 0); if (f) { this.tomba(f); return; }
    // o impacto arranca a fachada e os pedaços caem nas faixas daquele lado; a faixa oposta fica livre
    const len = 20 + this.rnd() * 18, a = s - len * 0.4, lanes = ROAD.lanes.filter(n => n * side > 0 || (n * side > -4 && this.rnd() < 0.35)), N = few ? 2 : 3 + Math.floor(this.rnd() * 4); let last = -99; this.events.push({ type: 'cut', s: a, len, side, y });
    for (let i = 0; i < N; i++) { const at = a + (i + this.rnd() * 0.7) / N * len; if (at - last < 4) continue; last = at; this.drop(at, lanes[Math.floor(this.rnd() * lanes.length)] + (this.rnd() - 0.5) * 1.6, 0.8 + i * 0.08 + this.rnd() * 0.25); }
  }
  /** A torre perde a base e cai atravessada na avenida. O que se solta do topo já tem lugar marcado; sobram sempre duas faixas vizinhas livres, perto do carro. */
  private tomba(f: Fall) {
    f.t0 = this.time; this.calma = Math.max(this.calma, 4); this.events.push({ type: 'kick', s: f.s, side: f.side }); const N = ROAD.lanes.length, livre = clamp(this.faixa() + (this.rnd() < 0.5 ? -1 : 0), 0, N - 2);
    if (this.rnd() < 0.45) this.rubble.push({ id: this.nextId++, kind: 'rampa', s: f.s - 27, n: ROAD.lanes[clamp(livre, 1, 4)], r: RAMP.w / 2, land: this.time + 1.35, hit: false });
    ROAD.lanes.forEach((n, i) => { if (i !== livre && i !== livre + 1 && this.rnd() < 0.7) this.drop(f.s - 14 + this.rnd() * 30, n + (this.rnd() - 0.5), FALL.wait + FALL.time + 0.1 + this.rnd() * 0.4); });
  }
  /** Faixa em que o carro está, de 0 a 5. */
  private faixa() { return clamp(Math.round((this.car.n + 11.25) / 4.5), 0, 5); }
  /** Derruba o prédio mais perto de `s` sobre a própria base. Os pedaços ficam na calçada e na faixa de fora. */
  ruina(s: number, side: number) {
    const q = Math.floor(s / FALL.block); if (s < 60 || s > this.meta - 130 || terraceSide(this.seed, q) === side || this.ruins.some(r => r.side === side && Math.abs(r.s - s) < 30) || this.falls.some(f => f.side === side && Math.abs(f.s - s) < 24)) return false;
    this.ruins.push({ s, side, t0: this.time }); this.events.push({ type: 'rui', s, side });
    if (this.wall(s, side)) for (let i = this.rnd() < 0.5 ? 2 : 1; i > 0; i--) this.drop(s - 12 + i * 9 + this.rnd() * 5, side * (11.6 - this.rnd() * 1.4), 1.45 + this.rnd() * 0.5); return true;
  }
  /** Ritmo da destruição: por onde o colosso passa os prédios cedem, e a tempestade e as pedradas dele nunca deixam a avenida inteira por muito tempo. */
  private stepRuina(dt: number) {
    const { car, col } = this; this.ruins = this.ruins.filter(r => r.s > car.s - 340); if (this.quiet || car.dead || this.venceu >= 0) return; const u = Math.max(car.u, 24), d = col.s - car.s;
    if (col.visible && !col.roof && col.y < 6 && d > 25 && d < 330) { if (Math.abs(col.s - this.trilha) > 27) { this.trilha = col.s; this.vezRuina *= -1; if (!this.ruina(col.s + 12, this.vezRuina)) this.ruina(col.s + 12, -this.vezRuina); } } else this.trilha = 1e9;
    if ((this.calma -= dt) > 0 || car.s > this.meta - 700) return;
    const f = this.falls.find(q => { const a = (q.s - car.s) / u; return q.t0 < 0 && a > 2.7 && a < 4.2; });
    if (f && !col.flank) { if (col.derruba(this, f.s, f.side)) { this.calma = 6; return; } this.events.push({ type: 'raio', s: f.s, side: f.side, torre: true }); this.tomba(f); this.calma = 5 + this.rnd() * 2.5; return; }
    const s = car.s + u * (2 + this.rnd() * 1.2), side = this.rnd() < 0.5 ? 1 : -1; for (const k of [side, -side]) if (this.ruina(s, k)) { if (this.rnd() < 0.6) this.events.push({ type: 'raio', s, side: k, torre: false }); this.calma = 3 + this.rnd() * 2; return; }
    this.calma = 0.3;
  }
  /** O corpo varre o trânsito e as mãos e os pés apoiados são obstáculos para o carro. */
  private sweep(dt: number) {
    const { car, col } = this; this.limbHit -= dt; if (!col.visible) return;
    if (col.y < 4) for (const o of this.traffic) if (!o.wreck && Math.abs(o.s - col.s) < 11 && Math.abs(o.n - col.n) < 9.5) this.wreck(o, col.v * 0.5 + (o.s - col.s) * 1.2, (o.n - col.n) * 2.2 || 6, 9 + this.rnd() * 6);
    if (car.dead || this.limbHit > 0 || car.heave > 2.6 || col.mood === 'persegue' || col.mood === 'vira') return; // correndo atrás ou ao lado, ele desvia os passos do carro
    for (const L of col.limbs) { const R = (L.hand ? 2.5 : 2) + 0.3, dn = car.n - L.n; if (L.y > 2.5 || Math.abs(car.s - L.s) > R + 1.2 || Math.abs(dn) > R) continue; const side = dn >= 0 ? 1 : -1; this.limbHit = 1.4; this.events.push({ type: 'crash', s: L.s, n: L.n, force: car.u * 0.5 }); car.v += side * 9; car.vr += side * 3; car.vh += 1.5; car.u *= 0.8; this.damage(0.12, 'Você bateu no colosso'); break; }
  }
  /** Asfalto quebrado sob os pneus: solavanco proporcional ao tamanho do estrago. */
  private bump() { const { car } = this; if (this.time < this.grit) return; const c = this.scars.find(q => Math.abs(q.s - car.s) < q.r + 0.6 && Math.abs(q.n - car.n) < q.r * 0.8 + 0.6); if (!c) return; this.grit = this.time + 0.13; const k = Math.min(1, car.u / 60) * c.h; car.vh = Math.min(2.4, car.vh + 1.5 * k); car.vr += (this.rnd() - 0.5) * 3 * k; car.vp += (this.rnd() - 0.4) * 1.2 * k; car.u *= 1 - 0.015 * k;  }

  /** Quem quase para na frente dele não escapa do golpe seguinte. */
  private pego() { return this.car.u < 16; }
  private damage(x: number, why: string) {
    const { car } = this; x *= this.dano; if (this.venceu >= 0 || this.god || this.shield || car.dead) return;
    // o mesmo choque não cobra duas vezes; um golpe mais forte logo em seguida cobra a diferença
    const y = this.hurt > 0 ? x - this.golpe : x; if (y <= 0) return;
    this.golpe = x; this.hurt = 0.8; car.integrity = Math.max(0, car.integrity - y); this.events.push({ type: 'dano', x: y });
    if (car.integrity <= 0) { car.dead = true; this.events.push({ type: 'dead', why }); }
  }

  private wreck(o: Vehicle, vs: number, vn: number, vy: number) {
    const k = () => (this.rnd() - 0.5) * 9;
    o.wreck = { t: 0, vs: o.v + vs, vn, vy, y: 0, spin: [k(), k(), k()], rot: [0, 0, 0] };
    this.events.push({ type: 'wreck', s: o.s, n: o.n });
  }

  private stepTraffic(dt: number) {
    const { car } = this;
    while (!this.quiet && this.spawnS < Math.min(car.s + 620, this.meta - 60)) {
      const r = this.rnd(), kind: Kind = r < 0.34 ? 'seda' : r < 0.52 ? 'taxi' : r < 0.66 ? 'kei' : r < 0.83 ? 'furgao' : r < 0.93 ? 'caminhao' : 'onibus';
      const lane = ROAD.lanes[Math.floor(this.rnd() * ROAD.lanes.length)];
      const free = !this.traffic.some(o => Math.abs(o.s - this.spawnS) < 16 && Math.abs(o.n - lane) < 2);
      if (free) this.traffic.push({ id: this.nextId++, kind, s: this.spawnS, n: lane, v: 19 + 9 * this.rnd() - (heavy(kind) ? 3 : 0), color: this.rnd(), passed: false, wreck: null });
      this.spawnS += 26 + 56 * this.rnd() * (1 - 0.45 * clamp(car.s / 9000));
    }
    const ramps = this.rubble.filter(r => r.kind === 'rampa' && this.time > r.land - 0.6);
    for (const o of this.traffic) {
      const w = o.wreck;
      if (w?.grip) { const L = w.grip; o.s = L.s; o.n = L.n; w.y = Math.max(0, L.y + 1.5); for (let i = 0; i < 3; i++) w.rot[i] += w.spin[i] * 0.12 * dt; continue; } // na mão do colosso
      if (w) {
        w.t += dt; w.vy -= 20 * dt; w.y += w.vy * dt; o.s += w.vs * dt; o.n += w.vn * dt;
        if (w.y < 0 && w.thrown) { w.thrown = false; w.vs = clamp(w.vs, -30, 30); this.events.push({ type: 'land', s: o.s, n: o.n, r: 2.1 }); this.scar(o.s, o.n, 3.6, 0.7); this.shocks.push({ s: o.s, n: o.n, t: 0, power: 0.16 }); }
        // destroço não fica atravessado na rampa: escorrega para o lado
        for (const r of ramps) { const dn = o.n - r.n, Y = RAMP.w / 2 + 1.3; if (w.y < RAMP.h + 0.4 && Math.abs(o.s - r.s) < RAMP.len / 2 + 2 && Math.abs(dn) < Y) { const k = (dn >= 0 ? 1 : -1) * (Math.abs(r.n + (dn >= 0 ? Y : -Y)) > ROAD.wall - 1 ? -1 : 1); w.vn += k * 60 * dt; o.n += k * 9 * dt; } }
        if (w.y < 0) { w.y = 0; w.vy = Math.abs(w.vy) * 0.28; w.vs *= 0.72; w.vn *= 0.7; w.spin = w.spin.map(x => x * 0.55) as typeof w.spin; }
        if (!w.thrown && Math.abs(o.n) > ROAD.wall - 0.6) { o.n = Math.sign(o.n) * (ROAD.wall - 0.6); w.vn *= -0.4; }
        for (let i = 0; i < 3; i++) w.rot[i] += w.spin[i] * dt;
      } else {
        o.s += o.v * dt;
        // com o colosso por perto, os motoristas freiam e se jogam para as laterais
        if (this.col.visible && Math.abs(o.s - this.col.s) < 170 && this.col.mood !== 'demolir') { const side = Math.sign(o.n - (car.s < o.s && o.s - car.s < 120 ? car.n : 0)) || 1, k = 1 - Math.exp(-1.5 * dt); o.n += (side * (ROAD.wall - SIZE[o.kind][1] / 2 - 0.35) - o.n) * k * (this.shield ? 1 : 0.55); o.v = Math.max(9, o.v - 5 * dt); }
        for (const r of ramps) { const d = r.s - o.s, Y = RAMP.w / 2 + SIZE[o.kind][1] / 2 + 0.5; if (d > -RAMP.len && d < 75 && Math.abs(o.n - r.n) < Y) { const to = o.n >= r.n ? (r.n + Y > ROAD.wall - 1.2 ? -1 : 1) : r.n - Y < 1.2 - ROAD.wall ? 1 : -1; o.n += (r.n + to * Y - o.n) * (1 - Math.exp(-(d < 30 ? 5 : 2) * dt)) + to * 0.4 * dt; } }
        const ahead = this.traffic.find(q => q !== o && !q.wreck && Math.abs(q.n - o.n) < 1.5 && q.s > o.s && q.s - o.s < 14);
        if (ahead) o.v = Math.min(o.v, ahead.v);
      }
      if (car.dead) continue;
      const [L, W] = SIZE[o.kind], ds = car.s - o.s, dn = car.n - o.n, X = L / 2 + 2.05, Y = W / 2 + 0.93;
      if (Math.abs(ds) < X && Math.abs(dn) < Y && car.heave < (heavy(o.kind) ? 2.9 : 1.3) && (!w || w.y < 1.1)) {
        if (w) { // destroço no caminho: é arremessado, sem prender o carro
          const rel = Math.max(0, car.u - w.vs), side = dn >= 0 ? 1 : -1; w.vs = Math.max(w.vs, car.u * 1.08 + 7); w.vn = -side * (4 + rel * 0.08); w.vy = 3 + rel * 0.05; w.spin = w.spin.map(() => (this.rnd() - 0.5) * 8) as typeof w.spin;
          if (rel > 4) { this.events.push({ type: 'crash', s: (car.s + o.s) / 2, n: (car.n + o.n) / 2, force: rel * 0.6 }); car.u -= rel * 0.16; car.vr += side * rel * 0.02; this.damage(clamp(rel * 0.0012, 0.02, 0.07), 'Batida no trânsito'); }
          continue;
        }
        const rel = Math.max(0, car.u - o.v), mass = heavy(o.kind) ? 1.6 : o.kind === 'kei' ? 0.8 : 1, side = dn >= 0 ? 1 : -1;
        const graze = X - Math.abs(ds) > (Y - Math.abs(dn)) * 2.2;
        this.events.push({ type: 'crash', s: (car.s + o.s) / 2, n: (car.n + o.n) / 2, force: rel });
        this.wreck(o, graze ? rel * 0.2 : rel * 0.95 / mass, -side * (graze ? 5 : 3 + rel * 0.08), graze ? 2 : 3 + rel * 0.13 / mass);
        car.n = graze ? o.n + side * (Y + 0.02) : car.n + side * 0.15; car.v += side * (graze ? 4 : 2); car.vp += graze ? 0 : -rel * 0.03; car.vr += side * rel * 0.03;
        car.u -= graze ? rel * 0.08 : rel * 0.42 * mass;
        this.damage(graze ? 0.04 : clamp(rel * 0.0036 * mass, 0.06, 0.42), 'Batida no trânsito');
      } else if (!o.passed && !w && ds > X) {
        o.passed = true; const gap = Math.abs(dn) - Y;
        if (gap < 1.15 && car.u > 38) { this.near++; car.nitro = clamp(car.nitro + 0.10); this.events.push({ type: 'near', what: 'carro', gap }); }
      }
    }
    this.traffic = this.traffic.filter(o => o.s > car.s - 260 && (!o.wreck || o.wreck.t < 14));
  }

  private stepBridges() {
    if (this.quiet) return;
    while (this.bridgeS < Math.min(this.car.s + 1100, this.meta - 90)) { this.bridges.push({ s: this.bridgeS, broken: -1, torii: this.bridgeS === 420 || hash(Math.floor(this.bridgeS), this.seed + 3) < 0.4 }); this.bridgeS += 290 + 260 * hash(Math.floor(this.bridgeS), this.seed); }
    const { col } = this; if (col.visible && col.y < 6) for (const b of this.bridges) if (b.broken < 0 && Math.abs(col.s - b.s) < 9) { b.broken = this.time; this.events.push({ type: 'bridge', s: b.s }); }
    this.bridges = this.bridges.filter(b => b.s > this.car.s - 340);
  }

  /** Rampas: as da obra já estão na pista; as outras caem dos prédios. O carro sobe a laje e sai voando. */
  private ramps(dt: number) {
    const { car } = this;
    while (!this.quiet && this.rampS < Math.min(car.s + 900, this.meta - 260)) { this.rubble.push({ id: this.nextId++, kind: 'rampa', s: this.rampS, n: ROAD.lanes[1 + Math.floor(hash(Math.floor(this.rampS), this.seed + 81) * 4)], r: RAMP.w / 2, land: 0, hit: false }); this.rampS += 620 + 520 * hash(Math.floor(this.rampS), this.seed + 80); }
    for (const r of this.rubble) {
      if (r.kind !== 'rampa' || r.hit || this.time < r.land) continue; const x = car.s - (r.s - RAMP.len / 2); if (x < 0 || x > RAMP.len + car.u * dt || Math.abs(car.n - r.n) > RAMP.w / 2 + 0.5 || car.heave > RAMP.h + 0.5) continue;
      const k = Math.min(1, x / RAMP.len); car.heave = Math.max(car.heave, k * RAMP.h); car.pitch = Math.max(car.pitch, 0.17); car.vp = 0; car.vr *= 0.8;
      if (x + car.u * dt >= RAMP.len) { r.hit = true; const v = clamp((car.u * RAMP.h) / RAMP.len, 2, 7.6); car.vh = v; car.vp = -0.21; if (car.u > 26) { car.jumping = true; this.events.push({ type: 'jump', s: car.s, n: car.n, v }); } }
    }
    if (car.jumping && car.vh < 0 && car.wheels.some(w => !w.air)) { car.jumping = false; this.events.push({ type: 'touch', s: car.s, n: car.n, force: -car.vh }); car.nitro = clamp(car.nitro + 0.2); }
  }
  private drop(s: number, n: number, t: number) { const q = this.rnd(), kind = q < 0.3 ? 'placa' as const : 'bloco' as const; this.rubble.push({ id: this.nextId++, kind, s, n, r: kind === 'placa' ? 2 : 1 + this.rnd() * 0.7, land: this.time + t, hit: false }); }

  private stepFalls(dt: number) {
    const { car, col } = this;
    for (; this.fallQ * FALL.block < Math.min(car.s + 1100, this.meta - 240); this.fallQ++) { const side = fallSide(this.seed, this.fallQ); if (side) this.falls.push({ s: this.fallQ * FALL.block + 60, side, t0: -1, slammed: false, gone: false }); }
    for (const f of this.falls) {
      if (f.t0 < 0) continue;
      if (!f.slammed && this.time > f.t0 + FALL.wait + FALL.time) {
        f.slammed = true; this.events.push({ type: 'slam', s: f.s, side: f.side }); this.shocks.push({ s: f.s, n: -f.side * 13, t: 0, power: 0.15 });
      }
      if (!f.gone && f.slammed && col.visible && col.y < 8 && Math.abs(col.s - f.s) < 12) { f.gone = true; this.events.push({ type: 'smash', s: f.s, side: f.side }); }
    }
    for (const r of this.rubble) {
      if (this.time >= r.land && this.time - dt < r.land) { this.events.push({ type: 'land', s: r.s, n: r.n, r: r.r }); this.scar(r.s, r.n, r.r * (r.from ? 2 : 1.3), r.from ? 0.8 : 0.4); if (r.from) this.shocks.push({ s: r.s, n: r.n, t: 0, power: 0.16 }); const f = r.torre !== undefined && this.falls.find(q => q.s === r.torre && q.t0 < 0); if (f) this.tomba(f); }
      if (this.time > r.land - 0.1) for (const o of this.traffic) if (!o.wreck && Math.abs(o.s - r.s) < r.r + 2.4 && Math.abs(o.n - r.n) < r.r + 0.8) this.wreck(o, -o.v * 0.7, (o.n - r.n) * 2 || 3, 6);
    }
    for (const r of this.rubble) if (!r.hit && r.kind !== 'rampa' && !car.dead && car.heave < r.r * 0.9 && this.time > r.land - 0.1 && Math.abs(car.s - r.s) < r.r + 2 && Math.abs(car.n - r.n) < r.r + 0.8) {
      if (r.kind === 'placa') { r.hit = true; this.events.push({ type: 'crash', s: r.s, n: r.n, force: car.u * 0.25 }); car.vh = Math.min(5, Math.max(car.vh, 0) + 4.2); car.vp += 0.9; car.u *= 0.93; this.damage(0.035, 'Você bateu nos escombros'); continue; }
      r.hit = true; const side = car.n >= r.n ? 1 : -1; this.events.push({ type: 'crash', s: r.s, n: r.n, force: car.u * 0.6 }); car.u *= 0.62; car.v += side * 5; car.vh = Math.min(4, car.vh + 2.6); car.vr += side * 2; this.damage(0.13, 'Você bateu nos escombros');
    }
    this.falls = this.falls.filter(f => f.s > car.s - 340); this.scars = this.scars.filter(q => q.s > car.s - 130); this.rubble = this.rubble.filter(r => r.s > car.s - 200 && (!r.hit || r.kind === 'placa' || r.kind === 'rampa'));
  }

  /** Piloto automático usado na tela de abertura e nos testes. */
  autopilot(): Input {
    const { car } = this; let best = 0, score = -1e9;
    for (let n = -11.5; n <= 11.5; n += 0.5) {
      let q = -Math.abs(n - car.n) * 0.35 - Math.abs(n) * 0.05;
      for (const o of this.traffic) {
        const dt = (o.s - car.s) / Math.max(8, car.u - o.v), side = Math.abs(n - (o.n + (o.wreck?.vn ?? 0) * dt));
        if (o.s > car.s - 4 && dt < 2.4 && side < 2.7) q -= (2.7 - side) * 14 * (2.6 - dt);
      }
      for (const r of this.rubble) { const d = Math.abs(n - r.n); if (r.kind === 'rampa') { if (r.s > car.s + 6 && r.s - car.s < 190) q += Math.max(0, 2 - d) * 9; continue; } if (r.s > car.s - 2 && r.s - car.s < 130 && d < 3) q -= (3 - d) * 22; }
      for (const m of this.col.marks) { const d = Math.abs(n - m.n); if (Math.abs(m.s - car.s) < 150 && d < 6.5) q -= (6.5 - d) * 14; }
      for (const L of this.col.limbs) { const d = Math.abs(n - L.n); if (this.col.visible && L.y < 9 && L.s > car.s - 4 && L.s - car.s < 110 && d < 4.4) q -= (4.4 - d) * 20; }
      if (q > score) { score = q; best = n; }
    }
    const steer = clamp((best - car.n) * 0.26 - car.drifting * 0.13, -0.75, 0.75);
    return { steer: Math.abs(steer) < 0.05 ? 0 : steer, gas: 1, brake: 0, nitro: car.nitro > 0.5 && this.col.mood === 'persegue' && this.col.gap(car) < 45, hand: false };
  }
}
