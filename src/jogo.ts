import * as THREE from 'three';
import { Sound } from './audio';
import { Rig } from './camera';
import { Hud } from './hud';
import { guarda, op } from './opcoes';
import { NO_INPUT, type Input } from './sim/car';
import { clamp, damp, lerp, smooth } from './sim/math';
import { ROAD } from './sim/track';
import { FALL, FUGA, World } from './sim/world';
import { CarView, type CarInfo } from './render/carview';
import { City, fallPose } from './render/city';
import { ColossoView, type OniInfo } from './render/colossoview';
import { Colunas } from './render/alvos';
import { Debris, Rubble } from './render/entulho';
import { FX, Particles } from './render/fx';
import { Jets, Trails } from './render/jets';
import { loadMaps, loadModel, type Maps } from './render/model';
import { Pipeline } from './render/pipeline';
import { Road } from './render/road';
import { Fogos } from './render/fogo';
import { Raios } from './render/raios';
import { G, makeNoise, PathTexture } from './render/shared';
import { makeSigns } from './render/signs';
import { makeSky, Rain } from './render/sky';
import { Ground } from './render/terra';
import { Traffic } from './render/transito';
/** Endereço de onde o jogo é servido; muda quando ele fica numa subpasta, como no GitHub Pages. */
const BASE = import.meta.env.BASE_URL;

const Q = new URLSearchParams(location.search), SW = ROAD.walk, canvas = document.querySelector<HTMLCanvasElement>('#tela')!;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), R = (a: number, b: number) => a + (b - a) * Math.random();

async function loadOni() {
  const m = await loadModel<OniInfo>(BASE + 'models/colosso.bin'), names = [...new Set(Object.values(m.parts).map(g => g.userData.tex as string))];
  return { ...m, maps: Object.fromEntries(await Promise.all(names.map(async n => [n, await loadMaps(`${BASE}models/oni/${n}`)] as const))) as Record<string, Maps> };
}

/** Baixa e prepara tudo; `barra` recebe de 0 a 1. */
export async function carrega(barra: (v: number) => void) {
  let done = 0; const step = <T>(p: Promise<T>) => p.then(v => (barra(++done / 8), v));
  const sound = new Sound(), [car, city, colosso, transito, entulho, signs] = await Promise.all([step(loadModel<CarInfo>(BASE + 'models/car.bin')), step(loadModel(BASE + 'models/city.bin')), step(loadOni()), step(loadModel(BASE + 'models/transito.bin')), step(loadModel(BASE + 'models/entulho.bin')), step(makeSigns()), step(sound.load())]);
  makeNoise(); const g = new Game(car, city, colosso, transito, entulho, signs, sound); g.warm(); barra(1); (window as unknown as { jogo: Game }).jogo = g; return g;
}

/** Números da corrida para a tela de resultado. */
export interface Placar { venceu: boolean; /** Tamanho da fuga em km, ou 0 na corrida livre. */ meta: number; /** Melhor tempo de fuga em segundos, ou 0. */ melhor: number; km: number; recorde: number; novo: boolean; motivo: string; tempo: number; veloz: number; triz: number; saltos: number; perto: number }
/** Quem comanda a cena no lugar do jogador: a página de animações. */
export interface Diretor { comando(): Input; camera(dt: number): { p: THREE.Vector3; dir: THREE.Vector3; fov: number } | null; claro: number }
type Mode = 'capa' | 'jogo' | 'fim' | 'mostra';
/** Quanto o carro sofre em cada dificuldade. */
const DANO = [.33, .5, .7];
type M<T> = Awaited<ReturnType<typeof loadModel<T>>>;

export class Game {
  /** Avisos para a interface. */
  onPause?: (p: boolean) => void; onEnd?: (p: Placar) => void; onStart?: () => void; diretor?: Diretor;
  world = new World(Number(Q.get('semente')) || 7); mode: Mode = 'capa'; paused = false; keys = new Set<string>(); time = 0; slow = 1;
  readonly scene = new THREE.Scene(); readonly cam = new THREE.PerspectiveCamera(64, 1, .12, 2600); readonly path = new PathTexture();
  readonly ground: Ground; readonly road: Road; readonly city: City; readonly traffic: Traffic; readonly rubble: Rubble; readonly car: CarView; readonly col: ColossoView; readonly rain = new Rain(); readonly fx = new Particles(); readonly debris: Debris; readonly jets: Jets; readonly trails = new Trails(); readonly colunas = new Colunas(); readonly fogos = new Fogos(); readonly raios = new Raios(); readonly hud: Pick<Hud, 'show' | 'cine' | 'quake' | 'update' | 'bateu'> = document.querySelector('#hud') ? new Hud() : { show() {}, cine() {}, quake() {}, update() {}, bateu() {} }; readonly pipe: Pipeline; readonly rig = new Rig();
  private shake = 0; private camP = V(); private camL = V(); private fov = 64; private back = false; private cut = true; private flash = 6; private dyn: { p: THREE.Vector3; c: THREE.Color; r: number; t: number; life: number }[] = [];
  private last = 0; private acc: Record<string, number> = {}; private deadT = 0; private slowT = 0; private pouso = 0; private placar = { t: 0, veloz: 0, saltos: 0, perto: 999 }; private fly = new Map<number, THREE.Vector3>(); private mood = ''; private frames: number[] = []; private biteS = 0; private handS: number[] = []; private later: { t: number; f: () => void }[] = []; best = Number(localStorage.getItem('ameoni.recorde')) || 0;

