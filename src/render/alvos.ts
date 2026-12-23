import * as THREE from 'three';
import { BITE } from '../sim/colosso';
import { clamp } from '../sim/math';
import { ROAD } from '../sim/track';
import type { World } from '../sim/world';
import { BRASA } from './fogo';
import { G, mat } from './shared';

/** Lugar em que algo vai cair. p: 0 acabou de ser marcado, 1 é o impacto. `mira`: o colosso o marca com o laser dos olhos. */
export interface Alvo { s: number; n: number; r: number; p: number; mira?: boolean }
/** Tudo o que está para atingir a pista à frente do carro, do mais perto ao mais longe. */
export function alvos(w: World): Alvo[] {
  const L: Alvo[] = [], add = (s: number, n: number, r: number, p: number, mira = false) => { if (s > w.car.s - 8 && s < w.car.s + 340) L.push({ s, n, r, p: clamp(p), mira }); };
  const A = w.col.act; if (A?.mira) add(A.mira.s, A.mira.n, 3.6, .02 + (A.t - A.pick) / (.6 + A.mira.T), true);
  for (const m of w.col.marks) if (m.t < m.T) add(m.s, m.n, m.soft ? 3.6 : m.r + .3, (m.t + (m.pre ?? 0)) / (m.T + (m.pre ?? 0)), m.soft);
  for (const r of w.rubble) { const t = r.land - w.time; if (r.kind === 'rampa' || !(t > 0) || t > 2.4 || r.held) continue; if (r.from) { if (r.r < 1.75) add(r.s, r.n, r.r + 1, 1 - t / Math.max(.2, r.land - r.from.t)); } else add(r.s, r.n, r.r + 1, 1 - t / 2.4); }
  const c = w.col; if (c.lunge > .2 && c.lunge < BITE.snap) add(w.car.s + 1, c.biteN, 2.9, (c.lunge - .2) / (BITE.snap - .2));
  return L.sort((a, b) => a.s - b.s).slice(0, 10);
}
/** Os dois refletores da beirada de um terraço, virados para quem sobe nele. */
export function refletor(w: World, T: { s: number; side: number; y: number }, i: number) { const f = w.track.world(T.s - 12.8, T.side * (ROAD.walk + (i ? 18.5 : 2.2))); return new THREE.Vector3(f.x, T.y + 1.4, f.z); }

