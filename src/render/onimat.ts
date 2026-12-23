import * as THREE from 'three';
import type { Maps } from './model';
import { mat } from './shared';

export interface OniU { uFire: { value: THREE.Vector4[] }; /** Refletores do terraço em que ele está. */ uPalco: { value: THREE.Vector4[] }; uHeat: { value: number } }

/** Metal do gorila-oni: cor, relevo e rugosidade vêm de textura; chuva, barro, brasa e luz da cidade entram aqui. */
export const oniMat = (t: Maps, u: OniU) => mat({
  side: THREE.DoubleSide, uniforms: { ...u, uC: { value: t.c }, uN: { value: t.n }, uM: { value: t.m } } as unknown as Record<string, THREE.IUniform>,
  vert: /* glsl */ `attribute vec4 iA; varying vec3 vP,vL; varying vec2 vT; varying float vS; flat varying vec3 vX,vY,vZ; flat varying vec2 vI;
    void main(){ vec4 w=instanceMatrix*vec4(position,1.); vP=w.xyz; vL=position; vT=uv; mat3 m=mat3(instanceMatrix); vX=normalize(m[0]); vY=normalize(m[1]); vZ=normalize(m[2]); vS=trackS(vP); vI=iA.xy; gl_Position=projectionMatrix*viewMatrix*w; }`,
  frag: /* glsl */ `varying vec3 vP,vL; varying vec2 vT; varying float vS; flat varying vec3 vX,vY,vZ; flat varying vec2 vI; uniform sampler2D uC,uN,uM; uniform vec4 uFire[2],uPalco[2]; uniform float uHeat;
    vec3 sun(Srf s,vec3 l,vec3 c){ float nl=dot(s.n,l); if(nl<=0.) return vec3(0.); float a=max(s.rough*s.rough,.03),a2=a*a,nh=max(dot(s.n,normalize(l+s.v)),0.),q=nh*nh*(a2-1.)+1.; return c*nl*(s.alb+s.f0*min(a2/(PI*q*q),9.)*.5); }
    void main(){
      if(uPass==2){ gl_FragColor=vec4(1.); return; } if(uPass==1&&vP.y<-.05) discard; if(tapa(vP)) discard;
      vec4 C=texture2D(uC,vT); vec3 M=texture2D(uM,vT).rgb, no=texture2D(uN,vT).xyz*2.-1.; Srf s; s.p=vP; s.v=normalize(uCam-vP); float dist=length(uCam-vP), near=exp(-dist*.030);
      s.n=normalize(vX*no.x+vY*no.y+vZ*no.z); float ao=M.r*M.r*.7+M.r*.3; if(dot(s.n,s.v)<-.25){ s.n=-s.n; ao*=.12; } float rough=M.g, metal=M.b;
      // microrrelevo: a textura acaba de perto, o ruído continua
      vec3 q=abs(no); vec2 u=(q.x>q.y&&q.x>q.z?vL.zy:q.y>q.z?vL.xz:vL.xy)+vI.x*57.; vec4 g1=tn(u*41.),g2=tn(u*137.);
      { vec2 o=(g1.rg-.5)*.16+(g2.ba-.5)*.20; vec3 t=normalize(cross(s.n,vec3(.31,.9,.2))),b=cross(s.n,t); s.n=normalize(s.n+(t*o.x+b*o.y)*near); }
      s.alb=C.rgb*(.86+.28*mix(.5,g1.b,near)); s.rough=clamp(rough*(.80+.40*mix(.5,g2.r,near)),.10,1.);
      float big=fbm(u*1.7), dirt=smoothstep(.42,.62,big+vI.y*.55-.18)*vI.y; s.alb=mix(s.alb,vec3(.046,.036,.027)*(.4+g1.r),dirt*.8); s.rough=mix(s.rough,.72,dirt); metal*=1.-dirt;
      float wet=smoothstep(.15,.8,s.n.y)*(1.-dirt); s.rough=mix(s.rough,.13,wet*.65); s.alb*=1.-.25*wet; // chuva parada em cima
      s.f0=mix(vec3(.045),s.alb*1.55,metal); s.alb*=1.-.86*metal;
      vec3 em=C.rgb*C.a*(5.5+9.*uHeat)*(.75+.5*tn(vL.xy*3.+vec2(uT*1.7,-uT*2.6)).r);
      vec3 c=shade(s,vS,ao)+em; for(int i=0;i<2;i++) c+=lamp(s,uFire[i].xyz,vec3(9.,2.6,.45)*uFire[i].w,17.)*(.35+.65*ao);
      for(int i=0;i<2;i++) if(uPalco[i].w>0.) c+=lamp(s,uPalco[i].xyz,vec3(1.,.86,.66)*uPalco[i].w,85.)*(.3+.7*ao);
      // luz de cinema: lua fria por cima, letreiros de cada lado e o asfalto molhado devolvendo a cor da rua por baixo
      float nv=sat(dot(s.n,s.v)), k=.5+.5*sin(vS*.021), hi=.55+.45*exp(-max(vP.y-16.,0.)*.02); vec3 L1=mix(vec3(.10,.85,1.25),vec3(1.25,.18,.80),k), L2=mix(vec3(1.35,.42,.12),vec3(.22,.45,1.35),k);
      c+=sun(s,normalize(vec3(.25,.85,.45)),vec3(.50,.62,.95)*1.5)*ao; c+=(sun(s,normalize(vec3(-.92,.12,.35)),L1*2.2)+sun(s,normalize(vec3(.92,.12,.35)),L2*2.2))*ao*hi;
      { float far=smoothstep(45.,170.,dist); c+=(s.alb*2.6+s.f0*.9)*mix(L1,L2,sat(s.n.x*.5+.5))*far*.95*(.35+.65*ao)+mix(L1,L2,sat(s.n.x*.5+.5))*far*.60*pow(1.-nv,2.2)*ao; } // de longe a silhueta se separa do céu
      c+=(s.alb*.9+s.f0*.25)*(uTone*1.6+vec3(.30,.22,.26))*pow(sat(.60-s.n.y*.5),1.6)*ao*ao*hi;
      c+=(hazeCol(vec3(0.,.02,-1.))*1.5+uTone*.10)*pow(1.-nv,3.6)*ao*(uPass==3?2.:2.2)*(1.-.5*s.rough); if(uPass==3) c=c*.6+(s.alb*1.1+s.f0*.5+.006)*(uTone*.8+vec3(.18,.16,.24))*(.4+.6*nv);
      c=min(c,60.); gl_FragColor=vec4(mix(fog(c,vP),c,.35),.8); // alfa .8: marca o corpo para o borrão de movimento
    }`,
});
