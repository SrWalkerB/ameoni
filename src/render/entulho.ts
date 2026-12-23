import * as THREE from 'three';
import { hash } from '../sim/math';
import { RAMP, type World } from '../sim/world';
import type { Predio } from './city';
import { leve } from './model';
import { CAMADA, mat } from './shared';

/*
 * Materiais de entulho.bin: 0 concreto liso, 1 concreto quebrado, 2 azulejo, 3 ferro enferrujado, 4 chapa, 5 vidro, 6 caixilho,
 * 7 asfalto, 8 asfalto quebrado, 9 brita, 10 terra, 11 faixa pintada, 12 plástico, 13 preto, 14 tijolo, 15 reboco pintado.
 */
const FRAG = /* glsl */ `varying vec3 vP,vN,vL,vQ; varying float vS,vAo,vE; flat varying int vId; flat varying vec2 vI;
  float N3(vec3 p,vec3 w,float k){ return tn(p.zy*k).r*w.x+tn(p.xz*k+37.).r*w.y+tn(p.xy*k+71.).r*w.z; }
  // pedras irregulares: distância ao centro, relevo (0 na massa, 1 no miolo da pedra) e semente; z é o raio médio
  vec3 stones(vec3 p,float z){ p+=(vec3(tn(p.yz*2.7).r,tn(p.xz*2.7+9.).g,tn(p.xy*2.7+5.).b)-.5)*.75; vec3 c=floor(p), f=p-c; vec3 g=step(.5,f)*2.-1.; float a=9., b=9., id=0.; for(int i=0;i<8;i++){ vec3 o=vec3(i&1,(i>>1)&1,i>>2)*g, q=c+o; float h=hs(q+91.); vec3 d=o+.5+(vec3(h,fract(h*57.3),fract(h*311.7))-.5)*.75-f; float r=dot(d,d); if(r<a){ b=a; a=r; id=h; } else b=min(b,r); } a=sqrt(a); float R=z*(.55+.75*fract(id*91.7)); return vec3(a/R,smoothstep(1.,.62,a/R)*smoothstep(0.,.10,sqrt(b)-a),id); }
  vec3 bump(vec3 n,float h,float k){ vec3 x=dFdx(vP), y=dFdy(vP), a=cross(y,n), b=cross(n,x); float d=dot(x,a); vec3 g=sign(d)*(dFdx(h)*a+dFdy(h)*b); return normalize(abs(d)*n-k*g); }
  float ln(vec2 g,float w){ vec2 q=abs(fract(g-.5)-.5)/w; return 1.-sat(min(q.x,q.y)); }
  void main(){
    if(uPass==2){ gl_FragColor=vec4(1.); return; } if(uPass==1&&vP.y<-.02) discard;
    int id=vId; float seed=vI.x, dust=vI.y; vec3 L=vL+seed*vec3(37.,53.,71.), Q=normalize(vQ), w=pow(abs(Q),vec3(4.)); w/=w.x+w.y+w.z; vec2 uv=w.y>.5?vL.xz:w.x>w.z?vL.zy:vL.xy;
    Srf s; s.p=vP; s.v=normalize(uCam-vP); s.n=normalize(vN); if(dot(s.n,s.v)<0.&&id==4) s.n=-s.n; vec3 n0=s.n; s.f0=vec3(.04); s.rough=.9; vec3 c=vec3(.2), em=vec3(0.); float ao=.08+.92*vAo*vAo*(1.6-.6*vAo), h=0., amp=0., fw=length(fwidth(vL)), near=smoothstep(.030,.006,fw), mid=smoothstep(.10,.02,fw);
    float big=N3(L,w,1.7), med=N3(L,w,9.), fin=N3(L,w,46.); fin=mix(.5,fin,near); float top=smoothstep(.25,.85,n0.y), wet=smoothstep(.42,.66,big*.7+med*.3+.10*top)*(1.-dust); float met=0., coat=0.;
    if(id==0||id==15){ // face original da laje: marcas da fôrma, bolhas, escorridos e trincas finas
      vec3 k=id==15?(seed<.3?vec3(.30,.275,.22):seed<.55?vec3(.16,.205,.215):seed<.8?vec3(.33,.31,.285):vec3(.255,.145,.105)):vec3(.165,.160,.150); c=k*(.70+.45*med)*(.86+.28*fin); float seam=id==0?smoothstep(.985,1.,abs(fract(uv.y*1.6+seed)*2.-1.))*mid:0.; c*=1.-.35*seam;
      c=mix(c,k*.42,smoothstep(.50,.80,tn(vec2(uv.x*13.+seed*90.,uv.y*1.1)).g)*step(abs(Q.y),.6)*.7); float hole=smoothstep(.80,.88,N3(L,w,30.))*near; c*=1.-.6*hole; h=fin*.0022+med*.004-hole*.004-seam*.004; amp=1.;
      vec2 q=uv*1.7+(tn(uv*5.).rg-.5)*.8+(tn(uv*17.).rg-.5)*.22; float cr=9., c2=9.; for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){ vec2 g=floor(q)+vec2(i,j); float d=length(g+vec2(hs(vec3(g,3.+seed*99.)),hs(vec3(g,4.+seed*99.)))-q); if(d<cr){ c2=cr; cr=d; } else c2=min(c2,d); } float lw=.010+fw*1.6, crk=smoothstep(lw,lw*.25,c2-cr)*smoothstep(.50,.60,tn(uv*2.6+seed*40.).b)*mid*min(1.,.016/lw+.25); c*=1.-.7*crk;
      if(id==15){ float peel=smoothstep(.56,.60,N3(L,w,4.2)*.75+fin*.18+vE*.25); c=mix(c,vec3(.185,.18,.17)*(.7+.6*fin),peel); h-=peel*.0035; }
      c=mix(c,vec3(.25,.235,.21),smoothstep(.35,.9,vE)*.65); s.rough=mix(.88,.42,wet); }
    else if(id==1){ // quebra: cimento claro com as pedras do agregado
      vec3 t=stones(L*26.,.40), t2=stones(L*61.+7.,.40); float m=max(t.y*step(.25,t.z),t2.y*.6*step(.5,t2.z)*near)*mid; if(t.y<.05) t.z=t2.z; vec3 cem=vec3(.235,.218,.192)*(.52+.70*med)*(.74+.52*fin), st=mix(vec3(.12,.118,.115),vec3(.30,.25,.19),fract(t.z*7.7)); st=mix(st,vec3(.33,.32,.30),step(.90,fract(t.z*13.1))); c=mix(cem,st*(.8+.4*fin),smoothstep(.1,.5,m)*.72); h=m*.0045+fin*.005+med*.010; amp=1.; c=mix(c,vec3(.31,.295,.265),smoothstep(.45,1.,vE)*.5); s.rough=mix(.95,.5,wet); }
    else if(id==2){ // azulejo de fachada japonesa, com falhas
      vec2 g=uv/vec2(.115,.058); g.x+=mod(floor(g.y),2.)*.5; vec2 i=floor(g), f=fract(g); float k=hs(vec3(i,5.+floor(seed*77.))), e=min(min(f.x,1.-f.x)*2.,min(f.y,1.-f.y)); float gone=step(.60,tn(uv*3.4+seed*50.).r*.8+k*.22+vE*.25); vec3 q=seed<.28?vec3(.205,.092,.048):seed<.5?vec3(.34,.30,.22):seed<.72?vec3(.045,.115,.125):seed<.88?vec3(.115,.125,.14):vec3(.33,.32,.30);
      q*=.72+.55*k; float jt=mix(smoothstep(.035,.085,e),.82,1.-mid); c=mix(vec3(.13,.125,.115),q,jt); s.rough=mix(.8,.17+.2*med,jt); s.f0=vec3(.045+.02*jt); h=smoothstep(.03,.16,e)*.004; c=mix(c,vec3(.20,.19,.175)*(.6+.7*fin),gone); s.rough=mix(s.rough,.9,gone); h*=1.-gone; h+=gone*fin*.003; coat=.7*jt*(1.-gone); amp=1.; c*=.65+.6*med; }
    else if(id==3){ float r=N3(L,w,60.); c=mix(vec3(.105,.038,.014),vec3(.19,.075,.022),r)*(.65+.7*med); float rib=sin(dot(vL,vec3(210.,190.,230.))); h=rib*.0016*near; amp=1.; s.rough=.68-.25*wet; s.f0=vec3(.09); }
    else if(id==4){ float ru=smoothstep(.52,.66,N3(L,w,7.)+vE*.25), sc=step(.86,tn(uv*vec2(9.,90.)).r); vec3 k=seed<.4?vec3(.20,.21,.215):seed<.65?vec3(.05,.12,.13):seed<.85?vec3(.24,.05,.035):vec3(.30,.25,.12); c=mix(k*(.7+.5*med),vec3(.12,.045,.016),ru); met=1.-ru; s.f0=mix(vec3(.05),seed<.4?vec3(.42):vec3(.10),met); s.f0+=sc*.25*met; s.rough=mix(.75,.34,met); h=ru*fin*.003; amp=1.; }
    else if(id==5){ c=vec3(.012,.030,.027); s.f0=vec3(.08); s.rough=.04; coat=1.; float ed=smoothstep(.25,.8,vE); c=mix(c,vec3(.16,.42,.36),ed); float fr=step(.955,tn(uv*vec2(30.,4.)).r); c+=fr*.10; ao=max(ao,.5); }
    else if(id==6){ float sc=step(.84,tn(vec2(uv.x*60.,uv.y*8.)).r); c=vec3(.028,.028,.030)+sc*.10; s.f0=vec3(.20+.3*sc); s.rough=.38; c=mix(c,vec3(.20),smoothstep(.6,1.,vE)*.5); }
    else if(id==7||id==11){ vec3 t=stones(L*62.,.46); float m=t.y*near; c=mix(vec3(.020),vec3(.040+.05*fract(t.z*9.)),m*.7)*(.7+.6*med); h=(m*.0007+fin*.0005)*(1.-wet*.85); amp=1.; s.rough=mix(.72,.16,smoothstep(.46,.60,big)*(1.-dust)); s.f0=vec3(.045);
      if(id==11){ float wear=smoothstep(.40,.62,N3(L,w,5.)*.6+N3(L,w,28.)*.45); c=mix(vec3(.46,.455,.42)*(.75+.35*med),c,wear*.85); } float cr=smoothstep(.03,.0,abs(tn(uv*1.3+seed*9.).r-.5))*step(.45,big); c*=1.-.5*cr*mid; }
    else if(id==8){ vec3 t=stones(L*36.,.46); float m=t.y*mid; c=mix(vec3(.013),vec3(.05,.049,.047)+.11*step(.62,fract(t.z*9.3)),m*.75)*(.7+.6*fin); h=m*.0045+med*.008+fin*.002; amp=1.; s.rough=.66-.25*wet; }
    else if(id==9){ vec3 t=stones(L*17.,.56), t2=stones(L*41.+3.,.50); float k2=step(t.y,.04)*t2.y; if(k2>0.) t.z=t2.z; float m=max(t.y,k2*.75); c=mix(vec3(.040,.031,.022)*(.6+.8*med),mix(vec3(.13,.115,.10),vec3(.27,.23,.18),fract(t.z*8.1))*(.7+.5*fin),mix(.75,m,mid)); h=(t.y*.013+k2*.005)*mid+fin*.004+med*.006; amp=1.; ao*=mix(1.,.55+.45*m,mid); s.rough=.82-.35*wet; }
    else if(id==10){ vec3 t=stones(L*13.,.40); float m=step(.72,t.z)*t.y*mid; c=vec3(.072,.044,.024)*(.55+.9*med)*(.75+.5*fin); c=mix(c,vec3(.16,.14,.115),m); h=med*.016+fin*.006+m*.010; amp=1.; s.rough=.90-.42*wet; c*=1.-.35*wet; }
    else if(id==12){ c=vec3(.40,.375,.30)*(.72+.4*med); c=mix(c,vec3(.07,.06,.048),smoothstep(.50,.78,N3(L,w,6.)+vE*.1)*.8); s.rough=.42; coat=.25; }
    else if(id==13){ c=vec3(.012); s.rough=.6; }
    else if(id==16){ c=vec3(.3,.14,.02); em=vec3(16.,6.4,.9)*(.12+.88*step(.45,fract(uT*1.3+seed))); }
    else { c=mix(vec3(.24,.075,.042),vec3(.15,.050,.034),med)*(.75+.5*fin); c=mix(c,vec3(.27,.255,.23),smoothstep(.55,.72,N3(L,w,11.))*.75); h=fin*.004+med*.004; amp=1.; }
    if(amp>0.&&near>0.) { s.n=bump(s.n,h*near,1.); s.n=normalize(mix(n0,s.n,mix(.55,1.,near))); }
    // pó nas faces de cima logo depois da queda; a chuva lava e escurece
    float du=(id==5?.35:id==7?.5:1.)*sat(top*(.30+.55*dust)+dust*.30)*smoothstep(.25,.62,med*.6+big*.5); c=mix(c,vec3(.215,.200,.176),du*(.25+.65*dust)); s.rough=mix(s.rough,.95,du*dust); coat*=1.-dust*.7;
    if(met<.5&&id!=5) c*=1.-.40*wet; s.f0=max(s.f0,vec3(.02+.03*wet)); float low=smoothstep(.45,.0,vP.y); c=mix(c,vec3(.030,.026,.022),low*.35);
    s.alb=c; vec3 o=shade(s,vS,ao); if(uPass!=3) o+=s.alb*ao*(textureLod(uEnv,s.n,5.).rgb*1.2+(vec3(.045,.050,.065)+uTone*.10)*(.35+.65*sat(dot(s.n,s.v))));
    // lâmina de água sobre as faces molhadas
    float film=max(coat,wet*top*.75); if(film>.02&&uPass!=3){ vec3 n=normalize(mix(n0,s.n,.35)); float F=.03+.97*pow(1.-sat(dot(n,s.v)),5.); if(id==5) F=.08+.92*F; o=o*(1.-F*film)+envR(reflect(-s.v,n),.10)*F*film*ao*1.5; Srf q=s; q.n=n; q.alb=vec3(0.); q.f0=vec3(.03+F); q.rough=.15; o+=(cityLights(q,vS)+dynLights(q)*.6)*film*ao; }
    gl_FragColor=vec4(fog(min(o+em,40.),vP),1.); }`;

