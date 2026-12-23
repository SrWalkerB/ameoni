import * as THREE from 'three';
import { BRASA } from './fogo';
import { mat } from './shared';

export const FX = { spray: 0, spark: 1, smoke: 2, flame: 3, drop: 4, dirt: 5 };

/** Partículas sem estado: a CPU só grava o nascimento e a GPU calcula a trajetória. */
export class Particles {
  readonly mesh: THREE.Mesh; private a: THREE.InstancedBufferAttribute[]; private i = 0; private dirty = false; private lo = 1e9; private hi = 0;
  constructor(readonly cap = 18000) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = ['iP', 'iV', 'iS', 'iC'].map(n => { const b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, b); return b; });
    for (let k = 0; k < cap; k++) this.a[0].array[k * 4 + 3] = -999; g.instanceCount = cap;
    this.mesh = new THREE.Mesh(g, mat({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.DstAlphaFactor, blendDstAlpha: THREE.OneFactor, // alfa acima de 1 marca fumaça na frente: a oclusão some ali; o carro continua em 0
      vert: /* glsl */ `attribute vec4 iP,iV,iS,iC; centroid varying vec2 vQ; varying vec4 vC; varying vec3 vK; varying vec2 vW;
        void main(){ float t=uT-iP.w, life=iV.w, q=t/life; if(q<0.||q>=1.){ gl_Position=vec4(2.,2.,2.,0.); return; }
          int ty=int(iS.z+.5); float drag=ty==0?2.6:ty==1?.7:ty==2?1.5:ty==3?3.2:ty==5?.55:.4, gr=ty==0?-1.6:ty==1?-13.:ty==2?.5:ty==3?5.:ty==5?-19.:-11.; float e=(1.-exp(-drag*t))/drag; vec3 p=iP.xyz+iV.xyz*e; p.y+=gr*t*t*.5; vec3 vel=iV.xyz*exp(-drag*t)+vec3(0.,gr*t,0.);
          if((ty==1||ty==4)&&p.y<.02){ p.y=.02+abs(sin(t*21.+iS.w*9.))*.12*(1.-q); } float sz=mix(iS.x,iS.y,1.-exp(-q*3.)); vec3 v=p-uCam; float D=length(v); vec3 F=v/D, R,U;
          if(ty==5){ vec3 ax=normalize(vel+vec3(0.,1.5,0.)); R=normalize(cross(ax,F))*sz; U=ax*(sz*1.15+length(vel)*.045); } else if(ty==1||ty==4){ vec3 ax=normalize(vel+1e-3); R=normalize(cross(ax,F))*max(sz,D*.0009); U=ax*(sz+length(vel)*(ty==1?.022:.010)); } else { R=normalize(cross(F,vec3(0.,1.,0.))); U=cross(R,F); float a=iS.w*6.28+t*(iS.w-.5)*1.4; vec3 r2=R*cos(a)+U*sin(a); U=(-R*sin(a)+U*cos(a))*sz; R=r2*sz; }
          vec3 w=p+R*position.x+U*position.y; vQ=position.xy; vW=vec2(w.y,iS.w); vK=vec3(iS.z,q,ty==5?smoothstep(1.5,7.,D):ty==2&&sz>3.?smoothstep(3.,26.,D):smoothstep(.6,2.6,D));
          vec3 col=iC.rgb; if(ty==0||ty==2||ty>=4){ Srf s; s.p=p; s.v=-F; s.n=normalize(-F+vec3(0.,.7,0.)); s.alb=vec3(1.); s.f0=vec3(0.); s.rough=1.; vec3 L=skyAmb(vec3(0.,1.,0.))*2.6+dynLights(s)*1.2+uHeadC*headMask(p)*.35+uEyeC*eyeMask(p,false)*.35; int c=int(floor(trackS(p)/16.)); for(int k=-1;k<=1;k++) for(int i=0;i<6;i++){ vec4 a=texelFetch(uLC,ivec2(i*2,(c+k)&127),0); if(a.w<=0.) break; vec3 z=a.xyz-p; float d2=dot(z,z), f=max(1.-d2/(a.w*a.w),0.); L+=texelFetch(uLC,ivec2(i*2+1,(c+k)&127),0).rgb*f*f/(1.+d2*.035)*.75; } L=mix(vec3(dot(L,vec3(.3,.5,.2))),L,ty==2?.42:.7)*(ty==2?.8:1.); col*=L; }
          vC=vec4(col,iC.a); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
      frag: /* glsl */ `${BRASA} centroid varying vec2 vQ; varying vec4 vC; varying vec3 vK; varying vec2 vW;
        void main(){ int ty=int(vK.x+.5); float r=length(vQ), q=vK.y; float a;
          if(ty==1||ty==4){ a=max(1.-vQ.x*vQ.x,0.)*smoothstep(1.,.2,abs(vQ.y)); float k=ty==1?(1.-q*q):.5*(1.-q); gl_FragColor=vec4(vC.rgb*a*k,ty==1?0.:a*.12*vC.a); return; }
          if(ty==5){ // terra: miolo de pó e milhares de grãos e torrões em volta
            if(r>1.) discard; vec2 u=vQ*vec2(1.,.75)+vW.y*37.; float k=1.-r*r, lo=tn(u*13.).r, g=tn(u*31.).g*.34+tn(u*67.).b*.36+tn(u*139.).a*.30; float gr=smoothstep(.60,.66,g+.20*k+.16*(lo-.5)-.10*q), core=k*k*(.35+.9*lo)*.62*(1.-q)*(1.-q); a=max(gr*.95*smoothstep(0.,.25,k),core)*smoothstep(0.,.03,q)*smoothstep(-.05,.25,vW.x)*vK.z*(1.-smoothstep(.7,1.,q)); gl_FragColor=vec4(vC.rgb*a*mix(.75+.5*lo,.35+1.5*tn(u*90.).r,gr),a*vC.a); return; }
          if(ty==3){ // bola de fogo: ferve por dentro, esfria de fora para dentro e vira fuligem
            if(r>1.) discard; float s=vW.y*310., z=sqrt(max(1.-r*r,0.)); vec2 p=vQ*(1.-.25*z); float a1=tn(p*5.+s-q*3.).r, b1=tn(p*12.-s*.7+vec2(0.,-q*9.)).g, c1=tn(p*29.+s*1.9-q*15.).b, n=a1*.5+b1*.32+c1*.18; float de=smoothstep(.10,.55,z+(n-.55)*1.25-.12*q)*vK.z; if(de<=0.) discard;
            float T=1.10-q*1.75+(n-.5)*2.1+(z-.6)*.35; vec3 fo=brasa(T)*(vC.r/9.)*1.15; float so=smoothstep(.55,-.05,T)*(1.-smoothstep(.55,1.,q)); vec3 fu=vec3(.030,.026,.024)*(.5+1.1*n)+brasa(T+.25)*.05; float al=de*(1.-smoothstep(.6,1.,q)); gl_FragColor=vec4((fo+fu*so)*al,al*mix(.45,.92,so)*smoothstep(0.,.35,vW.x+.12)); return; }
          if(r>1.) discard; float n=tn(vQ*24.+vW.y*400.+q*7.).r*.55+tn(vQ*57.+vW.y*900.-q*9.).g*.45; a=smoothstep(1.,.15,r+(n-.5)*.9)*smoothstep(0.,.35,vW.x+.12);
          a*=vC.a*(1.-q)*smoothstep(0.,ty==0?.05:.12,q)*vK.z; gl_FragColor=vec4(vC.rgb*a*(.65+.6*n),a); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.layers.set(1); this.mesh.renderOrder = 10;
  }
  emit(type: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, r: number, g: number, b: number, a: number, now: number) {
    const i = this.i; this.i = (i + 1) % this.cap; const [P, V, S, C] = this.a;
    P.setXYZW(i, x, y, z, now); V.setXYZW(i, vx, vy, vz, life); S.setXYZW(i, s0, s1, type, Math.random()); C.setXYZW(i, r, g, b, a);
    this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i); this.dirty = true;
  }
  flush() { if (!this.dirty) return; for (const b of this.a) { b.clearUpdateRanges(); b.addUpdateRange(this.lo * 4, (this.hi - this.lo + 1) * 4); b.needsUpdate = true; } this.dirty = false; this.lo = 1e9; this.hi = 0; }
}
