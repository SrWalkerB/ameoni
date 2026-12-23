import * as THREE from 'three';
import { hash, rng } from '../sim/math';
import type { World } from '../sim/world';
import { G, mat } from './shared';

/** Tipos na ordem usada pelo shader. Eixos: distância do centro para a frente; bitola: meia distância entre os centros dos pneus. */
const KINDS = ['seda', 'taxi', 'kei', 'furgao', 'caminhao', 'onibus'] as const;
interface Spec { wheel: string; r: number; tr: number; ax: number[]; half: [number, number, number]; pivot: number; far: number }
const SPEC: Record<string, Spec> = {
  seda: { wheel: 'roda_liga', r: .325, tr: .80, ax: [1.36, -1.30], half: [.92, 1.4, 2.3], pivot: .8, far: 75 },
  taxi: { wheel: 'roda_aco', r: .325, tr: .80, ax: [1.36, -1.30], half: [.92, 1.4, 2.3], pivot: .8, far: 75 },
  kei: { wheel: 'roda_kei', r: .275, tr: .655, ax: [1.06, -1.05], half: [.75, 1.7, 1.7], pivot: .8, far: 75 },
  furgao: { wheel: 'roda_van', r: .35, tr: .825, ax: [1.56, -1.52], half: [.97, 2.0, 2.5], pivot: .9, far: 80 },
  caminhao: { wheel: 'roda_cam', r: .5, tr: 1.04, ax: [4.10, -3.05, -4.22], half: [1.22, 3.6, 5.4], pivot: 1.7, far: 110 },
  onibus: { wheel: 'roda_cam', r: .5, tr: 1.05, ax: [3.55, -2.75], half: [1.25, 3.0, 5.6], pivot: 1.7, far: 110 },
};

/** Instâncias de uma peça: matriz mais dois vec4, `iA` = (semente, dano, luz, tipo) e `iB` = (freio, pisca, vidro quebrado, livre). */
class Batch {
  readonly mesh: THREE.InstancedMesh; private a: THREE.InstancedBufferAttribute; private b: THREE.InstancedBufferAttribute; private n = 0;
  constructor(geo: THREE.BufferGeometry, m: THREE.Material, private cap: number) {
    const g = geo.clone(); this.a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    g.setAttribute('iA', this.a); g.setAttribute('iB', this.b); this.mesh = new THREE.InstancedMesh(g, m, cap); this.mesh.frustumCulled = false;
    for (const x of [this.a, this.b, this.mesh.instanceMatrix]) x.setUsage(THREE.DynamicDrawUsage); this.mesh.count = 0; this.mesh.visible = false;
  }
  begin() { this.n = 0; }
  add(m: THREE.Matrix4, a: THREE.Vector4, b: THREE.Vector4) { if (this.n >= this.cap) return; this.mesh.setMatrixAt(this.n, m); a.toArray(this.a.array, this.n * 4); b.toArray(this.b.array, this.n * 4); this.n++; }
  end() { this.mesh.count = this.n; this.mesh.visible = this.n > 0; if (this.n) { this.a.needsUpdate = this.b.needsUpdate = this.mesh.instanceMatrix.needsUpdate = true; } }
}

// --- atlas de pinturas, placas e letreiros (empresas inventadas) ---------------------------------
const S = 2048, JP = '"Dela Gothic One"', LA = '"Chakra Petch"';
const BOX: [string, string, string, string][] = [['雨宿運送', 'AMAYADO', '#123a8c', '#e8b21a'], ['夜光冷凍', 'YAKO FRIO 24H', '#0d6a78', '#f2f0e4'], ['北町急便', 'KITAMACHI', '#b3201c', '#f4efe2'], ['銀河引越', 'MUDANÇAS GINGA', '#3a2470', '#ff8a2a']];
const BUS = ['72 港湾通', 'N9 終点雨町', '31 電脳街', '08 東洋街', '55 銀河前', '回送'], TOP = ['安全第一', '雨宿丸', '夜走り', '北風号'], TAXI = ['TAXI', 'タクシー', '夜光'];
const VAN: [string, string][] = [['工房 KURO', 'elétrica e som'], ['花屋 アオイ', 'flores à noite'], ['電脳部品', 'peças e reparos'], ['PASTEL 88', 'entregas']], BACK = ['安全運転', '急がば回れ', '追越注意', 'MANTENHA DISTÂNCIA'];

