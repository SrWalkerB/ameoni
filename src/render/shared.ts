import * as THREE from 'three';
import type { Track } from '../sim/track';

const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4(), m4 = () => new THREE.Matrix4();
export const PASS = { main: 0, mirror: 1, depth: 2, env: 3 };
/** Camadas: 0 aparece em todas as passadas; tela, só no quadro final e no retrovisor; perto, só no quadro final; leve, só nos reflexos e na sombra. */
export const CAMADA = { tudo: 0, tela: 1, perto: 2, leve: 3 };
export const AIR_LIGHTS = 40;

/** Uniforms comuns a todos os materiais; compartilhados por referência. */
export const G = {
  uT: { value: 0 }, uPass: { value: 0 }, uCam: { value: v3() }, uFlash: { value: v4() }, /** Direção do último raio. */ uRaio: { value: new THREE.Vector3(0, .5, -1) },
  uNoi: { value: null as THREE.Texture | null }, uEnv: { value: null as THREE.Texture | null },
  uPath: { value: null as THREE.Texture | null }, uPathS: { value: 0 }, uPathZ: { value: 0 },
  uLC: { value: null as THREE.Texture | null },
  uDyn: { value: Array.from({ length: 6 }, v4) }, uDynC: { value: Array.from({ length: 6 }, v3) },
  uEyeP: { value: v3() }, uEyeC: { value: v3() }, uEyeM: { value: m4() }, uEyeSh: { value: null as THREE.Texture | null },
  uCarP: { value: v3() }, uCarD: { value: v3() }, uHeadC: { value: v3() }, uTone: { value: v3() }, uVe: { value: v4() },
};

export const COMMON = /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D;
uniform float uT,uPathS,uPathZ; uniform int uPass; uniform vec3 uCam,uTone,uRaio; uniform vec4 uFlash;
uniform sampler2D uNoi,uPath,uLC,uEyeSh; uniform samplerCube uEnv;
uniform vec4 uDyn[6]; uniform vec3 uDynC[6]; uniform vec3 uEyeP,uEyeC,uCarP,uCarD,uHeadC; uniform mat4 uEyeM; uniform vec4 uVe;
#define PI 3.14159265
float sat(float x){ return clamp(x,0.,1.); }
uint hu(uvec3 v){ v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; return v.x^(v.x>>15u); }
float hs(vec3 p){ return float(hu(uvec3(ivec3(floor(p)))))/4294967295.; }
vec4 tn(vec2 p){ return texture2D(uNoi,p/256.); }
float fbm(vec2 p){ return tn(p).r*.5+tn(p*2.03+17.).g*.25+tn(p*4.1+31.).b*.125+tn(p*8.2+7.).a*.0625+.03; }

// eixo da avenida: por distância (linha 0) e por Z (linha 1)
vec4 pathAt(float s){ float f=clamp((s-uPathS)*.5,0.,1022.); int i=int(f); return mix(texelFetch(uPath,ivec2(i,0),0),texelFetch(uPath,ivec2(i+1,0),0),fract(f)); }
vec4 pathZ(float z){ float f=clamp((uPathZ-z)/1.5,0.,1022.); int i=int(f); return mix(texelFetch(uPath,ivec2(i,1),0),texelFetch(uPath,ivec2(i+1,1),0),fract(f)); }
float trackS(vec3 p){ vec4 a=pathZ(p.z); return a.y+(p.x-a.x)*a.z; }

// névoa: brilho da cidade perto do horizonte, noite fechada no alto
vec3 hazeCol(vec3 d){
  float y=max(d.y,0.); float az=atan(d.x,-d.z);
  vec3 lo=mix(vec3(.052,.030,.085),vec3(.020,.060,.085),.5+.5*sin(az*1.7+1.)); lo=mix(lo,uTone*.10,.55);
  vec3 c=mix(vec3(.006,.008,.018),lo,exp(-y*4.6)); 
  c+=uFlash.rgb*uFlash.w*(.05+.14*exp(-y*2.));
  return c;
}
float fogT(vec3 p){ vec3 d=p-uCam; float L=length(d); float h=max((p.y+uCam.y)*.5,0.); return exp(-L*(.0014+.0016*exp(-h*.028))); }
vec3 fog(vec3 c,vec3 p){ return mix(hazeCol(normalize(p-uCam)),c,fogT(p)); }

