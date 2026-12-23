import * as THREE from 'three';
import { hash, lerp, noise1, rng } from '../sim/math';
import { ROAD } from '../sim/track';
import { FALL, fallSide, plaza, TERRACE, terraceSide, type World } from '../sim/world';
import { leve, partilha } from './model';
import { AIR_LIGHTS, CAMADA, G, mat } from './shared';
import { NEON, type Sign } from './signs';

/** Tabelas de material por id: [r, g, b, rugosidade] e [emissivo r, g, b, metal]. */
export type Table = [number, number, number, number, number, number, number, number][];
export const table = (t: Table) => ({
  uMA: { value: Array.from({ length: 16 }, (_, i) => new THREE.Vector4(...((t[i] ?? [.1, .1, .1, .6]).slice(0, 4) as [number, number, number, number]))) },
  uMB: { value: Array.from({ length: 16 }, (_, i) => new THREE.Vector4(...((t[i] ?? [0, 0, 0, 0, 0, 0, 0, 0]).slice(4, 8) as [number, number, number, number]))) },
});
export const CITY_TABLE: Table = [
  [.085, .092, .11, .55, 0, 0, 0, 0], [.13, .13, .14, .62, 0, 0, 0, 0], [.10, .11, .12, .38, 0, 0, 0, .7], [.02, .02, .024, .6, 0, 0, 0, 0],
  [.1, .1, .1, .4, 7, 7, 7, 0], [.1, .1, .1, .4, 7, 7, 7, 0], [.1, .1, .1, .3, 0, 0, 0, 0], [.02, .03, .045, .10, 0, 0, 0, .3],
  [.2, .2, .2, .4, 16, 12.5, 8.5, 0], [.2, .1, .1, .4, 12, .7, .4, 0], [.01, .01, .01, .7, 0, 0, 0, 0], [.35, .36, .40, .30, 0, 0, 0, 0],
  [.004, .005, .008, .05, 0, 0, 0, .3], [.2, .01, .01, .3, 9, .35, .2, 0], [.3, .3, .3, .3, 9, 8.6, 7.5, 0], [.012, .012, .013, .75, 0, 0, 0, 0],
];