const SOMA = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;
const inst = (g: THREE.BufferGeometry, n: number, m: THREE.Material, ordem: number) => { const M = new THREE.InstancedMesh(g, m, n); M.frustumCulled = false; M.count = 0; M.renderOrder = ordem; M.layers.set(1); return M; };
/** Colunas de luz que sobem dos alvos, o laser que os marca e os refletores dos terraços: dão para ver de longe, com a câmera quase rente ao chão. */
export class Colunas {
  readonly mesh = new THREE.Group(); private col: THREE.InstancedMesh; private laser: THREE.InstancedMesh; private feixe: THREE.InstancedMesh; private a: THREE.InstancedBufferAttribute; private b: THREE.InstancedBufferAttribute; private m = new THREE.Matrix4();
  constructor() {
    const g = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true); g.translate(0, .5, 0); this.a = new THREE.InstancedBufferAttribute(new Float32Array(10), 1); g.setAttribute('iQ', this.a);
    this.col = inst(g, 10, mat({ ...SOMA, vert: /* glsl */ `attribute float iQ; varying vec3 vL,vP; varying float vK; void main(){ vec4 w=instanceMatrix*vec4(position,1.); vP=w.xyz; vL=position; vK=iQ; gl_Position=projectionMatrix*viewMatrix*w; }`,
      frag: /* glsl */ `varying vec3 vL,vP; varying float vK; ${BRASA} void main(){ if(uPass==2) discard; float h=sat(vL.y), a=atan(vL.z,vL.x); float g=tn(vec2(a*7.,vP.y*.9-uT*9.)).r*.55+tn(vec2(a*23.,vP.y*2.2-uT*17.)).g*.45, y=vP.y; float k=(pow(1.-h,2.2)*(.10+2.4*smoothstep(.42,.80,g))+exp(-y*1.9)*(1.2+1.4*g))*smoothstep(0.,.10,vK)*(.72+.28*sin(uT*(9.+20.*vK*vK)))*smoothstep(4.,14.,length(uCam-vP)); float T=k*.30*(1.-.55*h)+(g-.5)*.35-h*.22; gl_FragColor=vec4((brasa(T)*(.55+.7*vK)+vec3(1.,.10,.015)*k*.16)*smoothstep(4.,14.,length(uCam-vP)),0.); }` }), 9);
    const t = new THREE.PlaneGeometry(2, 1); t.translate(0, .5, 0); this.b = new THREE.InstancedBufferAttribute(new Float32Array(4), 1); t.setAttribute('iQ', this.b);
    this.laser = inst(t, 4, mat({ ...SOMA, uniforms: { uOlho: this.olho }, vert: /* glsl */ `attribute float iQ; uniform vec3 uOlho; varying vec2 vL; varying vec3 vP; varying float vK; void main(){ vec3 B=(instanceMatrix*vec4(0.,0.,0.,1.)).xyz, p=mix(uOlho,B,position.y), d=normalize(B-uOlho), v=p-uCam; vec3 x=normalize(cross(d,v)); float W=max(.34,length(v)*.0034); p+=x*position.x*W; vL=position.xy; vP=p; vK=iQ; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      frag: /* glsl */ `varying vec2 vL; varying vec3 vP; varying float vK; void main(){ if(uPass==2) discard; float x=min(abs(vL.x),1.), g=tn(vP.xz*2.+vec2(vP.y*3.,-uT*17.)).r; float k=(1.-smoothstep(0.,.22,x))*2.6+pow(1.-x,3.)*(.30+.7*g); k*=smoothstep(0.,.06,vK)*(1.-smoothstep(.86,1.,vK))*(.75+.25*sin(uT*61.))*smoothstep(3.,12.,length(uCam-vP)); gl_FragColor=vec4(vec3(1.,.09,.03)*k*1.5+vec3(1.,.6,.4)*(1.-smoothstep(0.,.10,x))*k*.5,0.); }` }), 10);
    const f = new THREE.CylinderGeometry(1, .10, 1, 28, 1, true); f.translate(0, .5, 0);
    this.feixe = inst(f, 4, mat({ ...SOMA, vert: /* glsl */ `varying vec3 vL,vP,vN; void main(){ vec4 w=instanceMatrix*vec4(position,1.); vP=w.xyz; vL=position; vN=normalize(mat3(instanceMatrix)*vec3(position.x,0.,position.z)); gl_Position=projectionMatrix*viewMatrix*w; }`,
      frag: /* glsl */ `varying vec3 vL,vP,vN; void main(){ if(uPass==2) discard; float h=sat(vL.y), f=pow(abs(dot(normalize(vN),normalize(uCam-vP))),1.6), g=tn(vP.xy*1.7+vec2(0.,uT*6.)).r; float k=f*pow(1.-h,1.5)*(.42+.26*g)+(1.-smoothstep(0.,.035,h))*5.; gl_FragColor=vec4(vec3(1.,.84,.62)*k*exp(-length(uCam-vP)*.0016)*smoothstep(12.,110.,length(uCam-vP)),0.); }` }), 8);
    this.mesh.add(this.col, this.laser, this.feixe); this.mesh.traverse(o => o.layers.set(1));
  }
  private olho = { value: new THREE.Vector3() };
  update(w: World, corta = 0) {
    this.olho.value.copy(G.uEyeP.value); const L = alvos(w); let k = 0;
    L.forEach((q, i) => { const f = w.track.world(q.s, q.n), R = q.r; this.col.setMatrixAt(i, this.m.makeScale(R, 6 + 9 * q.p, R).setPosition(f.x, .02, f.z)); this.a.setX(i, q.p); if (q.mira && k < 4) { this.laser.setMatrixAt(k, this.m.makeTranslation(f.x, .1, f.z)); this.b.setX(k++, q.p); } });
    this.col.count = L.length; this.laser.count = k; this.a.needsUpdate = this.b.needsUpdate = true; let j = 0; const y = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), e = new THREE.Vector3();
    for (let s = w.car.s - 40; j < 4;) { const T = w.terrace(s, w.car.s + 900); if (!T || T.s > w.meta - 60) break; const h = w.track.heading(T.s); if (T.side !== corta) for (const i of [0, 1]) { const p = refletor(w, T, i), d = e.set(Math.sin(h) * .42, 1, -Math.cos(h) * .42).addScaledVector(new THREE.Vector3(Math.cos(h), 0, Math.sin(h)), T.side * (i ? -.34 : .34)).normalize(); this.feixe.setMatrixAt(j++, this.m.compose(p, q.setFromUnitVectors(y, d), new THREE.Vector3(7.5, 62, 7.5))); } s = T.s + 1; }
    this.feixe.count = j; for (const M of [this.col, this.laser, this.feixe]) M.instanceMatrix.needsUpdate = true;
  }
}