  constructor(car: M<CarInfo>, city: M<unknown>, colosso: Awaited<ReturnType<typeof loadOni>>, transito: M<unknown>, entulho: M<unknown>, signs: Awaited<ReturnType<typeof makeSigns>>, readonly sound: Sound) {
    this.ground = new Ground(entulho.parts); this.road = new Road(this.ground.tex); this.traffic = new Traffic(transito.parts); this.rubble = new Rubble(entulho.parts); this.debris = new Debris(entulho.parts);
    this.city = new City(city.parts, signs.tex, signs.signs); this.car = new CarView(car.parts, car.info); this.col = new ColossoView(colosso.parts, colosso.info, colosso.maps); this.jets = new Jets(this.car.u.uJet);
    const sky = makeSky(); this.car.body.add(this.jets.mesh); this.scene.add(sky, this.road.mesh, this.city.group, this.car.root, this.col.group, this.rain.mesh, this.fx.mesh, this.debris.group, this.trails.mesh, this.traffic.group, this.rubble.group, this.ground.group, this.colunas.mesh, this.fogos.mesh, this.raios.group);
    this.ground.onKick = q => { const f = this.world.track.world(q.s, q.n), c = this.world.car, vx = Math.sin(f.h) * c.u, vz = -Math.cos(f.h) * c.u, side = q.n >= c.n ? 1 : -1; for (let i = 0; i < 3 + q.k * 6; i++) this.debris.emit(f.x, .3, f.z, vx * R(.5, 1.05) + Math.cos(f.h) * side * R(1, 9), R(2, 9), vz * R(.5, 1.05) + Math.sin(f.h) * side * R(1, 9), q.k * R(.25, .8), R(2, 5), this.time, 4); if (q.k > .4) { this.sound.crash(4); this.shake = Math.max(this.shake, .3); } };
    this.scene.matrixWorldAutoUpdate = true; this.car.onBreak = p => { this.sound.crash(14); this.sparks(p, this.world.track.heading(this.world.car.s), this.world.car.u, 40, 1); this.shake = Math.max(this.shake, .7); }; this.pipe = new Pipeline(canvas, this.scene, sky, this.city.air, this.road); this.pipe.soPerto = sim => this.city?.soPerto(sim); this.pipe.scale = Number(Q.get('escala')) || Math.min(devicePixelRatio, 1.25); this.world.god = true;
    for (let i = 0; i < 900; i++) this.world.step(1 / 60, this.world.autopilot()); this.world.events.length = 0;
    const fit = () => { this.cam.aspect = innerWidth / innerHeight; this.cam.updateProjectionMatrix(); this.pipe.resize(innerWidth, innerHeight); }; fit(); addEventListener('resize', fit);
    addEventListener('keydown', e => { if (e.repeat || !this.vivo) return; this.keys.add(e.code); if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); if (e.code === 'KeyM') { op.musica = op.musica > 0 ? 0 : .8; guarda(); this.volumes(); } if (e.code === 'KeyV') this.rig.troca(); if (e.code === 'KeyP' || e.code === 'Escape') this.pause(true); });
    addEventListener('keyup', e => this.keys.delete(e.code)); addEventListener('blur', () => { this.keys.clear(); if (!Q.has('teste')) this.pause(true); });
    // mouse: gira a câmera, a roda aproxima, o botão do meio recentra
    // só gira com o mouse preso ou arrastando; logo depois de prender, o resto do movimento da mão é ignorado
    addEventListener('mousemove', e => { if (this.vivo && (document.pointerLockElement === canvas ? performance.now() > this.mouseEm : (e.buttons & 1) === 1)) this.rig.gira(clamp(e.movementX, -90, 90), clamp(e.movementY, -90, 90)); });
    addEventListener('wheel', e => { if (this.vivo) this.rig.aproxima(Math.exp(clamp(e.deltaY, -120, 120) * .0011)); }, { passive: true });
    canvas.addEventListener('mousedown', e => { if (!this.vivo) return; if (e.button === 1) { e.preventDefault(); this.rig.centra(); } this.prende(); });
    document.addEventListener('visibilitychange', () => this.sound.dorme(document.hidden));
    document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement === canvas) { this.mouseEm = performance.now() + 700; if (this.vivo) this.preso = true; else document.exitPointerLock(); } else if (this.preso) { this.preso = false; if (this.vivo) this.pause(true); } });
  }
  /** O jogador está no volante agora. */
  get vivo() { return this.mode === 'jogo' && !this.paused; }
  private preso = false; private botoes: boolean[] = [];
  /** Prende o ponteiro para girar a câmera sem sair da janela; se o navegador recusar, o mouse solto também gira. */
  private prende() { if (Q.has('teste') || Q.has('auto') || document.pointerLockElement === canvas) return; try { void (canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => { /* segue com o mouse solto */ }); } catch { /* idem */ } }
  private mouseEm = 0;
  private solta() { this.preso = false; if (document.pointerLockElement) document.exitPointerLock(); }
  /** Modo da última corrida, para recomeçar igual. */ private modoLivre = false;
  volumes() { this.sound.volumes(op, this.mode === 'capa'); }

  /** `livre`: corrida sem comporta, para bater recorde de distância. */
  corre(livre = this.modoLivre) { this.modoLivre = livre; this.sound.start(); this.start(Number(Q.get('semente')) || Math.floor(Math.random() * 1e6), livre ? Infinity : Number(Q.get('meta')) || FUGA); this.prende(); this.onStart?.(); }
  /** Volta à abertura, com o piloto automático fugindo ao fundo. */
  menu() { this.solta(); this.start(Math.floor(Math.random() * 1e6)); this.mode = 'capa'; this.paused = false; this.world.god = true; this.hud.show(false); document.body.classList.remove('correndo'); for (let i = 0; i < 600; i++) this.world.step(1 / 60, this.world.autopilot()); this.world.events.length = 0; this.volumes(); }
  start(seed: number, meta = Infinity) {
    this.world = new World(seed, meta); this.world.dano = DANO[op.dificuldade] ?? DANO[1]; this.world.car.u = 22; this.car.reset(); this.mode = 'jogo'; this.paused = false; this.sound.pause(false); this.cut = true; this.deadT = this.slowT = 0; this.mood = ''; this.dyn = []; this.later = []; this.biteS = -999; this.placar = { t: 0, veloz: 0, saltos: 0, perto: 999 }; this.rig.zera(); this.col.reset(); this.fly.clear(); this.fogos.reset(); this.raios.reset(); this.queimou.clear(); this.ruiu = null; this.ground.reset(); this.path.update(this.world.track, NaN); this.hud.show(true); this.hud.cine(false); document.body.classList.add('correndo'); this.pipe.post.uFade.value = 0; this.volumes();
  }
  pause(p: boolean) { if (this.mode !== 'jogo' || this.paused === p) return; this.paused = p; this.keys.clear(); this.sound.pause(p); document.body.classList.toggle('correndo', !p); if (p) this.solta(); else { this.last = performance.now(); this.botoes = Array(24).fill(true); this.prende(); } this.onPause?.(p); }
  /** Melhor tempo de fuga, em segundos, ou 0. */
  get fuga() { return Number(localStorage.getItem('ameoni.fuga')) || 0; }
  private finish(why: string) {
    if (this.mode !== 'fim') return; const melhor = this.fuga, t = this.placar.t; if (this.world.venceu >= 0 && (!melhor || t < melhor)) localStorage.setItem('ameoni.fuga', String(t)); const km = this.world.car.s / 1000, livre = !Number.isFinite(this.world.meta), venceu = this.world.venceu >= 0, novo = livre ? km > this.best : venceu && (!melhor || t < melhor); if (novo && livre) { this.best = km; localStorage.setItem('ameoni.recorde', String(km)); } this.solta(); document.body.classList.remove('correndo'); this.hud.show(false);
    this.onEnd?.({ venceu, meta: livre ? 0 : this.world.meta / 1000, melhor, km, recorde: this.best, novo, motivo: why, tempo: this.placar.t, veloz: this.placar.veloz * 3.6, triz: this.world.near, saltos: this.placar.saltos, perto: this.placar.perto });
  }

  private input(): Input {
    const k = this.keys, h = (...c: string[]) => c.some(x => k.has(x)); let steer = (h('KeyD', 'ArrowRight') ? 1 : 0) - (h('KeyA', 'ArrowLeft') ? 1 : 0), gas = h('KeyW', 'ArrowUp') ? 1 : 0, brake = h('KeyS', 'ArrowDown') ? 1 : 0, nitro = h('ShiftLeft', 'ShiftRight'), hand = h('Space');
    const p = navigator.getGamepads?.().find(Boolean); if (p) { const x = p.axes[0] ?? 0; if (Math.abs(x) > .12) steer = x; gas = Math.max(gas, p.buttons[7]?.value ?? 0); brake = Math.max(brake, p.buttons[6]?.value ?? 0); nitro ||= !!p.buttons[0]?.pressed; hand ||= !!p.buttons[1]?.pressed; }
    return { steer, gas: nitro ? 1 : gas, brake, nitro, hand };
  }

  /** Direcional direito e botões do controle: câmera, pausa e troca de plano. */
  private controle(dt: number) {
    const p = navigator.getGamepads?.().find(Boolean); if (!p || !this.vivo) { this.botoes = p?.buttons.map(b => b.pressed) ?? []; return; } const x = p.axes[2] ?? 0, y = p.axes[3] ?? 0, m = Math.hypot(x, y), press = (i: number) => !!p.buttons[i]?.pressed && !this.botoes[i];
    if (m > .14) { const k = ((m - .14) / .86) ** 1.6 / m * 780 * dt; this.rig.gira(x * k, y * k); } if (press(11)) this.rig.centra(); if (press(8)) this.rig.troca(); const pausa = press(9); this.botoes = p.buttons.map(b => b.pressed); if (pausa) this.pause(true);
  }
  warm() { for (const m of Object.values(this.col.maps)) for (const t of Object.values(m)) this.pipe.gl.initTexture(t as THREE.Texture); this.frame(1 / 60); this.pipe.gl.compile(this.scene, this.cam); }
  loop = (agora = performance.now()) => {
    requestAnimationFrame(this.loop); let real = (agora - this.last) / 1000; if (!(real > .001)) real = this.T; real = Math.min(.1, real); this.last = agora; const dt = this.passo(real); if (this.paused) this.quieto(dt); else { this.controle(dt); this.frame(dt); this.adapt(real); }
  };
  /** Duração de um quadro do monitor, medida na prática. */ private T = 1 / 60; private tempos: number[] = []; private conta = 0; private deve = 0;
  /** O relógio do navegador treme; o passo do jogo segue o ritmo do monitor e a diferença é devolvida aos poucos. */
  private passo(real: number) {
    if (real < .045) { const L = this.tempos; L.push(real); if (L.length > 90) L.shift(); if (L.length > 24 && this.conta++ % 24 === 0) { const s = L.slice().sort((a, b) => a - b); this.T = s[Math.floor(s.length * .3)]; } }
    const n = Math.max(1, Math.round(real / this.T)); let dt = Math.abs(real - n * this.T) < .25 * this.T ? n * this.T : real; this.deve = clamp(this.deve + real - dt, -.05, .05); const c = clamp(this.deve, -.0005, .0005); this.deve -= c; dt += c; return Math.min(.05, dt);
  }
  /** Jogo pausado: o tempo para, mas a câmera ainda obedece às opções. */
  private quieto(dt: number) { this.shake = 0; this.camera(dt, true); this.cam.updateMatrixWorld(); this.city.recorta(this.cam); this.col.recorta(this.cam); this.pipe.rearOn.value = damp(this.pipe.rearOn.value, 0, 12, dt); this.pipe.oni.set(0, 0, 0); this.pipe.render(this.cam, this.car.root, dt); }
  /** Reduz a resolução interna quando quadros se perdem, e devolve quando sobra folga. Se baixar não ajudar, o gargalo é outro e a nitidez volta. */
  private adapt(dt: number) {
    if (Q.has('escala') || document.hidden) return; if (op.nitidez) { const s = Math.min(devicePixelRatio, 1.25) * [1, 1, .8, .62][op.nitidez]; if (Math.abs(s - this.pipe.scale) > .01) { this.pipe.scale = s; this.pipe.resize(innerWidth, innerHeight); } return; } const f = this.frames, A = this.ajuste; f.push(dt); if (f.length < 110) return; const perde = f.filter(x => x > this.T * 1.45).length / f.length, max = Math.min(devicePixelRatio, 1.25), S = this.pipe.scale; f.length = 0; if (A.espera-- > 0) return; let s = S;
    if (perde > .10) { A.bom = 0; if (A.antes && perde > A.antes.perde * .85) { if (++A.falhas >= 2) { s = A.antes.s; A.espera = 14; A.antes = null; A.falhas = 0; } else s = S * .86; } else { A.antes = { perde, s: A.antes?.s ?? S }; A.teto = S * .96; s = S * .86; } }
    else if (perde < .02) { A.antes = null; A.falhas = 0; if (++A.bom >= 5) { A.bom = 0; if (S >= A.teto - .02) A.teto = Math.min(max, A.teto * 1.06); s = S * 1.08; } }
    s = clamp(s, .55, Math.min(max, A.teto)); if (Math.abs(s - S) > .02) { this.pipe.scale = s; this.pipe.resize(innerWidth, innerHeight); }
  }
  private ajuste: { bom: number; falhas: number; espera: number; teto: number; antes: { perde: number; s: number } | null } = { bom: 0, falhas: 0, espera: 1, teto: 9, antes: null };
  /** Avança sem desenhar; usado pelos testes automáticos. */
  skip(sec: number, inp?: Input) { for (let t = 0; t < sec; t += 1 / 60) this.simulate(1 / 60, inp); }

  private simulate(dt: number, forced?: Input) {
    const w = this.world, inp = forced ?? (this.diretor ? this.diretor.comando() : this.mode === 'jogo' && !Q.has('auto') ? this.input() : this.mode === 'fim' ? w.venceu >= 0 ? { ...NO_INPUT, steer: clamp(-w.car.n * .05 - w.car.drifting * .13, -.4, .4), gas: w.time - w.venceu < .25 ? .6 : 0, brake: w.time - w.venceu < .25 ? 0 : 1 } : NO_INPUT : w.autopilot()); w.shield = this.rig.j > .2; if (this.mode === 'jogo') { const p = this.placar; p.t += dt; p.veloz = Math.max(p.veloz, w.car.u); if (w.col.visible) p.perto = Math.min(p.perto, Math.abs(w.col.gap(w.car))); } const n = Math.max(1, Math.ceil(dt * 120)); for (let i = 0; i < n; i++) w.step(dt / n, inp); this.time += dt; G.uT.value = this.time; this.events(); this.emitters(dt); this.destroy(dt);
  }
  private every(k: string, rate: number, dt: number) { const a = (this.acc[k] = (this.acc[k] ?? 0) + rate * dt), n = Math.floor(a); this.acc[k] = a - n; return Math.min(n, 40); }
  private lightAt(p: THREE.Vector3, c: string, pow: number, r: number, life: number) { this.dyn.push({ p: p.clone(), c: new THREE.Color(c).multiplyScalar(pow), r, t: 0, life }); }

  private events() {
    const w = this.world, c = w.car, now = this.time;
    for (const e of w.events) switch (e.type) {
      case 'stomp': {
        const f = w.track.world(e.s, e.n), d = Math.hypot(c.s - e.s, c.n - e.n); this.sound.stomp(d, e.power); this.hud.quake(e.power * 5 * 60 / (60 + d)); this.shake = Math.max(this.shake, (e.attack ? 1.3 : e.power * 6) * 34 / (34 + d)); if (d > 420) break;
        if (e.attack) this.road.impact(f.x, f.z, e.r * .9); this.erupt(f.x, f.z, e.r, e.attack ? 1 : e.power > .1 ? .5 : .24);
        if (e.attack) { this.lightAt(V(f.x, 3, f.z), '#ff6a2a', 22, 44, .5); this.fogos.acende(f.x, .1, f.z, 2.6, 5, R(2.5, 4), now); }
        break; }
      case 'crash': { const f = w.track.world(e.s, e.n); this.sound.crash(e.force); this.shake = Math.max(this.shake, clamp(e.force / 26, .3, 1.5)); this.sparks(V(f.x, .7, f.z), f.h, c.u, 16 + e.force, 1); this.lightAt(V(f.x, 1, f.z), '#ffb060', 14, 18, .22); break; }
      case 'scrape': { const f = w.track.world(e.s, e.n - e.side * .15); if (this.every('raspa', 1, 1) && Math.random() < .35) this.sound.scrape(e.force); this.shake = Math.max(this.shake, clamp(.12 + e.force * .05, 0, .9)); this.sparks(V(f.x, R(.4, .8), f.z), f.h, c.u, 2 + e.force * 1.5, -e.side); break; }
      case 'wreck': { const f = w.track.world(e.s, e.n); this.lightAt(V(f.x, 2, f.z), '#ff8a3a', 20, 26, .5); for (let i = 0; i < 16; i++) this.debris.emit(f.x, .8, f.z, R(-9, 9), R(4, 12), R(-9, 9) - 12, R(.06, .22), R(3, 6), now); for (let i = 0; i < 14; i++) this.fx.emit(FX.smoke, f.x + R(-1, 1), 1, f.z + R(-1, 1), R(-4, 4), R(2, 6), R(-4, 4) - 10, R(1, 2.4), .8, R(2.5, 4.5), .16, .15, .16, .5, now); break; }
      case 'bridge': { if (w.bridges.find(b => b.s === e.s)?.torii) this.rain2(e.s, 40, 13, 22); this.sound.collapse(); this.shake = Math.max(this.shake, .7 * 60 / (60 + Math.abs(c.s - e.s))); for (let q = 2 - SW; q <= SW - 2; q += 1.2) { const f = w.track.world(e.s + R(-2, 2), q); this.debris.emit(f.x, R(8.4, 11.6), f.z, R(-5, 5) + Math.sin(f.h) * 14, R(-2, 7), R(-5, 5) - Math.cos(f.h) * 14, R(.3, 1.3), R(6, 10), now); if (Math.random() < .7) this.fx.emit(FX.smoke, f.x, 9, f.z, R(-5, 5), R(-3, 2), R(-5, 5) - 9, R(1.6, 3), 1.4, R(4, 8), .30, .29, .30, .45, now); for (let i = 0; i < 3; i++) this.fx.emit(FX.spark, f.x, R(8.4, 11), f.z, R(-9, 9), R(-2, 9), R(-9, 9) - 9, R(.5, 1.3), .03, .015, 5, 11, 16, 1, now); if (Math.abs(q % 6) < 1.2) this.lightAt(V(f.x, 9, f.z), '#8fdcff', 12, 34, .4); } break; }
      case 'kick': { // cai com os pés na base da torre, que range e tomba
        const f = w.track.world(e.s, e.side * (SW + .6)), d = Math.abs(c.s - e.s); this.sound.groan(); this.sound.burst(d);
        for (let i = 0; i < 5; i++) this.later.push({ t: .02 + i * .07, f: () => { const g = w.track.world(e.s - 10 + i * 5, e.side * (SW + .2)); this.explode(V(g.x, FALL.hinge, g.z), g.h, e.side, .8); this.pour(V(g.x, FALL.hinge, g.z), g.h, e.side); } });
        this.city.bite(f.x, FALL.hinge + 1, f.z, 8.5); this.shake = Math.max(this.shake, 60 / (60 + d)); for (let i = 0; i < 5; i++) this.fogos.acende(f.x + R(-9, 9), R(10, 16), f.z + R(-9, 9), 3.4, 8, R(9, 14), now); break; }
      case 'raio': { // um raio acerta o topo e o prédio cede
        const b = e.torre ? null : this.ruiu, f = w.track.world(b?.s ?? e.s, e.side * (b ? b.front + 6 : SW + 9)), y = (b?.alto ?? this.city.torre) - 2, d = Math.hypot(e.s - c.s, 30), p = V(f.x, y, f.z); this.raios.cai(p.x, p.y, p.z, 1, 260); this.sound.thunder(d / 700); this.shake = Math.max(this.shake, 1.1 * 110 / (110 + d));
        this.later.push({ t: .075, f: () => { this.lightAt(p, '#9db8ff', 60, 120, .5); this.explode(p, f.h, e.side, 1.5); const now = this.time; for (let i = 0; i < 150; i++) { const a = R(0, 6.28), v = R(4, 34); this.fx.emit(FX.spark, p.x, p.y, p.z, Math.cos(a) * v, R(-2, 26), Math.sin(a) * v, R(.8, 2.4), .06, .02, i % 3 ? 14 : 7, i % 3 ? 8 : 11, i % 3 ? 3 : 20, 1, now); } for (let i = 0; i < 4; i++) this.fogos.acende(p.x + R(-6, 6), y - R(0, 3), p.z + R(-6, 6), 3.2, 8, R(7, 12), now); } }); break; }
      case 'rui': { // a base estoura, os andares descem um sobre o outro e a poeira toma a rua
        const b = this.ruiu = this.city.rui(w, e.s, e.side); if (!b) break; const d = Math.abs(c.s - b.s), at = (ds: number, n: number) => w.track.world(b.s + ds, b.side * n), F = b.front - .3; this.sound.burst(d); this.later.push({ t: .35, f: () => this.sound.collapse(d) }); this.shake = Math.max(this.shake, 60 / (60 + d));
        for (let i = 0; i < 4; i++) this.later.push({ t: .02 + i * .08, f: () => { const g = at((i - 1.5) / 3 * b.wd * .8, F); this.explode(V(g.x, R(3, 9), g.z), g.h, b.side, .8); this.pour(V(g.x, 9, g.z), g.h, b.side); } });
        for (let i = 0; i < 10; i++) { const t = .36 + i * .19, k = t - .28, topo = Math.max(4, b.alto - 10 * k * k); this.later.push({ t, f: () => { const g = at(R(-.5, .5) * b.wd, F), p = V(g.x, Math.max(3, topo * R(.35, 1)), g.z); this.pour(p, g.h, b.side); if (i % 4 === 1) this.explode(p, g.h, b.side, .6); this.nuvem(b, 7, topo * .7); } }); }
        this.later.push({ t: 1.5, f: () => { this.nuvem(b, 34, 5); this.shake = Math.max(this.shake, .8 * 60 / (60 + Math.abs(c.s - b.s))); } }, { t: 1.75, f: () => this.city.renova() }); break; }
      case 'cut': { // agarra a fachada, que esfarela debaixo das mãos
        const d = Math.abs(c.s - e.s); this.sound.burst(d); this.shake = Math.max(this.shake, .9 * 60 / (60 + d));
        for (let i = 0; i < 6; i++) this.later.push({ t: i * .06, f: () => { const g = w.track.world(e.s + e.len * (.1 + i * .16), e.side * (SW + .4)), p = V(g.x, e.y + R(-9, 9), g.z); if (i % 2 === 0) this.city.bite(p.x, p.y, p.z, R(5, 9)); this.explode(p, g.h, e.side, .6); this.pour(p, g.h, e.side); } }); break; }
      case 'burst': { // atravessa o prédio de dentro para fora
        const f = w.track.world(e.s, e.side * (SW + .6)), p = V(f.x, e.y, f.z), d = Math.abs(c.s - e.s); this.sound.burst(d); this.sound.collapse(d); this.shake = Math.max(this.shake, 1.5 * 120 / (120 + d)); this.city.bite(p.x, p.y, p.z, 18); this.city.bite(p.x, p.y + 12, p.z, 13); for (let i = 0; i < 4; i++) { const g = w.track.world(e.s + R(-8, 8), e.side * (SW + .2)); this.explode(V(g.x, R(6, 28), g.z), f.h, e.side, 1.5); this.pour(V(g.x, R(14, 30), g.z), f.h, e.side); } this.rain2(e.s, 60, 12, 30); this.dust(e.s, .8); break; }
      case 'rip': { const f = w.track.world(e.s, e.side * (SW + .4)), p = V(f.x, e.y, f.z), d = Math.abs(c.s - e.s); this.sound.rip(d); this.city.bite(p.x, p.y, p.z, 7.5); this.explode(p, f.h, e.side, .55); this.pour(p, f.h, e.side); this.pour(p, f.h, e.side); break; }
      case 'pouso': { // cai de quatro no terraço: a laje racha e a beirada despeja concreto na calçada
        const d = Math.abs(c.s - e.s); this.sound.stomp(d, .4); this.sound.collapse(d); this.shake = Math.max(this.shake, 90 / (90 + d)); this.beirada(e.s, e.side, e.y, 5, .7); break; }
      case 'cede': { // o empurrão do salto leva um pedaço da frente do prédio
        const d = Math.abs(c.s - e.s); this.sound.burst(d); this.sound.collapse(d); this.shake = Math.max(this.shake, 1.2 * 90 / (90 + d)); for (const k of [-7, 5]) { const f = w.track.world(e.s + k, e.side * (SW + .6)); this.city.bite(f.x, e.y - 1, f.z, 8); } this.beirada(e.s, e.side, e.y, 8, 1.2); break; }
      case 'murro': { // do outro lado da comporta: o aço treme e solta poeira e faísca
        const f = w.track.world(e.s + 1.8, e.n), d = Math.abs(c.s - e.s); this.sound.stomp(d, .35); this.sound.crash(18); this.shake = Math.max(this.shake, .9 * 60 / (60 + d)); this.lightAt(V(f.x, e.y, f.z), '#ff7a2a', 22, 40, .4);
        for (let i = 0; i < 60; i++) this.fx.emit(FX.spark, f.x + R(-3, 3), e.y + R(-3, 3), f.z, Math.sin(f.h) * R(3, 22) + R(-9, 9), R(-3, 12), -Math.cos(f.h) * R(3, 22) + R(-9, 9), R(.5, 1.4), .035, .015, 16, 6.5, 1.3, 1, now); for (let i = 0; i < 26; i++) { const g = w.track.world(e.s + 5.5, R(-20, 20)); this.fx.emit(FX.smoke, g.x, R(12, 40), g.z, R(-2, 2), R(-9, -2), R(-2, 2), R(2, 4), 1.6, R(5, 9), .3, .29, .28, .4, now); if (i % 2) this.debris.emit(g.x, R(14, 40), g.z, R(-2, 2), R(-4, 1), R(-2, 2), R(.1, .5), R(5, 8), now); } break; }
      case 'win': { this.vence(); break; }
      case 'leap': { this.sound.whoosh(Math.abs(c.s - e.s)); if (e.y < 4) { const f = w.track.world(e.s, e.n); this.erupt(f.x, f.z, 5, .7); } break; }
      case 'roar': { this.sound.roar(Math.abs(c.s - e.s)); this.shake = Math.max(this.shake, .55); if (w.col.mood === 'poleiro' || w.col.mood === 'encara') this.later.push({ t: .12, f: () => { const f = w.track.world(e.s + R(50, 110), e.n + R(-70, 70)); this.raios.cai(f.x, R(10, 40), f.z, .9, 300); this.sound.thunder(.25); } }); break; }
      case 'lunge': { this.sound.roar(8); this.shake = Math.max(this.shake, .7); break; }
      case 'snap': { // a boca fecha raspando no aerofólio
        const f = w.track.world(e.s, e.n); this.sound.crash(20); this.sound.near(); this.shake = Math.max(this.shake, 1.1); this.lightAt(V(f.x, 2.4, f.z), '#ff8a30', 26, 26, .35);
        for (let i = 0; i < 70; i++) this.fx.emit(FX.spark, f.x + R(-1.4, 1.4), R(1.2, 3.4), f.z + R(-1.4, 1.4), R(-11, 11) + Math.sin(f.h) * c.u * .7, R(-2, 13), R(-11, 11) - Math.cos(f.h) * c.u * .7, R(.4, 1.1), .025, .014, 16, 7, 1.6, 1, now); break; }
      case 'throw': { this.sound.whoosh(60); break; }
      case 'land': { const f = w.track.world(e.s, e.n), d = Math.abs(c.s - e.s); this.sound.thud(d, e.r); this.shake = Math.max(this.shake, .34 * e.r * 26 / (26 + d)); this.erupt(f.x, f.z, e.r * 1.6, e.r > 1.9 ? .75 : .3);
        for (let i = 0; i < 12; i++) { const a = R(0, 6.28), v = R(3, 13); this.debris.emit(f.x, .4, f.z, Math.cos(a) * v, R(2, 9), Math.sin(a) * v, R(.06, .34), R(4, 8), now); this.fx.emit(FX.drop, f.x, .2, f.z, Math.cos(a) * v * 1.3, R(3, 10), Math.sin(a) * v * 1.3, R(.4, .9), .014, .012, .8, .9, 1, 1, now); }
        for (let i = 0; i < 7; i++) { const a = R(0, 6.28), v = R(3, 10); this.fx.emit(FX.smoke, f.x + Math.cos(a), .6, f.z + Math.sin(a), Math.cos(a) * v, R(.5, 3), Math.sin(a) * v, R(1.4, 3), .8, R(2.5, 5), .30, .285, .27, .42, now); } break; }
      case 'slam': { const f = w.track.world(e.s, -e.side * (SW + .1)), d = Math.abs(c.s - e.s); this.sound.stomp(d, .5); this.sound.collapse(); this.shake = Math.max(this.shake, 1.6 * 100 / (100 + d)); this.city.bite(f.x, 32, f.z, 14); this.explode(V(f.x, 32, f.z), f.h, -e.side, 1.9); this.rain2(e.s, 90, 14, 26); this.dust(e.s, 1); for (let i = 0; i < 9; i++) { const g = w.track.world(e.s + R(-11, 11), -e.side * R(4, SW + 3)); this.fogos.acende(g.x, .1, g.z, R(2, 4), R(4, 9), R(8, 14), now); }
        for (let i = 0; i < 4; i++) this.later.push({ t: .25 + i * .3, f: () => this.rain2(e.s, 22, 12, 22) }); break; }
      case 'smash': { this.sound.collapse(); this.shake = Math.max(this.shake, .8); this.rain2(e.s, 120, 12, 34); this.dust(e.s, .7); for (let i = 0; i < 26; i++) { const f = w.track.world(e.s + R(-9, 9), R(2 - SW, SW - 2)); this.fx.emit(FX.smoke, f.x, R(8, 26), f.z, R(-9, 9), R(-4, 6), R(-9, 9), R(2, 4), 3, R(9, 16), .26, .25, .25, .6, now); } break; }
      case 'jump': { // decola da laje: o tempo estica e a câmera gira para mostrar quem vem atrás
        const f = w.track.world(e.s, e.n), l = w.col, g = l.gap(c); this.sound.whoosh(4); this.sound.crash(9); this.shake = Math.max(this.shake, .5); this.placar.saltos++; this.sparks(V(f.x, 2, f.z), f.h, c.u, 40, R(-1, 1) > 0 ? 1 : -1); for (let i = 0; i < 16; i++) this.debris.emit(f.x + R(-2, 2), 2, f.z + R(-2, 2), R(-5, 5) + Math.sin(f.h) * c.u * .4, R(0, 6), R(-5, 5) - Math.cos(f.h) * c.u * .4, R(.05, .25), R(3, 6), now, 4);
        if (this.mode === 'jogo' && !c.dead) { this.pouso = (e.v + Math.sqrt(e.v * e.v + 2 * 9.81 * Math.max(0, c.heave))) / 9.81; if (l.visible && g > 0 && g < 150 && l.mood === 'persegue') this.rig.salto(c.n > 0 ? 1 : -1); } break; }
      case 'touch': { const f = w.track.world(e.s, e.n); this.pouso = 0; this.rig.pousa(); this.sound.crash(10 + e.force); this.shake = Math.max(this.shake, clamp(e.force / 11, .4, 1.1)); for (const k of [-1, 1]) { this.sparks(V(f.x + Math.cos(f.h) * k * .7, .15, f.z + Math.sin(f.h) * k * .7), f.h, c.u, 26, k); for (let i = 0; i < 26; i++) { const v = R(3, 13) * k; this.fx.emit(FX.spray, f.x, .15, f.z, Math.cos(f.h) * v + Math.sin(f.h) * c.u * R(.3, .7), R(2, 8), Math.sin(f.h) * v - Math.cos(f.h) * c.u * R(.3, .7), R(.4, 1), .2, R(.9, 2), .62, .70, .82, .22, now); } } break; }
      case 'near': { this.sound.near(); break; }
      case 'dano': { this.hud.bateu(); const h = this.pipe.post.uHurt; h.value = Math.max(h.value, clamp(.35 + e.x * 4)); break; }
      case 'dead': { if (this.mode !== 'jogo') break; this.mode = 'fim'; this.slowT = 1.6; this.hud.cine(true); this.shake = 1.6; this.ardeu = false; setTimeout(() => this.finish(e.why), Q.has('teste') ? 0 : 2600);
        // o motor explode e o carro desliza em chamas até parar
        for (let i = 0; i < 3; i++) this.later.push({ t: [0, .22, .9][i], f: () => { this.estoura([1, .6, .75][i]); this.sound.burst(i * 25); this.shake = Math.max(this.shake, 1 - i * .25); } }); break; }
    }
    w.events.length = 0;
    if (w.col.mood !== this.mood) { this.mood = w.col.mood; if (this.mood === 'persegue') { this.sound.roar(30); } }
  }
  /** Passou pela comporta: o carro freia, a câmera olha para trás e vê o portão segurar o colosso. */
  private vence() { if (this.mode !== 'jogo') return; this.mode = 'fim'; this.slowT = .9; this.hud.cine(true); this.rig.olha(1); setTimeout(() => this.finish('Você escapou'), Q.has('teste') ? +(Q.get('espera') ?? 0) : 6200); }
  /** Asfalto que explode: jatos de terra e torrões para o alto, leque de lascas e poeira rasteira. */
  private erupt(x: number, z: number, r: number, k: number) {
    const now = this.time, P = this.fx, T = () => R(.75, 1.25);
    for (let i = 0; i < 46 * k; i++) { const a = R(0, 6.28), o = Math.sqrt(Math.random()), t = T(), up = R(7, 27) * (.45 + .55 * k) * (1.15 - o * .5); P.emit(FX.dirt, x + Math.cos(a) * r * o * .7, R(-.4, .3), z + Math.sin(a) * r * o * .7, Math.cos(a) * (2 + 11 * o) * k ** .5, up, Math.sin(a) * (2 + 11 * o) * k ** .5, R(.9, 2.2), R(.5, 1), R(1.6, 3.8) * (.5 + .5 * k), .150 * t, .112 * t, .078 * t, 1, now - R(0, .05)); }
    for (let i = 0; i < 26 * k; i++) { const a = R(0, 6.28), v = R(9, 24) * (.5 + .5 * k), t = T(); P.emit(FX.dirt, x + Math.cos(a) * r * .8, .1, z + Math.sin(a) * r * .8, Math.cos(a) * v, R(3, 10) * (.5 + .5 * k), Math.sin(a) * v, R(.6, 1.3), .4, R(1.2, 2.4), .13 * t, .105 * t, .08 * t, 1, now); }
    for (let i = 0; i < 16 * k; i++) { const a = R(0, 6.28), v = R(3, 15); P.emit(FX.smoke, x + Math.cos(a) * r * .5, R(.4, 2), z + Math.sin(a) * r * .5, Math.cos(a) * v, R(1, 9) * k, Math.sin(a) * v, R(1.6, 3.8), 1.4, R(4, 9) * (.5 + .5 * k), .24, .20, .16, .42, now); }
    for (let i = 0; i < 34 * k; i++) { const a = R(0, 6.28), v = R(3, 16) * (.6 + .4 * k); this.debris.emit(x + Math.cos(a) * r * .6, .3, z + Math.sin(a) * r * .6, Math.cos(a) * v, R(6, 23) * (.45 + .55 * k), Math.sin(a) * v, R(.08, .50) * (.55 + .5 * k), R(4, 8), now, Math.random() < .82 ? 4 : 0); }
    for (let i = 0; i < 30 * k; i++) { const a = R(0, 6.28), v = R(8, 30); P.emit(FX.drop, x + Math.cos(a) * r * .7, .3, z + Math.sin(a) * r * .7, Math.cos(a) * v, R(5, 17), Math.sin(a) * v, R(.6, 1.4), .02, .02, .8, .9, 1, 1, now); }
    if (k > .6) for (let i = 0; i < 34; i++) { const a = R(0, 6.28), v = R(6, 30); P.emit(FX.spark, x + Math.cos(a) * r * .5, .3, z + Math.sin(a) * r * .5, Math.cos(a) * v, R(3, 16), Math.sin(a) * v, R(.4, 1), .02, .012, 14, 5, 1, 1, now); }
  }
  private explode(p: THREE.Vector3, h: number, side: number, k: number) {
    const now = this.time, rx = -Math.cos(h) * side, rz = -Math.sin(h) * side; this.lightAt(p.clone().add(V(rx * 4, 0, rz * 4)), '#ff7a30', 30 * k, 60, .7);
    for (let i = 0; i < 34 * k; i++) { const v = R(4, 26); this.debris.emit(p.x + R(-3, 3), p.y + R(-3, 3), p.z + R(-3, 3), rx * v + R(-9, 9), R(-3, 13), rz * v + R(-9, 9), R(.15, .95) * k ** .5, R(5, 9), now); }
    for (let i = 0; i < 70 * k; i++) { const v = R(4, 34); this.fx.emit(FX.spark, p.x, p.y + R(-2, 2), p.z, rx * v + R(-14, 14), R(-4, 18), rz * v + R(-14, 14), R(.6, 1.7), .045, .02, 16, 6, 1.2, 1, now); }
    for (let i = 0; i < 5 + 11 * k; i++) { const v = R(0, 1); this.fx.emit(FX.flame, p.x + R(-2.5, 2.5), p.y + R(-2, 2), p.z + R(-2.5, 2.5), rx * lerp(3, 26, v) + R(-7, 7), R(-1, 13), rz * lerp(3, 26, v) + R(-7, 7), R(.7, 1.6), R(1, 2.2), lerp(8.5, 4, v) * k ** .4, 9, 3.4, .8, 1, now - R(0, .06)); }
    for (let i = 0; i < 20 * k; i++) this.fx.emit(FX.smoke, p.x + R(-3, 3), p.y + R(-3, 3), p.z + R(-3, 3), rx * R(2, 15) + R(-5, 5), R(-3, 7), rz * R(2, 15) + R(-5, 5), R(2, 4.5), 2, R(7, 13), .22, .21, .21, .65, now);
  }
  /** Poeira grossa que rola da calçada para a avenida. */
  private nuvem(b: { s: number; wd: number; side: number; front: number }, n: number, y: number) { for (let i = 0; i < n; i++) { const f = this.world.track.world(b.s + R(-.6, .6) * b.wd, b.side * (b.front - R(-3, 5))), v = R(4, 19), rx = -Math.cos(f.h) * b.side, rz = -Math.sin(f.h) * b.side, l = R(-9, 9), t = R(.85, 1.15); this.fx.emit(FX.smoke, f.x, R(.5, 1) * y, f.z, rx * v + Math.sin(f.h) * l, R(-3, 3), rz * v - Math.cos(f.h) * l, R(2.6, 5.2), 3, R(9, 17), .25 * t, .235 * t, .22 * t, R(.38, .62), this.time - R(0, .1)); } }
  /** Explosão do tamanho do carro: a bola de fogo segue com ele, sem tapar a tela. */
  private estoura(k: number) {
    const w = this.world, c = w.car, now = this.time, h = w.track.heading(c.s), p = this.car.root.position, vx = Math.sin(h) * c.u, vz = -Math.cos(h) * c.u; this.lightAt(p.clone().setY(1.6), '#ff7a30', 16 * k, 34, .55);
    for (let i = 0; i < 13 * k; i++) this.fx.emit(FX.flame, p.x + R(-.8, .8), R(.6, 1.5), p.z + R(-.8, .8), vx * .8 + R(-5, 5), R(2, 9), vz * .8 + R(-5, 5), R(.4, .9), .5, R(1.1, 2.3) * k, 5.5, 2.1, .5, .9, now - R(0, .05));
    for (let i = 0; i < 9 * k; i++) this.fx.emit(FX.smoke, p.x + R(-1, 1), R(.8, 2), p.z + R(-1, 1), vx * .55 + R(-3, 3), R(3, 8), vz * .55 + R(-3, 3), R(1.4, 2.8), .8, R(2.2, 3.8), .07, .065, .065, .55, now);
    for (let i = 0; i < 70 * k; i++) this.fx.emit(FX.spark, p.x, 1, p.z, vx * R(.4, 1) + R(-14, 14), R(1, 15), vz * R(.4, 1) + R(-14, 14), R(.5, 1.4), .03, .012, 15, 6, 1.2, 1, now);
    for (let i = 0; i < 18 * k; i++) this.debris.emit(p.x, 1, p.z, vx * .7 + R(-8, 8), R(3, 12), vz * .7 + R(-8, 8), R(.04, .18), R(4, 8), now);
  }
  private ardeu = true;
  private ruiu: ReturnType<City['rui']> = null; private queimou = new Set<number>();
  /** Destroços parados pegam fogo; dos focos perto da câmera sobem fumaça e fagulhas. */
  private queima(dt: number) {
    const w = this.world, now = this.time; for (const o of w.traffic) { const k = o.wreck; if (!k || k.grip || k.thrown || k.t < .7 || Math.abs(k.vs) > 5 || k.y > .4 || this.queimou.has(o.id)) continue; this.queimou.add(o.id); if (o.id % 5 < 3) { const f = w.track.world(o.s, o.n); this.fogos.acende(f.x, .5, f.z, 1.9, 4.2, R(9, 14), now); this.lightAt(V(f.x, 1.5, f.z), '#ff7a28', 16, 24, .6); } }
    this.fogos.perto.forEach((f, i) => { for (let k = this.every('chama' + i, 7, dt); k > 0; k--) this.fx.emit(FX.smoke, f.x + R(-.4, .4) * f.w, f.y + f.h * R(.55, .9), f.z + R(-.4, .4) * f.w, R(0, 3), R(5, 9), R(-1, 2), R(2.4, 4.4), f.w * .5, f.w * R(1.6, 2.6), .055, .050, .050, .42, now); for (let k = this.every('fagulha' + i, 16, dt); k > 0; k--) this.fx.emit(FX.spark, f.x + R(-.5, .5) * f.w, f.y + R(.2, 1), f.z + R(-.5, .5) * f.w, R(-3, 5), R(9, 21), R(-3, 4), R(.7, 1.7), .03, .012, 14, 5.4, 1, 1, now); });
  }
  /** Beirada de um terraço que se desfaz. */
  private beirada(s: number, side: number, y: number, n: number, k: number) { for (let i = 0; i < n; i++) this.later.push({ t: i * .05, f: () => { const g = this.world.track.world(s + R(-12, 12), side * (SW + .2)), p = V(g.x, y - R(0, 3), g.z); this.explode(p, g.h, side, .5 * k); this.pour(p, g.h, side); } }); }
  /** Fachada despejando concreto e poeira logo depois do corte. */
  private pour(p: THREE.Vector3, h: number, side: number) {
    const now = this.time, rx = -Math.cos(h) * side, rz = -Math.sin(h) * side;
    for (let i = 0; i < 16; i++) { const v = R(2, 11); this.debris.emit(p.x + R(-3, 3), p.y - R(0, 5), p.z + R(-3, 3), rx * v + R(-3, 3), R(-7, 2), rz * v + R(-3, 3), R(.10, .75), R(6, 11), now); }
    for (let i = 0; i < 9; i++) { const v = R(1, 8); this.fx.emit(FX.smoke, p.x + R(-2, 2), p.y - R(0, 8), p.z + R(-2, 2), rx * v, R(-16, -4), rz * v, R(1.8, 3.6), 1.6, R(5, 9), .27, .26, .25, .5, now); }
  }
  /** Parede de poeira que corre pela avenida nos dois sentidos quando a torre bate. */
  private dust(s: number, k: number) { for (let i = 0; i < 150 * k; i++) { const dir = Math.random() < .62 ? -1 : 1, f = this.world.track.world(s + R(-9, 9), R(4 - SW, SW - 4)), v = R(6, 40) * dir; this.fx.emit(FX.smoke, f.x, R(.8, 9), f.z, Math.sin(f.h) * v + R(-4, 4), R(-1, 5), -Math.cos(f.h) * v + R(-4, 4), R(2.6, 5.5), 2.5, R(7, 15), .27, .255, .24, R(.35, .62), this.time); } }
  /** Chuva de destroços sobre a pista, do alto. */
  private rain2(s: number, n: number, y0: number, y1: number) { for (let i = 0; i < n * 1.4; i++) { const f = this.world.track.world(s + R(-13, 13), R(3 - SW, SW - 3)); this.debris.emit(f.x, R(y0, y1), f.z, R(-4, 4), R(-6, 3), R(-4, 4), R(.12, 1.1), R(6, 11), this.time); if (i % 3 === 0) this.fx.emit(FX.smoke, f.x, R(y0, y1) * .8, f.z, R(-3, 3), R(-9, -3), R(-3, 3), R(1.8, 3.4), 2, R(6, 11), .24, .23, .23, .45, this.time); if (i % 4 === 0) this.fx.emit(FX.spark, f.x, R(y0, y1), f.z, R(-6, 6), R(-3, 5), R(-6, 6), R(.7, 1.5), .03, .015, 6, 10, 15, 1, this.time); } }

  /** Estrago contínuo: ombros raspando nas fachadas, disparos contra os prédios e a poeira das torres em queda. */
  private destroy(dt: number) {
    const w = this.world, l = w.col, now = this.time; this.city.age(dt); this.later = this.later.filter(q => (q.t -= dt) > 0 || (q.f(), false));
    if (l.mood === 'persegue' && Math.abs(l.n) > 12 && l.s > this.biteS + 30 && w.wall(l.s + 6, Math.sign(l.n))) { this.biteS = l.s; const side = Math.sign(l.n), f = w.track.world(l.s + 6, side * (SW + .6)), p = V(f.x, R(12, 26), f.z); this.city.bite(p.x, p.y, p.z, R(5, 9)); this.explode(p, f.h, side, .55); }
    for (const f of w.falls) { const t = w.time - f.t0; if (f.t0 < 0 || t < FALL.wait || t > FALL.wait + FALL.time + .4) continue; const q = fallPose(t); if (t < FALL.wait + FALL.time) for (let k = this.every('estouro', 3.4, dt); k > 0; k--) { const L = R(10, 78), g = w.track.world(f.s + R(-9, 9), f.side * (SW + .4 - Math.sin(q.angle) * L)); this.explode(V(g.x, FALL.hinge + Math.cos(q.angle) * L, g.z), g.h, f.side, R(.55, .95)); } for (let k = this.every('queda', 60, dt); k > 0; k--) { const L = R(0, 74), y = FALL.hinge + Math.cos(q.angle) * L, n = f.side * (SW + .6 - Math.sin(q.angle) * L), g = w.track.world(f.s + R(-12, 12), n), v = Math.sin(q.angle) * L * .5; this.fx.emit(FX.smoke, g.x, y, g.z, R(-3, 3) - Math.cos(g.h) * f.side * v, R(-8, 1), R(-3, 3) - Math.sin(g.h) * f.side * v, R(1.6, 3.4), 2, R(6, 11), .24, .23, .23, .5, now); if (k % 2) this.debris.emit(g.x, y, g.z, R(-4, 4) - Math.cos(g.h) * f.side * v, R(-6, 2), R(-4, 4) - Math.sin(g.h) * f.side * v, R(.12, .8), R(5, 9), now); } }
  }
  private sparks(p: THREE.Vector3, h: number, u: number, n: number, side: number) { for (let i = 0; i < Math.min(80, n); i++) { const f = u * R(.35, .85), l = R(-1, 6) * side; this.fx.emit(FX.spark, p.x + R(-.2, .2), p.y + R(-.2, .2), p.z + R(-.6, .6), Math.sin(h) * f + Math.cos(h) * l, R(.5, 8), -Math.cos(h) * f + Math.sin(h) * l, R(.25, .9), .016, .009, 15, 6.5, 1.6, 1, this.time); } }

  /** Água levantada pelos pneus, chuva quebrando na lataria e poeira do colosso. */
  /** Rastro do que o oni arremessa: poeira, brasas e a luz do atrito, para o jogador ler a trajetória. */
  private wakes(dt: number) {
    const w = this.world, now = this.time, go = (id: number, s: number, n: number, y: number, r: number) => {
      const f = w.track.world(s, n), old = this.fly.get(id); this.fly.set(id, V(f.x, y, f.z)); if (!old) return; const v = V(f.x, y, f.z).sub(old).divideScalar(Math.max(dt, .001)); if (v.length() > 400) return;
      for (let i = 0; i < 3; i++) { const q = Math.random(); this.fx.emit(FX.smoke, lerp(old.x, f.x, q) + R(-r, r) * .4, lerp(old.y, y, q) + R(-r, r) * .4, lerp(old.z, f.z, q) + R(-r, r) * .4, v.x * .12 + R(-2, 2), v.y * .12 + R(-1, 2), v.z * .12 + R(-2, 2), R(.7, 1.5), 1, r * R(.9, 1.7), .20, .17, .15, .40, now); }
      for (let i = 0; i < 5; i++) this.fx.emit(FX.spark, f.x + R(-r, r) * .5, y + R(-r, r) * .5, f.z + R(-r, r) * .5, v.x * .45 + R(-7, 7), v.y * .45 + R(-4, 8), v.z * .45 + R(-7, 7), R(.4, 1), .035, .016, 15, 5.5, 1.1, 1, now);
      if (Math.random() < .5) this.debris.emit(f.x, y, f.z, v.x * .5 + R(-5, 5), v.y * .5 + R(-3, 5), v.z * .5 + R(-5, 5), R(.08, .35), R(4, 9), now); if (r > 1.6 && this.every('rastro' + id, .07, 1)) this.lightAt(V(f.x, y, f.z), '#ff7a30', 9, 26, .16); };
    for (const r of w.rubble) if (r.from && w.time < r.land && w.time > r.from.t) { const T = r.land - r.from.t, q = w.time - r.from.t, p = q / T; go(r.id, r.from.s + (r.s - r.from.s) * p, r.from.n + (r.n - r.from.n) * p, r.from.y + (-r.from.y / T + 10.5 * T) * q - 10.5 * q * q, r.r); }
    for (const o of w.traffic) if (o.wreck?.thrown) go(o.id, o.s, o.n, o.wreck.y + .7, 2);
    if (this.fly.size > 24) for (const k of this.fly.keys()) { this.fly.delete(k); if (this.fly.size < 12) break; }
  }
  private emitters(dt: number) { this.wakes(dt); this.queima(dt);
    const w = this.world, c = w.car, now = this.time, wet = clamp((c.u - 6) / 60), yaw = w.track.heading(c.s) + c.psi, sn = Math.sin(yaw), cs = Math.cos(yaw), hs = w.track.heading(c.s), vx = Math.sin(hs) * c.u, vz = -Math.cos(hs) * c.u;
    c.wheels.forEach((q, i) => { if (q.air) return; const f = w.track.world(c.s + q.y * Math.cos(c.psi) - q.x * Math.sin(c.psi), c.n + q.y * Math.sin(c.psi) + q.x * Math.cos(c.psi)), out = Math.sign(q.x), rear = i > 1, slip = c.drift;
      for (let k = this.every('spray' + i, (rear ? 62 : 24) * wet * (1 + slip), dt); k > 0; k--) { const b = R(0, dt), l = out * R(-.6, 3.4) + R(-1, 1); this.fx.emit(FX.spray, f.x - vx * b - sn * .3, R(.04, .22), f.z - vz * b + cs * .3, vx * R(.22, .55) + cs * l, R(1.6, 5.6) * (.5 + wet), vz * R(.22, .55) + sn * l, R(.32, .85), .10, R(.55, 1.5), .62, .70, .82, .17, now - b); }
      if (rear) for (let k = this.every('gota' + i, 34 * wet, dt); k > 0; k--) this.fx.emit(FX.drop, f.x, .1, f.z, vx * R(.3, .7) + R(-3, 3), R(2, 8), vz * R(.3, .7) + R(-2, 2), R(.3, .7), .012, .010, .8, .9, 1, 1, now); });
    for (const o of w.traffic) { if (o.wreck || o.s < c.s - 20 || o.s > c.s + 130) continue; for (let k = this.every('t', 13, dt); k > 0; k--) { const f = w.track.world(o.s - (o.kind === 'caminhao' || o.kind === 'onibus' ? 6 : 2.2), o.n + R(-1, 1)); this.fx.emit(FX.spray, f.x, .25, f.z, Math.sin(f.h) * o.v * .5, R(1, 3), -Math.cos(f.h) * o.v * .5, R(.5, 1), .25, R(1, 1.9), .6, .68, .8, .17, now); } }
    this.beast(dt);
    // último quarto da lataria: o motor pega fogo
    if (c.integrity <= .25 && this.mode !== 'capa') { const m = c.dead, g = m ? 1 : .9; for (let k = this.every('motor', m ? 34 : 20, dt); k > 0; k--) { const f = w.track.world(c.s + R(m ? -.9 : 1.1, 1.8), c.n + R(-.6, .6)); this.fx.emit(FX.flame, f.x, .85 + c.heave, f.z, vx * g + R(-.6, .6), m ? R(2.5, 6) : R(.8, 2), vz * g + R(-.6, .6), m ? R(.45, .85) : R(.18, .34), m ? .45 : .16, m ? R(.7, 1.15) : R(.3, .5), 7, 2.8, .7, .9, now); if (k % 2) this.fx.emit(FX.spark, f.x, 1, f.z, vx * .7 + R(-3, 3), R(1, 7), vz * .7 + R(-3, 3), R(.3, .8), .014, .006, 14, 5.4, 1, 1, now); }
      if (c.dead && !this.ardeu && c.u < 2) { this.ardeu = true; const f = w.track.world(c.s + .6, c.n); this.fogos.acende(f.x, .5, f.z, 1.7, 3.6, 20, now); } }
    if (c.integrity <= .5) for (let k = this.every('fumo', 34 * (1 - c.integrity), dt); k > 0; k--) { const f = w.track.world(c.s + 1.4, c.n + R(-.4, .4)); this.fx.emit(FX.smoke, f.x, .95, f.z, vx * .55 + R(-1, 1), R(1, 3), vz * .55, R(.5, 1.2), .25, R(1, 1.8), .10, .10, .11, .45, now); }
    if (c.boosting) for (let k = this.every('brasa', 60, dt); k > 0; k--) this.fx.emit(FX.spark, this.car.root.position.x - sn * 2.4, .5, this.car.root.position.z + cs * 2.4, vx * .35 + R(-2, 2), R(-1, 3), vz * .35 + R(-2, 2), R(.2, .5), .012, .006, 4, 7, 16, 1, now);
  }

  /** O que o colosso solta: fumaça das chaminés, brasas da boca, terra que escorre das mãos e dos sulcos, água levantada. */
  private beast(dt: number) {
    const w = this.world, l = w.col, now = this.time, v = this.col, d = Math.abs(w.car.s - l.s); if (!l.visible || d > 460) return; const f = w.track.world(l.s, l.n), sx = Math.sin(f.h) * l.v, sz = -Math.cos(f.h) * l.v, P = this.fx;
    for (let k = this.every('pipe', 46, dt); k > 0; k--) { const p = v.pipes[k % 4]; P.emit(FX.smoke, p.x, p.y, p.z, sx * .45 + R(-2, 2), R(5, 13), sz * .45 + R(-2, 2), R(1, 2.4), .7, R(2.4, 5), .10, .095, .10, .5, now); if (k % 3 === 0) P.emit(FX.spark, p.x, p.y, p.z, sx * .4 + R(-3, 3), R(6, 16), sz * .4 + R(-3, 3), R(.5, 1.2), .035, .012, 14, 5, .8, 1, now); }
    for (let k = this.every('boca', 40 * l.mouth, dt); k > 0; k--) { const q = R(6, 20); P.emit(k % 3 ? FX.smoke : FX.spark, v.eye.x, v.eye.y, v.eye.z, sx * .8 + v.look.x * q + R(-2, 2), v.look.y * q + R(0, 3), sz * .8 + v.look.z * q + R(-2, 2), R(.5, 1.2), k % 3 ? .6 : .03, k % 3 ? R(1.6, 3) : .012, k % 3 ? .34 : 14, k % 3 ? .30 : 5, k % 3 ? .28 : .8, k % 3 ? .28 : 1, now); }
    l.limbs.forEach((L, i) => { const g = w.track.world(L.s, L.n), up = !L.planted && !L.wall; const lift = up && !l.air && L.y > .3 && L.y < 9; this.handS[i] ??= L.s; const moved = Math.abs(L.s - this.handS[i]); this.handS[i] = L.s;
      if (lift) for (let k = this.every('mao' + i, 60, dt); k > 0; k--) { const t = R(.7, 1.2); P.emit(FX.dirt, g.x + R(-1.6, 1.6), L.y + R(0, 3), g.z + R(-1.6, 1.6), R(-2, 2) + sx * .25, R(-2, 3), R(-2, 2) + sz * .25, R(.6, 1.3), .25, R(.6, 1.3), .14 * t, .11 * t, .08 * t, .9, now); if (k % 4 === 0) this.debris.emit(g.x, L.y + 1, g.z, sx * .4 + R(-3, 3), R(-1, 4), sz * .4 + R(-3, 3), R(.06, .22), R(3, 6), now, 4); }
      if (L.planted && !l.air && moved > .05 && Math.abs(l.v) > 6) for (let k = this.every('sulco' + i, 110, dt); k > 0; k--) { const t = R(.7, 1.2), o = R(-1.5, 1.5); P.emit(FX.dirt, g.x + R(-1.2, 1.2), 0, g.z + R(-1.2, 1.2), sx * R(.3, .9) + o * 4, R(3, 15), sz * R(.3, .9) + R(-3, 3), R(.7, 1.6), .4, R(1.2, 2.6), .15 * t, .112 * t, .078 * t, 1, now); if (k % 3 === 0) this.debris.emit(g.x + o, .4, g.z, sx * R(.3, .9) + o * 5, R(3, 13), sz * R(.3, .9), R(.08, .42), R(3, 6), now, 4); if (k % 2) P.emit(FX.spark, g.x, .2, g.z, sx * R(.4, 1) + R(-6, 6), R(1, 9), sz * R(.4, 1) + R(-6, 6), R(.3, .9), .02, .01, 15, 6, 1.4, 1, now); } });
  }

  private camera(dt: number, fixo = false) {
    const w = this.world, c = w.car, h = w.track.heading(c.s), root = this.car.root.position, k = clamp(c.u / 107), cam = this.cam; this.shake *= Math.exp(-3.6 * dt); let fov: number, roll = 0, treme = op.tremor; const D = this.diretor?.camera(dt);
    if (D) { this.camP.copy(D.p); this.camL.copy(D.dir); fov = D.fov; treme = 0; }
    else if (this.mode === 'capa' || Q.get('camera') === 'capa') {   // abertura: planos alternados em volta do carro e do que vem atrás dele
      const t = this.time % 32, a = Math.floor(t / 8), q = (t % 8) / 8, at = (f: number, r: number, y: number) => V(root.x + Math.sin(h) * f + Math.cos(h) * r, y, root.z - Math.cos(h) * f + Math.sin(h) * r); let P: THREE.Vector3, L: THREE.Vector3;
      if (a === 0) { P = at(lerp(8.6, 7.4, q), lerp(3.4, 2.2, q), lerp(.8, 1.1, q)); L = at(-10, .2, 4.4); fov = 58; } else if (a === 1) { P = at(-lerp(8.4, 9.6, q), lerp(-3.6, -2.2, q), lerp(2.2, 3.4, q)); L = at(12, 0, 2.4); fov = 62; } else if (a === 2) { P = at(lerp(2.6, 1.2, q), 4.4, .7); L = at(-1.6, 0, 1.0); fov = 52; } else { P = at(-lerp(17, 14, q), lerp(9, 6, q), lerp(11, 8, q)); L = at(26, -2, 1); fov = 60; }
      if (Math.abs((t % 8) - dt / 2) <= dt) this.cut = true; this.camP.copy(P); this.camL.copy(L).sub(P).normalize();
    } else {
      this.back = this.vivo && (this.keys.has('KeyC') || !!navigator.getGamepads?.().find(Boolean)?.buttons[3]?.pressed); if (this.mode === 'fim') { this.deadT += dt; if (this.rig.parado > 1 && w.venceu < 0) this.rig.passeia(dt); }
      this.rig.update({ root, h, psi: c.psi, bend: c.bend * .52, u: c.u, heave: c.heave, boost: c.boosting, steer: c.steer, back: this.back, solto: this.vivo }, dt); this.camP.copy(this.rig.p); this.camL.copy(this.rig.dir); fov = this.rig.fov; this.cut = true; roll = -c.roll * .18; if (fixo) treme = 0;
    }
    const n = (f: number, s: number) => Math.sin(this.time * f + s) * .6 + Math.sin(this.time * f * 2.3 + s * 2) * .4, s = (this.shake * this.shake * .55 + this.shake * .10 + k * k * .010) * treme * 1.4; this.fov = this.cut ? fov : damp(this.fov, fov, 5, dt);
    const old = cam.position.clone(); cam.position.copy(this.camP).add(V(n(31, 0) * s, n(37, 2) * s, n(29, 4) * s)); cam.position.y = Math.max(.28, cam.position.y); cam.up.set(0, 1, 0); cam.lookAt(cam.position.clone().add(this.camL).add(V(n(23, 1) * s * .06, n(27, 5) * s * .06, 0))); cam.rotateZ(roll + n(19, 3) * s * .10); if (Math.abs(cam.fov - this.fov) > .01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    const vel = cam.position.clone().sub(old).divideScalar(Math.max(dt, .001)); if (!fixo) this.rain.update(vel.length() > 160 ? V(Math.sin(h) * c.u, 0, -Math.cos(h) * c.u) : vel); this.cut = false;
  }

  private lights(dt: number) {
    const w = this.world, c = w.car, root = this.car.root.position, yaw = w.track.heading(c.s) + c.psi, dir = V(Math.sin(yaw), 0, -Math.cos(yaw)); this.dyn = this.dyn.filter(d => (d.t += dt) < d.life); const D = G.uDyn.value, C = G.uDynC.value; D.forEach(d => (d.w = 0));
    const put = (i: number, p: THREE.Vector3, r: number, col: THREE.Color, k: number) => { D[i].set(p.x, p.y, p.z, r); C[i].set(col.r * k, col.g * k, col.b * k); }; const b = this.car.u.uBrake.value, j = this.car.u.uJet.value;
    put(0, root.clone().addScaledVector(dir, -2.5).setY(.65), 11, new THREE.Color('#ff1a10'), .9 + 3.4 * b); if (j > .02) put(1, root.clone().addScaledVector(dir, -4.4).setY(.45), 20, new THREE.Color('#4a86ff'), 4.2 * j * R(.85, 1.1)); put(2, root.clone().setY(.12), 4.2, new THREE.Color('#1fd6ff'), 1.3);
    this.dyn.slice(-3).forEach((d, i) => put(3 + i, d.p, d.r, d.c, (1 - d.t / d.life) ** 2));
    G.uCarP.value.copy(root).addScaledVector(dir, 1.95).setY(.66 + c.heave); G.uCarD.value.copy(dir).setY(-.035 + c.pitch * .8).normalize(); const f = c.integrity < .45 && Math.random() < .07 ? .3 : 1; G.uHeadC.value.set(5.4 * f, 5.0 * f, 4.3 * f);
    // relâmpagos
    const F = G.uFlash.value; this.raios.update(dt, this.cam.position); if (this.diretor?.claro) { G.uRaio.value.set(.35, .8, .5).normalize(); F.set(.95, .98, 1.08, this.diretor.claro); return; }
    if ((this.flash -= dt) < 0) { this.flash = R(2.8, 7); const d = R(280, 820), f = w.track.world(c.s + d, (Math.random() < .5 ? -1 : 1) * R(45, 90 + d * .35)); this.raios.cai(f.x, R(0, 50), f.z, R(.45, .8), 380); this.sound.thunder(d / 420); } F.set(.70, .82, 1.15, this.raios.clarao * .95);
  }
  /** O clarão da garganta é o holofote do colosso: segue o carro e projeta sombras. */
  private eye(dt: number) {
    const w = this.world, c = w.car, l = w.col, root = this.car.root.position, t = root.clone().setY(1); this.col.update(w, t, Math.max(dt, .001)); const e = this.pipe.eyeCam, p = this.col.eye.clone().addScaledVector(this.col.look, 3.5), face = smooth(.80, .97, t.sub(p).normalize().dot(this.col.look));
    e.position.copy(p); e.up.set(0, 1, 0); e.lookAt(p.clone().add(this.col.look)); e.fov = lerp(26, 20, this.col.heat); const near = l.visible ? smooth(400, 210, Math.abs(l.gap(c))) : 0, k = near * face * (4 + 15 * l.mouth) * (.9 + .1 * Math.sin(this.time * 47)); G.uEyeP.value.copy(p); G.uEyeC.value.set(k, k * .40, k * .13);
  }

  frame(dt: number, forced?: Input) {
    this.slowT -= dt; this.slow = damp(this.slow, this.slowT > 0 ? .34 : this.pouso > .1 && this.mode === 'jogo' ? (this.rig.j > .05 ? .55 : 1) : 1, this.slowT > 0 ? 22 : 7, dt); const sd = dt * this.slow; if (this.pouso > 0 && (this.pouso -= sd) < .30) this.rig.pousa(); this.simulate(sd, forced);
    const w = this.world, c = w.car, f = w.track.world(c.s, c.n); this.path.update(w.track, c.s); this.city.update(w); this.traffic.update(w); this.rubble.update(w, this.city.frente); this.ground.update(w); this.road.update(w, sd, this.time); this.colunas.update(w, this.city.corta); this.car.root.position.set(f.x, 0, f.z); this.car.root.rotation.y = -(f.h + c.psi); this.car.update(c, Math.max(sd, .0005)); this.car.root.updateMatrixWorld(true); this.jets.update(this.time); this.trails.update(this.car.body, c, sd);
    this.eye(sd); this.camera(sd); G.uVe.value.set(f.x, .8 + c.heave, f.z, damp(G.uVe.value.w, this.mode === 'jogo' && !this.diretor && this.rig.j < .05 && op.camera < 3 ? 1 : 0, 9, dt)); this.lights(sd); this.cam.updateMatrixWorld(); this.fogos.update(this.time, this.city.fogos, this.cam.position, this.cam.getWorldDirection(V())); this.fx.flush(); this.city.recorta(this.cam); this.col.recorta(this.cam); this.city.pickAir(this.cam.position, this.cam.getWorldDirection(V()));
    { const h = w.track.heading(c.s) + c.psi * .5, r = this.pipe.rear, q = this.car.root.position; r.position.set(q.x - Math.sin(h) * 1.2, 1.55 + c.heave * .5, q.z + Math.cos(h) * 1.2); r.up.set(0, 1, 0); r.lookAt(r.position.x - Math.sin(h) * 10, r.position.y + 3.9, r.position.z + Math.cos(h) * 10); this.pipe.rearOn.value = damp(this.pipe.rearOn.value, this.mode === 'jogo' && op.retrovisor && !this.back && this.rig.desvio < 1 && w.col.visible && w.col.gap(c) > -4 ? 1 : 0, 9, dt); }
    const P = this.pipe.post; P.uSpeed.value = clamp((c.u - 40) / 67); P.uHurt.value = damp(P.uHurt.value, this.mode === 'jogo' ? smooth(.5, .05, c.integrity) : 0, 4, dt); P.uFade.value = Math.min(1, P.uFade.value + dt * 1.4);
    this.pipe.oni.copy(this.col.delta); this.pipe.render(this.cam, this.car.root, sd); if (this.mode === 'jogo') { const o = V().copy(this.col.chest).sub(this.cam.position), e = this.camL; this.hud.update(w, dt, Math.atan2(e.x * o.z - e.z * o.x, e.x * o.x + e.z * o.z)); }
    this.sound.update({ u: c.u, gas: c.gas, boost: c.boosting, slip: c.drift, air: c.wheels.every(q => q.air), dead: c.dead, near: w.col.visible ? clamp(1 - Math.abs(w.col.gap(c)) / 120) : 0, slow: lerp(.6, 1, this.slow) });
  }
}
