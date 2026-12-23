import * as THREE from 'three';
import './style.css';
import './animacoes.css';
import { carrega, type Diretor, type Game } from './jogo';
import { clamp, damp } from './sim/math';
import { ROAD } from './sim/track';
import { World } from './sim/world';

/** Visor do colosso: toca cada golpe do jogo isolado, com o mesmo motor, e deixa girar em volta, pausar e voltar quadro a quadro. */
interface Acao { id: string; nome: string; sobre: string; T: number; d: number; y: number; giro: number; u?: number }
const ACOES: Acao[] = [
  { id: 'galope', nome: 'Corrida', sobre: 'Galope pesado: as mãos caem uma depois da outra, a coluna dobra e estica, e a cabeça tenta ficar firme.', T: 6, d: 68, y: 12, giro: 1.25 },
  { id: 'surge', nome: 'Surgimento', sobre: 'Atravessa um prédio de dentro para fora e cai de quatro na avenida.', T: 4.6, d: 116, y: 21, giro: -.35 },
  { id: 'rugido', nome: 'Rugido', sobre: 'Puxa o ar, abre os braços, ruge e bate no peito.', T: 2.5, d: 98, y: 23, giro: .45 },
  { id: 'investida', nome: 'Investida', sobre: 'Vem de frente e desce o punho onde o carro vai passar.', T: 3.6, d: 74, y: 15, giro: .7 },
  { id: 'vira', nome: 'Meia-volta', sobre: 'Gira no ar depois que o carro passa e já cai correndo.', T: 2.6, d: 76, y: 15, giro: 1.9 },
  { id: 'soco', nome: 'Soco lateral', sobre: 'Emparelha com o carro, arma o braço por cima do ombro e soca a pista à frente dele, duas vezes.', T: 5, d: 72, y: 14, giro: -2.35 },
  { id: 'mordida', nome: 'Mordida', sobre: 'Emparelha, recua o pescoço e fecha a boca de lado sobre o carro.', T: 3.6, d: 60, y: 11, giro: -2.35 },
  { id: 'arremesso', nome: 'Arremesso correndo', sobre: 'Arranca um pedaço de prédio sem parar de correr e joga por cima do ombro.', T: 3, d: 78, y: 16, giro: -2.1 },
  { id: 'terraco', nome: 'Em cima do prédio', sobre: 'Salta para um terraço lá na frente, ruge, arranca pedaços da laje, arremessa com uma mão e com a outra e pula de volta na avenida.', T: 7.4, d: 128, y: 27, giro: .12 },
  { id: 'escala', nome: 'Escalada', sobre: 'Salta para a fachada, crava mãos e pés, esfarela a parede e arremessa.', T: 6, d: 84, y: 20, giro: .35 },
  { id: 'derruba', nome: 'Derruba o prédio', sobre: 'Cai com os pés na base da torre, que cede e tomba sobre a avenida.', T: 6, d: 120, y: 22, giro: 2.7 },
  { id: 'salto', nome: 'Salto por cima', sobre: 'Agacha, estica o corpo inteiro no impulso, recolhe no alto e aterrissa de frente para o carro.', T: 4.4, d: 92, y: 17, giro: 1.35 },
];
const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!, Q = new URLSearchParams(location.search), DT = 1 / 60;

