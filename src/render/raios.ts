import * as THREE from 'three';
import { G, mat } from './shared';

const PT = 900, R = (a: number, b: number) => a + (b - a) * Math.random();
interface Raio { m: THREE.Mesh; g: THREE.BufferGeometry; pos: Float32Array; dir: Float32Array; k: Float32Array; u: { value: THREE.Vector4 }; t: number; p: THREE.Vector3; forca: number; pulsos: number[] }

/** Raios de verdade: um tronco quebrado com galhos, que desce em degraus, estoura no contato e pisca duas ou três vezes. */
export class Raios {
  readonly group = new THREE.Group(); private L: Raio[] = []; private i = 0;
  /** Clarão somado de todos os raios, de 0 a cerca de 2. */ clarao = 0;
  constructor() {
    for (let i = 0; i < 6; i++) {
      const g = new THREE.BufferGeometry(), pos = new Float32Array(PT * 6), dir = new Float32Array(PT * 6), k = new Float32Array(PT * 8), idx: number[] = []; for (let q = 0; q < PT - 1; q++) idx.push(q * 2, q * 2 + 1, q * 2 + 2, q * 2 + 1, q * 2 + 3, q * 2 + 2);
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aD', new THREE.BufferAttribute(dir, 3)); g.setAttribute('aK', new THREE.BufferAttribute(k, 4)); g.setIndex(idx); const u = { value: new THREE.Vector4() };
      // aK: lado, ordem de chegada (0 no céu, 1 no chão), espessura em metros e 0 onde a fita se interrompe
      const m = new THREE.Mesh(g, mat({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, uniforms: { uR: u },
        vert: /* glsl */ `attribute vec3 aD; attribute vec4 aK; varying vec3 vK; varying float vL; void main(){ vec3 v=position-uCam; float D=length(v); vec3 x=normalize(cross(aD,v)+1e-5); float w=max(aK.z*7.,D*.0062*(.35+aK.z)); vK=vec3(aK.x,aK.y,aK.z); vL=aK.w; gl_Position=projectionMatrix*viewMatrix*vec4(position+x*aK.x*w,1.); }`,
        frag: /* glsl */ `uniform vec4 uR; varying vec3 vK; varying float vL; void main(){ if(uPass==2||vL<.99) discard; float x=abs(vK.x), g=smoothstep(uR.x+.02,uR.x-.02,vK.y); if(g<=0.) discard; float nu=smoothstep(.16,.03,x), ha=pow(max(1.-x,0.),3.2); vec3 c=vec3(1.,.97,1.)*nu*26.+vec3(.42,.52,1.25)*ha*2.6; float ponta=smoothstep(uR.x-.10,uR.x,vK.y)*step(uR.x,.999); gl_FragColor=vec4(c*(uR.y+ponta*.5)*(.30+.70*vK.z),0.); }` }));
      m.frustumCulled = false; m.visible = false; m.renderOrder = 8; this.group.add(m); this.L.push({ m, g, pos, dir, k, u, t: 9, p: new THREE.Vector3(), forca: 0, pulsos: [] });
    }
  }
  reset() { for (const r of this.L) { r.t = 9; r.m.visible = false; } this.clarao = 0; }

  /** Quebra o segmento em pontos cada vez mais finos. */
  private quebra(a: THREE.Vector3, b: THREE.Vector3, niveis: number, desvio: number) {
    let P = [a.clone(), b.clone()]; for (let n = 0; n < niveis; n++) { const Q = [P[0]]; for (let i = 0; i < P.length - 1; i++) { const l = P[i].distanceTo(P[i + 1]) * desvio, m = P[i].clone().lerp(P[i + 1], R(.38, .62)); m.x += R(-l, l); m.y += R(-l, l) * .45; m.z += R(-l, l); Q.push(m, P[i + 1]); } P = Q; } return P;
  }
  /** Cai em (x, y, z). `forca` 1 é um raio próximo; menos que isso, um relâmpago distante. */
  cai(x: number, y: number, z: number, forca = 1, topo = 330) {
    const r = this.L[this.i++ % this.L.length], alvo = new THREE.Vector3(x, y, z), ceu = new THREE.Vector3(x + R(-90, 90), y + topo, z + R(-90, 90)), tr = this.quebra(ceu, alvo, 7, .21); let n = 0;
    const fita = (P: THREE.Vector3[], k0: number, k1: number, e0: number, e1: number) => { for (let i = 0; i < P.length && n < PT; i++, n++) { const d = P[Math.min(P.length - 1, i + 1)].clone().sub(P[Math.max(0, i - 1)]).normalize(), q = i / (P.length - 1), o = n * 6, viva = i === P.length - 1 ? 0 : 1; for (let s = 0; s < 2; s++) { r.pos.set([P[i].x, P[i].y, P[i].z], o + s * 3); r.dir.set([d.x, d.y, d.z], o + s * 3); r.k.set([s ? 1 : -1, k0 + (k1 - k0) * q, e0 + (e1 - e0) * q, viva], (n * 2 + s) * 4); } } };
    fita(tr, 0, 1, .95, 1); const galho = (P: THREE.Vector3[], nivel: number, k0: number, k1: number) => { const N = nivel ? 2 : 9; for (let g = 0; g < N; g++) { const i = Math.floor(R(.08, .80) * P.length), a = P[i], c = P[Math.min(P.length - 1, i + 8)].clone().sub(a).normalize(), L = R(.10, .30) * topo * (nivel ? .4 : 1), d = c.add(new THREE.Vector3(R(-1, 1), R(-.25, .15), R(-1, 1)).multiplyScalar(1.1)).normalize(), k = k0 + (k1 - k0) * i / P.length, Q = this.quebra(a, a.clone().addScaledVector(d, L), nivel ? 4 : 5, .24); fita(Q, k, Math.min(.999, k + .22), nivel ? .22 : .42, .04); if (!nivel) galho(Q, 1, k, k + .22); } }; galho(tr, 0, 0, 1);
    r.g.setDrawRange(0, Math.max(0, n - 1) * 6); for (const a of ['position', 'aD', 'aK']) r.g.attributes[a].needsUpdate = true; r.t = 0; r.p.copy(alvo).setY(y + topo * .3); r.forca = forca; r.pulsos = [.075, .075 + R(.07, .12), .20 + R(.05, .13)]; if (Math.random() < .5) r.pulsos.push(.38 + R(0, .12)); r.m.visible = true;
  }
  update(dt: number, cam: THREE.Vector3) {
    let f = 0, dono: Raio | null = null, mx = 0; for (const r of this.L) { if (!r.m.visible) continue; r.t += dt; const t = r.t; let b = 0; r.pulsos.forEach((p, i) => { if (t >= p) b += (i ? .75 : 1.15) * Math.exp(-(t - p) * (i ? 17 : 12)); }); r.u.value.set(Math.min(1.05, t / .075 * 1.02), t < .075 ? .10 : b, 0, 0); if (t > .95) r.m.visible = false; const k = (t < .075 ? .06 : b) * r.forca; f += k; if (k > mx) { mx = k; dono = r; } }
    this.clarao = Math.min(2, f); if (dono) G.uRaio.value.copy(dono.p).sub(cam).normalize();
  }
}
