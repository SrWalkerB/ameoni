import * as THREE from 'three';
import { hash } from '../sim/math';
import type { Scar, World } from '../sim/world';
import { RubbleBatch, entulhoMaterial } from './entulho';
import { CAMADA } from './shared';

const NS = 1024, NN = 88, CS = .5, CN = .5, N0 = -22;             // campo de deformação: 512 m x 44 m, 50 cm por célula

/** GLSL: altura e grau de quebra do asfalto em (s, n), com interpolação feita à mão. */
export const GROUND = /* glsl */ `uniform sampler2D uGround;
vec2 gAt(ivec2 c){ if(c.y<0||c.y>=${NN}) return vec2(0.); return texelFetch(uGround,ivec2(c.x&${NS - 1},c.y),0).rg; }
vec2 ground(vec2 r){ vec2 g=vec2(r.x/${CS.toFixed(2)},(r.y-(${N0.toFixed(1)}))/${CN.toFixed(2)})-.5; ivec2 i=ivec2(floor(g)); vec2 f=fract(g); return mix(mix(gAt(i),gAt(i+ivec2(1,0)),f.x),mix(gAt(i+ivec2(0,1)),gAt(i+ivec2(1,1)),f.x),f.y); }
`;

interface Slab { s: number; n: number; y: number; k: number; yaw: number; tilt: number; dir: number; t: number; seed: number; part: number }

/** Chão que quebra: crateras e sulcos deformam a malha da pista, e lajes de asfalto saltam em volta. */
export class Ground {
  readonly group = new THREE.Group(); readonly tex: THREE.DataTexture; private d = new Float32Array(NS * NN * 2); private lead = NaN; private done = 0; private late: Scar[] = [];
  slabs: Slab[] = []; private b: RubbleBatch[]; onKick?: (s: Slab) => void; private m = new THREE.Matrix4(); private r = new THREE.Matrix4();
  constructor(parts: Record<string, THREE.BufferGeometry>) {
    this.tex = new THREE.DataTexture(this.d, NS, NN, THREE.RGFormat, THREE.FloatType); this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; const m = entulhoMaterial();
    this.b = ['laje0', 'laje1', 'laje2', 'det4_0', 'det4_1', 'det0_0'].map((n, i) => { const b = new RubbleBatch(parts[n], m, i < 3 ? 34 : 150); b.mesh.layers.set(CAMADA.perto); this.group.add(b.mesh); return b; });
  }
  reset() { this.d.fill(0); this.tex.needsUpdate = true; this.slabs = []; this.late = []; this.lead = NaN; this.done = 0; }

  private stamp(c: Scar) {
    const R = c.r * 1.7, i0 = Math.floor((c.s - R) / CS), i1 = Math.ceil((c.s + R) / CS), j0 = Math.max(0, Math.floor((c.n - R - N0) / CN)), j1 = Math.min(NN - 1, Math.ceil((c.n + R - N0) / CN));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const ds = (i + .5) * CS - c.s, dn = (j + .5) * CN + N0 - c.n, a = Math.atan2(dn, ds), jag = 1 + .16 * Math.sin(a * 5 + c.id) + .10 * Math.sin(a * 11 + c.id * 3) + .16 * (hash(i, j + 900) - .5), d = Math.hypot(ds, dn) / (c.r * jag); if (d > 1.7) continue;
      const o = (j * NS + (((i % NS) + NS) % NS)) * 2, h = d < .8 ? -c.h * .62 * (1 - (d / .8) ** 2) : c.h * .55 * Math.exp(-(((d - 1.02) / .22) ** 2)) * (.45 + hash(i * 3, j)), b = Math.min(1, Math.max(0, (1.55 - d) / .75));
      this.d[o] = h < 0 ? Math.min(this.d[o], h) : Math.max(this.d[o] < -.05 ? this.d[o] : 0, h, this.d[o]); this.d[o + 1] = Math.max(this.d[o + 1], b);
    }
    this.tex.needsUpdate = true;
  }
  private pop(c: Scar) {
    const n = c.h >= .7 ? 13 : c.h >= .5 ? 6 : 3; for (let i = 0; i < n; i++) {
      const R = (k: number) => hash(c.id * 7 + i, k), a = (i + R(1) * .8) / n * 6.283, big = R(2) < (c.h >= .7 ? .42 : .22), d = c.r * (.72 + R(3) * .55), k = big ? .34 + R(4) * .42 * Math.min(1, c.h + .3) : .16 + R(4) * .34;
      this.slabs.push({ s: c.s + Math.cos(a) * d, n: c.n + Math.sin(a) * d, y: k * (big ? .20 : .25), k, yaw: R(5) * 6.28, tilt: big ? .25 + R(6) * .75 : R(6) * 3, dir: a, t: c.t + R(7) * .05, seed: R(8), part: big ? Math.floor(R(9) * 3) : 3 + Math.floor(R(9) * 3) });
    }
    if (this.slabs.length > 420) this.slabs.splice(0, this.slabs.length - 420);
  }
  update(w: World) {
    const lead = Math.floor((w.car.s + 440) / CS); if (Number.isNaN(this.lead)) this.lead = lead;
    if (lead > this.lead) { for (let q = Math.max(this.lead, lead - NS); q < lead; q++) { const c = ((q % NS) + NS) % NS; for (let j = 0; j < NN; j++) { const o = (j * NS + c) * 2; this.d[o] = this.d[o + 1] = 0; } } this.lead = lead; this.tex.needsUpdate = true; }
    const fits = (c: Scar) => (c.s + c.r * 2) / CS < lead - 2; this.late = this.late.filter(c => { if (!fits(c)) return true; this.stamp(c); return false; });
    for (const c of w.scars) if (c.id > this.done) { if (fits(c)) this.stamp(c); else this.late.push(c); this.pop(c); } if (w.scars.length) this.done = Math.max(this.done, w.scars[w.scars.length - 1].id);
    // o carro atropela as lajes soltas no caminho
    const car = w.car; this.slabs = this.slabs.filter(q => { if (q.s < car.s - 70) return false; if (Math.abs(q.s - car.s) < 2.4 && Math.abs(q.n - car.n) < 1.2 + q.k * .5) { this.onKick?.(q); return false; } return true; });
    for (const b of this.b) b.begin(); const { m, r } = this;
    for (const q of this.slabs) {
      const u = w.time - q.t; if (u < 0 || q.s > car.s + (q.part < 3 ? 260 : 170)) continue; const p = Math.min(1, u / .16), up = p < 1 ? p * p * (3 - 2 * p) : 1, hop = u < .55 ? Math.max(0, 5.2 * u - 9.6 * u * u) * (.4 + q.seed) : 0, f = w.track.world(q.s, q.n);
      m.makeTranslation(f.x, q.y - (1 - up) * 1.2 * q.k + hop, f.z).multiply(r.makeRotationY(-f.h - q.dir + (hop * .3))).multiply(r.makeRotationZ(q.tilt * up + hop * .5)).multiply(r.makeRotationY(q.yaw)).scale(new THREE.Vector3(q.k, q.k, q.k)); this.b[q.part].add(m, q.seed, Math.exp(-u / 5) * .8);
    }
    for (const b of this.b) b.end();
  }
}