class Visor implements Diretor {
  claro = 1; private a = ACOES[0]; private t = 0; private parado = false; private ritmo = 1; private jogador = false; private yaw = 0; private e = .10; private d = 60; private foco = new THREE.Vector3(); private novo = true; private giro = 0;
  constructor(private g: Game) {
    g.diretor = this; g.mode = 'mostra'; g.hud.show(false); ACOES.forEach(a => { const b = document.createElement('button'); b.textContent = a.nome; b.dataset.id = a.id; b.addEventListener('click', () => this.escolhe(a)); $('#acoes').append(b); });
    const grupo = (q: string, L: [string, () => void][], i: number) => L.forEach(([n, f], k) => { const b = document.createElement('button'); b.textContent = n; b.setAttribute('aria-pressed', String(k === i)); b.addEventListener('click', () => { [...b.parentElement!.children].forEach(x => x.setAttribute('aria-pressed', String(x === b))); f(); }); $(q).append(b); });
    grupo('#ritmo', [['0,25×', () => (this.ritmo = .25)], ['0,5×', () => (this.ritmo = .5)], ['1×', () => (this.ritmo = 1)]], 2); grupo('#vista', [['Livre', () => { this.jogador = false; this.novo = true; }], ['Do jogador', () => { this.jogador = true; g.city.corta = 0; g.rig.zera(); }]], 0); grupo('#luz', [['Clara', () => (this.claro = 1)], ['Do jogo', () => (this.claro = 0)]], 0);
    $('#toca').addEventListener('click', () => this.pausa(!this.parado)); $('#mais').addEventListener('click', () => { this.pausa(true); this.passo(); }); $('#menos').addEventListener('click', () => { this.pausa(true); this.vai(this.t - 2 * DT); }); $<HTMLInputElement>('#tempo').addEventListener('input', e => { this.pausa(true); this.vai(Number((e.target as HTMLInputElement).value) * this.a.T); });
    addEventListener('keydown', e => { const i = ACOES.indexOf(this.a); if (e.code === 'Space') this.pausa(!this.parado); else if (e.code === 'ArrowRight') { this.pausa(true); this.passo(); } else if (e.code === 'ArrowLeft') { this.pausa(true); this.vai(this.t - 2 * DT); } else if (e.code === 'ArrowDown') this.escolhe(ACOES[(i + 1) % ACOES.length]); else if (e.code === 'ArrowUp') this.escolhe(ACOES[(i + ACOES.length - 1) % ACOES.length]); else return; e.preventDefault(); });
    const tela = $('#tela'); tela.addEventListener('pointerdown', e => tela.setPointerCapture(e.pointerId)); tela.addEventListener('pointermove', e => { if (!tela.hasPointerCapture(e.pointerId)) return; if (this.jogador) g.rig.gira(e.movementX * 1.6, e.movementY * 1.6); else { this.yaw += e.movementX * .006; this.e = clamp(this.e + e.movementY * .005, -.16, 1.4); } }); tela.addEventListener('wheel', e => { this.d = clamp(this.d * Math.exp(e.deltaY * .001), 14, 220); }, { passive: true });
    this.escolhe(ACOES.find(a => a.id === Q.get('acao')) ?? ACOES[0]);
  }
  escolhe(a: Acao) { this.a = a; this.novo = true; this.yaw = 0; this.e = .10; this.d = a.d; this.giro = a.giro; [...$('#acoes').children].forEach(b => b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.id === a.id))); $('#sobre').textContent = a.sobre; history.replaceState(null, '', `?acao=${a.id}`); this.pausa(false); this.inicio(); }
  private pausa(p: boolean) { this.parado = p; $('#toca').classList.toggle('parado', p); $('#toca').setAttribute('aria-label', p ? 'Tocar' : 'Pausar'); }
  /** Mundo novo, sempre com o mesmo sorteio: a ação se repete igual a cada volta. */
  private inicio() {
    const g = this.g, id = this.a.id, w = (g.world = new World(id === 'derruba' ? 7 : 11)); w.quiet = w.god = true; w.car.u = 44; w.car.s = 1300; w.car.n = 2.25; g.ground.reset(); g.path.update(w.track, NaN);
    if (id === 'derruba') { let q = 0; w.step(DT, this.comando()); for (const f of w.falls) if (!q && f.s > w.car.s + 330) q = f.s; w.car.s = q - 205; }
    if (id === 'terraco') w.car.s = 1405;
    for (let i = 0; i < 6; i++) w.step(1 / 120, this.comando()); const corre = ['galope', 'arremesso', 'salto', 'soco', 'mordida'].includes(id); this.g.col.reset(); if (corre) { w.col.rehearse('galope', w.car, w); if (id === 'soco' || id === 'mordida') w.col.rehearse(id, w.car, w); for (let i = 0; i < 80; i++) { if (id === 'soco' || id === 'mordida') w.col.flank!.t = 0; this.mudo(DT); } if (id === 'arremesso' || id === 'salto') w.col.rehearse(id, w.car, w); } else w.col.rehearse(id === 'derruba' ? 'escala' : id, w.car, w); this.t = 0; g.rig.zera(); w.events.length = 0;
  }
  private mudo(dt: number) { const w = this.g.world; for (let i = 0; i < 2; i++) w.step(dt / 2, this.comando()); w.events.length = 0; this.g.col.update(w, this.alvo(), dt); }
  private alvo() { const w = this.g.world, f = w.track.world(w.car.s, w.car.n); return new THREE.Vector3(f.x, 1, f.z); }
  private vai(t: number) { t = clamp(t, 0, this.a.T); this.inicio(); while (this.t < t - 1e-6) { this.mudo(DT); this.t += DT; } this.g.frame(1e-4); this.mostra(); }
  private passo() { if (this.t >= this.a.T) this.inicio(); this.g.frame(DT); this.t += DT; this.mostra(); }
  private mostra() { $<HTMLInputElement>('#tempo').value = String(this.t / this.a.T); $('#relogio').textContent = `${this.t.toFixed(2).replace('.', ',')} de ${this.a.T.toFixed(1).replace('.', ',')} s`; }

  comando() { const w = this.g.world, c = w.car; c.u = 44; c.integrity = 1; const p = w.autopilot(); return { steer: this.a.id === 'soco' || this.a.id === 'mordida' ? clamp((2.25 - c.n) * .2 - c.drifting * .13, -.5, .5) : p.steer, gas: .6, brake: 0, nitro: false, hand: false }; }
  camera(dt: number) {
    if (this.jogador) return null; const w = this.g.world, c = w.col, rua = this.a.id === 'terraco', f = w.track.world(c.s, rua ? c.n * .45 : c.n), P = new THREE.Vector3(f.x, c.y * (rua ? .55 : .8) + this.a.y, f.z); if (this.novo || P.distanceTo(this.foco) > 160) { this.foco.copy(P); this.novo = false; } else { this.foco.x = P.x; this.foco.z = P.z; this.foco.y = damp(this.foco.y, P.y, 5, dt); }
    const y = f.h + this.giro + this.yaw, dir = new THREE.Vector3(Math.sin(y) * Math.cos(this.e), -Math.sin(this.e), -Math.cos(y) * Math.cos(this.e)), p = this.foco.clone().addScaledVector(dir, -this.d); p.y = Math.max(1.2, p.y); const sc = c.s + (p.x - f.x) * Math.sin(f.h) - (p.z - f.z) * Math.cos(f.h), q = w.track.world(sc, 0), n = (p.x - q.x) * Math.cos(q.h) + (p.z - q.z) * Math.sin(q.h), k = this.g.city.corta; if (rua) this.g.city.corta = 0; else if (Math.abs(n) > ROAD.walk - 4) this.g.city.corta = Math.sign(n); else if (k && n * k < ROAD.walk - 9) this.g.city.corta = 0; return { p, dir: this.foco.clone().sub(p).normalize(), fov: 44 };
  }
  loop = () => { let antes = performance.now(); const v = () => { requestAnimationFrame(v); const n = performance.now(), dt = Math.min(.05, (n - antes) / 1000 || 1 / 60); antes = n; if (this.parado) { this.g.frame(1e-5); return; } this.g.frame(dt * this.ritmo); this.t += dt * this.ritmo * this.g.slow; if (this.t >= this.a.T) this.inicio(); this.mostra(); }; v(); };
}

carrega(v => { $('#carregando i').style.transform = `scaleX(${v})`; }).then(g => { $('#visor').dataset.carga = '1'; const v = new Visor(g); (window as unknown as { visor: Visor }).visor = v; if (!Q.has('teste')) v.loop(); }).catch(e => { console.error(e); $('#carregando').textContent = 'Não foi possível carregar.'; });
