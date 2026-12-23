import * as THREE from 'three';
import { clamp, damp } from '../sim/math';
import type { Car } from '../sim/car';
import { mat } from './shared';

type V2 = [number, number];
export interface CarInfo { front: number; rear: number; track: number; wheel: number; arm: number; inLo: V2; inUp: V2; outLo: V2; outUp: V2; top: V2; topF: V2; springBase: number; springTop: number; bot: V2; wing: number[]; split: number[]; antenna: number[]; flapX: number; flapZ: number; flapBack: number }

/** Pintura do carro: uma textura para as duas laterais e a borracha dos pneus, outra para capô, teto e tampa. */
function livery() {
  const make = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; g.textAlign = 'center'; g.textBaseline = 'middle'; return [c, g] as const; };
  const tex = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t; };
  const pearl = '#e6e8ec', red = '#d3121b', navy = '#0c1026', cyan = '#12aed2', F = (px: number, jp = false) => `${jp ? 400 : 700} ${px}px ${jp ? '"Dela Gothic One"' : '"Chakra Petch"'}`;
  const [a, g] = make(4096, 2048);
  for (const [oy, dir] of [[0, 1], [900, -1]]) {
    const X = (y: number) => ((dir * y + 2.2) / 4.4) * 4096, Z = (z: number) => oy + ((1.08 - z) / .98) * 900, M = 4096 / 4.4;
    const poly = (c: string, pts: number[][]) => { g.fillStyle = c; g.beginPath(); pts.forEach(([y, z]) => g.lineTo(X(y), Z(z))); g.fill(); };
    const text = (t: string, y: number, z: number, h: number, c: string, jp = false, rot = 0) => { g.save(); g.translate(X(y), Z(z)); g.rotate(-rot * dir); g.fillStyle = c; g.font = F(h * M, jp); g.fillText(t, 0, 0); g.restore(); };
    g.save(); g.beginPath(); g.rect(0, oy, 4096, 900); g.clip(); g.fillStyle = pearl; g.fillRect(0, oy, 4096, 900);
    // faixas correm pela porta e sobem sobre a roda traseira
    const band = (z0: number, z1: number, c: string) => { const k = (z: number) => -.36 - z * .62; poly(c, [[2.2, z0 - .02], [1.2, z0], [k(z0), z0], [k(z0) - .92, 1.10], [k(z1) - .92 + (z1 - z0) * .4, 1.10], [k(z1), z1], [1.2, z1], [2.2, z1 - .02]]); };
    poly(red, [[-.62, .20], [-.62, .395], [-1.55, 1.10], [-2.2, 1.10], [-2.2, .20]]); band(.335, .415, red); band(.430, .462, navy); band(.476, .494, cyan);
    for (let i = 0; i < 15; i++) for (let j = 0; j < 30; j++) { const y = -1.50 - i * .05, r = (i / 14) ** 1.3 * .030; g.fillStyle = pearl; g.beginPath(); g.arc(X(y - (j % 2) * .025), Z(.18 + j * .032), r * M, 0, 7); g.fill(); }
    poly('#0d0e12', [[2.2, .05], [2.2, .262], [-2.2, .262], [-2.2, .05]]);
    g.fillStyle = '#f4f4f2'; g.strokeStyle = navy; g.lineWidth = 9; g.beginPath(); g.roundRect(X(.075) - .215 * M, Z(.805), .43 * M, .315 * M, 26); g.fill(); g.stroke(); text('07', .075, .642, .285, '#0a0b10');
    text('NEO RALLY 24H', .075, .782, .026, red); text('ARATU PNEUS', .10, .298, .046, navy); text('KURO COLA', -1.24, .880, .066, '#fff'); text('暴走', 1.30, .806, .060, navy, true); text('TIGRE', 1.74, .555, .052, red); text('ÓRBITA FM', -1.82, .66, .048, navy); text('ÓLEO SERPENTE', .73, .815, .024, navy);
    g.restore();
  }
  g.fillStyle = '#000'; g.fillRect(0, 1800, 4096, 248); g.fillStyle = '#fff'; g.font = F(210); for (const x of [512, 1536, 2560, 3584]) g.fillText(x % 1024 && x < 2000 ? (x < 1000 ? 'ARATU' : 'CHUVA 24') : (x < 3000 ? 'ARATU' : 'CHUVA 24'), x, 1930, 900);
  const [b, h] = make(1024, 2048), U = (x: number) => (x + 1) * 512, V = (y: number) => ((2.2 - y) / 4.4) * 2048, Q = 2048 / 4.4, rect = (c: string, x0: number, x1: number, y0: number, y1: number) => { h.fillStyle = c; h.fillRect(U(x0), V(y1), U(x1) - U(x0), V(y0) - V(y1)); };
  const word = (t: string, x: number, y: number, s: number, c: string, jp = false, rot = 0) => { h.save(); h.translate(U(x), V(y)); h.scale(512 / Q, 1); h.rotate(rot); h.fillStyle = c; h.font = F(s * Q, jp); h.fillText(t, 0, 0); h.restore(); };
  h.fillStyle = pearl; h.fillRect(0, 0, 1024, 2048);
  for (const s of [-1, 1]) { rect(red, s * .30 - .055, s * .30 + .055, -2.2, 2.2); rect(navy, s * .385 - .016, s * .385 + .016, -2.2, 2.2); rect(cyan, s * .425 - .008, s * .425 + .008, -2.2, 2.2); }
  h.fillStyle = red; h.beginPath(); for (const [x, y] of [[-1, -1.30], [-.5, -1.62], [.5, -1.62], [1, -1.30], [1, -2.3], [-1, -2.3]]) h.lineTo(U(x), V(y)); h.fill();
  h.fillStyle = '#f4f4f2'; h.beginPath(); h.roundRect(U(-.165), V(1.40), 169, .30 * Q, 14); h.fill(); word('07', 0, 1.235, .26, '#0a0b10'); word('07', 0, -.755, .34, '#0a0b10'); word('暴走', -.44, -1.80, .10, '#fff', true); word('暴走', .44, -1.80, .10, '#fff', true); word('TIGRE', -.55, 1.42, .075, navy); word('ARATU', .55, 1.42, .075, navy);
  rect(red, -.62, .62, .06, .46); word('KURO COLA', 0, .232, .085, '#fff', false, Math.PI);
  return [tex(a), tex(b)];
}