function drawAtlas(c: CanvasRenderingContext2D) {
  c.clearRect(0, 0, S, S); c.textAlign = 'center'; c.textBaseline = 'middle'; const R = rng(11);
  const text = (t: string, x: number, y: number, w: number, px: number, col: string, stroke = '') => { const f = (p: number) => { c.font = /[^\x00-\xff]/.test(t) ? `400 ${p}px ${JP}` : `700 ${p}px ${LA}`; }; f(px); f(px * Math.min(1, w / c.measureText(t).width)); if (stroke) { c.lineJoin = 'round'; c.lineWidth = px * .14; c.strokeStyle = stroke; c.strokeText(t, x, y); } c.fillStyle = col; c.fillText(t, x, y); };
  const area = (x: number, y: number, w: number, h: number, col: string, fn: () => void) => { c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.fillStyle = col; c.fillRect(x, y, w, h); fn(); c.restore(); };
  BOX.forEach(([a, b, k, q], i) => { const x = (i % 2) * 1024, y = Math.floor(i / 2) * 445, w = 1024, h = 445; area(x, y, w, h, i === 1 ? q : '#e9e6da', () => {
    c.fillStyle = k; if (i === 0) { c.beginPath(); c.moveTo(x, y + 300); c.bezierCurveTo(x + 340, y + 200, x + 620, y + 440, x + w, y + 270); c.lineTo(x + w, y + h); c.lineTo(x, y + h); c.fill(); c.fillStyle = q; c.beginPath(); c.arc(x + 160, y + 160, 96, 0, 7); c.fill(); c.strokeStyle = k; c.lineWidth = 15; for (let j = 0; j < 4; j++) { c.beginPath(); c.moveTo(x + 104 + j * 40, y + 110); c.lineTo(x + 84 + j * 40, y + 212); c.stroke(); } text(a, x + 620, y + 160, 660, 172, k); text(b, x + 640, y + 385, 480, 74, '#fff'); }
    if (i === 1) { c.fillRect(x, y, w, 58); c.fillRect(x, y + h - 58, w, 58); c.lineWidth = 17; c.strokeStyle = k; for (let j = 0; j < 3; j++) { c.save(); c.translate(x + 176, y + 222); c.rotate(j * Math.PI / 3); c.beginPath(); c.moveTo(0, -106); c.lineTo(0, 106); for (const s of [-1, 1]) for (const e of [-1, 1]) { c.moveTo(0, s * 62); c.lineTo(e * 34, s * 98); } c.stroke(); c.restore(); } text(a, x + 650, y + 185, 640, 168, k); text(b, x + 650, y + 328, 560, 70, '#c22a22'); }
    if (i === 2) { c.fillRect(x, y + 118, w, 210); for (let j = 0; j < 9; j++) { c.beginPath(); c.moveTo(x + 30 + j * 26, y + 118); c.lineTo(x + 46 + j * 26, y + 118); c.lineTo(x - 30 + j * 26, y + 328); c.lineTo(x - 46 + j * 26, y + 328); c.fillStyle = q; c.fill(); } text(a, x + 610, y + 226, 700, 174, '#fff'); text(b, x + 610, y + 388, 600, 80, k); text('翌朝お届け', x + 610, y + 60, 600, 70, '#22242a'); }
    if (i === 3) { c.fillRect(x, y, w, h); c.strokeStyle = q; c.lineWidth = 10; for (let j = 0; j < 7; j++) { c.globalAlpha = 1 - j * .12; c.beginPath(); c.ellipse(x + 200, y + 222, 60 + j * 34, 22 + j * 15, -.45, 0, 7); c.stroke(); } c.globalAlpha = 1; for (let j = 0; j < 90; j++) { c.fillStyle = '#fff'; const z = 1 + R() * 3; c.fillRect(x + R() * w, y + R() * h, z, z); } c.fillStyle = q; c.beginPath(); c.arc(x + 200, y + 222, 44, 0, 7); c.fill(); text(a, x + 690, y + 185, 600, 160, '#fff', '#1a0f38'); text(b, x + 690, y + 330, 560, 74, q); }
  }); });
  BUS.forEach((t, i) => { const x = (i % 3) * 682, y = 896 + Math.floor(i / 3) * 128; area(x, y, 680, 120, '#0a0806', () => { text(t, x + 340, y + 66, 640, 98, '#ffb52e'); c.globalAlpha = .5; c.fillStyle = '#000'; for (let q = 0; q < 680; q += 7) c.fillRect(x + q, y, 2, 120); for (let q = 0; q < 120; q += 7) c.fillRect(x, y + q, 680, 2); }); });
  TOP.forEach((t, i) => area(i * 512, 1152, 512, 73, ['#f6ead0', '#1b3f9a', '#b3201c', '#f2c12e'][i], () => text(t, i * 512 + 256, 1192, 460, 60, ['#b3201c', '#fff', '#ffe9a8', '#18181c'][i])));
  TAXI.forEach((t, i) => area(i * 341, 1240, 340, 97, ['#fff2cf', '#ffd98a', '#d8f3ff'][i], () => text(t, i * 341 + 170, 1292, 290, 76, ['#1a1a1a', '#a3170f', '#0c3a78'][i])));
  VAN.forEach(([a, b], i) => { text(a, i * 512 + 256, 1412, 490, 104, '#fff'); text(b, i * 512 + 256, 1498, 420, 44, '#fff'); });
  for (let i = 0; i < 16; i++) { const x = (i % 8) * 256, y = 1536 + Math.floor(i / 8) * 128, yel = i % 4 === 1, gr = i % 4 === 3; area(x, y, 256, 128, yel ? '#e2b71c' : gr ? '#1d5a38' : '#dfe0d6', () => { const k = yel ? '#151515' : gr ? '#eef0e2' : '#1c4a30'; text(['雨', '夜', '港', '銀', '北', '東', '光', '町'][i % 8] + ' ' + (300 + Math.floor(R() * 640)), x + 128, y + 30, 170, 38, k); text(`${String(Math.floor(R() * 90) + 10)}-${String(Math.floor(R() * 90) + 10)}`, x + 144, y + 86, 190, 86, k); text('ゆよらり'[i % 4], x + 26, y + 84, 30, 30, k); }); }
  BACK.forEach((t, i) => text(t, i * 512 + 256, 1856, 470, 96, '#fff'));
}
function atlas() {
  const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d')!; drawAtlas(c);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter;
  const all = [...BOX.flat(), ...BUS, ...TOP, ...TAXI, ...VAN.flat(), ...BACK, '翌朝お届け雨夜港銀北東光町ゆよらり0123456789-'].join('');
  void Promise.all([document.fonts.load(`400 80px ${JP}`, all), document.fonts.load(`700 80px ${LA}`, all)]).then(() => { drawAtlas(c); t.needsUpdate = true; }, () => {});
  return t;
}

