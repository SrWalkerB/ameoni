import * as THREE from 'three';
import { AIR_LIGHTS, CAMADA, G, mat, PASS } from './shared';

const H = THREE.HalfFloatType;
const rt = (w: number, h: number, o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type: H, depthBuffer: false, ...o });
const FS = /* glsl */ `varying vec2 vU; void main(){ vU=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`;
const fs = (frag: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ vertexShader: FS, fragmentShader: 'precision highp float; varying vec2 vU;\n' + frag, uniforms, depthTest: false, depthWrite: false });
const U = <T>(value: T) => ({ value });

/** Ordem do quadro: sombra do holofote, reflexos, espelho d'água, cena, volumétricos, borrão, bloom e acabamento. */
export class Pipeline {
  readonly gl: THREE.WebGLRenderer; scale = 1; readonly eyeCam = new THREE.PerspectiveCamera(24, 1, 8, 420);
  private hdr!: THREE.WebGLRenderTarget; private mir!: THREE.WebGLRenderTarget; private vol!: THREE.WebGLRenderTarget; private mix!: THREE.WebGLRenderTarget; private bl: THREE.WebGLRenderTarget[] = [];
  private eye = rt(1024, 1024, { depthBuffer: true, depthTexture: new THREE.DepthTexture(1024, 1024) });
  private env = [0, 1].map(() => new THREE.WebGLCubeRenderTarget(128, { type: H, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })); private envI = 0; private face = 0; private cube: THREE.CubeCamera;
  private quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))); private qs = new THREE.Scene(); private qc = new THREE.Camera();
  private white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); private mcam = new THREE.PerspectiveCamera(); private prev = new THREE.Matrix4(); private pv = new THREE.Matrix4();
  /** Retrovisor: câmera própria, desenhada em quadros alternados. */
  /** Deslocamento do gorila no quadro, para ele não borrar quando corre junto com o carro. */
  readonly oni = new THREE.Vector3();
  readonly rear = new THREE.PerspectiveCamera(54, 2.5, .3, 900); private rv = rt(560, 224, { depthBuffer: true, samples: 4 }); private tick = 0; readonly rearOn = U(0); private rvRect = U(new THREE.Vector4());
  readonly post = { uSpeed: U(0), uHurt: U(0), uFade: U(1), uDrops: U(1) };
  private mVol; private mMix; private mDown; private mUp; private mFin;

  constructor(canvas: HTMLCanvasElement, private scene: THREE.Scene, private sky: THREE.Object3D, air: { p: THREE.Vector4[]; c: THREE.Vector3[] }, private road: { refl: { value: THREE.Texture | null }; res: { value: THREE.Vector2 } }) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false }); this.gl.outputColorSpace = THREE.LinearSRGBColorSpace; this.gl.toneMapping = THREE.NoToneMapping; this.gl.autoClear = true; this.gl.setClearColor(0, 1); this.gl.info.autoReset = false;
    this.white.needsUpdate = true; this.quad.frustumCulled = false; this.qs.add(this.quad); this.cube = new THREE.CubeCamera(.6, 900, this.env[0]); this.cube.coordinateSystem = this.gl.coordinateSystem; this.cube.updateCoordinateSystem(); for (const c of [this.eyeCam, this.mcam, this.rear, ...this.cube.children]) c.layers.enable(CAMADA.leve); this.rear.layers.enable(CAMADA.tela);
    this.mVol = mat({
      depthTest: false, depthWrite: false, uniforms: { uDepth: U<THREE.Texture | null>(null), uIPV: U(new THREE.Matrix4()), uAP: U(air.p), uAC: U(air.c), uAsp: U(1) },
      vert: `varying vec2 vU; void main(){ vU=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`,
      frag: /* glsl */ `varying vec2 vU; uniform sampler2D uDepth; uniform mat4 uIPV; uniform float uAsp; uniform vec4 uAP[${AIR_LIGHTS}]; uniform vec3 uAC[${AIR_LIGHTS}];
        vec3 wp(vec2 u){ vec4 q=uIPV*vec4(vec3(u,texture2D(uDepth,u).r)*2.-1.,1.); return q.xyz/q.w; }
        vec3 nearer(vec3 a,vec3 b){ return dot(a,a)<dot(b,b)?a:b; }
        void main(){ float z=texture2D(uDepth,vU).r; vec4 q=uIPV*vec4(vU*2.-1.,z*2.-1.,1.); vec3 p=q.xyz/q.w, d=p-uCam; float T=min(length(d),420.); d=normalize(d); vec3 o=vec3(0.);
          // luz espalhada pela chuva: integral fechada ao longo do raio, sem ruído
          for(int i=0;i<${AIR_LIGHTS};i++){ vec4 a=uAP[i]; if(a.w<=0.) continue; vec3 L=a.xyz-uCam; float b=dot(L,d), h2=dot(L,L)-b*b; float R=a.w*1.15, w=1.-h2/(R*R); if(w<=0.) continue; float h=sqrt(h2+.30); o+=uAC[i]*w*w*(atan((T-b)/h)+atan(b/h))/h*exp(-length(L)*.0045); }
          for(int i=0;i<6;i++){ vec4 a=uDyn[i]; if(a.w<=0.) continue; vec3 L=a.xyz-uCam; float b=dot(L,d), h2=dot(L,L)-b*b; float w=1.-h2/(a.w*a.w); if(w<=0.) continue; float h=sqrt(h2+.5); o+=uDynC[i]*w*w*(atan((T-b)/h)+atan(b/h))/h*.6; }
          o*=.026; float j=hs(vec3(gl_FragCoord.xy,uT*60.));
          if(uEyeC.r>0.){ const int N=26; float M=min(T,330.), s=0.; for(int i=0;i<N;i++){ float t=(float(i)+j)/float(N); t=t*t*.6+t*.4; vec3 x=uCam+d*t*M; float dt=M/float(N)*(1.2*t+.4); float m=eyeMask(x,false); if(m>0.){ vec3 e=uEyeP-x; float D=length(e); float g=dot(d,e/D); float ph=.09+.16*pow(sat(g*.5+.5),9.); s+=m*dt*ph*(.55+.9*tn(x.xz*2.6+vec2(x.y*1.7,-uT*9.)).r)*500./(500.+D*D*.30)*exp(-t*M*.004); } } o+=uEyeC*s*.0052; }
          { const int N=9; float M=min(T,42.), s=0.; for(int i=0;i<N;i++){ float t=(float(i)+j)/float(N); vec3 x=uCam+d*t*M; s+=headMask(x)*(.6+.8*tn(x.xz*9.+uT*20.).g); } o+=uHeadC*s*M/float(N)*.0042; }
          // oclusão de ambiente a partir da profundidade
          float ao=0.; float D0=length(p-uCam); if(D0<260.){ vec2 px=1./vec2(textureSize(uDepth,0)); vec3 ex=nearer(wp(vU+vec2(px.x*2.,0.))-p,p-wp(vU-vec2(px.x*2.,0.))), ey=nearer(wp(vU+vec2(0.,px.y*2.))-p,p-wp(vU-vec2(0.,px.y*2.))); vec3 N=normalize(cross(ex,ey)); if(dot(N,d)>0.) N=-N; float R=mix(.9,3.2,smoothstep(6.,60.,D0)); float pr=clamp(R/D0*.62,.004,.11); for(int i=0;i<14;i++){ float a=(float(i)+j)*2.39996, rr=sqrt((float(i)+.5)/14.)*pr; vec2 u=vU+vec2(cos(a)*uAsp,sin(a))*rr; float zz=texture2D(uDepth,u).r; vec4 w=uIPV*vec4(u*2.-1.,zz*2.-1.,1.); vec3 v=w.xyz/w.w-p; float vv=dot(v,v), vn=dot(v,N)-.03*R-D0*.0022; ao+=max(vn,0.)/(vv/R+.10*R)*step(vv,R*R*1.4); } ao=clamp(ao/14.*2.3,0.,.92)*smoothstep(200.,70.,D0); }
          gl_FragColor=vec4(o,1.-ao); }`,
    });
    this.mMix = fs(/* glsl */ `uniform sampler2D uC,uV,uDepth; uniform mat4 uIPV,uPrev; uniform vec2 uPx; uniform float uAmt; uniform vec3 uOni;
      void main(){ vec4 c=texture2D(uC,vU); float z=texture2D(uDepth,vU).r; vec4 w=uIPV*vec4(vU*2.-1.,z*2.-1.,1.); w/=w.w; w.xyz-=uOni*(1.-smoothstep(.05,.18,abs(c.a-.8))); vec4 p=uPrev*w; vec2 v=(vU-(p.xy/p.w*.5+.5))*uAmt; float L=length(v); v*=min(1.,.045/max(L,1e-5)); vec3 o=c.rgb; 
        if(c.a>.5&&L>uPx.x*.7){ float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.98,78.2)))*43758.5)-.5; float W=1.; for(int i=0;i<11;i++){ float t=(float(i)+.5+j)/11.-.5; vec4 k=texture2D(uC,vU+v*t); float q=step(.5,k.a); o+=min(k.rgb,vec3(30.))*q; W+=q; } o/=W; }
        vec4 s=vec4(0.); for(int i=0;i<9;i++) s+=texture2D(uV,vU+uPx*(vec2(i%3,i/3)-1.)*2.4); s/=9.; float lum=max(o.r,max(o.g,o.b)); float veil=1./max(c.a*c.a,1.); o*=mix(1.,s.a,(1.-smoothstep(.5,2.2,lum))*veil*veil);
        o+=s.rgb; if(!(o.r<1e4&&o.g<1e4&&o.b<1e4)) o=vec3(0.); gl_FragColor=vec4(o,1.); }`,
      { uC: U(null as THREE.Texture | null), uV: U(null as THREE.Texture | null), uDepth: U(null as THREE.Texture | null), uIPV: U(new THREE.Matrix4()), uPrev: U(new THREE.Matrix4()), uPx: U(new THREE.Vector2()), uAmt: U(.6), uOni: { value: this.oni } });
    this.mDown = fs(/* glsl */ `uniform sampler2D uC; uniform vec2 uPx; uniform float uFirst; vec3 S(vec2 o){ vec3 c=texture2D(uC,vU+o*uPx).rgb; if(uFirst>.5){ float l=max(c.r,max(c.g,c.b)); c*=smoothstep(.55,2.2,l)/(1.+l*.035); } return c; }
      void main(){ vec3 c=S(vec2(0.))*.125+(S(vec2(-2,2))+S(vec2(2,2))+S(vec2(-2,-2))+S(vec2(2,-2)))*.03125+(S(vec2(0,2))+S(vec2(-2,0))+S(vec2(2,0))+S(vec2(0,-2)))*.0625+(S(vec2(-1,1))+S(vec2(1,1))+S(vec2(-1,-1))+S(vec2(1,-1)))*.125; gl_FragColor=vec4(c,1.); }`, { uC: U(null as THREE.Texture | null), uPx: U(new THREE.Vector2()), uFirst: U(0) });
    this.mUp = fs(/* glsl */ `uniform sampler2D uC; uniform vec2 uPx; void main(){ vec3 c=texture2D(uC,vU).rgb*4.; for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++) if(i!=0||j!=0) c+=texture2D(uC,vU+vec2(i,j)*uPx).rgb*(abs(i)+abs(j)==1?2.:1.); gl_FragColor=vec4(c/16.,1.); }`, { uC: U(null as THREE.Texture | null), uPx: U(new THREE.Vector2()) });
    Object.assign(this.mUp, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
    this.mFin = mat({
      depthTest: false, depthWrite: false, uniforms: { uC: U<THREE.Texture | null>(null), uB: U<THREE.Texture | null>(null), uAsp: U(1), uRv: U(this.rv.texture), uRvR: this.rvRect, uRvA: this.rearOn, ...this.post },
      vert: `varying vec2 vU; void main(){ vU=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`,
      frag: /* glsl */ `varying vec2 vU; uniform sampler2D uC,uB,uRv; uniform vec4 uRvR; uniform float uRvA; uniform float uAsp,uSpeed,uHurt,uFade,uDrops;
        // gotas na lente: ficam paradas e somem; em alta velocidade escorrem para fora
        vec2 lens(vec2 u,out float m){ m=0.; vec2 o=vec2(0.); vec2 c0=(u-.5)*vec2(uAsp,1.); float ed=smoothstep(.25,.85,length(c0)); for(int k=0;k<2;k++){ float s=k==0?9.:19.; vec2 g=c0*s+vec2(k*7,k*3), c=floor(g), f=fract(g)-.5; float h=hs(vec3(c,float(k)+20.)); float t=uT*(.22+.25*h)+h*9.; float cy=floor(t); t=fract(t); float h2=hs(vec3(c,cy+float(k)*60.)); if(h2>.13+.12*ed) continue; vec2 q=f-(vec2(hs(vec3(c,cy+1.)),hs(vec3(c,cy+2.)))-.5)*.5-normalize(c0+.001)*t*uSpeed*.25; float r=length(q*vec2(1.,.8))/(.07+.11*h); if(r<1.){ float a=smoothstep(1.,.6,r)*(1.-t)*ed; o-=q*a*(k==0?.24:.13); m=max(m,a); } } return o; }
        vec3 aces(vec3 c){ c=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*c; vec3 a=c*(c+.0245786)-.000090537,b=c*(.983729*c+.4329510)+.238081; c=a/b; return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c,0.,1.); }
        void main(){ float m; vec2 o=lens(vU,m)*uDrops; vec2 u=vU+o*.35; vec2 k=(u-.5); float r2=dot(k*vec2(uAsp,1.),k*vec2(uAsp,1.)); vec2 ca=k*r2*(.004+.010*uSpeed+.02*uHurt);
          vec3 c=vec3(texture2D(uC,u+ca).r,texture2D(uC,u).g,texture2D(uC,u-ca).b); vec3 b=vec3(texture2D(uB,u+ca*2.).r,texture2D(uB,u).g,texture2D(uB,u-ca*2.).b);
          c+=b*.105*(1.+.6*m); float frame=0.;
          if(uRvA>.01){ vec2 q=(vU-uRvR.xy)/uRvR.zw; vec2 h=vec2(uRvR.z*uAsp/uRvR.w,1.); vec2 e=abs(q)*h-(h-.16); float sd=length(max(e,0.))+min(max(e.x,e.y),0.)-.16; float w=fwidth(sd); float in_=smoothstep(w,-w,sd+.06), out_=smoothstep(w,-w,sd); vec2 t=vec2(.5-q.x*.5,.5+q.y*.5); vec3 rv=texture2D(uRv,t).rgb*2.1; c=mix(c,vec3(.004),out_*uRvA); c=mix(c,rv,in_*uRvA); frame=out_*uRvA; }
          c*=1.25; c*=mix(vec3(1.),vec3(1.05,.98,1.04),.6); c=aces(c); float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,1.02); c=mix(c,c*c*(3.-2.*c),.35); c=mix(c,c*vec3(1.35,.45,.45),uHurt*smoothstep(.12,.7,r2)*(.5+.2*sin(uT*7.)));
          c*=1.-smoothstep(.18,1.15,r2)*.62*(1.-frame); c=pow(max(c,0.),vec3(1./2.2)); float g=hs(vec3(gl_FragCoord.xy,fract(uT)*991.))-.5; c+=g*(.030*(1.-l)+.006); c*=uFade; gl_FragColor=vec4(c,1.); }`,
    });
  }

  resize(w: number, h: number) {
    const W = Math.round(w * this.scale), Hh = Math.round(h * this.scale); this.gl.setPixelRatio(1); this.gl.setSize(W, Hh, false);
    for (const t of [this.hdr, this.mir, this.vol, this.mix, ...this.bl]) t?.dispose();
    this.hdr = rt(W, Hh, { depthBuffer: true, samples: 4, depthTexture: new THREE.DepthTexture(W, Hh, THREE.UnsignedIntType) });
    this.mir = rt(W / 2, Hh / 2, { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.vol = rt(W / 2, Hh / 2); this.mix = rt(W, Hh);
    this.bl = Array.from({ length: 6 }, (_, i) => rt(W >> (i + 1), Hh >> (i + 1))); this.road.refl.value = this.mir.texture; this.road.res.value.set(W, Hh); this.mFin.uniforms.uAsp.value = W / Hh; { const hh = Math.min(.056, .13 * (W / Hh) / 2.5); this.rvRect.value.set(.5, 1 - hh - .02, hh * 2.5 / (W / Hh), hh); }
  }

  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null, clear = true) { this.quad.material = m; this.gl.autoClear = clear; this.gl.setRenderTarget(to); this.gl.render(this.qs, this.qc); this.gl.autoClear = true; }

  /** Reduz o cenário à vizinhança enquanto desenha os reflexos da lataria. */ soPerto?: (sim: boolean) => void;
  render(cam: THREE.PerspectiveCamera, car: THREE.Object3D, dt: number) {
    const { gl, scene } = this; gl.info.reset(); cam.updateMatrixWorld(); const camP = cam.position;
    // 1. sombra do holofote
    if (G.uEyeC.value.x > 0) {
      this.eyeCam.updateMatrixWorld(); this.eyeCam.updateProjectionMatrix(); G.uEyeM.value.multiplyMatrices(this.eyeCam.projectionMatrix, this.eyeCam.matrixWorldInverse); G.uEyeSh.value = this.white; G.uPass.value = PASS.depth; this.sky.visible = false;
      gl.setRenderTarget(this.eye); gl.render(scene, this.eyeCam); this.sky.visible = true;
    }
    G.uEyeSh.value = this.eye.depthTexture;
    // 2. mapa de reflexos do carro: duas faces por quadro, trocado ao completar
    const back = this.env[1 - this.envI]; G.uEnv.value = this.env[this.envI].texture; G.uPass.value = PASS.env; car.visible = false; this.cube.position.copy(car.position); this.cube.position.y = 1.1; this.cube.updateMatrixWorld(); G.uCam.value.copy(this.cube.position);
    this.soPerto?.(true); for (let i = 0; i < 2; i++) { back.texture.generateMipmaps = this.face === 5; gl.setRenderTarget(back, this.face); gl.render(scene, this.cube.children[this.face] as THREE.Camera); if (++this.face === 6) { this.face = 0; this.envI = 1 - this.envI; break; } }
    this.soPerto?.(false); G.uEnv.value = this.env[this.envI].texture; car.visible = true;
    // retrovisor
    if (this.rearOn.value > .01 && (this.tick++ & 1) === 0) { G.uPass.value = PASS.env; car.visible = false; this.rear.updateMatrixWorld(); G.uCam.value.copy(this.rear.position); gl.setRenderTarget(this.rv); gl.render(scene, this.rear); car.visible = true; }
    // 3. espelho d'água: câmera refletida no plano do asfalto
    const S = new THREE.Matrix4().makeScale(1, -1, 1), m = this.mcam; m.matrixAutoUpdate = false; m.matrixWorldAutoUpdate = false; m.matrixWorld.copy(S).multiply(cam.matrixWorld).multiply(S); m.matrixWorldInverse.copy(m.matrixWorld).invert(); m.projectionMatrix.copy(cam.projectionMatrix); m.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
    G.uPass.value = PASS.mirror; G.uCam.value.set(camP.x, -camP.y, camP.z); gl.setRenderTarget(this.mir); gl.render(scene, m);
    // 4. cena
    G.uPass.value = PASS.main; G.uCam.value.copy(camP); cam.layers.enable(CAMADA.tela); cam.layers.enable(CAMADA.perto); gl.setRenderTarget(this.hdr); gl.render(scene, cam);
    // 5. volumétricos e borrão de movimento
    this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); const inv = this.pv.clone().invert();
    this.mVol.uniforms.uDepth.value = this.hdr.depthTexture; this.mVol.uniforms.uAsp.value = this.hdr.height / this.hdr.width; this.mVol.uniforms.uIPV.value = inv; this.pass(this.mVol, this.vol);
    const X = this.mMix.uniforms; X.uC.value = this.hdr.texture; X.uV.value = this.vol.texture; X.uDepth.value = this.hdr.depthTexture; X.uIPV.value = inv; X.uPrev.value = this.prev; X.uPx.value.set(1 / this.hdr.width, 1 / this.hdr.height); X.uAmt.value = .55 * Math.min(2, (1 / 60) / Math.max(dt, .002)); this.pass(this.mMix, this.mix); this.prev.copy(this.pv);
    // 6. bloom
    let src: THREE.WebGLRenderTarget = this.mix; this.bl.forEach((t, i) => { this.mDown.uniforms.uC.value = src.texture; this.mDown.uniforms.uPx.value.set(1 / src.width, 1 / src.height); this.mDown.uniforms.uFirst.value = i ? 0 : 1; this.pass(this.mDown, t); src = t; });
    for (let i = 5; i > 0; i--) { this.mUp.uniforms.uC.value = this.bl[i].texture; this.mUp.uniforms.uPx.value.set(1 / this.bl[i].width, 1 / this.bl[i].height); this.pass(this.mUp, this.bl[i - 1], false); }
    this.mFin.uniforms.uC.value = this.mix.texture; this.mFin.uniforms.uB.value = this.bl[0].texture; this.pass(this.mFin, null);
  }
}