const D2 = THREE.MathUtils.degToRad;
/** Carro montado peça por peça. As molas, os braços e os amortecedores seguem o curso real de cada roda. */
export class CarView {
  readonly root = new THREE.Group(); readonly body = new THREE.Group(); readonly material: THREE.ShaderMaterial;
  private wheels: { side: number; y: number; i: number; hub: THREE.Object3D; wheel: THREE.Object3D; arms: THREE.Object3D[]; spring: THREE.Object3D; damper: THREE.Object3D; rod: THREE.Object3D; flap: THREE.Object3D; swing: number; vs: number }[] = [];
  private wing: THREE.Object3D; private ant: THREE.Object3D; private w = { a: 0, v: 0 }; private an = { x: 0, vx: 0, z: 0, vz: 0 }; private spin = [0, 0, 0, 0];
  readonly u = { uBrake: { value: 0 }, uJet: { value: 0 }, uHurt: { value: 0 }, uSide: { value: null as THREE.Texture | null }, uTop: { value: null as THREE.Texture | null } };
  /** Peças que se soltam com as batidas: integridade em que caem, corpo livre e posição original. */
  private loose: { o: THREE.Object3D; at: number; home: THREE.Vector3; free: boolean; v: THREE.Vector3; w: THREE.Vector3; r: number }[] = []; private split: THREE.Object3D; onBreak: (p: THREE.Vector3) => void = () => {};