/** Amassado: dois golpes, teto afundado e vincos. Usado na lataria e nos vidros, para continuarem juntos. */
const DENT = /* glsl */ `attribute vec4 iA,iB; const vec3 SZ[6]=vec3[6](vec3(.92,1.4,2.3),vec3(.92,1.4,2.3),vec3(.75,1.7,1.7),vec3(.97,2.,2.5),vec3(1.22,2.9,5.4),vec3(1.25,3.,5.6));
  float h1(float k){ return fract(sin(iA.x*917.+k*78.233)*43758.5453); }
  vec3 dent(vec3 p){ vec3 z=SZ[int(iA.w+.5)]; float k=iA.y, e=h1(1.)<.5?-1.:1., sd=h1(2.)<.5?-1.:1., big=min(z.z/2.3,1.5);
    vec3 a=vec3((h1(3.)-.5)*1.5*z.x,z.y*.42,e*z.z), b=vec3(sd*z.x,z.y*.40,(h1(4.)-.5)*1.3*z.z);
    float q=max(0.,1.-length((p-a)*vec3(.62,.62,.80))/(1.10*big)), r=max(0.,1.-length((p-b)*vec3(.9,.7,.62))/(1.05*big)), tp=smoothstep(z.y*.62,z.y,p.y);
    float f=abs(fract(dot(p,vec3(1.3,.8,2.1))+h1(5.))*2.-1.)-.5, g=abs(fract(dot(p,vec3(-2.3,1.9,1.4))+h1(6.))*2.-1.)-.5, m=q*1.2+r+.22*tp;
    vec3 o=p; o.z-=e*q*q*1.05*k*big; o.y+=(q*(.16+.30*f)-tp*(.10+.12*h1(7.)+.10*f))*k*step(.3,p.y); o.x-=sd*r*r*.62*k*big; o+=vec3(f*.10*-sign(p.x),g*.05,f*g*.16)*m*k; return o; }
  vec3 dentN(vec3 p,vec3 d,vec3 n){ vec3 t=normalize(cross(n,abs(n.y)>.9?vec3(1.,0.,0.):vec3(0.,1.,0.))), b=cross(n,t); return normalize(cross(dent(p+t*.05)-d,dent(p+b*.05)-d)); }`;

const VERT = /* glsl */ `attribute vec4 aM; varying vec3 vP,vN,vL,vQ; varying float vS,vAo,vE; flat varying int vId; flat varying vec4 vA,vB;
  void main(){ vId=int(aM.x+.5); vA=iA; vB=iB; vec3 q=position, n=normal; vL=position; vQ=normal; vE=aM.z/255.;
    #ifndef WHEEL
    if(iA.y>0.){ q=dent(position); n=dentN(position,q,normalize(normal)); }
    #endif
    vec4 w=instanceMatrix*vec4(q,1.); vP=w.xyz; vN=mat3(instanceMatrix)*n; vS=trackS(vP); vAo=aM.y/255.; gl_Position=projectionMatrix*viewMatrix*w; }`;

