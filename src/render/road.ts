import * as THREE from 'three';
import { ROAD } from '../sim/track';
import type { World } from '../sim/world';
import { clamp } from '../sim/math';
import { FALL } from '../sim/world';
import { alvos } from './alvos';
import { mat } from './shared';
import { GROUND } from './terra';

const TS = 512, TN = 144, T0 = -14.1;                           // rastro dos pneus: 25 cm x 20 cm por texel
const HF = ROAD.half, g1 = (x: number) => (HF + x).toFixed(2);     // medidas do perfil a partir da beira do asfalto

export class Road {
  readonly mesh: THREE.Mesh; readonly refl = { value: null as THREE.Texture | null }; readonly res = { value: new THREE.Vector2(1, 1) };
  private s0 = { value: 0 }; private trail = new Float32Array(TS * TN).fill(-99); private tex: THREE.DataTexture; private lastRow = NaN;
  private imp = Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, 99)); private queda = [new THREE.Vector4(), new THREE.Vector4()]; private mark = Array.from({ length: 10 }, () => new THREE.Vector4()); private nImp = 0; private time = 0;

  constructor(ground: THREE.Texture | null = null) {
    this.tex = new THREE.DataTexture(this.trail, TS, TN, THREE.RedFormat, THREE.FloatType); this.tex.wrapS = THREE.RepeatWrapping; this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter;
    const out: [number, number][] = [[HF + .35, 0], [HF + .42, .17], [HF + .55, .18]]; for (let n = HF + 1.4; n < 23; n += 1.05) out.push([n, .18]); out.push([ROAD.walk + .5, .18], [330, .18]);
    const prof: [number, number][] = out.map(([n, y]) => [-n, y] as [number, number]).reverse(); for (let i = 0; i <= 48; i++) prof.push([-HF + i * HF / 24, 0]); prof.push(...out);
    // malha fina perto do carro, onde o relevo aparece, e larga ao longe
    const rows: number[] = []; for (let x = -240; x < 1040;) { rows.push(x); x += x >= -20 && x < 110 ? .5 : x >= -60 && x < 260 ? 1 : 4; }
    const M = rows.length - 1, P = prof.length, pos = new Float32Array((M + 1) * P * 3), idx: number[] = [];
    for (let i = 0; i <= M; i++) for (let j = 0; j < P; j++) pos.set([rows[i], prof[j][1], prof[j][0]], (i * P + j) * 3);
    for (let i = 0; i < M; i++) for (let j = 0; j < P - 1; j++) { const a = i * P + j, b = a + P; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat({
      side: THREE.DoubleSide,
      uniforms: { uS0: this.s0, uRefl: this.refl, uRes: this.res, uTrail: { value: this.tex }, uGround: { value: ground }, uImp: { value: this.imp }, uMark: { value: this.mark }, uQueda: { value: this.queda } },
      vert: GROUND + /* glsl */ `uniform float uS0; varying vec3 vP; varying vec2 vR;
        void main(){ float s=uS0+position.x,n=position.z; vec4 a=pathAt(s); vP=vec3(a.x+a.w*n,position.y+(abs(n)<22.?ground(vec2(s,n)).x:0.),a.y+a.z*n); vR=vec2(s,n); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
      frag: GROUND + /* glsl */ `
        uniform sampler2D uRefl,uTrail; uniform vec2 uRes; uniform vec4 uImp[6],uMark[10],uQueda[2]; varying vec3 vP; varying vec2 vR;
        float ln(float x,float c,float w,float px){ return smoothstep(w+px,w-px,abs(x-c)); }
        // anéis das gotas: devolve inclinação da superfície
        vec2 drops(vec2 p,float seed){ vec2 o=vec2(0.); vec2 c=floor(p),f=fract(p);
          for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j); vec3 k=vec3(c+g,seed); float t=uT*1.7+hs(k); float n=floor(t); t=fract(t); vec2 q=g+vec2(hs(k+vec3(0.,0.,n*3.+1.)),hs(k+vec3(0.,0.,n*3.+2.)))-f; float r=length(q); float w=(r-t*1.05)*17.; o+=q/(r+.01)*sin(w)*exp(-w*w*.16)*(1.-t)*(1.-t); }
          return o; }
        float trailAt(vec2 r){ ivec2 c=ivec2(int(floor(r.x*4.))&511,int(floor((r.y+${(.1 - T0).toFixed(1)})*5.))); if(c.y<0||c.y>=${TN}) return 0.; return exp(-max(uT-texelFetch(uTrail,c,0).r,0.)*1.1); }
        void main(){
          if(uPass==2){ gl_FragColor=vec4(1.); return; }
          vec2 r=vR; vec3 V=uCam-vP; float dist=length(V); V/=dist; float px=max(fwidth(r.y),.002), pl=max(fwidth(r.x),.002); float near=exp(-dist*.035);
          float an=abs(r.y); bool walk=an>${g1(.38)}; vec2 w=vP.xz;
          float big=fbm(w*1.6), mid=tn(w*9.).r, fine=tn(w*61.).g*.6+tn(w*140.).b*.4;
          Srf s; s.p=vP; s.v=V; s.n=vec3(0.,1.,0.); s.f0=vec3(.04);
          float pud, rough; vec3 em=vec3(0.); vec2 slope=vec2(0.);
          if(!walk){
            float rut=exp(-pow((abs(fract(r.y/4.5+.5)-.5)*4.5-.82)*2.6,2.));                 // sulcos das rodas nas faixas
            pud=smoothstep(.47,.60,big+rut*.10+smoothstep(${g1(-1.8)},${g1(.2)},an)*.17-.03);
            s.alb=vec3(.026,.027,.031)*(.6+.8*fine*near+.4*(1.-near))*(.8+.4*mid); rough=.42+.18*mid;
            float crack=tn(w*2.7).r-tn(w*2.7+.9).r; crack=smoothstep(.02,.0,abs(crack))*step(.60,tn(w*.31).g)*near; s.alb*=1.-.7*crack;
            float patchy=step(.71,tn(floor(vec2(r.x/7.,(r.y+9.)/2.25))*37.).r); s.alb*=1.-.35*patchy;
            float wear=smoothstep(.22,.55,tn(w*5.).g*.6+tn(w*23.).r*.4);
            float dash=step(fract(r.x/12.),.42); float L=(ln(an,4.5,.075,px)+ln(an,9.,.075,px))*dash+ln(r.y,-.16,.06,px)+ln(r.y,.16,.06,px)+ln(an,${g1(-.5)},.09,px);
            vec2 a=vec2(mod(r.x,180.)-90.,mod(r.y,4.5)-2.25); float arrow=0.; if(abs(a.x)<3.){ float hd=step(abs(a.y),(1.5-a.x)*.42)*step(.2,a.x)*step(a.x,1.5); float bd=step(abs(a.y),.10)*step(-2.6,a.x)*step(a.x,.3); arrow=max(hd,bd); }
            float zb=mod(r.x,360.)-300.; float zeb=step(0.,zb)*step(zb,4.)*step(fract(r.y/1.15),.52)*step(an,${g1(-.8)});
            float paint=sat(max(max(L,arrow),zeb))*wear; s.alb=mix(s.alb,vec3(.42,.42,.40),paint*.85); rough=mix(rough,.30,paint);
            float j=mod(r.x,24.); float joint=smoothstep(.10+pl,.10-pl,abs(j-.25)); s.alb*=1.-.75*joint; 
            float tr=trailAt(r); pud*=1.-.85*tr; rough=mix(rough,.55,tr*.6); s.alb+=vec3(.05,.06,.07)*tr*tr*fine;
          } else {
            vec2 t=vec2(r.x,an-${g1(.5)})/vec2(1.2,.9); vec2 f=fract(t); float gr=smoothstep(0.,.03+px,min(min(f.x,1.-f.x),min(f.y,1.-f.y))); s.alb=vec3(.050,.050,.056)*(.6+.8*hs(vec3(floor(t),3.)))*(.35+.65*gr)*(.7+.6*fine*near); 
            pud=smoothstep(.50,.62,big); rough=.34+.2*mid; if(an<${g1(.6)}) s.alb=vec3(.10)*(.7+.5*mid);
          }
          // asfalto partido: placas soltas e inclinadas, vãos escuros e a terra que aparece por baixo
          float soil=0., cut=0.; vec2 G=ground(r); if(G.y>.01){
            vec2 q=r*1.25+(tn(w*4.).rg-.5)*.35, c0=floor(q); float d1=9.,d2=9.; vec2 id=c0; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=c0+vec2(i,j); vec2 o=g+.12+.76*vec2(hs(vec3(g,11.)),hs(vec3(g,12.)))-q; float d=dot(o,o); if(d<d1){ d2=d1; d1=d; id=g; } else d2=min(d2,d); }
            float gap=sqrt(d2)-sqrt(d1), hv=hs(vec3(id,13.)); float broke=smoothstep(.04,.30,G.y+(mid-.5)*.12); float gone=step(hv,G.y*1.25-.30); soil=broke*gone; cut=broke*smoothstep(.10+.10*G.y,.02,gap);
            vec2 tl=(vec2(hs(vec3(id,14.)),hs(vec3(id,15.)))-.5)*broke*(1.-gone)*.75; const float e=.28; vec2 gr=vec2(ground(r+vec2(e,0.)).x-ground(r-vec2(e,0.)).x,ground(r+vec2(0.,e)).x-ground(r-vec2(0.,e)).x)/(2.*e); vec2 sl=gr*1.1+tl; vec4 pa=pathAt(r.x);
            slope+=vec2(pa.z,-pa.w)*sl.x+vec2(pa.w,pa.z)*sl.y; float clod=fbm(w*7.)+.35*tn(w*83.).r; slope+=(tn(w*29.).rg-.5)*1.5*soil+(tn(w*71.).rg-.5)*.9*soil*near;
            vec3 dirt=mix(vec3(.060,.040,.025),vec3(.125,.088,.056),smoothstep(.35,.85,clod)); dirt=mix(dirt,vec3(.17,.16,.145),step(.80,tn(w*51.).g)*near*.8); float edge=broke*(1.-gone)*smoothstep(.26,.10,gap); s.alb=mix(s.alb,vec3(.085,.082,.078)*(.5+fine),edge*.55); s.alb=mix(s.alb,dirt,soil); s.alb*=1.-.85*cut*(1.-soil*.6); s.alb*=mix(1.,.45,sat(-G.x*1.1)*broke);
            rough=mix(rough,.62-.25*smoothstep(.5,.2,clod),soil); pud*=1.-broke*(1.-.55*smoothstep(-.25,-.5,G.x)); }
          // golpe recente: brasa que esfria só dentro dos vãos entre as placas
          if(cut>.01) for(int i=0;i<6;i++){ vec4 k=uImp[i]; if(k.w>7.) continue; float d=length(w-k.xy)/k.z; if(d<1.5) em+=vec3(4.,.85,.10)*cut*exp(-k.w*1.5)*smoothstep(1.4,.3,d)*smoothstep(.45,.75,tn(w*3.1+k.x).g); }
          // ondulação da poça
          vec2 rp=vec2(0.); if(uPass==0&&dist<46.) rp=(drops(w*2.6,1.)+drops(w*4.3+7.3,2.)*.7)*near;
          vec2 wv=(tn(w*7.+uT*3.).rg-tn(w*7.+vec2(1.7,.9)-uT*2.).ba)*.06*near;
          vec2 bump=(tn(w*47.).rg-.5)*.30*near+(tn(w*17.).rg-.5)*.14*(.3+.7*near);
          slope+=mix(bump,rp*.10+wv*.4,pud); s.n=normalize(vec3(-slope.x,1.,-slope.y)); s.rough=mix(rough,.09,pud); s.alb*=mix(1.,.45,pud);
          vec3 c=s.alb*skyAmb(s.n)+cityLights(s,r.x)+dynLights(s)+headLight(s)+eyeLight(s)+em;
          if(uPass==0){ // reflexo plano, esticado na vertical como no asfalto molhado de verdade
            vec2 uv=gl_FragCoord.xy/uRes; uv.y=1.-uv.y; vec3 vn=(viewMatrix*vec4(s.n.x,0.,s.n.z,0.)).xyz; float k=1./(1.+dist*.05);
            vec2 off=vec2(vn.x*.55,-abs(vn.z)*.35)*(.25+.75*k); float lod=mix(3.6,.4,pud)+(1.-k)*.4; float st=mix(.085,.012,pud)*(.35+.65*k); vec3 R=vec3(0.); float W=0.; float jit=hs(vec3(gl_FragCoord.xy,uT*60.))-.5;
            for(int i=-3;i<=3;i++){ float t=(float(i)+jit)/3.; float q=exp(-t*t*1.6); R+=min(textureLod(uRefl,uv+off+vec2(0.,t*st),lod).rgb,vec3(24.))*q; W+=q; } R/=W;
            float nv=sat(dot(s.n,V)); float F=mix(.035,.055,pud)+(1.-.055)*pow(1.-nv,mix(5.6,4.4,pud)); if(walk) F*=.8; F*=1.-.72*soil; c=c*(1.-F*.6)+R*F*mix(.85,1.15,pud);
          }
          { vec2 q=w-(uCarP.xz-uCarD.xz*1.95); vec2 f=normalize(uCarD.xz); q=abs(vec2(dot(q,vec2(-f.y,f.x)),dot(q,f))); float e=length(max(q-vec2(.62,1.75),0.)); c*=1.-.86*exp(-e*e*7.); } // sombra de contato
          // onde algo vai cair: sombra que fecha, mira em brasa que aperta até o impacto e miolo que se enche
          for(int i=0;i<10;i++){ vec4 k=uMark[i]; if(k.w<=0.) break; vec2 q=w-k.xy; float d=length(q), R=k.z; if(d>R*3.4+1.) continue; float p=k.w, a=atan(q.y,q.x), e=.17+dist*.0042, g=tn(w*11.).r*.5+tn(w*37.).g*.5;
            c*=1.-.82*smoothstep(R*1.35,R*.55,d)*smoothstep(0.,.35,p); float ap=R*(1.+2.1*(1.-p)*(1.-p)), an=smoothstep(e,e*.35,abs(d-R)), fe=smoothstep(e*.9,e*.2,abs(d-ap))*smoothstep(1.,.7,abs(fract(a*1.2732+uT*.6)*2.-1.)), mi=smoothstep(R*p,R*p-.5-e,d)*(.30+.35*smoothstep(.45,.75,g));
            float tr=smoothstep(e*.8,e*.2,min(abs(q.x*.7071+q.y*.7071),abs(q.x*.7071-q.y*.7071)))*step(R*.86,d)*step(d,R*1.35); float pu=.72+.28*sin(uT*(9.+20.*p*p)); c+=mix(vec3(1.,.36,.05),vec3(1.,.07,.02),p)*(an*(5.+6.*p)*(.7+.6*g)+fe*5.*p+tr*7.+mi*(1.1+2.6*p*p)*step(d,R))*pu*smoothstep(0.,.10,p); }
          for(int i=0;i<2;i++){ vec4 k=uQueda[i]; if(k.y<=0.||an>${g1(0)}) continue; float x=r.x-k.x, p=k.y, W=12.6; if(abs(x)>W+7.) continue; c*=1.-.88*smoothstep(W+5.*(1.-p),W-2.-6.*(1.-p),abs(x))*smoothstep(0.,.55,p); float e=.20+dist*.0042, li=smoothstep(e,e*.3,abs(abs(x)-W)), di=smoothstep(.10,.0,abs(fract((x*k.z+an*0.+r.y)*.22-uT*.9)-.5)-.17)*smoothstep(W,W-1.2,abs(x))*smoothstep(W-3.6,W-1.6,abs(x)); c+=mix(vec3(1.,.36,.05),vec3(1.,.07,.02),p)*(li*7.+di*3.)*(.7+.3*sin(uT*(8.+16.*p)))*smoothstep(0.,.12,p); }
          gl_FragColor=vec4(fog(min(c,60.),vP),1.);
        }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.layers.set(1);
  }

  impact(x: number, z: number, r: number) { this.imp[this.nImp++ % 6].set(x, z, r, 0); }

  update(w: World, dt: number, time: number) {
    this.time = time; this.s0.value = Math.floor(w.car.s / 4) * 4;
    for (const k of this.imp) k.w += dt;
    const M = alvos(w); this.mark.forEach((k, i) => { const m = M[i]; if (!m) { k.w = 0; return; } const f = w.track.world(m.s, m.n); k.set(f.x, f.z, m.r, Math.max(.001, m.p)); });
    const Q = w.falls.filter(f => f.t0 >= 0 && !f.slammed && f.s > w.car.s - 20); this.queda.forEach((k, i) => { const f = Q[i]; if (f) k.set(f.s, clamp((w.time - f.t0) / (FALL.wait + FALL.time), .001, 1), f.side, 0); else k.y = 0; });
    // apaga a faixa que acaba de entrar na janela e carimba as rodas
    const lead = Math.floor((w.car.s + 96) * 4); if (Number.isNaN(this.lastRow)) this.lastRow = lead;
    for (let q = Math.max(this.lastRow, lead - TS); q < lead; q++) { const c = ((q % TS) + TS) % TS; for (let j = 0; j < TN; j++) this.trail[j * TS + c] = -99; }
    this.lastRow = lead;
    const c = w.car, cs = Math.cos(c.psi), sn = Math.sin(c.psi);
    for (const q of c.wheels) if (!q.air) this.stamp(c.s + q.y * cs - q.x * sn, c.n + q.y * sn + q.x * cs, c.u * dt);
    for (const o of w.traffic) if (!o.wreck && o.s > c.s - 25 && o.s < c.s + 90) for (const k of [-.85, .85]) this.stamp(o.s - 1.5, o.n + k, o.v * dt);
    this.tex.needsUpdate = true;
  }
  private stamp(s: number, n: number, len: number) {
    for (let q = Math.floor((s - len) * 4); q <= Math.floor(s * 4); q++) for (const d of [0, .2]) { const j = Math.floor((n - T0 + d) * 5); if (j >= 0 && j < TN) this.trail[j * TS + ((q % TS) + TS) % TS] = this.time; }
  }
}