/**
 * Material das peças de entulho.bin para InstancedMesh comum. Atributo de instância `iS` (vec2): x = semente de 0 a 1 (cor e padrão), y = pó de 0 (lavado) a 1 (recém-caído).
 * A textura é medida em metros no espaço da peça, já com a escala da instância.
 */
export const entulhoMaterial = () => mat({
  side: THREE.DoubleSide,
  vert: /* glsl */ `attribute vec4 aM; attribute vec2 iS; varying vec3 vP,vN,vL,vQ; varying float vS,vAo,vE; flat varying int vId; flat varying vec2 vI;
    void main(){ vec4 w=instanceMatrix*vec4(position,1.); vP=w.xyz; mat3 m=mat3(instanceMatrix); vec3 k=vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2])); vN=m*(normal/k); vL=position*sqrt(k); vQ=normal; vS=trackS(vP); vAo=aM.y/255.; vE=aM.z/255.; vId=int(aM.x+.5); vI=iS; gl_Position=projectionMatrix*viewMatrix*w; }`,
  frag: FRAG,
});

/** Instâncias de uma peça de entulho com matriz, semente e pó. Serve também para as `laje0..2` de quem quiser posicionar por conta própria. */
export class RubbleBatch {
  readonly mesh: THREE.InstancedMesh; private s: THREE.InstancedBufferAttribute; private n = 0;
  constructor(geo: THREE.BufferGeometry, material: THREE.Material, private cap: number) {
    const g = geo.clone(); this.s = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2); g.setAttribute('iS', this.s); this.mesh = new THREE.InstancedMesh(g, material, cap); this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.visible = false;
    this.s.setUsage(THREE.DynamicDrawUsage); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  begin() { this.n = 0; }
  add(m: THREE.Matrix4, seed: number, dust = 0) { if (this.n >= this.cap) return; this.mesh.setMatrixAt(this.n, m); this.s.setXY(this.n++, seed, dust); }
  end() { this.mesh.count = this.n; this.mesh.visible = this.n > 0; if (this.n) this.s.needsUpdate = this.mesh.instanceMatrix.needsUpdate = true; }
}