const VERT = /* glsl */ `
attribute vec4 aM,iA,iK; varying vec3 vP,vN,vL,vV,vQ; varying float vS,vAo; flat varying int vId; flat varying vec4 vI,vCut;
void main(){
  vec4 w=instanceMatrix*vec4(position,1.); vP=w.xyz; mat3 m=mat3(instanceMatrix); vec3 k=vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
  vN=m*(normal/k); vL=position; vQ=normal; vV=((w.xyz-uCam)*m)/k; vS=trackS(vP); vAo=aM.y/255.; vId=int(aM.x+.5); vI=iA; vCut=iK;
  gl_Position=projectionMatrix*viewMatrix*w;
}`;
const FRAG = /* glsl */ `
varying vec3 vP,vN,vL,vV,vQ; varying float vS,vAo; flat varying int vId; flat varying vec4 vI,vCut;
uniform vec4 uBite[12];
uniform vec4 uMA[16],uMB[16]; uniform vec3 uPal[8]; uniform float uHeat;
vec3 pal(float h){ return uPal[int(mod(floor(h*8.),8.))]; }
#ifdef CITY
// sala atrás do vidro: interseção do raio com uma caixa, sem geometria
vec3 room(vec2 f,vec2 cs,vec3 d,float sd,vec3 tint){
  float D=cs.x*(1.+hs(vec3(sd,3.,1.))); vec3 p=vec3(f*cs,0.); d.z=max(d.z,.02); vec3 t=(step(0.,d)*vec3(cs,D)-p)/(d+1e-5); float m=min(t.x,min(t.y,t.z)); vec3 q=p+d*m; float dz=q.z/D;
  vec3 wall=mix(vec3(.62,.55,.48),tint,.45+.4*hs(vec3(sd,5.,2.))); vec3 c=wall*(.30+.7*exp(-dz*1.1));
  if(m==t.y&&d.y>0.){ float a=smoothstep(.5,.42,abs(q.x/cs.x-.5)); c=wall*.7+vec3(2.6)*a*step(fract(q.z*.55),.32); }
  if(m==t.y&&d.y<=0.) c*=.30;
  float bx=hs(vec3(floor(q.x*1.4),sd,9.))*cs.y*.62; if(m==t.z&&q.y<bx) c*=.12+.25*hs(vec3(floor(q.x*1.4),floor(q.y*3.),sd));
  float fig=smoothstep(.30,.24,length((vec2(f.x*cs.x+d.x*1.2,f.y*cs.y+d.y*1.2)-vec2(cs.x*(.25+.5*hs(vec3(sd,8.,8.))),1.15))*vec2(1.,.36))); if(hs(vec3(sd,2.,7.))>.62) c*=1.-.93*fig;
  float bl=hs(vec3(sd,6.,4.)); if(bl>.55&&f.y>1.-(bl-.5)*1.5) c*=.18+.2*step(.35,fract(f.y*cs.y*9.)); 
  return c;
}
void facade(inout Srf s,inout vec3 em,bool curtain){
  vec3 q=vQ; bool sx=abs(q.x)>.5; if(abs(q.y)>.6) return; vec2 uv=sx?vec2(vL.z,vL.y):vec2(vL.x,vL.y);
  if(!sx&&abs(q.x)>.03) uv.x=atan(vQ.x,vQ.z)*9.2;
  float sg=sx?sign(q.x):sign(q.z); vec3 d=sx?vec3(vV.z,vV.y,-vV.x*sg):vec3(vV.x,vV.y,-vV.z*sg); d=normalize(d);
  float st=hs(vec3(vI.x*91.,1.,1.)); vec2 cs=curtain?vec2(1.5,3.25):vec2(st<.4?1.5:st<.75?3.:2.25,3.25); uv.y-=4.6;
  vec2 g=uv/cs, id=floor(g), f=fract(g); float px=max(fwidth(g.x),fwidth(g.y)); float sd=hs(vec3(id+vec2(sx?40.:0.,sg*7.),vI.x*977.));
  vec2 b=curtain?vec2(.035,.045):vec2(st<.4?.16:.10,st>.75?.24:.17); vec2 e=smoothstep(b-px,b+px,f)*smoothstep(b-px,b+px,1.-f); float win=e.x*e.y; float far=smoothstep(.35,1.1,px);
  float fl=hs(vec3(id.y,vI.x*331.,5.)); float lit=step(1.-(curtain?.24:.20)-(fl>.86?.40:0.),sd);
  vec3 warm=vec3(1.,.64,.34),cool=vec3(.66,.84,1.); float k=hs(vec3(sd*771.,vI.x*55.,2.)); vec3 tint=k<.60?mix(warm,vec3(1.,.80,.58),k*1.6):k<.955?cool:mix(cool,pal(k*70.),.7); if(!curtain) win*=1.-smoothstep(.022+px,.022-px,abs(f.x-.5))*.85; 
  vec3 r=vec3(0.); if(lit>.5){ r=uPass==0&&px<.5?room(f,cs,d,sd*4096.,tint)*tint:tint*.55; float br=hs(vec3(sd*913.,4.,4.)); r*=.16+1.25*br*br; }
  float avg=(curtain?.17:.13)*(1.-2.*b.x)*(1.-2.*b.y); vec3 fa=mix(warm,cool,.35)*.55*avg;
  em+=mix(r*win,fa,far)*1.15; float gl=mix(win,.7,far);
  // concreto: juntas, escorridos e sujeira
  float streak=tn(vec2(uv.x*9.,uv.y*.35)).r*.6+tn(vec2(uv.x*31.,uv.y*1.1)).g*.4; s.alb*=.55+.8*streak; s.rough=mix(.42+.25*streak,.06,gl); s.alb=mix(s.alb,vec3(.006,.009,.014),gl); s.f0=mix(s.f0,vec3(.07),gl);
  if(px<.4&&uPass==0){ vec2 o=tn(uv*22.).rg-.5; s.n=normalize(s.n+gl*.035*vec3(o.x,o.y,0.)); }
}
#endif
void main(){
  if(uPass==2){ gl_FragColor=vec4(1.); return; }
  #ifdef MIRROR_CLIP
  if(uPass==1&&vP.y<-.02) discard;
  #endif
  float heat=0., wound=0.;
  #ifdef CITY
  // corte irregular dos prédios que quebram e rombos abertos pelo colosso
  if(vCut.y<900.||vCut.x>0.){ float jag=(tn(floor(vL.xz*.42)*13.).r-.5)*4.+(tn(vL.xz*.9).g-.5)*2.6+(tn(vL.xz*3.1).b-.5)*.35; float a=vL.y-vCut.x-jag, b=vCut.y+jag-vL.y; if(vCut.x<=0.) a=99.; if(vCut.y>900.) b=99.; float m=min(a,b); if(m<0.) discard; wound=exp(-m*.55); heat=exp(-m*5.)*vCut.z*step(abs(vQ.y),.5); }
  if(uPass!=3) for(int i=0;i<12;i++){ vec4 k=uBite[i]; if(k.w<=0.) continue; vec3 q=vP-k.xyz; float r=fract(k.w)*20.; float d=length(q*vec3(1.,.82,1.)); if(d>r*1.9) continue; float j=tn(vec2(floor(vP.y*.8)*7.+floor((vP.x+vP.z)*.7)*3.,floor((vP.x-vP.z)*.6)*5.)).r*.62+tn(vec2(vP.x+vP.z,vP.y)*1.4).g*.30+tn(vec2(vP.x+vP.z,vP.y)*6.).b*.08; float m=d-r*(.62+.62*j); if(m<0.) discard; wound=max(wound,exp(-m*.8)); heat=max(heat,exp(-m*3.)*exp(-floor(k.w)*.35)); }
  #endif
  vec4 A=uMA[vId],B=uMB[vId]; Srf s; s.p=vP; s.n=normalize(vN); s.v=normalize(uCam-vP); if(dot(s.n,s.v)<0.&&!gl_FrontFacing) s.n=-s.n; s.alb=A.rgb; s.rough=A.a; s.f0=mix(vec3(.04),A.rgb*2.2,B.a); vec3 em=B.rgb; float ao=vAo;
  #ifdef CITY
  if(vId==0) facade(s,em,false); else if(vId==7) facade(s,em,true);
  else if(vId==4||vId==5){ float h=vId==4?vI.y:vI.z; em*=pal(h); float fk=hs(vec3(vI.x*771.,3.,3.)); if(fk>.86) em*=.25+.75*step(.35,tn(vec2(uT*31.+fk*400.,9.)).r); }
  else if(vId==6){ // vitrine
    vec2 cs=vec2(3.6,3.4), g=vec2(vL.x,vL.y-.3)/cs; float c=floor(g.x), sd=hs(vec3(c,vI.x*313.,1.)); vec2 f=vec2(fract(g.x),clamp(g.y,0.,1.)); vec3 t=sd<.62?mix(vec3(1.,.70,.42),vec3(1.,.86,.68),sd*1.5):sd<.93?vec3(.78,.90,1.):mix(vec3(1.),pal(sd*90.),.75);
    vec3 d=normalize(vec3(vV.xy,max(-vV.z,.03))); float D=4.2; vec3 p=vec3(f*cs,0.), k=(step(0.,d)*vec3(cs,D)-p)/(d+1e-5); float m=min(k.x,min(k.y,k.z)); vec3 q=p+d*m; bool back_=m==k.z, side_=m==k.x; vec3 col=vec3(.50)*t*(.35+.65*q.y/cs.y);
    if(back_||side_){ vec2 w=back_?q.xy:q.zy; vec2 h=w*vec2(3.4,2.1), id=floor(h), fr=fract(h); float o=hs(vec3(id,sd*999.)); vec3 it=.5+.5*cos(6.28*(vec3(0.,.33,.67)+hs(vec3(id,sd*555.)))); float inb=step(.10,fr.x)*step(fr.x,.90)*step(fr.y,.30+.55*o)*step(w.y,2.5); it=mix(vec3(dot(it,vec3(.333))),it,.38)*(.35+.8*o); col=mix(col,it*t,inb*.85)*(1.-.65*step(.92,fr.y)); col*=.6+.7*smoothstep(3.4,1.4,cs.y-w.y+1.4); }
    else if(d.y>0.) col=t*(.5+3.4*step(abs(fract(q.x*.55)-.5),.10)); else col=t*.16;
    vec2 fg=vec2(f.x*cs.x+d.x*1.6,f.y*cs.y+d.y*1.6)-vec2(cs.x*(.2+.6*hs(vec3(sd,71.,3.))),0.); float man=max(smoothstep(.30,.26,length((fg-vec2(0.,.75))*vec2(1.,.38))),smoothstep(.15,.12,length(fg-vec2(0.,1.62)))); col*=1.-.94*man*step(.35,hs(vec3(sd,33.,2.)));
    float shut=step(.80,hs(vec3(c,vI.x*77.,9.))); em=col*(.55+.9*hs(vec3(c,vI.x*77.,4.)))*(1.-shut)*smoothstep(0.,.025,f.x)*smoothstep(1.,.975,f.x); s.rough=mix(.06,.5,shut); if(shut>.5) s.alb=vec3(.10,.105,.11)*(.55+.6*step(.5,fract(vL.y*7.))); }
  else if(vId==11) s.alb=vI.w<0.?vec3(.16,.17,.19):mix(vec3(dot(pal(vI.w),vec3(.33))),pal(vI.w),.75)*.32+.02;
  else if(vId==9) em*=.12+.88*smoothstep(.4,.6,.5+.5*sin(uT*2.6+vI.x*40.));
  if(vId==1||vId==2){ float k=tn(vL.xy*6.+vL.zz*3.).r; s.alb*=.55+.8*k; s.rough=mix(s.rough,s.rough*.55,smoothstep(.45,.75,tn(vL.xz*2.+vL.y).g)); }
  #endif
  #ifdef CITY
  if(!gl_FrontFacing&&(vId<3||vId==7||vId==11)){ // por dentro: lajes, vigas e fogo no escuro
    float fl=smoothstep(.10,.06,abs(fract((vL.y-4.6)/3.25)-.04)), bm_=step(.93,fract(vL.x*.31))+step(.95,fract(vL.z*.27)); s.alb=vec3(.045)*(.4+.9*fl+.5*bm_)*(.5+tn(vL.xy*13.).r); s.rough=.8; em=vec3(1.,.30,.06)*.35*smoothstep(.62,.8,tn(vec2(vL.x*3.,vL.y*2.-uT*2.)).r)*(.3+heat); }
  float cai=vCut.w;
  if(cai>0.){ // a torre cai acesa: a energia falha em blocos, os contornos piscam e o incêndio corre pelos andares
    if(vId==4||vId==5) em*=.35+1.5*step(.30,hs(vec3(floor(vL.y*.12),floor(uT*17.),3.)));
    else { em*=.30+1.25*step(.34,hs(vec3(floor(vL.xy*.16),floor(uT*9.)))); float an=floor((vL.y-4.6)/3.25), z=abs(vQ.x)>.5?vL.z:vL.x, q=tn(vec2(floor(z*.5)*.7+vI.x*9.,an*1.7)).r; vec2 u=vec2(z*.9,vL.y*.55-uT*2.4); float lin=tn(u).r*.6+tn(u*2.7).g*.4, on=smoothstep(.62-.14*cai,.70-.14*cai,q)*step(abs(vQ.y),.5); em+=mix(vec3(2.2,.36,.04),vec3(7.,2.5,.55),lin*lin)*smoothstep(.34,.66,lin)*on; } }
  s.alb*=1.-.80*wound; em*=1.-.92*smoothstep(.05,.5,wound); em+=.55*smoothstep(.62,.80,tn(vec2(vP.x+vP.z,vP.y)*1.9).b)*mix(vec3(1.6,.16,.02),vec3(11.,3.6,.8),heat*heat)*heat*(.25+1.2*smoothstep(.35,.8,tn(vec2(vP.x+vP.z,vP.y)*2.2+uT*.6).r));
  #endif
  if(s.n.y>.5) s.rough*=.5;
  vec3 c=shade(s,vS,ao)+em;
  #ifdef CITY
  if(cai>0.){ float nv=sat(dot(s.n,s.v)); c+=((s.alb+.035)*mix(vec3(1.5,.62,.26),vec3(.55,.72,1.15),sat(vP.y*.016))*(.55+.45*sat(s.n.y*.5+.5))+vec3(.20,.27,.42)*pow(1.-nv,2.5))*cai*(1.-.6*wound); vec3 z=fog(min(c,60.),vP); gl_FragColor=vec4(mix(z,min(c,60.),.45*cai),1.); return; } // recorta a silhueta contra o céu
  #endif
  gl_FragColor=vec4(fog(min(c,60.),vP),1.);
}`;

