import * as THREE from 'three';
import { mat } from './shared';

/** Cor do fogo pela temperatura: 0 apagado, 1 branco. Serve às labaredas e às explosões. */
export const BRASA = /* glsl */ `vec3 brasa(float t){ t=max(t,0.); return vec3(.75,.035,.0)*smoothstep(.02,.30,t)+vec3(2.5,.46,.025)*smoothstep(.18,.55,t)+vec3(4.2,1.75,.16)*smoothstep(.48,.88,t)+vec3(4.,3.1,1.1)*smoothstep(.86,1.25,t); }`;
const N = 280;

/** Labaredas presas ao chão, a destroços e a prédios. Cada foco é uma chama que sempre olha para a câmera; os focos grandes são vários juntos. */
export class Fogos {
  readonly mesh: THREE.Mesh; private p: THREE.InstancedBufferAttribute; private t: THREE.InstancedBufferAttribute; private g = new THREE.InstancedBufferGeometry(); private vivos: { x: number; y: number; z: number; w: number; h: number; t0: number; vida: number; sd: number }[] = [];
  /** Focos mais perto da câmera, para soltar fumaça e fagulhas. */ readonly perto: { x: number; y: number; z: number; w: number; h: number }[] = [];
  constructor() {
    const g = this.g; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.p = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); this.t = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); for (const [n, b] of [['iP', this.p], ['iT', this.t]] as const) { b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, b); } g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, mat({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      // iP: base e semente. iT: largura, altura, força e idade
      vert: /* glsl */ `attribute vec4 iP,iT; varying vec2 vU,vM; varying vec4 vI; varying vec3 vP;
        void main(){ vec3 d=iP.xyz-uCam; vec3 R=normalize(vec3(-d.z,0.,d.x)); vec3 w=iP.xyz+R*position.x*iT.x*1.25+vec3(0.,position.y*iT.y*1.15-iT.y*.04,0.); w-=normalize(vec3(d.x,0.,d.z))*min(iT.x*.4,1.5); vU=position.xy; vM=vec2(position.x*iT.x,position.y*iT.y); vI=vec4(iP.w,iT.zw,length(d)); vP=w; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
      frag: /* glsl */ `varying vec2 vU,vM; varying vec4 vI; varying vec3 vP; ${BRASA}
        void main(){ if(uPass==2) discard; float s=vI.x*200., y=vU.y, k=vI.y; vec2 m=vM/max(1.,sqrt(length(fwidth(vM))*6.)); float t=uT*(1.+.3*fract(s));
          // a coluna de ar serpenteia; o que está mais alto se solta em línguas
          float a=tn(vec2(m.x*1.3+s,m.y*1.1-t*4.6)).r, b=tn(vec2(m.x*3.4-s,m.y*2.3-t*9.)).g, c=tn(vec2(m.x*8.+s*3.,m.y*5.-t*17.)).b, z=tn(vec2(s*7.,m.y*.7-t*2.6)).a;
          float x=vU.x+(z-.5)*1.1*y+(a-.5)*.9*y+(b-.5)*.35*sqrt(y); float larg=mix(.62,.10,pow(y,.75))*(.75+.5*a); float corpo=1.-abs(x)/larg;
          float n=a*.45+b*.35+c*.20; float d=corpo*.95+(n-.5)*1.9-y*(.75+.5*z)+.16; d*=smoothstep(0.,.05,y+.02)*smoothstep(1.,.80,y); float T=d*(1.05-.45*y)*mix(.75,1.1,k);
          float f=smoothstep(.02,.22,d); vec3 q=brasa(T)*(.55+.75*c)*k; float fu=smoothstep(.0,.5,corpo+.3*(n-.5))*smoothstep(.35,.9,y)*(1.-y)*.5*k; float cam=smoothstep(1.,5.,vI.w);
          vec3 o=q*f*1.35; float al=(f*.55*smoothstep(1.2,.2,T)+fu)*cam; float nev=fogT(vP); gl_FragColor=vec4(o*cam*mix(.35,1.,nev),al*nev); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 9;
  }
  reset() { this.vivos = []; }
  /** Acende um foco de `w` por `h` metros que dura `vida` segundos. */
  acende(x: number, y: number, z: number, w: number, h: number, vida: number, now: number) { this.vivos.push({ x, y, z, w, h, t0: now, vida, sd: Math.random() }); if (this.vivos.length > 170) this.vivos.shift(); }
  update(now: number, fixos: number[][], cam: THREE.Vector3, dir: THREE.Vector3) {
    this.vivos = this.vivos.filter(f => now - f.t0 < f.vida); const L: [number, number, number, number, number, number, number, number, number][] = [];
    const poe = (x: number, y: number, z: number, w: number, h: number, sd: number, k: number) => { const dx = x - cam.x, dz = z - cam.z, d = Math.hypot(dx, dz), f = dx * dir.x + dz * dir.z; if (d > 520 || (f < -30 && d > 60)) return; L.push([d, x, y, z, sd, w, h, k, f]); };
    for (const f of this.vivos) { const t = now - f.t0, k = Math.min(1, t * 5) * Math.min(1, (f.vida - t) / Math.max(1, f.vida * .4)); poe(f.x, f.y, f.z, f.w * (.6 + .4 * k), f.h * (.25 + .75 * k), f.sd, k); }
    for (const f of fixos) poe(f[0], f[1], f[2], f[3], f[4], Math.abs(f[0] * .37 + f[2] * .11) % 1, 1);
    L.sort((a, b) => b[0] - a[0]); const P = this.p, T = this.t, M = L.slice(-N); M.forEach((q, i) => { P.setXYZW(i, q[1], q[2], q[3], q[4]); T.setXYZW(i, q[5], q[6], q[7], 0); }); this.g.instanceCount = M.length; this.mesh.visible = M.length > 0;
    for (const b of [P, T]) { b.clearUpdateRanges(); b.addUpdateRange(0, M.length * 4); b.needsUpdate = true; }
    this.perto.length = 0; for (let i = M.length - 1; i >= 0 && this.perto.length < 9; i--) { const q = M[i]; if (q[8] > 4 && q[6] > 2.5 && q[7] > .3) this.perto.push({ x: q[1], y: q[2], z: q[3], w: q[5], h: q[6] }); }
  }
}