const FRAG = /* glsl */ `varying vec3 vP,vN,vL,vQ; varying float vS,vAo,vE; flat varying int vId; flat varying vec4 vA,vB; uniform sampler2D uAtl;
  float ha(float k){ return fract(sin(vA.x*517.3+k*31.7)*9137.31); }
  // recorte do atlas: origem e tamanho em pixels, f de 0 a 1 com y para cima
  vec4 at(vec2 o,vec2 z,vec2 f){ f=clamp(f,.004,.996); return texture2D(uAtl,vec2(o.x+f.x*z.x,2048.-o.y-(1.-f.y)*z.y)/2048.); }
  vec3 pal(float k){ int i=int(k*9.); return i==0?vec3(.56,.55,.51):i==1?vec3(.26,.27,.28):i==2?vec3(.010,.010,.012):i==3?vec3(.17,.010,.014):i==4?vec3(.010,.022,.085):i==5?vec3(.36,.28,.17):i==6?vec3(.012,.085,.082):i==7?vec3(.17,.105,.05):vec3(.33,.34,.35); }
  // pintura de cada tipo; y = altura, f = distância para a frente
  vec3 paint(int k,vec3 L,vec3 Q,out float met){ float y=L.y, f=-L.z, s=ha(1.), t=ha(2.); met=0.; float side=step(.5,abs(Q.x)); vec3 c;
    if(k==0){ c=pal(s); met=s>.11&&s<.22||s>.45?1.:0.; if(t>.62&&y<.592) c=mix(c,t>.8?vec3(.20,.20,.21):vec3(.02),.9); c=mix(c,t>.5?vec3(.55,.42,.18):vec3(.6),side*step(abs(y-.838),.0035)*step(.3,t)); return c; }
    if(k==1){ vec3 a=s<.36?vec3(.62,.29,.008):s<.62?vec3(.020,.16,.075):s<.82?vec3(.60,.11,.010):vec3(.012,.013,.018), b=s<.36?vec3(.012):s<.62?vec3(.60,.52,.30):s<.82?vec3(.58,.56,.50):vec3(.55,.42,.10); c=a; if(s<.82&&y>.905) c=s<.36?a:b;
      if(side>.5&&y>.655&&y<.745){ vec2 g=floor(vec2(f,y-.655)/.045); c=s<.62?mix(a,b,mod(g.x+g.y,2.)):b; } return c; }
    if(k==2){ c=s<.2?vec3(.55,.53,.47):s<.4?vec3(.14,.30,.36):s<.58?vec3(.20,.36,.25):s<.76?vec3(.42,.055,.035):s<.9?vec3(.50,.36,.14):vec3(.08,.10,.12); if(t>.35&&y>.955) c=vec3(.56,.54,.48); return c; }
    if(k==3){ c=s<.34?vec3(.54,.53,.50):s<.52?vec3(.09,.13,.19):s<.70?vec3(.45,.30,.03):s<.86?vec3(.03,.11,.10):vec3(.22,.23,.24); vec3 d=s<.34?(t<.5?vec3(.03,.10,.32):vec3(.42,.03,.02)):s>.52&&s<.70?vec3(.09,.02,.012):vec3(.55);
      if(side>.5){ if(y>.72&&y<.80) c=d; vec2 g=vec2((L.x>0.?f:-f)+(L.x>0.?.93:-.93),y-1.26)/vec2(1.14,.40); g.x+=.5; if(g.x>0.&&g.x<1.&&g.y>0.&&g.y<1.) c=mix(c,d,at(vec2(floor(t*4.)*512.,1344.),vec2(512.,183.),g).a); } return c; }
    if(k==4){ c=s<.26?vec3(.018,.06,.26):s<.5?vec3(.34,.018,.014):s<.72?vec3(.50,.49,.45):s<.88?vec3(.015,.15,.10):vec3(.42,.20,.02); if(y>1.545&&y<1.64) c=s>.5&&s<.72?vec3(.05,.12,.4):vec3(.55); return c; }
    c=vec3(.56,.52,.42); vec3 d=s<.3?vec3(.40,.025,.018):s<.55?vec3(.015,.075,.27):s<.8?vec3(.02,.18,.09):vec3(.44,.15,.01); float w=y-.14*smoothstep(-1.5,-4.6,f)*3.2; if(w<.96||w>1.02&&w<1.10||y>2.50&&y<2.86&&t>.4) c=d; return c; }
  void main(){
    if(uPass==2){ gl_FragColor=vec4(1.); return; } if(uPass==1&&vP.y<-.02) discard;
    int k=int(vA.w+.5), id=vId; float lit=vA.z, dmg=vA.y; vec3 L=vL, Q=normalize(vQ); float f=-L.z, y=L.y;
    Srf s; s.p=vP; s.v=normalize(uCam-vP); s.n=normalize(vN); s.f0=vec3(.045); s.alb=vec3(.1); s.rough=.5; vec3 em=vec3(0.); float coat=0., ao=.10+.90*vAo; float fw=max(fwidth(L.y)+fwidth(L.z)+fwidth(L.x),1e-5), near=smoothstep(.035,.008,fw);
    vec2 P2=abs(Q.y)>.6?L.xz:abs(Q.x)>.6?L.zy:L.xy; float body=0.;
    if(id==0||id==1){ float met; body=1.; s.alb=paint(k,L,Q,met); s.rough=.28; coat=1.;
      if(id==1){ s.alb=vec3(.50,.49,.46); s.rough=.35; coat=.8; if(k==4&&abs(Q.x)>.7&&y>1.22&&y<3.48){ vec2 g=vec2(((L.x>0.?f:-f)+(L.x>0.?.95:-.95))/5.2+.5,(y-1.22)/2.26); float i=floor(ha(3.)*4.); s.alb=at(vec2(mod(i,2.)*1024.,floor(i/2.)*445.),vec2(1024.,445.),g).rgb*.82; s.rough=.42; coat=.55; } if(k==3||k==2) s.alb*=.75; }
      float fk=tn(L.xz*380.+L.y*290.).r; s.f0=vec3(.045+met*(.05+.16*step(.78,fk)*near)); if(met>.5) s.alb*=.85+.3*fk*near; }
    else if(id==2){ s.alb=vec3(.016); s.rough=.55; coat=.12; body=.6; }
    else if(id==3){ s.alb=vec3(.07); s.f0=vec3(.62); s.rough=.17+.05*tn(P2*14.).r; body=.5; }
    else if(id==4){ s.alb=vec3(.012)*(.7+.6*tn(vec2(atan(L.z,L.y)*24.,length(L.yz)*160.)).r); s.rough=.62; }
    else if(id==5){ s.alb=vec3(.10); s.f0=vec3(.50); s.rough=.30; float r=length(L.yz); s.alb=mix(s.alb,vec3(.028,.024,.020),.35+.5*tn(vec2(atan(L.z,L.y)*20.,r*70.)).r); }
    else if(id==6){ s.alb=vec3(.003,.004,.005); s.rough=.05; s.f0=vec3(.07); coat=1.; if(k==5&&y>1.4&&y<2.46&&abs(Q.x)>.5){ float b=fract((f+.08)/1.5); em=vec3(1.,.86,.62)*(.20+.30*smoothstep(1.9,2.4,y))*(.5+.5*step(.22,abs(b-.5)+.5*smoothstep(1.7,2.0,y)))*lit; } }
    else if(id==7){ // refletor, lâmpada e lente canelada
      vec2 c=abs(L.xy), o, h; if(k<=1){ o=vec2(c.x>.587?.6875:.4875,.655); h=vec2(.0875,.07); } else if(k==2){ o=vec2(.52,.73); h=vec2(.09); } else if(k==3){ o=vec2(.68,.805); h=vec2(.12,.085); } else if(k==4){ o=vec2(c.x>.85?.97:.73,1.06); h=vec2(.11,.08); } else { o=vec2(c.x>.855?.96:.75,.81); h=vec2(.09); }
      vec2 g=(c-o)/h; float r=length(g*vec2(1.,.92)), fl=mix(.85,.6+.4*abs(sin(L.x*260.)),near), hot=exp(-r*r*13.), ring=exp(-pow((r-.62)/.16,2.)); s.alb=vec3(.12); s.f0=vec3(.12); s.rough=.08; coat=.8; float cell=mix(1.,.55+.45*abs(sin(L.y*190.)),near); em=vec3(1.,.90,.72)*(hot*13.*fl+ring*1.5*fl*cell+.16*fl)*lit; em+=vec3(.10,.09,.08)*fl; }
    else if(id==8){ vec2 c=fract(L.xy/.036)-.5; float g=mix(.55,exp(-dot(c,c)*8.),near), gl=1.; if(k<=1) gl=.45+.75*step(abs(abs(L.x)-.49),.055); s.alb=vec3(.14,.006,.005); s.rough=.10; coat=.9; em=vec3(1.,.030,.016)*(.8+5.5*vB.x)*(.35+1.7*g)*gl*lit; if(k==4&&f>0.) em=vec3(1.,.05,.03)*1.2*lit; }
    else if(id==9){ vec2 c=fract(L.xy/.03+L.z*20.)-.5; s.alb=vec3(.30,.10,.008); s.rough=.12; coat=.8; em=vec3(1.,.36,.03)*(k>=4&&abs(Q.x)>.6?1.3*lit:.10*lit+6.*vB.y*(.5+exp(-dot(c,c)*7.))); }
    else if(id==10){ float e=f>0.?1.:-1.; float cy=k<=1?(e>0.?.455:.745):k==2?(e>0.?.42:.80):k==3?(e>0.?.455:.96):k==4?(e>0.?.72:.77):.46; vec2 z=k>=4?vec2(.42,.21):vec2(.33,.165); float i=k==1||k==4?floor(ha(4.)*4.)*4.+(k==1?3.:1.):floor(ha(4.)*8.)*2.+(k==2?1.:0.); i=mod(i,16.); vec2 g=vec2(-e*L.x,y-cy)/z+.5; s.alb=at(vec2(mod(i,8.)*256.,1536.+floor(i/8.)*128.),vec2(256.,128.),g).rgb*.7; s.rough=.45; if(e<0.) em=s.alb*vec3(1.,.92,.75)*.55*lit; }
    else if(id==11){ float w=tn(P2*90.).r; s.alb=mix(vec3(.030,.028,.030),vec3(.055,.040,.030),ha(6.))*(.6+.8*w); if(k==5) s.alb=y>.67?mix(vec3(.02,.05,.10),vec3(.10,.03,.03),step(.5,ha(6.)))*(.6+.8*w):vec3(.03); s.rough=.9; }
    else if(id==12){ float i=hs(vec3(floor(L.x*2.2+9.),floor(f/.82+20.),floor(vA.x*999.))); s.alb=i<.2?vec3(.02,.03,.07):i<.4?vec3(.16,.14,.12):i<.6?vec3(.03):i<.8?vec3(.12,.03,.03):vec3(.05,.06,.05); if(k==2&&y>1.75) s.alb=vec3(.10,.065,.035); s.alb*=.55+.6*tn(P2*60.).r; s.rough=.9;
      float hd=k<=1?(f<-.3?1.0:1.03):k==2?1.27:k==3?1.39:k==4?1.86:y>1.98?2.13:1.69; if(k==5||L.y<hd+.34){ if(y>hd&&(k!=5||y<hd+.30)&&(k>=4||abs(abs(L.x)-.37)<.15)){ float a2=hs(vec3(floor(L.x*2.2+9.),floor(f/.82+20.),7.)); bool face=Q.z<-.12&&y<hd+.21; s.alb=face?mix(vec3(.30,.19,.13),vec3(.17,.10,.065),a2):vec3(.014,.012,.011); } } }
    else if(id==13){ // letreiros
      s.alb=vec3(.4); s.rough=.25; coat=.5; vec3 c=vec3(1.); float g=3.;
      if(k==1&&y>1.3){ float i=floor(ha(5.)*3.); float e=Q.z>0.?1.:-1.; c=vec3(1.,.82,.5); if(abs(Q.z)>.5) c=at(vec2(i*341.,1240.),vec2(340.,97.),vec2(e*L.x/.56+.5,(y-1.405)/.15)).rgb; g=2.6; }
      else if(k==1){ c=ha(7.)<.5?vec3(1.,.05,.03):vec3(.1,1.,.35); g=4.; }
      else if(k==4){ c=at(vec2(floor(ha(5.)*4.)*512.,1152.),vec2(512.,73.),vec2(-L.x/1.84+.5,(y-2.84)/.26)).rgb; g=2.4; }
      else if(k==5){ float i=floor(ha(5.)*6.); vec2 q=abs(Q.x)>.6?vec2((-f+2.135)/1.15+.5,(y-2.53)/.20):f>0.?vec2(-L.x/1.64+.5,(y-2.55)/.29):vec2(L.x/.96+.5,(y-2.53)/.24); c=at(vec2(mod(i,3.)*682.,896.+floor(i/3.)*128.),vec2(680.,120.),q).rgb; g=5.; }
      s.alb=c*.3; em=c*g*lit; }
    else if(id==14){ float w=tn(vec2(L.z*30.+L.x*26.,L.y*3.)).r; s.alb=vec3(.20,.205,.21)*(.75+.5*w); s.f0=vec3(.34); s.rough=.36+.15*w; body=.8; if(k==4&&Q.z>.7&&L.x<0.&&y>2.12&&y<2.42){ vec2 g=vec2((L.x+1.02)/.92,(y-2.12)/.26); if(g.x>0.&&g.x<1.) s.alb=mix(s.alb,vec3(.30,.02,.015),at(vec2(floor(ha(8.)*4.)*512.,1792.),vec2(512.,128.),g).a); } }
    else { s.alb=vec3(.35); s.rough=.2; coat=.5; bool on=k==4&&f>0.||k==5&&y>2.; if(on) em=vec3(1.,.93,.80)*(k==5?4.5:2.6)*lit; else if(f>0.) em=vec3(.25,1.,.55)*.9*lit; }

    // sujeira: barro embaixo, atrás das rodas e fuligem na traseira; escorridos nas laterais
    if(id<=3||id==14||id==7||id==8){ float H=k>=4?1.0:.62, up=smoothstep(.12,H*1.35,y), rr=smoothstep(.0,.10,f+(k==0||k==1?2.25:k==2?1.7:k==3?2.48:5.35)); float d=ha(9.)*.5+.5; float a=tn(vec2(L.z*30.+L.x*21.,y*24.)).r*.5+tn(vec2(L.z*92.+L.x*70.,y*80.)).g*.3; float mud=smoothstep(.62,1.10,mix(.40,a,id==1||id==3?.35:1.)+(1.-up)*.62*d+(1.-rr)*.16*d);
      float run=smoothstep(.52,.80,tn(vec2(L.z*22.+L.x*17.,y*1.3)).g)*step(abs(Q.y),.5)*.35*d; float g=max(mud,run*(id==0?.5:1.)); if(id>=7) g*=.45; vec3 dirt=vec3(.034,.030,.026); s.alb=mix(s.alb,dirt,g*.85); s.f0=mix(s.f0,vec3(.03),g*.8); s.rough=mix(s.rough,.72,g*.9); coat*=1.-g*.85; em*=1.-g*.6;
      float ru=step(.55,ha(10.))*smoothstep(.55,.9,vE+tn(P2*26.).b*.55-.25)*body*(id==0||id==14?1.:0.); s.alb=mix(s.alb,vec3(.075,.028,.012),ru*.8); s.rough=mix(s.rough,.8,ru); coat*=1.-ru; }
    // tinta raspada e lataria nua nas batidas
    if(dmg>0.&&body>0.){ float a=tn(P2*vec2(6.,95.)+tn(P2*3.).r*4.).r, b=tn(P2*4.).g*.6+tn(P2*13.).b*.4; float sc=min(1.,smoothstep(.60,.70,a)*smoothstep(.42,.60,b)+smoothstep(.70,.76,b+.12*tn(P2*60.).r))*dmg; s.alb=mix(s.alb,vec3(.075,.075,.08),sc*.85); s.f0=mix(s.f0,vec3(.30),sc*.6); s.rough=mix(s.rough,.5,sc); coat*=1.-.8*sc; s.alb*=1.-.35*dmg*smoothstep(.3,.9,b); }
    // gotas e escorridos
    #ifndef WHEEL
    if(uPass==0&&(id<=2||id==14||id==6)&&near>0.){ vec2 bd=vec2(0.), uv=P2; float bk=0.; bool top=abs(Q.y)>.6; for(int j=0;j<2;j++){ float sc=j==0?42.:88.; vec2 g=uv*sc, c=floor(g), e=fract(g)-.5; float h=hs(vec3(c,float(j)+3.)); e-=(vec2(hs(vec3(c,7.)),hs(vec3(c,8.)))-.5)*.5; if(!top) e.y*=.72; float r=length(e)/(.10+.24*h); if(h>.62&&r<1.){ bd+=e*(1.-r*r)*4.; bk=max(bk,smoothstep(1.,.7,r)); } }
      if(!top){ float cx=floor(uv.x*30.), h=hs(vec3(cx,1.,2.)), sy=fract(uv.y*1.1+uT*(.10+.35*h)+h*7.); float tr=smoothstep(.30,.0,abs(fract(uv.x*30.)-.5+.16*sin(uv.y*50.+h*9.)))*smoothstep(.0,.05,sy)*smoothstep(.45,.05,sy)*step(.66,h); bd.x+=tr*(fract(uv.x*30.)-.5)*2.5; bk=max(bk,tr); }
      bd*=near; bk*=near; vec3 n=s.n; vec3 T=normalize(cross(vec3(0.,1.,.02),n)+vec3(1e-4)), B=cross(n,T); s.n=normalize(n+(T*bd.x+B*bd.y)*.85); s.rough=mix(s.rough,.06,bk); }
    #endif
    vec3 c=shade(s,vS,ao); vec3 am=textureLod(uEnv,s.n,5.).rgb*1.3+(vec3(.045,.050,.065)+uTone*.10)*(.35+.65*sat(dot(s.n,s.v))); if(uPass!=3) c+=s.alb*ao*am;
    if(coat>0.&&uPass!=3){ vec3 n=normalize(mix(normalize(vN),s.n,.65)); float F=.045+.955*pow(1.-sat(dot(n,s.v)),5.); vec3 r=reflect(-s.v,n); c=c*(1.-F*coat)+envR(r,.07)*F*coat*(.25+.75*ao)*1.6; Srf q=s; q.n=n; q.alb=vec3(0.); q.f0=vec3(.05+F); q.rough=.13; c+=(cityLights(q,vS)+dynLights(q)*.6)*coat; }
    // luz de dentro: painel nos carros, calhas de teto no ônibus
    if(id==11||id==12||id==14||id==3){ if(k==5&&abs(L.x)<1.19&&y>.64&&y<2.9) c+=(s.alb*2.4+s.f0*.25)*vec3(1.,.92,.74)*(.35+.65*sat(Q.y*.7+.5))*ao*lit; else if(k!=5&&(id==11||id==12)){ vec3 o=vec3(.3,k<=1?.86:k==2?1.0:k==3?1.1:1.6,k<=1?-.55:k==2?-1.15:k==3?-1.75:-4.85)-L; c+=s.alb*vec3(.35,1.,.65)*.35/(.06+dot(o,o)*2.5)*lit; } }
    c+=em; gl_FragColor=vec4(fog(min(c,50.),vP),1.); }`;