/** Laje de viaduto caída que serve de rampa: asfalto partido por cima, concreto quebrado nas bordas, vergalhões na ponta alta e sinalizadores. -Z é o sentido da pista. */
function rampGeometry() {
  const P: number[] = [], N: number[] = [], A: number[] = [], I: number[] = [], L = RAMP.len / 2, W = RAMP.w / 2, top = (z: number) => RAMP.h * (L - z) / RAMP.len;
  const quad = (p: number[][], id: number, ao: number[], ed: number) => { const o = P.length / 3, a = new THREE.Vector3(...p[1] as [number, number, number]).sub(new THREE.Vector3(...p[0] as [number, number, number])), b = new THREE.Vector3(...p[3] as [number, number, number]).sub(new THREE.Vector3(...p[0] as [number, number, number])), n = a.cross(b).normalize(); p.forEach((v, i) => { P.push(...v); N.push(n.x, n.y, n.z); A.push(id, ao[i], ed, 0); }); I.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, id: number, tilt = 0) => { const c = (a: number, b: number, d: number) => [x + a * sx, y + b * sy + d * sz * tilt, z + d * sz]; const f = [[[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]]; for (const q of f) quad(q.map(v => c(v[0], v[1], v[2])), id, [220, 220, 220, 220], 40); };
  // contorno irregular; a ponta alta é a mais mordida
  const nx = 14, nz = 20, X = (i: number, j: number) => { const u = i / nx * 2 - 1, e = Math.abs(u) === 1 ? (hash(j, i + 5) - .3) * .42 : 0; return u * W + Math.sign(u) * e; }, Z = (i: number, j: number) => { const v = j / nz, e = j === nz ? (hash(i, 77) - .55) * .85 : j === 0 ? (hash(i, 78) - .5) * .3 : 0; return L - v * RAMP.len - e; };
  const pt = (i: number, j: number, d = 0) => { const z = Z(i, j); return [X(i, j), Math.max(d ? -.3 : .02, top(z) + (d ? -.52 - .16 * hash(i, j + 40) : .012 * (hash(i, j) - .5))), z]; };
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { quad([pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)], 7, [255, 255, 255, 255], i === 0 || i === nx - 1 || j === nz - 1 ? 90 : 0); quad([pt(i, j + 1, 1), pt(i + 1, j + 1, 1), pt(i + 1, j, 1), pt(i, j, 1)], 1, [60, 60, 60, 60], 0); }
  for (let j = 0; j < nz; j++) { quad([pt(0, j, 1), pt(0, j), pt(0, j + 1), pt(0, j + 1, 1)], 1, [90, 220, 220, 90], 200); quad([pt(nx, j + 1, 1), pt(nx, j + 1), pt(nx, j), pt(nx, j, 1)], 1, [90, 220, 220, 90], 200); }
  for (let i = 0; i < nx; i++) quad([pt(i, nz, 1), pt(i, nz), pt(i + 1, nz), pt(i + 1, nz, 1)], 1, [90, 220, 220, 90], 200);
  // faixa de borda e setas pintadas
  const paint = (p: number[][]) => quad(p.map(([x, z]) => [x, top(z) + .022, z]), 11, [255, 255, 255, 255], 0); for (const k of [-1, 1]) paint([[k * (W - .62) - .08, L - .5], [k * (W - .62) + .08, L - .5], [k * (W - .62) + .08, -L + 1], [k * (W - .62) - .08, -L + 1]]);
  for (let q = 0; q < 3; q++) { const z = 2.9 - q * 2.5; paint([[-1.7, z + .5], [0, z - .9], [0, z - 1.6], [-1.7, z - .2]]); paint([[0, z - .9], [1.7, z + .5], [1.7, z - .2], [0, z - 1.6]]); }
  for (let i = 0; i < 11; i++) { const x = -W + .5 + i * (RAMP.w - 1) / 10; box(x, RAMP.h - .26, -L - .35 * hash(i, 9), .022, .022, .55 + .3 * hash(i, 8), 3, (hash(i, 7) - .5) * .7); }
  for (const k of [-1, 1]) { box(k * (W - .25), RAMP.h + .16, -L + .9, .14, .20, .14, 13); box(k * (W - .25), RAMP.h + .46, -L + .9, .11, .12, .11, 16); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aM', new THREE.Float32BufferAttribute(A, 4)); g.setIndex(I); return g;
}

const COUNT: Record<string, number> = { bloco: 4, placa: 3, laje: 3 };

/** Escombros grandes de `w.rubble`: seguem a mão do inimigo (`held`), voam em arco (`from`) ou caem de cima; quicam uma vez e assentam. */
export class Rubble {
  readonly group = new THREE.Group(); private b: Record<string, RubbleBatch> = {}; private m = new THREE.Matrix4(); private r = new THREE.Matrix4(); private e = new THREE.Euler(); private ramp: RubbleBatch; /** Montes de concreto dos prédios caídos. */ private monte: RubbleBatch[];
  constructor(parts: Record<string, THREE.BufferGeometry>) {
    const m = entulhoMaterial(); for (const k in COUNT) for (let i = 0; i < COUNT[k]; i++) { const n = k + i; if (!parts[n]) throw new Error(`entulho.bin sem a peça ${n}`); const b = this.b[n] = new RubbleBatch(parts[n], m, 40); b.mesh.name = n; this.group.add(b.mesh); }
    this.ramp = new RubbleBatch(rampGeometry(), m, 12); this.group.add(this.ramp.mesh); this.monte = ['bloco0', 'bloco1', 'bloco2', 'laje0', 'laje1'].map(n => { const b = new RubbleBatch(leve(parts[n], .26), m, 110); this.group.add(b.mesh); return b; });
  }
  update(w: World, frente: Predio[] = []) {
    for (const b of this.monte) b.begin(); for (const p of frente) if (p.t0 !== undefined && w.time - p.t0 > .9) this.pilha(w, p); for (const b of this.monte) b.end();
    const { m, r, e } = this; for (const k in this.b) this.b[k].begin(); this.ramp.begin();
    for (const o of w.rubble) {
      if (o.kind === 'rampa') { // a laje desce inteira, quase plana, sobre os blocos que a seguram
        const t = Math.max(0, o.land - w.time), u = Math.max(0, w.time - o.land), hop = o.land && u < .34 ? 1.5 * u - 4.4 * u * u : 0, f = w.track.world(o.s, o.n), sn = Math.sin(f.h), cs = Math.cos(f.h), dust = t > 0 ? 1 : o.land ? Math.exp(-u / 6) : 0; m.set(cs, 0, -sn, f.x, 0, 1, 0, 14 * t + 11 * t * t + Math.max(0, hop), sn, 0, cs, f.z, 0, 0, 0, 1).multiply(r.makeRotationFromEuler(e.set(-t * .35, t * .5, t * .3 * (hash(o.id, 4) - .5)))); this.ramp.add(m, hash(o.id, 1), dust);
        if (t < .05) for (let i = 0; i < 5; i++) { const g = w.track.world(o.s + 3.6 - (i % 2) * 1.5, o.n + (i - 2) * 1.35), k = .42 + .16 * hash(o.id, i + 20); m.makeTranslation(g.x, k * .8, g.z).multiply(r.makeRotationY(hash(o.id, i) * 6)).multiply(r.makeRotationZ(hash(o.id, i + 9) * 2)).scale(new THREE.Vector3(k, k, k)); this.b['bloco' + i % 4].add(m, hash(o.id, i + 3), dust); } continue; }
      const kind: string = o.kind; if (!COUNT[kind]) continue;
      const t = o.held ? 0 : Math.max(0, o.land - w.time), u = Math.max(0, w.time - o.land), hop = u < .42 ? 2.6 * u - 6.2 * u * u : 0, flat = kind !== 'bloco', k = kind === 'placa' ? 1 : kind === 'laje' ? o.r / 1.35 : o.r / 1.45;
      const y0 = kind === 'placa' ? .24 : kind === 'laje' ? .24 * k : o.r * .42, air = o.from && t > 0 ? o.from : null; let s = o.s, n = o.n, y = y0 + 14 * t + 11 * t * t + Math.max(0, hop), z = t - Math.min(u, .42) * .35 + .147;
      if (o.held) { const h = o.held.vis; s = h?.s ?? o.held.s; n = h?.n ?? o.held.n; y = h?.y ?? o.held.y + 5; z = .147; }                              // na mão do inimigo
      else if (air) { const T = o.land - air.t, q = w.time - air.t, p = q / T; s = air.s + (o.s - air.s) * p; n = air.n + (o.n - air.n) * p; y = air.y + ((y0 - air.y) / T + 10.5 * T) * q - 10.5 * q * q; }   // arremesso em parábola
      if (!Number.isFinite(s + n + y + z)) continue;
      const f = w.track.world(s, n), sn = Math.sin(f.h), cs = Math.cos(f.h);
      m.set(cs, 0, -sn, f.x, 0, 1, 0, y, sn, 0, cs, f.z, 0, 0, 0, 1).multiply(r.makeRotationY(o.id * 2.4)).scale(new THREE.Vector3(k, k, k)).multiply(r.makeRotationFromEuler(e.set(z * (3 + hash(o.id, 4) * 3), 0, (flat ? .04 : .18) + z * (hash(o.id, 5) - .5) * 8)));
      this.b[kind + Math.floor(hash(o.id, 11) * COUNT[kind])].add(m, hash(o.id, 1), t > 0 || o.held ? 1 : Math.exp(-u / 6));
    }
    for (const k in this.b) this.b[k].end(); this.ramp.end();
  }
  /** Monte de lajes e blocos diante do prédio que caiu; sobe junto com a poeira. */
  private pilha(w: World, p: Predio) {
    const { m, r, e } = this, t = w.time - p.t0!, h = (i: number, k: number) => hash(Math.floor(p.s * 3) + i * 131, k + p.side), sobe = Math.min(1, (t - .9) / 1.3), dust = Math.exp(-Math.max(0, t - 2) / 9);
    for (let i = 0; i < 13; i++) { const u = h(i, 1) * 2 - 1, d = h(i, 2), k = 1.3 + 1.9 * h(i, 3) * (1 - .4 * d), n = Math.max(15.6, p.front - 6 + 13 * d), f = w.track.world(p.s + u * p.wd * .56, p.side * n), y = (.3 + 3.4 * d * (1 - Math.abs(u) * .7)) * sobe - (1 - sobe) * 3;
      m.makeTranslation(f.x, y, f.z).multiply(r.makeRotationFromEuler(e.set(h(i, 5) * 6.3, h(i, 6) * 6.3, h(i, 7) * 6.3))).scale(new THREE.Vector3(k, k, k)); this.monte[i % this.monte.length].add(m, h(i, 8), dust); }
  }
}

/** Famílias de detrito: peças, capacidade por variante e peso no sorteio. */
const FAMILY = [{ v: ['det0_0', 'det0_1', 'det0_2'], cap: 320, p: .44 }, { v: ['det1_0', 'det1_1'], cap: 170, p: .13 }, { v: ['det2_0', 'det2_1'], cap: 170, p: .13 }, { v: ['det3_0', 'det3_1'], cap: 180, p: .10 }, { v: ['det4_0', 'det4_1'], cap: 220, p: .20 }];

/** Detritos soltos, com a trajetória, o quique e o giro calculados na GPU a partir dos dados de emissão. */
export class Debris {
  readonly group = new THREE.Group(); private f: { m: THREE.Mesh; g: THREE.InstancedBufferGeometry; a: THREE.InstancedBufferAttribute[]; i: number; cap: number }[][] = [];
  constructor(parts: Record<string, THREE.BufferGeometry>) {
    const m = mat({
      side: THREE.DoubleSide,
      vert: /* glsl */ `attribute vec4 aM,iP,iV,iS; varying vec3 vP,vN,vL,vQ; varying float vS,vAo,vE; flat varying int vId; flat varying vec2 vI;
        void main(){ float t=uT-iP.w; if(t<0.||t>iV.w){ gl_Position=vec4(2.,2.,2.,0.); return; } float g=21., h=iP.y-iS.x*.3; float tl=(iV.y+sqrt(max(iV.y*iV.y+2.*g*h,0.)))/g; vec3 p=iP.xyz; float spin=t;
          if(t<tl) p+=vec3(iV.x*t,iV.y*t-g*t*t*.5,iV.z*t); else { float u=t-tl, vb=(g*tl-iV.y)*.30, tb=2.*vb/g; float m=min(u,tb+.25); p.xz+=iV.xz*(tl+m*.45); p.y=iS.x*.3+max(vb*u-g*u*u*.5,0.)*step(u,tb); spin=tl+m*.6; }
          float a=spin*iS.z, b=spin*iS.w; mat3 X=mat3(1.,0.,0.,0.,cos(a),sin(a),0.,-sin(a),cos(a)), Y=mat3(cos(b),0.,-sin(b),0.,1.,0.,sin(b),0.,cos(b)); mat3 M=X*Y; float sc=iS.x*smoothstep(iV.w,iV.w-1.,t);
          vP=p+M*(position*sc); vN=M*normal; vL=position*iS.x; vQ=normal; vS=trackS(vP); vAo=aM.y/255.; vE=aM.z/255.; vId=int(aM.x+.5); vI=vec2(iS.y,exp(-t*.45)); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
      frag: FRAG,
    });
    for (const f of FAMILY) this.f.push(f.v.map(n => {
      const src = parts[n]; if (!src) throw new Error(`entulho.bin sem a peça ${n}`); const g = new THREE.InstancedBufferGeometry(); g.setIndex(src.getIndex()); for (const k of ['position', 'normal', 'aM']) g.setAttribute(k, src.getAttribute(k));
      const a = ['iP', 'iV', 'iS'].map(k => { const b = new THREE.InstancedBufferAttribute(new Float32Array(f.cap * 4), 4); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, b); return b; }); for (let k = 0; k < f.cap; k++) a[0].array[k * 4 + 3] = -999;
      g.instanceCount = 0; const x = new THREE.Mesh(g, m); x.name = n; x.frustumCulled = false; x.visible = false; x.layers.set(CAMADA.perto); this.group.add(x); return { m: x, g, a, i: 0, cap: f.cap };
    }));
  }
  /** kind: 0 concreto, 1 vergalhão ou viga, 2 chapa ou caixilho, 3 vidro, 4 asfalto ou terra; -1 sorteia. */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, now: number, kind = -1) {
    if (kind < 0) { let r = Math.random(); kind = FAMILY.findIndex(f => (r -= f.p) < 0); if (kind < 0) kind = 0; }
    const v = this.f[kind], q = v[Math.floor(Math.random() * v.length)], i = q.i, [P, V, S] = q.a, r = () => (Math.random() - .5) * 14; q.i = (i + 1) % q.cap; q.g.instanceCount = Math.max(q.g.instanceCount, i + 1); q.m.visible = true;
    P.setXYZW(i, x, y, z, now); V.setXYZW(i, vx, vy, vz, life); S.setXYZW(i, size, Math.random(), r(), r()); for (const b of q.a) { b.addUpdateRange(i * 4, 4); b.needsUpdate = true; }
  }
}