export function solid(tab: Table, defines: Record<string, unknown>) {
  return mat({ vert: VERT, frag: FRAG, defines, uniforms: { ...table(tab), uPal: { value: NEON.map(c => new THREE.Color(c)) }, uHeat: { value: 0 }, uBite: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) } }, side: defines.CITY ? THREE.DoubleSide : THREE.FrontSide });
}

/** Malha instanciada com os dois atributos próprios da cidade e do colosso. */
class Lote {
  readonly mesh: THREE.InstancedMesh; readonly a: THREE.InstancedBufferAttribute; readonly k: THREE.InstancedBufferAttribute; n = 0;
  constructor(geo: THREE.BufferGeometry, material: THREE.Material, cap: number, camada: number) {
    const g = partilha(geo), at = (n: string) => { const b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, b); return b; }; this.a = at('iA'); this.k = at('iK');
    this.mesh = new THREE.InstancedMesh(g, material, cap); this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.visible = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.layers.set(camada);
  }
  poe(b: Batch, i: number) { const n = this.n++, M = this.mesh.instanceMatrix.array, A = this.a.array, K = this.k.array; for (let q = 0; q < 16; q++) M[n * 16 + q] = b.M[i * 16 + q]; for (let q = 0; q < 4; q++) { A[n * 4 + q] = b.A[i * 4 + q]; K[n * 4 + q] = b.K[i * 4 + q]; } }
  fecha() { this.mesh.count = this.n; this.mesh.visible = this.n > 0; for (const b of [this.mesh.instanceMatrix, this.a, this.k]) { b.clearUpdateRanges(); b.addUpdateRange(0, this.n * b.itemSize); b.needsUpdate = this.n > 0; } }
}
/** Tamanho das células das versões leves, em metros, e a distância a partir da qual o quadro final também troca de malha. */
export interface Leveza { longe: number; reflexo: number; troca: number; fica?: (id: number) => boolean }
/** Lote de instâncias refeito quando o conteúdo muda. O quadro final recebe só o que está à vista, com menos detalhe ao longe; reflexos e sombra usam sempre a malha leve. */
export class Batch {
  readonly group = new THREE.Group(); readonly M: Float32Array; readonly A: Float32Array; readonly K: Float32Array; private n = 0; private perto: Lote; private longe: Lote; private reflexo: Lote; private raio: number; private alto: number; private baixo: number;
  constructor(geo: THREE.BufferGeometry, material: THREE.Material, readonly cap: number, private q: Leveza) {
    this.M = new Float32Array(cap * 16); this.A = new Float32Array(cap * 4); this.K = new Float32Array(cap * 4); geo.computeBoundingBox(); const b = geo.boundingBox!; this.raio = Math.hypot(Math.max(-b.min.x, b.max.x), Math.max(-b.min.z, b.max.z)); this.alto = b.max.y; this.baixo = b.min.y;
    this.perto = new Lote(geo, material, cap, CAMADA.perto); this.longe = new Lote(leve(geo, q.longe, q.fica), material, cap, CAMADA.perto); this.reflexo = new Lote(leve(geo, q.reflexo, q.fica), material, cap, CAMADA.leve); this.group.add(this.perto.mesh, this.longe.mesh, this.reflexo.mesh);
  }
  get altura() { return this.alto; }
  begin() { this.n = 0; }
  add(m: THREE.Matrix4, a = 0, b = 0, c = 0, d = -1, y0 = -1, y1 = 999, hot = 0, dark = 0) { const n = this.n; if (n >= this.cap) return; this.n++; m.toArray(this.M, n * 16); this.A.set([a, b, c, d], n * 4); this.K.set([y0, y1, hot, dark], n * 4); }
  /** Os reflexos só levam o que está a menos de `alcance` metros de (x, z). */
  end(x = 0, z = 0, alcance = 1e9) { const R = this.reflexo, M = this.M, d = (i: number) => Math.hypot(M[i * 16 + 12] - x, M[i * 16 + 14] - z), I = Math.min(alcance, 190); R.n = 0; for (let i = 0; i < this.n; i++) if (d(i) < I) R.poe(this, i); this.vizinhos = alcance > 1e8 ? 1e9 : R.n; if (alcance > I) for (let i = 0; i < this.n; i++) { const k = d(i); if (k >= I && k < alcance) R.poe(this, i); } R.fecha(); }
  private vizinhos = 1e9;
  /** Reflexo na lataria: só a vizinhança. O resto da rua volta em seguida. */
  soPerto(sim: boolean) { const m = this.reflexo.mesh; m.count = sim ? Math.min(this.vizinhos, this.reflexo.n) : this.reflexo.n; }
  /** Separa o que a câmera vê. `P`: os seis planos do cone de visão, [nx, ny, nz, d] em sequência. */
  recorta(P: Float32Array, cx: number, cy: number, cz: number) {
    const { M, perto, longe, q } = this; perto.n = longe.n = 0;
    fora: for (let i = 0; i < this.n; i++) { const o = i * 16, x = M[o + 12], y = M[o + 13], z = M[o + 14], ux = M[o + 4], uy = M[o + 5], uz = M[o + 6], e = Math.hypot(M[o], M[o + 1], M[o + 2]), r = this.raio * e;
      for (let k = 0; k < 24; k += 4) { const nx = P[k], ny = P[k + 1], nz = P[k + 2], s = nx * ux + ny * uy + nz * uz; if (nx * x + ny * y + nz * z + P[k + 3] + Math.max(s * this.alto, s * this.baixo) + r < 0) continue fora; }
      const d = Math.hypot(x - cx, (y - cy) * .3, z - cz) - r * .5; (d > q.troca ? longe : perto).poe(this, i); }
    perto.fecha(); longe.fecha();
  }
}
const CONE = new THREE.Frustum(), PV = new THREE.Matrix4();
/** Planos do cone de visão da câmera, prontos para `Batch.recorta`. */
export function cone(cam: THREE.Camera, out = new Float32Array(24)) { CONE.setFromProjectionMatrix(PV.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); CONE.planes.forEach((p, i) => out.set([p.normal.x, p.normal.y, p.normal.z, p.constant], i * 4)); return out; }