const GLASS = /* glsl */ `varying vec3 vP,vN,vL,vQ; varying float vS; flat varying vec4 vA,vB;
  void main(){ if(uPass==2) discard; vec3 n=normalize(vN), v=normalize(uCam-vP), Q=normalize(vQ); int k=int(vA.w+.5); vec2 uv=abs(Q.x)>.6?vL.zy:vL.xy; vec2 bd=vec2(0.); float bk=0., fd=smoothstep(.035,.008,fwidth(uv.x)+fwidth(uv.y));
    if(uPass==0&&fd>0.){ for(int j=0;j<2;j++){ float sc=j==0?38.:80.; vec2 g=uv*sc+vec2(0.,j==0?uT*.35:0.), c=floor(g), f=fract(g)-.5; float h=hs(vec3(c,float(j)+33.)); vec2 e=f-(vec2(hs(vec3(c,7.)),hs(vec3(c,8.)))-.5)*.5; float r=length(e)/(.10+.24*h); if(h>.42&&r<1.){ bd+=e*(1.-r*r)*5.; bk=max(bk,smoothstep(1.,.6,r)); } } bd*=fd; bk*=fd; }
    // laterais temperadas esfarelam e caem; o para-brisa laminado trinca em teia
    float ck=0.; if(vB.z>0.){ float h=fract(vA.x*77.7);
      if(abs(Q.x)>.6){ float pane=hs(vec3(floor(vL.z*.9+vA.x*50.),step(0.,vL.x),floor(vA.x*999.))); if(pane<.72){ float e=tn(uv*13.+vA.x*90.).r+tn(uv*41.).g*.35; if(e>.42*(1.1-vB.z*.35)) discard; } vec2 g=uv*70., c=floor(g); float m=9., m2=9.; for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){ vec2 o=vec2(i,j); float d=length(o+vec2(hs(vec3(c+o,1.)),hs(vec3(c+o,2.)))-fract(g)); if(d<m){ m2=m; m=d; } else m2=min(m2,d); } ck=mix(.30,smoothstep(.16,.0,m2-m),fd)*.8+.12; }
      else for(int i=0;i<2;i++){ vec2 q=uv-vec2((fract(h*7.+float(i)*.37)-.5)*1.1,k>=4?1.95:k>=2?1.4:1.16+float(i)*.06); float an=atan(q.y,q.x), r=length(q); float ry=step(.955,tn(vec2(an*22.+float(i)*40.,r*1.6)).r+.05*smoothstep(.5,.0,r)), rg=smoothstep(.05,.02,abs(fract(r*13.+tn(vec2(an*8.,float(i))).r*.8)-.5)); ck=max(ck,max(ry,rg)*smoothstep(.75,.05,r)); ck=max(ck,smoothstep(.07,.02,r)); } }
    Srf s; s.p=vP; s.v=v; vec3 T=normalize(cross(vec3(0.,1.,.02),n)+vec3(1e-4)); s.n=normalize(n+(T*bd.x+cross(n,T)*bd.y)*.9); s.alb=vec3(0.); s.f0=vec3(.06); s.rough=.09; float F=.05+.95*pow(1.-sat(dot(s.n,v)),5.);
    vec3 c=envR(reflect(-v,s.n),.05)*F*1.8; Srf q=s; q.f0=vec3(.05+F); c+=cityLights(q,vS)+dynLights(q)+headLight(q); float a=k==5?.16:k==4?.34:.40+.25*fract(vA.x*13.3); a=mix(a,.10,bk); if(ck>0.){ q.alb=vec3(.42,.47,.46); c+=shade(q,vS,1.)*ck*.9; }
    a=min(1.,a+ck*.55+F*.45); float t=fogT(vP); gl_FragColor=vec4(min(c,40.)*t+hazeCol(-v)*(1.-t)*a,a); }`;

