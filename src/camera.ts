import * as THREE from 'three';
import { guarda, op } from './opcoes';
import { clamp, damp, lerp, smooth } from './sim/math';

/** d: distância até o carro; e: elevação em radianos. Distância zero é a câmera do capô. */
export const PLANOS = [{ nome: 'Perto', d: 6.9, e: .20 }, { nome: 'Longe', d: 9.4, e: .25 }, { nome: 'Alta', d: 14, e: .42 }, { nome: 'Capô', d: 0, e: 0 }] as const;
const PI = Math.PI, volta = (a: number) => a - 2 * PI * Math.round(a / (2 * PI)), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export interface Alvo { root: THREE.Vector3; h: number; psi: number; bend: number; u: number; heave: number; boost: boolean; steer: number; back: boolean; solto: boolean }

/** Câmera em órbita controlada pelo jogador. Nada além do salto mexe nela sozinha. */
export class Rig {
  readonly p = V(); readonly dir = V(0, 0, -1); fov = 68; roll = 0; /** Segundos sem o jogador mexer. */ parado = 99; /** 0 a 1: plano do salto. */ j = 0;
  private y = 0; private ty = 0; private e = 0; private te = op.altura; private z = op.zoom; private base = NaN; private extra = 0; private voltando = false; private lado = 1; private jt = 0; private d = 0; private corte = true;

  /** Mouse em pixels ou direcional já convertido. */
  gira(dx: number, dy: number) { const k = lerp(.0007, .0036, op.sens); this.ty += dx * k; this.te = clamp(this.te + dy * k * .8 * (op.inverteY ? -1 : 1), -1.05, 1.05); this.parado = 0; this.voltando = false; this.jt = 0; op.altura = this.te; guarda(); }
  aproxima(k: number) { op.zoom = clamp(op.zoom * k, .62, 2.4); guarda(); }
  centra() { this.voltando = true; this.ty = volta(this.ty); this.te = op.altura = 0; op.zoom = 1; guarda(); }
  troca() { op.camera = (op.camera + 1) % PLANOS.length; this.te = op.altura = 0; op.zoom = 1; guarda(); }
  /** Plano do salto: gira por fora do carro e mostra quem vem atrás. */
  salto(lado: number) { if (!op.salto || this.parado < 1 || PLANOS[op.camera].d === 0) return; this.lado = lado; this.jt = 1; }
  pousa() { this.jt = 0; }
  /** Volta lenta em torno do carro parado, na tela de fim. */
  passeia(dt: number) { this.ty += dt * .22; this.te = damp(this.te, op.altura - .04, 1, dt); }
  /** Vira devagar para o que ficou para trás e continua à deriva. */
  olha(lado: number) { this.alvoOlha = lado * 2.75; }
  private alvoOlha = 0;
  /** Recomeça atrás do carro, sem transição. */
  zera() { this.alvoOlha = 0; this.ty = this.y = 0; this.base = NaN; this.jt = this.j = 0; this.parado = 99; this.corte = true; }
  /** Desvio horizontal em relação à traseira do carro. */
  get desvio() { return Math.abs(volta(this.y)) + this.j * PI; }

  update(a: Alvo, dt: number) {
    const P = PLANOS[op.camera] ?? PLANOS[1], capo = P.d === 0, k = clamp(a.u / 107), corte = this.corte; this.corte = false; this.parado += dt; if (this.alvoOlha && this.parado > .6) { this.ty = volta(this.ty); this.ty += (this.alvoOlha - this.ty) * (1 - Math.exp(-1.5 * dt)); this.alvoOlha = Math.min(2.98, this.alvoOlha + .02 * dt); this.te = damp(this.te, .035 - P.e, 1.4, dt); }
    // depois de um tempo sem mexer, e só com o carro andando, a órbita volta para trás do carro
    if (this.voltando || (op.centro < 2 && a.solto && a.u > 8 && this.parado > (op.centro ? 1.8 : .9))) { this.ty = volta(this.ty); this.y = volta(this.y - this.ty) + this.ty; this.ty = damp(this.ty, 0, this.voltando ? 9 : op.centro ? 2.6 : 4.2, dt); if (Math.abs(this.ty) < .002) { this.ty = 0; this.voltando = false; } }
    this.y = damp(this.y, this.ty, 26, dt); this.e = damp(this.e, this.te, 26, dt); this.z = damp(this.z, op.zoom, 9, dt); this.j = clamp(this.j + (this.jt ? dt / .62 : -dt / .55)); const j = this.j * this.j * (3 - 2 * this.j);
    const quer = a.h + a.psi * (capo ? 1 : .42) + a.bend * .5; this.base = corte || Number.isNaN(this.base) ? quer : this.base + volta(quer - this.base) * (1 - Math.exp(-(capo ? 30 : 7.5) * dt)); this.extra = damp(this.extra, k * .9 + (a.boost ? .8 : 0), 4, dt);
    const yaw = this.base + this.y + this.lado * j * PI * .86 + (a.back ? PI : 0), cam = lerp(56, 84, op.campo) + 9 * k + (a.boost ? 7 : 0) + 4 * j - (this.alvoOlha ? (lerp(56, 84, op.campo) + 9 * k - 47) * smooth(.6, 2.2, this.parado) : 0); this.fov = corte ? cam : damp(this.fov, cam, 5, dt);
    if (capo) { const f = V(Math.sin(a.h + a.psi), 0, -Math.cos(a.h + a.psi)), e = clamp(this.e, -.9, .6); this.p.copy(a.root).addScaledVector(f, a.back ? -1.5 : .55).setY(1.32 + a.heave); this.mira(yaw, e); return; }
    const alvo = P.d * this.z + this.extra; this.d = corte ? alvo : damp(this.d, alvo, 8, dt); const e = lerp(clamp(P.e + this.e, -.80, 1.32), .03, j), d = lerp(this.d, 7.4, j), sobe = lerp(.165, .30, j) * smooth(1.35, .7, e);
    this.p.set(a.root.x - Math.sin(yaw) * Math.cos(e) * d, Math.max(.55, 1.1 + a.heave * lerp(.55, .8, j) + Math.sin(e) * d), a.root.z + Math.cos(yaw) * Math.cos(e) * d); this.mira(yaw, e - sobe);
  }
  private mira(yaw: number, e: number) { this.dir.set(Math.sin(yaw) * Math.cos(e), -Math.sin(e), -Math.cos(yaw) * Math.cos(e)); }
}