/** Prédio da beira da calçada. `t0`: instante em que começou a cair; -99 se a corrida já começa com ele no chão. */
export interface Predio { key: string; name: string; s: number; wd: number; side: number; front: number; M: THREE.Matrix4; v: [number, number, number, number]; t0?: number }
interface Light { s: number; x: number; y: number; z: number; r: number; c: THREE.Color; p: number }
const TOWERS: [string, number, number][] = [['lamina', 24, 1.1], ['escalonado', 28, 1], ['capsulas', 19, 1.2], ['cilindro', 20, .9], ['sobrado', 26, 1.5], ['balanco', 20, 1.4], ['usina', 26, .7], ['paredao', 40, .7]];
const HF = ROAD.half, CELL = 16, ROWS = 128, PER = 8, GONE = ['seda', 'furgao', 'caminhao', 'bloco', 'placa'];

/** Pose da queda em função do tempo desde o disparo. */
export function fallPose(t: number) {
  const k = Math.max(0, t - FALL.wait), q = Math.min(1, k / FALL.time), a = Math.max(0, k - FALL.time), max = 1.24;
  // o topo atrasa e a estrutura vai se partindo ainda no ar
  const b1 = -.13 * q ** 2 - (a ? .20 * (1 - Math.exp(-a * 5)) : 0), b2 = -.20 * q ** 2 - (a ? .42 * (1 - Math.exp(-a * 4)) : 0), d1 = .5 * q * q + (a ? 1.6 * (1 - Math.exp(-a * 5)) : 0);
  return { b1, b2, d1, angle: max * q ** 2.5 + (a ? .035 * Math.exp(-a * 3) * Math.sin(a * 11) + Math.min(.05, a * .012) : 0), sink: 2.2 * q + Math.min(1.5, a * .8), drop: .7 * q * q + (a ? 3.2 * (1 - Math.exp(-a * 5)) : 0) };
}

export class City {
  readonly group = new THREE.Group(); lights: Light[] = []; /** Lado sem prédios, para a página de animações: a câmera vê a rua de fora. */ corta = 0; private cortou = 0;
  private batches: Record<string, Batch> = {}; private vivos: string[] = []; private base = NaN; private bridgeKey = ''; private wait = 0; private seen = 0;
  private lc = new Float32Array(PER * 2 * ROWS * 4); private lcTex = new THREE.DataTexture(this.lc, PER * 2, ROWS, THREE.RGBAFormat, THREE.FloatType);
  private signMesh: THREE.InstancedMesh; private sA: THREE.InstancedBufferAttribute; private sB: THREE.InstancedBufferAttribute; private sn = 0;
  readonly material = solid(CITY_TABLE, { CITY: 1, MIRROR_CLIP: 1 });
  readonly air = { p: Array.from({ length: AIR_LIGHTS }, () => new THREE.Vector4()), c: Array.from({ length: AIR_LIGHTS }, () => new THREE.Vector3()) };