/** Luz dos faróis no asfalto molhado e o vermelho das lanternas atrás. */
const POOL = /* glsl */ `varying vec3 vP; varying vec2 vU; flat varying vec4 vA,vB; void main(){ if(uPass==1||uPass==2) discard; vec2 u=vU; float w=.7+.9*tn(vP.xz*vec2(9.,5.)).r*tn(vP.xz*.9).g; vec3 c=vec3(0.);
  if(u.y>0.) for(int i=0;i<2;i++){ float x=u.x+(i==0?.62:-.62), z=u.y; float W=.42+z*.17; c+=vec3(1.,.88,.68)*exp(-x*x/(W*W))*smoothstep(.2,2.2,z)*exp(-z*.20)*smoothstep(15.,8.,z)*.30; }
  else { float z=-u.y; c+=vec3(1.,.035,.018)*exp(-u.x*u.x*.55-z*.8)*smoothstep(0.,1.1,z)*smoothstep(4.,2.2,z)*(.085+.5*vB.x); }
  gl_FragColor=vec4(c*w*vA.z*fogT(vP),1.); }`;

/** Trânsito: seis tipos de veículo com rodas girando, versão leve ao longe, luzes, chuva, sujeira e estado de destroço. */
export class Traffic {
  readonly group = new THREE.Group();
  private near: Record<string, Batch> = {}; private glass: Record<string, Batch> = {}; private far: Record<string, Batch> = {}; private wheel: Record<string, Batch> = {}; private pool: Batch; private all: Batch[] = [];
  private speed = new Map<number, { v: number; b: number }>(); private last = 0;
  private m = new THREE.Matrix4(); private t = new THREE.Matrix4(); private e = new THREE.Euler(); private a = new THREE.Vector4(); private b = new THREE.Vector4();