// o que fica entre a câmera e o carro some em retícula: o jogador nunca perde o carro de vista
#ifdef FRAG_
bool tapa(vec3 p){ if(uPass!=0||uVe.w<=0.) return false; vec3 d=uVe.xyz-uCam, q=p-uCam; float t=dot(q,d)/dot(d,d); if(t>.94) return false; t=sat(t); float R=mix(.5,2.2,t), a=mix(.08,1.,smoothstep(R*.6,R*1.6+.5,length(q-d*t))); return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))>mix(1.,a,uVe.w); }
#endif

struct Srf{ vec3 p,n,v,alb,f0; float rough; };
vec3 lamp(Srf s,vec3 lp,vec3 lc,float R){
  vec3 d=lp-s.p; float d2=dot(d,d), w=1.-d2/(R*R); if(w<=0.) return vec3(0.);
  vec3 l=d*inversesqrt(d2+.01); float nl=dot(s.n,l); float i=w*w/(1.+d2*.030);
  float a=max(s.rough*s.rough,.012), a2=a*a; float nh=max(dot(s.n,normalize(l+s.v)),0.); float q=nh*nh*(a2-1.)+1.;
  float sp=min(a2/(PI*q*q),30.)*.25;
  return lc*i*(s.alb*sat(nl*.82+.18)+s.f0*sp*sat(nl*4.));
}
vec3 cityLights(Srf s,float ss){
  vec3 o=vec3(0.); int c=int(floor(ss/16.)); int n=uPass==0?8:3;
  for(int k=-1;k<=1;k++){ int row=(c+k)&127;
    for(int i=0;i<n;i++){ vec4 a=texelFetch(uLC,ivec2(i*2,row),0); if(a.w<=0.) break; o+=lamp(s,a.xyz,texelFetch(uLC,ivec2(i*2+1,row),0).rgb,a.w); } }
  return o;
}
vec3 dynLights(Srf s){ vec3 o=vec3(0.); for(int i=0;i<6;i++) if(uDyn[i].w>0.) o+=lamp(s,uDyn[i].xyz,uDynC[i],uDyn[i].w); return o; }
// holofote do colosso: cone com sombra
float eyeMask(vec3 p,bool soft){
  vec4 q=uEyeM*vec4(p,1.); if(q.w<=1.) return 0.; vec3 c=q.xyz/q.w; float r=length(c.xy); float m=smoothstep(1.,.80,r)*(.55+.45*smoothstep(.75,.2,r)); if(m<=0.) return 0.;
  vec2 uv=c.xy*.5+.5; float z=c.z*.5+.5-.0005; float sh=0.;
  if(soft){ for(int i=0;i<4;i++){ vec2 o=vec2(float(i&1),float(i>>1))-.5; sh+=step(z,texture2D(uEyeSh,uv+o*.0011).r)*.25; } } else sh=step(z,texture2D(uEyeSh,uv).r);
  return m*sh;
}
vec3 eyeLight(Srf s){
  if(uEyeC.r<=0.) return vec3(0.); vec3 d=uEyeP-s.p; float D=length(d); vec3 l=d/D; float nl=sat(dot(s.n,l)); if(nl<=0.) return vec3(0.);
  float m=eyeMask(s.p,true); if(m<=0.) return vec3(0.); float a=max(s.rough*s.rough,.03),a2=a*a,nh=max(dot(s.n,normalize(l+s.v)),0.),q=nh*nh*(a2-1.)+1.;
  return uEyeC*m*nl*(s.alb+s.f0*min(a2/(PI*q*q),12.)*.25)*900./(900.+D*D*.35);
}
// faróis do carro
float headMask(vec3 p){ vec3 d=p-uCarP; float a=dot(d,uCarD); if(a<.2) return 0.; vec3 q=d-uCarD*a; float r2=(q.x*q.x+q.z*q.z)/(a*a*.10+.25)+q.y*q.y/(a*a*.018+.12); return exp(-r2*1.3)*smoothstep(.2,3.,a)/(1.+a*a*.0011); }
vec3 headLight(Srf s){ float m=headMask(s.p); if(m<.002) return vec3(0.); vec3 l=normalize(uCarP-s.p); return uHeadC*m*(s.alb*sat(dot(s.n,l)*.9+.1)+s.f0*pow(sat(dot(s.n,normalize(l+s.v))),40.)*1.5); }
vec3 skyAmb(vec3 n){ vec3 up=vec3(.016,.022,.044)+uTone*.012, dn=uTone*.030+vec3(.010,.008,.014); return mix(dn,up,n.y*.5+.5)+uFlash.rgb*uFlash.w*(.16+.30*max(n.y*.6+.4,0.)+.95*max(dot(n,uRaio),0.)); }
vec3 envR(vec3 r,float rough){ return textureLod(uEnv,r,rough*6.).rgb; }
vec3 shade(Srf s,float ss,float ao){
  vec3 F=s.f0+(1.-s.f0)*pow(1.-sat(dot(s.n,s.v)),5.)*(1.-s.rough*.8);
  vec3 c=s.alb*skyAmb(s.n)*ao+cityLights(s,ss)*(.35+.65*ao)+dynLights(s)+headLight(s)+eyeLight(s);
  if(uPass!=3){ vec3 r=reflect(-s.v,s.n); c+=envR(r,s.rough)*F*ao+s.alb*textureLod(uEnv,s.n,5.).rgb*ao*.45; }
  return c;
}
`;

/** Material com os uniforms comuns e o bloco COMMON nos dois estágios. */
export function mat(o: { vert: string; frag: string; uniforms?: Record<string, THREE.IUniform>; defines?: Record<string, unknown> } & Partial<THREE.ShaderMaterialParameters>) {
  const { vert, frag, uniforms, ...rest } = o;
  return new THREE.ShaderMaterial({ ...(rest as THREE.ShaderMaterialParameters), uniforms: { ...G, ...uniforms }, vertexShader: COMMON + vert, fragmentShader: '#define FRAG_\n' + COMMON + frag });
}

/** Ruído RGBA repetível, com mipmaps, base de todas as texturas procedurais. */
export function makeNoise() {
  const N = 256, d = new Uint8Array(N * N * 4); let a = 1234567;
  for (let i = 0; i < d.length; i++) { a = (Math.imul(a, 1103515245) + 12345) >>> 0; d[i] = a >>> 16; }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; G.uNoi.value = t;
}

/** Janela móvel do traçado da pista em textura, para os shaders converterem posição em distância e vice-versa. */
export class PathTexture {
  private data = new Float32Array(1024 * 2 * 4); private base = NaN;
  private tex = new THREE.DataTexture(this.data, 1024, 2, THREE.RGBAFormat, THREE.FloatType);
  constructor() { this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; G.uPath.value = this.tex; }
  update(track: Track, s: number) {
    const b = Math.floor((s - 420) / 64) * 64; if (b === this.base) return; this.base = b;
    const d = this.data, z0 = track.at(b).z;
    for (let i = 0; i < 1024; i++) { const f = track.at(b + i * 2); d.set([f.x, f.z, Math.sin(f.h), Math.cos(f.h)], i * 4); }
    let c = b, f = track.at(c);
    for (let i = 0; i < 1024; i++) {
      const z = z0 - i * 1.5;
      for (let k = 0; k < 4; k++) { c += (f.z - z) / Math.cos(f.h); f = track.at(c); }
      d.set([f.x, c, Math.sin(f.h), Math.cos(f.h)], (1024 + i) * 4);
    }
    G.uPathS.value = b; G.uPathZ.value = z0; this.tex.needsUpdate = true;
  }
}