  constructor(parts: Record<string, THREE.BufferGeometry>, tex: THREE.Texture, private signs: Sign[]) {
    const cap: Record<string, number> = { queda: 48, torii: 12, suzuran: 190, varal: 60, maquina: 60, passarela: 160, pilar: 30, poste: 90, portico: 12, barreira: 640 };
    const luz = (id: number) => [4, 5, 8, 9, 13, 14].includes(id), vivos = Object.fromEntries(TOWERS.map(([n]) => ['cai_' + n, parts[n]])); this.vivos = ['queda', 'portao', ...Object.keys(vivos)];
    for (const [n, g] of Object.entries({ ...parts, queda: parts.lamina, ...vivos })) { if (GONE.includes(n)) continue; g.computeBoundingBox(); const alto = g.boundingBox!.max.y > 14; const b = new Batch(g, this.material, cap[n] ?? (n.startsWith('cai_') ? 64 : 80), { longe: alto ? .30 : .12, reflexo: alto ? .9 : .3, troca: alto ? 150 : 70, fica: luz }); this.batches[n] = b; this.group.add(b.group); }
    this.lcTex.minFilter = this.lcTex.magFilter = THREE.NearestFilter; G.uLC.value = this.lcTex;
    const g = new THREE.BoxGeometry(1, 1, 1), N = 420; this.sA = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); this.sB = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    g.setAttribute('iR', this.sA); g.setAttribute('iB', this.sB);
    this.signMesh = new THREE.InstancedMesh(g, mat({
      uniforms: { uTex: { value: tex } },
      vert: /* glsl */ `attribute vec4 iR,iB; varying vec2 vU; varying vec3 vP,vN; varying float vF,vS; flat varying vec4 vB;
        void main(){ vec4 w=instanceMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(instanceMatrix)*normal); vU=iR.xy+uv*iR.zw; vF=step(.5,abs(normal.z)); vB=iB; vS=trackS(vP); gl_Position=projectionMatrix*viewMatrix*w; }`,
      frag: /* glsl */ `uniform sampler2D uTex; varying vec2 vU; varying vec3 vP,vN; varying float vF,vS; flat varying vec4 vB;
        void main(){ if(uPass==2){ gl_FragColor=vec4(1.); return; } if(uPass==1&&vP.y<0.) discard; vec3 t=texture2D(uTex,vU).rgb; float k=1.; float r=vB.x;
          if(r>.80){ float q=tn(vec2(uT*(17.+r*20.),r*311.)).r; k=.18+.82*step(.36,q); } else if(r>.66) k=.75+.25*sin(uT*60.+r*90.);
          if(vB.y>.5){ float l=fract(vU.y*3.-uT*.5+r*9.); k*=.82+.35*smoothstep(.96,1.,l); }
          Srf s; s.p=vP; s.n=normalize(vN); s.v=normalize(uCam-vP); s.alb=vec3(.03)+t*.05*vF; s.f0=vec3(.05); s.rough=.25; vec3 c=shade(s,vS,1.); c+=pow(t,vec3(1.35))*vF*k*vB.z*(1.-.93*vB.w);
          gl_FragColor=vec4(fog(c,vP),1.); }`,
    }), N);
    this.signMesh.frustumCulled = false; this.group.add(this.signMesh);
  }

  private frame(w: World, s: number, n: number, y: number, mode: 'rua' | 'pista', scale = 1, yaw = 0) {
    const f = w.track.world(s, n), sn = Math.sin(f.h), cs = Math.cos(f.h), m = new THREE.Matrix4();
    // 'rua': a frente (+Z) olha para o eixo da avenida. 'pista': -Z segue o sentido do tráfego
    if (mode === 'rua') { const k = n > 0 ? -1 : 1; m.set(k * sn, 0, k * cs, f.x, 0, 1, 0, y, -k * cs, 0, k * sn, f.z, 0, 0, 0, 1); }
    else m.set(cs, 0, -sn, f.x, 0, 1, 0, y, sn, 0, cs, f.z, 0, 0, 0, 1);
    if (yaw) m.multiply(new THREE.Matrix4().makeRotationY(yaw)); if (scale !== 1) m.scale(new THREE.Vector3(scale, scale, scale));
    return m;
  }
  /** Prédio no chão: sem luz e sem letreiro. */ private mudo = false;
  private light(w: World, s: number, n: number, y: number, c: THREE.Color, p: number, r: number) { if (this.mudo) return; const f = w.track.world(s, n); this.lights.push({ s, x: f.x, y, z: f.z, r, c: c.clone().multiplyScalar(p), p }); }

  private sign(w: World, sg: Sign, s: number, n: number, y: number, h: number, mode: 'rua' | 'pista', seed: number, power = 5.5, lit = true, yaw = 0) {
    const wd = (h * sg.w) / sg.h, m = this.frame(w, s, n, y, mode, 1, yaw).multiply(new THREE.Matrix4().makeScale(wd, h, .28));
    if (this.mudo || this.sn >= this.sA.count) return; const i = this.sn++, dead = seed < .04;
    this.signMesh.setMatrixAt(i, m); this.sA.setXYZW(i, sg.u, sg.v, sg.w, sg.h); this.sB.setXYZW(i, hash(Math.floor(seed * 1e6), 2), sg.shape === 'painel' ? 1 : 0, power, dead ? 1 : 0);
    if (lit && !dead) this.light(w, s - 1.2, n - Math.sign(n) * .8, y - h * .15, sg.color, 2.2 + Math.min(4.5, wd * h * .10), 17 + Math.min(16, h));
  }

  /** Cor dominante do bairro: muda aos poucos ao longo da avenida. */
  tone(s: number, seed: number, out: THREE.Vector3) {
    const k = Math.floor(s / 700), t = Math.min(1, Math.max(0, (s / 700 - k - .7) / .3)), D = ['#2b7bff', '#ff2f86', '#19d8c8', '#ff7a2a', '#8a4dff', '#ff3a3a'];
    const a = new THREE.Color(D[Math.floor(hash(k, seed) * 6)]), b = new THREE.Color(D[Math.floor(hash(k + 1, seed) * 6)]); a.lerp(b, t); const g = (a.r + a.g + a.b) / 3; out.set(lerp(a.r, g * .9, .34), lerp(a.g, g * .95, .34), lerp(a.b, g * 1.25, .34));
  }

  /** Monta tudo o que existe entre `a` e `b`. O sorteio depende só da semente e da posição. */
  private build(w: World, a: number, b: number) {
    this.lights = []; this.sn = 0; const fim = w.meta - 46, B = this.batches, side9 = w.scars.filter(q => Math.abs(q.n) > ROAD.half - 2.7), broken = (s: number, n: number, r: number) => side9.some(q => Math.abs(q.s - s) < q.r + r && Math.abs(q.n - n) < q.r + r); for (const k in B) if (!this.vivos.includes(k)) B[k].begin(); this.frente = []; this.fogos = [];
    for (const side of [1, -1]) {
      if (side === this.corta) continue;
      // quarteirões de 120 m, cada um com seu próprio sorteio
      for (let q = Math.floor(a / 120); q * 120 < b; q++) {
        const R = rng(w.seed * 7919 + q * 31 + (side > 0 ? 0 : 977)), terraco = terraceSide(w.seed, q) === side, falls = terraco || fallSide(w.seed, q) === side, open = plaza(w.seed, q) === side, far = open ? 26 : 0; let s = q * 120 + 1;
        if (R() < .8) for (let k = 0; k < 2; k++) { const s1 = q * 120 + 14 + R() * 90, v: [number, number, number, number] = [R(), R(), R(), R()]; if (!broken(s1, side * (ROAD.walk - 1.1), .5)) B.maquina.add(this.frame(w, s1, side * (ROAD.walk + (open ? 24.6 : -1.1)), .18, 'rua'), ...v); }
        if (terraco && q * 120 + 120 < fim) { const c = q * 120 + TERRACE.at; B.poleiro.add(this.frame(w, c, side * (ROAD.walk + .4), 0, 'rua'), R(), R(), R(), R()); for (const k of [-15, 15]) this.light(w, c + k, side * (ROAD.walk - 2), 13, new THREE.Color('#ffd2a0'), 6, 40); this.light(w, c, side * (ROAD.walk + 14), 32, new THREE.Color('#8fe6ff'), 7, 46);
          for (let k = 0; k < 3; k++) this.sign(w, this.signs[30 + (q + k * 2) % 6], c + 13.4, side * (ROAD.walk + 11), TERRACE.h + 6.6 + k * 10.9, 10.6, 'pista', .5 + R() * .4, 4.2, false);
          for (let k = 0; k < 2; k++) this.sign(w, this.signs[30 + (q + 1 + k * 3) % 6], c - 15, side * (ROAD.walk + 10.9), 11.3 + k * 6.2, 5.9, 'pista', .5 + R() * .4, 3.4, false); } // telão atrás do terraço: recorta a silhueta dele
        for (let ordem = 0; ; ordem++) {
          if (s > fim) break; if (falls && s < q * 120 + 73 && s > q * 120 + 46) s = q * 120 + 73;
          const recuo = far || (terraco && s < q * 120 + 47 ? 26 : 0); let t = R() * 8.5, i = 0; while (i < 7 && (t -= TOWERS[i][2]) > 0) i++; if (recuo) i = [4, 5, 6][i % 3];
          const room = (falls && s < q * 120 + 47 ? q * 120 + 47 : (q + 1) * 120 - 1) - s; if (TOWERS[i][1] > room) { i = [2, 5, 3].find(k => TOWERS[k][1] <= room) ?? -1; if (i < 0) { if (falls && s < q * 120 + 47) { s = q * 120 + 73; continue; } break; } }
          const [name, wd] = TOWERS[i], c = s + wd / 2, front = ROAD.walk + .4 + recuo + R() * 1.4, seed = R(), hue = R(), low = ['sobrado', 'balanco', 'usina'].includes(name);
          const M = this.frame(w, c, side * front, 0, 'rua'), v: [number, number, number, number] = [seed, hue, R(), R()], key = `${q}|${side}|${ordem}`; let t0 = this.caidos.get(key); if (t0 === undefined && c > 330 && !terraco && hash(q * 17 + ordem, w.seed + 71 + side) < .11) this.caidos.set(key, t0 = -99);
          const P: Predio = { key, name, s: c, wd, side, front, M, v, t0 }; this.frente.push(P); this.mudo = t0 !== undefined; if (t0 === undefined) B[name].add(M, ...v); else this.brasas(w, P);
          this.light(w, c, side * (front - 2.2), 2.8, new THREE.Color(hue < .6 ? '#ffb066' : '#9fd0ff'), 2.1, 15);
          const blades = 1 + Math.floor(R() * 2.6);
          for (let k = 0; k < blades; k++) { const sg = this.signs[Math.floor(R() * 18)], h = 5 + R() * 8; this.sign(w, sg, s + 1 + (k + R() * .6) * wd / (blades + .4), side * (front - .5 - h * .0875 - R() * .8), 6.5 + h / 2 + R() * (low ? 5 : 16), h, 'pista', R()); }
          if (R() < .55) this.sign(w, this.signs[18 + Math.floor(R() * 12)], c + (R() - .5) * wd * .3, side * (front - .5), 6.4 + R() * 2, 2 + R() * 1.2, 'rua', R(), 5);
          if (low && R() < .8) this.sign(w, this.signs[30 + Math.floor(R() * 6)], c, side * (front + 3.4), (name === 'balanco' ? 34 : name === 'usina' ? 21 : 21) + 5.6, 9, 'pista', R(), 3.4, true, side * .5);
          else if (R() < .35) this.sign(w, this.signs[30 + Math.floor(R() * 6)], c, side * (front - .7), 20 + R() * 12, 8 + R() * 4, 'rua', R(), 3.2);
          this.mudo = false; s += wd + 1 + R() * 3;
        }
        // segunda e terceira fileiras: torres altas que fecham o horizonte
        if ((q + 1) * 120 > fim) continue;
        for (let k = 0; k < 4; k++) { const i = [0, 1, 3, 7][Math.floor(R() * 4)]; B[TOWERS[i][0]].add(this.frame(w, q * 120 + 15 + k * 30, side * (ROAD.walk + 36 + far + R() * 18), 0, 'rua', 1.15 + R() * .7), R(), R(), R(), R()); }
        for (let k = 0; k < 2; k++) { const i = [0, 1, 7][Math.floor(R() * 3)]; B[TOWERS[i][0]].add(this.frame(w, q * 120 + 30 + k * 60, side * (ROAD.walk + 104 + far + R() * 60), 0, 'rua', 2 + R() * 1.3), R(), R(), R(), R()); }
      }
      // praças: calçadão aberto com fileiras de luminárias, para ver o céu e o que cai do outro lado
      for (let q = Math.floor(a / 120); q * 120 < b; q++) if (plaza(w.seed, q) === side || terraceSide(w.seed, q) === side) for (let i = 0; i < (terraceSide(w.seed, q) === side ? 4 : 10); i++) { const s = q * 120 + 12 + Math.floor(i / 2) * 24, n = side * (ROAD.walk + (i % 2 ? 15 : 3)); if (s < a || s > b || broken(s, n, .3)) continue; B.suzuran.add(this.frame(w, s, n, .18, 'rua'), hash(q * 9 + i, 1), .8, 0, .78); if (i % 2 === (i >> 1) % 2) this.light(w, s, n, 6.2, new THREE.Color('#ffd9a8'), 4.6, 27); }
      for (let s = Math.ceil(a / 38) * 38; s < b; s += 38) { const q = s + (side > 0 ? 0 : 19); if (broken(q, side * (HF + 1.7), .3)) continue; const cool = hash(Math.floor(q / 700), 4) < .5; if (cool) { B.poste.add(this.frame(w, q, side * (HF + 2), .18, 'rua'), hash(q, 1), hash(Math.floor(q / 350), 2), 0); this.light(w, q, side * (HF - 1.6), 8.3, new THREE.Color('#c6dcff'), 4.6, 27); } else { B.suzuran.add(this.frame(w, q, side * (HF + 1.4), .18, 'rua'), hash(q, 1), .8, 0, .78); this.light(w, q, side * (HF + .8), 6.2, new THREE.Color('#ffd9a8'), 4.8, 28); } }
    }
    for (let i = Math.ceil(a / 4); i * 4 < b; i++) if (i * 4 > a + 150 && i * 4 < a + 1000) for (const side of [1, -1]) if (side !== this.corta && !broken(i * 4, side * (HF + .15), .6)) B.barreira.add(this.frame(w, i * 4, side * (HF + .15), 0, 'rua'), hash(i, side + 3), 0, noise1(i * 4 / 260, w.seed + 40) * .5 + .5);
    if (w.meta > a - 60 && w.meta < b) { B.comporta.add(this.frame(w, w.meta, 0, 0, 'pista'), .37, .20, .06, .1); for (const k of [-1, 1]) for (const d of [-9, 9]) { this.light(w, w.meta + d, k * 15, 9, new THREE.Color('#ffb26a'), 8, 40); this.light(w, w.meta + d, k * 19, 30, new THREE.Color('#7fdcff'), 6, 46); } }
    for (let k = Math.ceil(a / 52); k * 52 < b; k++) if (k * 52 < fim && hash(k, 12) < .62 && hash(Math.floor(k * 52 / 700), 4) >= .5 && k * 52 > w.col.razed && !plaza(w.seed, Math.floor((k * 52 + 9) / 120))) { B.varal.add(this.frame(w, k * 52 + 9, 0, 13.6, 'pista').scale(new THREE.Vector3(1.64, 1.1, 1)), hash(k, 13), 0, hash(Math.floor(k / 5), 14) < .5 ? .8 : .3); this.light(w, k * 52 + 9, (hash(k, 15) - .5) * 22, 11, new THREE.Color('#ff7a4a'), 2.2, 18); }
    for (let k = Math.ceil(a / 640); k * 640 < b; k++) if (k > 0 && k * 640 + 90 < fim) B.portico.add(this.frame(w, k * 640 + 90, 0, 0, 'pista').scale(new THREE.Vector3(1.46, 1.25, 1.2)), hash(k, 8), hash(k, 9), hash(k, 10));
    for (const br of w.bridges) {
      if (br.torii) { if (br.broken < 0) { B.torii.add(this.frame(w, br.s, 0, 0, 'pista', 1.5), hash(Math.floor(br.s), 1), .8, .8, .78); for (const side of [1, -1]) this.light(w, br.s - 1.4, side * 17.5, 8, new THREE.Color('#ff4a38'), 5, 30); } continue; }
      for (const side of [1, -1]) B.pilar.add(this.frame(w, br.s, side * (ROAD.walk - 2.6), .1, 'pista'), hash(Math.floor(br.s), side));
      if (br.broken >= 0) continue; const h = hash(Math.floor(br.s), 5);
      for (let k = -6; k <= 6; k++) B.passarela.add(this.frame(w, br.s, k * 4.4, 8.4, 'pista'), h, hash(Math.floor(br.s), 6), 0);
      this.sign(w, this.signs[18 + Math.floor(h * 12)], br.s - 2.3, (h - .5) * 12, 10.2, 2.9, 'pista', .3 + h * .3, 6);
    }
    for (const r of w.rubble) if (r.kind === 'rampa' && !r.land) for (const k of [-3.4, 3.4]) this.light(w, r.s + 2, r.n + k, 1.9, new THREE.Color('#ff9a2a'), 2.6, 12);
    const eu = w.track.at(w.car.s + 60); for (const k in B) if (!this.vivos.includes(k)) B[k].end(eu.x, eu.z, B[k].altura > 14 ? 460 : 230);
    this.signMesh.count = this.sn; this.signMesh.instanceMatrix.needsUpdate = true; this.sA.needsUpdate = true; this.sB.needsUpdate = true;
    // distribui as luzes em células de 16 m ao longo da pista
    this.lc.fill(0); const cells: Light[][] = Array.from({ length: ROWS }, () => []); const c0 = Math.floor(a / CELL);
    for (const l of this.lights) { const c = Math.floor(l.s / CELL); if (c >= c0 && c < c0 + ROWS) cells[((c % ROWS) + ROWS) % ROWS].push(l); }
    cells.forEach((L, row) => L.sort((x, y) => y.p * y.r - x.p * x.r).slice(0, PER).forEach((l, i) => { const o = (row * PER * 2 + i * 2) * 4; this.lc.set([l.x, l.y, l.z, l.r, l.c.r, l.c.g, l.c.b, 0], o); }));
    this.lcTex.needsUpdate = true;
  }

  update(w: World) {
    if (w !== this.mundo) { this.mundo = w; this.caidos.clear(); this.base = NaN; } const base = Math.floor(w.car.s / 40) * 40, last = w.scars.findLast(q => Math.abs(q.n) > ROAD.half - 2.7 && q.h >= .5)?.id ?? 0, key = w.bridges.map(b => (b.broken < 0 ? 1 : 0)).join('');
    if (base !== this.base || key !== this.bridgeKey || this.corta !== this.cortou || (last !== this.seen && w.time > this.wait) || this.sujo) { this.sujo = false; this.seen = last; this.wait = w.time + .22; this.base = base; this.cortou = this.corta; this.bridgeKey = key; this.build(w, base - 320, base + 1060); }
    this.tone(w.car.s, w.seed, G.uTone.value);
    const B = this.batches; for (const k of this.vivos) B[k].begin();
    if (w.meta < w.car.s + 1100) B.portao.add(this.frame(w, w.meta, 0, 15.2 * (1 - w.fecha), 'pista'), .37, .20, .06, .1);
    // prédios que tombam: base fixa, corpo girando na dobradiça e topo que se parte ao bater do outro lado
    for (const f of w.falls) {
      if (f.side === this.corta && f.t0 < 0) continue;
      const q = Math.floor(f.s / FALL.block), a = hash(q, 21), b = hash(q, 22), c = hash(q, 23), M = this.frame(w, f.s, f.side * (ROAD.walk + .9), 0, 'rua');
      if (f.t0 < 0) { B.queda.add(M, a, b, c, .3); continue; } const p = fallPose(w.time - f.t0), hot = Math.exp(-Math.max(0, w.time - f.t0 - .3) * .10); B.queda.add(M, a, b, c, .3, -1, FALL.hinge, hot); if (f.gone) continue;
      const viva = .55 + .45 * Math.min(1, Math.max(0, (w.time - f.t0 - FALL.wait) / FALL.time)), X = new THREE.Matrix4(), mid = (FALL.hinge + FALL.split) / 2, P = M.clone().multiply(X.makeTranslation(0, FALL.hinge - p.sink, 0)).multiply(X.makeRotationX(p.angle)).multiply(X.makeTranslation(0, -FALL.hinge, 0)); B.queda.add(P, a, b, c, .3, FALL.hinge, mid, hot * .7, viva);
      const joint = (y: number, drop: number, bend: number) => P.multiply(X.makeTranslation(0, y - drop, 0)).multiply(X.makeRotationX(bend)).multiply(X.makeTranslation(0, -y, 0)); joint(mid, p.d1, p.b1); B.queda.add(P, a, b, c, .3, mid, FALL.split, hot * .22, viva); joint(FALL.split, p.drop, p.b2);
      B.queda.add(P, a, b, c, .3, FALL.split, 998, hot * .18, viva);
    }
    this.desaba(w); for (const k of this.vivos) B[k].end();
  }

  private mundo: World | null = null; private sujo = false; private caidos = new Map<string, number>(); /** Prédios da beira da calçada. */ frente: Predio[] = []; /** Focos de incêndio fixos: x, y, z, largura e altura. */ fogos: number[][] = [];
  /** O prédio mais perto de `s` começa a desabar. Devolve onde ele está, para os efeitos. */
  rui(w: World, s: number, side: number) { let best: Predio | null = null, d = 26; for (const p of this.frente) if (p.side === side && p.t0 === undefined) { const k = Math.abs(p.s - s) - Math.min(12, this.batches[p.name].altura * .22); if (Math.abs(p.s - s) < 30 && k < d) { d = k; best = p; } } if (!best) return null; this.caidos.set(best.key, w.time); this.sujo = true; return { ...best, alto: this.batches[best.name].altura }; }
  /** Focos de incêndio e luz de um prédio que já caiu. */
  private brasas(w: World, p: Predio) {
    const t = w.time - (p.t0 ?? 0), h = (k: number) => hash(Math.floor(p.s * 3), k + p.side * 40); if (t < 1.6) return; const mudo = this.mudo; this.mudo = false;
    for (let i = 0; i < 4; i++) { const f = w.track.world(p.s + (h(i) - .5) * p.wd * .8, p.side * (p.front + 1 + h(i + 9) * 9)), k = .6 + h(i + 5) * .9; this.fogos.push([f.x, 1 + h(i + 3) * 4, f.z, 3.6 * k, 8.5 * k]); }
    this.light(w, p.s, p.side * (p.front - 1.5), 6, new THREE.Color('#ff6a1c'), 13, 46); this.mudo = mudo;
  }
  /** Desabamento: a base estoura, o corpo desce em três partes que se inclinam para a rua e sobra um toco em chamas. */
  private desaba(w: World) {
    const B = this.batches, X = new THREE.Matrix4(); for (const p of this.frente) {
      if (p.t0 === undefined) continue; const t = w.time - p.t0, b = B['cai_' + p.name], H = b.altura, h = (k: number) => hash(Math.floor(p.s * 3), k), toco = 5 + 5 * h(1), hot = .35 + .65 * Math.exp(-t * .08); b.add(p.M, ...p.v, -1, toco, hot, 0); const k = Math.max(0, t - .28), D = 10 * k * k; if (D > H) continue;
      const cortes = [toco, toco + (H - toco) * (.30 + .1 * h(2)), toco + (H - toco) * (.62 + .1 * h(3)), 998], treme = Math.min(1, t * 6) * .16 * Math.sin(t * 71), lado = h(4) < .5 ? 1 : -1;
      for (let i = 0; i < 3; i++) { const y = cortes[i], q = Math.min(1, k / 2.1), rx = [.02, .10, .30][i] * q * q * (1 + h(5 + i)), rz = lado * [.03, -.09, .16][i] * q * q, P = p.M.clone().multiply(X.makeTranslation(treme, y - D * [1, .95, .88][i], q * q * i * 1.6)).multiply(X.makeRotationX(rx)).multiply(X.makeRotationZ(rz)).multiply(X.makeTranslation(0, -y, 0)); b.add(P, ...p.v, y, cortes[i + 1], hot, .62 + .38 * q); }
    }
  }
  soPerto(sim: boolean) { for (const k in this.batches) this.batches[k].soPerto(sim); }
  /** Altura da torre que tomba. */ get torre() { return this.batches.queda.altura; }
  /** Refaz a rua no próximo quadro. */ renova() { this.sujo = true; }
  private planos = new Float32Array(24);
  /** Escolhe o que vai para o quadro final. Chamar com a câmera já no lugar. */
  recorta(cam: THREE.Camera) { cone(cam, this.planos); const p = cam.position; for (const k in this.batches) this.batches[k].recorta(this.planos, p.x, p.y, p.z); }

  /** Abre um rombo na fachada: posição no mundo, raio (até 19 m). A idade fica na parte inteira. */
  bite(x: number, y: number, z: number, r: number) { const U = this.material.uniforms.uBite.value as THREE.Vector4[]; U[this.nb++ % 12].set(x, y, z, Math.min(.98, r / 20)); }
  private nb = 0;
  age(dt: number) { if ((this.ageT += dt) < 1) return; this.ageT = 0; for (const b of this.material.uniforms.uBite.value as THREE.Vector4[]) if (b.w > 0 && b.w < 90) b.w += 1; }
  private ageT = 0;

  /** Escolhe as luzes que geram halo na chuva, com transição suave de entrada e saída. */
  pickAir(cam: THREE.Vector3, dir: THREE.Vector3) {
    const L: [number, Light][] = [];
    for (const l of this.lights) { const dx = l.x - cam.x, dy = l.y - cam.y, dz = l.z - cam.z, d = Math.hypot(dx, dy, dz), f = dx * dir.x + dy * dir.y + dz * dir.z; if (d > 230 || f < -14) continue; L.push([l.p * (1 - d / 230) ** 1.5 * Math.min(1, (f + 14) / 14), l]); }
    L.sort((a, b) => b[0] - a[0]); const cut = L[AIR_LIGHTS]?.[0] ?? 0;
    for (let i = 0; i < AIR_LIGHTS; i++) { const q = L[i]; if (!q) { this.air.p[i].set(0, 0, 0, 0); continue; } const k = Math.max(0, q[0] - cut) / q[1].p; this.air.p[i].set(q[1].x, q[1].y, q[1].z, q[1].r); this.air.c[i].set(q[1].c.r * k, q[1].c.g * k, q[1].c.b * k); }
  }
}