  constructor(parts: Record<string, THREE.BufferGeometry>) {
    const uniforms = { uAtl: { value: atlas() } }, solid = mat({ uniforms, vert: DENT + VERT, frag: FRAG }), rim = mat({ uniforms, defines: { WHEEL: 1 }, vert: DENT + VERT, frag: FRAG });
    const own = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;
    const glass = mat({ ...own, blendDst: THREE.OneMinusSrcAlphaFactor, vert: DENT + /* glsl */ `varying vec3 vP,vN,vL,vQ; varying float vS; flat varying vec4 vA,vB; void main(){ vA=iA; vB=iB; vec3 q=position, n=normal; vL=position; vQ=normal; if(iA.y>0.){ q=dent(position); n=dentN(position,q,normalize(normal)); } vec4 w=instanceMatrix*vec4(q,1.); vP=w.xyz; vN=mat3(instanceMatrix)*n; vS=trackS(vP); gl_Position=projectionMatrix*viewMatrix*w; }`, frag: GLASS });
    const pool = mat({ ...own, blendDst: THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, vert: /* glsl */ `attribute vec4 iA,iB; varying vec3 vP; varying vec2 vU; flat varying vec4 vA,vB; void main(){ vA=iA; vB=iB; float L=iB.w; vec3 q=position; q.z=q.z>0.?q.z+L:q.z-L; vU=vec2(position.x,-position.z); vec4 w=instanceMatrix*vec4(q,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`, frag: POOL });
    const put = (n: string, m: THREE.Material, cap: number, layer = 0, order = 0) => { const b = new Batch(parts[n], m, cap); b.mesh.name = n; b.mesh.layers.set(layer); b.mesh.renderOrder = order; this.group.add(b.mesh); this.all.push(b); return b; };
    for (const k of KINDS) { if (!parts[k]) throw new Error(`transito.bin sem a peça ${k}`); this.near[k] = put(k, solid, 24); this.glass[k] = put(k + '_v', glass, 24, 1, 1); this.far[k] = put(k + '_l', solid, 48); }
    for (const n of ['roda_liga', 'roda_aco', 'roda_kei', 'roda_van', 'roda_cam']) this.wheel[n] = put(n, rim, 120);
    // duas faixas: à frente (z < 0) e atrás (z > 0); o comprimento do veículo entra em iB.w
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-4, 0, -.001, 4, 0, -.001, 4, 0, -15, -4, 0, -15, -3, 0, 4, 3, 0, 4, 3, 0, .001, -3, 0, .001], 3)); g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]); parts = { ...parts, luz: g }; this.pool = put('luz', pool, 60, 1, 0);
  }

  update(w: World) {
    const now = w.time, dt = Math.max(1e-3, Math.min(.1, now - this.last)); this.last = now; for (const b of this.all) b.begin(); const { m, t, e, a, b } = this, cam = G.uCam.value, seen = new Set<number>();
    for (const o of w.traffic) {
      const kind: string = o.kind, sp = SPEC[kind]; if (!sp) continue; const ki = KINDS.indexOf(kind as typeof KINDS[number]), k = o.wreck, h = k?.grip?.vis, f = w.track.world(h?.s ?? o.s, h?.n ?? o.n), sn = Math.sin(f.h), cs = Math.cos(f.h); seen.add(o.id);
      m.set(cs, 0, -sn, f.x, 0, 1, 0, 0, sn, 0, cs, f.z, 0, 0, 0, 1); { const dx = cam.x - f.x, dz = cam.z - f.z; if (cam.y < 4 && Math.abs(dx * cs + dz * sn) < sp.half[0] + .7 && Math.abs(dx * sn - dz * cs) < sp.half[2] + 1) continue; } // a câmera nunca fica dentro de um veículo
      const sd = this.speed.get(o.id) ?? { v: o.v, b: 0 }, brake = !k && o.v < sd.v - .8 * dt ? 1 : 0; sd.b += (brake - sd.b) * Math.min(1, dt * 9); sd.v = o.v; this.speed.set(o.id, sd);
      if (!k) this.pool.add(t.copy(m).setPosition(f.x, .05, f.z), a.set(o.color, 0, 1, ki), b.set(sd.b, 0, 0, sp.half[2]));
      if (k) { const h = sp.pivot; e.set(...k.rot); m.multiply(t.makeTranslation(0, h + k.y, 0)).multiply(t.makeRotationFromEuler(e)).multiply(t.makeTranslation(0, -h, 0)); }
      // destroço: amassa no impacto, o pisca-alerta fica ligado e as luzes falham até apagar
      const dmg = k ? Math.min(1, .35 + k.t * 5) : 0, lit = k ? (k.t < 1.6 && hash(Math.floor(k.t * 22), o.id) > k.t * .62 ? 1 : 0) : 1, haz = k && k.t > .4 && hash(o.id, 5) < .7 ? 1 : 0, blink = haz * ((now * 1.35 + o.color) % 1 < .5 ? 1 : 0);
      a.set(o.color, dmg, lit, ki); b.set(sd.b, blink, dmg, 0);
      if (Math.hypot(cam.x - f.x, cam.z - f.z) > sp.far) { this.far[kind].add(m, a, b); continue; }
      const roll = -(o.s / sp.r) % (Math.PI * 2), W = this.wheel[kind === 'seda' && hash(o.id, 3) < .4 ? 'roda_aco' : sp.wheel], body = this.t;
      for (const y of sp.ax) for (const s of [-1, 1]) W.add(new THREE.Matrix4().copy(m).multiply(body.makeTranslation(s * (sp.tr - (k ? .04 : 0)), sp.r, -y)).multiply(body.makeRotationX(roll)).multiply(body.makeRotationY(s > 0 ? 0 : Math.PI)).multiply(body.makeRotationZ(k ? (hash(o.id, y * 9 + s) - .5) * .5 : 0)), a, b);
      if (!k) m.multiply(t.makeTranslation(0, .007 * Math.sin(now * 8.3 + o.id) + .005 * Math.sin(now * 13.7 + o.id * 2), 0)).multiply(t.makeRotationX(sd.b * .012 + .002 * Math.sin(now * 6.1 + o.id)));
      this.near[kind].add(m, a, b); this.glass[kind].add(m, a, b);
    }
    for (const id of this.speed.keys()) if (!seen.has(id)) this.speed.delete(id);
    for (const x of this.all) x.end();
  }
}
