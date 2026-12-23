import * as THREE from 'three';
import { mat } from './shared';

/** Céu, nuvens iluminadas por baixo, relâmpagos e a linha de megaestruturas no horizonte. */
export function makeSky() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    vert: /* glsl */ `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p; }`,
    frag: /* glsl */ `varying vec3 vD;
      void main(){
        vec3 d=normalize(vD); if(uPass==2){ gl_FragColor=vec4(1.); return; } vec3 c=hazeCol(d); float az=atan(d.x,-d.z);
        if(d.y>.0){
          vec2 q=d.xz/(d.y+.10); float n=fbm(q*7.+uT*.35)*.62+fbm(q*19.-uT*.5)*.38; float cl=smoothstep(.38,.74,n); float low=exp(-d.y*3.2);
          vec3 under=mix(vec3(.10,.045,.12),uTone*.20,.55)*(.25+low*1.1); c=mix(c,c*.35+under*cl,.8*smoothstep(.02,.22,d.y));
          vec3 rd=normalize(vec3(uRaio.x,max(uRaio.y,.12)+.25,uRaio.z)); float fd=length(d-rd), fl=uFlash.w*(exp(-fd*fd*3.2)+.22*exp(-fd*fd*.7)); float dentro=smoothstep(.30,.72,n)*(1.-.55*smoothstep(.62,.80,fbm(q*11.-uT*.4))); c+=vec3(.62,.74,1.2)*fl*(.10+1.9*dentro);
        }
        // três camadas de silhuetas, a mais distante mais clara por causa da névoa
        for(int k=0;k<3;k++){ float K=float(k), F=26.+22.*K; float a=az*F+K*3.7, id=floor(a), f=fract(a); float h=hs(vec3(id,K,11.)); float top=(.045+.15*h*h+.05*hs(vec3(floor(a*.33),K,5.)))*(1.25-.32*K); float in_=step(.06,f)*step(f,.94);
          if(h>.86) top*=1.+.8*smoothstep(.5,.0,abs(f-.5)); if(d.y<top&&in_>.5&&d.y>-.05){ vec3 b=mix(hazeCol(vec3(d.x,.03,d.z))*(.92-.10*K),vec3(.008,.010,.02),.30+.10*K); vec2 g=vec2(f*9.,d.y*F*9.); float w=step(.72,hs(vec3(floor(g),id+K*50.)))*step(.25,fract(g.x))*step(.35,fract(g.y)); b+=mix(vec3(1.,.55,.25),vec3(.3,.7,1.),hs(vec3(id,9.,K)))*w*(.17+.07*K)*smoothstep(-.02,.05,d.y); float rim=smoothstep(.004,.0,top-d.y); b+=rim*uTone*.35*step(.6,h); c=b; } }
        // arcologia: pirâmide com faixas de luz
        for(int k=0;k<2;k++){ float ca=k==0?.42:-.95; float x=(az-ca)*(k==0?1.:1.5); float H=.40*(1.-abs(x)/.30); if(d.y<H&&d.y>0.&&abs(x)<.30){ float st=floor(d.y*34.)/34.; float edge=.40*(1.-abs(x)/.30)-st; vec3 b=mix(hazeCol(vec3(d.x,.05,d.z)),vec3(.012,.012,.024),.42+.3*smoothstep(0.,.3,d.y)); b+=vec3(1.,.50,.18)*.55*step(.86,fract(d.y*34.))*step(.35,hs(vec3(floor(x*190.),st*34.,1.))); b+=uTone*.8*smoothstep(.006,.0,abs(x))*.7; b+=step(edge,.012)*uTone*.12; c=mix(b,c,.25); } }
        gl_FragColor=vec4(c,1.);
      }`,
  }));
  m.frustumCulled = false; m.renderOrder = -10; return m;
}

/** Chuva: traços alinhados à velocidade relativa entre as gotas e a câmera, coloridos pelas luzes próximas. */
export class Rain {
  readonly mesh: THREE.Mesh; private vel = { value: new THREE.Vector3() }; private amt = { value: 1 };
  constructor(n = 11000) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const a = new Float32Array(n * 4); for (let i = 0; i < a.length; i++) a[i] = Math.random(); g.setAttribute('iR', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = n;
    this.mesh = new THREE.Mesh(g, mat({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      uniforms: { uVel: this.vel, uAmt: this.amt },
      vert: /* glsl */ `attribute vec4 iR; uniform vec3 uVel; varying vec3 vC; centroid varying vec2 vQ;
        void main(){ vec3 B=vec3(34.,20.,34.); vec3 fall=vec3(1.6,-15.-5.*iR.w,.8); vec3 p=iR.xyz*B+fall*uT; vec3 c=uCam+vec3(0.,1.,0.)-normalize(vec3(uVel.x,0.,uVel.z)+1e-4)*-13.; p=c+mod(p-c,B)-B*.5;
          vec3 rel=fall-uVel; float L=length(rel); vec3 ax=rel/L; float len=clamp(L*.0125,.18,1.35); vec3 v=p-uCam; float D=length(v); vec3 sd=normalize(cross(ax,v)); float w=max(.0038,D*.00065); vec3 q=p+ax*(position.y*len)+sd*position.x*w;
          Srf s; s.p=p; s.v=-v/D; s.n=s.v; s.alb=vec3(1.); s.f0=vec3(0.); s.rough=1.; float ss=trackS(p); vec3 col=vec3(.05,.06,.09); int cc=int(floor(ss/16.)); for(int k=-1;k<=1;k++) for(int i=0;i<5;i++){ vec4 a=texelFetch(uLC,ivec2(i*2,(cc+k)&127),0); if(a.w<=0.) break; vec3 e=a.xyz-p; float d2=dot(e,e); float f=max(1.-d2/(a.w*a.w),0.); col+=texelFetch(uLC,ivec2(i*2+1,(cc+k)&127),0).rgb*f*f/(1.+d2*.05); }
          col+=dynLights(s)*.5+uHeadC*headMask(p)*.10+uEyeC*eyeMask(p,false)*.05+uFlash.w*.6; vC=col*.30*smoothstep(.5,2.4,D)*smoothstep(22.,12.,D)*(.0038/w*.6+.4)*step(.02,p.y); vQ=position.xy; gl_Position=projectionMatrix*viewMatrix*vec4(q,1.); }`,
      frag: /* glsl */ `varying vec3 vC; centroid varying vec2 vQ; uniform float uAmt; void main(){ float a=max(1.-vQ.x*vQ.x,0.)*smoothstep(0.,.3,vQ.y)*smoothstep(1.,.6,vQ.y); gl_FragColor=vec4(max(vC,0.)*a*uAmt,1.); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.layers.set(1); this.mesh.renderOrder = 20;
  }
  update(camVel: THREE.Vector3) { this.vel.value.copy(camVel); }
}