  constructor(parts: Record<string, THREE.BufferGeometry>, private info: CarInfo) {
    [this.u.uSide.value, this.u.uTop.value] = livery();
    const make = (off: THREE.Vector3) => mat({
      uniforms: { ...this.u, uOff: { value: off } }, side: THREE.DoubleSide,
      vert: /* glsl */ `attribute vec4 aM; uniform vec3 uOff; uniform float uHurt; varying vec3 vP,vN,vL,vQ,vT; varying float vS,vAo,vFl; flat varying int vId;
        void main(){ vId=int(aM.x+.5); vec3 q=position; vT=q+uOff;
          #ifndef WHEEL
          if(uHurt>0.){ float b=tn(vec2(vT.x*3.+vT.y*4.,vT.z*3.)*2.).r, e=smoothstep(.9,2.1,abs(vT.z))+.55*smoothstep(.6,.95,abs(vT.x)); q-=normalize(vT-vec3(0.,.6,0.))*max(b-.42,0.)*e*uHurt*.26; }
          #endif
          vec4 w=modelMatrix*vec4(q,1.); vP=w.xyz; mat3 m=mat3(modelMatrix); vN=m*normal; vFl=sign(determinant(m)); vL=position; vQ=normal; vS=trackS(vP); vAo=aM.y/255.; gl_Position=projectionMatrix*viewMatrix*w; }`,
      frag: /* glsl */ `varying vec3 vP,vN,vL,vQ,vT; varying float vS,vAo,vFl; flat varying int vId; uniform float uBrake,uJet,uHurt; uniform sampler2D uSide,uTop;
        void main(){
          if(uPass==2){ gl_FragColor=vec4(1.); return; } if(uPass==1&&vP.y<-.02) discard;
          Srf s; s.p=vP; s.v=normalize(uCam-vP); s.n=normalize(vN); if(dot(s.n,s.v)<0.) s.n=-s.n; s.f0=vec3(.045); vec3 em=vec3(0.); float coat=0., ao=.12+.88*vAo; vec3 L=vL,T=vT;
          int id=vId; float y=-T.z; // y: para a frente
          if(id==0||id==1){
            vec3 c=vec3(.50,.010,.012);
            if(id==0){ // projeção lateral ou de cima, conforme a normal
              vec2 us=vec2((T.x>0.?y:-y)/4.4+.5, 1.-((T.x>0.?0.:900.)+(1.08-T.y)/.98*900.)/2048.), ut=vec2(T.x*.5+.5,y/4.4+.5);
              vec3 cs=texture2D(uSide,us).rgb, ct=texture2D(uTop,ut).rgb; float w=smoothstep(.56,.62,abs(vQ.x)); if(T.y>1.02&&y<-1.62) cs=vec3(.50,.010,.012); c=mix(ct,cs,w); if(w<.5&&abs(vQ.z)>.62) c=abs(T.x)>.835?cs:vec3(.78,.80,.83); if(w<.5&&vQ.y<-.4) c=vec3(.02); c*=vec3(.92,.93,.96); }
            float up=smoothstep(.10,.62,T.y); float wh=max(exp(-pow((y-.62)*2.6,2.)),exp(-pow((y+1.86)*2.6,2.))); float mud=smoothstep(.72,1.12,tn(vec2(y*46.,T.y*34.)).r*.42+tn(vec2(y*130.,T.y*110.)).g*.36+(1.-up)*(.52+.30*wh)); c=mix(c,vec3(.040,.036,.033),mud*.72);
            float sc=tn(vec2(T.z*7.,T.y*70.)).r, pt=tn(T.zy*6.).g; float hurt=step(1.-uHurt*.40,sc)*step(.42,pt)+step(1.-uHurt*.24,tn(T.zy*11.+T.x*7.).b); c=mix(c,vec3(.045,.045,.05),min(hurt,1.));
            s.alb=c*.78; s.rough=mix(.30,.75,mud); coat=(1.-mud*.85)*(1.-.8*min(hurt,1.));
            float fk=tn(T.xz*420.+T.y*310.).r; s.f0=vec3(.045+.10*step(.80,fk)*(1.-mud)); }
          else if(id==2){ vec2 q=(abs(vQ.y)>.6?L.xz:abs(vQ.x)>.6?L.zy:L.xy)*170.; float w=step(.5,fract((floor(q.x)+floor(q.y))*.25)); w=mix(w,.5,smoothstep(.35,1.2,fwidth(q.x)+fwidth(q.y))); s.alb=vec3(.006,.007,.008)+.016*w; s.rough=.36; coat=.55; }
          else if(id==3){ s.alb=vec3(.002,.003,.005); s.rough=.05; s.f0=vec3(.10); coat=1.; }
          else if(id==4){ float br=tn(vec2(L.x*30.+L.y*22.,L.z*240.)).r; s.alb=vec3(.09); s.f0=vec3(.60,.60,.62)*(.8+.3*br); s.rough=.20+.14*br; }
          else if(id==11){ s.alb=vec3(.13,.075,.018); s.f0=vec3(.80,.52,.19); s.rough=.27; coat=.4; }
          else if(id==5){ s.alb=vec3(.004); s.rough=.8; }
          else if(id==6){ // refletor, lâmpada e lente canelada
            vec2 c=vec2(abs(T.x),T.y); bool rd=T.y>.65; c-=rd?vec2(c.x>.27?.405:.135,.862):vec2(c.x>.425?.520:.330,.487); float r=length(c), k=rd?.092:.075; float fl=.62+.38*abs(sin((rd?c.x:T.x)*300.)); float hot=exp(-r*r/(k*k*.07)), ring=exp(-pow((r-k*.62)/(k*.16),2.));
            float g=1.-.7*step(.55,uHurt)*step(.5,tn(vec2(uT*23.,1.)).r); em=vec3(1.,.93,.80)*(hot*30.+ring*1.5*fl+.55*fl)*g; if(uHurt>.3&&T.x<0.&&!rd) em*=.03; s.rough=.08; coat=.6; }
          else if(id==7){ vec2 c=vec2(fract(T.x/.079)-.5,fract((T.y-.6405)/.063)-.5); float r=exp(-dot(c,c)*7.); em=vec3(1.,.028,.016)*(1.1+7.*uBrake)*(.35+1.9*r); s.alb=vec3(.10,.004,.004); s.rough=.10; coat=.8; }
          else if(id==8){ s.alb=vec3(.011); s.rough=.58; float r=length(L.yz); if(abs(vQ.x)>.5&&L.x>0.&&r>.291&&r<.331){ float a=atan(-L.z*vFl,L.y)/6.28318+.5; float t=texture2D(uSide,vec2(a,1.-(1812.+(.331-r)/.040*224.)/2048.)).r; s.alb=mix(s.alb,vec3(.62),t*.85); } s.alb*=.7+.5*tn(vec2(atan(L.z,L.y)*30.,r*300.)).r; }
          else if(id==9){ em=vec3(.10,.82,1.)*(5.+5.*uJet); }
          else if(id==10){ em=mix(vec3(1.,.30,.07)*1.6,vec3(.40,.66,1.)*26.,uJet); }
          else if(id==12){ em=vec3(1.,.55,.08)*1.6; s.alb=vec3(.3,.18,.02); }
          else if(id==13){ float w=tn(L.xy*150.+L.z*90.).r; s.alb=vec3(.016,.020,.040)*(.6+.8*w); s.rough=.9; }
          else if(id==14){ vec2 q=L.xy*vec2(95.,82.); q.x+=mod(floor(q.y),2.)*.5; vec2 f=fract(q)-.5; float h=smoothstep(.46,.36,max(abs(f.x),abs(f.y))+.10*dot(f,f)); h=mix(h,.55,smoothstep(.4,1.4,fwidth(q.x)+fwidth(q.y))); s.alb=vec3(.030)*(1.-h); s.f0=vec3(.30)*(1.-h); s.rough=.35; ao*=1.-h*.8; }
          else if(id==15){ s.alb=vec3(.010,.010,.011); s.rough=.55; }
          // gotas sobre a lataria, escorrendo nas laterais
          #ifndef WHEEL
          if(uPass==0&&id<=3){ vec2 bd=vec2(0.); float bk=0.; bool top=abs(vQ.y)>.6; vec2 uv=top?T.xz:abs(vQ.x)>.6?T.zy:T.xy; float fd=smoothstep(.030,.008,fwidth(uv.x)+fwidth(uv.y)); if(fd>0.){ for(int k=0;k<3;k++){ float sc=k==0?46.:k==1?88.:170.; vec2 g=uv*sc, c=floor(g), f=fract(g)-.5; float h=hs(vec3(c,float(k)+3.)); vec2 o=(vec2(hs(vec3(c,7.)),hs(vec3(c,8.)))-.5)*.5; vec2 e=f-o; if(!top) e.y*=.72; float r=length(e)/(.10+.22*h); if(h>.42&&r<1.){ bd+=e*(1.-r*r)*5.; bk=max(bk,smoothstep(1.,.7,r)); } }
            if(!top){ float cx=floor(uv.x*34.), h=hs(vec3(cx,1.,2.)); float sy=fract(uv.y*1.3+uT*(.10+.35*h)+h*7.); float tr=smoothstep(.30,.0,abs(fract(uv.x*34.)-.5+.16*sin(uv.y*60.+h*9.)))*smoothstep(.0,.05,sy)*smoothstep(.45,.05,sy)*step(.72,h); bd.x+=tr*(fract(uv.x*34.)-.5)*2.5; bk=max(bk,tr); }
            bd*=fd; bk*=fd; vec3 dn=top?vec3(bd.x,0.,bd.y):abs(vQ.x)>.6?vec3(0.,bd.y,bd.x):vec3(bd.x,bd.y,0.); s.n=normalize(s.n+dn*.9); s.rough=mix(s.rough,.06,bk); } }
          #endif
          vec3 c=shade(s,vS,ao); if(uPass!=3) c+=s.alb*ao*(textureLod(uEnv,s.n,5.).rgb*1.6+(vec3(.045,.050,.065)+uTone*.10)*(.35+.65*sat(dot(s.n,s.v))));
          if(coat>0.&&uPass!=3){ vec3 n=normalize(vN); if(dot(n,s.v)<0.) n=-n; n=normalize(mix(n,s.n,.65)); float F=.045+.955*pow(1.-sat(dot(n,s.v)),5.); vec3 r=reflect(-s.v,n); c=c*(1.-F*coat)+envR(r,.07)*F*coat*(.25+.75*ao)*1.7; Srf k=s; k.n=n; k.alb=vec3(0.); k.f0=vec3(.05+F); k.rough=.13; c+=(cityLights(k,vS)+dynLights(k)*.6)*coat; }
          // painel aceso ilumina o piloto e a gaiola
          if(abs(T.x)<.69&&y<.60&&y>-.60&&T.y>.36&&T.y<1.235){ vec3 d=vec3(-.34,.84,-.30)-T; float k=dot(d,d); c+=(s.alb*2.4+s.f0*.5)*(vec3(.10,.55,.75)*sat(dot(normalize(vQ),normalize(d))*.6+.4)/(.10+k*6.)+vec3(.30,.05,.03)*.5); }
          c+=em; if(uPass==1&&id==5) c*=.5;
          gl_FragColor=vec4(fog(min(c,60.),vP),0.); }`,
    });
    const vec = (a: number[]) => new THREE.Vector3(a[0], a[2], -a[1]); this.material = make(new THREE.Vector3()); const wm = make(new THREE.Vector3()); wm.defines = { WHEEL: 1 };
    const glass = mat({
      uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor,
      vert: /* glsl */ `varying vec3 vP,vN,vL; varying float vS; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=mat3(modelMatrix)*normal; vL=position; vS=trackS(vP); gl_Position=projectionMatrix*viewMatrix*w; }`,
      frag: /* glsl */ `varying vec3 vP,vN,vL; varying float vS; uniform sampler2D uTop; uniform float uHurt;
        void main(){ if(uPass==2) discard; vec3 n=normalize(vN), v=normalize(uCam-vP); if(dot(n,v)<0.) discard; float a=.30; vec2 uv=abs(n.x)>.6?vL.zy:vec2(vL.x,vL.z); vec2 bd=vec2(0.); float bk=0.;
          if(uPass==0){ for(int k=0;k<2;k++){ float sc=k==0?40.:85.; vec2 g=uv*sc+vec2(0.,k==0?uT*.35:0.), c=floor(g), f=fract(g)-.5; float h=hs(vec3(c,float(k)+33.)); vec2 e=f-(vec2(hs(vec3(c,7.)),hs(vec3(c,8.)))-.5)*.5; float r=length(e)/(.10+.22*h); if(h>.45&&r<1.){ bd+=e*(1.-r*r)*5.; bk=max(bk,smoothstep(1.,.6,r)); } } float fd=smoothstep(.03,.008,fwidth(uv.x)+fwidth(uv.y)); bd*=fd; bk*=fd; }
          float ck=0.; if(uHurt>.45){ vec2 q=vL.xy-vec2(.22,1.06); float an=atan(q.y,q.x), r=length(q); ck=step(vL.z,-.05)*(step(.985,tn(vec2(an*26.,r*2.)).r+.05)+step(abs(fract(r*17.+tn(vec2(an*9.,1.)).r*.7)-.5),.035))*smoothstep(.42*uHurt,.02,r); }
          Srf s; s.p=vP; s.v=v; s.n=normalize(n+(abs(n.x)>.6?vec3(0.,bd.y,bd.x):vec3(bd.x,bd.y*.6,bd.y*.6))*.9); s.alb=vec3(0.); s.f0=vec3(.06); s.rough=.09; float F=.05+.95*pow(1.-sat(dot(s.n,v)),5.);
          vec3 c=envR(reflect(-v,s.n),.05)*F*1.9; Srf k=s; k.f0=vec3(.05+F); c+=cityLights(k,vS)+dynLights(k); a=mix(a,.12,bk); float y=-vL.z;
          if(vL.y>1.150&&y>.05){ vec3 t=texture2D(uTop,vec2(vL.x*.5+.5,y/4.4+.5)).rgb; k.alb=t*.7; c+=shade(k,vS,1.); a=.97; } c+=ck*vec3(.30,.33,.38); a=min(1.,a+ck*.6+F*.5); gl_FragColor=vec4(min(c,40.),a); }`,
    });
    const M = (n: string) => new THREE.Mesh(parts[n], n === 'wheel' || n === 'hub' ? wm : this.material), I = info;
    this.root.add(this.body); this.body.add(M('body')); const gl = new THREE.Mesh(parts.glass, glass); gl.renderOrder = 1; this.body.add(gl);
    this.wing = new THREE.Mesh(parts.wing, make(vec(I.wing))); this.wing.position.copy(vec(I.wing)); this.split = new THREE.Mesh(parts.split, make(vec(I.split))); this.split.position.copy(vec(I.split)); this.body.add(this.wing, this.split);
    for (const [o, at, r] of [[this.split, .62, .08], [this.wing, .34, .30]] as [THREE.Object3D, number, number][]) this.loose.push({ o, at, home: o.position.clone(), free: false, v: new THREE.Vector3(), w: new THREE.Vector3(), r });
    this.ant = M('antenna'); this.ant.position.set(I.antenna[0], I.antenna[2], -I.antenna[1]); this.body.add(this.ant);
    [[1, I.front], [-1, I.front], [1, I.rear], [-1, I.rear]].forEach(([side, y], i) => {
      const g = new THREE.Group(); g.scale.x = side; this.root.add(g); const hub = new THREE.Group(), wheel = M('wheel'); hub.add(M('hub'), wheel);
      const q = { side, y, i, hub, wheel, arms: [M('arm'), M('arm')], spring: M('spring'), damper: M('damper'), rod: M('rod'), flap: M('flap'), swing: 0, vs: 0 };
      g.add(hub, ...q.arms, q.spring, q.damper, q.rod, q.flap); this.wheels.push(q);
    });
    this.root.traverse(o => { o.frustumCulled = false; o.layers.enable(3); });
  }

