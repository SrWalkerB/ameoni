import * as THREE from 'three';
import type { Car } from '../sim/car';
import { clamp } from '../sim/math';
import { mat } from './shared';

const ADD = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;

/** Chama da turbina, com os losangos de choque do pós-combustor. */
export class Jets {
  readonly mesh: THREE.Mesh;
  constructor(jet: { value: number }) {
    const g = new THREE.CylinderGeometry(1, 1, 1, 28, 24, true); g.rotateX(Math.PI / 2); g.translate(0, 0, .5);
    this.mesh = new THREE.Mesh(g, mat({ ...ADD, uniforms: { uJet: jet },
      vert: /* glsl */ `uniform float uJet; varying vec3 vP,vN; varying float vZ;
        void main(){ float z=position.z; vZ=z; float r=(.150+.010*cos(z*38.))*pow(1.-z,.70)*(.7+.3*uJet); r*=1.+.10*tn(vec2(z*30.-uT*90.,3.)).r; vec3 p=vec3(position.xy*r,z*(.15+1.75*uJet)); vec4 w=modelMatrix*vec4(p,1.); vP=w.xyz; vN=mat3(modelMatrix)*vec3(position.xy,.12); gl_Position=projectionMatrix*viewMatrix*w; }`,
      frag: /* glsl */ `uniform float uJet; varying vec3 vP,vN; varying float vZ; void main(){ if(uJet<.02) discard; float f=pow(abs(dot(normalize(vN),normalize(uCam-vP))),1.6); float d=pow(.5+.5*cos(vZ*38.),5.)*exp(-vZ*2.4); float n=tn(vec2(vZ*40.-uT*160.,uT*20.)).r; vec3 c=mix(vec3(.07,.28,1.),vec3(.22,.12,.9),vZ)*(1.-vZ)*(1.-vZ)*2.6+vec3(.75,.95,1.6)*d*1.5; gl_FragColor=vec4(c*f*uJet*(.65+.7*n)*2.4,1.); }` }));
    this.mesh.position.set(0, .5, 2.12); this.mesh.frustumCulled = false; this.mesh.renderOrder = 12; this.mesh.layers.set(1);
  }
  update(_t: number) {}
}

/** Rastro das lanternas: fitas de luz que ficam para trás em alta velocidade. */
export class Trails {
  readonly mesh: THREE.Mesh; private N = 46; private pos: Float32Array; private k: Float32Array; private hist: { a: THREE.Vector3; b: THREE.Vector3; w: number }[] = []; private g = new THREE.BufferGeometry(); private acc = 0;
  constructor() {
    const n = this.N; this.pos = new Float32Array(n * 4 * 3); this.k = new Float32Array(n * 4 * 2); const idx: number[] = []; for (let r = 0; r < 2; r++) for (let i = 0; i < n - 1; i++) { const a = (r * n + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    this.g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); this.g.setAttribute('aK', new THREE.BufferAttribute(this.k, 2)); this.g.setIndex(idx);
    this.mesh = new THREE.Mesh(this.g, mat({ ...ADD, vert: `attribute vec2 aK; centroid varying vec2 vK; varying vec3 vP; void main(){ vK=aK; vP=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
      frag: `centroid varying vec2 vK; varying vec3 vP; void main(){ float e=max(1.-abs(vK.y),0.); gl_FragColor=vec4(vec3(1.,.05,.03)*vK.x*vK.x*e*e*2.6*smoothstep(.8,2.5,length(vP-uCam)),1.); }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 11;
  }
  update(body: THREE.Object3D, c: Car, dt: number) {
    const P = (x: number) => new THREE.Vector3(x, .74, 2.02).applyMatrix4(body.matrixWorld), w = clamp((c.u - 45) / 55) * (.22 + .78 * Math.max(c.boosting ? 1 : 0, c.drift, c.brake)); const h = { a: P(-.62), b: P(.62), w }, H = this.hist, N = this.N;
    if (H.length && H[0].a.distanceTo(h.a) > 60) H.length = 0; this.acc += dt; if (this.acc > 1 / 90 || !H.length) { this.acc = 0; H.unshift(h); if (H.length > N) H.length = N; } else H[0] = h;
    for (let r = 0; r < 2; r++) for (let i = 0; i < N; i++) { const q = H[Math.min(i, H.length - 1)], p = r ? q.b : q.a, o = (r * N + i) * 2, f = i < H.length ? (1 - i / N) * q.w : 0; for (const s of [0, 1]) { this.pos.set([p.x, p.y + (s ? .055 : -.055), p.z], (o + s) * 3); this.k.set([f, s ? 1 : -1], (o + s) * 2); } }
    this.g.attributes.position.needsUpdate = true; this.g.attributes.aK.needsUpdate = true;
  }
}