  /** Devolve as peças soltas ao lugar, para uma nova corrida. */
  reset() { for (const q of this.loose) { q.free = false; this.body.add(q.o); q.o.position.copy(q.home); q.o.rotation.set(0, 0, 0); } }
  private breakOff(c: Car, dt: number) {
    for (const q of this.loose) {
      if (!q.free && c.integrity < q.at && this.root.parent) { q.free = true; this.root.updateMatrixWorld(true); const up = q.o.getWorldPosition(new THREE.Vector3()), yaw = this.root.rotation.y, u = c.u * .72; this.root.parent.attach(q.o); q.v.set(-Math.sin(yaw) * u + (Math.random() - .5) * 6, 5 + Math.random() * 3, -Math.cos(yaw) * u); q.w.set(-7 - Math.random() * 5, (Math.random() - .5) * 8, (Math.random() - .5) * 9); this.onBreak(up); }
      if (!q.free) continue; const p = q.o.position; q.v.y -= 14 * dt; p.addScaledVector(q.v, dt); if (p.y < q.r) { p.y = q.r; if (q.v.y < 0) q.v.y *= -.38; const k = Math.exp(-2.2 * dt); q.v.x *= k; q.v.z *= k; q.w.multiplyScalar(Math.exp(-1.6 * dt)); } const L = q.w.length(); if (L > .01) q.o.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(q.w.clone().divideScalar(L), L * dt));
    }
  }

  update(c: Car, dt: number) {
    this.breakOff(c, dt);
    const I = this.info, b = this.body, up = new THREE.Vector3(0, 1, 0);
    b.position.y = c.heave; b.rotation.set(c.pitch, 0, c.roll, 'XYZ'); b.updateMatrix();
    const steer = -c.steer * D2(clamp(26 - c.u * .20, 7, 26)) - c.drift * Math.sign(c.v) * .12;
    this.wheels.forEach((q, i) => {
      const w = c.wheels[i], corner = c.heave + c.pitch * q.y + c.roll * w.x;
      // perto do batente o pneu amassa e a roda cambia para dentro do para-lama
      const tv = w.travel < .06 ? w.travel : .06 + (w.travel - .06) * .45, dx = Math.max(0, tv) * .32, wy = I.wheel + corner + tv;
      const spinning = c.gas > .5 && c.u < 22 && i > 1 ? 40 : 0; this.spin[i] -= (c.u / I.wheel + spinning) * dt * (c.brake > .9 && c.u > 3 && i > 1 ? .55 : 1);
      q.hub.position.set(I.track - dx, wy, -q.y); q.hub.rotation.set(0, i < 2 ? steer * q.side : 0, clamp(tv * .75, -.04, .08)); q.wheel.rotation.x = this.spin[i];
      // ponto preso à carroceria, no espaço espelhado do lado da roda
      const P = (x: number, z: number, y = q.y) => { const v = new THREE.Vector3(x * q.side, z, -y).applyMatrix4(b.matrix); v.x *= q.side; return v; };
      const H = (o: V2) => new THREE.Vector3(o[0] - dx, wy + o[1] - I.wheel, -q.y);
      ([[I.inLo, I.outLo], [I.inUp, I.outUp]] as [V2, V2][]).forEach(([a, o], k) => { const p = P(a[0], a[1]), d = H(o).sub(p), L = d.length(); q.arms[k].position.copy(p); q.arms[k].quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.divideScalar(L)); q.arms[k].scale.x = L / I.arm; });
      const top = i < 2 ? I.topF : I.top, t = P(top[0], top[1]), a = H(I.bot), d = t.clone().sub(a), L = d.length(); const r = new THREE.Quaternion().setFromUnitVectors(up, d.divideScalar(L));
      q.damper.position.copy(t); q.rod.position.copy(a); q.spring.position.copy(a).addScaledVector(d, I.springBase); q.damper.quaternion.copy(r); q.rod.quaternion.copy(r); q.spring.quaternion.copy(r); q.spring.scale.y = Math.max(.05, L - I.springBase - I.springTop);
      // para-barro: pêndulo empurrado pelo vento e pelo sobe e desce
      q.vs += (-(q.swing - clamp(c.u * .009, 0, .75)) * 190 - q.vs * 9 + w.vel * 26 + Math.sin(performance.now() * .05 + i * 2) * c.u * .32) * dt; q.swing = clamp(q.swing + q.vs * dt, -.5, 1.2);
      q.flap.position.copy(P(0, I.flapZ, q.y - I.flapBack)); q.flap.position.x += I.flapX; q.flap.rotation.x = q.swing;
    });
    // aerofólio flexiona com a pressão do ar; antena chicoteia com aceleração e vento
    const load = -.035 * (c.u / 100) ** 2; this.w.v += (-(this.w.a - load) * 1500 - this.w.v * 16 - c.vh * 9 - c.vp * 5) * dt; this.w.a = clamp(this.w.a + this.w.v * dt, -.09, .09); if (!this.loose[1].free) this.wing.rotation.x = this.w.a; if (!this.loose[0].free) this.split.rotation.x = this.w.a * .35;
    const N = this.an; N.vx += (-(N.x - clamp(c.u * .006, 0, .5)) * 160 - N.vx * 3.2 + c.ax * 1.6 + c.vh * 22 + Math.sin(performance.now() * .031) * c.u * .16) * dt; N.x = clamp(N.x + N.vx * dt, -.7, .9); N.vz += (-N.z * 160 - N.vz * 3.2 + c.ay * 2.2 + c.vr * 10) * dt; N.z = clamp(N.z + N.vz * dt, -.7, .7); this.ant.rotation.set(N.x, 0, N.z);
    this.u.uBrake.value = damp(this.u.uBrake.value, c.brake > .1 || c.dead ? 1 : 0, 18, dt); this.u.uJet.value = damp(this.u.uJet.value, c.boosting ? 1 : 0, c.boosting ? 14 : 5, dt); this.u.uHurt.value = 1 - c.integrity;
  }
}
